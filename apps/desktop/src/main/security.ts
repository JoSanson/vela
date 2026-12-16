import { app, desktopCapturer, shell, systemPreferences, webContents, type Session } from 'electron';
import type { AppContext } from './context';
import { errorPageUrl } from './tabs/tabManager';

const ALWAYS_ALLOW = new Set([
  'fullscreen',
  'pointerLock',
  'clipboard-sanitized-write',
  'window-management',
  'keyboardLock',
]);
const ALWAYS_DENY = new Set([
  'openExternal',
  'fileSystem',
  'usb',
  'serial',
  'hid',
  'bluetooth',
  'storage-access',
  'top-level-storage-access',
]);

export type PermissionDecider = (
  origin: string,
  permission: string,
  tabWebContentsId: number,
) => Promise<'allow' | 'deny'>;

let decider: PermissionDecider = () => Promise.resolve('deny');

type PasskeyChooser = (
  site: string,
  accounts: readonly Electron.WebAuthnAccount[],
  done: (credentialId?: string) => void,
) => void;
let passkeyChooser: PasskeyChooser = (_site, _accounts, done) => done();

export function setPasskeyChooser(fn: PasskeyChooser): void {
  passkeyChooser = fn;
}

/**
 * A screen capture goes through the permission handler and then the display media handler. The
 * answer to the first is kept for the second, so "allow, don't remember" is one prompt, not two.
 */
const captureAllowed = new Set<string>();

export function setPermissionDecider(fn: PermissionDecider): void {
  decider = fn;
}

export function hardenSession(ses: Session): void {
  // Without a listener Chromium cancels the sign-in as soon as an authenticator holds an account.
  ses.on('select-webauthn-account', (_event, details, callback) => {
    passkeyChooser(details.relyingPartyId, details.accounts, (credentialId) => callback(credentialId));
  });
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    if (ALWAYS_ALLOW.has(permission)) return callback(true);
    if (ALWAYS_DENY.has(permission)) return callback(false);
    const origin = safeOrigin(details.requestingUrl || wc?.getURL() || '');
    if (!origin || !wc) return callback(false);
    const mediaTypes = (details as { mediaTypes?: string[] }).mediaTypes;
    // Up to Electron 44 a screen capture arrives as 'media' with no media type, from 45 as
    // 'display-capture'. Neither is a camera or microphone request.
    if (permission === 'display-capture' || (permission === 'media' && mediaTypes?.length === 0)) {
      void decider(origin, 'display-capture', wc.id).then((d) => {
        if (d === 'allow') captureAllowed.add(`${wc.id}|${origin}`);
        callback(d === 'allow');
      });
      return;
    }
    if (permission === 'media') {
      // A call asking for both gets one combined prompt; a mic-only request never grants the camera.
      const types = mediaTypes ?? ['audio', 'video'];
      const video = types.includes('video');
      const kind = video && types.includes('audio') ? 'media' : video ? 'camera' : 'microphone';
      void decider(origin, kind, wc.id).then(async (d) =>
        callback(d === 'allow' && (await systemMediaAccess(types))),
      );
      return;
    }
    void decider(origin, permission, wc.id).then((d) => callback(d === 'allow'));
  });
  // getDisplayMedia(): ask once per origin, then share the primary screen.
  ses.setDisplayMediaRequestHandler((request, callback) => {
    const origin = safeOrigin(request.frame?.url ?? '');
    const wcId = request.frame ? webContents.fromFrame(request.frame)?.id : undefined;
    if (!origin || wcId === undefined) return callback({});
    const asked: Promise<'allow' | 'deny'> = captureAllowed.delete(`${wcId}|${origin}`)
      ? Promise.resolve('allow')
      : decider(origin, 'display-capture', wcId);
    void asked.then(async (d) => {
      if (d !== 'allow') return callback({});
      const sources = await desktopCapturer.getSources({ types: ['screen'] });
      const primary = sources[0];
      if (!primary) return callback({});
      // System audio loopback is only implemented on Windows.
      callback(process.platform === 'win32' ? { video: primary, audio: 'loopback' } : { video: primary });
    });
  });
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin, details) => {
    if (ALWAYS_ALLOW.has(permission)) return true;
    if (ALWAYS_DENY.has(permission)) return false;
    const origin = safeOrigin(requestingOrigin);
    if (permission === 'media') {
      // Electron has no "prompt" state: false reads as "denied" in navigator.permissions, and sites
      // like Meet then refuse to even call getUserMedia. getUserMedia always goes through the request
      // handler above, so reporting undecided as true still shows Velair's prompt.
      const t = (details as { mediaType?: string }).mediaType;
      const key = t === 'video' ? 'camera' : t === 'audio' ? 'microphone' : null;
      return key ? (checkCache.get(`${origin}|${key}`) ?? true) : false;
    }
    return checkCache.get(`${origin}|${permission}`) ?? false;
  });
  ses.setDevicePermissionHandler(() => false);
  ses.setBluetoothPairingHandler?.((_details, callback) => callback({ confirmed: false }));
  // Global Privacy Control: a legally meaningful "do not sell/share" signal (unlike DNT).
  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    callback({ requestHeaders: { ...details.requestHeaders, 'Sec-GPC': '1' } });
  });
}

/** macOS gates capture per app on top of Velair's per-site decision. */
async function systemMediaAccess(types: string[]): Promise<boolean> {
  if (process.platform !== 'darwin') return true;
  for (const t of types) {
    const device = t === 'video' ? 'camera' : 'microphone';
    const status = systemPreferences.getMediaAccessStatus(device);
    if (status === 'granted') continue;
    if (status === 'not-determined') {
      if (await systemPreferences.askForMediaAccess(device)) continue;
      return false;
    }
    // macOS never asks twice: after a refusal the only way back is the switch in System Settings.
    const pane = device === 'camera' ? 'Privacy_Camera' : 'Privacy_Microphone';
    void shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?${pane}`);
    return false;
  }
  return true;
}

const checkCache = new Map<string, boolean>();

export function rememberPermission(origin: string, permission: string, allow: boolean): void {
  checkCache.set(`${origin}|${permission}`, allow);
}

export function forgetPermission(origin: string, permission: string): void {
  checkCache.delete(`${origin}|${permission}`);
}

export function safeOrigin(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

const pendingMainFrame = new Map<number, string>();

function noFragment(url: string): string {
  const i = url.indexOf('#');
  return i === -1 ? url : url.slice(0, i);
}

export function installAppSecurity(ctx: AppContext): void {
  app.on('web-contents-created', (_e, wc) => {
    wc.on('did-start-navigation', (details) => {
      if (details.isMainFrame && !details.isSameDocument) pendingMainFrame.set(wc.id, details.url);
    });
    wc.on('did-redirect-navigation', (details) => {
      if (details.isMainFrame) pendingMainFrame.set(wc.id, details.url);
    });
    wc.once('destroyed', () => {
      pendingMainFrame.delete(wc.id);
      ctx.tabs.bypass.forget(wc.id);
    });
    wc.on('will-attach-webview', (e) => e.preventDefault());
    wc.on('will-redirect', (e, url) => {
      if (url.startsWith('file:') || url.startsWith('velair://')) e.preventDefault();
    });
  });

  app.on('certificate-error', (event, wc, url, error, certificate, callback) => {
    if (ctx.tabs.bypass.certificateTrusted(url, certificate.fingerprint)) {
      event.preventDefault();
      ctx.tabs.markCertBypass(wc.id);
      callback(true);
      return;
    }
    callback(false);
    const tabId = ctx.tabs.tabIdOf(wc);
    if (!tabId) return;
    const fallback = ctx.tabs.fallbackFor(url);
    if (fallback) {
      void wc.loadURL(fallback).catch(() => undefined);
      return;
    }
    // Subresources (iframes, images, XHR) with bad certificates are simply blocked; only a failing
    // main-frame navigation gets the interstitial.
    const pending = noFragment(pendingMainFrame.get(wc.id) ?? '');
    const current = noFragment(wc.getURL());
    if (pending !== noFragment(url) && current !== '' && current !== noFragment(url)) return;
    const detail = JSON.stringify({
      error,
      issuer: certificate.issuerName,
      subject: certificate.subjectName,
      validFrom: certificate.validStart * 1000,
      validTo: certificate.validExpiry * 1000,
      fingerprint: certificate.fingerprint,
    });
    const page = errorPageUrl('cert', url, detail);
    ctx.tabs.bypass.offer(wc.id, page, { kind: 'cert', url, fingerprint: certificate.fingerprint });
    void wc.loadURL(page).catch(() => undefined);
  });
}
