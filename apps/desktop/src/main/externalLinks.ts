import type { Id } from '@velair/core';
import type { ExternalPrompt } from '@velair/shared';
import { shell } from 'electron';
import { emit } from './ipc/typed';
import type { OverlayManager } from './overlay';
import type { PrefsStore } from './prefs';

interface Pending {
  prompt: ExternalPrompt;
  /** Where a remembered answer is stored: the asking site and the scheme. */
  key: string;
}

/**
 * Links to other applications (`zoommtg:`, `slack:`, `vscode:`…). Chromium would silently drop
 * them; Velair asks ("Open in app?") and remembers the answer in prefs, per site and scheme: an
 * "always" given to one site must not let every other site start that application with its own
 * arguments. Answers saved per scheme alone by older versions still refuse, never allow.
 */
export class ExternalLinkManager {
  private queue: Pending[] = [];
  private current: Pending | null = null;
  private waitingForOverlay = false;

  constructor(
    private readonly overlay: OverlayManager,
    private readonly prefs: PrefsStore,
    /** The web origin of the page shown in a tab, '' when it has none. */
    private readonly siteOf: (tabId: Id) => string,
  ) {}

  request(tabId: Id, url: string): void {
    const scheme = url.slice(0, url.indexOf(':')).toLowerCase();
    const site = this.siteOf(tabId);
    if (!scheme || !/^https?:\/\//.test(site)) return;
    const key = `${site} ${scheme}`;
    const saved = this.prefs.value.externalSchemes;
    if (saved[key] === 'allow') {
      void shell.openExternal(url).catch(() => undefined);
      return;
    }
    if (saved[key] === 'deny' || saved[scheme] === 'deny') return;
    // A page can ask in a loop: one question per tab and scheme is enough.
    const asked = (p: Pending | null): boolean => p?.prompt.tabId === tabId && p.prompt.scheme === scheme;
    if (asked(this.current) || this.queue.some(asked)) return;
    let host = '';
    try {
      host = new URL(url).host;
    } catch {
      /* opaque scheme */
    }
    this.queue.push({ prompt: { id: crypto.randomUUID(), tabId, url, scheme, host }, key });
    this.pump();
  }

  respond(id: string, allow: boolean, remember: boolean): void {
    const cur = this.current;
    if (cur?.prompt.id !== id) return;
    this.current = null;
    if (remember) {
      this.prefs.set({
        externalSchemes: {
          ...this.prefs.value.externalSchemes,
          [cur.key]: allow ? 'allow' : 'deny',
        },
      });
    }
    if (allow) void shell.openExternal(cur.prompt.url).catch(() => undefined);
    if (this.queue.length === 0 && this.overlay.current.kind === 'externalPrompt') this.overlay.hide();
    this.pump();
  }

  dismissAll(): void {
    this.current = null;
    this.queue.length = 0;
  }

  private pump(): void {
    if (this.current || this.queue.length === 0) return;
    if (this.overlay.visible && this.overlay.current.kind !== 'externalPrompt') {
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
    this.overlay.show('externalPrompt', next.prompt);
    const wc = this.overlay.view?.webContents;
    if (wc) emit(wc, 'external/prompt', next.prompt);
  }
}
