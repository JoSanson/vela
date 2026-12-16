import type { PasskeyPrompt } from '@velair/shared';
import { emit } from './ipc/typed';
import type { OverlayManager } from './overlay';

export interface PasskeyCandidate {
  credentialId: string;
  name?: string;
  displayName?: string;
}

interface Pending {
  prompt: PasskeyPrompt;
  done: (credentialId?: string) => void;
}

/**
 * A site asked for a passkey and the security key or Touch ID holds several accounts for it (or
 * one, on Touch ID): Chromium waits for the browser to say which. Without an answer the sign-in is
 * cancelled, so every request ends in exactly one `done`, with the chosen credential or nothing.
 */
export class PasskeyPrompts {
  private queue: Pending[] = [];
  private current: Pending | null = null;
  private waitingForOverlay = false;

  constructor(private readonly overlay: OverlayManager) {}

  choose(site: string, accounts: readonly PasskeyCandidate[], done: (credentialId?: string) => void): void {
    if (accounts.length === 0) {
      done();
      return;
    }
    this.queue.push({
      prompt: {
        id: crypto.randomUUID(),
        site,
        accounts: accounts.map((a) => ({
          credentialId: a.credentialId,
          name: a.name ?? '',
          displayName: a.displayName ?? '',
        })),
      },
      done,
    });
    this.pump();
  }

  /** The id must be one the prompt offered: the overlay never names a credential of its own. */
  respond(id: string, credentialId: string | null): void {
    const cur = this.current;
    if (cur?.prompt.id !== id) return;
    this.current = null;
    cur.done(cur.prompt.accounts.find((a) => a.credentialId === credentialId)?.credentialId);
    if (this.queue.length === 0 && this.overlay.current.kind === 'passkeyPrompt') this.overlay.hide();
    this.pump();
  }

  dismissAll(): void {
    const pending = [...(this.current ? [this.current] : []), ...this.queue];
    this.current = null;
    this.queue.length = 0;
    for (const p of pending) p.done();
  }

  private pump(): void {
    if (this.current || this.queue.length === 0) return;
    if (this.overlay.visible && this.overlay.current.kind !== 'passkeyPrompt') {
      if (this.waitingForOverlay) return;
      this.waitingForOverlay = true;
      this.overlay.onceHide(() => {
        this.waitingForOverlay = false;
        this.pump();
      });
      return;
    }
    const next = this.queue.shift();
    if (!next) return;
    this.current = next;
    this.overlay.show('passkeyPrompt', next.prompt);
    const wc = this.overlay.view?.webContents;
    if (wc) emit(wc, 'passkey/prompt', next.prompt);
  }
}
