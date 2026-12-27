import express from 'express';
import { randomUUID } from 'node:crypto';
import * as db from '../db.js';
import { GameError, normalize } from '../game.js';
import { recordMatch } from '../matches.js';
import { ludoRooms, newCode, soireeRooms } from '../registry.js';
import { LUDO_ENGINES, LUDO_KEYS } from './index.js';
import { saveRoom, saveSoon } from './persist.js';
import { LudoRoom, ludoBus } from './room.js';

/*
 * SOIRÉES JEUX — un événement privé qui enchaîne plusieurs jeux. Pas d'élimination : chacun cumule des points de soirée.
 * L'organisateur compose le programme (jeux, horaires, mode), choisit le barème, le mode individuel ou par équipes,
 * et désigne un co-organisateur qui reprend la main s'il s'absente (transfert automatique après 1 min).
 * Chaque activité ouvre un salon de la ludothèque avec des places réservées pour les participants présents ;
 * le résultat (venu du moteur de jeu) est converti en points de soirée. Classement actualisé après chaque partie,
 * votes pour le prochain jeu, pause, remplacement d'un jeu non commencé, chat et vocal communs, résumé partageable.
 * Le programme et les résultats sont sauvegardés (PostgreSQL) : ils survivent aux déconnexions et aux redémarrages.
 */

const fail = (m) => {
  throw new GameError(m);
};
const clean = (s, n = 60) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const DEFAULT_SCORING = { first: 100, second: 70, third: 50, participation: 20, duelWin: 100, duelLoss: 40 };
const REACTIONS = ['👏', '😂', '😮', '🔥', '🤝', '😅', '👍', '🎉'];

export class SoireeRoom {
  constructor({ name, adminName, adminUser = null, settings = {}, restore = null }) {
    this.kind = 'soiree';
    this.sockets = new Set();
    this.epoch = 0;
    this.remote = new Map();
    this.onChange = () => {};
    if (restore) {
      Object.assign(this, restore, { members: new Map((restore.members ?? []).map((m) => [m.key, { ...m, sockets: 0 }])), sockets: new Set(), reactions: [], lastActivity: Date.now() });
      return;
    }
    this.code = newCode();
    this.uid = randomUUID();
    this.version = 0;
    this.recentIds = [];
    this.name = clean(name, 60) || 'Soirée jeux';
    this.adminUser = adminUser;
    this.members = new Map();
    this.phase = 'preparation';
    this.settings = { date: null, duration: 120, mode: 'individuel', scoring: { ...DEFAULT_SCORING }, visibility: 'prive' };
    this.program = [];
    this.votes = {};
    this.paused = false;
    this.activity = null;
    this.chat = { salon: [] };
    this.log = [];
    this.reactions = [];
    this.lastActivity = Date.now();
    const host = this.#newMember(adminName, 'admin');
    this.adminKey = host.key;
    this.coKey = null;
    this.updateSettings(settings);
    for (const item of settings.program ?? []) this.addItem(item);
  }

  /* ---------- sauvegarde ---------- */
  get gameKey() {
    return null;
  }
  memberKeys() {
    return [...this.members.keys()];
  }
  snapshot() {
    const { sockets, onChange, reactions, epoch, remote, saving, stale, refreshing, onConflict, ...rest } = this; // eslint-disable-line no-unused-vars
    return { ...rest, members: [...this.members.values()].map((m) => ({ ...m, sockets: 0 })) };
  }
  static restore(s) {
    return new SoireeRoom({ restore: s });
  }
  async persist(action = null) {
    this.version++;
    const res = await saveRoom(this, action);
    if (res === 'conflict') await this.onConflict?.();
    return res;
  }
  /** Reprend une version plus récente enregistrée par une autre instance. */
  reload(snap) {
    const local = new Map([...this.members].map(([k, m]) => [k, m.sockets]));
    this.epoch++;
    this.stale = false;
    Object.assign(this, snap, { members: new Map((snap.members ?? []).map((m) => [m.key, { ...m, sockets: local.get(m.key) ?? 0 }])) });
    for (const s of this.sockets) if (s.data.member) s.data.member = this.members.get(s.data.member.key) ?? null;
  }
  online(m) {
    return Boolean(m && (m.sockets > 0 || this.remote.has(m.key)));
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

  /* ---------- membres ---------- */
  #newMember(rawName, role) {
    const name = clean(rawName, 24);
    const key = normalize(name);
    if (!key) fail('Choisis un pseudo.');
    if (this.members.has(key)) fail('Ce pseudo est déjà pris dans cette soirée.');
    const m = { key, name, role, token: randomUUID(), sockets: 0, lastSeen: Date.now(), team: null, lastChat: 0, lastReact: 0 };
    this.members.set(key, m);
    return m;
  }
  join(name) {
    if (this.phase === 'terminee') fail('Cette soirée est terminée : regarde le résumé.');
    const m = this.#newMember(name, 'player');
    if (this.settings.mode === 'equipes') m.team = this.#smallerTeam();
    this.addLog(`${m.name} rejoint la soirée.`);
    return m;
  }
  byToken(token) {
    for (const m of this.members.values()) if (m.token === token) return m;
    return null;
  }
  nameOf(key) {
    return this.members.get(key)?.name ?? key;
  }
  touch() {
    this.lastActivity = Date.now();
  }
  addLog(text) {
    this.log.push({ at: Date.now(), text });
    if (this.log.length > 100) this.log.shift();
  }
  presence(m) {
    if (m) m.lastSeen = Date.now();
  }
  kick(key) {
    const m = this.members.get(key);
    if (!m || m.role === 'admin') fail('Participant introuvable.');
    this.members.delete(key);
    if (this.coKey === key) this.coKey = null;
    return m;
  }
  transferHost(key, auto = false) {
    const m = this.members.get(key);
    if (!m || key === this.adminKey) fail('Participant introuvable.');
    const old = this.members.get(this.adminKey);
    if (old) old.role = 'player';
    m.role = 'admin';
    this.adminKey = key;
    if (this.coKey === key) this.coKey = old?.key ?? null;
    if (this.coKey && this.members.get(this.coKey)) this.members.get(this.coKey).role = 'co';
    this.addLog(`👑 ${m.name} organise maintenant la soirée${auto ? ' (l’organisateur est absent)' : ''}.`);
  }
  setCo(key) {
    const m = this.members.get(key);
    if (key && (!m || key === this.adminKey)) fail('Participant introuvable.');
    if (this.coKey && this.members.get(this.coKey)) this.members.get(this.coKey).role = 'player';
    this.coKey = key || null;
    if (m) {
      m.role = 'co';
      this.addLog(`🤝 ${m.name} est co-organisateur : il peut reprendre la soirée si besoin.`);
    }
  }
  sweep(now = Date.now()) {
    const host = this.members.get(this.adminKey);
    if (host && !this.online(host) && now - host.lastSeen > 60_000) {
      const co = this.coKey && this.members.get(this.coKey);
      const next = co && this.online(co) ? co : [...this.members.values()].find((m) => this.online(m) && m.key !== this.adminKey);
      if (next) {
        this.transferHost(next.key, true);
        return true;
      }
    }
    return false;
  }

  /* ---------- réglages et programme ---------- */
  updateSettings(s = {}) {
    if (s.name !== undefined) this.name = clean(s.name, 60) || this.name;
    if (s.date !== undefined) this.settings.date = s.date && !Number.isNaN(Date.parse(s.date)) ? Date.parse(s.date) : null;
    if (s.duration !== undefined) this.settings.duration = Math.max(15, Math.min(600, Number(s.duration) || 120));
    if (s.mode === 'individuel' || s.mode === 'equipes') {
      if (this.phase !== 'preparation' && s.mode !== this.settings.mode) fail('Le mode se choisit avant la première activité.');
      this.settings.mode = s.mode;
      if (s.mode === 'equipes') this.autoTeams();
    }
    if (s.scoring && typeof s.scoring === 'object') {
      for (const k of Object.keys(DEFAULT_SCORING)) if (s.scoring[k] !== undefined) this.settings.scoring[k] = Math.max(0, Math.min(500, Math.round(Number(s.scoring[k]) || 0)));
    }
  }
  #smallerTeam() {
    const a = [...this.members.values()].filter((m) => m.team === 'A').length;
    const b = [...this.members.values()].filter((m) => m.team === 'B').length;
    return a <= b ? 'A' : 'B';
  }
  autoTeams() {
    [...this.members.values()].forEach((m, i) => (m.team = i % 2 ? 'B' : 'A'));
  }
  setTeam(key, team) {
    const m = this.members.get(key);
    if (!m || !['A', 'B'].includes(team)) fail('Équipe invalide.');
    m.team = team;
  }
  #item(id) {
    const it = this.program.find((x) => x.id === id);
    if (!it) fail('Activité introuvable.');
    return it;
  }
  addItem(raw = {}) {
    if (this.program.length >= 12) fail('Douze activités au maximum.');
    const game = LUDO_KEYS.includes(raw.game) ? raw.game : fail('Jeu inconnu.');
    const engine = LUDO_ENGINES[game];
    const mode = engine.modes.includes(raw.mode) ? raw.mode : engine.modes.includes('multi') ? 'multi' : engine.modes[0];
    this.program.push({ id: randomUUID().slice(0, 8), game, mode, options: raw.options ?? {}, title: clean(raw.title, 50) || engine.label, time: clean(raw.time, 10), status: 'a_venir', roomCode: null, results: null });
  }
  updateItem(id, raw = {}) {
    const it = this.#item(id);
    if (it.status !== 'a_venir') fail('On ne remplace qu’un jeu pas encore commencé.');
    if (raw.game && LUDO_KEYS.includes(raw.game)) {
      it.game = raw.game;
      const engine = LUDO_ENGINES[raw.game];
      it.mode = engine.modes.includes(raw.mode) ? raw.mode : engine.modes.includes('multi') ? 'multi' : engine.modes[0];
      it.options = raw.options ?? {};
      it.title = clean(raw.title, 50) || engine.label;
      this.addLog(`🔄 Programme : « ${it.title} » remplace l’activité prévue.`);
    }
    if (raw.time !== undefined) it.time = clean(raw.time, 10);
    if (raw.mode && LUDO_ENGINES[it.game].modes.includes(raw.mode)) it.mode = raw.mode;
  }
  removeItem(id) {
    const it = this.#item(id);
    if (it.status !== 'a_venir') fail('Activité déjà jouée.');
    this.program = this.program.filter((x) => x !== it);
  }
  moveItem(id, dir) {
    const i = this.program.findIndex((x) => x.id === id);
    const j = i + (dir === 'up' ? -1 : 1);
    if (i < 0 || j < 0 || j >= this.program.length) return;
    [this.program[i], this.program[j]] = [this.program[j], this.program[i]];
  }
  vote(key, id) {
    const it = this.#item(id);
    if (it.status !== 'a_venir') fail('On vote pour un jeu à venir.');
    for (const k of Object.keys(this.votes)) this.votes[k] = (this.votes[k] ?? []).filter((x) => x !== key);
    (this.votes[id] ??= []).push(key);
  }
  togglePause() {
    this.paused = !this.paused;
    this.addLog(this.paused ? '☕ Pause : on reprend dans quelques minutes.' : '▶ Fin de la pause !');
  }

  /* ---------- activités ---------- */
  launch(id) {
    if (this.paused) fail('La soirée est en pause.');
    if (this.activity) fail('Une activité est déjà en cours.');
    const it = this.#item(id);
    if (it.status !== 'a_venir') fail('Cette activité a déjà été jouée.');
    const engine = LUDO_ENGINES[it.game];
    const present = [...this.members.values()].filter((m) => this.online(m));
    if (present.length < 2) fail('Il faut au moins 2 participants connectés.');
    let mode = it.mode;
    if (mode === 'equipes' && present.length < 4) mode = engine.modes.includes('multi') && present.length >= 3 ? 'multi' : 'duel';
    if (mode === 'multi' && present.length === 2) mode = 'duel';
    const seats = mode === 'equipes' ? 4 : mode === 'multi' ? Math.min(present.length, engine.maxPlayers ?? 4) : 2;
    // Priorité à ceux qui ont le moins joué ce soir
    const played = (k) => this.program.filter((x) => x.results?.some((r) => r.key === k)).length;
    const chosen = [...present].sort((a, b) => played(a.key) - played(b.key)).slice(0, seats);
    if (mode === 'equipes' && this.settings.mode === 'equipes') {
      const A = chosen.filter((m) => m.team === 'A');
      const B = chosen.filter((m) => m.team === 'B');
      if (A.length === 2 && B.length === 2) chosen.splice(0, 4, A[0], B[0], A[1], B[1]);
    }
    const room = new LudoRoom({ name: `${this.name} · ${it.title}`, adminName: null, settings: { game: it.game, mode, players: seats, options: it.options, absence: 5 }, meta: { soiree: { code: this.code, item: it.id }, locked: true, autoStart: true } });
    chosen.forEach((m, i) => room.reserve(m.name, i, m.key === this.adminKey ? 'admin' : 'player'));
    room.addLog(`🎉 Activité de la soirée « ${this.name} » : ${it.title}. La partie démarre quand tout le monde est prêt.`);
    ludoRooms.set(room.code, room);
    adoptRoom(room);
    room.persist({ type: 'soiree:activite' });
    it.status = 'en_cours';
    it.roomCode = room.code;
    it.players = chosen.map((m) => m.key);
    it.startedAt = Date.now();
    this.activity = it.id;
    delete this.votes[it.id];
    if (this.phase === 'preparation') this.phase = 'en_cours';
    this.addLog(`🎮 C’est parti pour ${it.title} (${chosen.map((m) => m.name).join(', ')}).`);
  }
  cancelActivity() {
    const it = this.activity && this.#item(this.activity);
    if (!it) fail('Aucune activité en cours.');
    it.status = 'annulee';
    this.activity = null;
    const room = ludoRooms.get(it.roomCode);
    if (room?.meta) room.meta.soiree = null;
    this.addLog(`⏹ Activité « ${it.title} » annulée.`);
  }
  /** Résultat venu du moteur de jeu → points de soirée selon le barème. */
  onResults(itemId, results, seats) {
    const it = this.program.find((x) => x.id === itemId);
    if (!it || it.status !== 'en_cours') return;
    const sc = this.settings.scoring;
    it.results = results.ranking.map((r) => {
      let pts;
      if (seats === 2) pts = results.draw ? sc.second : r.win ? sc.duelWin : sc.duelLoss;
      else pts = r.rank === 1 ? sc.first : r.rank === 2 ? sc.second : r.rank === 3 ? sc.third : sc.participation;
      return { key: r.key, name: r.name, rank: r.rank, points: pts };
    });
    it.status = 'terminee';
    it.reason = results.reason;
    this.activity = null;
    this.addLog(`🏁 ${it.title} : ${it.results.filter((r) => r.rank === 1).map((r) => r.name).join(' & ')} en tête (${results.reason}).`);
    if (this.program.every((x) => x.status === 'terminee' || x.status === 'annulee')) this.finish();
  }
  standings() {
    const rows = new Map([...this.members.values()].map((m) => [m.key, { key: m.key, name: m.name, team: m.team, points: 0, games: 0, wins: 0 }]));
    for (const it of this.program) {
      for (const r of it.results ?? []) {
        const row = rows.get(r.key) ?? { key: r.key, name: r.name, team: null, points: 0, games: 0, wins: 0 };
        row.points += r.points;
        row.games++;
        if (r.rank === 1) row.wins++;
        rows.set(r.key, row);
      }
    }
    const list = [...rows.values()].sort((a, b) => b.points - a.points || b.wins - a.wins);
    let rank = 0;
    let prev = null;
    list.forEach((r, i) => {
      if (r.points !== prev) rank = i + 1;
      prev = r.points;
      r.rank = rank;
    });
    const teams = this.settings.mode === 'equipes' ? ['A', 'B'].map((t) => ({ team: t, points: list.filter((r) => r.team === t).reduce((a, r) => a + r.points, 0), players: list.filter((r) => r.team === t).map((r) => r.name) })).sort((a, b) => b.points - a.points) : null;
    return { players: list, teams };
  }
  finish() {
    if (this.phase === 'terminee') return;
    this.phase = 'terminee';
    this.finishedAt = Date.now();
    const st = this.standings();
    this.final = st;
    this.addLog(`🎊 Fin de la soirée ! ${st.teams ? `Victoire de l’équipe ${st.teams[0].team}` : `Bravo ${st.players[0]?.name ?? ''}`} !`);
    const played = st.players.filter((p) => p.games > 0);
    if (played.length) {
      recordMatch({ id: this.uid, game: 'soiree', roomCode: this.code, roomName: this.name, adminName: this.nameOf(this.adminKey), startedAt: new Date(this.program.find((x) => x.startedAt)?.startedAt ?? Date.now()), status: 'finished', winnerLabel: st.teams ? `Équipe ${st.teams[0].team}` : st.players[0]?.name ?? null, details: { program: this.program.map((x) => ({ game: x.game, title: x.title, status: x.status })), standings: st }, players: played.map((p) => ({ key: p.key, name: p.name, team: p.team ? `Équipe ${p.team}` : null, role: null, rank: p.rank, result: (st.teams ? p.team === st.teams[0].team : p.rank === 1) ? 'win' : 'loss', points: Math.round(p.points / 20), alive: null, stats: { soireePoints: p.points, games: p.games } })) });
      for (const p of played) db.write(`INSERT INTO rewards (name_key, source, xp, coins, badge, title) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`, [p.key, `soiree:${this.code}`, p.rank === 1 ? 150 : p.rank === 2 ? 100 : p.rank === 3 ? 70 : 30, p.rank === 1 ? 30 : 5, p.rank === 1 ? 'roi_soiree' : null, p.rank === 1 ? `Roi de la soirée · ${this.name}` : null]);
    }
  }

  /* ---------- social ---------- */
  sendChat(key, _channel, text) {
    const m = this.members.get(key);
    if (!m) fail('Membre inconnu.');
    const msg = clean(text, 300);
    if (!msg) return;
    if (Date.now() - m.lastChat < 600) fail('Doucement…');
    m.lastChat = Date.now();
    this.chat.salon.push({ id: randomUUID(), at: Date.now(), author: m.name, text: msg, admin: m.role === 'admin' });
    if (this.chat.salon.length > 200) this.chat.salon.shift();
  }
  react(key, emoji) {
    const m = this.members.get(key);
    if (!m || !REACTIONS.includes(emoji) || Date.now() - m.lastReact < 900) return;
    m.lastReact = Date.now();
    this.reactions.push({ id: randomUUID(), at: Date.now(), name: m.name, emoji });
    if (this.reactions.length > 20) this.reactions.shift();
  }
  voiceOf() {
    return { channel: 'soiree', label: 'Soirée', canSpeak: true };
  }

  /* ---------- vues ---------- */
  publicView() {
    const now = Date.now();
    return {
      game: 'soiree',
      code: this.code,
      name: this.name,
      phase: this.phase,
      version: this.version,
      settings: this.settings,
      paused: this.paused,
      serverNow: now,
      hostKey: this.adminKey,
      coKey: this.coKey,
      members: [...this.members.values()].map((m) => ({ key: m.key, name: m.name, role: m.role, team: m.team, connected: this.online(m) })),
      program: this.program.map((it) => ({ id: it.id, game: it.game, gameLabel: LUDO_ENGINES[it.game]?.label, mode: it.mode, title: it.title, time: it.time, status: it.status, roomCode: it.roomCode, results: it.results, reason: it.reason ?? null, players: it.players ?? null, votes: (this.votes[it.id] ?? []).length })),
      activity: this.activity,
      standings: this.standings(),
      chat: this.chat,
      log: this.log.slice(-40),
      reactions: this.reactions.filter((r) => now - r.at < 6000),
    };
  }
  viewFor(member, base = this.publicView()) {
    if (!member) return { ...base, me: { role: 'screen' } };
    const it = this.activity ? this.program.find((x) => x.id === this.activity) : null;
    const room = it?.roomCode ? ludoRooms.get(it.roomCode) : null;
    const mine = room?.members.get(member.key);
    return {
      ...base,
      me: { key: member.key, name: member.name, role: member.role, isHost: member.role === 'admin' || member.role === 'co', team: member.team, vote: Object.entries(this.votes).find(([, keys]) => keys.includes(member.key))?.[0] ?? null },
      // Jeton du salon de l'activité : seulement pour les participants qui y ont une place
      ticket: room ? { room: room.code, token: mine?.reserved || mine ? mine?.token ?? null : null, seated: Boolean(mine) } : null,
      chatWrite: ['salon'],
    };
  }
  /** Résumé partageable (public, sans données privées). */
  summary() {
    const st = this.phase === 'terminee' ? this.final : this.standings();
    return { code: this.code, name: this.name, phase: this.phase, date: this.settings.date, organizer: this.nameOf(this.adminKey), mode: this.settings.mode, scoring: this.settings.scoring, program: this.program.map((it) => ({ title: it.title, game: it.game, time: it.time, status: it.status, podium: (it.results ?? []).filter((r) => r.rank <= 3).map((r) => ({ name: r.name, rank: r.rank, points: r.points })) })), standings: st };
  }
}

let adoptRoom = (r) => r;
export function setSoireeAdopter(fn) {
  adoptRoom = fn;
}

ludoBus.on('finished', (room, results) => {
  const meta = room.meta?.soiree;
  const s = meta && soireeRooms.get(meta.code);
  if (!s) return;
  s.onResults(meta.item, results, room.seatCount);
  s.onChange({ type: 'soiree:resultat' });
});

export const router = express.Router();
router.get('/soirees/:code/resume', (req, res) => {
  const s = soireeRooms.get(String(req.params.code ?? '').toUpperCase());
  if (!s) return res.status(404).json({ error: 'Soirée introuvable.' });
  res.json(s.summary());
});
router.get('/soirees', (req, res) => {
  const me = normalize(req.query.name);
  const list = [...soireeRooms.values()]
    .filter((s) => (me && s.members.has(me)) || s.settings.visibility === 'public')
    .map((s) => ({ code: s.code, name: s.name, phase: s.phase, date: s.settings.date, organizer: s.nameOf(s.adminKey), members: s.members.size, items: s.program.length, done: s.program.filter((x) => x.status === 'terminee').length }))
    .sort((a, b) => (a.phase === 'terminee') - (b.phase === 'terminee'));
  res.json({ soirees: list });
});
