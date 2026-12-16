import type { PasskeyPrompt } from '@velair/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OverlayManager } from './overlay';

vi.mock('electron', () => ({}));

const { PasskeyPrompts } = await import('./passkeys');

describe('PasskeyPrompts', () => {
  const shown: PasskeyPrompt[] = [];
  const state = { visible: false, kind: 'none' };
  let afterHide: (() => void) | null = null;
  const overlay = {
    get visible() {
      return state.visible;
    },
    get current() {
      return { kind: state.kind };
    },
    view: null,
    show: (kind: string, prompt: PasskeyPrompt) => {
      state.visible = true;
      state.kind = kind;
      shown.push(prompt);
    },
    hide: () => {
      state.visible = false;
      state.kind = 'none';
    },
    onceHide: (fn: () => void) => {
      afterHide = fn;
    },
  } as unknown as OverlayManager;
  const accounts = [
    { credentialId: 'a1', name: 'ada@example.com' },
    { credentialId: 'b2', displayName: 'Grace' },
  ];

  beforeEach(() => {
    shown.length = 0;
    state.visible = false;
    state.kind = 'none';
    afterHide = null;
  });

  it('answers the site with the account the user picked', () => {
    const prompts = new PasskeyPrompts(overlay);
    const done = vi.fn();
    prompts.choose('login.example', accounts, done);
    expect(shown[0]).toMatchObject({
      site: 'login.example',
      accounts: [
        { credentialId: 'a1', name: 'ada@example.com', displayName: '' },
        { credentialId: 'b2', name: '', displayName: 'Grace' },
      ],
    });
    prompts.respond(shown[0]?.id ?? '', 'b2');
    expect(done).toHaveBeenCalledExactlyOnceWith('b2');
    expect(state.visible).toBe(false);
  });

  it('cancels when the answer is not one of the offered accounts, or is nothing', () => {
    const prompts = new PasskeyPrompts(overlay);
    const forged = vi.fn();
    prompts.choose('login.example', accounts, forged);
    prompts.respond(shown[0]?.id ?? '', 'zz');
    expect(forged).toHaveBeenCalledExactlyOnceWith(undefined);
    const cancelled = vi.fn();
    prompts.choose('login.example', accounts, cancelled);
    prompts.respond(shown[1]?.id ?? '', null);
    expect(cancelled).toHaveBeenCalledExactlyOnceWith(undefined);
  });

  it('ignores an answer to a prompt that is not the one on screen', () => {
    const prompts = new PasskeyPrompts(overlay);
    const done = vi.fn();
    prompts.choose('login.example', accounts, done);
    prompts.respond('not-this-one', 'a1');
    expect(done).not.toHaveBeenCalled();
  });

  it('never leaves a site waiting: closing the prompt cancels every pending request', () => {
    const prompts = new PasskeyPrompts(overlay);
    const first = vi.fn();
    const second = vi.fn();
    prompts.choose('one.example', accounts, first);
    prompts.choose('two.example', accounts, second);
    prompts.dismissAll();
    expect(first).toHaveBeenCalledExactlyOnceWith();
    expect(second).toHaveBeenCalledExactlyOnceWith();
    prompts.dismissAll();
    expect(first).toHaveBeenCalledTimes(1);
  });

  it('asks one site after the other, and waits for another overlay to close', () => {
    const prompts = new PasskeyPrompts(overlay);
    state.visible = true;
    state.kind = 'commandBar';
    const done = vi.fn();
    prompts.choose('one.example', accounts, done);
    expect(shown).toHaveLength(0);
    state.visible = false;
    state.kind = 'none';
    afterHide?.();
    expect(shown).toHaveLength(1);
    prompts.choose('two.example', accounts, vi.fn());
    expect(shown).toHaveLength(1);
    prompts.respond(shown[0]?.id ?? '', 'a1');
    expect(shown).toHaveLength(2);
    expect(shown[1]?.site).toBe('two.example');
  });

  it('cancels at once when there is no account to offer', () => {
    const done = vi.fn();
    new PasskeyPrompts(overlay).choose('login.example', [], done);
    expect(done).toHaveBeenCalledExactlyOnceWith();
    expect(shown).toHaveLength(0);
  });
});
