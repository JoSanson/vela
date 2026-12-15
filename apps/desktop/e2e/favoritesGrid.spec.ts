import { expect, test } from './helpers';

test('the favorites grid folds beyond twelve and unfolds on demand', async ({ velair, fixtures }) => {
  await velair.app.evaluate((_e, base) => {
    const g = globalThis as unknown as {
      __velair: {
        core: { createTab: (init: Record<string, unknown>) => unknown };
        ctx: { store: { dispatch: (a: unknown) => void } };
      };
    };
    for (let i = 0; i < 15; i++) {
      const tab = g.__velair.core.createTab({
        url: `${base}/page/Fav${i}`,
        spaceId: null,
        kind: 'favorite',
        title: `Fav ${i}`,
        now: Date.now(),
      });
      g.__velair.ctx.store.dispatch({ type: 'tab/open', tab, activate: false });
    }
  }, fixtures);
  const grid = velair.shell.getByTestId('favorites');
  await expect(grid.locator('[data-dnd-fav]')).toHaveCount(11);
  const more = velair.shell.getByTestId('favorites-more');
  await expect(more).toHaveText('+4');
  await velair.shot('38-favorites-folded');
  await more.click();
  await expect(grid.locator('[data-dnd-fav]')).toHaveCount(15);
  await expect(more).toHaveAttribute('aria-label', 'Show fewer favorites');
  await more.click();
  await expect(grid.locator('[data-dnd-fav]')).toHaveCount(11);
});

test('a favorite with a live page shows the running dot', async ({ velair, fixtures }) => {
  await velair.app.evaluate((_e, base) => {
    const g = globalThis as unknown as {
      __velair: {
        core: { createTab: (init: Record<string, unknown>) => unknown };
        ctx: { store: { dispatch: (a: unknown) => void } };
      };
    };
    for (let i = 0; i < 4; i++) {
      const tab = g.__velair.core.createTab({
        url: `${base}/page/Live${i}`,
        spaceId: null,
        kind: 'favorite',
        title: `Live ${i}`,
        now: Date.now(),
      });
      g.__velair.ctx.store.dispatch({ type: 'tab/open', tab, activate: false });
    }
  }, fixtures);
  const cells = velair.shell.getByTestId('favorites').locator('[data-dnd-fav]');
  await expect(cells).toHaveCount(4);
  await expect(cells.nth(1)).toHaveAttribute('data-loaded', 'false');
  await cells.nth(1).click();
  await expect(cells.nth(1)).toHaveAttribute('data-loaded', 'true');
  await cells.nth(2).click();
  await expect(cells.nth(1)).toHaveAttribute('data-loaded', 'true');
  await expect(cells.nth(2)).toHaveAttribute('data-loaded', 'true');
  await expect(cells.nth(0)).toHaveAttribute('data-loaded', 'false');
  await velair.shell.waitForTimeout(400);
  await velair.shot('39-favorites-live-dot');
});
