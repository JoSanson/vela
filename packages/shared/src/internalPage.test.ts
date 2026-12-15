import { describe, expect, it } from 'vitest';
import { isInternalPageUrl } from './internalPage';

describe('isInternalPageUrl', () => {
  it('accepts the documents Velair renders itself', () => {
    expect(isInternalPageUrl('velair://settings/passwords')).toBe(true);
    expect(isInternalPageUrl('velair://error/?kind=net')).toBe(true);
    expect(isInternalPageUrl('velair://anything-else/')).toBe(true);
  });

  it('refuses the favicon endpoint: its bytes come from websites', () => {
    expect(isInternalPageUrl('velair://favicon/token/evil.example')).toBe(false);
    expect(isInternalPageUrl('VELAIR://FAVICON/token/evil.example')).toBe(false);
  });

  it('refuses everything that is not on the internal scheme', () => {
    expect(isInternalPageUrl('https://settings/')).toBe(false);
    expect(isInternalPageUrl('https://evil.example/velair://settings')).toBe(false);
    expect(isInternalPageUrl('file:///velair://settings')).toBe(false);
    expect(isInternalPageUrl('')).toBe(false);
  });
});
