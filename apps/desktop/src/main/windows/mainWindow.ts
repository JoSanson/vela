import type { Id } from '@velair/core';
import { contentBounds, contentRadius, topBarHeight, type Layout } from '@velair/shared';
import { BrowserWindow, type Rectangle } from 'electron';
import { preloadPath, rendererUrl } from '../context';
import { emit, trustShell } from '../ipc/typed';

export const TOP_BAR_HEIGHT = topBarHeight(process.platform);

export interface MainWindowOptions {
  bounds: Rectangle | null;
  layout: Layout;
  backgroundColor: string;
  glass: boolean;
  spaceId: Id;
}

/** Opaque overlay colours derived from the space gradient (WCO ignores alpha). */
export function overlayColors(hex: string): { color: string; symbolColor: string } {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const mix = (c: number): number => Math.round(c * 0.42 + 255 * 0.58);
  const color = `#${[mix(r), mix(g), mix(b)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  const lum = (0.299 * mix(r) + 0.587 * mix(g) + 0.114 * mix(b)) / 255;
  return { color, symbolColor: lum > 0.6 ? '#1b1a24' : '#ffffff' };
}

export class MainWindow {
  readonly win: BrowserWindow;
  layout: Layout;
  /** The Space this window shows (set by WindowManager.setSpace). */
  spaceId: Id;
  private readonly opaqueBackground: string;

  constructor(opts: MainWindowOptions) {
    this.layout = opts.layout;
    this.spaceId = opts.spaceId;
    this.opaqueBackground = opts.backgroundColor;
    this.win = new BrowserWindow({
      width: opts.bounds?.width ?? 1280,
      height: opts.bounds?.height ?? 820,
      ...(opts.bounds ? { x: opts.bounds.x, y: opts.bounds.y } : {}),
      minWidth: 640,
      minHeight: 400,
      show: false,
      frame: process.platform === 'darwin',
      titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
      ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 14, y: 16 } } : {}),
      ...(process.platform !== 'darwin'
        ? { titleBarOverlay: { ...overlayColors(opts.backgroundColor), height: TOP_BAR_HEIGHT } }
        : {}),
      backgroundColor: opts.backgroundColor,
      autoHideMenuBar: true,
      webPreferences: {
        preload: preloadPath('shell'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        spellcheck: false,
        backgroundThrottling: false,
      },
    });
    trustShell(this.win.webContents);
    if (opts.glass) this.setGlass(true);
    if (process.platform === 'darwin') {
      // The sidebar draws its own window controls, tinted with the Space like Arc's detached
      // buttons; the native ones only return in full screen, where macOS reveals them on hover.
      this.win.setWindowButtonVisibility(false);
      this.win.on('enter-full-screen', () => this.win.setWindowButtonVisibility(true));
      this.win.on('leave-full-screen', () => this.win.setWindowButtonVisibility(false));
      this.win.on('focus', () => emit(this.win.webContents, 'window/active', true));
      this.win.on('blur', () => emit(this.win.webContents, 'window/active', false));
    }
    this.win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    this.win.webContents.on('will-navigate', (e) => e.preventDefault());
    this.win.webContents.on('will-attach-webview', (e) => e.preventDefault());
  }

  setThemeColor(hex: string): void {
    if (process.platform === 'darwin' || this.win.isDestroyed()) return;
    try {
      this.win.setTitleBarOverlay({ ...overlayColors(hex), height: TOP_BAR_HEIGHT });
    } catch {
      /* not supported on this platform */
    }
  }

  setGlass(enabled: boolean): void {
    // Vibrancy is macOS-only; elsewhere a transparent background would paint black.
    if (process.platform !== 'darwin') return;
    this.win.setVibrancy(enabled ? 'sidebar' : null);
    this.win.setBackgroundColor(enabled ? '#00000000' : this.opaqueBackground);
  }

  async load(): Promise<void> {
    await this.win.loadURL(rendererUrl('index'));
  }

  /** The Library covers the whole window; tab views stay attached but hidden. */
  libraryOpen = false;

  /** Region available to tab views, in window content coordinates. */
  contentBounds(): Rectangle {
    const [w, h] = this.win.getContentSize();
    return contentBounds({
      width: w ?? 0,
      height: h ?? 0,
      sidebarWidth: this.layout.sidebarWidth,
      sidebarVisible: this.layout.sidebarVisible,
      sidebarReveal: this.layout.sidebarReveal,
      fullscreen: this.win.isFullScreen(),
      topStrip: this.layout.topStrip ?? 0,
      platform: process.platform,
    });
  }

  contentRadius(): number {
    return contentRadius({
      sidebarVisible: this.layout.sidebarVisible,
      sidebarReveal: this.layout.sidebarReveal,
      fullscreen: this.win.isFullScreen(),
    });
  }
}
