import { it, expect } from 'vitest';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import type { ArchivedTab, Tab } from '@velair/core';
import { existingProfile, upgradeArchived, upgradeTab, upgradeUrl } from './legacy';

it('prefers an existing Velair profile and only falls back to Vela on upgrade', () => {
  const base = mkdtempSync(join(tmpdir(), 'velair-upgrade-'));
  try {
    const old = join(base, 'Vela'),
      next = join(base, 'Velair');
    mkdirSync(old);
    mkdirSync(next);
    expect(existingProfile(base, next)).toBeUndefined();
    writeFileSync(join(old, 'state.db'), '');
    expect(existingProfile(base, next)).toBe(old);
    writeFileSync(join(next, 'prefs.json'), '{}');
    expect(existingProfile(base, next)).toBeUndefined();
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
it('upgrades only internal links', () => {
  expect(upgradeUrl('vela://settings/foo#account')).toBe('velair://settings/foo#account');
  expect(upgradeUrl('https://example.org/?q=vela://')).toBe('https://example.org/?q=vela://');
});
// Cached icons are addressed through the internal scheme: one saved before the rename points at
// a scheme nothing serves any more, and the tab falls back to a letter.
it('upgrades the cached icon of a saved tab and of an archived one', () => {
  const tab = { url: 'https://example.org/', favicon: 'vela://favicon/example.org?v=1' } as Tab;
  expect(upgradeTab(tab).favicon).toBe('velair://favicon/example.org?v=1');
  expect(upgradeTab({ ...tab, favicon: null }).favicon).toBeNull();
  expect(upgradeTab({ ...tab, favicon: 'https://example.org/icon.png' }).favicon).toBe(
    'https://example.org/icon.png',
  );
  const archived = { url: 'vela://settings', favicon: 'vela://favicon/example.org?v=1' } as ArchivedTab;
  expect(upgradeArchived(archived)).toMatchObject({
    url: 'velair://settings',
    favicon: 'velair://favicon/example.org?v=1',
  });
});
