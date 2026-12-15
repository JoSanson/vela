#!/usr/bin/env node
/* global process, console */
// Add one line to the "Unreleased" section of CHANGELOG.md, under a "### <Section>" heading
// (created at the end of Unreleased when missing).
//
//   node scripts/changelog-add.mjs <Section> <line>
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [section, line] = process.argv.slice(2);
if (!section || !line) {
  console.error('usage: changelog-add.mjs <Section> <line>');
  process.exit(2);
}

const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'CHANGELOG.md');
const md = readFileSync(file, 'utf8');
const start = md.search(/^## \[?Unreleased\]?.*$/im);
if (start === -1) {
  console.error('warning: no "Unreleased" section in CHANGELOG.md, left untouched');
  process.exit(0);
}
const bodyStart = md.indexOf('\n', start) + 1;
const next = md.slice(bodyStart).search(/^## /m);
const end = next === -1 ? md.length : bodyStart + next;
let body = md.slice(bodyStart, end).trim();

const heading = `### ${section}`;
const at = body.indexOf(heading);
if (at === -1) {
  body = `${body ? `${body}\n\n` : ''}${heading}\n\n- ${line}`;
} else {
  const sectionEnd = body.indexOf('\n### ', at + heading.length);
  const head = (sectionEnd === -1 ? body : body.slice(0, sectionEnd)).trimEnd();
  const tail = sectionEnd === -1 ? '' : body.slice(sectionEnd);
  body = `${head}\n- ${line}${tail ? `\n${tail}` : ''}`;
}

writeFileSync(file, `${md.slice(0, bodyStart)}\n${body}\n\n${md.slice(end)}`);
