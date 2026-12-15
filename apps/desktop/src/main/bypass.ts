/** The exact host: an exception for `example.org` says nothing about `www.example.org`. */
function hostname(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/** Chromium may write the same interstitial URL with another escaping: compare what it carries. */
function samePage(a: string, b: string): boolean {
  try {
    const x = new URL(a);
    const y = new URL(b);
    return (
      x.protocol === y.protocol &&
      x.hostname === y.hostname &&
      ['kind', 'url', 'detail'].every((k) => x.searchParams.get(k) === y.searchParams.get(k))
    );
  } catch {
    return false;
  }
}

type Offer = { kind: 'cert'; host: string; fingerprint: string } | { kind: 'unsafe'; host: string };
type Offered = { kind: 'cert'; url: string; fingerprint: string } | { kind: 'unsafe'; url: string };

/**
 * What a warning page may ask main to let through. The interstitials run on velair:// and read
 * their text from the query string, which anything able to open a URL can write: the host and the
 * certificate to trust are the ones main recorded when it showed the warning in that tab, never
 * what the page sends back.
 */
export class PendingBypass {
  private readonly offers = new Map<number, { page: string; offer: Offer }>();
  private readonly certificates = new Set<string>();

  /** `page` is the interstitial URL main is about to load in WebContents `wcId`. */
  offer(wcId: number, page: string, offered: Offered): void {
    const host = hostname(offered.url);
    if (!host) return;
    const offer: Offer =
      offered.kind === 'cert'
        ? { kind: 'cert', host, fingerprint: offered.fingerprint }
        : { kind: 'unsafe', host };
    this.offers.set(wcId, { page, offer });
  }

  /** One use, and only while the tab still shows the interstitial the offer was made on. */
  accept<K extends Offer['kind']>(
    wcId: number,
    kind: K,
    currentUrl: string,
  ): Extract<Offer, { kind: K }> | null {
    const pending = this.offers.get(wcId);
    this.offers.delete(wcId);
    if (!pending || !samePage(pending.page, currentUrl) || pending.offer.kind !== kind) return null;
    if (pending.offer.kind === 'cert')
      this.certificates.add(`${pending.offer.host}\n${pending.offer.fingerprint}`);
    return pending.offer as Extract<Offer, { kind: K }>;
  }

  /** An exception covers one certificate on one host, until the app quits. */
  certificateTrusted(url: string, fingerprint: string): boolean {
    return this.certificates.has(`${hostname(url)}\n${fingerprint}`);
  }

  forget(wcId: number): void {
    this.offers.delete(wcId);
  }
}
