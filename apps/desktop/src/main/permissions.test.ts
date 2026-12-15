import type { PermissionPrompt, SitePermission } from '@velair/shared';
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: { on: vi.fn() },
  desktopCapturer: {},
  shell: {},
  systemPreferences: {},
  webContents: { fromId: () => undefined },
}));
vi.mock('./tabs/tabManager', () => ({ errorPageUrl: () => '' }));

const emitted: PermissionPrompt[] = [];
vi.mock('./ipc/typed', () => ({
  emit: (_wc: unknown, _channel: string, prompt: PermissionPrompt) => emitted.push(prompt),
}));

const { PermissionManager } = await import('./permissions');
type Overlay = ConstructorParameters<typeof PermissionManager>[1];
type Repo = ConstructorParameters<typeof PermissionManager>[0];

function setup(initial: SitePermission[] = []) {
  const rows = new Map(initial.map((p) => [`${p.origin}|${p.permission}`, p]));
  const repo = {
    list: () => [...rows.values()],
    get: (o: string, p: string) => rows.get(`${o}|${p}`),
    set: (p: SitePermission) => rows.set(`${p.origin}|${p.permission}`, p),
    remove: (o: string, p: string) => rows.delete(`${o}|${p}`),
  } as unknown as Repo;
  const overlay = {
    visible: false,
    current: { kind: 'none' },
    view: { webContents: {} },
    show(kind: string) {
      overlay.visible = true;
      overlay.current = { kind };
    },
    hide() {
      overlay.visible = false;
    },
  };
  emitted.length = 0;
  return { rows, manager: new PermissionManager(repo, overlay as unknown as Overlay, () => 'tab1') };
}

const meet = 'https://meet.google.com';
const row = (permission: SitePermission['permission'], decision: 'allow' | 'deny'): SitePermission => ({
  origin: meet,
  permission,
  decision,
  updatedAt: 1,
});

describe('PermissionManager media', () => {
  it('asks camera and microphone in a single prompt and remembers both', async () => {
    const { rows, manager } = setup();
    const decision = manager.decide(meet, 'media', 1);
    expect(emitted.map((p) => p.permission)).toEqual(['media']);
    manager.respond(emitted[0]?.id ?? '', 'allow', true);
    await expect(decision).resolves.toBe('allow');
    expect(rows.get(`${meet}|camera`)?.decision).toBe('allow');
    expect(rows.get(`${meet}|microphone`)?.decision).toBe('allow');
    await expect(manager.decide(meet, 'media', 1)).resolves.toBe('allow');
    expect(emitted).toHaveLength(1);
  });

  it('denies without asking when either half was blocked', async () => {
    const { manager } = setup([row('camera', 'allow'), row('microphone', 'deny')]);
    await expect(manager.decide(meet, 'media', 1)).resolves.toBe('deny');
    expect(emitted).toHaveLength(0);
  });

  it('asks again when only one half is known', () => {
    const { manager } = setup([row('microphone', 'allow')]);
    void manager.decide(meet, 'media', 1);
    expect(emitted.map((p) => p.permission)).toEqual(['media']);
  });
});
