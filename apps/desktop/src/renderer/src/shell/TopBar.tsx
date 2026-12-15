import { topBarHeight } from '@velair/shared';
import { invoke, velair } from '../lib/api';
import { useT } from '../lib/i18n';
import { useShell } from '../lib/store';
import styles from './TopBar.module.css';

/**
 * Windows/Linux only: a draggable strip above the content (macOS uses the hidden-inset title bar
 * with traffic lights inside the sidebar). The native window controls are drawn by Chromium's
 * title bar overlay in the top-right corner; its colours follow the space theme (see main).
 */
export function TopBar() {
  const core = useShell((s) => s.core);
  const t = useT();
  const height = topBarHeight(velair.platform);
  if (height === 0) return null;
  const space = core.spaces[core.activeSpaceId];
  return (
    <div className={`${styles.bar} drag`} style={{ height }} data-testid="top-bar">
      <span className={styles.title}>
        {space?.emoji} {space?.name}
      </span>
      <button
        className={`${styles.btn} no-drag`}
        onClick={() => void invoke('tab/openUrl', { input: 'velair://shortcuts', noAtc: true })}
        aria-label={t('shell.topBar.shortcuts')}
      >
        ?
      </button>
      <span className={styles.controlsGap} aria-hidden="true" />
    </div>
  );
}
