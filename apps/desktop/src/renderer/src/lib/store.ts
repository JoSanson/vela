import { applyDelta, createDefaultState, type CoreState, type Id, type StateDelta } from '@velair/core';
import {
  DEFAULT_PREFS,
  type LibraryPanel,
  type OverlayState,
  type Platform,
  type Prefs,
  type ShellSnapshot,
} from '@velair/shared';
import { create } from 'zustand';
import { setFaviconToken } from '../components/Favicon';
import { velair } from './api';
import { setUiLocale } from './i18n';

export interface ShellStore {
  ready: boolean;
  /** Faithful copy of main's state. */
  raw: CoreState;
  /** `raw` seen from this window: `activeSpaceId` is the space this window displays. */
  core: CoreState;
  rev: number;
  windowSpaceId: Id | null;
  prefs: Prefs;
  systemLocale: string;
  platform: Platform;
  version: string;
  little: { tabId: Id } | null;
  overlay: OverlayState;
  fullscreen: boolean;
  sidebarVisible: boolean;
  sidebarWidth: number;
  findOpen: boolean;
  /** The Library covering the window, on one of its panels; null when closed. */
  library: LibraryPanel | null;
  /** The panel the Library reopens on. */
  libraryPanel: LibraryPanel;
  editingSpaceId: Id | null;
  editingItemId: Id | null;
  iconPickerFor: Id | null;
  topStrip: number;
  siteControlOpen: boolean;
  toast: { text: string; action?: { label: string; run: () => void } } | null;
  showToast: (toast: ShellStore['toast']) => void;
  hydrate: (snap: ShellSnapshot) => void;
  setCore: (core: CoreState) => void;
  setWindowSpace: (spaceId: Id | null) => void;
  setPrefs: (prefs: Prefs) => void;
  setOverlay: (overlay: OverlayState) => void;
  setFullscreen: (v: boolean) => void;
  setSidebarVisible: (v: boolean) => void;
  setSidebarWidth: (w: number) => void;
  setFindOpen: (v: boolean) => void;
  setLibrary: (panel: LibraryPanel | null) => void;
  setEditingSpace: (id: Id | null) => void;
  setEditingItem: (id: Id | null) => void;
  setIconPickerFor: (id: Id | null) => void;
  setTopStrip: (px: number) => void;
  setSiteControlOpen: (v: boolean) => void;
}

/** Multi-window (D024): each window renders its own space, whatever main's global active space is. */
function viewFor(core: CoreState, windowSpaceId: Id | null): CoreState {
  if (!windowSpaceId || windowSpaceId === core.activeSpaceId || !core.spaces[windowSpaceId]) return core;
  return { ...core, activeSpaceId: windowSpaceId };
}

export const useShell = create<ShellStore>((set) => ({
  ready: false,
  raw: createDefaultState(0),
  core: createDefaultState(0),
  rev: 0,
  windowSpaceId: null,
  prefs: DEFAULT_PREFS,
  platform: velair.platform,
  version: '',
  little: null,
  overlay: { kind: 'none', payload: null },
  fullscreen: false,
  sidebarVisible: true,
  sidebarWidth: DEFAULT_PREFS.sidebarWidth,
  findOpen: false,
  library: null,
  libraryPanel: 'downloads',
  editingSpaceId: null,
  editingItemId: null,
  iconPickerFor: null,
  topStrip: 0,
  siteControlOpen: false,
  toast: null,
  showToast: (toast) => set({ toast }),
  systemLocale: 'en',
  hydrate: (snap) => {
    setFaviconToken(snap.faviconToken);
    setUiLocale(snap.prefs.language, snap.systemLocale);
    set({
      ready: true,
      raw: snap.state,
      core: viewFor(snap.state, snap.spaceId),
      rev: snap.rev,
      windowSpaceId: snap.spaceId,
      prefs: snap.prefs,
      systemLocale: snap.systemLocale,
      platform: snap.platform,
      version: snap.version,
      little: snap.little,
      overlay: snap.overlay,
      sidebarVisible: !snap.prefs.sidebarHidden,
      sidebarWidth: snap.prefs.sidebarWidth,
    });
  },
  setCore: (core) => set((s) => ({ raw: core, core: viewFor(core, s.windowSpaceId) })),
  setWindowSpace: (spaceId) => set((s) => ({ windowSpaceId: spaceId, core: viewFor(s.raw, spaceId) })),
  setPrefs: (prefs) =>
    set((s) => {
      setUiLocale(prefs.language, s.systemLocale);
      return { prefs };
    }),
  setOverlay: (overlay) => set({ overlay }),
  setFullscreen: (fullscreen) => set({ fullscreen }),
  setSidebarVisible: (sidebarVisible) => set({ sidebarVisible }),
  setSidebarWidth: (sidebarWidth) => set({ sidebarWidth }),
  setFindOpen: (findOpen) => set({ findOpen }),
  setLibrary: (library) => set((s) => ({ library, libraryPanel: library ?? s.libraryPanel })),
  setEditingSpace: (editingSpaceId) => set({ editingSpaceId }),
  setEditingItem: (editingItemId) => set({ editingItemId }),
  setIconPickerFor: (iconPickerFor) => set({ iconPickerFor }),
  setTopStrip: (topStrip) => set({ topStrip }),
  setSiteControlOpen: (siteControlOpen) => set({ siteControlOpen }),
}));

/** Loads the snapshot and keeps the store in sync with main. Returns an unsubscribe. */
export function connectStore(): () => void {
  const s = useShell.getState();
  const resync = (): Promise<void> =>
    velair.invoke('snapshot/get', undefined).then((snap) => useShell.getState().hydrate(snap));
  void resync();
  let resyncing = false;
  const onDelta = (delta: StateDelta): void => {
    const st = useShell.getState();
    if (!st.ready) return;
    const res = applyDelta(st.raw, st.rev, delta);
    if ('resync' in res) {
      if (resyncing) return;
      resyncing = true;
      void resync().finally(() => {
        resyncing = false;
      });
      return;
    }
    useShell.setState({ raw: res.state, core: viewFor(res.state, st.windowSpaceId), rev: res.rev });
  };
  const offs = [
    velair.on('state/changed', onDelta),
    velair.on('window/space', (spaceId) => useShell.getState().setWindowSpace(spaceId)),
    velair.on('prefs/changed', (prefs) => s.setPrefs(prefs)),
    velair.on('overlay/changed', (o) => s.setOverlay(o)),
    velair.on('window/fullscreen', (v) => s.setFullscreen(v)),
  ];
  return () => offs.forEach((off) => off());
}

export const selectActiveSpace = (st: ShellStore) => st.core.spaces[st.core.activeSpaceId];
/** Session partition of the active Space's profile, the one its tabs (and extensions) run in. */
export const selectActivePartition = (st: ShellStore): string => {
  const pid = st.core.spaces[st.core.activeSpaceId]?.profileId;
  return (pid ? st.core.profiles[pid]?.partition : undefined) ?? 'persist:default';
};
export const selectActiveTab = (st: ShellStore) => {
  const sp = st.core.spaces[st.core.activeSpaceId];
  return sp?.activeTabId ? st.core.tabs[sp.activeTabId] : undefined;
};
