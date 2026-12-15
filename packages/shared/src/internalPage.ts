/**
 * Whether `url` is one of Velair's own documents, the only ones that get the internal IPC bridge.
 * `velair://favicon/…` is on the same scheme but serves bytes fetched from websites (an SVG icon
 * is a document that can run script): it must never count as one.
 */
export function isInternalPageUrl(url: string): boolean {
  try {
    const u = new URL(url);
    // Outside Chromium `velair:` is not a special scheme and the host keeps its case.
    return u.protocol === 'velair:' && u.hostname.toLowerCase() !== 'favicon';
  } catch {
    return false;
  }
}
