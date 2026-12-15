// Downloads the free phishing/malware feeds Velair ships with (refreshed daily by the app itself):
//   - URLhaus (abuse.ch) malware hosts, as republished keyless by malware-filter
//   - OpenPhish community phishing URLs
// Stored as resources/safebrowsing/list.json; keeps the previous file when offline.
//
//   node scripts/fetch-safebrowsing.mjs [--force] [--strict]
//
// --strict (audit.yml, daily): exit 1 when a feed cannot be fetched, instead of quietly
// shipping the previous list. A feed that changes its URL or its terms must be noticed.
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'resources', 'safebrowsing');
const file = join(dir, 'list.json');
const MAX_AGE_MS = 24 * 3600 * 1000;

if (
  existsSync(file) &&
  Date.now() - statSync(file).mtimeMs < MAX_AGE_MS &&
  !process.argv.includes('--force')
) {
  process.stdout.write('[safebrowsing] list.json is fresh, skipping\n');
  process.exit(0);
}

// Keep in sync with src/main/safeBrowsing.ts.
const FEEDS = {
  hosts: [
    'https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-hosts.txt',
    'https://curbengh.github.io/malware-filter/urlhaus-filter-hosts.txt',
  ],
  urls: ['https://openphish.com/feed.txt'],
};
const strict = process.argv.includes('--strict');

async function text(mirrors) {
  let last = new Error('no mirror');
  for (const url of mirrors) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (res.ok) return await res.text();
      last = new Error(`${url}: HTTP ${res.status}`);
    } catch (err) {
      last = err;
    }
  }
  throw last;
}

try {
  const [hostfile, phish] = await Promise.all([text(FEEDS.hosts), text(FEEDS.urls)]);
  const hosts = hostfile
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => l.split(/\s+/)[1] ?? '')
    .filter((h) => h && h !== 'localhost');
  const urls = phish
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /^https?:\/\//i.test(l));
  if (hosts.length < 100) throw new Error(`malware feed looks empty (${hosts.length} hosts)`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, JSON.stringify({ fetchedAt: new Date().toISOString(), hosts, urls }));
  process.stdout.write(`[safebrowsing] wrote ${hosts.length} hosts + ${urls.length} urls\n`);
} catch (err) {
  const why = err instanceof Error ? err.message : String(err);
  if (strict) {
    process.stderr.write(`[safebrowsing] fetch failed (${why})\n`);
    process.exit(1);
  }
  process.stdout.write(
    `[safebrowsing] fetch failed (${why}); ${existsSync(file) ? 'keeping previous list' : 'no list available'}\n`,
  );
  if (!existsSync(file)) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, JSON.stringify({ fetchedAt: null, hosts: [], urls: [] }));
  }
}
