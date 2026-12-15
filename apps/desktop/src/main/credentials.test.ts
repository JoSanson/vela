import { createRequire } from 'node:module';
import type { WebContents } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OverlayManager } from './overlay';
import type { TabManager } from './tabs/tabManager';

const sync = vi.fn(() => {
  throw new Error('synchronous safeStorage call');
});
let available = true;
let decryptGate: Promise<void> = Promise.resolve();

vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: sync,
    encryptString: sync,
    decryptString: sync,
    isAsyncEncryptionAvailable: () => Promise.resolve(available),
    encryptStringAsync: (plain: string) => Promise.resolve(Buffer.from(`enc:${plain}`)),
    decryptStringAsync: async (data: Buffer) => {
      await decryptGate;
      const text = data.toString();
      if (!text.startsWith('enc:')) throw new Error('not encrypted by this key');
      return { result: text.slice(4), shouldReEncrypt: false };
    },
  },
}));

const { openDatabase } = await import('./db/database');
const { migrate } = await import('./db/migrations');
const { CredentialsManager } = await import('./credentials');

const sqliteAvailable = ((): boolean => {
  try {
    const Database = createRequire(import.meta.url)('better-sqlite3') as new (file: string) => {
      close(): void;
    };
    new Database(':memory:').close();
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!sqliteAvailable)('CredentialsManager', () => {
  let db: ReturnType<typeof openDatabase>['db'];
  let url = 'https://shop.example/login';
  const sent: { channel: string; payload: unknown }[] = [];
  const page = {
    id: 7,
    isDestroyed: () => false,
    getURL: () => url,
    send: (channel: string, payload: unknown) => sent.push({ channel, payload }),
  } as unknown as WebContents;
  const overlay = {
    visible: false,
    current: { kind: 'none' },
    view: null,
    show: vi.fn(),
    hide: vi.fn(),
    onceHide: vi.fn(),
  } as unknown as OverlayManager;
  const tabs = {
    tabIdOf: () => 'tab-1',
    webContents: () => page,
    view: () => null,
  } as unknown as TabManager;
  const manager = (): InstanceType<typeof CredentialsManager> =>
    new CredentialsManager(db, overlay, tabs, () => false);
  const idOf = (username: string): string =>
    (db.prepare('SELECT id FROM credentials WHERE username = ?').get(username) as { id: string }).id;

  beforeEach(() => {
    db = openDatabase(':memory:').db;
    migrate(db);
    url = 'https://shop.example/login';
    available = true;
    decryptGate = Promise.resolve();
    sent.length = 0;
    sync.mockClear();
  });
  afterEach(() => db.close());

  it('stores and reveals a password through the asynchronous key store only', async () => {
    const m = manager();
    expect(
      await m.importMany([
        { origin: 'https://shop.example', username: 'ada', password: 'pw1', updatedAt: 1 },
      ]),
    ).toBe(1);
    const stored = db.prepare('SELECT secret FROM credentials').get() as { secret: Buffer };
    expect(stored.secret.toString()).toBe('enc:pw1');
    expect(await m.reveal(idOf('ada'))).toBe('pw1');
    expect(await m.reveal('missing')).toBeNull();
    expect(sync).not.toHaveBeenCalled();
  });

  it('imports nothing when the key store is unavailable', async () => {
    available = false;
    expect(
      await manager().importMany([
        { origin: 'https://a.example', username: 'a', password: 'p', updatedAt: 1 },
      ]),
    ).toBe(0);
    expect(db.prepare('SELECT count(*) AS n FROM credentials').get()).toEqual({ n: 0 });
  });

  it('types the password into the page it was saved for', async () => {
    const m = manager();
    await m.importMany([{ origin: 'https://shop.example', username: 'ada', password: 'pw1', updatedAt: 1 }]);
    await m.fill('tab-1', idOf('ada'));
    expect(sent).toEqual([
      {
        channel: expect.stringContaining('credentials/fill') as string,
        payload: { username: 'ada', password: 'pw1' },
      },
    ]);
  });

  it('types nothing when the page moved to another origin while the password was being decrypted', async () => {
    const m = manager();
    await m.importMany([{ origin: 'https://shop.example', username: 'ada', password: 'pw1', updatedAt: 1 }]);
    let open = (): void => undefined;
    decryptGate = new Promise((resolve) => (open = resolve));
    const filling = m.fill('tab-1', idOf('ada'));
    url = 'https://evil.example/';
    open();
    await filling;
    expect(sent).toEqual([]);
  });
});
