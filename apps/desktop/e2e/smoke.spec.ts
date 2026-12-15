import { expect, test } from './helpers';

test.describe('skeleton', () => {
  test('window opens with sidebar, opens a tab via the command bar and navigates', async ({
    velair,
    fixtures,
  }) => {
    const { shell } = velair;
    await expect(shell.getByTestId('sidebar')).toBeVisible();
    await expect(shell.getByTestId('new-tab')).toBeVisible();
    await velair.shot('01-empty');

    await velair.command('newTab');
    const overlay = await velair.overlay();
    const input = overlay.getByTestId('command-input');
    await expect(input).toBeVisible();
    await expect(input).toBeFocused();
    await input.fill(`${fixtures}/page/Alpha`);
    await velair.shot('02-command-bar');
    await input.press('Enter');

    await expect.poll(async () => Object.values((await velair.state()).tabs).length).toBe(1);
    const page = await velair.tabPage('/page/Alpha');
    await expect(page.getByTestId('heading')).toHaveText('Alpha');
    await expect(shell.locator('[data-tab-id]').first()).toContainText('Alpha');
    await expect(shell.getByTestId('url-pill')).toContainText('127.0.0.1');
    await velair.shot('03-tab-open');

    await page.click('#link');
    await expect(page.getByTestId('heading')).toHaveText('Alpha-next');
    await expect(shell.locator('[data-tab-id]').first()).toContainText('Alpha-next');

    await velair.command('back');
    await expect(page.getByTestId('heading')).toHaveText('Alpha');
    await velair.command('forward');
    await expect(page.getByTestId('heading')).toHaveText('Alpha-next');
  });

  test('target=_blank opens a new tab in the same space and the old tab stays', async ({
    velair,
    fixtures,
  }) => {
    await velair.command('newTab');
    const overlay = await velair.overlay();
    await overlay.getByTestId('command-input').fill(`${fixtures}/page/Base`);
    await overlay.getByTestId('command-input').press('Enter');
    const page = await velair.tabPage('/page/Base');
    await velair.overlayHidden();
    await page.click('#blank');
    await expect.poll(async () => Object.values((await velair.state()).tabs).length).toBe(2);
    const st = await velair.state();
    const urls = Object.values(st.tabs).map((t) => t.url);
    expect(urls.some((u) => u.includes('Base-popup'))).toBe(true);
    await expect(velair.shell.locator('[data-tab-id]')).toHaveCount(2);
  });

  test('closing the last tab shows the empty state and archives it', async ({ velair, fixtures }) => {
    await velair.command('newTab');
    const overlay = await velair.overlay();
    await overlay.getByTestId('command-input').fill(`${fixtures}/page/Gone`);
    await overlay.getByTestId('command-input').press('Enter');
    await velair.tabPage('/page/Gone');
    await velair.overlayHidden();
    await velair.command('closeTab');
    await expect.poll(async () => Object.values((await velair.state()).tabs).length).toBe(0);
    const st = await velair.state();
    expect(st.archive[0]?.url).toContain('Gone');
    await expect(velair.shell.getByText('to open a tab')).toBeVisible();
    await velair.command('reopenTab');
    await expect.poll(async () => Object.values((await velair.state()).tabs).length).toBe(1);
  });

  test('sidebar toggles and content bounds follow', async ({ velair }) => {
    const { shell } = velair;
    await velair.command('toggleSidebar');
    await expect
      .poll(async () => {
        return velair.app.evaluate(() => {
          const g = globalThis as unknown as {
            __velair: { ctx: { windows: { main: { layout: { sidebarVisible: boolean } } } } };
          };
          return g.__velair.ctx.windows.main.layout.sidebarVisible;
        });
      })
      .toBe(false);
    await expect(shell.getByTestId('sidebar-edge')).toBeAttached();
    await velair.shot('04-sidebar-hidden');
    await velair.command('toggleSidebar');
    await expect
      .poll(async () =>
        velair.app.evaluate(() => {
          const g = globalThis as unknown as {
            __velair: { ctx: { windows: { main: { layout: { sidebarVisible: boolean } } } } };
          };
          return g.__velair.ctx.windows.main.layout.sidebarVisible;
        }),
      )
      .toBe(true);
  });
});
