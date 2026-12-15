export interface SearchEngine {
  id: string;
  name: string;
  searchUrl: string;
  suggestUrl: string | null;
}

export const SEARCH_ENGINES: readonly SearchEngine[] = [
  {
    id: 'google',
    name: 'Google',
    searchUrl: 'https://www.google.com/search?q=%s',
    suggestUrl: 'https://suggestqueries.google.com/complete/search?client=firefox&q=%s',
  },
  {
    id: 'duckduckgo',
    name: 'DuckDuckGo',
    searchUrl: 'https://duckduckgo.com/?q=%s',
    suggestUrl: 'https://duckduckgo.com/ac/?type=list&q=%s',
  },
  { id: 'bing', name: 'Bing', searchUrl: 'https://www.bing.com/search?q=%s', suggestUrl: null },
  { id: 'brave', name: 'Brave Search', searchUrl: 'https://search.brave.com/search?q=%s', suggestUrl: null },
  { id: 'kagi', name: 'Kagi', searchUrl: 'https://kagi.com/search?q=%s', suggestUrl: null },
];

const SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;
const LOCALHOST_RE = /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(:\d+)?(\/.*)?$/i;
const IP_RE = /^(\d{1,3}\.){3}\d{1,3}(:\d+)?(\/.*)?$/;
const HOST_RE = /^([a-z0-9-]+\.)+[a-z]{2,63}(:\d+)?(\/.*)?$/i;

/** Decides whether the omnibox input is a URL or a search query, and returns a navigable URL. */
export function resolveInput(raw: string, engine: SearchEngine): { url: string; isSearch: boolean } {
  const input = raw.trim().replace(/^vela:\/\//i, 'velair://');
  if (!input) return { url: '', isSearch: false };
  if (input.startsWith('velair://')) return { url: input, isSearch: false };
  // Host checks first: `localhost:3000` / `example.com:8080` would otherwise parse as a scheme.
  if (!/\s/.test(input) && (LOCALHOST_RE.test(input) || IP_RE.test(input) || HOST_RE.test(input))) {
    return { url: `http${LOCALHOST_RE.test(input) ? '' : 's'}://${input}`, isSearch: false };
  }
  if (SCHEME_RE.test(input)) {
    if (/^(javascript|data):/i.test(input)) return { url: searchUrl(input, engine), isSearch: true };
    return { url: input, isSearch: false };
  }
  return { url: searchUrl(input, engine), isSearch: true };
}

const LOCAL_HOST_RE =
  /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|[^.]+\.local)$/i;

/** HTTPS-first: the https:// twin of a plain http:// URL, or null when upgrading makes no sense (local hosts). */
export function isWebUrl(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

/**
 * `resolveInput` for an address the user did not type: a link, an image or a selection from a
 * page, or a URL chosen by an extension. Only the web is reachable; anything else (internal pages,
 * local files, other schemes) becomes a search for the text. An extension may also open its own
 * pages and a blank tab.
 */
export function resolveUntrustedInput(
  raw: string,
  engine: SearchEngine,
  source: 'page' | 'extension',
): { url: string; isSearch: boolean } {
  const resolved = resolveInput(raw, engine);
  if (resolved.isSearch || isWebUrl(resolved.url)) return resolved;
  if (source === 'extension' && /^(chrome-extension:\/\/|about:blank$)/i.test(resolved.url)) return resolved;
  return { url: searchUrl(raw.trim(), engine), isSearch: true };
}

export function httpsUpgradeCandidate(url: string): string | null {
  if (!/^http:\/\//i.test(url)) return null;
  try {
    const u = new URL(url);
    if (LOCAL_HOST_RE.test(u.hostname)) return null;
    u.protocol = 'https:';
    if (u.port === '80') u.port = '';
    return u.toString();
  } catch {
    return null;
  }
}

export function searchUrl(query: string, engine: SearchEngine): string {
  return engine.searchUrl.replace('%s', encodeURIComponent(query));
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

/** Short, readable form for the URL bar: strips scheme for https and trailing slash. */
export function prettyUrl(url: string): string {
  if (!url) return '';
  if (url.startsWith('velair://')) return url.replace(/\/(?=$|[?#])/, '');
  if (/^(about|view-source|file):/i.test(url)) return url;
  try {
    const u = new URL(url);
    const host = u.host.replace(/^www\./, '');
    const rest = `${u.pathname}${u.search}${u.hash}`;
    const path = rest === '/' ? '' : rest;
    return u.protocol === 'https:' ? `${host}${path}` : `${u.protocol}//${host}${path}`;
  } catch {
    return url;
  }
}

export function isInternalUrl(url: string): boolean {
  return url.startsWith('velair://');
}
