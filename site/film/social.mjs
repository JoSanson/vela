// Render social previews from the site's fonts, logo and actual app screenshot.
import { writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(new URL('../../apps/desktop/package.json', import.meta.url));
const { chromium } = require('@playwright/test');
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  const assets = new URL('../src/assets/', import.meta.url);
  mkdirSync(new URL('./out/', import.meta.url), { recursive: true });
  for (const [locale, headline, body] of [
    ['fr', 'L’alternative open source à Arc.', 'Vos Spaces, vos dossiers et vos onglets épinglés.'],
    ['en', 'The open-source Arc alternative.', 'Your Spaces, folders and pinned tabs.'],
    ['es', 'La alternativa de código abierto a Arc.', 'Tus Spaces, carpetas y pestañas fijadas.'],
  ]) {
    const template = new URL('./out/social-' + locale + '.html', import.meta.url);
    writeFileSync(
      template,
      `<!DOCTYPE html><html lang="${locale}"><head><base href="${assets.href}"><link rel="stylesheet" href="site.css"><style>
body{width:1200px;height:630px;overflow:hidden;background:radial-gradient(800px 600px at 91% 70%,#8c60ea,#261645 58%,#090714);padding:67px 0 0 74px;font:500 30px/1.35 var(--f-body);color:#cec9e6}
header{display:flex;align-items:center;gap:18px;color:white;font:600 46px var(--f-display);letter-spacing:-2px}
h1{font:600 ${locale === 'es' ? 66 : 76}px/1.01 var(--f-display);margin:65px 0 25px;color:white;letter-spacing:-3px;width:565px;text-wrap:balance}
p{width:485px;margin:0;text-wrap:balance}
.shot{position:absolute;top:108px;left:655px;width:810px;border-radius:22px;box-shadow:0 30px 70px #0007;transform:perspective(1500px) rotateY(-14deg) rotateZ(3deg)}
footer{position:absolute;bottom:52px;font:500 19px var(--f-body);letter-spacing:2px;color:#d1b4ff}
</style></head><body><header><img src="img/logo.svg" width="64" alt="">Velair</header><h1>${headline}</h1><p>${body}</p><img class="shot" src="img/hero-1000.webp" alt=""><footer>macOS &nbsp; · &nbsp; WINDOWS</footer></body></html>`,
    );
    await page.goto(template.href, { timeout: 5000 });
    await page.evaluate(() => globalThis.document.fonts.ready);
    const data = await page.screenshot({ path: fileURLToPath(new URL('img/og-' + locale + '.png', assets)) });
    if (locale === 'en') {
      writeFileSync(new URL('../../docs/images/social-preview.png', import.meta.url), data);
    }
  }
} finally {
  await browser.close();
}
