import { join } from 'node:path';
import { existsSync } from 'node:fs';
import type { Tab } from '@velair/core';

// Keep the original storage path and OS keyring on upgrade. Never move a live profile.
export function existingProfile(appData: string, preferred: string) {
  const old = join(appData, 'Vela');
  const hasData = (path: string) =>
    ['state.db', 'prefs.json', 'Partitions'].some((file) => existsSync(join(path, file)));
  return !hasData(preferred) && hasData(old) ? old : undefined;
}

export function upgradeUrl(url: string) {
  return typeof url === 'string' ? url.replace(/^vela:\/\//i, 'velair://') : url;
}
export function upgradeTab(tab: Tab) {
  return { ...tab, url: upgradeUrl(tab.url), homeUrl: tab.homeUrl ? upgradeUrl(tab.homeUrl) : tab.homeUrl };
}
