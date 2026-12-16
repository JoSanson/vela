import { displayTitle, pinnedTree, rootSpaceId, todayTabs, type Id, type Tab } from '@velair/core';
import type { CSSProperties } from 'react';
import { ChosenIcon, Favicon } from '../components/Favicon';
import { Icon } from '../components/Icon';
import { dispatch, invoke } from '../lib/api';
import { useT } from '../lib/i18n';
import { useShell } from '../lib/store';
import styles from './Library.module.css';

function goTo(spaceId: Id, tabId: Id | undefined, onClose: () => void): void {
  const now = Date.now();
  dispatch({ type: 'space/activate', id: spaceId, now });
  if (tabId) dispatch({ type: 'tab/activate', id: tabId, now, spaceId });
  onClose();
}

/** Every Space side by side, as Arc's Library shows them: a glance, then one click to go there. */
export function SpacesPanel({ onClose }: { onClose: () => void }) {
  const core = useShell((s) => s.core);
  const t = useT();
  const activeRoot = rootSpaceId(core, core.activeSpaceId);
  const go = (spaceId: Id, tabId?: Id): void => goTo(spaceId, tabId, onClose);
  const row = (tab: Tab, spaceId: Id) => (
    <li key={tab.id}>
      <button className={styles.colRow} onClick={() => go(spaceId, tab.id)} title={tab.url}>
        <Favicon tab={tab} size={16} />
        <span className={styles.colRowText}>{displayTitle(tab)}</span>
      </button>
    </li>
  );
  return (
    <section className={styles.columns} aria-label={t('shell.library.spaces')} data-testid="library-spaces">
      {core.spaceOrder.map((id) => {
        const sp = core.spaces[id];
        if (!sp) return null;
        const profile = sp.profileId ? core.profiles[sp.profileId] : null;
        const pinned = pinnedTree(core, id).filter((i) => i.depth === 0);
        const today = todayTabs(core, id);
        return (
          <article
            key={id}
            className={styles.column}
            data-active={id === activeRoot ? 'true' : undefined}
            style={{ '--space-from': sp.theme.from, '--space-to': sp.theme.to } as CSSProperties}
            data-testid="library-space"
          >
            <header className={styles.colHead}>
              <button className={styles.colName} onClick={() => go(id)}>
                <span aria-hidden="true">{sp.emoji}</span>
                <span className={styles.colTitle}>{sp.name}</span>
              </button>
              {profile && <span className={styles.colProfile}>{profile.name}</span>}
              <button
                className={styles.colIcon}
                onClick={() => void invoke('overlay/show', { kind: 'spaceEditor', payload: { spaceId: id } })}
                aria-label={t('shell.library.editSpace')}
                title={t('shell.library.editSpace')}
              >
                <Icon name="edit" size={14} />
              </button>
            </header>
            <div className={styles.colBody}>
              {pinned.length === 0 && today.length === 0 && (
                <p className={styles.colEmpty}>{t('shell.library.emptySpace')}</p>
              )}
              <ul className={styles.colList}>
                {pinned.map((item) =>
                  item.kind === 'tab' ? (
                    row(item.tab, id)
                  ) : (
                    <li key={item.folder.id}>
                      <button className={`${styles.colRow} ${styles.colFolder}`} onClick={() => go(id)}>
                        {item.folder.emoji ? (
                          <span aria-hidden="true">
                            <ChosenIcon icon={item.folder.emoji} />
                          </span>
                        ) : (
                          <Icon name="folder" size={16} />
                        )}
                        <span className={styles.colRowText}>{item.folder.name}</span>
                      </button>
                    </li>
                  ),
                )}
              </ul>
              {pinned.length > 0 && today.length > 0 && <hr className={styles.colDivider} />}
              <ul className={styles.colList}>{today.map((tab) => row(tab, id))}</ul>
            </div>
          </article>
        );
      })}
    </section>
  );
}
