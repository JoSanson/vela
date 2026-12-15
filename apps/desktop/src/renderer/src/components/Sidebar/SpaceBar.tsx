import { rootSpaceId } from '@velair/core';
import type { DownloadItemState } from '@velair/shared';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { dispatch, invoke, modKey, velair } from '../../lib/api';
import { useT } from '../../lib/i18n';
import { useShell } from '../../lib/store';
import { LibraryPeek } from '../../library/LibraryPeek';
import { Icon } from '../Icon';
import styles from './SpaceBar.module.css';

const PEEK_DELAY = 220;
const PEEK_LINGER = 180;

export function SpaceBar({ onPeek }: { onPeek: (open: boolean) => void }) {
  const core = useShell((s) => s.core);
  const libraryOpen = useShell((s) => s.library !== null);
  const t = useT();
  // Hovering the Library button lifts the last files over the sidebar; leaving both lets them go.
  const [peek, setPeek] = useState(false);
  const peekTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const schedulePeek = (open: boolean): void => {
    if (peekTimer.current) clearTimeout(peekTimer.current);
    peekTimer.current = setTimeout(
      () => {
        setPeek(open);
        onPeek(open);
      },
      open ? PEEK_DELAY : PEEK_LINGER,
    );
  };
  useEffect(
    () => () => {
      if (peekTimer.current) clearTimeout(peekTimer.current);
    },
    [],
  );
  // Live download progress on the sidebar button: a ring fills while anything is in flight.
  const [downloads, setDownloads] = useState<DownloadItemState[]>([]);
  useEffect(() => {
    void invoke('downloads/list', undefined)
      .then(setDownloads)
      .catch(() => undefined);
    return velair.on('downloads/changed', setDownloads);
  }, []);
  const inFlight = downloads.filter((d) => d.state === 'progressing');
  const progress =
    inFlight.length === 0
      ? null
      : inFlight.reduce((s, d) => s + (d.totalBytes > 0 ? d.receivedBytes / d.totalBytes : 0), 0) /
        inFlight.length;
  const editSpace = (id: string): void =>
    void invoke('overlay/show', { kind: 'spaceEditor', payload: { spaceId: id } });
  // Many spaces overflow the row: it scrolls, and the active one is always brought into view.
  const dotsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = dotsRef.current?.querySelector<HTMLElement>(
      `[data-space-id="${CSS.escape(core.activeSpaceId)}"]`,
    );
    el?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [core.activeSpaceId]);
  return (
    <div className={styles.bar}>
      <div
        className={styles.libraryZone}
        onPointerEnter={() => schedulePeek(true)}
        onPointerLeave={() => schedulePeek(false)}
      >
        {peek && <LibraryPeek downloads={downloads} />}
        <button
          className={`${styles.action} ${libraryOpen || peek ? styles.actionOn : ''} ${progress !== null ? styles.busy : ''}`}
          aria-label={
            progress !== null
              ? t('shell.spaceBar.downloadsProgress', {
                  pct: new Intl.NumberFormat(t.locale, { style: 'percent' }).format(progress),
                })
              : t('shell.library.open')
          }
          title={t('shell.library.open')}
          onClick={() => {
            schedulePeek(false);
            void invoke('command/run', { id: 'library' });
          }}
          style={{ '--p': `${Math.round((progress ?? 0) * 360)}deg` } as CSSProperties}
          data-testid="downloads-toggle"
        >
          <Icon name="archive" size={16} />
        </button>
      </div>
      <div
        className={styles.dots}
        ref={dotsRef}
        role="group"
        aria-label={t('shortcut.group.spaces')}
        onWheel={(e) => {
          const el = e.currentTarget;
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) el.scrollLeft += e.deltaY;
        }}
        data-testid="space-dots"
      >
        {core.spaceOrder.map((id, i) => {
          const sp = core.spaces[id];
          if (!sp) return null;
          const isActive = id === rootSpaceId(core, core.activeSpaceId);
          return (
            <button
              key={id}
              aria-pressed={isActive}
              aria-label={t('shell.spaceBar.spaceShortcut', { name: sp.name, n: i + 1 })}
              title={isActive ? t('shell.spaceBar.allSpacesTitle', { shortcut: `${modKey}⇧S` }) : sp.name}
              className={`${styles.dot} ${isActive ? styles.dotActive : ''}`}
              // The active Space is already shown: clicking it opens the palette of every Space.
              onClick={() =>
                isActive
                  ? void invoke('overlay/show', { kind: 'spaces' })
                  : dispatch({ type: 'space/activate', id, now: Date.now() })
              }
              onContextMenu={(e) => {
                e.preventDefault();
                void invoke('menu/show', { kind: 'space', id });
              }}
              data-space-id={id}
              data-dnd-space={id}
              {...(isActive ? { 'data-testid': 'all-spaces' } : {})}
            >
              <span className={styles.emoji} aria-hidden="true">
                {sp.emoji}
              </span>
            </button>
          );
        })}
      </div>
      <button
        className={styles.action}
        aria-label={t('shortcut.newSpace')}
        title={t('shell.spaceBar.newSpaceTitle', { shortcut: `${modKey}⇧N` })}
        onClick={() => editSpace('new')}
        data-testid="new-space"
      >
        <Icon name="plus" size={16} />
      </button>
    </div>
  );
}
