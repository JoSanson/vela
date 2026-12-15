import { net, protocol, type Session } from 'electron';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';

export const INTERNAL_SCHEME = 'velair';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.map': 'application/json',
};

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' velair: data: blob: https: http:; font-src 'self' data:; connect-src 'self' velair: http://localhost:* ws://localhost:*; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

/** Must run before app.whenReady(). */
export function registerInternalScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: INTERNAL_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
    },
  ]);
}

/**
 * velair://<page>/<path>  → pages.html (SPA, routes on location.host) or a bundled asset.
 * velair://shell/<doc>.html → the shell documents (main window, overlay, Little window).
 * Registered per session so tabs in any profile can show internal pages.
 */
const SHELL_DOCUMENTS = new Set(['index.html', 'overlay.html', 'little.html']);

/** `velair://shell/<document>.html`: the window chrome itself, served like any internal page. */
export function shellDocument(host: string, pathname: string): string | null {
  const name = pathname.replace(/^\//, '');
  return host === 'shell' && SHELL_DOCUMENTS.has(name) ? name : null;
}

/** Receives the path after `velair://favicon/` (`<token>/<host>`); the provider validates the token. */
export type FaviconProvider = (path: string) => { mime: string; data: Buffer } | null;

export function installInternalProtocol(
  ses: Session,
  rendererDir: string,
  devUrl: string | undefined,
  favicons: FaviconProvider,
): void {
  if (ses.protocol.isProtocolHandled(INTERNAL_SCHEME)) return;
  ses.protocol.handle(INTERNAL_SCHEME, async (request) => {
    const url = new URL(request.url);
    if (url.hostname === 'favicon') {
      // Only Velair's own documents may read cached favicons (web pages could otherwise probe history):
      // the path carries a per-launch secret token (a page can suppress the Referer, not guess it).
      const referer = request.headers.get('Referer') ?? '';
      if (referer && !/^(velair|file):/.test(referer)) return new Response(null, { status: 403 });
      const icon = favicons(decodeURIComponent(url.pathname.replace(/^\/+/, '')));
      if (!icon) return new Response(null, { status: 404 });
      return new Response(new Uint8Array(icon.data), {
        status: 200,
        // The bytes come from a website. As an <img> they are inert; opened as a document (an SVG
        // can carry script) they must run nothing and belong to no origin.
        headers: {
          'Content-Type': icon.mime,
          'Cache-Control': 'public, max-age=604800',
          'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'",
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
    const pathname = decodeURIComponent(url.pathname);
    const shell = shellDocument(url.hostname, pathname);
    if (shell) {
      // Each shell document carries its own CSP in a <meta> (it also allows crx: icons).
      try {
        return new Response(await readFile(join(rendererDir, shell)), {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff' },
        });
      } catch {
        return new Response('not found', { status: 404 });
      }
    }
    const isAsset = pathname.startsWith('/assets/') || /\.(ico|png|svg|woff2?|json|map)$/.test(pathname);
    const headers = { 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff' };
    if (devUrl) {
      const target = isAsset ? `${devUrl}${pathname}${url.search}` : `${devUrl}/pages.html`;
      const res = await net.fetch(target, { headers: { Accept: request.headers.get('Accept') ?? '*/*' } });
      const h = new Headers(res.headers);
      for (const [k, v] of Object.entries(headers)) h.set(k, v);
      return new Response(res.body, { status: res.status, headers: h });
    }
    const rel = isAsset ? pathname.replace(/^\/+/, '') : 'pages.html';
    const file = normalize(join(rendererDir, rel));
    if (!file.startsWith(rendererDir + sep)) return new Response('forbidden', { status: 403 });
    try {
      const body = await readFile(file);
      const type = MIME[extname(file)] ?? 'application/octet-stream';
      return new Response(body, { status: 200, headers: { 'Content-Type': type, ...headers } });
    } catch {
      return new Response('not found', { status: 404, headers });
    }
  });
}
