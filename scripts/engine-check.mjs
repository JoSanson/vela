#!/usr/bin/env node
/* global process, console, fetch */
// Compare the Electron version pinned in apps/desktop/package.json with what npm publishes.
// Used by engine-watch.yml. Writes key=value pairs to $GITHUB_OUTPUT when set, else to stdout.
//
//   node scripts/engine-check.mjs [--major] [--force <version>]
//
// The target is the newest stable release of the *pinned major*: security fixes keep landing
// automatically while a newer major waits for a human. `--major` targets the newest stable of all.
//
// Outputs: current, target, latest, chromium, node, update, major (the target changes major),
//          major_available (a newer major exists), eol (the pinned major is out of Electron's
//          three-major support window)
import { execFileSync } from 'node:child_process';
import { readFileSync, appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SUPPORTED_MAJORS = 3;

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'apps/desktop/package.json'), 'utf8'));
const current = String(pkg.devDependencies.electron).replace(/^[\^~=]/, '');

const args = process.argv.slice(2);
const forceIdx = args.indexOf('--force');
const forced = forceIdx !== -1 ? args[forceIdx + 1] : undefined;
if (forceIdx !== -1 && !/^\d+\.\d+\.\d+$/.test(forced ?? '')) {
  console.error('--force expects an exact x.y.z version');
  process.exit(2);
}

const published = JSON.parse(
  execFileSync('npm', ['view', 'electron', 'versions', '--json'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  }),
);
const stable = published.filter((v) => /^\d+\.\d+\.\d+$/.test(v)).sort(compare);
const latest = stable.at(-1);
if (!latest) {
  console.error('npm returned no stable Electron version');
  process.exit(1);
}
const majorOf = (v) => Number(v.split('.')[0]);
const sameMajor = stable.filter((v) => majorOf(v) === majorOf(current)).at(-1) ?? current;

const target = forced ?? (args.includes('--major') ? latest : sameMajor);
const update = forced ? forced !== current : compare(target, current) > 0;
const { chromium, node } = await releaseInfo(target);

const out = {
  current,
  target,
  latest,
  chromium,
  node,
  update: String(update),
  major: String(update && majorOf(target) !== majorOf(current)),
  major_available: String(majorOf(latest) > majorOf(current)),
  eol: String(majorOf(latest) - majorOf(current) >= SUPPORTED_MAJORS),
};
const lines = Object.entries(out).map(([k, v]) => `${k}=${v}`);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`);
console.info(lines.join('\n'));

function compare(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  }
  return 0;
}

async function releaseInfo(version) {
  try {
    const res = await fetch('https://releases.electronjs.org/releases.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const releases = await res.json();
    const hit = releases.find((r) => r.version === version);
    return { chromium: hit?.chrome ?? 'unknown', node: hit?.node ?? 'unknown' };
  } catch (err) {
    console.error(`warning: could not fetch releases.json (${err.message})`);
    return { chromium: 'unknown', node: 'unknown' };
  }
}
