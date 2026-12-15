import { esc, comparison } from './article.mjs';
import pages from './src/pages.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const blog = '/fr/blog/';
const posts = pages.filter((p) => p.category);
const guides = pages.filter((p) => !p.category);
const url = (p) => (p.category ? blog : '/fr/') + p.slug + '/';
const bySlug = (s) => pages.find((p) => p.slug === s);
const img = (p) =>
  `<img class="shot" width="1000" height="625" src="/assets/img/${p.image}-1000.webp" srcset="/assets/img/${p.image}-1600.webp 1600w, /assets/img/${p.image}-1000.webp 1000w" sizes="(max-width:760px) 92vw, 54vw" alt="${{ spaces: 'Spaces dans la barre latérale', hero: 'Fenêtre de Velair', 'command-bar': 'Barre de commande', 'split-view': 'Vue partagée' }[p.image]}">`;
const label = (p) => p.category || 'Découvrir Velair';
const minutes = (p) => Math.ceil((p.wordCount ?? p.sections.flat().join(' ').split(/\s+/).length) / 210);
const card = (p) =>
  `<a class="story" data-topic="${label(p)}" href="${url(p)}"><div class="art">${img(p)}</div><div><small>${label(p)} · ${minutes(p)} min</small><h3>${esc(p.title)}</h3><p>${esc(p.lead)}</p><b>Lire la suite →</b></div></a>`;
const list = (title, items) =>
  `<section class="more"><h2>${title}</h2><div class="stories">${items.map(card).join('')}</div></section>`;
const cta = '<a class="btn btn-primary btn-sm" href="/fr/#final-title">Télécharger Velair</a>';
const index = `<h1>Le blog de Velair</h1><p class="intro">Quitter Arc, choisir un navigateur et apprivoiser sa barre latérale.</p>
<nav class="filters" hidden aria-label="Filtrer les articles">${['Tous', ...new Set(posts.map(label))].map((t, i) => `<button aria-pressed="${!i}">${t}</button>`).join('')}</nav>
<section class="feed" aria-label="Articles">${posts.map(card).join('')}</section>
${list('Découvrir Velair', guides)}`;
function body(p) {
  const ids = p.ids ?? p.sections.map((s, i) => 'partie-' + (i + 1));
  const table = p.table ? comparison(p.table) : '';
  const faq = p.faqs
    ? `<h2>Questions fréquentes</h2>${p.faqs.map(([q, a]) => `<details><summary><h3>${esc(q)}</h3></summary><p>${esc(a)}</p></details>`).join('')}`
    : `<h2>${esc(p.faq[0])}</h2><p>${esc(p.faq[1])}</p>`;
  return `<article><header class="cover"><div><small>${label(p)} · ${minutes(p)} min de lecture</small><h1>${esc(p.title)}</h1><p class="intro">${esc(p.lead)}</p>${p.category ? `<span>Équipe Velair · ${new Date(p.date || '2026-12-15').toLocaleDateString('fr-FR', { dateStyle: 'long', timeZone: 'UTC' })}</span>` : cta}</div><div class="art">${img(p)}</div></header>
 <div class="reading"><aside id="sommaire"><nav aria-label="Sommaire"><small>Sur cette page</small>${p.sections.map(([h], i) => `<a href="#${ids[i]}">${esc(h)}</a>`).join('')}<a href="#faq">${p.faqs ? 'Questions fréquentes' : 'Question fréquente'}</a><button hidden id="copy" aria-live="polite">Copier le lien ↗</button></nav></aside>
 <div class="prose">${p.sections.map(([h, ...ps], i) => `<section id="${ids[i]}"><h2>${esc(h)}</h2>${p.ids ? ps[0] : ps.map((s) => `<p>${esc(s)}</p>`).join('')}${i === 0 ? table : ''}</section>`).join('')}
 ${p.checks ? `<fieldset><legend>Votre liste de vérification</legend>${p.checks.map((c) => `<label><input type="checkbox"> ${esc(c)}</label>`).join('')}<output aria-live="polite"></output></fieldset>` : ''}
 <section id="faq">${faq}</section>
 <footer><small>Sources</small>${p.sources.map(([name, href]) => `<a href="${esc(href)}">${esc(name)} ↗</a>`).join('')}<a class="back" href="#sommaire">↑ Retour au sommaire</a></footer></div></div></article>
 ${list('À lire ensuite', p.next.map(bySlug))}`;
}
export function editorial(out, site) {
  const paths = [blog, ...pages.map(url)];
  if (new Set(paths).size !== paths.length) throw Error('Duplicate URL');
  for (const p of [null, ...pages]) {
    const path = p ? url(p) : blog;
    const title = p?.title || 'Blog Velair · Guides et comparatifs de navigateurs';
    const desc =
      p?.lead ||
      'Guides pour exporter vos données Arc, comparer les navigateurs et organiser vos onglets verticaux sur Mac et Windows.';
    const crumbs = [['Velair', '/fr/'], ...(p?.category ? [['Blog', blog]] : []), [p ? title : 'Blog', path]];
    const image = site + '/assets/img/' + (p?.image || 'hero') + '-1600.webp';
    const graph = [
      {
        '@type': 'BreadcrumbList',
        itemListElement: crumbs.map(([name, u], i) => ({
          '@type': 'ListItem',
          position: i + 1,
          name,
          item: site + u,
        })),
      },
      {
        '@type': p?.category ? 'BlogPosting' : p ? 'WebPage' : 'Blog',
        headline: title,
        description: desc,
        url: site + path,
        inLanguage: 'fr',
        image,
        author: { '@type': 'Organization', name: 'Velair', url: site + '/fr/' },
        ...(p?.category
          ? {
              datePublished: p.date || '2026-12-15',
              articleSection: p.category,
              wordCount: p.wordCount,
              mainEntityOfPage: site + path,
            }
          : {}),
      },
    ];
    if (p)
      graph.push({
        '@type': 'FAQPage',
        mainEntity: (p.faqs ?? [p.faq]).map(([name, text]) => ({
          '@type': 'Question',
          name,
          acceptedAnswer: { '@type': 'Answer', text },
        })),
      });
    const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}${p ? ' · Velair' : ''}</title>
 <meta name="description" content="${esc(desc)}"><link rel="canonical" href="${site + path}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:image" content="${image}"><meta property="og:url" content="${site + path}"><meta property="og:type" content="${p?.category ? 'article' : 'website'}"><meta name="twitter:card" content="summary_large_image">
 <link rel="icon" href="/assets/img/logo.svg"><link rel="stylesheet" href="/assets/site.css"><link rel="stylesheet" href="/assets/editorial.css">
 <script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replaceAll('<', '\\u003c')}</script><script defer src="/assets/editorial.js"></script></head>
 <body class="journal"><a class="skip" href="#main">Aller au contenu</a><div class="shell"><header class="mast"><a href="/fr/"><img width="32" height="32" src="/assets/img/logo.svg" alt="">Velair</a><a href="${blog}">Blog</a>${cta}</header>
 <main id="main"><nav class="trail" aria-label="Fil d’Ariane">${crumbs.map(([n, u], i) => (i === crumbs.length - 1 ? `<span aria-current="page">${esc(n)}</span>` : `<a href="${u}">${esc(n)}</a> /`)).join(' ')}</nav>${p ? body(p) : index}</main>
 <footer class="end"><h2>Retrouvez vos Spaces dans Velair.</h2>${cta}<a href="/fr/importer-arc/">Guide de migration →</a></footer></div></body></html>`;
    mkdirSync(join(out, path), { recursive: true });
    writeFileSync(join(out, path, 'index.html'), html);
  }
  writeFileSync(
    join(out, 'llms.txt'),
    '# Velair\n\n> Navigateur open source indépendant pour macOS et Windows.\n\n## Guides\n' +
      pages.map((p) => `- [${p.title}](${site + url(p)}): ${p.lead}`).join('\n') +
      '\n',
  );
  return paths;
}
