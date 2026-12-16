import { isEphemeralSpace, normalizeText, rootSpaceId, SEARCH_ENGINES, tokenize } from '@velair/core';
import { pagePrefsPatch, type ShellSnapshot } from '@velair/shared';
import { app, dialog, session, shell } from 'electron';
import { pathToFileURL } from 'node:url';
import { openLocalFile, runCommand, savePageAs } from '../commands';
import { flushStateNow } from '../index';
import type { AppContext } from '../context';
import { showSidebarMenu } from '../contextMenu';
import { findInTab, stopFind } from '../find';
import { fetchSuggestions } from '../suggest';
import { extractReadable } from '../reader';
import { paletteFromFile, pickImageAndExtract } from '../themeFromImage';
import { arcExtensions, detectSources, runImport } from '../importer';
import { exportState, importFromFile, importState, saveExportToFile } from '../exporter';
import { emit, handle, isTrustedShell, pageOrigin } from './typed';
import { ipcMain } from 'electron';
import { channel, UNRESERVED_SHORTCUTS, resolveShortcuts, unreservedOf } from '@velair/shared';
import { WEB_STORE_URL } from '../extensions';
import { existsSync } from 'node:fs';
import { TearOff } from '../windows/tearOff';
import { activateInWindow } from '../tabs/shadows';

const UNRESERVED_IDS = new Set(UNRESERVED_SHORTCUTS.map((s) => s.id));

export function registerCoreHandlers(ctx: AppContext): void {
  const { store, prefs, tabs, windows, overlay } = ctx;
  const liveContents = (): Electron.WebContents[] =>
    tabs
      .liveTabIds()
      .map((id) => tabs.webContents(id))
      .filter((wc): wc is Electron.WebContents => !!wc);

  handle('snapshot/get', 'internal', (_req, event): ShellSnapshot => {
    return {
      state: store.state,
      rev: store.rev,
      spaceId: spaceForSender(event.sender),
      prefs: prefs.value,
      version: ctx.version,
      platform: process.platform as ShellSnapshot['platform'],
      windowId: event.sender.id,
      overlay: overlay.current,
      faviconToken: ctx.favicons.token,
      little: windows.littleFor(event.sender.id) ? { tabId: 'little' } : null,
      systemLocale: ctx.i18n.systemLocale,
    };
  });

  // Internal pages are our own code, but the model is still guarded at the boundary: no full
  // replacement from a page, and tab URLs limited to schemes a page may legitimately set.
  const PAGE_URL = /^(https?|velair|about|view-source):/i;
  // The Space a renderer belongs to: a shell's own, the overlay's host, or an internal page's tab.
  const spaceForSender = (wc: Electron.WebContents): string | null => {
    const mw = windows.byShell(wc);
    if (mw) return mw.spaceId;
    if (overlay.view?.webContents.id === wc.id) return overlay.host?.spaceId ?? null;
    const tabId = tabs.tabIdOf(wc);
    return tabId ? (store.state.tabs[tabId]?.spaceId ?? null) : null;
  };
  handle('state/dispatch', 'internal', (action, event) => {
    const fromShell = isTrustedShell(event.sender);
    // Switching spaces from a window's sidebar means "show that space here" (D024).
    if (fromShell && action.type === 'space/activate') {
      const mw =
        windows.byShell(event.sender) ??
        (overlay.view?.webContents.id === event.sender.id ? overlay.host : null);
      ctx.activateSpace(action.id, mw ?? windows.main);
      return undefined;
    }
    if (fromShell && action.type === 'tab/activate' && action.spaceId) {
      activateInWindow(ctx, action.id, action.spaceId);
      return undefined;
    }
    if (!fromShell) {
      if (action.type === 'state/replace') throw new Error('state/replace is not allowed from a page');
      if (action.type === 'tab/open' && !PAGE_URL.test(action.tab.url))
        throw new Error('tab/open: scheme not allowed');
      if (
        action.type === 'tab/update' &&
        typeof action.patch.url === 'string' &&
        !PAGE_URL.test(action.patch.url)
      )
        throw new Error('tab/update: scheme not allowed');
    }
    store.dispatch(action);
    return undefined;
  });

  handle('prefs/set', 'internal', (patch) => prefs.set(pagePrefsPatch(patch)));

  handle('tab/openUrl', 'internal', (req) => tabs.openUrl(req));
  handle('tab/navigate', 'shell', ({ tabId, input }) => {
    tabs.navigate(tabId, input);
    return undefined;
  });
  handle('tab/back', 'shell', ({ tabId }) => {
    tabs.goBack(tabId);
    return undefined;
  });
  handle('tab/forward', 'shell', ({ tabId }) => {
    tabs.goForward(tabId);
    return undefined;
  });
  handle('tab/reload', 'shell', ({ tabId, ignoreCache }) => {
    tabs.reload(tabId, ignoreCache ?? false);
    return undefined;
  });
  handle('tab/stop', 'shell', ({ tabId }) => {
    tabs.stop(tabId);
    return undefined;
  });
  handle('tab/close', 'shell', ({ tabId }) => {
    tabs.close(tabId);
    return undefined;
  });
  handle('tab/reopenClosed', 'shell', () => tabs.reopenClosed());
  handle('tab/setMuted', 'shell', ({ tabId, muted }) => {
    tabs.setMuted(tabId, muted);
    return undefined;
  });
  handle('tab/setZoom', 'shell', ({ tabId, zoom }) => tabs.setZoom(tabId, zoom));
  handle('tab/sleep', 'shell', async ({ tabId }) => {
    await tabs.sleep(tabId);
    return undefined;
  });
  handle('tab/wake', 'shell', ({ tabId }) => {
    tabs.wake(tabId);
    return undefined;
  });
  handle('tab/devtools', 'shell', ({ tabId }) => {
    tabs.toggleDevTools(tabId);
    return undefined;
  });
  handle('tab/preview', 'shell', async ({ tabId, width }) => ({
    tabId,
    dataUrl: await tabs.capture(tabId, width),
  }));

  const tearOff = new TearOff(ctx);
  handle('tab/dragOut', 'shell', async (req, event) => {
    await tearOff.drag(req, event.sender);
    return undefined;
  });
  handle('tab/dropOut', 'shell', async (req, event) => {
    await tearOff.drop(req, event.sender);
    return undefined;
  });

  handle('layout/set', 'shell', (layout, event) => {
    const mw = windows.byShell(event.sender);
    if (mw) windows.setLayout(mw, layout);
    return undefined;
  });
  handle('window/action', 'shell', ({ action }, event) => {
    if (action === 'new') {
      void ctx.openWindow();
      return undefined;
    }
    const win = (
      windows.byShell(event.sender) ??
      (overlay.view?.webContents.id === event.sender.id ? overlay.host : null) ??
      windows.main
    )?.win;
    if (!win) return undefined;
    switch (action) {
      case 'minimize':
        win.minimize();
        break;
      case 'maximize':
        if (win.isMaximized()) win.unmaximize();
        else win.maximize();
        break;
      case 'close':
        win.close();
        break;
      case 'fullscreen':
        win.setFullScreen(!win.isFullScreen());
        break;
      case 'little':
        runCommand(ctx, 'littleWindow');
        break;
    }
    return undefined;
  });
  handle(
    'window/isFullscreen',
    'shell',
    (_r, event) => (windows.byShell(event.sender) ?? windows.main)?.win.isFullScreen() ?? false,
  );

  handle('overlay/show', 'shell', ({ kind, payload }) => {
    overlay.show(kind, payload);
    return undefined;
  });
  handle('overlay/sidebarEditing', 'shell', ({ editing }, event) => {
    if (overlay.view?.webContents.id === event.sender.id) overlay.setSidebarEditing(editing);
    return undefined;
  });
  handle('overlay/hide', 'shell', () => {
    overlay.requestHide();
    return undefined;
  });

  handle('perf/mark', 'shell', ({ name, at }) => {
    ctx.perf[name] = at;
    return undefined;
  });
  handle('perf/marks', 'internal', () => ({ ...ctx.perf }));
  // Unreserved shortcuts forwarded by the tab preload once the page declined them.
  ipcMain.on(channel('shortcut'), (event, id: unknown) => {
    if (typeof id !== 'string' || !UNRESERVED_IDS.has(id)) return;
    const senderIsTab = tabs.liveTabIds().some((t) => tabs.webContents(t)?.id === event.sender.id);
    if (!senderIsTab && !isTrustedShell(event.sender)) return;
    runCommand(ctx, id);
  });
  handle('shortcuts/table', 'page', () =>
    unreservedOf(resolveShortcuts(prefs.value.shortcutOverrides)).map((d): [string, string] => [
      d.id,
      d.accelerator,
    ]),
  );
  handle('command/run', 'shell', ({ id, payload }) => {
    runCommand(ctx, id, payload);
    return undefined;
  });
  handle('menu/show', 'shell', ({ kind, id }, event) => {
    showSidebarMenu(ctx, kind, id, event.sender);
    return undefined;
  });
  handle('tab/find', 'shell', (req) => {
    findInTab(ctx, req);
    return undefined;
  });
  handle('tab/stopFind', 'shell', ({ tabId, action }) => {
    stopFind(ctx, tabId, action);
    return undefined;
  });
  handle('suggest/query', 'shell', ({ query, siteId }) =>
    fetchSuggestions(
      siteId
        ? prefs.value.siteSearches.find((s) => s.id === siteId)
        : SEARCH_ENGINES.find((e) => e.id === prefs.value.searchEngineId),
      query,
    ),
  );
  handle('peek/open', 'shell', ({ url, fromTabId }) => {
    ctx.peek.open(url, fromTabId);
    return undefined;
  });
  handle('peek/action', 'shell', ({ action }) => {
    ctx.peek.action(action);
    return undefined;
  });
  handle('little/state', 'shell', (_req, event) => windows.littleFor(event.sender.id)?.state ?? null);
  handle('little/action', 'shell', ({ action, input }, event) => {
    const little = windows.littleFor(event.sender.id);
    if (!little) return undefined;
    if (action === 'navigate') little.navigate(input ?? '');
    else little.action(action);
    return undefined;
  });
  handle('little/sendToMain', 'shell', ({ spaceId }, event) => {
    windows.littleFor(event.sender.id)?.sendToMain(spaceId);
    return undefined;
  });

  handle('history/search', 'internal', ({ query, limit, offset, spaceId }) =>
    ctx.history.search(query, limit ?? 50, offset ?? 0, spaceId),
  );
  handle('history/delete', 'internal', (opts) => {
    ctx.history.delete(opts);
    return undefined;
  });
  handle('omnibox/query', 'internal', ({ query, spaceId }) => {
    const sid = rootSpaceId(store.state, spaceId);
    const input = tokenize(query).join(' ');
    const now = Date.now();
    const inputs = isEphemeralSpace(store.state, sid) ? [] : ctx.history.inputs(input, sid);
    const tokens = tokenize(query);
    const archive = store.state.archive.filter((a) => a.spaceId === sid);
    const archived = tokens.length
      ? archive
          .filter((a) => {
            const hay = normalizeText(`${a.title} ${a.url}`);
            return tokens.every((t) => hay.includes(t));
          })
          .slice(0, 20)
      : [];
    return {
      query,
      history: ctx.history.omniCandidates(
        query,
        sid,
        now,
        inputs.map((i) => i.url).filter((u) => /^https?:/i.test(u)),
      ),
      inputs,
      archived,
      closed: archive.filter((a) => a.reason === 'closed').slice(0, 5),
    };
  });
  handle('omnibox/learn', 'internal', ({ input, url, spaceId }) => {
    const sid = rootSpaceId(store.state, spaceId);
    if (!isEphemeralSpace(store.state, sid)) ctx.history.learnInput(tokenize(input).join(' '), url, sid);
    return undefined;
  });
  handle('archive/search', 'internal', ({ query, limit, spaceId }) => {
    const q = query.trim().toLowerCase();
    const scoped = spaceId ? store.state.archive.filter((a) => a.spaceId === spaceId) : store.state.archive;
    const list = q
      ? scoped.filter((a) => a.title.toLowerCase().includes(q) || a.url.toLowerCase().includes(q))
      : scoped;
    return list.slice(0, limit ?? 200);
  });

  handle('downloads/list', 'internal', () => ctx.downloads.list());
  handle('downloads/action', 'internal', ({ id, action }) => {
    ctx.downloads.action(id, action);
    return undefined;
  });
  handle('downloads/icon', 'shell', async ({ id }) => {
    const item = ctx.downloads.list().find((d) => d.id === id);
    if (!item?.path || !existsSync(item.path)) return null;
    return ctx.library.thumbnail(item.path, 96);
  });
  handle('library/media', 'shell', () => ctx.library.media());
  handle('library/thumbnail', 'shell', ({ path, size }) => ctx.library.thumbnail(path, size));
  handle('library/open', 'shell', ({ path, reveal }) => {
    ctx.library.open(path, reveal === true);
    return undefined;
  });
  handle('library/drag', 'shell', async ({ path }, event) => {
    await ctx.library.drag(path, event.sender);
    return undefined;
  });
  handle('library/visible', 'shell', ({ open }, event) => {
    const mw = windows.byShell(event.sender);
    if (!mw) return undefined;
    mw.libraryOpen = open;
    tabs.layout(mw);
    return undefined;
  });
  handle('downloads/drag', 'shell', async ({ id }, event) => {
    const item = ctx.downloads.list().find((d) => d.id === id);
    if (!item?.path || item.state !== 'completed' || !existsSync(item.path)) return undefined;
    event.sender.startDrag({ file: item.path, icon: await app.getFileIcon(item.path, { size: 'small' }) });
    return undefined;
  });
  handle('downloads/clear', 'internal', () => {
    ctx.downloads.clearFinished();
    return undefined;
  });

  handle('permissions/list', 'internal', () => ctx.permissions.list());
  handle('permissions/set', 'internal', (p) => {
    ctx.permissions.set(p);
    return undefined;
  });
  handle('permissions/remove', 'internal', ({ origin, permission }) => {
    ctx.permissions.remove(origin, permission);
    return undefined;
  });
  handle('permissions/respond', 'shell', ({ id, decision, remember }) => {
    ctx.permissions.respond(id, decision, remember);
    return undefined;
  });
  handle('auth/respond', 'shell', ({ id, username, password }) => {
    ctx.auth.respond(id, username, password);
    return undefined;
  });
  handle('credentials/focus', 'page', (focus, event) => {
    const origin = pageOrigin(event);
    return origin ? ctx.credentials.onFocus(event.sender, origin, focus) : false;
  });
  handle('credentials/key', 'page', ({ key }, event) => ctx.credentials.key(event.sender, key));
  handle('credentials/submitted', 'page', async ({ username, password }, event) => {
    const origin = pageOrigin(event);
    if (origin && typeof username === 'string' && typeof password === 'string')
      await ctx.credentials.onSubmitted(event.sender, origin, username.slice(0, 200), password.slice(0, 500));
    return undefined;
  });
  handle('credentials/list', 'internal', ({ query }) => ctx.credentials.list(query));
  handle('credentials/remove', 'internal', ({ id }) => {
    ctx.credentials.remove(id);
    return undefined;
  });
  handle('credentials/reveal', 'internal', ({ id }) => ctx.credentials.reveal(id));
  handle('credentials/never', 'internal', ({ origin, remove }) => {
    if (origin) ctx.credentials.setNever(origin, true);
    if (remove) ctx.credentials.setNever(remove, false);
    return ctx.credentials.neverList();
  });
  handle('credentials/useFill', 'shell', async ({ tabId, id }) => {
    await ctx.credentials.fill(tabId, id);
    return undefined;
  });
  handle('credentials/respond', 'shell', async ({ id, action }) => {
    await ctx.credentials.respond(id, action);
    return undefined;
  });
  handle('external/respond', 'shell', ({ id, allow, remember }) => {
    ctx.external.respond(id, allow, remember);
    return undefined;
  });
  handle('tab/openPath', 'shell', ({ path }) => {
    if (!path.startsWith('/') && !/^[a-zA-Z]:[\\/]/.test(path)) return null;
    return tabs.openRaw(pathToFileURL(path).toString());
  });
  handle('downloads/pickDir', 'internal', async () => {
    const win = windows.main?.win;
    const opts: Electron.OpenDialogOptions = {
      title: ctx.i18n.t('menu.dialog.downloadFolder'),
      properties: ['openDirectory', 'createDirectory'],
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    const dir = res.canceled ? null : (res.filePaths[0] ?? null);
    if (dir) prefs.set({ downloadDir: dir });
    return dir;
  });
  handle('safebrowsing/allow', 'internal', (_req, event) => {
    const offer = tabs.bypass.accept(event.sender.id, 'unsafe', event.sender.getURL());
    if (offer) ctx.safeBrowsing.allow(offer.host);
    return undefined;
  });
  handle('tab/print', 'internal', ({ tabId }) => {
    tabs.print(tabId);
    return undefined;
  });
  handle('tab/savePage', 'internal', ({ tabId }) => savePageAs(ctx, tabId));
  handle('app/openFile', 'internal', () => openLocalFile(ctx));
  handle('app/defaultBrowser', 'internal', ({ set }) => {
    if (set) {
      app.setAsDefaultProtocolClient('http');
      app.setAsDefaultProtocolClient('https');
    }
    return app.isDefaultProtocolClient('http') && app.isDefaultProtocolClient('https');
  });
  // Clearing is per session so every profile (and the shell's default session) is covered.
  handle('privacy/clear', 'internal', async (req) => {
    const storages: Electron.ClearStorageDataOptions['storages'] = [];
    if (req.cookies) storages.push('cookies');
    if (req.storage) storages.push('localstorage', 'indexdb', 'filesystem', 'serviceworkers', 'cachestorage');
    const sessions = [
      session.defaultSession,
      ...ctx.sessions.allPartitions().map((p) => session.fromPartition(p)),
    ];
    await Promise.all(
      sessions.map(async (ses) => {
        if (storages.length) await ses.clearStorageData({ storages }).catch(() => undefined);
        if (req.cache) await ses.clearCache().catch(() => undefined);
        if (req.cookies) await ses.clearAuthCache().catch(() => undefined);
      }),
    );
    if (req.history) ctx.history.delete({ all: true });
    if (req.downloads) ctx.downloads.clearFinished();
    return undefined;
  });

  handle('boosts/list', 'internal', () => ctx.boosts.list());
  handle('boosts/save', 'internal', async (b) => {
    ctx.boosts.save(b);
    await ctx.boosts.refresh(liveContents(), b.host);
    return undefined;
  });
  handle('boosts/delete', 'internal', async ({ id }) => {
    const host = ctx.boosts.list().find((b) => b.id === id)?.host;
    ctx.boosts.delete(id);
    if (host) await ctx.boosts.refresh(liveContents(), host);
    return undefined;
  });
  handle('boosts/zap', 'shell', async ({ tabId, enable }) => {
    const wc = tabs.webContents(tabId);
    if (wc && enable) {
      const selector = await ctx.boosts.zap(wc);
      const shellWc = windows.main?.win.webContents;
      if (selector && shellWc) emit(shellWc, 'zap/pick', { tabId, selector });
    }
    return undefined;
  });
  handle('boosts/export', 'internal', () => ctx.boosts.exportJson());
  handle('boosts/import', 'internal', ({ json }) => ctx.boosts.importJson(json));

  handle('blocker/stats', 'internal', ({ tabId }) => {
    const wc = tabs.webContents(tabId);
    const tab = store.state.tabs[tabId];
    return ctx.blocker.stats(wc?.getURL() || tab?.url || '', wc?.id);
  });
  handle('blocker/setHost', 'internal', ({ host, enabled }) => {
    ctx.blocker.setHostEnabled(host, enabled);
    return undefined;
  });
  handle('tab/reader', 'internal', async ({ tabId }) => {
    const wc = tabs.webContents(tabId);
    return wc ? extractReadable(wc) : null;
  });

  handle('extensions/list', 'internal', () => ctx.extensions.list());
  handle('extensions/load', 'internal', ({ path }, event) =>
    path && isTrustedShell(event.sender)
      ? ctx.extensions.load(path)
      : ctx.extensions.pickAndLoad(windows.main?.win, ctx.i18n.t('menu.dialog.chooseExtension')),
  );
  handle('extensions/remove', 'internal', async ({ id }) => {
    await ctx.extensions.remove(id);
    return undefined;
  });
  handle('extensions/fromArc', 'internal', () => {
    const installed = new Set(ctx.extensions.list().map((e) => e.id));
    return arcExtensions().map((e) => ({ ...e, installed: installed.has(e.id) }));
  });
  handle('extensions/installFromStore', 'internal', ({ id }) => ctx.extensions.installFromStore(id));
  handle('extensions/openStore', 'internal', () => {
    tabs.openUrl({ input: WEB_STORE_URL, noAtc: true });
    return undefined;
  });
  handle('extensions/popup', 'internal', ({ id }) => {
    const url = ctx.extensions.popupUrl(id);
    if (!url) return false;
    ctx.peek.open(url, tabs.activeTabId() ?? undefined);
    return true;
  });
  handle('theme/fromImage', 'shell', () =>
    pickImageAndExtract(windows.main?.win, {
      title: ctx.i18n.t('menu.dialog.chooseImage'),
      filterName: ctx.i18n.t('menu.dialog.filterImages'),
    }),
  );
  handle('theme/fromImagePath', 'shell', ({ path }) => paletteFromFile(path));

  // Nothing comes from the page: main trusts the certificate it showed the warning for (bypass.ts).
  handle('certificate/trust', 'internal', (_req, event) => {
    tabs.bypass.accept(event.sender.id, 'cert', event.sender.getURL());
    return undefined;
  });

  handle('import/sources', 'internal', () => detectSources());
  handle('import/run', 'internal', ({ source, bookmarks, history, structure, passwords, cookies }) =>
    runImport(ctx, source, bookmarks, history, structure, passwords, cookies),
  );

  handle('export/state', 'internal', () => exportState(ctx));
  handle('export/saveToFile', 'internal', () => saveExportToFile(ctx));
  handle('import/state', 'internal', ({ json }) => {
    importState(ctx, json);
    return undefined;
  });
  handle('import/fromFile', 'internal', () => importFromFile(ctx));

  handle('update/status', 'internal', () => ctx.updater.status);
  handle('update/check', 'internal', () => ctx.updater.check());
  handle('update/install', 'internal', () => {
    ctx.updater.install();
    return undefined;
  });

  handle('app/openExternal', 'internal', async ({ url }) => {
    if (/^(https?|mailto):/i.test(url)) await shell.openExternal(url);
    return undefined;
  });
  handle('app/relaunch', 'internal', () => {
    app.relaunch();
    flushStateNow();
    app.exit(0);
    return undefined;
  });

  const wireWindow = (mw: NonNullable<typeof windows.main>): void => {
    mw.win.webContents.on('render-process-gone', (_e, d) => {
      if (d.reason !== 'clean-exit') mw.win.webContents.reload();
    });
    mw.win.on('enter-full-screen', () => emit(mw.win.webContents, 'window/fullscreen', true));
    mw.win.on('leave-full-screen', () => emit(mw.win.webContents, 'window/fullscreen', false));
    mw.win.on('closed', () => {
      if (ctx.peek.hostIs(mw)) ctx.peek.close();
      overlay.windowClosed(mw);
      tabs.destroyWindowViews(mw.win.id);
    });
  };
  windows.setWindowCreatedListener(wireWindow);
  for (const mw of windows.all()) wireWindow(mw);
}
