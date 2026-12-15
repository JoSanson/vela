import type { PermissionKind, PermissionPrompt, SitePermission } from '@velair/shared';
import { webContents, type WebContents } from 'electron';
import type { PermissionsRepo } from './db/repos';
import { emit } from './ipc/typed';
import type { OverlayManager } from './overlay';
import { forgetPermission, rememberPermission } from './security';

const KINDS: PermissionKind[] = [
  'notifications',
  'geolocation',
  'media',
  'camera',
  'microphone',
  'clipboard-read',
  'midi',
  'pointerLock',
  'fullscreen',
  'display-capture',
  'idle-detection',
];

export function normalizeKind(permission: string): PermissionKind {
  return (KINDS as string[]).includes(permission) ? (permission as PermissionKind) : 'other';
}

interface Pending {
  prompt: PermissionPrompt;
  resolve: (d: 'allow' | 'deny') => void;
}

/** Persists per-origin decisions and asks the user through the overlay when unknown. */
export class PermissionManager {
  private queue: Pending[] = [];
  private current: Pending | null = null;

  constructor(
    private readonly repo: PermissionsRepo,
    private readonly overlay: OverlayManager,
    private readonly tabIdOf: (wcId: number) => string | undefined,
  ) {
    for (const p of repo.list()) rememberPermission(p.origin, p.permission, p.decision === 'allow');
  }

  list(): SitePermission[] {
    return this.repo.list();
  }

  set(p: SitePermission): void {
    this.repo.set(p);
    rememberPermission(p.origin, p.permission, p.decision === 'allow');
  }

  remove(origin: string, permission: PermissionKind): void {
    this.repo.remove(origin, permission);
    forgetPermission(origin, permission);
  }

  decide(origin: string, permission: string, wcId: number): Promise<'allow' | 'deny'> {
    const kind = normalizeKind(permission);
    if (kind === 'other') return Promise.resolve('deny');
    const stored = this.stored(origin, kind);
    if (stored) return Promise.resolve(stored);
    const tabId = this.tabIdOf(wcId);
    if (!tabId) return Promise.resolve('deny');
    return new Promise((resolve) => {
      const wc = webContents.fromId(wcId);
      const abort = (): void => this.abandon(pending);
      const pending: Pending = {
        prompt: { id: crypto.randomUUID(), tabId, origin, permission: kind },
        resolve: (d) => {
          wc?.off('did-navigate', abort);
          wc?.off('destroyed', abort);
          resolve(d);
        },
      };
      this.queue.push(pending);
      wc?.once('did-navigate', abort);
      wc?.once('destroyed', abort);
      this.pump();
    });
  }

  /** 'media' (camera + microphone in one prompt) is stored as its two halves. */
  private stored(origin: string, kind: PermissionKind): 'allow' | 'deny' | undefined {
    if (kind !== 'media') return this.repo.get(origin, kind)?.decision;
    const camera = this.repo.get(origin, 'camera')?.decision;
    const microphone = this.repo.get(origin, 'microphone')?.decision;
    if (camera === 'deny' || microphone === 'deny') return 'deny';
    return camera === 'allow' && microphone === 'allow' ? 'allow' : undefined;
  }

  respond(id: string, decision: 'allow' | 'deny', remember: boolean): void {
    const cur = this.current;
    if (cur?.prompt.id !== id) return;
    if (remember) {
      const kinds: PermissionKind[] =
        cur.prompt.permission === 'media' ? ['camera', 'microphone'] : [cur.prompt.permission];
      for (const permission of kinds)
        this.set({ origin: cur.prompt.origin, permission, decision, updatedAt: Date.now() });
    }
    cur.resolve(decision);
    this.current = null;
    if (this.queue.length === 0 && this.overlay.current.kind === 'permissionPrompt') this.overlay.hide();
    this.pump();
  }

  /** The requesting document navigated away or closed: deny without remembering. */
  private abandon(p: Pending): void {
    if (this.current === p) {
      p.resolve('deny');
      this.current = null;
      if (this.queue.length === 0 && this.overlay.current.kind === 'permissionPrompt') this.overlay.hide();
      this.pump();
      return;
    }
    const i = this.queue.indexOf(p);
    if (i >= 0) {
      this.queue.splice(i, 1);
      p.resolve('deny');
    }
  }

  /** Called when the overlay is dismissed (Escape / click outside): deny without remembering. */
  dismissAll(): void {
    if (this.current) {
      this.current.resolve('deny');
      this.current = null;
    }
    for (const p of this.queue.splice(0)) p.resolve('deny');
  }

  private waitingForOverlay = false;

  private pump(): void {
    if (this.current || this.queue.length === 0) return;
    // Never replace an overlay the user is interacting with (command bar, switcher…): wait for it.
    if (this.overlay.visible && this.overlay.current.kind !== 'permissionPrompt') {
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
    this.overlay.show('permissionPrompt', next.prompt);
    const wc = this.overlay.view?.webContents;
    if (wc) emit(wc, 'permissions/prompt', next.prompt);
  }

  static isPromptable(wc: WebContents): boolean {
    return !wc.isDestroyed();
  }
}
