import type { MediaItem } from '@velair/shared';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { invoke, velair } from '../lib/api';
import { useT } from '../lib/i18n';
import { useNearViewport, useThumbnail } from './thumbs';
import styles from './Library.module.css';

function MediaTile({ item }: { item: MediaItem }) {
  const ref = useRef<HTMLButtonElement>(null);
  const near = useNearViewport(ref);
  const src = useThumbnail(near ? item.path : null, 240);
  return (
    <button
      ref={ref}
      className={styles.tile}
      title={item.name}
      aria-label={item.name}
      onClick={(e) => void invoke('library/open', { path: item.path, reveal: e.altKey })}
      draggable
      onDragStart={(e) => {
        e.preventDefault();
        velair.send('library/drag', { path: item.path });
      }}
      data-testid="media-tile"
    >
      {src && <img className={styles.tileImg} src={src} alt="" draggable={false} />}
      {item.kind === 'video' && (
        <span className={styles.tileBadge} aria-hidden="true">
          <Icon name="play" size={11} />
        </span>
      )}
    </button>
  );
}

export function MediaPanel() {
  const t = useT();
  const [items, setItems] = useState<MediaItem[] | null>(null);
  const [query, setQuery] = useState('');
  useEffect(() => {
    void invoke('library/media', undefined).then(setItems, () => setItems([]));
  }, []);
  const q = query.trim().toLowerCase();
  const shown = items && q ? items.filter((i) => i.name.toLowerCase().includes(q)) : items;
  return (
    <section className={styles.panel} aria-label={t('shell.library.media')} data-testid="library-media">
      <label className={styles.search}>
        <Icon name="search" size={16} />
        <input
          autoFocus
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('shell.library.searchMedia')}
          aria-label={t('shell.library.searchMedia')}
          spellCheck={false}
        />
      </label>
      {items !== null && items.length === 0 ? (
        <div className={styles.empty}>
          <span className={styles.emptyIcon}>
            <Icon name="image" size={22} />
          </span>
          <p className={styles.emptyTitle}>{t('shell.library.media.empty.title')}</p>
          <p className={styles.emptyText}>{t('shell.library.media.empty')}</p>
        </div>
      ) : (
        <div className={styles.grid}>
          {shown?.map((i) => (
            <MediaTile key={i.path} item={i} />
          ))}
        </div>
      )}
    </section>
  );
}
