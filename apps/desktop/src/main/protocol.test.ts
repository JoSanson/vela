import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ net: {}, protocol: {} }));

const { shellDocument } = await import('./protocol');

// The shell used to be loaded from file://, which needs Electron's extra file-protocol privileges.
describe('shellDocument', () => {
  it('maps the shell host to the three shell documents', () => {
    expect(shellDocument('shell', '/index.html')).toBe('index.html');
    expect(shellDocument('shell', '/overlay.html')).toBe('overlay.html');
    expect(shellDocument('shell', '/little.html')).toBe('little.html');
  });

  it('serves nothing else as a shell document', () => {
    expect(shellDocument('shell', '/pages.html')).toBeNull();
    expect(shellDocument('shell', '/../main/index.js')).toBeNull();
    expect(shellDocument('shell', '/assets/index.js')).toBeNull();
    expect(shellDocument('settings', '/index.html')).toBeNull();
  });
});
