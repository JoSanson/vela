import { isImageIcon } from '@velair/core';

/** Icons are shown at 16 to 28 px; 64 keeps them sharp on a 2x screen. */
const SIZE = 64;

/**
 * Any image the browser can read (PNG, JPEG, WebP, GIF, SVG, ICO…) becomes a small square PNG,
 * whole and centred, transparent around it. Null when the file is not an image.
 */
export async function imageIconFromFile(file: Blob): Promise<string | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const { naturalWidth: w, naturalHeight: h } = img;
    if (!w || !h) return null;
    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    const scale = Math.min(SIZE / w, SIZE / h);
    const dw = w * scale;
    const dh = h * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, (SIZE - dw) / 2, (SIZE - dh) / 2, dw, dh);
    const data = canvas.toDataURL('image/png');
    return isImageIcon(data) ? data : null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
