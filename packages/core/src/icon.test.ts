import { describe, expect, it } from 'vitest';
import { isImageIcon, MAX_IMAGE_ICON_LENGTH } from './icon';

describe('isImageIcon', () => {
  it('recognises an inline PNG', () => {
    expect(isImageIcon('data:image/png;base64,iVBORw0KGgo=')).toBe(true);
  });

  it('leaves emoji and empty icons as text', () => {
    expect(isImageIcon('🚀')).toBe(false);
    expect(isImageIcon('')).toBe(false);
    expect(isImageIcon(null)).toBe(false);
    expect(isImageIcon(undefined)).toBe(false);
  });

  it('refuses other data and web addresses', () => {
    expect(isImageIcon('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false);
    expect(isImageIcon('data:text/html;base64,PGI+')).toBe(false);
    expect(isImageIcon('https://example.com/icon.png')).toBe(false);
    expect(isImageIcon('data:image/png;base64,iVBOR"onerror="x')).toBe(false);
  });

  it('refuses an image too large to keep in the state', () => {
    expect(isImageIcon(`data:image/png;base64,${'A'.repeat(MAX_IMAGE_ICON_LENGTH)}`)).toBe(false);
  });
});
