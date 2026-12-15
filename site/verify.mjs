import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const dir = fileURLToPath(new URL('./dist/', import.meta.url));
const read = (p) => readFileSync(join(dir, p), 'utf8');
const urls = [...read('sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => new URL(m[1]));
assert.ok(urls.length >= 11);
const paths = new Set(urls.map((u) => u.pathname));
assert.equal(paths.size, urls.length);
const titles = new Set();
for (const u of urls) {
  const html = read(u.pathname + 'index.html');
  assert.ok(html.includes(`rel="canonical" href="${u.href}"`), u.href);
  assert.equal(html.match(/<h1\b/g)?.length, 1, u.href);
  const title = html.match(/<title>(.*?)<\/title>/)?.[1];
  assert.ok(title && !titles.has(title), title);
  titles.add(title);
  if (u.pathname.startsWith('/fr/blog/') && u.pathname !== '/fr/blog/') {
    const graph = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])[
      '@graph'
    ];
    const faq = graph.find((item) => item['@type'] === 'FAQPage').mainEntity;
    assert.equal(faq.length, html.match(/<summary>/g).length);
    const ids = Array.from(html.matchAll(/ id="([^"]+)"/g), (m) => m[1]);
    assert.equal(ids.length, new Set(ids).size);
    const post = graph.find((item) => item['@type'] === 'BlogPosting');
    assert.ok(post.wordCount > 0 && post.headline);
    console.info(u.pathname, post.wordCount, 'words', faq.length, 'FAQ');
  }
  for (const [, href] of html.matchAll(/(?:href|src)="(\/[^"]*|#[^"]*)"/g)) {
    const target = new URL(href, u);
    assert.ok(paths.has(target.pathname) || existsSync(join(dir, target.pathname)), href);
    if (target.hash)
      assert.ok(read(target.pathname + 'index.html').includes(`id="${target.hash.slice(1)}"`), href);
  }
  for (const [, schema] of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g))
    JSON.parse(schema);
}
console.info(urls.length, 'URLs verified');
