import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { evalMain, expect, launchVelair, test } from './helpers';

test.describe('library', () => {
  test('opens on Downloads over the whole window, groups files by day, and Escape or Back closes it', async ({
    velair,
    fixtures,
  }) => {
    const id = await velair.openTab(`${fixtures}/page/Dl`);
    await velair.tabPage('/page/Dl');
    await evalMain(
      velair,
      `__velair.ctx.tabs.webContents(${JSON.stringify(id)}).downloadURL(${JSON.stringify(`${fixtures}/download/tool.sh`)})`,
    );
    await expect.poll(() => evalMain<number>(velair, 'return __velair.ctx.downloads.list().length')).toBe(1);

    await velair.shell.getByTestId('downloads-toggle').click();
    const library = velair.shell.getByTestId('library');
    const view = library.getByTestId('downloads-view');
    await expect(view).toBeVisible();
    await expect
      .poll(() => evalMain<boolean>(velair, 'return __velair.ctx.windows.main.libraryOpen'))
      .toBe(true);
    const row = view.getByTestId('download-item');
    await expect(row).toContainText('tool');
    await expect(row).toContainText('.sh');
    await velair.shot('80-library-downloads');

    await velair.shell.keyboard.press('Escape');
    await expect(library).toHaveCount(0);
    await expect
      .poll(() => evalMain<boolean>(velair, 'return __velair.ctx.windows.main.libraryOpen'))
      .toBe(false);

    await velair.shell.getByTestId('downloads-toggle').click();
    await expect(view).toBeVisible();
    await view.getByTestId('downloads-back').click();
    await expect(library).toHaveCount(0);

    const list = await evalMain<{ path: string }[]>(velair, 'return __velair.ctx.downloads.list()');
    rmSync(list[0]?.path ?? '', { force: true });
  });

  test('switches between Media, Downloads and Spaces, and reopens on the last panel', async ({ velair }) => {
    await velair.shell.getByTestId('downloads-toggle').click();
    const library = velair.shell.getByTestId('library');
    await expect(library.getByTestId('downloads-empty')).toBeVisible();
    await velair.shot('81-library-downloads-empty');

    await library.getByTestId('library-tab-media').click();
    await expect(library.getByTestId('library-media')).toBeVisible();
    await velair.shot('82-library-media');

    await library.getByTestId('library-tab-spaces').click();
    await expect(library.getByTestId('library-space')).toHaveCount(1);
    await velair.shot('83-library-spaces');

    await library.getByTestId('library-back').click();
    await expect(library).toHaveCount(0);
    await velair.shell.getByTestId('downloads-toggle').click();
    await expect(library.getByTestId('library-spaces')).toBeVisible();
  });

  test('hovering the Library button lifts the latest files over the sidebar', async ({
    velair,
    fixtures,
  }) => {
    const id = await velair.openTab(`${fixtures}/page/Dl`);
    await velair.tabPage('/page/Dl');
    await evalMain(
      velair,
      `__velair.ctx.tabs.webContents(${JSON.stringify(id)}).downloadURL(${JSON.stringify(`${fixtures}/download/blob.bin`)})`,
    );
    await expect.poll(() => evalMain<number>(velair, 'return __velair.ctx.downloads.list().length')).toBe(1);
    await expect
      .poll(() => evalMain<string>(velair, 'return __velair.ctx.downloads.list()[0].state'))
      .toBe('completed');

    await velair.shell.getByTestId('downloads-toggle').hover();
    const peek = velair.shell.getByTestId('library-peek');
    await expect(peek).toBeVisible();
    await expect(peek.getByTestId('library-peek-item').filter({ hasText: 'blob' })).toBeVisible();
    await velair.shot('84-library-peek');
    await velair.shell.getByTestId('url-pill').hover();
    await expect(peek).toHaveCount(0);

    const list = await evalMain<{ path: string }[]>(velair, 'return __velair.ctx.downloads.list()');
    rmSync(list[0]?.path ?? '', { force: true });
  });
});

test.describe('extension bar', () => {
  test('pins a new extension as a tile under the URL field; the puzzle lists and unpins it', async ({
    velair,
  }) => {
    await expect(velair.shell.getByTestId('extension-bar')).toHaveCount(0);
    const dir = join(__dirname, 'fixtures', 'ext-marker');
    await evalMain(velair, `return __velair.ctx.extensions.load(${JSON.stringify(dir)})`);
    const bar = velair.shell.getByTestId('extension-bar');
    await expect(bar).toBeVisible();
    await expect(bar.getByTestId('extension-tile')).toHaveCount(1);
    const url = await velair.shell.getByTestId('url-pill').boundingBox();
    const barBox = await bar.boundingBox();
    expect((barBox?.y ?? 0) > (url?.y ?? 0)).toBe(true);
    await velair.shot('82-extension-bar');

    await bar.getByTestId('extensions-more').click();
    const menu = velair.shell.getByTestId('extensions-menu');
    await expect(menu).toContainText('Velair Marker');
    await velair.shot('83-extensions-menu');
    const pin = menu.getByTestId('extension-pin');
    await expect(pin).toHaveAttribute('aria-pressed', 'true');
    await pin.click();
    await expect(pin).toHaveAttribute('aria-pressed', 'false');
    await expect(bar.getByTestId('extension-tile')).toHaveCount(0);
    expect(await evalMain<string[]>(velair, 'return __velair.ctx.prefs.value.extensionPins')).toEqual([]);
    await velair.shell.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
  });
});

test('after an Arc import, the Web Store extensions of Arc are offered for install', async ({ fixtures }) => {
  const root = mkdtempSync(join(tmpdir(), 'velair-import-'));
  const ext = join(
    root,
    'arc',
    'User Data',
    'Default',
    'Extensions',
    'eimadpbcbfnmbkopoojfekhnkhdbieeh',
    '4.9.0_0',
  );
  mkdirSync(ext, { recursive: true });
  writeFileSync(
    join(ext, 'manifest.json'),
    JSON.stringify({ name: 'Dark Reader', update_url: 'https://clients2.google.com/service/update2/crx' }),
  );
  writeFileSync(
    join(root, 'arc', 'StorableSidebar.json'),
    JSON.stringify({ version: 1, sidebar: { containers: [{ global: {} }, { spaces: [], items: [] }] } }),
  );
  const velair = await launchVelair({ fixtures, env: { VELAIR_IMPORT_ROOT: root } });
  try {
    await evalMain(velair, "__velair.ctx.tabs.openUrl({ input: 'velair://settings/#import', noAtc: true })");
    const page = await velair.tabPage('velair://settings');
    await page.getByTestId('import-run-arc').click();
    const step = page.getByTestId('arc-extensions');
    await expect(step).toBeVisible();
    await expect(step).toContainText('Dark Reader');
    await expect(step.getByRole('checkbox')).toBeChecked();
    await expect(page.getByTestId('arc-extensions-install')).toContainText('1');
    await page.screenshot({
      path: join(__dirname, '..', 'e2e-artifacts', 'screenshots', '84-arc-extensions.png'),
    });
  } finally {
    await velair.close();
    rmSync(root, { recursive: true, force: true });
  }
});
