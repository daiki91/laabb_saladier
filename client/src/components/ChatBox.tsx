import { FormEvent, useEffect, useRef, useState } from 'react';
import { setPrefs, usePrefs } from '../prefs';
import { useSession } from '../session';
import type { ChatMsg } from '../types';

const QUICK = ['Bien joué !', 'À toi de jouer.', 'Bonne chance !', 'Revanche ?', 'Bravo !', 'Merci pour la partie !'];
const EMOJIS = ['😀', '😂', '😍', '🤔', '😱', '😭', '😎', '👍', '👏', '🙏', '💪', '🔥', '🎉', '❤️'];

type Act = (type: string, payload?: unknown) => Promise<boolean>;

/** Chat texte par canal (complément du vocal) : les canaux lisibles/écrivables sont décidés par le serveur. */
export default function ChatBox({
  chat,
  write = [],
  labels,
  act,
  closedHint,
}: {
  chat: Record<string, ChatMsg[]> | undefined;
  write?: string[];
  labels: Record<string, string>;
  act: Act;
  closedHint?: string;
}) {
  const channels = Object.keys(chat ?? {});
  const [tab, setTab] = useState<string | null>(null);
  const preferred = channels.find((c) => write.includes(c)) ?? channels[0];
  const [text, setText] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const current = tab && channels.includes(tab) ? tab : preferred;
  const { muted } = useSession();
  const { chatHidden } = usePrefs();
  const [emojis, setEmojis] = useState(false);
  const msgs = (chat?.[current] ?? []).filter((m) => !muted.includes(m.author));
  const canWrite = write.includes(current);

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [msgs.length, current]);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    if (await act('chat', { channel: current, text })) setText('');
  }

  if (!channels.length) return null;
  if (chatHidden)
    return (
      <div className="a-card chatbox">
        <button type="button" className="btn light" onClick={() => setPrefs({ chatHidden: false })}>
          Afficher le chat{msgs.length ? ` (${msgs.length})` : ''}
        </button>
      </div>
    );
  return (
    <div className="a-card chatbox">
      <div className="row-between">
        <h3>Chat</h3>
        <button type="button" className="link-btn" onClick={() => setPrefs({ chatHidden: true })}>
          Masquer
        </button>
        {channels.length > 1 && (
          <div className="chips small-chips">
            {channels.map((c) => (
              <button key={c} type="button" className={`chip ${c === current ? 'on' : ''}`} onClick={() => setTab(c)}>
                {labels[c] ?? c}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="chat-list" ref={list}>
        {msgs.length === 0 && <p className="a-muted small">Aucun message.</p>}
        {msgs.map((m) => (
          <p key={m.id} className={m.admin ? 'host' : ''}>
            <b>{m.author}</b> {m.text}
          </p>
        ))}
      </div>
      {canWrite && (
        <div className="quick-chat" role="group" aria-label="Messages rapides">
          {QUICK.map((q) => (
            <button key={q} type="button" onClick={() => act('chat', { channel: current, text: q })}>
              {q}
            </button>
          ))}
        </div>
      )}
      {canWrite && emojis && (
        <div className="emoji-row" role="group" aria-label="Émojis">
          {EMOJIS.map((e) => (
            <button key={e} type="button" onClick={() => setText((t) => (t + e).slice(0, 300))} aria-label={`Ajouter ${e}`}>
              {e}
            </button>
          ))}
        </div>
      )}
      {canWrite ? (
        <form className="chat-form" onSubmit={send}>
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} placeholder={`Écrire dans ${labels[current] ?? current}…`} />
          <button type="button" className="icon-btn" aria-label="Émojis" aria-expanded={emojis} onClick={() => setEmojis(!emojis)}>
            🙂
          </button>
          <button className="btn primary">Envoyer</button>
        </form>
      ) : (
        <p className="a-muted small">{closedHint ?? 'Tu ne peux pas écrire ici pour l’instant.'}</p>
      )}
    </div>
  );
}
