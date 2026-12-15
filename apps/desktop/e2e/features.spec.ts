import Database from 'better-sqlite3';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createHttpsServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { expect, launchVela, test, type VelaApp } from './helpers';

const sidebarTab = (vela: VelaApp, id: string) => vela.shell.locator(`[data-tab-id="${id}"]`);

async function evalMain<T>(vela: VelaApp, fn: string): Promise<T> {
  return vela.app.evaluate((_e, code) => {
    const g = globalThis as unknown as { __vela: unknown };
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    return (new Function('__vela', code) as (v: unknown) => T)(g.__vela);
  }, fn);
}

test.describe('favicons', () => {
  test('favicons are cached and served from vela://favicon', async ({ vela, fixtures }) => {
    const id = await vela.openTab(`${fixtures}/page/Icon`);
    await expect.poll(async () => (await vela.state()).tabs[id]?.url).toContain('Icon');
    await expect.poll(async () => (await vela.state()).tabs[id]?.favicon ?? '').toContain('vela://favicon/');
    const img = sidebarTab(vela, id).locator('img');
    await expect(img).toBeVisible();
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  });
});

test.describe('downloads', () => {
  test('tracks a download with progress, shows it in the downloads view and completes', async ({
    vela,
    fixtures,
  }) => {
    const id = await vela.openTab(`${fixtures}/page/Dl`);
    await vela.tabPage('/page/Dl');
    await evalMain(
      vela,
      `__vela.ctx.tabs.webContents(${JSON.stringify(id)}).downloadURL(${JSON.stringify(`${fixtures}/download/blob.bin`)})`,
    );
    await vela.shell.getByTestId('downloads-toggle').click();
    const panel = vela.shell.getByTestId('downloads-view');
    await expect(panel).toBeVisible();
    const item = panel.getByTestId('download-item');
    await expect(item).toHaveCount(1);
    await expect(item).toHaveAttribute('data-state', 'completed');
    await expect(item).toContainText('blob.bin');
    await vela.shot('30-downloads');
    const list = await evalMain<{ path: string; receivedBytes: number }[]>(
      vela,
      'return __vela.ctx.downloads.list()',
    );
    expect(list[0]?.receivedBytes).toBe(2 * 1024 * 1024);
    expect(readFileSync(list[0]?.path ?? '').length).toBe(2 * 1024 * 1024);
    rmSync(list[0]?.path ?? '', { force: true });
  });
});

test.describe('permissions', () => {
  test('prompts once, remembers the decision and lists it', async ({ vela, fixtures }) => {
    await vela.openTab(`${fixtures}/page/Perm`);
    const page = await vela.tabPage('/page/Perm');
    const req = page.evaluate(() => Notification.requestPermission());
    const overlay = await vela.overlay();
    await expect(overlay.getByTestId('permission-prompt')).toBeVisible();
    await expect(overlay.getByTestId('permission-prompt')).toContainText('notifications');
    await vela.shot('31-permission-prompt');
    await overlay.getByTestId('permission-allow').click();
    expect(await req).toBe('granted');
    await vela.overlayHidden();
    expect(await page.evaluate(() => Notification.permission)).toBe('granted');
    const list = await evalMain<{ origin: string; permission: string; decision: string }[]>(
      vela,
      'return __vela.ctx.permissions.list()',
    );
    expect(list).toEqual([expect.objectContaining({ permission: 'notifications', decision: 'allow' })]);
    // second request is answered from storage without a prompt
    expect(await page.evaluate(() => Notification.requestPermission())).toBe('granted');
    await expect(overlay.getByTestId('permission-prompt')).toHaveCount(0);
  });

  test('screen sharing allowed without remembering asks once', async ({ vela, fixtures }) => {
    await vela.openTab(`${fixtures}/page/Share`);
    const page = await vela.tabPage('/page/Share');
    // getDisplayMedia needs a user gesture; whether the capture itself works on the runner is
    // not the point, only how many times Vela asks.
    await page.evaluate(() => {
      const w = window as unknown as { shared?: Promise<string> };
      document.getElementById('link')?.remove();
      const button = document.createElement('button');
      button.id = 'share';
      button.textContent = 'share';
      button.onclick = () => {
        const settled = navigator.mediaDevices.getDisplayMedia({ video: true }).then(
          (stream) => {
            for (const track of stream.getTracks()) track.stop();
            return 'ok';
          },
          (err: Error) => `error:${err.name}`,
        );
        w.shared = Promise.race([
          settled,
          new Promise<string>((resolve) => setTimeout(() => resolve('timeout'), 8000)),
        ]);
      };
      document.body.prepend(button);
    });
    await page.click('#share');
    const overlay = await vela.overlay();
    const prompt = overlay.getByTestId('permission-prompt');
    await expect(prompt).toBeVisible();
    await expect(prompt).not.toContainText('microphone');
    await prompt.getByRole('checkbox').uncheck();
    await overlay.getByTestId('permission-allow').click();
    await page.evaluate(() => (window as unknown as { shared: Promise<string> }).shared);
    await expect(prompt).toHaveCount(0);
    const list = await evalMain<unknown[]>(vela, 'return __vela.ctx.permissions.list()');
    expect(list).toEqual([]);
  });

  test('geolocation is denied when the user blocks', async ({ vela, fixtures }) => {
    await vela.openTab(`${fixtures}/page/Geo`);
    const page = await vela.tabPage('/page/Geo');
    const result = page.evaluate(
      () =>
        new Promise<string>((resolve) => {
          navigator.geolocation.getCurrentPosition(
            () => resolve('ok'),
            (err) => resolve(`denied:${err.code}`),
            { timeout: 8000 },
          );
        }),
    );
    const overlay = await vela.overlay();
    await expect(overlay.getByTestId('permission-prompt')).toBeVisible();
    await overlay.getByTestId('permission-deny').click();
    expect(await result).toMatch(/^denied/);
  });
});

test.describe('memory saver', () => {
  test('a sleeping tab frees its WebContents and restores url + scroll on wake', async ({
    vela,
    fixtures,
  }) => {
    const a = await vela.openTab(`${fixtures}/page/Sleepy`);
    const page = await vela.tabPage('/page/Sleepy');
    await page.evaluate(() => window.scrollTo(0, 120));
    await vela.openTab(`${fixtures}/page/Other`);
    await evalMain(vela, `return __vela.ctx.tabs.sleep(${JSON.stringify(a)})`);
    await expect.poll(async () => (await vela.state()).tabs[a]?.sleeping).toBe(true);
    expect(
      ((await vela.state()).tabs[a] as unknown as { scrollY: number }).scrollY,
      'the scroll position is saved with the sleeping tab',
    ).toBeGreaterThan(100);
    expect(
      await evalMain<boolean>(vela, `return __vela.ctx.tabs.webContents(${JSON.stringify(a)}) === undefined`),
    ).toBe(true);
    await expect(sidebarTab(vela, a)).toHaveClass(/sleeping/);
    await vela.shot('32-sleeping-tab');
    await sidebarTab(vela, a).click();
    await expect.poll(async () => (await vela.state()).tabs[a]?.sleeping).toBe(false);
    const woken = await vela.tabPage('/page/Sleepy');
    await expect.poll(() => woken.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  });

  test('the sweeper sleeps idle background tabs but never the visible, audible or always-active ones', async ({
    vela,
    fixtures,
  }) => {
    const a = await vela.openTab(`${fixtures}/page/Idle`);
    const b = await vela.openTab(`${fixtures}/page/Keep`);
    const c = await vela.openTab(`${fixtures}/page/Front`);
    await evalMain(
      vela,
      `__vela.ctx.store.dispatch({ type: 'tab/update', id: ${JSON.stringify(b)}, patch: { alwaysActive: true } });
       const old = Date.now() - 60 * 60_000;
       for (const id of [${JSON.stringify(a)}, ${JSON.stringify(b)}, ${JSON.stringify(c)}]) __vela.ctx.store.dispatch({ type: 'tab/update', id, patch: { lastActiveAt: old } });`,
    );
    await evalMain(vela, '__vela.ctx.prefs.set({ memorySaverMinutes: 1 })');
    // The sweeper skips tabs that are still loading, so poll it like the 30 s timer would.
    await expect
      .poll(async () => {
        await evalMain(vela, '__vela.sweep()');
        return (await vela.state()).tabs[a]?.sleeping;
      })
      .toBe(true);
    const st = await vela.state();
    expect(st.tabs[b]?.sleeping).toBe(false);
    expect(st.tabs[c]?.sleeping).toBe(false);
  });

  test('auto-archive moves stale Today tabs to the archive', async ({ vela, fixtures }) => {
    const a = await vela.openTab(`${fixtures}/page/Stale`);
    await vela.openTab(`${fixtures}/page/Fresh`);
    await evalMain(
      vela,
      `__vela.ctx.store.dispatch({ type: 'tab/update', id: ${JSON.stringify(a)}, patch: { lastActiveAt: Date.now() - 48 * 3_600_000 } });
       __vela.ctx.store.dispatch({ type: 'maintenance/autoArchive', now: Date.now(), maxAgeMs: 24 * 3_600_000 });`,
    );
    const st = await vela.state();
    expect(st.tabs[a]).toBeUndefined();
    expect(st.archive[0]?.reason).toBe('auto');
  });
});

test.describe('auto picture-in-picture', () => {
  test('a playing video pops out when the tab is hidden and comes back when shown', async ({ fixtures }) => {
    // Auto-PiP is YouTube-only; the fixture host is allowed through the env override.
    const vela = await launchVela({ fixtures, env: { VELA_AUTOPIP_HOST: new URL(fixtures).hostname } });
    try {
      const v = await vela.openTab(`${fixtures}/video.html`);
      const page = await vela.tabPage('/video.html');
      await expect.poll(() => page.evaluate(() => !document.querySelector('video')?.paused)).toBe(true);
      await vela.openTab(`${fixtures}/page/Away`);
      await expect
        .poll(() => page.evaluate(() => !!document.pictureInPictureElement), { timeout: 8000 })
        .toBe(true);
      await sidebarTab(vela, v).click();
      await expect.poll(() => page.evaluate(() => !!document.pictureInPictureElement)).toBe(false);
    } finally {
      await vela.close();
    }
  });

  test('ordinary sites never pop out automatically', async ({ vela, fixtures }) => {
    await vela.openTab(`${fixtures}/video.html`);
    const page = await vela.tabPage('/video.html');
    await expect.poll(() => page.evaluate(() => !document.querySelector('video')?.paused)).toBe(true);
    await vela.openTab(`${fixtures}/page/Away`);
    await new Promise((r) => setTimeout(r, 1500));
    expect(await page.evaluate(() => !!document.pictureInPictureElement)).toBe(false);
  });
});

test.describe('boosts', () => {
  test('per-host CSS is injected and Zap hides the picked element permanently', async ({
    vela,
    fixtures,
  }) => {
    const id = await vela.openTab(`${fixtures}/page/Boosted`);
    const page = await vela.tabPage('/page/Boosted');
    const host = new URL(fixtures).hostname;
    await evalMain(
      vela,
      `__vela.ctx.boosts.save({ id: 'b1', host: ${JSON.stringify(host)}, enabled: true, css: 'h1 { color: rgb(255, 0, 0) !important; }', js: 'document.title = "boosted"', zapped: [], font: null, updatedAt: 0 });`,
    );
    await vela.command('reload');
    await expect
      .poll(() =>
        page
          .evaluate(() => {
            const h1 = document.querySelector('h1');
            return h1 ? getComputedStyle(h1).color : '';
          })
          .catch(() => ''),
      )
      .toBe('rgb(255, 0, 0)');
    await expect.poll(() => page.title().catch(() => '')).toBe('boosted');

    const zapping = evalMain<string | null>(
      vela,
      `return __vela.ctx.boosts.zap(__vela.ctx.tabs.webContents(${JSON.stringify(id)}))`,
    );
    await page.waitForFunction(() => !!document.getElementById('__vela-zap'));
    const link = page.locator('#link');
    await link.hover();
    await link.click({ force: true });
    const selector = await zapping;
    expect(selector).toBe('#link');
    await expect(link).toBeHidden();
    await vela.command('reload');
    await page.waitForLoadState('domcontentloaded');
    await expect(page.locator('#link')).toBeHidden();
    const boosts = await evalMain<{ zapped: string[] }[]>(vela, 'return __vela.ctx.boosts.list()');
    expect(boosts[0]?.zapped).toEqual(['#link']);
    const json = await evalMain<string>(vela, 'return __vela.ctx.boosts.exportJson()');
    expect((JSON.parse(json) as { boosts: unknown[] }).boosts).toHaveLength(1);
  });
});

test.describe('import & export', () => {
  test('imports bookmarks and history from a Chrome profile', async ({ fixtures }) => {
    const root = mkdtempSync(join(tmpdir(), 'vela-chrome-'));
    const profile = join(root, 'chrome', 'Default');
    mkdirSync(profile, { recursive: true });
    writeFileSync(
      join(profile, 'Bookmarks'),
      JSON.stringify({
        roots: {
          bookmark_bar: {
            type: 'folder',
            name: 'Bookmarks bar',
            children: [
              { type: 'url', name: 'Docs', url: `${fixtures}/page/Docs` },
              {
                type: 'folder',
                name: 'Work',
                children: [{ type: 'url', name: 'Mail', url: `${fixtures}/page/Mail` }],
              },
            ],
          },
          other: { type: 'folder', name: 'Other', children: [] },
        },
      }),
    );
    const db = new Database(join(profile, 'History'));
    db.exec(
      'CREATE TABLE urls (id INTEGER PRIMARY KEY, url TEXT, title TEXT, visit_count INTEGER, typed_count INTEGER, last_visit_time INTEGER, hidden INTEGER DEFAULT 0)',
    );
    const chromeTime = (Date.now() + 11644473600000) * 1000;
    db.prepare(
      'INSERT INTO urls (url, title, visit_count, typed_count, last_visit_time) VALUES (?, ?, ?, ?, ?)',
    ).run('https://example.com/a', 'A', 3, 0, chromeTime);
    db.prepare(
      'INSERT INTO urls (url, title, visit_count, typed_count, last_visit_time) VALUES (?, ?, ?, ?, ?)',
    ).run('https://example.com/b', 'B', 1, 0, chromeTime - 1000);
    db.close();
    const vela = await launchVela({ fixtures, env: { VELA_IMPORT_ROOT: root } });
    try {
      const sources = await evalMain<{ id: string; available: boolean }[]>(
        vela,
        'return __vela.importer.detectSources()',
      );
      expect(sources.find((s) => s.id === 'chrome')?.available).toBe(true);
      const result = await evalMain<{ bookmarks: number; history: number }>(
        vela,
        "return __vela.importer.runImport('chrome', true, true)",
      );
      expect(result).toEqual({ bookmarks: 2, history: 2 });
      const st = await vela.state();
      const folders = Object.values(st.folders);
      expect(folders.map((f) => f.name).sort()).toEqual(['Bookmarks bar', 'Work']);
      const work = folders.find((f) => f.name === 'Work');
      expect(work?.children.map((c) => st.tabs[c]?.url)).toEqual([`${fixtures}/page/Mail`]);
      expect(Object.values(st.tabs).every((t) => t.kind === 'pinned')).toBe(true);
      const history = await vela.app.evaluate(() => {
        const g = globalThis as unknown as {
          __vela: { ctx: { history: { search: (q: string) => { url: string }[] } } };
        };
        return g.__vela.ctx.history.search('example.com');
      });
      expect(history.map((h) => h.url).sort()).toEqual(['https://example.com/a', 'https://example.com/b']);
      await expect(vela.shell.locator('[data-dnd-type="folder"]')).toHaveCount(2);
      await vela.shot('33-import');
    } finally {
      await vela.close();
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('imports the whole Arc sidebar: spaces, pinned folders, today tabs and favorites', async ({
    fixtures,
  }) => {
    const root = mkdtempSync(join(tmpdir(), 'vela-arc-'));
    mkdirSync(join(root, 'arc'), { recursive: true });
    const item = (
      id: string,
      parentID: string | null,
      childrenIds: string[],
      data: Record<string, unknown>,
      title: string | null = null,
    ): unknown[] => [id, { id, parentID, childrenIds, title, createdAt: 700000000, data }];
    const tab = (id: string, parent: string, url: string, title: string): unknown[] =>
      item(id, parent, [], { tab: { savedURL: url, savedTitle: title, timeLastActiveAt: 700000000 } });
    const container = (id: string, spaceId: string, children: string[]): unknown[] =>
      item(id, null, children, { itemContainer: { containerType: { spaceItems: { _0: spaceId } } } });
    const sidebar = {
      version: 1,
      sidebar: {
        containers: [
          { global: {} },
          {
            spaces: [
              'space-work',
              {
                id: 'space-work',
                title: 'Work',
                containerIDs: ['unpinned', 'work-unpinned', 'pinned', 'work-pinned'],
                customInfo: { iconType: { emoji: 128187, emoji_v2: '💻' } },
                profile: { default: true },
              },
              'space-play',
              {
                id: 'space-play',
                title: 'Play',
                containerIDs: ['unpinned', 'play-unpinned', 'pinned', 'play-pinned'],
                customInfo: { iconType: { emoji_v2: '🎮' } },
                profile: { default: true },
              },
            ],
            items: [
              ...container('work-pinned', 'space-work', ['folder-docs', 'tab-mail']),
              ...item('folder-docs', 'work-pinned', ['tab-docs'], { list: {} }, 'Docs'),
              ...tab('tab-docs', 'folder-docs', `${fixtures}/page/ArcDocs`, 'Arc docs'),
              ...tab('tab-mail', 'work-pinned', `${fixtures}/page/ArcMail`, 'Arc mail'),
              ...container('work-unpinned', 'space-work', ['tab-today']),
              ...tab('tab-today', 'work-unpinned', `${fixtures}/page/ArcToday`, 'Arc today'),
              ...container('play-pinned', 'space-play', []),
              ...container('play-unpinned', 'space-play', ['tab-game']),
              ...tab('tab-game', 'play-unpinned', `${fixtures}/page/ArcGame`, 'Arc game'),
              ...item('top-default', null, ['fav-1'], {
                itemContainer: { containerType: { topApps: { _0: { default: true } } } },
              }),
              ...tab('fav-1', 'top-default', `${fixtures}/page/ArcFav`, 'Arc favorite'),
            ],
            topAppsContainerIDs: [{ default: true }, 'top-default'],
          },
        ],
      },
    };
    writeFileSync(join(root, 'arc', 'StorableSidebar.json'), JSON.stringify(sidebar));
    const vela = await launchVela({ fixtures, env: { VELA_IMPORT_ROOT: root } });
    try {
      const sources = await evalMain<{ id: string; available: boolean; structure: boolean }[]>(
        vela,
        'return __vela.importer.detectSources()',
      );
      expect(sources.find((s) => s.id === 'arc')).toMatchObject({ available: true, structure: true });
      const result = await evalMain<Record<string, number>>(
        vela,
        "return __vela.importer.runImport('arc', true, true, true)",
      );
      expect(result).toMatchObject({ spaces: 2, bookmarks: 2, todayTabs: 2, favorites: 1 });
      const st = await vela.state();
      const spaces = Object.values(st.spaces);
      expect(spaces.map((s) => `${s.emoji} ${s.name}`)).toEqual(
        expect.arrayContaining(['💻 Work', '🎮 Play']),
      );
      const work = spaces.find((s) => s.name === 'Work');
      const docs = Object.values(st.folders).find((f) => f.name === 'Docs');
      expect(docs?.spaceId).toBe(work?.id);
      expect(docs?.children.map((c) => st.tabs[c]?.url)).toEqual([`${fixtures}/page/ArcDocs`]);
      const byUrl = (u: string) => Object.values(st.tabs).find((t) => t.url === `${fixtures}/page/${u}`);
      expect(byUrl('ArcMail')).toMatchObject({ kind: 'pinned', spaceId: work?.id });
      expect(byUrl('ArcToday')).toMatchObject({ kind: 'today', spaceId: work?.id });
      expect(byUrl('ArcGame')).toMatchObject({ kind: 'today' });
      expect(byUrl('ArcFav')).toMatchObject({ kind: 'favorite' });
      await evalMain(vela, `__vela.ctx.activateSpace(${JSON.stringify(work?.id)})`);
      await expect(vela.shell.locator('[data-dnd-type="folder"]')).toHaveCount(1);
      await vela.shot('34-import-arc');
    } finally {
      await vela.close();
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('export → import round-trips the whole state', async ({ vela, fixtures }) => {
    const a = await vela.openTab(`${fixtures}/page/Exported`);
    await vela.command('pinTab');
    await expect.poll(async () => (await vela.state()).tabs[a]?.kind).toBe('pinned');
    const json = await evalMain<string>(vela, 'return __vela.exporter.exportState(__vela.ctx)');
    const bundle = JSON.parse(json) as { format: string; state: { tabs: Record<string, unknown> } };
    expect(bundle.format).toBe('vela-export');
    expect(Object.keys(bundle.state.tabs)).toEqual([a]);
    await vela.command('closeTab');
    await evalMain(
      vela,
      `__vela.ctx.store.dispatch({ type: 'tab/close', id: ${JSON.stringify(a)}, now: Date.now() })`,
    );
    await expect.poll(async () => Object.keys((await vela.state()).tabs).length).toBe(0);
    await evalMain(vela, `__vela.exporter.importState(__vela.ctx, ${JSON.stringify(json)})`);
    await expect.poll(async () => Object.keys((await vela.state()).tabs)).toEqual([a]);
    await expect(sidebarTab(vela, a)).toBeVisible();
  });
});

/** Local https server with a self-signed certificate (never trusted by Chromium). */
async function startSelfSignedServer(): Promise<{ url: string; close: () => void }> {
  const dir = mkdtempSync(join(tmpdir(), 'vela-cert-'));
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      join(dir, 'k.pem'),
      '-out',
      join(dir, 'c.pem'),
      '-subj',
      '/CN=localhost',
      '-days',
      '1',
    ],
    { stdio: 'ignore' },
  );
  const server = createHttpsServer(
    { key: readFileSync(join(dir, 'k.pem')), cert: readFileSync(join(dir, 'c.pem')) },
    (req, res) => {
      if (req.url?.endsWith('.png')) {
        res.writeHead(200, { 'Content-Type': 'image/png' });
        res.end(Buffer.alloc(8));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<title>Secure</title><h1 id="secure">secure page</h1>');
    },
  );
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return {
    url: `https://localhost:${(server.address() as AddressInfo).port}/`,
    close: () => {
      server.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

test.describe('certificate errors', () => {
  test('shows an interstitial for a self-signed certificate and lets the user proceed', async ({ vela }) => {
    const { url, close } = await startSelfSignedServer();
    try {
      await evalMain(vela, `__vela.ctx.tabs.openUrl({ input: ${JSON.stringify(url)}, noAtc: true })`);
      const page = await vela.tabPage('vela://error');
      await expect(page.getByTestId('error-cert')).toBeVisible();
      await expect(page.getByTestId('error-cert')).toContainText('localhost');
      await vela.shot('34-certificate-interstitial');
      await page.getByTestId('cert-proceed').click();
      const secure = await vela.tabPage('https://localhost');
      await expect(secure.locator('#secure')).toHaveText('secure page');
    } finally {
      close();
    }
  });

  test('a redirect into a bad certificate still shows the interstitial', async ({ vela, fixtures }) => {
    const { url, close } = await startSelfSignedServer();
    try {
      await vela.openTab(`${fixtures}/page/Redirector`);
      const page = await vela.tabPage('/page/Redirector');
      await page.evaluate((to) => {
        location.href = `/redirect?to=${encodeURIComponent(to)}`;
      }, url);
      const error = await vela.tabPage('vela://error');
      await expect(error.getByTestId('error-cert')).toBeVisible();
      await expect(error.getByTestId('error-cert')).toContainText('localhost');
    } finally {
      close();
    }
  });
});

test.describe('profiles', () => {
  test('spaces attached to different profiles do not share cookies', async ({ vela, fixtures }) => {
    await vela.openTab(`${fixtures}/page/CookieA`);
    const a = await vela.tabPage('/page/CookieA');
    await a.evaluate(() => {
      document.cookie = 'vela_profile=alpha; path=/';
    });
    await evalMain(
      vela,
      `const { createProfile, createSpace } = __vela.core;
       const p = createProfile('Work', '#ff0000', 'p-work');
       __vela.ctx.store.dispatch({ type: 'profile/create', profile: p });
       const s = createSpace({ id: 's-work', name: 'Work', profileId: p.id });
       __vela.ctx.store.dispatch({ type: 'space/create', space: s });
       __vela.ctx.store.dispatch({ type: 'space/activate', id: s.id, now: Date.now() });
       __vela.ctx.tabs.openUrl({ input: ${JSON.stringify(`${fixtures}/page/CookieB`)}, spaceId: s.id, noAtc: true });`,
    );
    const b = await vela.tabPage('/page/CookieB');
    expect(await b.evaluate(() => document.cookie)).toBe('');
    const partitions = await evalMain<string[]>(vela, 'return __vela.ctx.sessions.allPartitions()');
    expect(partitions.sort()).toEqual(['persist:default', 'persist:profile-p-work']);
  });
});

test.describe('review fixes', () => {
  test('window.open popups keep their opener (OAuth-style flows) in a child window', async ({
    vela,
    fixtures,
  }) => {
    await vela.openTab(`${fixtures}/page/Opener`);
    const page = await vela.tabPage('/page/Opener');
    const result = await page.evaluate((base) => {
      const w = window.open(`${base}/page/Popup`, 'popup', 'width=400,height=400');
      return { hasWindow: !!w, opener: !!w && w.opener === window };
    }, fixtures);
    expect(result.hasWindow).toBe(true);
    const popup = await vela.tabPage('/page/Popup');
    await expect.poll(() => popup.evaluate(() => !!window.opener).catch(() => false)).toBe(true);
    expect(result.opener).toBe(true);
    // Popups are real child windows (Chrome-like); plain links still become tabs.
    await expect
      .poll(() => vela.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), {
        timeout: 15_000,
      })
      .toBeGreaterThanOrEqual(2);
    expect(Object.values((await vela.state()).tabs).length).toBe(1);
    await popup.close().catch(() => undefined);
  });

  test('a subresource with a bad certificate is blocked without replacing the page', async ({
    vela,
    fixtures,
  }) => {
    const { url, close } = await startSelfSignedServer();
    try {
      await vela.openTab(`${fixtures}/page/Subres`);
      const page = await vela.tabPage('/page/Subres');
      const loaded = await page.evaluate(
        (src) =>
          new Promise<string>((resolve) => {
            const img = document.createElement('img');
            img.onload = () => resolve('loaded');
            img.onerror = () => resolve('error');
            img.src = src;
            document.body.appendChild(img);
          }),
        `${url}x.png`,
      );
      expect(loaded).toBe('error');
      await new Promise((r) => setTimeout(r, 500));
      expect(page.url()).toContain('/page/Subres');
      await expect(page.getByTestId('heading')).toHaveText('Subres');
    } finally {
      close();
    }
  });

  test('a permission request waits for the open command bar instead of replacing it', async ({
    vela,
    fixtures,
  }) => {
    await vela.openTab(`${fixtures}/page/Perm2`);
    const page = await vela.tabPage('/page/Perm2');
    await vela.command('newTab');
    const overlay = await vela.overlay();
    await expect(overlay.getByTestId('command-bar')).toBeVisible();
    const req = page.evaluate(() => Notification.requestPermission());
    await new Promise((r) => setTimeout(r, 500));
    await expect(overlay.getByTestId('command-bar')).toBeVisible();
    await expect(overlay.getByTestId('permission-prompt')).toHaveCount(0);
    await overlay.keyboard.press('Escape');
    await expect(overlay.getByTestId('permission-prompt')).toBeVisible();
    await overlay.getByTestId('permission-allow').click();
    expect(await req).toBe('granted');
  });

  test('favicons are only served with the per-launch token', async ({ vela, fixtures }) => {
    const id = await vela.openTab(`${fixtures}/page/FavToken`);
    await expect.poll(async () => (await vela.state()).tabs[id]?.favicon ?? '').toContain('vela://favicon/');
    const page = await vela.tabPage('/page/FavToken');
    const host = new URL(fixtures).host;
    const probe = (src: string) =>
      page.evaluate(
        (s) =>
          new Promise<string>((resolve) => {
            const img = document.createElement('img');
            img.referrerPolicy = 'no-referrer';
            img.onload = () => resolve('loaded');
            img.onerror = () => resolve('error');
            img.src = s;
          }),
        src,
      );
    expect(await probe(`vela://favicon/${host}`)).toBe('error');
    expect(await probe(`vela://favicon/deadbeef/${host}`)).toBe('error');
    const token = await evalMain<string>(vela, 'return __vela.ctx.favicons.token');
    const stored = (await vela.state()).tabs[id]?.favicon ?? '';
    const served = await vela.app.evaluate(
      ({ net }, u) => net.fetch(u).then((r) => r.status),
      stored.replace('vela://favicon/', `vela://favicon/${token}/`),
    );
    expect(served).toBe(200);
  });

  test('unreserved shortcuts reach Vela only when the page lets them through', async ({ vela, fixtures }) => {
    await vela.openTab(`${fixtures}/page/Keys`);
    const page = await vela.tabPage('/page/Keys');
    const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
    await page.keyboard.press(`${mod}+S`);
    await expect
      .poll(() =>
        vela.app.evaluate(() => {
          const g = globalThis as unknown as {
            __vela: { ctx: { windows: { main: { layout: { sidebarVisible: boolean } } } } };
          };
          return g.__vela.ctx.windows.main.layout.sidebarVisible;
        }),
      )
      .toBe(false);
    await page.evaluate(() => window.addEventListener('keydown', (e) => e.preventDefault()));
    await page.keyboard.press(`${mod}+S`);
    await new Promise((r) => setTimeout(r, 500));
    const stillHidden = await vela.app.evaluate(() => {
      const g = globalThis as unknown as {
        __vela: { ctx: { windows: { main: { layout: { sidebarVisible: boolean } } } } };
      };
      return !g.__vela.ctx.windows.main.layout.sidebarVisible;
    });
    expect(stillHidden).toBe(true);
  });

  test('the second profile session gets the content blocker too', async ({ vela, fixtures }) => {
    await evalMain(
      vela,
      `const { createProfile, createSpace } = __vela.core;
       const p = createProfile('Blocked', '#ff0000', 'p-blocked');
       __vela.ctx.store.dispatch({ type: 'profile/create', profile: p });
       const s = createSpace({ id: 's-blocked', name: 'Blocked', profileId: p.id });
       __vela.ctx.store.dispatch({ type: 'space/create', space: s });
       __vela.ctx.store.dispatch({ type: 'space/activate', id: s.id, now: Date.now() });
       __vela.ctx.tabs.openUrl({ input: ${JSON.stringify(`${fixtures}/page/ProfileTab`)}, spaceId: s.id, noAtc: true });`,
    );
    const page = await vela.tabPage('/page/ProfileTab');
    await expect(page.getByTestId('heading')).toHaveText('ProfileTab');
    // The engine loads lazily with the first tab session; both sessions must end up wired.
    await expect
      .poll(() =>
        evalMain<boolean>(
          vela,
          "return __vela.ctx.blocker.status === 'ready' && __vela.ctx.sessions.allPartitions().includes('persist:profile-p-blocked')",
        ),
      )
      .toBe(true);
  });
});

test.describe('daily-driver compatibility', () => {
  test('HTTP basic auth shows a sign-in prompt and the credentials reach the server', async ({
    vela,
    fixtures,
  }) => {
    await evalMain(
      vela,
      `__vela.ctx.tabs.openUrl({ input: ${JSON.stringify(`${fixtures}/auth`)}, noAtc: true })`,
    );
    const overlay = await vela.overlay();
    await expect(overlay.getByTestId('auth-prompt')).toBeVisible();
    await expect(overlay.getByTestId('auth-prompt')).toContainText('Vela test');
    await vela.shot('70-auth-prompt');
    await overlay.getByTestId('auth-username').fill('user');
    await overlay.getByTestId('auth-password').fill('pass');
    await overlay.getByTestId('auth-submit').click();
    const page = await vela.tabPage('/auth');
    await expect(page.locator('#authed')).toHaveText('welcome user');
    await vela.overlayHidden();
  });

  test('cancelling the auth prompt leaves the page on its 401', async ({ vela, fixtures }) => {
    await evalMain(
      vela,
      `__vela.ctx.tabs.openUrl({ input: ${JSON.stringify(`${fixtures}/auth`)}, noAtc: true })`,
    );
    const overlay = await vela.overlay();
    await expect(overlay.getByTestId('auth-prompt')).toBeVisible();
    await overlay.getByTestId('auth-cancel').click();
    const page = await vela.tabPage('/auth');
    await expect(page.locator('#denied')).toHaveText('denied');
  });

  test('a private space keeps cookies in memory, records no history and drops its tabs on restart', async ({
    fixtures,
  }) => {
    const userData = mkdtempSync(join(tmpdir(), 'vela-private-'));
    const vela = await launchVela({ fixtures, userData });
    try {
      await evalMain(
        vela,
        `const { createProfile, createSpace } = __vela.core;
         const p = createProfile('Private', '#333333', 'p-private', true);
         __vela.ctx.store.dispatch({ type: 'profile/create', profile: p });
         const s = createSpace({ id: 's-private', name: 'Private', profileId: p.id });
         __vela.ctx.store.dispatch({ type: 'space/create', space: s });
         __vela.ctx.store.dispatch({ type: 'space/activate', id: s.id, now: Date.now() });
         __vela.ctx.tabs.openUrl({ input: ${JSON.stringify(`${fixtures}/page/Secret`)}, spaceId: s.id, noAtc: true });`,
      );
      const page = await vela.tabPage('/page/Secret');
      await page.evaluate(() => {
        document.cookie = 'vela_private=1; path=/';
      });
      await expect(vela.shell.getByTestId('space-name')).toHaveAttribute('data-private', 'true');
      await vela.shot('71-private-space');
      const partitions = await evalMain<string[]>(vela, 'return __vela.ctx.sessions.allPartitions()');
      expect(partitions).toContain('private-p-private');
      const history = await evalMain<{ url: string }[]>(
        vela,
        "return __vela.ctx.history.search('Secret', 10)",
      );
      expect(history.filter((h) => h.url.includes('/page/Secret'))).toEqual([]);
      const stored = await evalMain<string | null>(
        vela,
        "return __vela.ctx.sessions.get('private-p-private').storagePath",
      );
      expect(stored).toBeNull();
      await new Promise((r) => setTimeout(r, 400));
    } finally {
      await vela.close();
    }
    // Relaunch: the private tab is gone, the space itself stays.
    const again = await launchVela({ fixtures, userData });
    try {
      const st = await again.state();
      expect(st.spaces['s-private']).toBeDefined();
      expect(Object.values(st.tabs).some((t) => t.url.includes('/page/Secret'))).toBe(false);
    } finally {
      await again.close();
      rmSync(userData, { recursive: true, force: true });
    }
  });

  test('clear browsing data wipes cookies and history', async ({ vela, fixtures }) => {
    await vela.openTab(`${fixtures}/page/Cookie`);
    const page = await vela.tabPage('/page/Cookie');
    await page.evaluate(() => {
      document.cookie = 'vela_keep=1; path=/';
    });
    await expect
      .poll(
        async () =>
          (await evalMain<{ url: string }[]>(vela, "return __vela.ctx.history.search('Cookie', 10)")).length,
      )
      .toBeGreaterThan(0);
    await vela.openTab('vela://settings');
    const settings = await vela.tabPage('vela://settings');
    await settings.getByTestId('settings-clear-data').click();
    await settings.getByTestId('settings-clear-confirm').click();
    await expect
      .poll(
        async () =>
          (await evalMain<{ url: string }[]>(vela, "return __vela.ctx.history.search('Cookie', 10)")).length,
      )
      .toBe(0);
    expect(await page.evaluate(() => document.cookie)).toBe('');
  });

  test('view source opens the page source in a new tab', async ({ vela, fixtures }) => {
    await vela.openTab(`${fixtures}/page/Source`);
    await vela.command('viewSource');
    await expect
      .poll(async () =>
        Object.values((await vela.state()).tabs).some((t) => t.url.startsWith('view-source:')),
      )
      .toBe(true);
    // view-source: pages are neither Playwright pages nor scriptable; check the committed URL in main.
    await expect
      .poll(() =>
        evalMain<string>(
          vela,
          `const t = Object.values(__vela.ctx.store.state.tabs).find((x) => x.url.startsWith('view-source:'));
           const wc = t && __vela.ctx.tabs.webContents(t.id);
           return wc && !wc.isLoading() ? wc.getURL() : '';`,
        ),
      )
      .toMatch(/^view-source:http:\/\/127\.0\.0\.1:\d+\/page\/Source$/);
  });

  test('PDFs open inline instead of downloading', async ({ vela, fixtures }) => {
    await evalMain(
      vela,
      `__vela.ctx.tabs.openUrl({ input: ${JSON.stringify(`${fixtures}/doc.pdf`)}, noAtc: true })`,
    );
    await expect
      .poll(async () => Object.values((await vela.state()).tabs).some((t) => t.url.endsWith('/doc.pdf')))
      .toBe(true);
    await new Promise((r) => setTimeout(r, 1200));
    const downloads = await evalMain<unknown[]>(vela, 'return __vela.ctx.downloads.list()');
    expect(downloads).toEqual([]);
    const url = await evalMain<string>(
      vela,
      "const id = Object.values(__vela.ctx.store.state.tabs).find(t => t.url.endsWith('/doc.pdf')).id; return __vela.ctx.tabs.webContents(id).getURL()",
    );
    expect(url).toContain('/doc.pdf');
  });

  test('links to other apps ask before leaving the browser', async ({ vela, fixtures }) => {
    await vela.openTab(`${fixtures}/external`);
    const page = await vela.tabPage('/external');
    await page.click('#zoom', { noWaitAfter: true });
    const overlay = await vela.overlay();
    await expect(overlay.getByTestId('external-prompt')).toBeVisible();
    await expect(overlay.getByTestId('external-prompt')).toContainText('zoommtg');
    await vela.shot('72-external-prompt');
    await overlay.getByTestId('external-deny').click();
    await vela.overlayHidden();
    expect(page.url()).toContain('/external');
  });

  test('find in page can match case', async ({ vela, fixtures }) => {
    await vela.openTab(`${fixtures}/page/Case`);
    await vela.tabPage('/page/Case');
    await vela.command('findInPage');
    const input = vela.shell.getByTestId('find-input');
    await input.fill('LOREM');
    await expect(vela.shell.getByTestId('find-count')).toContainText('/400');
    await vela.shell.getByTestId('find-match-case').click();
    await expect(vela.shell.getByTestId('find-count')).toContainText('0/0');
    await input.press('Escape');
  });

  test('local files open as tabs', async ({ vela }) => {
    const dir = mkdtempSync(join(tmpdir(), 'vela-file-'));
    const file = join(dir, 'local.html');
    writeFileSync(file, '<title>Local file</title><h1 id="local">from disk</h1>');
    try {
      await vela.shell.evaluate(
        (p) =>
          (
            window as unknown as { vela: { invoke: (c: string, r: unknown) => Promise<unknown> } }
          ).vela.invoke('tab/openPath', { path: p }),
        file,
      );
      const page = await vela.tabPage('local.html');
      await expect(page.locator('#local')).toHaveText('from disk');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('executable downloads are held until the user keeps them', async ({ vela, fixtures }) => {
    await vela.openTab(`${fixtures}/page/Dl`);
    const page = await vela.tabPage('/page/Dl');
    await page.evaluate((u) => {
      location.href = u;
    }, `${fixtures}/download/tool.sh`);
    const toast = vela.shell.getByTestId('toast');
    await expect(toast).toContainText('tool.sh can run programs');
    await expect
      .poll(
        async () =>
          (
            await evalMain<{ dangerous?: boolean; paused: boolean }[]>(
              vela,
              'return __vela.ctx.downloads.list()',
            )
          )[0],
      )
      .toMatchObject({ dangerous: true });
    await vela.shell.getByTestId('toast-action').click();
    await expect
      .poll(
        async () =>
          (await evalMain<{ state: string }[]>(vela, 'return __vela.ctx.downloads.list()'))[0]?.state,
      )
      .toBe('completed');
  });

  test('the command bar completes a known host inline, port included', async ({ vela, fixtures }) => {
    const first = await vela.openTab(`${fixtures}/page/Complete`);
    const host = new URL(fixtures).host;
    await vela.command('newTab');
    const overlay = await vela.overlay();
    const input = overlay.getByTestId('command-input');
    await input.pressSequentially('127', { delay: 30 });
    await expect(input).toHaveValue(host);
    const selection = await input.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd]);
    expect(selection).toEqual([3, host.length]);
    await input.press('Enter');
    await vela.overlayHidden();
    await expect
      .poll(async () => Object.values((await vela.state()).tabs).filter((t) => t.url.includes(host)).length)
      .toBe(2);
    expect((await vela.state()).tabs[first]).toBeDefined();
  });

  test('passwords: save after sign-in, then fill from the popover', async ({ vela, fixtures }) => {
    const available = await evalMain<boolean>(vela, 'return __vela.ctx.credentials.available');
    test.skip(!available, 'OS keychain unavailable on this runner');
    await vela.openTab(`${fixtures}/login`);
    const page = await vela.tabPage('/login');
    await page.fill('#u', 'ada@example.com');
    await page.fill('#p', 'hunter2');
    await page.click('#go');
    const welcome = await vela.tabPage('/welcome');
    await expect(welcome.locator('#hello')).toHaveText('hello ada@example.com');
    const overlay = await vela.overlay();
    await expect(overlay.getByTestId('save-password')).toBeVisible();
    await expect(overlay.getByTestId('save-password')).toContainText('ada@example.com');
    await vela.shot('80-save-password');
    await overlay.getByTestId('save-password-save').click();
    await expect
      .poll(() => evalMain<{ username: string }[]>(vela, "return __vela.ctx.credentials.list('')"))
      .toEqual([expect.objectContaining({ username: 'ada@example.com' })]);
    // Back on the login page the popover offers the account; picking it types both fields.
    await welcome.evaluate((u) => {
      location.href = u;
    }, `${fixtures}/login`);
    const login = await vela.tabPage('/login');
    await login.focus('#p');
    await expect(overlay.getByTestId('autofill-popover')).toBeVisible();
    await vela.shot('81-autofill-popover');
    await overlay.getByTestId('autofill-account').first().click();
    await expect(login.locator('#u')).toHaveValue('ada@example.com');
    await expect(login.locator('#p')).toHaveValue('hunter2');
    // The popover closes once filled, lands on the password and stays away from filled fields.
    await vela.overlayHidden();
    expect(await login.evaluate(() => document.activeElement?.id)).toBe('p');
    await login.focus('#u');
    await new Promise((r) => setTimeout(r, 300));
    await expect(overlay.getByTestId('autofill-popover')).toHaveCount(0);
    // A click asks again; Escape dismisses without touching the page.
    await login.click('#u');
    await expect(overlay.getByTestId('autofill-popover')).toBeVisible();
    await login.keyboard.press('Escape');
    await vela.overlayHidden();
    await expect(login.locator('#u')).toHaveValue('ada@example.com');
    // Typing filters the accounts; Enter picks the highlighted one from the page itself.
    await evalMain(
      vela,
      `__vela.ctx.credentials.importMany([{ origin: ${JSON.stringify(new URL(fixtures).origin)}, username: 'bob@example.com', password: 'b0b', updatedAt: Date.now() }])`,
    );
    await login.fill('#p', '');
    await login.fill('#u', '');
    await expect(overlay.getByTestId('autofill-account')).toHaveCount(2);
    await login.keyboard.type('b');
    await expect(overlay.getByTestId('autofill-account')).toHaveCount(1);
    await expect(overlay.getByTestId('autofill-account')).toContainText('bob@example.com');
    await vela.shot('81b-autofill-filtered');
    await login.keyboard.press('Enter');
    await expect(login.locator('#u')).toHaveValue('bob@example.com');
    await expect(login.locator('#p')).toHaveValue('b0b');
    await vela.overlayHidden();
    expect(await login.evaluate(() => location.pathname)).toBe('/login');
  });

  test('passwords: "Never" blocks future prompts for the site', async ({ vela, fixtures }) => {
    const available = await evalMain<boolean>(vela, 'return __vela.ctx.credentials.available');
    test.skip(!available, 'OS keychain unavailable on this runner');
    await vela.openTab(`${fixtures}/login`);
    const page = await vela.tabPage('/login');
    await page.fill('#u', 'bob@example.com');
    await page.fill('#p', 'secret');
    await page.click('#go');
    const overlay = await vela.overlay();
    await expect(overlay.getByTestId('save-password')).toBeVisible();
    await overlay.getByTestId('save-password-never').click();
    await vela.overlayHidden();
    expect(await evalMain<string[]>(vela, 'return __vela.ctx.credentials.neverList()')).toHaveLength(1);
    await (
      await vela.tabPage('/welcome')
    ).evaluate((u) => {
      location.href = u;
    }, `${fixtures}/login`);
    const again = await vela.tabPage('/login');
    await again.fill('#u', 'bob@example.com');
    await again.fill('#p', 'secret2');
    await again.click('#go');
    await vela.tabPage('/welcome');
    await new Promise((r) => setTimeout(r, 1200));
    await expect(overlay.getByTestId('save-password')).toHaveCount(0);
  });

  test('known phishing URLs are blocked before loading, with a way through', async ({ vela, fixtures }) => {
    const bad = `${fixtures}/page/Phish`;
    await evalMain(vela, `__vela.ctx.safeBrowsing.addTestEntry(${JSON.stringify(bad)})`);
    await evalMain(vela, `__vela.ctx.tabs.openUrl({ input: ${JSON.stringify(bad)}, noAtc: true })`);
    const page = await vela.tabPage('vela://error');
    await expect(page.getByTestId('error-unsafe')).toBeVisible();
    await expect(page.getByTestId('error-unsafe')).toContainText('Deceptive site ahead');
    await vela.shot('82-unsafe-interstitial');
    await page.getByTestId('unsafe-proceed').click();
    const real = await vela.tabPage('/page/Phish');
    await expect(real.getByTestId('heading')).toHaveText('Phish');
  });

  test('shortcuts can be rebound and the new chord works on pages', async ({ vela, fixtures }) => {
    await vela.openTab(`${fixtures}/page/Keys2`);
    await vela.openTab('vela://shortcuts');
    const page = await vela.tabPage('vela://shortcuts');
    const row = page.locator('[data-shortcut-id="findInPage"]');
    await row.getByTestId('shortcut-keys').click();
    await expect(row).toContainText('Press keys');
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Alt+K' : 'Control+Alt+K');
    await expect
      .poll(
        async () =>
          (await evalMain<Record<string, string>>(vela, 'return __vela.ctx.prefs.value.shortcutOverrides'))
            .findInPage,
      )
      .toBe('CmdOrCtrl+Alt+K');
    await expect(row).toContainText('custom');
    // A chord already taken is refused with an explanation.
    await row.getByTestId('shortcut-keys').click();
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+D' : 'Control+D');
    await expect(row).toContainText('already used by');
    await page.keyboard.press('Escape');
    // The page sees the new chord (unreserved path through the preload).
    const keys = vela.shell.locator(`[data-tab-id]`).filter({ hasText: 'Keys2' });
    await keys.click();
    const web = await vela.tabPage('/page/Keys2');
    await web.keyboard.press(process.platform === 'darwin' ? 'Meta+Alt+K' : 'Control+Alt+K');
    await expect(vela.shell.getByTestId('find-bar')).toBeVisible();
  });
});
