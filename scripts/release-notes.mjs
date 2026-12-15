#!/usr/bin/env node
/* global process, console */
// Print the CHANGELOG.md section for a version (without its header). Empty output when the
// changelog or the section is missing, so callers can fall back to generated notes.
//
//   node scripts/release-notes.mjs <x.y.z|vx.y.z>
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const changelog = join(root, 'CHANGELOG.md');
const version = (process.argv[2] ?? '').replace(/^v/, '');

if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(version)) {
  console.error('usage: release-notes.mjs <version>');
  process.exit(2);
}
if (!existsSync(changelog)) process.exit(0);

const lines = readFileSync(changelog, 'utf8').split('\n');
const start = lines.findIndex(
  (l) => l.startsWith(`## [${version}]`) || l.split(' ', 2).join(' ') === `## ${version}`,
);
if (start >= 0) {
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith('## '));
  process.stdout.write(`${(end < 0 ? rest : rest.slice(0, end)).join('\n').trim()}\n`);
}
