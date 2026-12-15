import type { DownloadItemState, MediaItem } from '@velair/shared';
import { useEffect, useState, type CSSProperties } from 'react';
import { invoke } from '../lib/api';
import { useT } from '../lib/i18n';
import { formatRelative, useThumbnail } from './thumbs';
import styles from './LibraryPeek.module.css';

interface Recent {
  path: string;
  name: string;
  at: number;
}

const COUNT = 4;

function PeekRow({ item, index }: { item: Recent; index: number }) {
  const t = useT();
  const src = useThumbnail(item.path, 52);
  return (
    <li style={{ '--i': COUNT - 1 - index } as CSSProperties}>
      <button
        className={styles.row}
        onClick={() => void invoke('library/open', { path: item.path })}
        title={item.name}
        data-testid="library-peek-item"
      >
        <span className={styles.thumb}>{src && <img src={src} alt="" draggable={false} />}</span>
        <span className={styles.text}>
          <span className={styles.name}>{item.name}</span>
          <span className={styles.when}>{formatRelative(t, item.at)}</span>
        </span>
      </button>
    </li>
  );
}

/** The last files (downloads and screenshots) rising over the sidebar while the Library button is hovered. */
export function LibraryPeek({ downloads }: { downloads: DownloadItemState[] }) {
  const t = useT();
  const [media, setMedia] = useState<MediaItem[]>([]);
  useEffect(() => {
    void invoke('library/media', undefined).then(setMedia, () => undefined);
  }, []);
  const seen = new Set<string>();
  const recent: Recent[] = [
    ...downloads
      .filter((d) => d.state === 'completed' && d.path)
      .map((d) => ({ path: d.path, name: d.filename, at: d.endedAt ?? d.startedAt })),
    ...media.map((m) => ({ path: m.path, name: m.name, at: m.at })),
  ]
    .sort((a, b) => b.at - a.at)
    .filter((r) => !seen.has(r.path) && seen.add(r.path))
    .slice(0, COUNT)
    .reverse();
  if (recent.length === 0) return null;
  return (
    <ul className={styles.peek} aria-label={t('shell.library.recent')} data-testid="library-peek">
      {recent.map((r, i) => (
        <PeekRow key={r.path} item={r} index={i} />
      ))}
    </ul>
  );
}
