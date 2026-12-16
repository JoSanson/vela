import { expect, test, type VelairApp } from './helpers';

async function openTab(velair: VelairApp, url: string): Promise<string> {
  const id = await velair.app.evaluate((_e, u) => {
    const g = globalThis as unknown as {
      __velair: { ctx: { tabs: { openUrl: (r: { input: string; noAtc: boolean }) => string } } };
    };
    return g.__velair.ctx.tabs.openUrl({ input: u, noAtc: true });
  }, url);
  await expect(velair.shell.locator(`[data-tab-id="${id}"]`)).toBeVisible();
  return id;
}

/** Rows glide into place after a reorder (FLIP); wait for that before measuring them. */
async function settled(velair: VelairApp, selector: string): Promise<void> {
  await velair.shell
    .locator(selector)
    .evaluate((el) =>
      Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => undefined))),
    );
}

async function dragRow(velair: VelairApp, fromId: string, to: { x: number; y: number }): Promise<void> {
  const row = velair.shell.locator(`[data-dnd-row="${fromId}"]`);
  await settled(velair, '[data-testid="sidebar"]');
  const box = await row.boundingBox();
  if (!box) throw new Error('row not visible');
  await velair.shell.mouse.move(box.x + 40, box.y + box.height / 2);
  await velair.shell.mouse.down();
  await velair.shell.mouse.move(box.x + 44, box.y + box.height / 2 + 8, { steps: 3 });
  await velair.shell.mouse.move(to.x, to.y, { steps: 10 });
  await velair.shell.mouse.up();
}

test.describe('sidebar', () => {
  test('pin, rename with F2, set an emoji, create a folder and nest a tab by drag & drop', async ({
    velair,
    fixtures,
  }) => {
    const a = await openTab(velair, `${fixtures}/page/Alpha`);
    const b = await openTab(velair, `${fixtures}/page/Beta`);
    await velair.command('pinTab');
    await expect.poll(async () => (await velair.state()).tabs[b]?.kind).toBe('pinned');
    await expect(velair.shell.getByTestId('pinned').locator(`[data-tab-id="${b}"]`)).toBeVisible();

    // rename
    await velair.shell.locator(`[data-tab-id="${b}"]`).focus();
    await velair.shell.keyboard.press('F2');
    const edit = velair.shell.getByTestId('inline-edit');
    await expect(edit).toBeVisible();
    await edit.fill('My Beta');
    await edit.press('Enter');
    await expect(velair.shell.locator(`[data-tab-id="${b}"]`)).toContainText('My Beta');
    await expect.poll(async () => (await velair.state()).tabs[b]?.title).toBe('Beta');

    // emoji via the ui command the native context menu triggers
    await velair.app.evaluate((_e, id) => {
      const g = globalThis as unknown as {
        __velair: {
          ctx: { windows: { main: { win: { webContents: { send: (ch: string, p: unknown) => void } } } } };
        };
      };
      g.__velair.ctx.windows.main.win.webContents.send('velair:ui/command', {
        id: 'pickIcon',
        payload: { id },
      });
    }, b);
    const picker = velair.shell.getByTestId('emoji-picker');
    await expect(picker).toBeVisible();
    await picker.getByRole('button', { name: '🚀' }).click();
    await expect.poll(async () => (await velair.state()).tabs[b]?.emoji).toBe('🚀');

    // new folder
    await velair.app.evaluate(() => {
      const g = globalThis as unknown as {
        __velair: {
          ctx: { windows: { main: { win: { webContents: { send: (ch: string, p: unknown) => void } } } } };
        };
      };
      g.__velair.ctx.windows.main.win.webContents.send('velair:ui/command', { id: 'newFolder', payload: {} });
    });
    await expect(velair.shell.getByTestId('inline-edit')).toBeVisible();
    await velair.shell.getByTestId('inline-edit').fill('Work');
    await velair.shell.getByTestId('inline-edit').press('Enter');
    const folderRow = velair.shell.locator('[data-dnd-type="folder"]');
    await expect(folderRow).toContainText('Work');

    // drag Alpha (today) into the folder
    const fb = await folderRow.boundingBox();
    if (!fb) throw new Error('no folder');
    await dragRow(velair, a, { x: fb.x + fb.width / 2, y: fb.y + fb.height / 2 });
    await expect
      .poll(async () => {
        const st = await velair.state();
        const folder = Object.values(
          (st as unknown as { folders: Record<string, { children: string[] }> }).folders,
        )[0];
        return folder?.children ?? [];
      })
      .toEqual([a]);
    await expect.poll(async () => (await velair.state()).tabs[a]?.kind).toBe('pinned');
    await velair.shot('20-sidebar-folder');
  });

  test('reorders Today tabs and drops a tab onto the favorites zone', async ({ velair, fixtures }) => {
    const a = await openTab(velair, `${fixtures}/page/A`);
    const b = await openTab(velair, `${fixtures}/page/B`);
    const c = await openTab(velair, `${fixtures}/page/C`);
    let st = await velair.state();
    expect(st.spaces[st.activeSpaceId]?.today).toEqual([c, b, a]);
    const rowA = await velair.shell.locator(`[data-dnd-row="${a}"]`).boundingBox();
    const rowC = await velair.shell.locator(`[data-dnd-row="${c}"]`).boundingBox();
    if (!rowA || !rowC) throw new Error('rows');
    await dragRow(velair, a, { x: rowC.x + 40, y: rowC.y + 3 });
    await expect
      .poll(async () => (await velair.state()).spaces[(await velair.state()).activeSpaceId]?.today)
      .toEqual([a, c, b]);

    // drag B to favorites: the zone appears while dragging
    await settled(velair, '[data-testid="sidebar"]');
    const rowB = await velair.shell.locator(`[data-dnd-row="${b}"]`).boundingBox();
    if (!rowB) throw new Error('rowB');
    await velair.shell.mouse.move(rowB.x + 40, rowB.y + rowB.height / 2);
    await velair.shell.mouse.down();
    await velair.shell.mouse.move(rowB.x + 44, rowB.y + 10, { steps: 3 });
    const fav = velair.shell.getByTestId('favorites');
    await expect(fav).toBeVisible();
    const fbx = await fav.boundingBox();
    if (!fbx) throw new Error('fav');
    await velair.shell.mouse.move(fbx.x + fbx.width / 2, fbx.y + fbx.height / 2, { steps: 8 });
    await velair.shell.mouse.up();
    st = await velair.state();
    expect(st.favorites).toEqual([b]);
    expect(st.tabs[b]?.kind).toBe('favorite');
    await velair.shot('21-sidebar-favorites');
  });

  test('drops a tab on the content area to open a split', async ({ velair, fixtures }) => {
    await openTab(velair, `${fixtures}/page/Main`);
    const second = await openTab(velair, `${fixtures}/page/Side`);
    await velair.app.evaluate(
      (_e, id) => {
        const g = globalThis as unknown as {
          __velair: { ctx: { store: { dispatch: (a: unknown) => void } } };
        };
        g.__velair.ctx.store.dispatch({ type: 'tab/activate', id, now: Date.now() });
      },
      (await velair.state()).spaces[(await velair.state()).activeSpaceId]?.today[1],
    );
    const content = await velair.shell.getByTestId('content').boundingBox();
    if (!content) throw new Error('content');
    await dragRow(velair, second, { x: content.x + content.width * 0.8, y: content.y + content.height / 2 });
    await expect
      .poll(
        async () => (await velair.state()).spaces[(await velair.state()).activeSpaceId]?.split?.panes.length,
      )
      .toBe(2);
  });

  test('hovering the left edge reveals a floating sidebar when hidden', async ({ velair, fixtures }) => {
    await openTab(velair, `${fixtures}/page/Hidden`);
    await velair.command('toggleSidebar');
    await expect.poll(() => layout(velair).then((l) => l.sidebarVisible)).toBe(false);
    await velair.shell.getByTestId('sidebar-edge').hover();
    const overlay = await velair.overlay();
    const floating = overlay.locator('[data-testid="sidebar"][data-floating="true"]');
    await expect(floating).toBeVisible();
    // Over a window-drag region the panel gets no pointer events and closes as if the pointer left.
    const regions = await floating.evaluate((el) =>
      [el, ...Array.from(el.querySelectorAll('*'))].map((n) => {
        const s = getComputedStyle(n);
        return s.getPropertyValue('app-region') || s.getPropertyValue('-webkit-app-region');
      }),
    );
    expect(regions).not.toContain('drag');
    await velair.shot('22-floating-sidebar');
    await overlay.keyboard.press('Escape');
    await expect(overlay.getByTestId('overlay')).toHaveCount(0);
  });

  test('the toggle in the floating sidebar docks it back', async ({ velair, fixtures }) => {
    await openTab(velair, `${fixtures}/page/Dock`);
    await velair.command('toggleSidebar');
    await expect.poll(() => layout(velair).then((l) => l.sidebarVisible)).toBe(false);
    await velair.shell.getByTestId('sidebar-edge').hover();
    const overlay = await velair.overlay();
    const floating = overlay.locator('[data-testid="sidebar"][data-floating="true"]');
    await expect(floating).toBeVisible();
    await floating.getByRole('button', { name: 'Hide sidebar' }).click();
    await expect.poll(() => layout(velair).then((l) => l.sidebarVisible)).toBe(true);
    await expect(overlay.getByTestId('overlay')).toHaveCount(0);
    await expect(velair.shell.locator('[data-testid="sidebar"][data-floating="false"]')).toBeVisible();
    await expect.poll(() => layout(velair).then((l) => l.sidebarReveal)).toBeUndefined();
  });
});

async function layout(velair: VelairApp): Promise<{ sidebarVisible: boolean; sidebarReveal?: number }> {
  return velair.app.evaluate(() => {
    const g = globalThis as unknown as {
      __velair: {
        ctx: { windows: { main: { layout: { sidebarVisible: boolean; sidebarReveal?: number } } } };
      };
    };
    return g.__velair.ctx.windows.main.layout;
  });
}

test.describe('spaces', () => {
  test('creates a themed space with the editor, switches with Ctrl+2 and deletes it', async ({
    velair,
    fixtures,
  }) => {
    await openTab(velair, `${fixtures}/page/Home`);
    await velair.shell.getByTestId('new-space').click();
    const overlay = await velair.overlay();
    const editor = overlay.getByTestId('space-editor');
    await expect(editor).toBeVisible();
    await overlay.getByTestId('space-name-input').fill('Work');
    await overlay.getByRole('button', { name: /Theme #FF7A59/i }).click();
    await overlay.getByTestId('new-profile-name').fill('Pro');
    await overlay.getByTestId('add-profile').click();
    await velair.shot('23-space-editor');
    await overlay.getByTestId('space-save').click();
    await expect.poll(async () => (await velair.state()).spaceOrder.length).toBe(2);
    let st = await velair.state();
    const work = st.spaces[st.activeSpaceId];
    expect(work?.name).toBe('Work');
    // Registered colour property: computed as rgb(), and it cross-fades over 320 ms.
    await expect
      .poll(() =>
        velair.shell.evaluate(() =>
          getComputedStyle(document.documentElement).getPropertyValue('--space-from').trim(),
        ),
      )
      .toBe('rgb(255, 122, 89)');
    expect(
      Object.values((st as unknown as { profiles: Record<string, { name: string }> }).profiles)[0]?.name,
    ).toBe('Pro');
    await expect(velair.shell.getByTestId('space-name')).toContainText('Work');
    await expect(velair.shell.locator('[data-tab-id]')).toHaveCount(0);

    await velair.command('space1');
    await expect.poll(async () => (await velair.state()).activeSpaceId).toBe(st.spaceOrder[0]);
    await expect(velair.shell.locator('[data-tab-id]')).toHaveCount(1);
    await velair.command('space2');
    await expect.poll(async () => (await velair.state()).activeSpaceId).toBe(work?.id);

    await velair.shell.getByTestId('space-name').click();
    await expect(overlay.getByTestId('space-editor')).toBeVisible();
    await overlay.getByTestId('space-delete').click();
    await expect.poll(async () => (await velair.state()).spaceOrder.length).toBe(1);
    st = await velair.state();
    expect(st.activeSpaceId).toBe(st.spaceOrder[0]);
  });
});

test('"Change icon" from the hover sidebar opens the picker in the hover sidebar', async ({
  velair,
  fixtures,
}) => {
  const tab = await velair.openTab(`${fixtures}/page/HoverIcon`);
  await velair.shell.evaluate(
    (r) =>
      (
        window as unknown as { velair: { invoke: (c: string, r: unknown) => Promise<unknown> } }
      ).velair.invoke('overlay/show', r),
    { kind: 'sidebar', payload: { width: 260 } },
  );
  const overlay = await velair.overlay();
  await expect(overlay.locator('[data-floating="true"]')).toBeVisible();
  // The native menu cannot be clicked from a test: its "Change icon…" item is run directly, asked
  // for by the hover sidebar's own page as a right-click there does.
  await velair.app.evaluate((_electron, tabId) => {
    type Item = { click?: () => void };
    const g = globalThis as unknown as {
      __velair: {
        ctx: { overlay: { view: { webContents: Electron.WebContents } | null } };
        sidebarMenu: (kind: string, id: string, asker: Electron.WebContents) => Item[];
      };
    };
    const asker = g.__velair.ctx.overlay.view?.webContents;
    if (!asker) throw new Error('no overlay view');
    g.__velair.sidebarMenu('tab', tabId, asker)[1]?.click?.();
  }, tab);
  await expect(overlay.getByTestId('emoji-picker')).toBeVisible();
  await expect(velair.shell.getByTestId('emoji-picker')).toHaveCount(0);
});

test('an image of your own becomes the icon of a tab', async ({ velair, fixtures }) => {
  const tab = await velair.openTab(`${fixtures}/page/OwnIcon`);
  await velair.app.evaluate((_electron, tabId) => {
    type Item = { click?: () => void };
    const g = globalThis as unknown as {
      __velair: {
        ctx: { windows: { main: { win: Electron.BrowserWindow } | null } };
        sidebarMenu: (kind: string, id: string, asker: Electron.WebContents) => Item[];
      };
    };
    const asker = g.__velair.ctx.windows.main?.win.webContents;
    if (!asker) throw new Error('no main window');
    g.__velair.sidebarMenu('tab', tabId, asker)[1]?.click?.();
  }, tab);
  await expect(velair.shell.getByTestId('emoji-picker')).toBeVisible();
  // A 1x1 PNG: whatever is picked is redrawn as a small square PNG kept with the tab.
  await velair.shell.getByTestId('emoji-image-input').setInputFiles({
    name: 'icon.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  await expect
    .poll(async () => {
      const tabs = (await velair.state()).tabs as Record<string, { emoji: string | null }>;
      return tabs[tab]?.emoji?.slice(0, 22);
    })
    .toBe('data:image/png;base64,');
  await expect(velair.shell.locator(`[data-tab-id="${tab}"]`).getByTestId('image-icon')).toBeVisible();
  await velair.shot('42-own-image-icon');
});
