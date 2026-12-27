import { randomUUID } from 'node:crypto';
import { saveRoom, saveSoon } from './ludo/persist.js';
import { recordMatch } from './matches.js';
import * as db from './db.js';

/*
 * SALON SAUVEGARDÉ — base commune de Saladier, Assassin, Loup-Garou, L'Imposteur, Le Mot sous Pression et Défi.
 * Même contrat que la ludothèque (persist.js, sync.js) : une version par action, relecture en cas de conflit.
 *
 *  - Chronomètres : une étape est un NOM (`arm(30, 'vote')`) et non une fonction, donc elle s'enregistre. Chaque moteur dit
 *    quoi faire à l'échéance dans `onDue(étape, données)`.
 *  - Effets de bord (historique, statistiques) : `later()` et `record()` les retiennent jusqu'à ce que l'état soit enregistré.
 *    Une action rejouée après un conflit ne compte donc jamais deux fois.
 *  - Redémarrage : si plus personne n'est relié nulle part, le chrono est gelé. Il repart quand ceux qui étaient là sont
 *    revenus, ou 30 s après le premier retour, ou dès que quelqu'un joue.
 */

const WAIT_ALL = 30_000;
const LIVE_ONLY = new Set(['sockets', 'remote', 'onChange', 'onConflict', 'timer', 'epoch', 'stale', 'refreshing', 'saving', 'effects', 'hostAwaySince', 'gone']);

export class SavedRoom {
  constructor() {
    this.uid = randomUUID();
    this.version = 0;
    this.epoch = 0;
    this.recentIds = [];
    this.sockets = new Set();
    this.remote = new Map();
    this.effects = [];
    this.timer = null;
    this.due = null; // { step, data } : ce que fera l'échéance `endsAt`
    this.hall = { public: false, locked: false, approval: false, banned: [], requests: [], accepted: [], refused: [], vote: null }; // voir salon.js
    this.frozen = null; // { left, waitFor, resumeAt }
    this.endsAt = null;
    this.onChange = () => {};
  }

  /* ---------- sauvegarde ---------- */

  memberKeys() {
    return [...this.members.keys()];
  }
  snapshot() {
    const out = { savedAt: Date.now(), present: [...this.members.values()].filter((m) => this.isOnline(m)).map((m) => m.key) };
    for (const [k, v] of Object.entries(this)) if (!LIVE_ONLY.has(k)) out[k] = v;
    out.members = [...this.members.values()].map((m) => ({ ...m, sockets: 0 }));
    return out;
  }
  /** Reconstruit le salon. `live` : la partie se joue en ce moment sur une autre instance. */
  hydrate(snap, live) {
    const { savedAt, present, members, ...state } = snap;
    const local = new Map([...(this.members ?? [])].map(([k, m]) => [k, m.sockets]));
    Object.assign(this, state, { members: new Map(members.map((m) => [m.key, { ...m, sockets: local.get(m.key) ?? 0 }])) });
    if (!live) this.freeze(savedAt ?? Date.now(), present ?? []);
    this.rearm();
  }
  reload(snap) {
    clearTimeout(this.timer);
    this.timer = null;
    this.epoch++;
    this.stale = false;
    this.effects = [];
    this.hydrate(snap, true);
    for (const s of this.sockets) if (s.data.member) s.data.member = this.members.get(s.data.member.key) ?? null;
  }
  async persist(action = null) {
    this.version++;
    const effects = this.effects;
    this.effects = [];
    const res = await saveRoom(this, action);
    if (res === 'conflict') await this.onConflict?.();
    else for (const fn of effects) fn();
    return res;
  }
  persistSoon() {
    saveSoon(this);
  }
  seenAction(id) {
    if (!id) return false;
    if (this.recentIds.includes(id)) return true;
    this.recentIds.push(id);
    if (this.recentIds.length > 60) this.recentIds.shift();
    return false;
  }

  /* ---------- effets différés ---------- */

  later(sql, params) {
    this.effects.push(() => db.write(sql, params));
  }
  record(match) {
    this.effects.push(() => recordMatch(match));
  }

  /* ---------- présence ---------- */

  isOnline(m) {
    return Boolean(m && (m.sockets > 0 || this.remote.has(m.key)));
  }
  /** Renvoie true si l'arrivée d'un joueur a relancé la partie. */
  presence(member = null) {
    if (member) member.lastSeen = Date.now();
    if (!this.frozen) return false;
    if (this.frozen.waitFor.every((k) => !this.members.has(k) || this.isOnline(this.members.get(k)))) return this.thaw(), true;
    if (this.frozen.resumeAt || ![...this.members.values()].some((m) => this.isOnline(m))) return false;
    this.frozen.resumeAt = Date.now() + WAIT_ALL;
    this.rearm();
    return true;
  }

  /* ---------- chronomètre ---------- */

  arm(seconds, step, data = null) {
    this.frozen = null;
    this.timerTotal = seconds;
    this.endsAt = Date.now() + seconds * 1000;
    this.due = { step, data };
    this.rearm();
  }
  disarm() {
    clearTimeout(this.timer);
    this.timer = null;
    this.endsAt = null;
    this.timerTotal = null;
    this.due = null;
    this.frozen = null;
  }
  freeze(savedAt, present) {
    if (!this.due || !this.endsAt || this.frozen) return;
    // Rien ne reste coincé si personne n'était noté présent : le premier retour relance
    this.frozen = { left: Math.max(10_000, this.endsAt - savedAt), waitFor: present, resumeAt: null };
    this.endsAt = null;
    this.addLog('💾 Partie retrouvée après une coupure : le chrono attend le retour des joueurs.');
  }
  thaw() {
    if (!this.frozen) return;
    this.endsAt = Date.now() + this.frozen.left;
    this.frozen = null;
    this.addLog('▶ La partie reprend.');
    this.rearm();
  }
  /** Quelqu'un joue : plus personne à attendre. */
  wake() {
    this.thaw();
  }
  /** Joueurs attendus après une coupure (affichés à tous), null en temps normal. */
  waitingFor() {
    return this.frozen ? this.frozen.waitFor.filter((k) => !this.isOnline(this.members.get(k))).map((k) => this.members.get(k)?.name).filter(Boolean) : null;
  }
  rearm() {
    clearTimeout(this.timer);
    this.timer = null;
    const at = this.frozen ? this.frozen.resumeAt : this.due && this.endsAt;
    if (!at) return;
    // Une instance où personne n'est relié laisse 1,5 s d'avance à celle où l'on joue
    this.timer = setTimeout(() => this.#expire(), Math.max(0, at - Date.now()) + (this.sockets.size ? 50 : 1500));
    this.timer.unref?.();
  }
  #expire() {
    this.timer = null;
    try {
      if (this.frozen) this.thaw();
      else if (this.due) {
        const { step, data } = this.due;
        this.due = null;
        this.onDue(step, data);
      }
    } catch (err) {
      console.error(`[${this.kind}] échéance`, err);
    }
    this.onChange({ type: 'auto:chrono' });
  }
  dispose() {
    clearTimeout(this.timer);
  }
}
