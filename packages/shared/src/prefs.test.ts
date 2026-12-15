import { describe, expect, it } from 'vitest';
import { pagePrefsPatch } from './prefs';

describe('pagePrefsPatch', () => {
  it('keeps ordinary settings', () => {
    expect(pagePrefsPatch({ safeBrowsing: false, downloadDir: null })).toEqual({
      safeBrowsing: false,
      downloadDir: null,
    });
  });

  it('drops what would load code or start other applications', () => {
    expect(
      pagePrefsPatch({
        httpsUpgrade: false,
        extensionPaths: ['/tmp/evil-extension'],
        externalSchemes: { vscode: 'allow' },
      }),
    ).toEqual({ httpsUpgrade: false });
  });
});
