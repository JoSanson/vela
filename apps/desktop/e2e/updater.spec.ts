import { evalMain, expect, launchVelair, test } from './helpers';

// The updater library is loaded on the first check, in the built bundle, by a native import().
// Until v0.5.5 that load returned nothing and every check failed in silence: no release could
// reach an installed app. This runs the real check against a local feed.
test('a check loads the updater and sees the version the feed announces', async ({ fixtures }) => {
  const velair = await launchVelair({ fixtures, env: { VELAIR_UPDATE_URL: `${fixtures}/update` } });
  try {
    await evalMain(velair, 'return __velair.ctx.updater.check().then(() => null)');
    const status = (): Promise<{ version: string | null; error: string | null }> =>
      evalMain(
        velair,
        'const s = __velair.ctx.updater.status; return { version: s.version, error: s.error }',
      );
    await expect
      .poll(async () => (await status()).version, { message: JSON.stringify(await status()) })
      .toBe('99.0.0');
  } finally {
    await velair.close();
  }
});
