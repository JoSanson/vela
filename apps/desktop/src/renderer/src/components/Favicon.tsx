import { hostOf, isImageIcon, type Tab } from '@velair/core';
import { useState, type ReactNode } from 'react';
import { useT } from '../lib/i18n';
import { Icon, type IconName } from './Icon';
import styles from './Favicon.module.css';

interface Props {
  tab: Pick<Tab, 'favicon' | 'emoji' | 'url' | 'loading'>;
  size?: number;
}

let faviconToken = '';

/** Per-launch secret from `snapshot/get`; persisted favicon URLs are tokenless. */
export function setFaviconToken(token: string): void {
  faviconToken = token;
}

const FAVICON_PREFIX = 'velair://favicon/';

const INTERNAL_ICONS: Record<string, IconName> = {
  settings: 'settings',
  history: 'history',
  archive: 'archive',
  downloads: 'download',
  shortcuts: 'keyboard',
  onboarding: 'sparkle',
  error: 'warning',
  reader: 'book',
};

function internalIcon(url: string): IconName {
  const host = url.slice('velair://'.length).split(/[/?#]/)[0] ?? '';
  return INTERNAL_ICONS[host] ?? 'command';
}

export function faviconSrc(url: string): string {
  return url.startsWith(FAVICON_PREFIX)
    ? `${FAVICON_PREFIX}${faviconToken}/${url.slice(FAVICON_PREFIX.length)}`
    : url;
}

/** An icon the user chose for a tab or a folder: an emoji, or an image of their own. */
export function ChosenIcon({ icon }: { icon: string }) {
  return isImageIcon(icon) ? (
    <img className={styles.chosen} src={icon} alt="" draggable={false} data-testid="image-icon" />
  ) : (
    <>{icon}</>
  );
}

export function Favicon({ tab, size = 16 }: Props) {
  const [broken, setBroken] = useState(false);
  const t = useT();
  const style = { width: size, height: size, fontSize: size * 0.75 };
  let inner: ReactNode;
  if (isImageIcon(tab.emoji)) {
    inner = (
      <img
        className={styles.chosen}
        style={style}
        src={tab.emoji}
        alt=""
        draggable={false}
        data-testid="image-icon"
      />
    );
  } else if (tab.emoji) {
    inner = (
      <span className={styles.emoji} style={style} aria-hidden="true">
        {tab.emoji}
      </span>
    );
  } else if (tab.url.startsWith('velair://')) {
    inner = (
      <span className={styles.badge} style={style} aria-hidden="true">
        <Icon name={internalIcon(tab.url)} size={size - 4} />
      </span>
    );
  } else if (tab.favicon && !broken) {
    inner = (
      <img
        className={styles.img}
        style={style}
        src={faviconSrc(tab.favicon)}
        alt=""
        draggable={false}
        onError={() => setBroken(true)}
      />
    );
  } else {
    const letter = (hostOf(tab.url) || '?').charAt(0).toUpperCase();
    inner = (
      <span className={styles.badge} style={style} aria-hidden="true">
        {letter}
      </span>
    );
  }
  if (!tab.loading) return inner;
  // Loading lives on the icon itself (a ring around a dimmed favicon): the row never shifts.
  return (
    <span
      className={styles.loadingWrap}
      style={{ width: size, height: size }}
      aria-label={t('shell.favicon.loading')}
    >
      {inner}
      <span className={styles.ring} />
    </span>
  );
}
