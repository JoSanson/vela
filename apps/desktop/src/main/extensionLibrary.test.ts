import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

// electron-chrome-extensions answers chrome.cookies.* for any extension, whatever its manifest
// declares; patches/ makes those calls require the "cookies" permission. This fails if the patch
// is dropped or a new version of the library is installed without it.
describe('electron-chrome-extensions as installed', () => {
  const dist = dirname(dirname(createRequire(import.meta.url).resolve('electron-chrome-extensions')));

  it.each(['cjs/index.js', 'esm/index.mjs'])('gates every cookies call on the permission in %s', (file) => {
    const source = readFileSync(join(dist, file), 'utf8');
    const calls = source.match(/handle\("cookies\.[A-Za-z]+",[^\n]*/g) ?? [];
    expect(calls.length).toBeGreaterThanOrEqual(5);
    for (const call of calls) expect(call).toContain('{ permission: "cookies" }');
  });
});
