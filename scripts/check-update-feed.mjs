#!/usr/bin/env node
/* global process, console */
// Check the electron-updater metadata against the files about to be attached to a release.
//
//   node scripts/check-update-feed.mjs <assets-dir>
//
// Why: the updater downloads exactly the `url` it reads in latest.yml / latest-mac.yml and rejects
// a file whose sha512 differs. A name that changed on upload, or two builds of the same file,
// gives a release that looks complete and updates nobody.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) {
  console.error('usage: check-update-feed.mjs <assets-dir>');
  process.exit(2);
}

const errors = [];
for (const feed of ['latest.yml', 'latest-mac.yml']) {
  const file = join(dir, feed);
  if (!existsSync(file)) {
    errors.push(`${feed}: missing`);
    continue;
  }
  const doc = readFileSync(file, 'utf8');
  const entries = [...doc.matchAll(/^ {2}- url: (.+)\n {4}sha512: (.+)\n {4}size: (\d+)$/gm)].map(
    ([, url, sha512, size]) => ({ url: url.trim(), sha512: sha512.trim(), size: Number(size) }),
  );
  if (entries.length === 0) errors.push(`${feed}: no file entry`);

  const seen = new Set();
  for (const { url, sha512, size } of entries) {
    if (seen.has(url)) errors.push(`${feed}: ${url} is listed twice`);
    seen.add(url);
    const asset = join(dir, url);
    if (!existsSync(asset)) {
      errors.push(`${feed}: ${url} is not among the assets`);
      continue;
    }
    if (statSync(asset).size !== size) errors.push(`${feed}: ${url} size differs from the asset`);
    const actual = createHash('sha512').update(readFileSync(asset)).digest('base64');
    if (actual !== sha512) errors.push(`${feed}: ${url} sha512 differs from the asset`);
  }

  const path = /^path: (.+)$/m.exec(doc)?.[1]?.trim();
  if (!path || !seen.has(path)) errors.push(`${feed}: path "${path}" is not one of its files`);

  if (feed === 'latest-mac.yml') {
    const zips = [...seen].filter((u) => u.endsWith('.zip'));
    if (!zips.some((u) => u.includes('arm64'))) errors.push(`${feed}: no arm64 zip`);
    if (!zips.some((u) => !u.includes('arm64'))) errors.push(`${feed}: no x64 zip`);
  }
  console.info(`${feed}: ${entries.length} files`);
}

if (errors.length > 0) {
  for (const e of errors) console.error(`::error::${e}`);
  process.exit(1);
}
