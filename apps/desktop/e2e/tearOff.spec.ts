import type { Page } from '@playwright/test';
import { expect, test, type VelairApp } from './helpers';

type Bridge = { velair: { invoke: (c: string, r: unknown) => Promise<unknown> } };

const invoke = (shell: Page, channel: string, req: unknown): Promise<unknown> =>
  shell.evaluate(([c, r]) => (window as unknown as Bridge).velair.invoke(c, r), [channel, req] as const);

const windowCount = (velair: VelairApp): Promise<number> =>
  velair.app.evaluate(
    ({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => w.isVisible()).length,
  );

const visibleWindowIds = (velair: VelairApp): Promise<number[]> =>
  velair.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .filter((w) => w.isVisible())
      .map((w) => w.id),
  );

/** A screen point beside the window, inside the display: "dropped on the desktop". */
async function pointOutside(velair: VelairApp): Promise<{ x: number; y: number }> {
  return velair.app.evaluate(({ screen }) => {
    // Velair's own main window: on an unfocused runner the focused/first BrowserWindow may be another one.
    const win = (
      globalThis as unknown as {
        __velair: { ctx: { windows: { main: { win: Electron.BrowserWindow } | null } } };
      }
    ).__velair.ctx.windows.main?.win;
    const area = screen.getPrimaryDisplay().workArea;
    // Runners may open it maximized: leave room on its right first.
    const width = Math.min(900, Math.floor(area.width / 2));
    const height = Math.min(700, area.height - 40);
    if (win?.isMaximized()) win.unmaximize();
    win?.setBounds({ x: area.x + 20, y: area.y + 20, width, height });
    // The window's minimum width can exceed half of a small runner display: measure, don't assume.
    const right = win ? win.getBounds().x + win.getBounds().width : area.x + 20 + width;
    return { x: right + 60, y: area.y + 80 };
  });
}

test('a Today tab dropped outside the window tears off into a new window on the same Space', async ({
  velair,
  fixtures,
}) => {
  const a = await velair.openTab(`${fixtures}/page/TearA`);
  await velair.openTab(`${fixtures}/page/TearB`);
  const before = await velair.state();
  const rootId = before.activeSpaceId;
  const p = await pointOutside(velair);
  await invoke(velair.shell, 'tab/dropOut', { tabId: a, ...p });
  await expect.poll(() => windowCount(velair)).toBe(2);
  const s = await velair.state();
  const spaces = s.spaces as Record<
    string,
    { today: string[]; parentId?: string | null; activeTabId: string | null }
  >;
  const instance = Object.entries(spaces).find(([, sp]) => sp.parentId === rootId);
  expect(instance, 'the new window shows an instance of the same Space').toBeDefined();
  expect(instance?.[1].today).toEqual([a]);
  expect(instance?.[1].activeTabId).toBe(a);
  expect(spaces[rootId]?.today).not.toContain(a);
  expect(s.spaceOrder).toEqual(before.spaceOrder);
  await velair.shot('40-tear-off-new-window');
});

test('a tab dragged from the hover sidebar tears off too', async ({ velair, fixtures }) => {
  const a = await velair.openTab(`${fixtures}/page/HoverTearA`);
  await velair.openTab(`${fixtures}/page/HoverTearB`);
  const p = await pointOutside(velair);
  // The hover sidebar is the overlay view, not the window's shell: its drop must count the same.
  await invoke(velair.shell, 'overlay/show', { kind: 'sidebar', payload: { width: 260 } });
  const overlay = await velair.overlay();
  await invoke(overlay, 'tab/dragOut', { tabId: a, ...p });
  await invoke(overlay, 'tab/dropOut', { tabId: a, ...p });
  await expect.poll(() => windowCount(velair)).toBe(2);
});

test('⌘N opens the same Space with a Today of its own, and closing it folds the Today back', async ({
  velair,
  fixtures,
}) => {
  await velair.openTab(`${fixtures}/page/Home1`);
  const rootId = (await velair.state()).activeSpaceId;
  const first = await visibleWindowIds(velair);
  await velair.command('newWindow');
  await expect.poll(() => windowCount(velair)).toBe(2);
  const s = await velair.state();
  const spaces = s.spaces as Record<string, { today: string[]; parentId?: string | null }>;
  const instanceId = Object.keys(spaces).find((id) => spaces[id]?.parentId === rootId);
  expect(instanceId).toBeDefined();
  expect(spaces[instanceId ?? '']?.today).toEqual([]);
  // Not the focused window: on a runner the new window does not always take focus.
  await velair.app.evaluate(({ BrowserWindow }, known) => {
    for (const w of BrowserWindow.getAllWindows()) if (w.isVisible() && !known.includes(w.id)) w.close();
  }, first);
  await expect.poll(() => windowCount(velair)).toBe(1);
  await expect
    .poll(async () => Object.keys((await velair.state()).spaces).filter((id) => id !== rootId).length)
    .toBe(0);
});

test('⌘-click on a favorite opens its page as a new Today tab and keeps the favorite', async ({
  velair,
  fixtures,
}) => {
  await velair.app.evaluate((_e, base) => {
    const g = globalThis as unknown as {
      __velair: {
        core: { createTab: (init: Record<string, unknown>) => unknown };
        ctx: { store: { dispatch: (a: unknown) => void } };
      };
    };
    const tab = g.__velair.core.createTab({
      url: `${base}/page/FavCmd`,
      spaceId: null,
      kind: 'favorite',
      title: 'Fav cmd',
      now: Date.now(),
    });
    g.__velair.ctx.store.dispatch({ type: 'tab/open', tab, activate: false });
  }, fixtures);
  const cell = velair.shell.getByTestId('favorites').locator('[data-dnd-fav]').first();
  await cell.click({ modifiers: [process.platform === 'darwin' ? 'Meta' : 'Control'] });
  await expect
    .poll(async () => {
      const s = await velair.state();
      const space = s.spaces[s.activeSpaceId];
      return (space?.today ?? []).map((id) => s.tabs[id]?.url).filter((u) => u?.includes('/page/FavCmd'))
        .length;
    })
    .toBe(1);
  const s = await velair.state();
  expect(Object.values(s.tabs).filter((t) => t.kind === 'favorite')).toHaveLength(1);
  await velair.shot('41-favorite-cmd-click');
});
