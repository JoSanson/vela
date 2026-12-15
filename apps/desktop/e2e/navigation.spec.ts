import { evalMain, expect, test } from './helpers';

test.describe('command bar', () => {
  test('fuzzy-finds an open tab and switches to it; plain words become a search', async ({
    velair,
    fixtures,
  }) => {
    await velair.openTab(`${fixtures}/page/Kangaroo`);
    await velair.openTab(`${fixtures}/page/Zebra`);
    await velair.command('newTab');
    const overlay = await velair.overlay();
    const input = overlay.getByTestId('command-input');
    await input.fill('kang');
    const results = overlay.getByTestId('command-result');
    await expect(results.first()).toContainText('Kangaroo');
    await velair.shot('10-command-fuzzy');
    await input.press('Enter');
    await expect
      .poll(async () => {
        const st = await velair.state();
        return st.tabs[st.spaces[st.activeSpaceId]?.activeTabId ?? '']?.url;
      })
      .toContain('Kangaroo');

    await velair.overlayHidden();
    await velair.command('newTab');
    await input.fill('hello world');
    await expect(results.first()).toContainText('Search');
    await input.press('Escape');
    await expect(overlay.getByTestId('overlay')).toHaveCount(0);
  });

  test('runs browser commands', async ({ velair }) => {
    await velair.command('newTab');
    const overlay = await velair.overlay();
    const input = overlay.getByTestId('command-input');
    await input.fill('toggle sidebar');
    await expect(overlay.getByTestId('command-result').first()).toContainText('Toggle sidebar');
    await input.press('Enter');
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
  });

  test('Cmd+L edits the current URL in place', async ({ velair, fixtures }) => {
    await velair.openTab(`${fixtures}/page/EditMe`);
    await velair.command('editUrl');
    const overlay = await velair.overlay();
    const input = overlay.getByTestId('command-input');
    await expect(input).toHaveValue(`${fixtures}/page/EditMe`);
    await input.fill(`${fixtures}/page/Edited`);
    await input.press('Enter');
    await expect
      .poll(async () => Object.values((await velair.state()).tabs).map((t) => t.url))
      .toEqual([`${fixtures}/page/Edited`]);
  });
});

test.describe('tab switcher', () => {
  test('Ctrl+Tab shows MRU tabs and Enter activates the previous one', async ({ velair, fixtures }) => {
    await velair.openTab(`${fixtures}/page/One`);
    await velair.openTab(`${fixtures}/page/Two`);
    await velair.command('nextTabMru');
    const overlay = await velair.overlay();
    await expect(overlay.getByTestId('switcher')).toBeVisible();
    const items = overlay.getByTestId('switcher-item');
    await expect(items).toHaveCount(2);
    await expect(items.nth(1)).toHaveAttribute('data-selected', 'true');
    await velair.shot('11-switcher');
    await overlay.keyboard.press('Enter');
    await expect
      .poll(async () => {
        const st = await velair.state();
        return st.tabs[st.spaces[st.activeSpaceId]?.activeTabId ?? '']?.url;
      })
      .toContain('One');
    await velair.overlayHidden();
    await velair.command('nextTabMru');
    await velair.command('nextTabMru');
    await expect(items.nth(0)).toHaveAttribute('data-selected', 'true');
    await overlay.keyboard.press('Escape');
  });
});

test.describe('find in page', () => {
  test('counts matches and steps through them', async ({ velair, fixtures }) => {
    await velair.openTab(`${fixtures}/page/Findable`);
    await velair.tabPage('/page/Findable');
    await velair.command('findInPage');
    const bar = velair.shell.getByTestId('find-bar');
    await expect(bar).toBeVisible();
    await velair.shell.getByTestId('find-input').fill('lorem');
    await expect(velair.shell.getByTestId('find-count')).toContainText('/400');
    await velair.shell.getByTestId('find-input').press('Enter');
    await expect(velair.shell.getByTestId('find-count')).toContainText('2/400');
    await velair.shot('12-find');
    await velair.shell.getByTestId('find-input').press('Escape');
    await expect(bar).toHaveCount(0);
  });
});

test.describe('split view', () => {
  test('opens a second pane from the command bar, resizes and closes it', async ({ velair, fixtures }) => {
    await velair.openTab(`${fixtures}/page/Left`);
    await velair.command('splitView');
    const overlay = await velair.overlay();
    const input = overlay.getByTestId('command-input');
    await input.fill(`${fixtures}/page/Right`);
    await input.press('Enter');
    await expect
      .poll(
        async () => (await velair.state()).spaces[(await velair.state()).activeSpaceId]?.split?.panes.length,
      )
      .toBe(2);
    await velair.overlayHidden();
    const bounds = await velair.app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      return win?.contentView.children.map((c) => c.getBounds()) ?? [];
    });
    // Both panes share one split row (Arc's), in pane order: left, then right.
    await expect(velair.shell.locator('[data-tab-id]').first()).toContainText('Left');
    await expect(velair.shell.locator('[data-tab-id]').nth(1)).toContainText('Right');
    const wide = bounds.filter((b) => b.width > 100);
    expect(wide.length).toBe(2);
    expect(Math.abs((wide[0]?.width ?? 0) - (wide[1]?.width ?? 0))).toBeLessThan(4);
    await velair.shot('13-split');

    const handle = velair.shell.getByTestId('split-handle');
    await expect(handle).toBeVisible();
    const box = await handle.boundingBox();
    if (!box) throw new Error('no handle');
    await velair.shell.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await velair.shell.mouse.down();
    await velair.shell.mouse.move(box.x + 200, box.y + box.height / 2, { steps: 8 });
    await velair.shell.mouse.up();
    await expect
      .poll(async () => {
        const st = await velair.state();
        const s = st.spaces[st.activeSpaceId]?.split as { sizes: number[] } | null;
        return s?.sizes[0] ?? 0;
      })
      .toBeGreaterThan(0.55);

    await velair.command('closeSplit');
    await expect
      .poll(async () => (await velair.state()).spaces[(await velair.state()).activeSpaceId]?.split)
      .toBeNull();
  });
});

test.describe('peek', () => {
  test('a cross-site link from a pinned tab opens in Peek; "open as tab" promotes it', async ({
    velair,
    fixtures,
  }) => {
    await velair.openTab(`${fixtures}/page/Pinned`);
    await velair.command('pinTab');
    await expect.poll(async () => Object.values((await velair.state()).tabs)[0]?.kind).toBe('pinned');
    const page = await velair.tabPage('/page/Pinned');
    await page.click('#ext', { noWaitAfter: true });
    const overlay = await velair.overlay();
    await expect(overlay.getByTestId('peek-toolbar')).toBeVisible();
    await velair.tabPage('localhost');
    await expect(overlay.getByTestId('peek-toolbar')).toContainText('Pinned-external');
    await velair.shot('14-peek');
    expect(page.url()).toContain('/page/Pinned');
    await overlay.getByTestId('peek-open').click();
    await expect.poll(async () => Object.values((await velair.state()).tabs).length).toBe(2);
    const st = await velair.state();
    expect(Object.values(st.tabs).some((t) => t.url.includes('localhost') && t.kind === 'today')).toBe(true);
    // The peek view itself becomes the tab's view: no second renderer for the same page.
    const count = await velair.app.evaluate(
      ({ webContents }) =>
        webContents.getAllWebContents().filter((w) => w.getURL().includes('Pinned-external')).length,
    );
    expect(count).toBe(1);
  });
});

test.describe('little window', () => {
  test('opens a floating window for an external link and sends it to the main window', async ({
    velair,
    fixtures,
  }) => {
    await velair.command('littleWindow', { url: `${fixtures}/page/Little` });
    const little = await velair.tabPage('little.html');
    await expect(little.getByTestId('little-bar')).toBeVisible();
    await expect(little.getByTestId('little-url')).toContainText('page/Little');
    await expect
      .poll(() => velair.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length))
      .toBe(2);
    await little.getByTestId('little-send').click();
    await expect
      .poll(async () => Object.values((await velair.state()).tabs).map((t) => t.url))
      .toContain(`${fixtures}/page/Little`);
    await expect
      .poll(() => velair.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length))
      .toBe(1);
  });
});

test.describe('windows', () => {
  test('⌘N opens a second window on the same Space with a Today of its own', async ({ velair, fixtures }) => {
    const first = await velair.openTab(`${fixtures}/page/One`);
    await velair.command('newWindow');
    await expect
      .poll(() => evalMain<number>(velair, 'return __velair.ctx.windows.all().length'), { timeout: 15_000 })
      .toBe(2);
    const wins = await evalMain<{ id: number; spaceId: string }[]>(
      velair,
      'return __velair.ctx.windows.all().map((w) => ({ id: w.win.id, spaceId: w.spaceId }))',
    );
    expect(new Set(wins.map((w) => w.spaceId)).size).toBe(2);
    const firstSpace = (await velair.state()).spaceOrder[0];
    const second = wins.find((w) => w.spaceId !== firstSpace) ?? wins[1];
    if (!second) throw new Error('no second window');
    expect(
      await evalMain<string | null>(
        velair,
        `return __velair.ctx.store.state.spaces[${JSON.stringify(second.spaceId)}]?.parentId ?? null`,
      ),
    ).toBe(firstSpace);
    await evalMain(
      velair,
      `__velair.ctx.tabs.openUrl({ input: ${JSON.stringify(`${fixtures}/page/Two`)}, spaceId: ${JSON.stringify(second.spaceId)}, noAtc: true })`,
    );
    await expect
      .poll(() =>
        evalMain<number | null>(
          velair,
          "const t = Object.values(__velair.ctx.store.state.tabs).find((x) => x.url.includes('/page/Two')); return t ? (__velair.ctx.tabs.windowOf(t.id)?.win.id ?? null) : null",
        ),
      )
      .toBe(second.id);
    // The first window keeps showing its own space and tab.
    expect(
      await evalMain<number | null>(
        velair,
        `return __velair.ctx.tabs.windowOf(${JSON.stringify(first)})?.win.id ?? null`,
      ),
    ).not.toBe(second.id);
    await evalMain(velair, `__velair.ctx.windows.byId(${second.id}).win.close()`);
    await expect.poll(() => evalMain<number>(velair, 'return __velair.ctx.windows.all().length')).toBe(1);
    expect((await velair.state()).tabs[first]).toBeDefined();
    await expect(velair.shell.locator(`[data-tab-id="${first}"]`)).toBeVisible();
  });
});
