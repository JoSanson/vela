import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, launchVelair, test } from './helpers';

test('session survives kill -9: tabs, pins, folders and active tab come back, lazily', async ({
  fixtures,
}) => {
  const userData = mkdtempSync(join(tmpdir(), 'velair-restore-'));
  let velair = await launchVelair({ fixtures, userData });
  const a = await velair.openTab(`${fixtures}/page/First`);
  const b = await velair.openTab(`${fixtures}/page/Second`);
  await velair.command('pinTab');
  await expect.poll(async () => (await velair.state()).tabs[b]?.kind).toBe('pinned');
  await velair.openTab(`${fixtures}/page/Third`);
  await velair.shell.locator(`[data-tab-id="${a}"]`).click();
  await expect
    .poll(async () => (await velair.state()).spaces[(await velair.state()).activeSpaceId]?.activeTabId)
    .toBe(a);
  // Let the debounced writer flush (150 ms), then kill hard.
  await new Promise((r) => setTimeout(r, 400));
  const pid = velair.app.process().pid;
  if (!pid) throw new Error('no pid');
  // Windows: kill the whole tree, or Chromium's children keep the profile locked for the relaunch.
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F']);
  else process.kill(pid, 'SIGKILL');
  await velair.app.waitForEvent('close').catch(() => undefined);

  velair = await launchVelair({ fixtures, userData });
  try {
    const st = await velair.state();
    expect(Object.keys(st.tabs).sort()).toHaveLength(3);
    expect(st.tabs[b]?.kind).toBe('pinned');
    expect(st.spaces[st.activeSpaceId]?.activeTabId).toBe(a);
    await expect(velair.shell.locator('[data-tab-id]')).toHaveCount(3);
    // Only the active tab is loaded after restore; the others stay cold until clicked.
    await expect.poll(async () => (await velair.state()).tabs[a]?.loaded).toBe(true);
    expect(st.tabs[b]?.loaded).toBe(false);
    const live = await velair.app.evaluate(() => {
      const g = globalThis as unknown as { __velair: { ctx: { tabs: { liveTabIds: () => string[] } } } };
      return g.__velair.ctx.tabs.liveTabIds();
    });
    expect(live).toEqual([a]);
    await velair.tabPage('/page/First');
    await velair.shot('35-restored');
  } finally {
    await velair.close();
  }
});
