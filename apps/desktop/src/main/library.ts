import type { MediaItem } from '@velair/shared';
import { app, nativeImage, shell, type WebContents } from 'electron';
import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, extname, join } from 'node:path';
import type { DownloadManager } from './downloads';

const IMAGE = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.heic', '.avif', '.bmp', '.tif', '.tiff']);
const VIDEO = new Set(['.mp4', '.mov', '.m4v', '.webm']);
const MAX_SCREENSHOTS = 300;

export function mediaKind(path: string): MediaItem['kind'] | null {
  const ext = extname(path).toLowerCase();
  return IMAGE.has(ext) ? 'image' : VIDEO.has(ext) ? 'video' : null;
}

function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 4000 }, (err, out) => resolve(err ? '' : out));
  });
}

/** Where macOS saves screenshots: the user's choice in the Screenshot app, else the Desktop. */
async function screenshotDir(): Promise<string> {
  const loc = (await run('defaults', ['read', 'com.apple.screencapture', 'location'])).trim();
  return loc ? loc.replace(/^~(?=\/|$)/, homedir()) : join(homedir(), 'Desktop');
}

/**
 * Media (downloaded images and videos plus macOS screenshots) and file thumbnails for the Library.
 * The renderer may only open, preview or drag a path this service handed out, never an arbitrary one.
 */
export class Library {
  private readonly known = new Set<string>();

  constructor(private readonly downloads: DownloadManager) {}

  async media(): Promise<MediaItem[]> {
    const candidates: Omit<MediaItem, 'at'>[] = [];
    for (const d of this.downloads.list()) {
      const kind = d.state === 'completed' && d.path ? mediaKind(d.path) : null;
      if (kind) candidates.push({ path: d.path, name: d.filename, kind, source: 'download' });
    }
    if (process.platform === 'darwin') {
      // Spotlight tags screenshots whatever the system language names them.
      const out = await run('mdfind', ['-onlyin', await screenshotDir(), 'kMDItemIsScreenCapture == 1']);
      for (const path of out.split('\n').slice(0, MAX_SCREENSHOTS)) {
        const kind = path ? mediaKind(path) : null;
        if (kind) candidates.push({ path, name: basename(path), kind, source: 'screenshot' });
      }
    }
    const seen = new Set<string>();
    const items = await Promise.all(
      candidates.map(async (c): Promise<MediaItem | null> => {
        if (seen.has(c.path)) return null;
        seen.add(c.path);
        try {
          return { ...c, at: (await stat(c.path)).mtimeMs };
        } catch {
          return null;
        }
      }),
    );
    const list = items.filter((i): i is MediaItem => i !== null).sort((a, b) => b.at - a.at);
    for (const i of list) this.known.add(i.path);
    return list;
  }

  private allowed(path: string): boolean {
    return this.known.has(path) || this.downloads.list().some((d) => d.path === path);
  }

  /** Quick Look preview (first page of a PDF, a frame of a video), else the Finder icon. */
  async thumbnail(path: string, size: number): Promise<string | null> {
    if (!this.allowed(path)) return null;
    const px = Math.max(16, Math.min(512, Math.round(size)));
    try {
      const img = await nativeImage.createThumbnailFromPath(path, { width: px, height: px });
      if (!img.isEmpty()) return img.toDataURL();
    } catch {
      /* no Quick Look generator for this type */
    }
    try {
      return (await app.getFileIcon(path, { size: 'normal' })).toDataURL();
    } catch {
      return null;
    }
  }

  open(path: string, reveal: boolean): void {
    if (!this.allowed(path)) return;
    if (reveal) shell.showItemInFolder(path);
    else void shell.openPath(path);
  }

  async drag(path: string, sender: WebContents): Promise<void> {
    if (!this.allowed(path)) return;
    sender.startDrag({ file: path, icon: await app.getFileIcon(path, { size: 'small' }) });
  }
}
