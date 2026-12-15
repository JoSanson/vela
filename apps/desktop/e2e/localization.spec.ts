import { expect, test } from './helpers';

test.describe('localization', () => {
  test('the language setting switches menus, settings and the shell live', async ({ velair }) => {
    await velair.openTab('velair://settings');
    const settings = await velair.tabPage('velair://settings');
    const select = settings.getByTestId('settings-language');
    await expect(select).toHaveValue('system');
    await expect(settings.locator('html')).toHaveAttribute('lang', 'en');

    await select.selectOption('fr');
    await expect(settings.locator('html')).toHaveAttribute('lang', 'fr');
    await expect(settings.getByText('Langue', { exact: true })).toBeVisible();
    await expect(velair.shell.locator('html')).toHaveAttribute('lang', 'fr');
    await expect
      .poll(() =>
        velair.app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.items.map((i) => i.label) ?? []),
      )
      .toContain('Fichier');
    await velair.shot('90-settings-french');

    await select.selectOption('en');
    await expect(settings.locator('html')).toHaveAttribute('lang', 'en');
    await expect(settings.getByText('Language', { exact: true })).toBeVisible();
    await expect
      .poll(() =>
        velair.app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.items.map((i) => i.label) ?? []),
      )
      .toContain('File');
  });

  test('System follows the OS language', async ({ fixtures }) => {
    const { launchVelair } = await import('./helpers');
    const velair = await launchVelair({ fixtures, env: { VELAIR_LOCALE: 'fr-FR' } });
    try {
      await expect(velair.shell.locator('html')).toHaveAttribute('lang', 'fr');
      await velair.openTab('velair://settings');
      const settings = await velair.tabPage('velair://settings');
      await expect(settings.getByTestId('settings-language')).toHaveValue('system');
      await expect(settings.getByText('Langue', { exact: true })).toBeVisible();
    } finally {
      await velair.close();
    }
  });
});
