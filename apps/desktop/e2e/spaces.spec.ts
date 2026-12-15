import { expect, test } from './helpers';

test('the Spaces palette lists, filters and switches spaces from the keyboard', async ({ velair }) => {
  await velair.app.evaluate(() => {
    const g = globalThis as unknown as {
      __velair: {
        core: { createSpace: (init: Record<string, unknown>) => { id: string } };
        ctx: { store: { dispatch: (a: unknown) => void } };
      };
    };
    for (const name of ['Work', 'Play', 'Music']) {
      const space = g.__velair.core.createSpace({ name, now: Date.now() });
      g.__velair.ctx.store.dispatch({ type: 'space/create', space });
    }
  });
  await velair.shell.getByTestId('all-spaces').click();
  const overlay = await velair.overlay();
  const palette = overlay.getByTestId('spaces');
  await expect(palette).toBeVisible();
  await expect(overlay.getByTestId('spaces-card')).toHaveCount(4);
  await velair.shot('39-spaces-palette');
  await overlay.getByTestId('spaces-search').fill('mu');
  await expect(overlay.getByTestId('spaces-card')).toHaveCount(1);
  await expect(overlay.getByTestId('spaces-card')).toContainText('Music');
  await overlay.keyboard.press('Enter');
  await velair.overlayHidden();
  await expect
    .poll(async () => (await velair.state()).spaces[(await velair.state()).activeSpaceId]?.name)
    .toBe('Music');
});
