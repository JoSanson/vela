import { expect, test } from './helpers';

test.describe('command bar intelligence', () => {
  test('nothing typed: recent tabs, grouped', async ({ velair, fixtures }) => {
    await velair.openTab(`${fixtures}/page/Kangaroo`);
    await velair.openTab(`${fixtures}/page/Zebra`);
    await velair.command('newTab');
    const overlay = await velair.overlay();
    await expect(overlay.getByText('Tabs', { exact: true })).toBeVisible();
    await expect(overlay.getByTestId('command-result').first()).toContainText('Kangaroo');
    await velair.shot('40-omnibox-home');
  });

  test('one row per page: an open tab is offered as "Switch to tab"', async ({ velair, fixtures }) => {
    await velair.openTab(`${fixtures}/page/Zebra`);
    await velair.openTab(`${fixtures}/page/Alpha`);
    await velair.command('newTab');
    const overlay = await velair.overlay();
    await overlay.getByTestId('command-input').fill('zebra');
    const first = overlay.getByTestId('command-result').first();
    await expect(first).toHaveAttribute('data-kind', 'tab');
    await expect(first).toContainText('Switch to tab');
    await expect(overlay.locator('[data-testid="command-result"][data-kind="history"]')).toHaveCount(0);
    await velair.shot('41-omnibox-switch');
  });

  test('forgives typos', async ({ velair, fixtures }) => {
    await velair.openTab(`${fixtures}/page/Kangaroo`);
    await velair.openTab(`${fixtures}/page/Alpha`);
    await velair.command('newTab');
    const overlay = await velair.overlay();
    await overlay.getByTestId('command-input').fill('kanagroo');
    // A typo match is offered, but never takes Enter away from "search what I typed".
    await expect(overlay.locator('[data-testid="command-result"][data-kind="tab"]')).toContainText(
      'Kangaroo',
    );
    await expect(overlay.getByTestId('command-result').first()).toHaveAttribute('data-kind', 'search');
  });

  test('learns: the page picked for an input leads the next time', async ({ velair, fixtures }) => {
    await velair.openTab(`${fixtures}/page/Kangaroo`);
    await velair.command('closeTab');
    await expect.poll(async () => Object.values((await velair.state()).tabs).length).toBe(0);

    await velair.command('newTab');
    let overlay = await velair.overlay();
    await overlay.getByTestId('command-input').fill('kanga');
    const results = overlay.getByTestId('command-result');
    await expect(results.first()).toHaveAttribute('data-kind', 'search');
    await results.filter({ hasText: 'Kangaroo' }).first().click();
    await expect.poll(async () => Object.values((await velair.state()).tabs).length).toBe(1);
    await velair.overlayHidden();
    await velair.command('closeTab');
    await expect.poll(async () => Object.values((await velair.state()).tabs).length).toBe(0);

    await velair.command('newTab');
    overlay = await velair.overlay();
    await overlay.getByTestId('command-input').fill('kanga');
    await expect(overlay.getByTestId('command-result').first()).toContainText('Kangaroo');
    await expect(overlay.getByTestId('command-result').first()).not.toHaveAttribute('data-kind', 'search');
    await velair.shot('42-omnibox-learned');
  });

  test('answers arithmetic inline and copies the result', async ({ velair }) => {
    await velair.command('newTab');
    const overlay = await velair.overlay();
    const input = overlay.getByTestId('command-input');
    await input.fill('12*12');
    const first = overlay.getByTestId('command-result').first();
    await expect(first).toHaveAttribute('data-kind', 'answer');
    await expect(first).toContainText('144');
    await velair.shot('43-omnibox-calc');
    await input.press('Enter');
    await expect.poll(() => velair.app.evaluate(({ clipboard }) => clipboard.readText())).toBe('144');
  });

  test('converts units', async ({ velair }) => {
    await velair.command('newTab');
    const overlay = await velair.overlay();
    await overlay.getByTestId('command-input').fill('10 km to mi');
    await expect(overlay.getByTestId('command-result').first()).toContainText('6.2137 mi');
  });

  test('">" narrows to commands', async ({ velair }) => {
    await velair.command('newTab');
    const overlay = await velair.overlay();
    await overlay.getByTestId('command-input').fill('> side');
    const results = overlay.getByTestId('command-result');
    await expect(results.first()).toContainText('Toggle sidebar');
    const kinds = await results.evaluateAll((els) => els.map((e) => e.getAttribute('data-kind')));
    expect(kinds.every((k) => k === 'command')).toBe(true);
  });

  test('Shift+Enter opens the result in split view', async ({ velair, fixtures }) => {
    await velair.openTab(`${fixtures}/page/Left`);
    await velair.command('newTab');
    const overlay = await velair.overlay();
    const input = overlay.getByTestId('command-input');
    await input.fill(`${fixtures}/page/Right`);
    await input.press('Shift+Enter');
    await expect
      .poll(async () => {
        const st = await velair.state();
        return st.spaces[st.activeSpaceId]?.split?.panes.length;
      })
      .toBe(2);
  });
});
