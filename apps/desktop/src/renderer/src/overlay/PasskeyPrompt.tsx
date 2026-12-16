import type { PasskeyPrompt as Prompt } from '@velair/shared';
import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { invoke, velair } from '../lib/api';
import { useT } from '../lib/i18n';
import { emphasize } from './emphasize';
import styles from './AuthPrompt.module.css';
import own from './PasskeyPrompt.module.css';

export function PasskeyPromptView({ initial }: { initial: Prompt | null }) {
  const [prompt, setPrompt] = useState<Prompt | null>(initial);
  const t = useT();
  useEffect(() => velair.on('passkey/prompt', setPrompt), []);
  if (!prompt) return null;
  const respond = (credentialId: string | null): void => {
    void invoke('passkey/respond', { id: prompt.id, credentialId });
    setPrompt(null);
  };
  return (
    <div
      className={styles.card}
      role="alertdialog"
      aria-labelledby="passkey-title"
      data-testid="passkey-prompt"
    >
      <div className={styles.icon}>
        <Icon name="key" size={20} />
      </div>
      <div className={styles.body}>
        <div id="passkey-title" className={styles.title}>
          {emphasize(t('overlay.passkey.title', { site: prompt.site }), prompt.site)}
        </div>
        <div className={styles.realm}>{t('overlay.passkey.choose')}</div>
        <div className={own.list}>
          {prompt.accounts.map((account, i) => {
            const primary = account.name || account.displayName || t('overlay.passkey.unnamed');
            const detail = account.name && account.displayName !== account.name ? account.displayName : '';
            return (
              <button
                key={account.credentialId}
                type="button"
                className={own.account}
                onClick={() => respond(account.credentialId)}
                data-testid="passkey-account"
                autoFocus={i === 0}
              >
                <span className={own.name}>{primary}</span>
                {detail && <span className={own.detail}>{detail}</span>}
              </button>
            );
          })}
        </div>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.secondary}
            onClick={() => respond(null)}
            data-testid="passkey-cancel"
          >
            {t('common.cancel')}
          </button>
        </div>
      </div>
    </div>
  );
}
