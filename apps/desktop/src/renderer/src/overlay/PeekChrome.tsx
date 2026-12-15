import { prettyUrl } from '@velair/core';
import type { PeekState } from '@velair/shared';
import { useEffect, useState } from 'react';
import { Favicon } from '../components/Favicon';
import { Icon } from '../components/Icon';
import { invoke, velair } from '../lib/api';
import { useT } from '../lib/i18n';
import styles from './PeekChrome.module.css';

/** Toolbar and backdrop drawn around the native Peek view (the view itself sits above the overlay). */
export function PeekChrome() {
  const [peek, setPeek] = useState<PeekState | null>(null);
  const t = useT();
  useEffect(() => velair.on('peek/changed', setPeek), []);
  if (!peek) return null;
  const { rect } = peek;
  const act = (action: 'close' | 'openAsTab' | 'back' | 'reload'): void =>
    void invoke('peek/action', { action });
  return (
    <div
      className={styles.toolbar}
      style={{ left: rect.x, top: rect.y - 44, width: rect.width }}
      data-testid="peek-toolbar"
    >
      <button
        className={styles.btn}
        onClick={() => act('back')}
        disabled={!peek.canGoBack}
        aria-label={t('common.back')}
      >
        <Icon name="back" size={15} />
      </button>
      <button className={styles.btn} onClick={() => act('reload')} aria-label={t('overlay.peek.reload')}>
        <Icon name="reload" size={14} />
      </button>
      <div className={styles.title}>
        <Favicon
          tab={{ favicon: peek.favicon, emoji: null, url: peek.url, loading: peek.loading }}
          size={14}
        />
        <span className={styles.text}>{peek.title || prettyUrl(peek.url)}</span>
        {!peek.url.startsWith('velair://') && <span className={styles.url}>{prettyUrl(peek.url)}</span>}
      </div>
      <button className={styles.open} onClick={() => act('openAsTab')} data-testid="peek-open">
        <Icon name="external" size={14} />
        {t('overlay.peek.openAsTab')}
      </button>
      <button
        className={styles.btn}
        onClick={() => act('close')}
        aria-label={t('overlay.peek.close')}
        data-testid="peek-close"
      >
        <Icon name="close" size={15} />
      </button>
    </div>
  );
}
