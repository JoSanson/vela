import { existingProfile } from './legacy';
import {
  activeSpace,
  type CoreState,
  dropEphemeralTabs,
  foldInstances,
  needsSnapshot,
  rootSpaceId,
  type CoreAction,
  type StateDelta,
  isEphemeralSpace,
  createSpace,
  type Id,
  originOf,
} from '@velair/core';
import { resolveShortcuts, unreservedOf, type BrowserImportSourceId } from '@velair/shared';
import { app, crashReporter, dialog, session } from 'electron';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import v8 from 'node:v8';
import { runInNewContext } from 'node:vm';
import { runCommand } from './commands';
import type { AppContext } from './context';
import { backup, NewerSchemaError, openDatabase } from './db/database';
import { HistoryRepo } from './db/historyRepo';
import { StateRepo } from './db/stateRepo';
import { registerCoreHandlers } from './ipc/handlers';
import { emit } from './ipc/typed';
import { installMenu } from './menu';
import { I18n } from './i18n';
import { OverlayManager } from './overlay';
import { PeekManager } from './peek';
import { installPageContextMenu } from './contextMenu';
import { installFind } from './find';
import { LittleWindow } from './windows/littleWindow';
import { BoostsRepo, DownloadsRepo, FaviconsRepo, PermissionsRepo } from './db/repos';
import { FaviconCache } from './favicons';
import { DownloadManager } from './downloads';
import { Library } from './library';
import { PermissionManager } from './permissions';
import { BoostsManager } from './boosts';
import { ContentBlocker } from './blocker';
import { ExtensionApis } from './extensionApis';
import { permissionWarnings } from './extensionPermissions';
import { ExtensionManager } from './extensions';
import { UpdateManager } from './updater';
import { installMaintenance } from './maintenance';
import { installAutoPip } from './pip';
import { AuthManager } from './auth';
import { CredentialsManager } from './credentials';
import { SafeBrowsing } from './safeBrowsing';
import { ExternalLinkManager } from './externalLinks';
import { PasskeyPrompts } from './passkeys';
import { setPasskeyChooser, setPermissionDecider } from './security';
import { PrefsStore } from './prefs';
import { installInternalProtocol, registerInternalScheme } from './protocol';
import { hardenSession, installAppSecurity } from './security';
import { SessionManager } from './sessions';
import { Store } from './store';
import { settleSharedTabs } from './tabs/shadows';
import type { MainWindow } from './windows/mainWindow';
import { TabManager } from './tabs/tabManager';
import { WindowManager } from './windows/windowManager';

import pkg from '../../package.json';

const APP_VERSION = (pkg as { version: string }).version;
const startedAt = Date.now();
const perf: Record<string, number> = {
  processStart: startedAt - Math.round(process.uptime() * 1000),
  mainStart: startedAt,
};

const override = process.env.VELAIR_USER_DATA ?? process.env.VELA_USER_DATA;
const previous =
  !override && app.isPackaged ? existingProfile(app.getPath('appData'), app.getPath('userData')) : undefined;
const profilePath = override || previous;
if (profilePath) {
  app.setPath('userData', profilePath);
  app.setPath('sessionData', profilePath);
}
// Electron takes its macOS keychain service name during initialization, before ready.
app.setName(previous && process.platform === 'darwin' ? 'Vela' : 'Velair');
app.once('ready', () => app.setName('Velair'));
// Lets the main process release full-resolution capture bitmaps right after thumbnails are made
// (see TabManager.scheduleGc); only affects main-process JS, renderers are untouched.
v8.setFlagsFromString('--expose-gc');
(globalThis as { gc?: () => void }).gc = runInNewContext('gc') as () => void;
app.setAppUserModelId('app.vela.browser');
registerInternalScheme();

const gotLock = app.requestSingleInstanceLock();
// Minidumps stay on disk (no upload) so a crash can be diagnosed from a bug report.
crashReporter.start({ uploadToServer: false, compress: true });
process.on('uncaughtException', (err) => {
  console.error('[velair] uncaught', err);
  flushState?.();
});
process.on('unhandledRejection', (reason) => {
  console.error('[velair] unhandled rejection', reason);
});
if (!gotLock) app.quit();

const pendingUrls: string[] = [];
let ctx: AppContext | null = null;
let sweepers: ReturnType<typeof installMaintenance> | null = null;
let flushState: (() => void) | null = null;
// Set on before-quit: a boot still in flight then fails on destroyed views, which is not an error.
let quitting = false;
app.on('before-quit', () => {
  quitting = true;
});
export function flushStateNow(): void {
  flushState?.();
}

app.on('second-instance', (_e, argv) => {
  const urls = argv.slice(1).filter((a) => /^https?:\/\//i.test(a));
  for (const u of urls) handleExternalUrl(u);
  for (const f of argv.slice(1).filter((a) => a.startsWith('/') && existsSync(a)))
    handleExternalUrl(pathToFileURL(f).toString());
  const win = ctx?.windows.main?.win;
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

app.on('open-file', (e, path) => {
  e.preventDefault();
  handleExternalUrl(pathToFileURL(path).toString());
});

app.on('open-url', (e, url) => {
  e.preventDefault();
  handleExternalUrl(url);
});

function handleExternalUrl(url: string): void {
  if (!ctx) {
    pendingUrls.push(url);
    return;
  }
  if (url.startsWith('file:')) ctx.tabs.openRaw(url);
  else ctx.openLittle(url);
}

function newInstanceFor(store: Store, rootId: Id): Id {
  const inst = { ...createSpace({ name: '', now: Date.now() }), parentId: rootId };
  store.dispatch({ type: 'space/create', space: inst });
  return inst.id;
}

function persistLoop(ctx: AppContext): () => void {
  let timer: NodeJS.Timeout | null = null;
  let dirty: CoreState | null = null;
  let failures = 0;
  const flush = (): void => {
    if (!dirty) return;
    const s = dirty;
    try {
      ctx.repo.save(s);
      dirty = null;
      failures = 0;
    } catch (err) {
      // Disk full / locked: keep the state dirty and retry with backoff instead of dropping it.
      failures++;
      console.error('[db] save failed', err);
      const target = ctx.windows.main?.win.webContents;
      if (failures === 3 && target)
        emit(target, 'ui/command', {
          id: 'toast',
          payload: { text: ctx.i18n.t('menu.toast.saveFailed') },
        });
      setTimeout(flush, Math.min(30_000, 500 * 2 ** failures));
    }
  };
  ctx.store.subscribe((next) => {
    dirty = next;
    if (!timer) {
      timer = setTimeout(() => {
        timer = null;
        flush();
      }, 150);
    }
  });
  app.on('before-quit', () => {
    if (timer) clearTimeout(timer);
    timer = null;
    flush();
  });
  return flush;
}

async function boot(): Promise<void> {
  const userData = app.getPath('userData');
  const opened = openDatabase(join(userData, 'state.db'));
  const db = opened.db;
  const repo = new StateRepo(db);
  const history = new HistoryRepo(db);
  const prefs = new PrefsStore(join(userData, 'prefs.json'));
  // One window comes back: per-window Space instances and shadows fold into their roots.
  const store = new Store(foldInstances(repo.load()));
  const sessions = new SessionManager();
  const windows = new WindowManager(prefs);
  const i18n = new I18n(prefs);
  const tabs = new TabManager({ store, sessions, prefs, history, windows });
  const overlay = new OverlayManager(windows, tabs);
  const favicons = new FaviconCache(new FaviconsRepo(db));
  tabs.faviconResolver = (ses, pageUrl, iconUrl) => favicons.cache(ses, pageUrl, iconUrl);
  const downloads = new DownloadManager(new DownloadsRepo(db));
  downloads.prefs = prefs;
  downloads.onStarted = (wc, filename) => {
    const id = tabIdOfWc(wc.id);
    // A navigation that became a download leaves an empty tab behind: close it, keep the user's page.
    if (id && !wc.getURL() && Object.keys(store.state.tabs).length > 1)
      store.dispatch({ type: 'tab/close', id, now: Date.now() });
    // A download only shows progress on the Library button and a toast; opening the Library stays
    // the user's call.
    const target = shellWcNow();
    if (target) {
      emit(target, 'ui/command', {
        id: 'toast',
        payload: { text: i18n.t('menu.toast.downloading', { filename }) },
      });
    }
  };
  downloads.retry = (url) => {
    const wc = tabs.webContents(tabs.activeTabId() ?? '') ?? windows.main?.win.webContents;
    wc?.downloadURL(url);
  };
  downloads.onDangerous = (id, filename) => {
    const target = windows.main?.win.webContents;
    if (target)
      emit(target, 'ui/command', {
        id: 'toast',
        payload: {
          text: i18n.t('menu.toast.dangerous', { filename }),
          action: {
            label: i18n.t('menu.toast.keep'),
            invoke: 'downloads/action',
            req: { id, action: 'keep' },
          },
        },
      });
  };
  const tabIdOfWc = (wcId: number): string | undefined => {
    for (const id of tabs.liveTabIds()) if (tabs.webContents(id)?.id === wcId) return id;
    return undefined;
  };
  const permissions = new PermissionManager(new PermissionsRepo(db), overlay, tabIdOfWc);
  const auth = new AuthManager(overlay, tabIdOfWc, tabs.authPending);
  const external = new ExternalLinkManager(overlay, prefs, (tabId) =>
    originOf(tabs.webContents(tabId)?.getURL() ?? ''),
  );
  tabs.onExternalScheme = (tabId, url) => external.request(tabId, url);
  const passkeys = new PasskeyPrompts(overlay);
  setPasskeyChooser((site, accounts, done) => passkeys.choose(site, accounts, done));
  const credentials = new CredentialsManager(db, overlay, tabs, (tabId) =>
    isEphemeralSpace(store.state, store.state.tabs[tabId]?.spaceId),
  );
  const boosts = new BoostsManager(new BoostsRepo(db));
  const blocker = new ContentBlocker(prefs, userData);
  const safeBrowsing = new SafeBrowsing(prefs, userData);
  void safeBrowsing.init();
  blocker.mainFrameGuard = (url, wc) => {
    const threat = safeBrowsing.check(url);
    if (!threat || !wc) return false;
    // The request is cancelled; the tab's did-fail-load then shows the interstitial in its place.
    tabs.markUnsafe(wc, url, threat);
    return true;
  };
  const extensionApis = new ExtensionApis({
    tabs,
    windows,
    holdSidebar: () => overlay.sidebarHold.hold(),
    activateTab: (id) => store.dispatch({ type: 'tab/activate', id, now: Date.now() }),
    confirmPermissions: async (ext, permissions) => {
      const warnings = permissionWarnings({
        permissions: permissions.filter((p) => !p.includes('://')),
        host_permissions: permissions.filter((p) => p.includes('://') || p === '<all_urls>'),
      });
      if (warnings.length === 0) return true;
      const opts = {
        type: 'question' as const,
        message: i18n.t('menu.dialog.extension.request', { name: ext.name }),
        detail: warnings
          .map((w) =>
            w.key === 'someSites'
              ? i18n.t('menu.dialog.extension.perm.someSites', { hosts: w.hosts })
              : i18n.t(`menu.dialog.extension.perm.${w.key}`),
          )
          .map((l) => `• ${l}`)
          .join('\n'),
        buttons: [i18n.t('menu.dialog.extension.allow'), i18n.t('common.cancel')],
        defaultId: 0,
        cancelId: 1,
      };
      const parent = windows.main?.win;
      const { response } = parent
        ? await dialog.showMessageBox(parent, opts)
        : await dialog.showMessageBox(opts);
      return response === 0;
    },
  });
  const extensions = new ExtensionManager(prefs, sessions, {
    apis: extensionApis,
    storeDir: join(userData, 'Extensions'),
    confirmInstall: async (req, warnings) => {
      const lines = warnings.map((w) =>
        w.key === 'someSites'
          ? i18n.t('menu.dialog.extension.perm.someSites', { hosts: w.hosts })
          : i18n.t(`menu.dialog.extension.perm.${w.key}`),
      );
      const detail = [
        `${i18n.t('menu.dialog.extension.canDo')}\n${lines.map((l) => `• ${l}`).join('\n')}`,
        i18n.t('menu.dialog.extension.everywhere'),
      ].join('\n\n');
      const opts = {
        type: 'question' as const,
        message: i18n.t('menu.dialog.extension.add', { name: req.localizedName }),
        detail,
        ...(req.icon.isEmpty() ? {} : { icon: req.icon }),
        buttons: [i18n.t('menu.dialog.extension.confirm'), i18n.t('common.cancel')],
        defaultId: 0,
        cancelId: 1,
      };
      const parent = windows.main?.win;
      const { response } = parent
        ? await dialog.showMessageBox(parent, opts)
        : await dialog.showMessageBox(opts);
      return response === 0;
    },
  });
  const rendererDir = join(__dirname, '../renderer');
  const devUrl = process.env.ELECTRON_RENDERER_URL;

  const newInstance = (rootId: Id): Id => newInstanceFor(store, rootId);
  /** What `mw` shows for `wanted`: its own instance of that Space, the Space itself, or a new instance. */
  const spaceToShow = (mw: MainWindow, wanted: Id): Id => {
    const rootId = rootSpaceId(store.state, wanted);
    const own = windows.instanceOf(mw, rootId);
    if (own && store.state.spaces[own]) return own;
    const holder = windows.windowForSpace(rootId);
    if (!holder || holder === mw) return rootId;
    const inst = newInstance(rootId);
    windows.setInstance(mw, rootId, inst);
    return inst;
  };
  const c: AppContext = {
    store,
    prefs,
    db,
    repo,
    history,
    sessions,
    tabs,
    windows,
    overlay,
    peek: new PeekManager({ tabs, overlay, windows, store, history }),
    downloads,
    library: new Library(downloads),
    permissions,
    auth,
    external,
    passkeys,
    credentials,
    safeBrowsing,
    i18n,
    boosts,
    blocker,
    extensions,
    favicons,
    updater: new UpdateManager({ windows, prefs, overlay }),
    perf,
    activateSpace: (id, target) => {
      const mw = target ?? windows.main;
      if (!store.state.spaces[id]) return;
      // Another window's instance: that window is where this Space's Today lives.
      const owner = windows.ownerOf(id);
      if (owner && owner !== mw) {
        owner.win.focus();
        store.dispatch({ type: 'space/activate', id, now: Date.now() });
        return;
      }
      const shown = mw ? spaceToShow(mw, id) : id;
      if (mw) windows.setSpace(mw, shown);
      store.dispatch({ type: 'space/activate', id: shown, now: Date.now() });
    },
    openWindow: async (wanted?: Id, bounds?: Electron.Rectangle) => {
      // Like Arc, a new window opens on the acting window's Space, with a Today of its own.
      const from =
        wanted && store.state.spaces[wanted] ? wanted : (windows.main?.spaceId ?? store.state.activeSpaceId);
      const rootId = rootSpaceId(store.state, from);
      if (!store.state.spaces[rootId]) return null;
      const instanceId = windows.windowForSpace(rootId) ? newInstance(rootId) : null;
      const spaceId = instanceId ?? rootId;
      const theme = store.state.spaces[spaceId]?.theme;
      const win = await windows.createMain(
        theme?.from ?? '#1b1b22',
        bounds ? { spaceId, bounds } : { spaceId, offset: true },
      );
      if (instanceId) windows.setInstance(win, rootId, instanceId);
      tabs.reconcile(store.state, null);
      store.dispatch({ type: 'space/activate', id: spaceId, now: Date.now() });
      return win;
    },
    openLittle: (url: string) => {
      const theme = activeSpace(store.state)?.theme;
      const w = new LittleWindow({ tabs, history, store, windows }, url, theme?.from ?? '#1b1b22');
      windows.registerLittle(w);
    },
    version: app.isPackaged ? app.getVersion() : APP_VERSION,
    isDev: !!devUrl,
    userData,
  };
  ctx = c;
  if (process.env.VELAIR_E2E) {
    const { detectSources, runImport } = await import('./importer');
    const exporter = await import('./exporter');
    const reader = await import('./reader');
    const theme = await import('./themeFromImage');
    const core = await import('@velair/core');
    (globalThis as Record<string, unknown>).__velair = {
      core,
      importer: {
        detectSources,
        runImport: (
          s: BrowserImportSourceId,
          b: boolean,
          h: boolean,
          st?: boolean,
          pw?: boolean,
          ck?: boolean,
        ) => runImport(c, s, b, h, st, pw, ck),
      },
      exporter,
      reader,
      theme,
      sweep: () => sweepers?.sleepNow(),
      ctx: c,
      runCommand: (id: string, payload?: unknown) => runCommand(c, id, payload),
    };
  }

  const serveFavicon = (path: string) => favicons.serve(path);
  sessions.addConfigurator((ses) => {
    installInternalProtocol(ses, rendererDir, devUrl, serveFavicon);
    hardenSession(ses);
    downloads.attach(ses);
    blocker.attach(ses);
  });
  if (process.env.VELAIR_BLOCKER_FILTERS) void blocker.ensureLoaded();
  void extensions.init();
  installInternalProtocol(session.defaultSession, rendererDir, devUrl, serveFavicon);
  hardenSession(session.defaultSession);
  setPermissionDecider((origin, permission, wcId) => permissions.decide(origin, permission, wcId));
  tabs.onViewCreated((_id, wc) => {
    boosts.attach(wc);
    wc.on('did-navigate', () => blocker.resetTab(wc.id));
  });
  overlay.onHide((kind) => {
    if (kind === 'permissionPrompt') permissions.dismissAll();
    if (kind === 'authPrompt') auth.dismissAll();
    if (kind === 'externalPrompt') external.dismissAll();
    if (kind === 'passkeyPrompt') passkeys.dismissAll();
    if (kind === 'autofill') credentials.dismissAll();
  });
  auth.install();
  installAppSecurity(c);
  installPageContextMenu(c);
  installFind(c);
  flushState = persistLoop(c);
  installMenu(c);
  windows.setGestureHandler((cmd) => runCommand(c, cmd));

  const theme = activeSpace(store.state)?.theme;
  perf.appReady = Date.now();
  // Wired before the first window: a change during startup must still reach its sidebar.
  extensions.onChange((list) => {
    for (const w of windows.all()) emit(w.win.webContents, 'extensions/changed', list);
  });
  downloads.onChange((list) => {
    for (const w of windows.all()) emit(w.win.webContents, 'downloads/changed', list);
    for (const id of tabs.liveTabIds()) {
      const wc = tabs.webContents(id);
      if (wc?.getURL().startsWith('velair://downloads')) emit(wc, 'downloads/changed', list);
    }
  });
  const mw = await windows.createMain(theme?.from ?? '#1b1b22', { spaceId: store.state.activeSpaceId });
  registerCoreHandlers(c);
  // Focusing a window makes its space the active one (menus, ⌘T, ⌘N act there).
  windows.setFocusListener((w) => {
    if (store.state.activeSpaceId !== w.spaceId && store.state.spaces[w.spaceId])
      store.dispatch({ type: 'space/activate', id: w.spaceId, now: Date.now() });
  });
  // A closing window's Today tabs join its Space's Today in the other windows; nothing is lost.
  windows.setClosedListener((_w, owned) => {
    for (const id of owned) store.dispatch({ type: 'space/delete', id, now: Date.now() });
  });
  windows.setSpaceListener((w, spaceId) => {
    emit(w.win.webContents, 'window/space', spaceId);
    const t = store.state.spaces[spaceId]?.theme;
    if (t) w.setThemeColor(t.from);
    if (overlay.host === w && overlay.view) emit(overlay.view.webContents, 'window/space', spaceId);
    tabs.reconcile(store.state, null);
  });
  const internalPages = (): Electron.WebContents[] => {
    const list = tabs
      .liveTabIds()
      .map((id) => tabs.webContents(id))
      .filter((wc): wc is Electron.WebContents => !!wc && wc.getURL().startsWith('velair://'));
    const peek = c.peek.view?.webContents;
    if (peek && !peek.isDestroyed() && peek.getURL().startsWith('velair://')) list.push(peek);
    return list;
  };
  // The archive is served on demand (`archive/search`); keeping it out of the broadcast keeps every
  // navigation tick cheap even with thousands of archived tabs.
  const shellWcNow = (): Electron.WebContents | undefined => windows.main?.win.webContents;
  // Deltas, not snapshots: the actions of one tick are coalesced into a single message per renderer,
  // which replays them through the same reducer (packages/core/src/delta.ts).
  const broadcast = (delta: StateDelta): void => {
    for (const w of windows.all()) emit(w.win.webContents, 'state/changed', delta);
    if (overlay.view) emit(overlay.view.webContents, 'state/changed', delta);
    for (const wc of internalPages()) emit(wc, 'state/changed', delta);
  };
  let pending: CoreAction[] = [];
  let pendingFrom = store.rev;
  let flushScheduled = false;
  const flushDeltas = (): void => {
    flushScheduled = false;
    if (pending.length === 0) return;
    const actions = pending;
    pending = [];
    broadcast({ kind: 'actions', fromRev: pendingFrom, rev: pendingFrom + actions.length, actions });
    pendingFrom += actions.length;
  };
  // Queued in reduction order (onApplied), not subscriber order: a subscriber that dispatches
  // (TabManager activating a new split pane) would otherwise put its action ahead of the one that
  // caused it, and renderers replaying the batch would end up in a different state than main.
  store.onApplied((next, action) => {
    if (needsSnapshot(action)) {
      pending = [];
      flushScheduled = false;
      pendingFrom = store.rev;
      broadcast({ kind: 'snapshot', rev: store.rev, state: { ...next, archive: [] } });
    } else {
      pending.push(action);
      if (!flushScheduled) {
        flushScheduled = true;
        setImmediate(flushDeltas);
      }
    }
  });
  // After any change: windows whose Space is gone take another one, and no two windows share a page.
  let settling = false;
  const settleWindows = (): void => {
    if (settling) return;
    settling = true;
    setImmediate(() => {
      settling = false;
      for (const w of windows.all()) {
        if (store.state.spaces[w.spaceId]) continue;
        const fallback = store.state.spaceOrder[0];
        if (fallback) c.activateSpace(fallback, w);
      }
      settleSharedTabs(c);
    });
  };
  store.subscribe((next, prev, action) => {
    if (next.spaces !== prev.spaces || next.tabs !== prev.tabs) settleWindows();
    // Any path that makes a space active (ATC routing, activating a tab elsewhere, direct
    // dispatches) must also show it somewhere: the acting window takes it when no window has it.
    if (next.activeSpaceId !== prev.activeSpaceId) {
      const holder = windows.windowForSpace(next.activeSpaceId);
      if (!holder) {
        const mw = windows.ownerOf(next.activeSpaceId) ?? windows.main;
        if (mw) windows.setSpace(mw, next.activeSpaceId);
      } else if (holder !== windows.main) {
        // A tab picked from another window's Today: that window comes forward, as in Arc.
        holder.win.focus();
      }
    }
    for (const w of windows.all()) {
      const t = next.spaces[w.spaceId]?.theme;
      if (t && t !== prev.spaces[w.spaceId]?.theme) w.setThemeColor(t.from);
    }
    if (action.type === 'profile/delete') {
      const partition = `persist:profile-${action.id}`;
      const ses = session.fromPartition(partition);
      void ses.clearStorageData().catch(() => undefined);
      void ses.clearCache().catch(() => undefined);
    }
  });
  let lastOverrides = JSON.stringify(prefs.value.shortcutOverrides);
  let lastLocale = i18n.locale;
  prefs.subscribe(() => {
    if (i18n.locale !== lastLocale) {
      lastLocale = i18n.locale;
      installMenu(c);
    }
  });
  prefs.subscribe((p) => {
    const overrides = JSON.stringify(p.shortcutOverrides);
    if (overrides !== lastOverrides) {
      lastOverrides = overrides;
      installMenu(c);
      const table = unreservedOf(resolveShortcuts(p.shortcutOverrides)).map((d): [string, string] => [
        d.id,
        d.accelerator,
      ]);
      for (const id of tabs.liveTabIds()) {
        const wc = tabs.webContents(id);
        if (wc) emit(wc, 'shortcuts/changed', table);
      }
    }
    if (p.onboardingDone) {
      for (const t of Object.values(store.state.tabs))
        if (t.url.startsWith('velair://onboarding')) {
          // The welcome page closes itself a beat after "Start browsing" (the page shows its success state first).
          setTimeout(() => store.dispatch({ type: 'tab/close', id: t.id, now: Date.now() }), 1500);
        }
    }
    for (const w of windows.all()) emit(w.win.webContents, 'prefs/changed', p);
    if (overlay.view) emit(overlay.view.webContents, 'prefs/changed', p);
    for (const wc of internalPages()) emit(wc, 'prefs/changed', p);
  });

  mw.win.once('ready-to-show', () => {
    perf.windowShown = Date.now();
    mw.win.show();
    console.info(`[velair] window shown in ${Date.now() - startedAt} ms`);
  });

  const withoutPrivate = dropEphemeralTabs(store.state);
  if (withoutPrivate !== store.state) store.dispatch({ type: 'state/replace', state: withoutPrivate });
  tabs.reconcile(store.state, null);
  await overlay.init();
  sweepers = installMaintenance(c);
  installAutoPip(c);
  c.updater.start();
  if (!prefs.value.onboardingDone && Object.keys(store.state.tabs).length === 0 && !process.env.VELAIR_E2E) {
    tabs.openUrl({ input: 'velair://onboarding', noAtc: true });
  }
  for (const u of pendingUrls.splice(0)) handleExternalUrl(u);

  if (opened.recovered) {
    mw.win.webContents.once('did-finish-load', () =>
      emit(mw.win.webContents, 'ui/command', {
        id: 'toast',
        payload: {
          text: i18n.t(opened.recovered === 'backup' ? 'menu.toast.dbBackup' : 'menu.toast.dbFresh'),
        },
      }),
    );
  }
  // A marker that only a clean quit removes: its presence at boot means the last session crashed.
  const marker = join(userData, 'running');
  if (existsSync(marker) && Object.keys(store.state.tabs).length > 0 && !process.env.VELAIR_E2E) {
    mw.win.webContents.once('did-finish-load', () =>
      emit(mw.win.webContents, 'ui/command', {
        id: 'toast',
        payload: { text: i18n.t('menu.toast.crashRestored') },
      }),
    );
  }
  try {
    mkdirSync(userData, { recursive: true });
    writeFileSync(marker, String(process.pid));
  } catch {
    /* read-only userData */
  }
  app.once('before-quit', () => rmSync(marker, { force: true }));
  app.once('will-quit', () => {
    prefs.flush();
    try {
      db.pragma('wal_checkpoint(TRUNCATE)');
      db.close();
    } catch {
      /* already closed */
    }
  });
  // Daily backup of the tab database (rotated by openDatabase).
  setTimeout(() => backup(db, join(userData, 'state.db'), 'daily'), 60_000).unref();
  setInterval(() => backup(db, join(userData, 'state.db'), 'daily'), 24 * 3600 * 1000).unref();
  app.on('child-process-gone', (_e, details) => {
    if (details.type !== 'GPU' || details.reason === 'clean-exit') return;
    // Chromium restarts the GPU process; views must be re-laid out to repaint.
    setTimeout(() => tabs.layout(), 300);
    const target = shellWcNow();
    if (target)
      emit(target, 'ui/command', { id: 'toast', payload: { text: i18n.t('menu.toast.gpuRestarted') } });
  });
  const reviveShell = (wc: Electron.WebContents, what: string): void => {
    wc.on('render-process-gone', (_e, d) => {
      if (d.reason === 'clean-exit') return;
      console.error(`[velair] ${what} renderer gone (${d.reason}), reloading`);
      wc.reload();
    });
    wc.on('unresponsive', () => console.warn(`[velair] ${what} unresponsive`));
  };
  reviveShell(mw.win.webContents, 'shell');
  if (overlay.view) reviveShell(overlay.view.webContents, 'overlay');
}

app
  .whenReady()
  .then(boot)
  .catch((err: unknown) => {
    if (quitting) return;
    console.error('[velair] boot failed', err);
    flushState?.();
    const detail =
      err instanceof NewerSchemaError
        ? 'Your data was saved by a newer version of Velair. Update Velair, or restore a backup from the profile folder.'
        : err instanceof Error
          ? err.message
          : String(err);
    dialog.showErrorBox('Velair could not start', detail);
    app.exit(1);
  });

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (ctx?.windows.main === null) {
    const c = ctx;
    void c.windows
      .createMain(activeSpace(c.store.state)?.theme.from ?? '#1b1b22', {
        spaceId: c.store.state.activeSpaceId,
      })
      .then(() => {
        c.tabs.reconcile(c.store.state, null);
        return c.overlay.init();
      });
  }
});
