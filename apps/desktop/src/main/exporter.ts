import { upgradeArchived, upgradeTab, upgradeUrl } from './legacy';
import {
  createDefaultState,
  foldInstances,
  type CoreState,
  type Folder,
  type Space,
  type Tab,
} from '@velair/core';
import { DEFAULT_PREFS, type Boost, type Prefs } from '@velair/shared';
import { app, dialog } from 'electron';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AppContext } from './context';

export interface ExportBundle {
  format: 'velair-export';
  version: 1;
  exportedAt: number;
  appVersion: string;
  state: CoreState;
  prefs: Prefs;
  boosts: Boost[];
}

export function exportState(ctx: AppContext): string {
  const bundle: ExportBundle = {
    format: 'velair-export',
    version: 1,
    exportedAt: Date.now(),
    appVersion: ctx.version,
    state: foldInstances(ctx.store.state),
    prefs: ctx.prefs.value,
    boosts: ctx.boosts.list(),
  };
  return JSON.stringify(bundle, null, 2);
}

const SAFE_URL = /^(https?:\/\/|velair:\/\/)/i;
const KEPT_ON_IMPORT = new Set(['extensionPaths', 'windowBounds', 'externalSchemes', 'downloadDir']);

/** Drops ids that point nowhere so a hand-edited file can never desync the reducer. */
export function sanitizeImported(input: CoreState): CoreState {
  const tabs: Record<string, Tab> = {};
  for (const t of Object.values(input.tabs)) {
    if (typeof t.id === 'string' && typeof t.url === 'string' && SAFE_URL.test(upgradeUrl(t.url))) {
      tabs[t.id] = { ...upgradeTab(t), loaded: false, loading: false, audible: false, sleeping: false };
    }
  }
  const folders: Record<string, Folder> = {};
  for (const f of Object.values(input.folders))
    if (typeof f.id === 'string' && input.spaces[f.spaceId] && Array.isArray(f.children))
      folders[f.id] = { ...f };
  const known = (id: string): boolean => id in tabs || id in folders;
  const spaces: Record<string, Space> = Object.fromEntries(
    Object.values(input.spaces).map((s) => {
      const split =
        s.split && s.split.panes.every((p) => p in tabs) && s.split.panes.length >= 2 ? s.split : null;
      return [
        s.id,
        {
          ...s,
          pinned: s.pinned.filter(known),
          today: s.today.filter((id) => id in tabs),
          activeTabId: s.activeTabId && s.activeTabId in tabs ? s.activeTabId : null,
          split,
          profileId: s.profileId && input.profiles[s.profileId] ? s.profileId : null,
        },
      ];
    }),
  );
  for (const f of Object.values(folders)) f.children = f.children.filter(known);
  const spaceOrder = input.spaceOrder.filter((id) => id in spaces);
  return {
    ...input,
    tabs,
    folders,
    spaces,
    spaceOrder,
    activeSpaceId: spaceOrder.includes(input.activeSpaceId)
      ? input.activeSpaceId
      : (spaceOrder[0] ?? input.activeSpaceId),
    favorites: input.favorites.filter((id) => id in tabs),
    mru: input.mru.filter((id) => id in tabs),
    archive: input.archive
      .map(upgradeArchived)
      .filter((a) => SAFE_URL.test(a.url))
      .slice(0, 5000),
  };
}

export function importState(ctx: AppContext, json: string): void {
  const raw = JSON.parse(json) as Partial<ExportBundle>;
  if (!['velair-export', 'vela-export'].includes(raw.format ?? '') || !raw.state)
    throw new Error('Not a Velair export file');
  const base = createDefaultState();
  const state = foldInstances(sanitizeImported({ ...base, ...raw.state }));
  if (!state.spaceOrder.length || !state.spaces[state.activeSpaceId])
    throw new Error('Export file has no valid space');
  // Irreversible: keep a copy of the current database next to it first (last three kept).
  try {
    ctx.db.exec(
      `VACUUM INTO '${join(ctx.userData, `state-before-import-${Date.now()}.db`).replace(/'/g, "''")}'`,
    );
    const backups = readdirSync(ctx.userData)
      .filter((f) => /^state-before-import-\d+\.db$/.test(f))
      .sort();
    for (const old of backups.slice(0, -3)) rmSync(join(ctx.userData, old), { force: true });
  } catch (err) {
    console.warn('[import] backup failed', err);
  }
  ctx.tabs.destroyAll();
  ctx.store.dispatch({ type: 'state/replace', state });
  if (raw.prefs && typeof raw.prefs === 'object') {
    // Only known keys with the expected shape. Never from a file: paths, window geometry, and the
    // sites allowed to start other applications.
    const incoming = raw.prefs as unknown as Record<string, unknown>;
    const next: Record<string, unknown> = { ...DEFAULT_PREFS };
    for (const [key, def] of Object.entries(DEFAULT_PREFS)) {
      const v = incoming[key];
      if (v === undefined || KEPT_ON_IMPORT.has(key)) continue;
      if (Array.isArray(def) ? Array.isArray(v) : typeof v === typeof def) next[key] = v;
    }
    ctx.prefs.set({
      ...(next as unknown as Prefs),
      extensionPaths: ctx.prefs.value.extensionPaths,
      windowBounds: ctx.prefs.value.windowBounds,
      externalSchemes: ctx.prefs.value.externalSchemes,
      downloadDir: ctx.prefs.value.downloadDir,
    });
  }
  if (Array.isArray(raw.boosts)) ctx.boosts.importJson(JSON.stringify({ boosts: raw.boosts }));
}

export async function saveExportToFile(ctx: AppContext): Promise<string | null> {
  const win = ctx.windows.main?.win;
  const defaultPath = join(
    app.getPath('documents'),
    `velair-export-${new Date().toISOString().slice(0, 10)}.json`,
  );
  const res = win
    ? await dialog.showSaveDialog(win, { defaultPath, filters: [{ name: 'JSON', extensions: ['json'] }] })
    : await dialog.showSaveDialog({ defaultPath });
  if (res.canceled || !res.filePath) return null;
  writeFileSync(res.filePath, exportState(ctx));
  return res.filePath;
}

export async function importFromFile(ctx: AppContext): Promise<boolean> {
  const win = ctx.windows.main?.win;
  const opts = { properties: ['openFile' as const], filters: [{ name: 'JSON', extensions: ['json'] }] };
  const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
  const file = res.filePaths[0];
  if (res.canceled || !file) return false;
  importState(ctx, readFileSync(file, 'utf8'));
  return true;
}
