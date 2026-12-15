import type { LibraryPanel, MessageKey } from '@velair/shared';
import { useCallback, useEffect } from 'react';
import { Icon, type IconName } from '../components/Icon';
import { WindowControls } from '../components/Sidebar/WindowControls';
import { isMac } from '../lib/api';
import { useT } from '../lib/i18n';
import { useShell } from '../lib/store';
import { DownloadsView } from '../shell/DownloadsView';
import { MediaPanel } from './MediaPanel';
import { SpacesPanel } from './SpacesPanel';
import styles from './Library.module.css';

const PANELS: { id: LibraryPanel; icon: IconName; label: MessageKey }[] = [
  { id: 'media', icon: 'image', label: 'shell.library.media' },
  { id: 'downloads', icon: 'download', label: 'shell.library.downloads' },
  { id: 'spaces', icon: 'layers', label: 'shell.library.spaces' },
];

/** Media, Downloads and Spaces over the whole window; the sidebar turns into a rail of panels. */
export function Library() {
  const panel = useShell((s) => s.library);
  const setLibrary = useShell((s) => s.setLibrary);
  const fullscreen = useShell((s) => s.fullscreen);
  const t = useT();
  const close = useCallback(() => setLibrary(null), [setLibrary]);

  // Downloads handles its own Escape (it clears its search first).
  useEffect(() => {
    if (!panel || panel === 'downloads') return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      if (e.target instanceof HTMLInputElement && e.target.value) return;
      e.preventDefault();
      close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [panel, close]);

  if (!panel) return null;
  return (
    <div
      className={`${styles.library} grain`}
      role="dialog"
      aria-label={t('shell.library.title')}
      data-testid="library"
    >
      <nav className={`${styles.rail} drag`}>
        <div className={styles.railTop}>{isMac && !fullscreen && <WindowControls />}</div>
        <div className={styles.railItems}>
          {PANELS.map((p) => (
            <button
              key={p.id}
              className={`${styles.railItem} no-drag`}
              aria-pressed={panel === p.id}
              onClick={() => setLibrary(p.id)}
              data-testid={`library-tab-${p.id}`}
            >
              <Icon name={p.icon} size={22} />
              <span>{t(p.label)}</span>
            </button>
          ))}
        </div>
        <button
          className={`${styles.railBack} no-drag`}
          onClick={close}
          aria-label={t('shell.library.back')}
          title={`${t('shell.library.back')} (Esc)`}
          data-testid="library-back"
        >
          <Icon name="back" size={18} />
        </button>
      </nav>
      <main className={styles.content} key={panel}>
        {panel === 'media' && <MediaPanel />}
        {panel === 'downloads' && (
          <div className={styles.narrow}>
            <DownloadsView onClose={close} />
          </div>
        )}
        {panel === 'spaces' && <SpacesPanel onClose={close} />}
      </main>
    </div>
  );
}
