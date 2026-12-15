import { it, expect } from 'vitest';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { existingProfile, upgradeUrl } from './legacy';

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
