import Database from 'better-sqlite3';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createHttpsServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { expect, launchVelair, test, type VelairApp } from './helpers';

const sidebarTab = (velair: VelairApp, id: string) => velair.shell.locator(`[data-tab-id="${id}"]`);

async function evalMain<T>(velair: VelairApp, fn: string): Promise<T> {
  return velair.app.evaluate((_e, code) => {
    const g = globalThis as unknown as { __velair: unknown };
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    return (new Function('__velair', code) as (v: unknown) => T)(g.__velair);
  }, fn);
}

test.describe('favicons', () => {
  test('favicons are cached and served from velair://favicon', async ({ velair, fixtures }) => {
    const id = await velair.openTab(`${fixtures}/page/Icon`);
    await expect.poll(async () => (await velair.state()).tabs[id]?.url).toContain('Icon');
    await expect
      .poll(async () => (await velair.state()).tabs[id]?.favicon ?? '')
      .toContain('velair://favicon/');
    const img = sidebarTab(velair, id).locator('img');
    await expect(img).toBeVisible();
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  });
});

test.describe('downloads', () => {
  test('tracks a download with progress, shows it in the downloads view and completes', async ({
    velair,
    fixtures,
  }) => {
    const id = await velair.openTab(`${fixtures}/page/Dl`);
    await velair.tabPage('/page/Dl');
    await evalMain(
      velair,
      `__velair.ctx.tabs.webContents(${JSON.stringify(id)}).downloadURL(${JSON.stringify(`${fixtures}/download/blob.bin`)})`,
    );
    await velair.shell.getByTestId('downloads-toggle').click();
    const panel = velair.shell.getByTestId('downloads-view');
    await expect(panel).toBeVisible();
    const item = panel.getByTestId('download-item');
    await expect(item).toHaveCount(1);
    await expect(item).toHaveAttribute('data-state', 'completed');
    await expect(item).toContainText('blob.bin');
    await velair.shot('30-downloads');
    const list = await evalMain<{ path: string; receivedBytes: number }[]>(
      velair,
      'return __velair.ctx.downloads.list()',
    );
    expect(list[0]?.receivedBytes).toBe(2 * 1024 * 1024);
    expect(readFileSync(list[0]?.path ?? '').length).toBe(2 * 1024 * 1024);
    rmSync(list[0]?.path ?? '', { force: true });
  });
});

test.describe('permissions', () => {
  test('prompts once, remembers the decision and lists it', async ({ velair, fixtures }) => {
    await velair.openTab(`${fixtures}/page/Perm`);
    const page = await velair.tabPage('/page/Perm');
    const req = page.evaluate(() => Notification.requestPermission());
    const overlay = await velair.overlay();
    await expect(overlay.getByTestId('permission-prompt')).toBeVisible();
    await expect(overlay.getByTestId('permission-prompt')).toContainText('notifications');
    await velair.shot('31-permission-prompt');
    await overlay.getByTestId('permission-allow').click();
    expect(await req).toBe('granted');
    await velair.overlayHidden();
    expect(await page.evaluate(() => Notification.permission)).toBe('granted');
    const list = await evalMain<{ origin: string; permission: string; decision: string }[]>(
      velair,
      'return __velair.ctx.permissions.list()',
    );
    expect(list).toEqual([expect.objectContaining({ permission: 'notifications', decision: 'allow' })]);
    // second request is answered from storage without a prompt
    expect(await page.evaluate(() => Notification.requestPermission())).toBe('granted');
    await expect(overlay.getByTestId('permission-prompt')).toHaveCount(0);
  });

  test('screen sharing allowed without remembering asks once', async ({ velair, fixtures }) => {
    await velair.openTab(`${fixtures}/page/Share`);
    const page = await velair.tabPage('/page/Share');
    // getDisplayMedia needs a user gesture; whether the capture itself works on the runner is
    // not the point, only how many times Velair asks.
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
    const overlay = await velair.overlay();
    const prompt = overlay.getByTestId('permission-prompt');
    await expect(prompt).toBeVisible();
    await expect(prompt).not.toContainText('microphone');
    await prompt.getByRole('checkbox').uncheck();
    await overlay.getByTestId('permission-allow').click();
    await page.evaluate(() => (window as unknown as { shared: Promise<string> }).shared);
    await expect(prompt).toHaveCount(0);
    const list = await evalMain<unknown[]>(velair, 'return __velair.ctx.permissions.list()');
    expect(list).toEqual([]);
  });

  test('geolocation is denied when the user blocks', async ({ velair, fixtures }) => {
    await velair.openTab(`${fixtures}/page/Geo`);
    const page = await velair.tabPage('/page/Geo');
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
    const overlay = await velair.overlay();
    await expect(overlay.getByTestId('permission-prompt')).toBeVisible();
    await overlay.getByTestId('permission-deny').click();
    expect(await result).toMatch(/^denied/);
  });
});

test.describe('memory saver', () => {
  test('a sleeping tab frees its WebContents and restores url + scroll on wake', async ({
    velair,
    fixtures,
  }) => {
    const a = await velair.openTab(`${fixtures}/page/Sleepy`);
    const page = await velair.tabPage('/page/Sleepy');
    await page.evaluate(() => window.scrollTo(0, 120));
    await velair.openTab(`${fixtures}/page/Other`);
    await evalMain(velair, `return __velair.ctx.tabs.sleep(${JSON.stringify(a)})`);
    await expect.poll(async () => (await velair.state()).tabs[a]?.sleeping).toBe(true);
    expect(
      ((await velair.state()).tabs[a] as unknown as { scrollY: number }).scrollY,
      'the scroll position is saved with the sleeping tab',
    ).toBeGreaterThan(100);
    expect(
      await evalMain<boolean>(
        velair,
        `return __velair.ctx.tabs.webContents(${JSON.stringify(a)}) === undefined`,
      ),
    ).toBe(true);
    await expect(sidebarTab(velair, a)).toHaveClass(/sleeping/);
    await velair.shot('32-sleeping-tab');
    await sidebarTab(velair, a).click();
    await expect.poll(async () => (await velair.state()).tabs[a]?.sleeping).toBe(false);
    const woken = await velair.tabPage('/page/Sleepy');
    await expect.poll(() => woken.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  });

  test('the sweeper sleeps idle background tabs but never the visible, audible or always-active ones', async ({
    velair,
    fixtures,
  }) => {
    const a = await velair.openTab(`${fixtures}/page/Idle`);
    const b = await velair.openTab(`${fixtures}/page/Keep`);
    const c = await velair.openTab(`${fixtures}/page/Front`);
    await evalMain(
      velair,
      `__velair.ctx.store.dispatch({ type: 'tab/update', id: ${JSON.stringify(b)}, patch: { alwaysActive: true } });
       const old = Date.now() - 60 * 60_000;
       for (const id of [${JSON.stringify(a)}, ${JSON.stringify(b)}, ${JSON.stringify(c)}]) __velair.ctx.store.dispatch({ type: 'tab/update', id, patch: { lastActiveAt: old } });`,
    );
    await evalMain(velair, '__velair.ctx.prefs.set({ memorySaverMinutes: 1 })');
    // The sweeper skips tabs that are still loading, so poll it like the 30 s timer would.
    await expect
      .poll(async () => {
        await evalMain(velair, '__velair.sweep()');
        return (await velair.state()).tabs[a]?.sleeping;
      })
      .toBe(true);
    const st = await velair.state();
    expect(st.tabs[b]?.sleeping).toBe(false);
    expect(st.tabs[c]?.sleeping).toBe(false);
  });

  test('auto-archive moves stale Today tabs to the archive', async ({ velair, fixtures }) => {
    const a = await velair.openTab(`${fixtures}/page/Stale`);
    await velair.openTab(`${fixtures}/page/Fresh`);
    await evalMain(
      velair,
      `__velair.ctx.store.dispatch({ type: 'tab/update', id: ${JSON.stringify(a)}, patch: { lastActiveAt: Date.now() - 48 * 3_600_000 } });
       __velair.ctx.store.dispatch({ type: 'maintenance/autoArchive', now: Date.now(), maxAgeMs: 24 * 3_600_000 });`,
    );
    const st = await velair.state();
    expect(st.tabs[a]).toBeUndefined();
    expect(st.archive[0]?.reason).toBe('auto');
  });
});

test.describe('auto picture-in-picture', () => {
  test('a playing video pops out when the tab is hidden and comes back when shown', async ({ fixtures }) => {
    // Auto-PiP is YouTube-only; the fixture host is allowed through the env override.
    const velair = await launchVelair({ fixtures, env: { VELAIR_AUTOPIP_HOST: new URL(fixtures).hostname } });
    try {
      const v = await velair.openTab(`${fixtures}/video.html`);
      const page = await velair.tabPage('/video.html');
      await expect.poll(() => page.evaluate(() => !document.querySelector('video')?.paused)).toBe(true);
      await velair.openTab(`${fixtures}/page/Away`);
      await expect
        .poll(() => page.evaluate(() => !!document.pictureInPictureElement), { timeout: 8000 })
        .toBe(true);
      await sidebarTab(velair, v).click();
      await expect.poll(() => page.evaluate(() => !!document.pictureInPictureElement)).toBe(false);
    } finally {
      await velair.close();
    }
  });

  test('ordinary sites never pop out automatically', async ({ velair, fixtures }) => {
    await velair.openTab(`${fixtures}/video.html`);
    const page = await velair.tabPage('/video.html');
    await expect.poll(() => page.evaluate(() => !document.querySelector('video')?.paused)).toBe(true);
    await velair.openTab(`${fixtures}/page/Away`);
    await new Promise((r) => setTimeout(r, 1500));
    expect(await page.evaluate(() => !!document.pictureInPictureElement)).toBe(false);
  });
});

test.describe('boosts', () => {
  test('per-host CSS is injected and Zap hides the picked element permanently', async ({
    velair,
    fixtures,
  }) => {
    const id = await velair.openTab(`${fixtures}/page/Boosted`);
    const page = await velair.tabPage('/page/Boosted');
    const host = new URL(fixtures).hostname;
    await evalMain(
      velair,
      `__velair.ctx.boosts.save({ id: 'b1', host: ${JSON.stringify(host)}, enabled: true, css: 'h1 { color: rgb(255, 0, 0) !important; }', js: 'document.title = "boosted"', zapped: [], font: null, updatedAt: 0 });`,
    );
    await velair.command('reload');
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
      velair,
      `return __velair.ctx.boosts.zap(__velair.ctx.tabs.webContents(${JSON.stringify(id)}))`,
    );
    await page.waitForFunction(() => !!document.getElementById('__velair-zap'));
    const link = page.locator('#link');
    await link.hover();
    await link.click({ force: true });
    const selector = await zapping;
    expect(selector).toBe('#link');
    await expect(link).toBeHidden();
    await velair.command('reload');
    await page.waitForLoadState('domcontentloaded');
    await expect(page.locator('#link')).toBeHidden();
    const boosts = await evalMain<{ zapped: string[] }[]>(velair, 'return __velair.ctx.boosts.list()');
    expect(boosts[0]?.zapped).toEqual(['#link']);
    const json = await evalMain<string>(velair, 'return __velair.ctx.boosts.exportJson()');
    expect((JSON.parse(json) as { boosts: unknown[] }).boosts).toHaveLength(1);
  });
});

test.describe('import & export', () => {
  test('imports bookmarks and history from a Chrome profile', async ({ fixtures }) => {
    const root = mkdtempSync(join(tmpdir(), 'velair-chrome-'));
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
    const velair = await launchVelair({ fixtures, env: { VELAIR_IMPORT_ROOT: root } });
    try {
      const sources = await evalMain<{ id: string; available: boolean }[]>(
        velair,
        'return __velair.importer.detectSources()',
      );
      expect(sources.find((s) => s.id === 'chrome')?.available).toBe(true);
      const result = await evalMain<{ bookmarks: number; history: number }>(
        velair,
        "return __velair.importer.runImport('chrome', true, true)",
      );
      expect(result).toEqual({ bookmarks: 2, history: 2 });
      const st = await velair.state();
      const folders = Object.values(st.folders);
      expect(folders.map((f) => f.name).sort()).toEqual(['Bookmarks bar', 'Work']);
      const work = folders.find((f) => f.name === 'Work');
      expect(work?.children.map((c) => st.tabs[c]?.url)).toEqual([`${fixtures}/page/Mail`]);
      expect(Object.values(st.tabs).every((t) => t.kind === 'pinned')).toBe(true);
      const history = await velair.app.evaluate(() => {
        const g = globalThis as unknown as {
          __velair: { ctx: { history: { search: (q: string) => { url: string }[] } } };
        };
        return g.__velair.ctx.history.search('example.com');
      });
      expect(history.map((h) => h.url).sort()).toEqual(['https://example.com/a', 'https://example.com/b']);
      await expect(velair.shell.locator('[data-dnd-type="folder"]')).toHaveCount(2);
      await velair.shot('33-import');
    } finally {
      await velair.close();
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('imports the whole Arc sidebar: spaces, pinned folders, today tabs and favorites', async ({
    fixtures,
  }) => {
    const root = mkdtempSync(join(tmpdir(), 'velair-arc-'));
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
    const velair = await launchVelair({ fixtures, env: { VELAIR_IMPORT_ROOT: root } });
    try {
      const sources = await evalMain<{ id: string; available: boolean; structure: boolean }[]>(
        velair,
        'return __velair.importer.detectSources()',
      );
      expect(sources.find((s) => s.id === 'arc')).toMatchObject({ available: true, structure: true });
      const result = await evalMain<Record<string, number>>(
        velair,
        "return __velair.importer.runImport('arc', true, true, true)",
      );
      expect(result).toMatchObject({ spaces: 2, bookmarks: 2, todayTabs: 2, favorites: 1 });
      const st = await velair.state();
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
      await evalMain(velair, `__velair.ctx.activateSpace(${JSON.stringify(work?.id)})`);
      await expect(velair.shell.locator('[data-dnd-type="folder"]')).toHaveCount(1);
      await velair.shot('34-import-arc');
    } finally {
      await velair.close();
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('imports a Vela v1 backup and upgrades internal pages without changing web URLs', async ({
    velair,
    fixtures,
  }) => {
    const web = await velair.openTab(`${fixtures}/page/Previous?name=vela`);
    const settings = await velair.openTab('velair://settings');
    const snapshot = await evalMain<string>(velair, 'return __velair.exporter.exportState(__velair.ctx)');
    const bundle = JSON.parse(snapshot) as {
      format: string;
      state: { tabs: Record<string, { url: string }> };
    };
    bundle.format = 'vela-export';
    const oldTab = bundle.state.tabs[settings];
    if (!oldTab) throw new Error('Missing settings tab in export');
    oldTab.url = 'vela://settings';
    await evalMain(
      velair,
      `__velair.exporter.importState(__velair.ctx, ${JSON.stringify(JSON.stringify(bundle))})`,
    );
    await expect.poll(async () => (await velair.state()).tabs[settings]?.url).toMatch(/^velair:\/\/settings/);
    expect((await velair.state()).tabs[web]?.url).toContain('?name=vela');
  });

  test('export → import round-trips the whole state', async ({ velair, fixtures }) => {
    const a = await velair.openTab(`${fixtures}/page/Exported`);
    await velair.command('pinTab');
    await expect.poll(async () => (await velair.state()).tabs[a]?.kind).toBe('pinned');
    const json = await evalMain<string>(velair, 'return __velair.exporter.exportState(__velair.ctx)');
    const bundle = JSON.parse(json) as { format: string; state: { tabs: Record<string, unknown> } };
    expect(bundle.format).toBe('velair-export');
    expect(Object.keys(bundle.state.tabs)).toEqual([a]);
    await velair.command('closeTab');
    await evalMain(
      velair,
      `__velair.ctx.store.dispatch({ type: 'tab/close', id: ${JSON.stringify(a)}, now: Date.now() })`,
    );
    await expect.poll(async () => Object.keys((await velair.state()).tabs).length).toBe(0);
    await evalMain(velair, `__velair.exporter.importState(__velair.ctx, ${JSON.stringify(json)})`);
    await expect.poll(async () => Object.keys((await velair.state()).tabs)).toEqual([a]);
    await expect(sidebarTab(velair, a)).toBeVisible();
  });
});

/** Local https server with a self-signed certificate (never trusted by Chromium). */
async function startSelfSignedServer(): Promise<{ url: string; close: () => void }> {
  const dir = mkdtempSync(join(tmpdir(), 'velair-cert-'));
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
  test('shows an interstitial for a self-signed certificate and lets the user proceed', async ({
    velair,
  }) => {
    const { url, close } = await startSelfSignedServer();
    try {
      await evalMain(velair, `__velair.ctx.tabs.openUrl({ input: ${JSON.stringify(url)}, noAtc: true })`);
      const page = await velair.tabPage('velair://error');
      await expect(page.getByTestId('error-cert')).toBeVisible();
      await expect(page.getByTestId('error-cert')).toContainText('localhost');
      await velair.shot('34-certificate-interstitial');
      await page.getByTestId('cert-proceed').click();
      const secure = await velair.tabPage('https://localhost');
      await expect(secure.locator('#secure')).toHaveText('secure page');
    } finally {
      close();
    }
  });

  test('a redirect into a bad certificate still shows the interstitial', async ({ velair, fixtures }) => {
    const { url, close } = await startSelfSignedServer();
    try {
      await velair.openTab(`${fixtures}/page/Redirector`);
      const page = await velair.tabPage('/page/Redirector');
      await page.evaluate((to) => {
        location.href = `/redirect?to=${encodeURIComponent(to)}`;
      }, url);
      const error = await velair.tabPage('velair://error');
      await expect(error.getByTestId('error-cert')).toBeVisible();
      await expect(error.getByTestId('error-cert')).toContainText('localhost');
    } finally {
      close();
    }
  });
});

test.describe('profiles', () => {
  test('spaces attached to different profiles do not share cookies', async ({ velair, fixtures }) => {
    await velair.openTab(`${fixtures}/page/CookieA`);
    const a = await velair.tabPage('/page/CookieA');
    await a.evaluate(() => {
      document.cookie = 'velair_profile=alpha; path=/';
    });
    await evalMain(
      velair,
      `const { createProfile, createSpace } = __velair.core;
       const p = createProfile('Work', '#ff0000', 'p-work');
       __velair.ctx.store.dispatch({ type: 'profile/create', profile: p });
       const s = createSpace({ id: 's-work', name: 'Work', profileId: p.id });
       __velair.ctx.store.dispatch({ type: 'space/create', space: s });
       __velair.ctx.store.dispatch({ type: 'space/activate', id: s.id, now: Date.now() });
       __velair.ctx.tabs.openUrl({ input: ${JSON.stringify(`${fixtures}/page/CookieB`)}, spaceId: s.id, noAtc: true });`,
    );
    const b = await velair.tabPage('/page/CookieB');
    expect(await b.evaluate(() => document.cookie)).toBe('');
    const partitions = await evalMain<string[]>(velair, 'return __velair.ctx.sessions.allPartitions()');
    expect(partitions.sort()).toEqual(['persist:default', 'persist:profile-p-work']);
  });
});

test.describe('review fixes', () => {
  test('window.open popups keep their opener (OAuth-style flows) in a child window', async ({
    velair,
    fixtures,
  }) => {
    await velair.openTab(`${fixtures}/page/Opener`);
    const page = await velair.tabPage('/page/Opener');
    const result = await page.evaluate((base) => {
      const w = window.open(`${base}/page/Popup`, 'popup', 'width=400,height=400');
      return { hasWindow: !!w, opener: !!w && w.opener === window };
    }, fixtures);
    expect(result.hasWindow).toBe(true);
    const popup = await velair.tabPage('/page/Popup');
    await expect.poll(() => popup.evaluate(() => !!window.opener).catch(() => false)).toBe(true);
    expect(result.opener).toBe(true);
    // Popups are real child windows (Chrome-like); plain links still become tabs.
    await expect
      .poll(() => velair.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), {
        timeout: 15_000,
      })
      .toBeGreaterThanOrEqual(2);
    expect(Object.values((await velair.state()).tabs).length).toBe(1);
    await popup.close().catch(() => undefined);
  });

  test('a subresource with a bad certificate is blocked without replacing the page', async ({
    velair,
    fixtures,
  }) => {
    const { url, close } = await startSelfSignedServer();
    try {
      await velair.openTab(`${fixtures}/page/Subres`);
      const page = await velair.tabPage('/page/Subres');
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
    velair,
    fixtures,
  }) => {
    await velair.openTab(`${fixtures}/page/Perm2`);
    const page = await velair.tabPage('/page/Perm2');
    await velair.command('newTab');
    const overlay = await velair.overlay();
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

  test('favicons are only served with the per-launch token', async ({ velair, fixtures }) => {
    const id = await velair.openTab(`${fixtures}/page/FavToken`);
    await expect
      .poll(async () => (await velair.state()).tabs[id]?.favicon ?? '')
      .toContain('velair://favicon/');
    const page = await velair.tabPage('/page/FavToken');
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
    expect(await probe(`velair://favicon/${host}`)).toBe('error');
    expect(await probe(`velair://favicon/deadbeef/${host}`)).toBe('error');
    const token = await evalMain<string>(velair, 'return __velair.ctx.favicons.token');
    const stored = (await velair.state()).tabs[id]?.favicon ?? '';
    const served = await velair.app.evaluate(
      ({ net }, u) => net.fetch(u).then((r) => r.status),
      stored.replace('velair://favicon/', `velair://favicon/${token}/`),
    );
    expect(served).toBe(200);
  });

  test('unreserved shortcuts reach Velair only when the page lets them through', async ({
    velair,
    fixtures,
  }) => {
    await velair.openTab(`${fixtures}/page/Keys`);
    const page = await velair.tabPage('/page/Keys');
    const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
    await page.keyboard.press(`${mod}+S`);
    await expect
      .poll(() =>
        velair.app.evaluate(() => {
          const g = globalThis as unknown as {
            __velair: { ctx: { windows: { main: { layout: { sidebarVisible: boolean } } } } };
          };
          return g.__velair.ctx.windows.main.layout.sidebarVisible;
        }),
      )
      .toBe(false);
    await page.evaluate(() => window.addEventListener('keydown', (e) => e.preventDefault()));
    await page.keyboard.press(`${mod}+S`);
    await new Promise((r) => setTimeout(r, 500));
    const stillHidden = await velair.app.evaluate(() => {
      const g = globalThis as unknown as {
        __velair: { ctx: { windows: { main: { layout: { sidebarVisible: boolean } } } } };
      };
      return !g.__velair.ctx.windows.main.layout.sidebarVisible;
    });
    expect(stillHidden).toBe(true);
  });

  test('the second profile session gets the content blocker too', async ({ velair, fixtures }) => {
    await evalMain(
      velair,
      `const { createProfile, createSpace } = __velair.core;
       const p = createProfile('Blocked', '#ff0000', 'p-blocked');
       __velair.ctx.store.dispatch({ type: 'profile/create', profile: p });
       const s = createSpace({ id: 's-blocked', name: 'Blocked', profileId: p.id });
       __velair.ctx.store.dispatch({ type: 'space/create', space: s });
       __velair.ctx.store.dispatch({ type: 'space/activate', id: s.id, now: Date.now() });
       __velair.ctx.tabs.openUrl({ input: ${JSON.stringify(`${fixtures}/page/ProfileTab`)}, spaceId: s.id, noAtc: true });`,
    );
    const page = await velair.tabPage('/page/ProfileTab');
    await expect(page.getByTestId('heading')).toHaveText('ProfileTab');
    // The engine loads lazily with the first tab session; both sessions must end up wired.
    await expect
      .poll(() =>
        evalMain<boolean>(
          velair,
          "return __velair.ctx.blocker.status === 'ready' && __velair.ctx.sessions.allPartitions().includes('persist:profile-p-blocked')",
        ),
      )
      .toBe(true);
  });
});

test.describe('daily-driver compatibility', () => {
  test('HTTP basic auth shows a sign-in prompt and the credentials reach the server', async ({
    velair,
    fixtures,
  }) => {
    await evalMain(
      velair,
      `__velair.ctx.tabs.openUrl({ input: ${JSON.stringify(`${fixtures}/auth`)}, noAtc: true })`,
    );
    const overlay = await velair.overlay();
    await expect(overlay.getByTestId('auth-prompt')).toBeVisible();
    await expect(overlay.getByTestId('auth-prompt')).toContainText('Velair test');
    await velair.shot('70-auth-prompt');
    await overlay.getByTestId('auth-username').fill('user');
    await overlay.getByTestId('auth-password').fill('pass');
    await overlay.getByTestId('auth-submit').click();
    const page = await velair.tabPage('/auth');
    await expect(page.locator('#authed')).toHaveText('welcome user');
    await velair.overlayHidden();
  });

  test('cancelling the auth prompt leaves the page on its 401', async ({ velair, fixtures }) => {
    await evalMain(
      velair,
      `__velair.ctx.tabs.openUrl({ input: ${JSON.stringify(`${fixtures}/auth`)}, noAtc: true })`,
    );
    const overlay = await velair.overlay();
    await expect(overlay.getByTestId('auth-prompt')).toBeVisible();
    await overlay.getByTestId('auth-cancel').click();
    const page = await velair.tabPage('/auth');
    await expect(page.locator('#denied')).toHaveText('denied');
  });

  test('a private space keeps cookies in memory, records no history and drops its tabs on restart', async ({
    fixtures,
  }) => {
    const userData = mkdtempSync(join(tmpdir(), 'velair-private-'));
    const velair = await launchVelair({ fixtures, userData });
    try {
      await evalMain(
        velair,
        `const { createProfile, createSpace } = __velair.core;
         const p = createProfile('Private', '#333333', 'p-private', true);
         __velair.ctx.store.dispatch({ type: 'profile/create', profile: p });
         const s = createSpace({ id: 's-private', name: 'Private', profileId: p.id });
         __velair.ctx.store.dispatch({ type: 'space/create', space: s });
         __velair.ctx.store.dispatch({ type: 'space/activate', id: s.id, now: Date.now() });
         __velair.ctx.tabs.openUrl({ input: ${JSON.stringify(`${fixtures}/page/Secret`)}, spaceId: s.id, noAtc: true });`,
      );
      const page = await velair.tabPage('/page/Secret');
      await page.evaluate(() => {
        document.cookie = 'velair_private=1; path=/';
      });
      await expect(velair.shell.getByTestId('space-name')).toHaveAttribute('data-private', 'true');
      await velair.shot('71-private-space');
      const partitions = await evalMain<string[]>(velair, 'return __velair.ctx.sessions.allPartitions()');
      expect(partitions).toContain('private-p-private');
      const history = await evalMain<{ url: string }[]>(
        velair,
        "return __velair.ctx.history.search('Secret', 10)",
      );
      expect(history.filter((h) => h.url.includes('/page/Secret'))).toEqual([]);
      const stored = await evalMain<string | null>(
        velair,
        "return __velair.ctx.sessions.get('private-p-private').storagePath",
      );
      expect(stored).toBeNull();
      await new Promise((r) => setTimeout(r, 400));
    } finally {
      await velair.close();
    }
    // Relaunch: the private tab is gone, the space itself stays.
    const again = await launchVelair({ fixtures, userData });
    try {
      const st = await again.state();
      expect(st.spaces['s-private']).toBeDefined();
      expect(Object.values(st.tabs).some((t) => t.url.includes('/page/Secret'))).toBe(false);
    } finally {
      await again.close();
      rmSync(userData, { recursive: true, force: true });
    }
  });

  test('clear browsing data wipes cookies and history', async ({ velair, fixtures }) => {
    await velair.openTab(`${fixtures}/page/Cookie`);
    const page = await velair.tabPage('/page/Cookie');
    await page.evaluate(() => {
      document.cookie = 'velair_keep=1; path=/';
    });
    await expect
      .poll(
        async () =>
          (await evalMain<{ url: string }[]>(velair, "return __velair.ctx.history.search('Cookie', 10)"))
            .length,
      )
      .toBeGreaterThan(0);
    await velair.openTab('velair://settings');
    const settings = await velair.tabPage('velair://settings');
    await settings.getByTestId('settings-clear-data').click();
    await settings.getByTestId('settings-clear-confirm').click();
    await expect
      .poll(
        async () =>
          (await evalMain<{ url: string }[]>(velair, "return __velair.ctx.history.search('Cookie', 10)"))
            .length,
      )
      .toBe(0);
    expect(await page.evaluate(() => document.cookie)).toBe('');
  });

  test('view source opens the page source in a new tab', async ({ velair, fixtures }) => {
    await velair.openTab(`${fixtures}/page/Source`);
    await velair.command('viewSource');
    await expect
      .poll(async () =>
        Object.values((await velair.state()).tabs).some((t) => t.url.startsWith('view-source:')),
      )
      .toBe(true);
    // view-source: pages are neither Playwright pages nor scriptable; check the committed URL in main.
    await expect
      .poll(() =>
        evalMain<string>(
          velair,
          `const t = Object.values(__velair.ctx.store.state.tabs).find((x) => x.url.startsWith('view-source:'));
           const wc = t && __velair.ctx.tabs.webContents(t.id);
           return wc && !wc.isLoading() ? wc.getURL() : '';`,
        ),
      )
      .toMatch(/^view-source:http:\/\/127\.0\.0\.1:\d+\/page\/Source$/);
  });

  test('PDFs open inline instead of downloading', async ({ velair, fixtures }) => {
    await evalMain(
      velair,
      `__velair.ctx.tabs.openUrl({ input: ${JSON.stringify(`${fixtures}/doc.pdf`)}, noAtc: true })`,
    );
    await expect
      .poll(async () => Object.values((await velair.state()).tabs).some((t) => t.url.endsWith('/doc.pdf')))
      .toBe(true);
    await new Promise((r) => setTimeout(r, 1200));
    const downloads = await evalMain<unknown[]>(velair, 'return __velair.ctx.downloads.list()');
    expect(downloads).toEqual([]);
    const url = await evalMain<string>(
      velair,
      "const id = Object.values(__velair.ctx.store.state.tabs).find(t => t.url.endsWith('/doc.pdf')).id; return __velair.ctx.tabs.webContents(id).getURL()",
    );
    expect(url).toContain('/doc.pdf');
  });

  test('links to other apps ask before leaving the browser', async ({ velair, fixtures }) => {
    await velair.openTab(`${fixtures}/external`);
    const page = await velair.tabPage('/external');
    await page.click('#zoom', { noWaitAfter: true });
    const overlay = await velair.overlay();
    await expect(overlay.getByTestId('external-prompt')).toBeVisible();
    await expect(overlay.getByTestId('external-prompt')).toContainText('zoommtg');
    await velair.shot('72-external-prompt');
    await overlay.getByTestId('external-deny').click();
    await velair.overlayHidden();
    expect(page.url()).toContain('/external');
  });

  test('find in page can match case', async ({ velair, fixtures }) => {
    await velair.openTab(`${fixtures}/page/Case`);
    await velair.tabPage('/page/Case');
    await velair.command('findInPage');
    const input = velair.shell.getByTestId('find-input');
    await input.fill('LOREM');
    await expect(velair.shell.getByTestId('find-count')).toContainText('/400');
    await velair.shell.getByTestId('find-match-case').click();
    await expect(velair.shell.getByTestId('find-count')).toContainText('0/0');
    await input.press('Escape');
  });

  test('local files open as tabs', async ({ velair }) => {
    const dir = mkdtempSync(join(tmpdir(), 'velair-file-'));
    const file = join(dir, 'local.html');
    writeFileSync(file, '<title>Local file</title><h1 id="local">from disk</h1>');
    try {
      await velair.shell.evaluate(
        (p) =>
          (
            window as unknown as { velair: { invoke: (c: string, r: unknown) => Promise<unknown> } }
          ).velair.invoke('tab/openPath', { path: p }),
        file,
      );
      const page = await velair.tabPage('local.html');
      await expect(page.locator('#local')).toHaveText('from disk');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('executable downloads are held until the user keeps them', async ({ velair, fixtures }) => {
    await velair.openTab(`${fixtures}/page/Dl`);
    const page = await velair.tabPage('/page/Dl');
    await page.evaluate((u) => {
      location.href = u;
    }, `${fixtures}/download/tool.sh`);
    const toast = velair.shell.getByTestId('toast');
    await expect(toast).toContainText('tool.sh can run programs');
    await expect
      .poll(
        async () =>
          (
            await evalMain<{ dangerous?: boolean; paused: boolean }[]>(
              velair,
              'return __velair.ctx.downloads.list()',
            )
          )[0],
      )
      .toMatchObject({ dangerous: true });
    await velair.shell.getByTestId('toast-action').click();
    await expect
      .poll(
        async () =>
          (await evalMain<{ state: string }[]>(velair, 'return __velair.ctx.downloads.list()'))[0]?.state,
      )
      .toBe('completed');
  });

  test('the command bar completes a known host inline, port included', async ({ velair, fixtures }) => {
    const first = await velair.openTab(`${fixtures}/page/Complete`);
    const host = new URL(fixtures).host;
    await velair.command('newTab');
    const overlay = await velair.overlay();
    const input = overlay.getByTestId('command-input');
    await input.pressSequentially('127', { delay: 30 });
    await expect(input).toHaveValue(host);
    const selection = await input.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd]);
    expect(selection).toEqual([3, host.length]);
    await input.press('Enter');
    await velair.overlayHidden();
    await expect
      .poll(async () => Object.values((await velair.state()).tabs).filter((t) => t.url.includes(host)).length)
      .toBe(2);
    expect((await velair.state()).tabs[first]).toBeDefined();
  });

  test('passwords: save after sign-in, then fill from the popover', async ({ velair, fixtures }) => {
    const available = await evalMain<boolean>(velair, 'return __velair.ctx.credentials.available()');
    test.skip(!available, 'OS keychain unavailable on this runner');
    await velair.openTab(`${fixtures}/login`);
    const page = await velair.tabPage('/login');
    await page.fill('#u', 'ada@example.com');
    await page.fill('#p', 'hunter2');
    await page.click('#go');
    const welcome = await velair.tabPage('/welcome');
    await expect(welcome.locator('#hello')).toHaveText('hello ada@example.com');
    const overlay = await velair.overlay();
    await expect(overlay.getByTestId('save-password')).toBeVisible();
    await expect(overlay.getByTestId('save-password')).toContainText('ada@example.com');
    await velair.shot('80-save-password');
    await overlay.getByTestId('save-password-save').click();
    await expect
      .poll(() => evalMain<{ username: string }[]>(velair, "return __velair.ctx.credentials.list('')"))
      .toEqual([expect.objectContaining({ username: 'ada@example.com' })]);
    // Back on the login page the popover offers the account; picking it types both fields.
    await welcome.evaluate((u) => {
      location.href = u;
    }, `${fixtures}/login`);
    const login = await velair.tabPage('/login');
    await login.focus('#p');
    await expect(overlay.getByTestId('autofill-popover')).toBeVisible();
    await velair.shot('81-autofill-popover');
    await overlay.getByTestId('autofill-account').first().click();
    await expect(login.locator('#u')).toHaveValue('ada@example.com');
    await expect(login.locator('#p')).toHaveValue('hunter2');
    // The popover closes once filled, lands on the password and stays away from filled fields.
    await velair.overlayHidden();
    expect(await login.evaluate(() => document.activeElement?.id)).toBe('p');
    await login.focus('#u');
    await new Promise((r) => setTimeout(r, 300));
    await expect(overlay.getByTestId('autofill-popover')).toHaveCount(0);
    // A click asks again; Escape dismisses without touching the page.
    await login.click('#u');
    await expect(overlay.getByTestId('autofill-popover')).toBeVisible();
    await login.keyboard.press('Escape');
    await velair.overlayHidden();
    await expect(login.locator('#u')).toHaveValue('ada@example.com');
    // Typing filters the accounts; Enter picks the highlighted one from the page itself.
    await evalMain(
      velair,
      `return __velair.ctx.credentials.importMany([{ origin: ${JSON.stringify(new URL(fixtures).origin)}, username: 'bob@example.com', password: 'b0b', updatedAt: Date.now() }])`,
    );
    await login.fill('#p', '');
    await login.fill('#u', '');
    await expect(overlay.getByTestId('autofill-account')).toHaveCount(2);
    await login.keyboard.type('b');
    await expect(overlay.getByTestId('autofill-account')).toHaveCount(1);
    await expect(overlay.getByTestId('autofill-account')).toContainText('bob@example.com');
    await velair.shot('81b-autofill-filtered');
    await login.keyboard.press('Enter');
    await expect(login.locator('#u')).toHaveValue('bob@example.com');
    await expect(login.locator('#p')).toHaveValue('b0b');
    await velair.overlayHidden();
    expect(await login.evaluate(() => location.pathname)).toBe('/login');
  });

  test('passwords: "Never" blocks future prompts for the site', async ({ velair, fixtures }) => {
    const available = await evalMain<boolean>(velair, 'return __velair.ctx.credentials.available()');
    test.skip(!available, 'OS keychain unavailable on this runner');
    await velair.openTab(`${fixtures}/login`);
    const page = await velair.tabPage('/login');
    await page.fill('#u', 'bob@example.com');
    await page.fill('#p', 'secret');
    await page.click('#go');
    const overlay = await velair.overlay();
    await expect(overlay.getByTestId('save-password')).toBeVisible();
    await overlay.getByTestId('save-password-never').click();
    await velair.overlayHidden();
    expect(await evalMain<string[]>(velair, 'return __velair.ctx.credentials.neverList()')).toHaveLength(1);
    await (
      await velair.tabPage('/welcome')
    ).evaluate((u) => {
      location.href = u;
    }, `${fixtures}/login`);
    const again = await velair.tabPage('/login');
    await again.fill('#u', 'bob@example.com');
    await again.fill('#p', 'secret2');
    await again.click('#go');
    await velair.tabPage('/welcome');
    await new Promise((r) => setTimeout(r, 1200));
    await expect(overlay.getByTestId('save-password')).toHaveCount(0);
  });

  test('known phishing URLs are blocked before loading, with a way through', async ({ velair, fixtures }) => {
    const bad = `${fixtures}/page/Phish`;
    await evalMain(velair, `__velair.ctx.safeBrowsing.addTestEntry(${JSON.stringify(bad)})`);
    await evalMain(velair, `__velair.ctx.tabs.openUrl({ input: ${JSON.stringify(bad)}, noAtc: true })`);
    const page = await velair.tabPage('velair://error');
    await expect(page.getByTestId('error-unsafe')).toBeVisible();
    await expect(page.getByTestId('error-unsafe')).toContainText('Deceptive site ahead');
    await velair.shot('82-unsafe-interstitial');
    await page.getByTestId('unsafe-proceed').click();
    const real = await velair.tabPage('/page/Phish');
    await expect(real.getByTestId('heading')).toHaveText('Phish');
  });

  test('shortcuts can be rebound and the new chord works on pages', async ({ velair, fixtures }) => {
    await velair.openTab(`${fixtures}/page/Keys2`);
    await velair.openTab('velair://shortcuts');
    const page = await velair.tabPage('velair://shortcuts');
    const row = page.locator('[data-shortcut-id="findInPage"]');
    await row.getByTestId('shortcut-keys').click();
    await expect(row).toContainText('Press keys');
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Alt+K' : 'Control+Alt+K');
    await expect
      .poll(
        async () =>
          (
            await evalMain<Record<string, string>>(
              velair,
              'return __velair.ctx.prefs.value.shortcutOverrides',
            )
          ).findInPage,
      )
      .toBe('CmdOrCtrl+Alt+K');
    await expect(row).toContainText('custom');
    // A chord already taken is refused with an explanation.
    await row.getByTestId('shortcut-keys').click();
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+D' : 'Control+D');
    await expect(row).toContainText('already used by');
    await page.keyboard.press('Escape');
    // The page sees the new chord (unreserved path through the preload).
    const keys = velair.shell.locator(`[data-tab-id]`).filter({ hasText: 'Keys2' });
    await keys.click();
    const web = await velair.tabPage('/page/Keys2');
    await web.keyboard.press(process.platform === 'darwin' ? 'Meta+Alt+K' : 'Control+Alt+K');
    await expect(velair.shell.getByTestId('find-bar')).toBeVisible();
  });
});

test.describe('browser identity', () => {
  test('a cross-site iframe sees the same Chrome user agent as its page', async ({ velair, fixtures }) => {
    await velair.openTab(`${fixtures}/page/Identity`);
    const page = await velair.tabPage('/page/Identity');
    const other = `${fixtures.replace('127.0.0.1', 'localhost')}/page/Framed`;
    await page.evaluate((src) => {
      const frame = document.createElement('iframe');
      frame.src = src;
      document.body.appendChild(frame);
    }, other);
    await expect.poll(() => page.frames().some((f) => f.url() === other)).toBe(true);
    const framed = page.frames().find((f) => f.url() === other);
    const top = await page.evaluate(() => navigator.userAgent);
    expect(top).toMatch(/Chrome\/\d+\.0\.0\.0 Safari/);
    expect(top).not.toMatch(/Electron|Velair/);
    expect(await framed?.evaluate(() => navigator.userAgent)).toBe(top);
  });
});
