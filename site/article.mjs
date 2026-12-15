import { widgets } from './widgets.mjs';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

export const esc = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const anchor = (s) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-$/, '');
function inline(s) {
  return esc(s).replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, text, href) => {
    assert.match(href, /^(https:\/\/|\/fr\/|#[a-z])/);
    return `<a href="${href}">${text}</a>`;
  });
}
export function comparison(rows) {
  const [labels, ...data] = rows;
  assert.ok(data.length && data.every((row) => row.length === labels.length));
  return `<table><thead><tr>${labels.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${data.map((row) => `<tr>${row.map((value, i) => `<td data-label="${esc(labels[i])}">${esc(value)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
// Article files use a restricted subset of Markdown plus labeled product captures.
export function article(slug) {
  const source = readFileSync(new URL('./src/articles/' + slug + '.md', import.meta.url), 'utf8').trim();
  const parts = source.split(/^## /m).slice(1);
  const [title, ...questions] = parts.pop().trim().split(/^### /m);
  assert.equal(title.trim(), 'Questions fréquentes');
  const faqs = questions.map((q) => {
    const pair = q.trim().split('\n');
    assert.equal(pair.length, 2);
    return pair;
  });
  assert.ok(faqs.length);
  const ids = [];
  const sections = parts.map((part) => {
    const [heading, ...blocks] = part.trim().split(/\n+/);
    const [name, id] = heading.replace(/}$/, '').split(' {#');
    const key = id || anchor(name);
    assert.match(key, /^[a-z0-9-]+$/);
    assert.ok(!ids.includes(key) && key !== 'faq');
    ids.push(key);
    const lines = [];
    for (let i = 0; i < blocks.length; i++) {
      const line = blocks[i];
      if (line.startsWith('@')) {
        const name = line.slice(1);
        assert.ok(Object.hasOwn(widgets, name));
        lines.push(`<fieldset class="tool" hidden data-tool="${name}">${widgets[name]}</fieldset>`);
      } else if (line.startsWith('### ')) lines.push(`<h3>${esc(line.slice(4))}</h3>`);
      else if (line.startsWith('|')) {
        const rows = [];
        do {
          rows.push(blocks[i].slice(1).split('|'));
          i++;
        } while (blocks[i]?.startsWith('|'));
        i--;
        lines.push(comparison(rows));
      } else if (line.startsWith('!')) {
        const [image, caption] = line.slice(1).split('|');
        assert.match(image, /^(spaces|command-bar|split-view|hero)$/);
        lines.push(
          `<figure><a href="/assets/img/${image}-1600.webp" aria-label="Agrandir la capture"><img loading="lazy" src="/assets/img/${image}-1000.webp" alt="${esc(caption)}" width="1000" height="625"></a><figcaption>${esc(caption)}</figcaption></figure>`,
        );
      } else lines.push(`<p>${inline(line)}</p>`);
    }
    return [name, lines.join('\n')];
  });
  const wordCount = source
    .replace(/\]\([^)]+\)/g, ']')
    .replace(/\|/g, ' ')
    .split(/\s+/)
    .filter((w) => /\p{L}/u.test(w)).length;
  return { sections, ids, faqs, wordCount };
}
