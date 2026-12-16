import { expect, test } from './helpers';

type Main = {
  __velair: { ctx: { tabs: { webContents: (id: string) => Electron.WebContents | undefined } } };
  __passkeyAnswer?: string | null;
};

// A real authenticator cannot be driven from a test: Chromium's own request is replayed on the
// tab's session, which is where Velair has to answer it.
test('choosing a passkey account answers the site with that credential', async ({ velair, fixtures }) => {
  const tab = await velair.openTab(`${fixtures}/page/Passkey`);
  await velair.app.evaluate((_electron, tabId) => {
    const g = globalThis as unknown as Main;
    delete g.__passkeyAnswer;
    g.__velair.ctx.tabs.webContents(tabId)?.session.emit(
      'select-webauthn-account',
      {},
      {
        relyingPartyId: 'login.example',
        accounts: [
          { credentialId: 'a1', name: 'ada@example.com', displayName: 'Ada' },
          { credentialId: 'b2', name: 'grace@example.com', displayName: 'Grace' },
        ],
        frame: null,
      },
      (id?: string | null) => {
        g.__passkeyAnswer = id ?? null;
      },
    );
  }, tab);
  const overlay = await velair.overlay();
  await expect(overlay.getByTestId('passkey-prompt')).toContainText('login.example');
  await expect(overlay.getByTestId('passkey-account')).toHaveCount(2);
  await velair.shot('41-passkey-accounts');
  await overlay.getByTestId('passkey-account').nth(1).click();
  await expect
    .poll(() => velair.app.evaluate(() => (globalThis as unknown as Main).__passkeyAnswer))
    .toBe('b2');
});
