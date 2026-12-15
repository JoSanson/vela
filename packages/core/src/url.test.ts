import { describe, expect, it } from 'vitest';
import {
  SEARCH_ENGINES,
  hostOf,
  httpsUpgradeCandidate,
  isInternalUrl,
  originOf,
  prettyUrl,
  resolveInput,
  resolveUntrustedInput,
  isWebUrl,
  searchUrl,
} from './url';
import type { SearchEngine } from './url';

const google: SearchEngine = SEARCH_ENGINES[0] ?? {
  id: 'g',
  name: 'G',
  searchUrl: 'https://g/?q=%s',
  suggestUrl: null,
};

describe('resolveInput', () => {
  it('treats host-like inputs as URLs', () => {
    expect(resolveInput('localhost:3000', google)).toEqual({ url: 'http://localhost:3000', isSearch: false });
    expect(resolveInput('localhost', google)).toEqual({ url: 'http://localhost', isSearch: false });
    expect(resolveInput('127.0.0.1:8080/admin', google)).toEqual({
      url: 'http://127.0.0.1:8080/admin',
      isSearch: false,
    });
    expect(resolveInput('[::1]:5173', google)).toEqual({ url: 'http://[::1]:5173', isSearch: false });
    expect(resolveInput('192.168.1.1', google)).toEqual({ url: 'https://192.168.1.1', isSearch: false });
    expect(resolveInput('github.com/foo', google)).toEqual({
      url: 'https://github.com/foo',
      isSearch: false,
    });
    expect(resolveInput('example.com:8443/x?y=1', google)).toEqual({
      url: 'https://example.com:8443/x?y=1',
      isSearch: false,
    });
    expect(resolveInput('  Docs.Example.IO  ', google)).toEqual({
      url: 'https://Docs.Example.IO',
      isSearch: false,
    });
  });

  it('passes through explicit schemes and velair://', () => {
    expect(resolveInput('https://example.com/a b', google)).toEqual({
      url: 'https://example.com/a b',
      isSearch: false,
    });
    expect(resolveInput('HTTP://Example.com', google)).toEqual({
      url: 'HTTP://Example.com',
      isSearch: false,
    });
    expect(resolveInput('mailto:someone@example.com', google)).toEqual({
      url: 'mailto:someone@example.com',
      isSearch: false,
    });
    expect(resolveInput('about:blank', google)).toEqual({ url: 'about:blank', isSearch: false });
    expect(resolveInput('velair://history', google)).toEqual({ url: 'velair://history', isSearch: false });
  });

  it('turns dangerous schemes into searches', () => {
    for (const input of ['javascript:alert(1)', 'JavaScript:alert(1)', 'data:text/html,<b>x</b>']) {
      const r = resolveInput(input, google);
      expect(r.isSearch).toBe(true);
      expect(r.url).toBe(`https://www.google.com/search?q=${encodeURIComponent(input)}`);
    }
  });

  it('turns plain text into a search', () => {
    expect(resolveInput('what is love', google)).toEqual({
      url: 'https://www.google.com/search?q=what%20is%20love',
      isSearch: true,
    });
    expect(resolveInput('3.14', google).isSearch).toBe(true);
    expect(resolveInput('hello', google).isSearch).toBe(true);
    expect(resolveInput('github.com is down', google).isSearch).toBe(true);
    expect(resolveInput('c++ templates', google).url).toContain('c%2B%2B');
  });

  it('returns an empty url for blank input', () => {
    expect(resolveInput('   ', google)).toEqual({ url: '', isSearch: false });
  });

  it('works with every bundled engine', () => {
    for (const engine of SEARCH_ENGINES) {
      expect(searchUrl('a&b', engine)).toBe(engine.searchUrl.replace('%s', 'a%26b'));
      expect(resolveInput('a&b', engine).url).toBe(engine.searchUrl.replace('%s', 'a%26b'));
    }
  });
});

describe('hostOf / originOf / isInternalUrl', () => {
  it('extracts host without www and origin, empty on invalid', () => {
    expect(hostOf('https://www.example.com:8443/path')).toBe('example.com');
    expect(hostOf('http://localhost:3000/')).toBe('localhost');
    expect(hostOf('nope')).toBe('');
    expect(originOf('https://www.example.com:8443/path?q')).toBe('https://www.example.com:8443');
    expect(originOf('nope')).toBe('');
    expect(isInternalUrl('velair://settings')).toBe(true);
    expect(isInternalUrl('https://velair.dev')).toBe(false);
  });
});

describe('prettyUrl', () => {
  it('strips https scheme, www and trailing slash', () => {
    expect(prettyUrl('https://www.example.com/')).toBe('example.com');
    expect(prettyUrl('https://example.com/docs/')).toBe('example.com/docs/');
    expect(prettyUrl('https://example.com:8443/a?b=1#c')).toBe('example.com:8443/a?b=1#c');
  });

  it('keeps non-https schemes and ports', () => {
    expect(prettyUrl('http://localhost:3000/')).toBe('http://localhost:3000');
    expect(prettyUrl('http://www.example.com/x')).toBe('http://example.com/x');
    expect(prettyUrl('ftp://files.example.com/')).toBe('ftp://files.example.com');
  });

  it('passes through velair://, invalid and empty input', () => {
    expect(prettyUrl('velair://history')).toBe('velair://history');
    expect(prettyUrl('not a url')).toBe('not a url');
    expect(prettyUrl('')).toBe('');
  });
});

describe('httpsUpgradeCandidate', () => {
  it('upgrades public http URLs and keeps path/query', () => {
    expect(httpsUpgradeCandidate('http://example.com/a?b=1')).toBe('https://example.com/a?b=1');
    expect(httpsUpgradeCandidate('http://example.com:80/')).toBe('https://example.com/');
  });
  it('leaves https, local and private hosts alone', () => {
    expect(httpsUpgradeCandidate('https://example.com/')).toBeNull();
    expect(httpsUpgradeCandidate('http://localhost:3000/')).toBeNull();
    expect(httpsUpgradeCandidate('http://127.0.0.1:8080/x')).toBeNull();
    expect(httpsUpgradeCandidate('http://192.168.1.10/')).toBeNull();
    expect(httpsUpgradeCandidate('http://printer.local/')).toBeNull();
    expect(httpsUpgradeCandidate('not a url')).toBeNull();
  });
});

// A link, an image address or a selection comes from the page; an extension picks its own URLs.
// Neither may land a tab on Velair's privileged pages or on a local file.
describe('resolveUntrustedInput', () => {
  const search = (q: string): { url: string; isSearch: boolean } => ({
    url: searchUrl(q, google),
    isSearch: true,
  });

  it('opens web addresses as they are', () => {
    expect(resolveUntrustedInput('https://example.org/a?b=1', google, 'page')).toEqual({
      url: 'https://example.org/a?b=1',
      isSearch: false,
    });
    expect(resolveUntrustedInput('example.org', google, 'page')).toEqual({
      url: 'https://example.org',
      isSearch: false,
    });
    expect(resolveUntrustedInput('some words', google, 'page')).toEqual(search('some words'));
  });

  it('turns internal pages, local files and other schemes into a search', () => {
    for (const hostile of [
      'velair://error/?kind=cert&url=https://bank.example',
      'vela://settings',
      'file:///etc/passwd',
      'view-source:https://example.org',
      'chrome-extension://abcdefghijklmnopabcdefghijklmnop/page.html',
    ]) {
      expect(resolveUntrustedInput(hostile, google, 'page')).toEqual(search(hostile));
    }
  });

  it('lets an extension open its own pages and a blank tab, nothing more', () => {
    const own = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop/options.html';
    expect(resolveUntrustedInput(own, google, 'extension')).toEqual({ url: own, isSearch: false });
    expect(resolveUntrustedInput('about:blank', google, 'extension')).toEqual({
      url: 'about:blank',
      isSearch: false,
    });
    expect(resolveUntrustedInput('velair://settings', google, 'extension').isSearch).toBe(true);
    expect(resolveUntrustedInput('file:///etc/passwd', google, 'extension').isSearch).toBe(true);
  });
});

describe('isWebUrl', () => {
  it('is true for http and https only', () => {
    expect(isWebUrl('https://example.org/')).toBe(true);
    expect(isWebUrl('HTTP://example.org/')).toBe(true);
    expect(isWebUrl('velair://settings')).toBe(false);
    expect(isWebUrl('file:///tmp/a.html')).toBe(false);
    expect(isWebUrl('javascript:alert(1)')).toBe(false);
    expect(isWebUrl('')).toBe(false);
  });
});
