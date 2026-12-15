/* global document, innerWidth */
import { createRequire } from 'node:module';
const { chromium } = createRequire(new URL('../apps/desktop/package.json', import.meta.url))(
  '@playwright/test',
);
import assert from 'node:assert/strict';
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => {
    if (r.status() >= 400 && r.url().startsWith('http://127.0.0.1')) errors.push(r.url());
  });
  const base = 'http://127.0.0.1:4321';
  await page.goto(base + '/fr/blog/');
  const paths = await page.locator('.story').evaluateAll((links) => links.map((a) => a.pathname));
  assert.ok(paths.length >= 7);
  for (const width of [1440, 390, 320, 900]) {
    await page.setViewportSize({ width, height: 920 });
    for (const path of ['/fr/blog/', ...paths, '/fr/']) {
      await page.goto(base + path, { waitUntil: 'domcontentloaded' });
      await page.evaluate(() => document.fonts.ready);
      const issues = await page.evaluate(() => {
        const bad = [
          ...document.querySelectorAll('main h1,main h2,main p,.mast,.story,.prose table,.nav-inner'),
        ].filter(
          (n) => n.getBoundingClientRect().right > innerWidth + 1 || n.scrollWidth > n.clientWidth + 2,
        );
        document.querySelectorAll('[type="application/ld+json"]').forEach((el) => JSON.parse(el.textContent));
        return bad.map((n) => n.className || n.outerHTML.slice(0, 45));
      });
      if (issues.length) errors.push({ path, width, issues });
      assert.equal(await page.locator('h1').count(), 1);
      if (await page.locator('.prose fieldset:not(.tool)').count()) {
        for (const item of await page.getByRole('checkbox').all()) await item.check();
        assert.equal(await page.locator('fieldset:not(.tool) output').textContent(), 'Vérification terminée');
      }
      if (await page.locator('.tool').count()) {
        const tool = page.locator('.tool');
        const result = tool.locator('output');
        await tool.scrollIntoViewIfNeeded();
        if (width === 390 || width === 1440)
          await page.screenshot({ path: '/tmp/' + path.split('/')[3] + width + '.png' });
        switch (await tool.getAttribute('data-tool')) {
          case 'reprise':
            await tool.locator('select').selectOption('windows');
            assert.equal(await tool.locator('a').getAttribute('href'), '#windows');
            break;
          case 'temps':
            assert.match(await result.textContent(), /30 jours/);
            await tool.locator('[name=gain]').fill('0');
            assert.match(await result.textContent(), /Aucun gain/);
            break;
          case 'archive':
            assert.match(await result.textContent(), /Éligible/);
            await tool.locator('input').fill('24');
            assert.match(await result.textContent(), /Conservé/);
            break;
        }
        const questions = page.locator('details summary');
        assert.equal(await questions.count(), 6);
        await questions.first().click();
        assert.ok(await page.locator('details p').first().isVisible());
        if (width === 1440)
          console.info(
            path,
            await page
              .locator('.prose')
              .evaluate((el) => [
                el.textContent.trim().split(/\s+/).length,
                ...['h2', 'h3', 'table', 'a', 'p a'].map((sel) => el.querySelectorAll(sel).length),
              ]),
          );
      }
      if (path === '/fr/blog/') {
        if (width === 1440 || width === 390) await page.screenshot({ path: '/tmp/velair-' + width + '.png' });
        await page.getByRole('button', { name: 'Comparatifs' }).click();
        assert.ok((await page.locator('.feed .story:visible').count()) > 0);
        assert.equal(await page.locator('.feed .story:visible:not([data-topic="Comparatifs"])').count(), 0);
        await page.getByRole('button', { name: 'Tous' }).click();
      }
    }
  }
  console.info(errors);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
