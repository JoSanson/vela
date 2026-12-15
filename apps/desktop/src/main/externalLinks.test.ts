import type { Prefs } from '@velair/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OverlayManager } from './overlay';
import type { PrefsStore } from './prefs';

const openExternal = vi.fn(() => Promise.resolve());
vi.mock('electron', () => ({ shell: { openExternal } }));

const { ExternalLinkManager } = await import('./externalLinks');

describe('ExternalLinkManager', () => {
  let schemes: Prefs['externalSchemes'];
  let site: string;
  const shown: { id: string; url: string }[] = [];
  const overlay = {
    visible: false,
    current: { kind: 'none' },
    view: null,
    show: (_kind: string, prompt: { id: string; url: string }) => shown.push(prompt),
    hide: vi.fn(),
    onceHide: vi.fn(),
  } as unknown as OverlayManager;
  const prefs = {
    get value() {
      return { externalSchemes: schemes } as Prefs;
    },
    set: (patch: Partial<Prefs>) => {
      if (patch.externalSchemes) schemes = patch.externalSchemes;
    },
  } as unknown as PrefsStore;
  const manager = (): InstanceType<typeof ExternalLinkManager> =>
    new ExternalLinkManager(overlay, prefs, () => site);

  beforeEach(() => {
    schemes = {};
    site = 'https://meet.example';
    shown.length = 0;
    openExternal.mockClear();
  });

  it('remembers "always allow" for the site that asked, not for every site', () => {
    const m = manager();
    m.request('t1', 'zoommtg://join?id=1');
    expect(openExternal).not.toHaveBeenCalled();
    m.respond(shown[0]?.id ?? '', true, true);
    expect(openExternal).toHaveBeenCalledTimes(1);

    m.request('t1', 'zoommtg://join?id=2');
    expect(openExternal).toHaveBeenCalledTimes(2);

    site = 'https://evil.example';
    m.request('t2', 'zoommtg://join?id=attacker');
    expect(openExternal).toHaveBeenCalledTimes(2);
    expect(shown).toHaveLength(2);
  });

  it('asks again for an "always allow" saved per scheme by an older version', () => {
    schemes = { vscode: 'allow', slack: 'deny' };
    const m = manager();
    m.request('t1', 'vscode://file/etc/hosts');
    expect(openExternal).not.toHaveBeenCalled();
    expect(shown).toHaveLength(1);
    // A refusal can stay global: it opens nothing.
    m.request('t1', 'slack://open');
    expect(shown).toHaveLength(1);
  });

  it('keeps one pending question per tab and scheme, however often the page asks', () => {
    const m = manager();
    for (let i = 0; i < 50; i++) m.request('t1', `zoommtg://join?id=${i}`);
    expect(shown).toHaveLength(1);
    m.respond(shown[0]?.id ?? '', false, false);
    expect(shown).toHaveLength(1);
    // Another tab, or another scheme, is another question.
    m.request('t2', 'zoommtg://join');
    m.request('t2', 'slack://open');
    expect(shown).toHaveLength(2);
  });

  it('opens nothing for a page without a web origin', () => {
    site = '';
    manager().request('t1', 'zoommtg://join');
    expect(shown).toHaveLength(0);
    expect(openExternal).not.toHaveBeenCalled();
  });
});
