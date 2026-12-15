import { useEffect, useState } from 'react';
import { invoke, velair } from '../../lib/api';
import { useT } from '../../lib/i18n';
import styles from './WindowControls.module.css';

/** macOS close / minimise / full screen, tinted with the Space at rest and coloured on hover. */
export function WindowControls() {
  const t = useT();
  const [active, setActive] = useState(true);
  useEffect(() => velair.on('window/active', setActive), []);
  return (
    <div className={`${styles.lights} no-drag`} data-active={active} data-testid="window-controls">
      <button
        className={`${styles.light} ${styles.close}`}
        tabIndex={-1}
        aria-label={t('shell.navBar.close')}
        onClick={() => void invoke('window/action', { action: 'close' })}
      >
        <svg viewBox="0 0 12 12" aria-hidden="true">
          <path d="M3.75 3.75l4.5 4.5M8.25 3.75l-4.5 4.5" />
        </svg>
      </button>
      <button
        className={`${styles.light} ${styles.minimize}`}
        tabIndex={-1}
        aria-label={t('shell.navBar.minimize')}
        onClick={() => void invoke('window/action', { action: 'minimize' })}
      >
        <svg viewBox="0 0 12 12" aria-hidden="true">
          <path d="M3.25 6h5.5" />
        </svg>
      </button>
      <button
        className={`${styles.light} ${styles.fullscreen}`}
        tabIndex={-1}
        aria-label={t('shell.navBar.fullscreen')}
        // Option-click zooms instead, as on the native button.
        onClick={(e) => void invoke('window/action', { action: e.altKey ? 'maximize' : 'fullscreen' })}
      >
        <svg viewBox="0 0 12 12" aria-hidden="true">
          <path className={styles.fill} d="M3.5 4.5v4h4zM8.5 7.5v-4h-4z" />
        </svg>
      </button>
    </div>
  );
}
