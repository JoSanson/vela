import { describe, expect, it } from 'vitest';
import { PendingBypass } from './bypass';

const PAGE = 'velair://error/?kind=cert&url=https%3A%2F%2Frouter.local%2F';

describe('PendingBypass', () => {
  it('trusts a certificate only for the host whose warning the user accepted', () => {
    const b = new PendingBypass();
    b.offer(1, PAGE, { kind: 'cert', url: 'https://router.local/admin', fingerprint: 'sha256/AAA' });
    expect(b.accept(1, 'cert', PAGE)).toEqual({
      kind: 'cert',
      host: 'router.local',
      fingerprint: 'sha256/AAA',
    });
    expect(b.certificateTrusted('https://router.local/other', 'sha256/AAA')).toBe(true);
    // Same certificate presented for another name: a network attacker reusing an accepted one.
    expect(b.certificateTrusted('https://bank.example/', 'sha256/AAA')).toBe(false);
    expect(b.certificateTrusted('https://router.local/', 'sha256/BBB')).toBe(false);
    expect(b.certificateTrusted('https://www.router.local/', 'sha256/AAA')).toBe(false);
  });

  it('accepts nothing a warning page invents', () => {
    const b = new PendingBypass();
    expect(b.accept(1, 'cert', PAGE)).toBeNull();
    b.offer(1, PAGE, { kind: 'unsafe', url: 'https://bad.example/' });
    expect(b.accept(1, 'cert', PAGE)).toBeNull();
    expect(b.accept(2, 'unsafe', PAGE)).toBeNull();
  });

  it('drops the offer once the tab shows another page, and after one use', () => {
    const b = new PendingBypass();
    b.offer(1, PAGE, { kind: 'unsafe', url: 'https://bad.example/x' });
    expect(b.accept(1, 'unsafe', 'velair://error/?kind=unsafe&url=https%3A%2F%2Fother%2F')).toBeNull();
    b.offer(1, PAGE, { kind: 'unsafe', url: 'https://bad.example/x' });
    expect(b.accept(1, 'unsafe', PAGE)).toEqual({ kind: 'unsafe', host: 'bad.example' });
    expect(b.accept(1, 'unsafe', PAGE)).toBeNull();
    b.offer(1, PAGE, { kind: 'unsafe', url: 'https://bad.example/x' });
    b.forget(1);
    expect(b.accept(1, 'unsafe', PAGE)).toBeNull();
  });
});
