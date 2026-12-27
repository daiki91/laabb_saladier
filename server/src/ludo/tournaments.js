import express from 'express';
import { randomInt, randomUUID } from 'node:crypto';
import * as bus from '../bus.js';
import * as db from '../db.js';
import { GameError, normalize } from '../game.js';
import { recordMatch } from '../matches.js';
import { ludoRooms } from '../registry.js';
import { LUDO_ENGINES, LUDO_KEYS } from './index.js';
import { playName } from '../identity.js';
import { LudoRoom, ludoBus } from './room.js';
import { ensureRoom } from './sync.js';

/*
 * TOURNOIS PRIVÉS — un organisateur crée une compétition (jeu, format, nombre de places, date, accès libre ou sur invitation).
 *
 * Formats : élimination directe (avec exemptions), double élimination (éliminé après deux défaites),
 * championnat (chacun rencontre les autres), poules + phase finale, et tout format en équipes de deux.
 *
 * Le système, automatiquement : vérifie les inscriptions, génère les rencontres, crée les salons de jeu (places réservées,
 * départ automatique), récupère les résultats DIRECTEMENT DU MOTEUR DE JEU (jamais déclarés par les joueurs), met à jour
 * le tableau, qualifie les gagnants, déclare le champion, enregistre classement, statistiques et récompenses.
 * Forfaits : l'organisateur peut déclarer un forfait ; un joueur absent 10 min après l'ouverture de sa rencontre perd par forfait.
 * Tout est sauvegardé dans PostgreSQL (table `tournaments`) et rechargé au démarrage.
 */

export const router = express.Router();
export const tournaments = new Map(); // code -> tournoi
let notify = () => {}; // branché par les sockets : diffuse « tournoi:update »

export const FORMATS = {
  elimination: 'Élimination directe',
  double: 'Double élimination',
  championnat: 'Championnat',
  poules: 'Poules + phase finale',
};
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const clean = (s, n = 60) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const fail = (m) => {
  throw new GameError(m);
};
const NO_SHOW_MS = 10 * 60_000;

export function setNotifier(fn) {
  notify = fn;
}

/* ---------- persistance ---------- */

async function save(t) {
  t.version = (t.version ?? 0) + 1;
  t.updatedAt = Date.now();
  if (db.enabled) {
    await db
      .query(
        `INSERT INTO tournaments (id, code, name, game, format, status, organizer, starts_at, data, version, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now())
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, status = EXCLUDED.status, data = EXCLUDED.data,
           version = EXCLUDED.version, starts_at = EXCLUDED.starts_at, updated_at = now()
         WHERE tournaments.version < EXCLUDED.version`,
        [t.id, t.code, t.name, t.game, t.format, t.status, t.organizer.key, t.startsAt ? new Date(t.startsAt) : null, JSON.stringify(t), t.version],
      )
      .catch((err) => console.error('[tournois] sauvegarde', err.message));
    bus.publish('tournoi', { id: t.id, version: t.version });
  }
  notify(t.code, publicView(t));
}

// Une autre instance a modifié un tournoi : on relit sa version
bus.on('tournoi', async ({ id, version }) => {
  try {
    const { rows } = await db.query('SELECT data FROM tournaments WHERE id = $1', [id]);
    const t = rows[0]?.data;
    if (!t || (tournaments.get(t.code)?.version ?? 0) >= version) return;
    tournaments.set(t.code, t);
    notify(t.code, publicView(t));
  } catch (err) {
    console.error('[tournois] relecture', err.message);
  }
});

export async function loadTournaments() {
  if (!db.enabled) return 0;
  const { rows } = await db.query(`SELECT data FROM tournaments WHERE status <> 'annule' AND updated_at > now() - interval '60 days'`);
  for (const r of rows) tournaments.set(r.data.code, r.data);
  return rows.length;
}

/* ---------- création, inscriptions ---------- */

function newCode() {
  let c;
  do c = 'T' + Array.from({ length: 5 }, () => ALPHA[randomInt(ALPHA.length)]).join('');
  while (tournaments.has(c));
  return c;
}

export function createTournament(body) {
  const game = LUDO_KEYS.includes(body.game) ? body.game : null;
  if (!game) fail('Choisis le jeu du tournoi.');
  const engine = LUDO_ENGINES[game];
  const teams = Boolean(body.teams) && engine.modes.includes('equipes');
  const format = FORMATS[body.format] ? body.format : 'elimination';
  const max = [4, 6, 8, 12, 16, 32].includes(Number(body.maxParticipants)) ? Number(body.maxParticipants) : 8;
  const org = clean(body.organizer, 24);
  if (!normalize(org)) fail('Indique ton pseudo d’organisateur.');
  const room = new LudoRoom({ name: 'tmp', adminName: 'tmp', settings: { game, mode: teams ? 'equipes' : 'duel', options: body.options ?? {}, time: body.time, increment: body.increment, turnTime: body.turnTime } });
  room.dispose();
  const settings = { options: room.settings.options, time: room.settings.time, increment: room.settings.increment, turnTime: room.settings.turnTime, teamChat: body.teamChat !== false };
  const t = {
    id: randomUUID(),
    code: newCode(),
    name: clean(body.name, 60) || `Tournoi de ${engine.label}`,
    description: clean(body.description, 400),
    game,
    teams,
    format,
    maxParticipants: max,
    startsAt: body.startsAt && !Number.isNaN(Date.parse(body.startsAt)) ? Date.parse(body.startsAt) : null,
    access: body.access === 'invitation' ? 'invitation' : 'libre',
    bestOf: [1, 3].includes(Number(body.bestOf)) ? Number(body.bestOf) : 1,
    maxMinutes: [15, 30, 45, 60, 90].includes(Number(body.maxMinutes)) ? Number(body.maxMinutes) : 30,
    reward: { champion: 300, finalist: 150, participant: 50 },
    settings,
    organizer: { key: normalize(org), name: org, secret: randomUUID() },
    status: 'inscriptions',
    participants: [],
    matches: [],
    round: 0,
    champion: null,
    standings: null,
    log: [`Tournoi créé par ${org}.`],
    createdAt: Date.now(),
  };
  tournaments.set(t.code, t);
  return t;
}

function register(t, body) {
  if (t.status !== 'inscriptions') fail('Les inscriptions sont closes.');
  const name = clean(body.name, 24);
  const key = normalize(name);
  if (!key) fail('Choisis un pseudo.');
  const players = t.teams ? [name, clean(body.partner, 24)] : [name];
  if (t.teams && !normalize(players[1])) fail('Indique le pseudo de ton coéquipier.');
  const keys = players.map(normalize);
  if (t.participants.some((p) => p.keys.some((k) => keys.includes(k)))) fail('Ce joueur est déjà inscrit.');
  const accepted = t.participants.filter((p) => p.status === 'inscrit').length;
  const status = t.access === 'invitation' && body.invite !== t.inviteSecret ? 'attente' : accepted >= t.maxParticipants ? 'attente' : 'inscrit';
  const p = { id: randomUUID().slice(0, 8), name: t.teams ? clean(body.teamName, 30) || `${players[0]} & ${players[1]}` : name, players, keys, secret: randomUUID(), status, at: Date.now() };
  t.participants.push(p);
  t.log.push(`${p.name} ${status === 'inscrit' ? 's’inscrit' : 'est en liste d’attente'}.`);
  return p;
}

/* ---------- génération des rencontres ---------- */

const active = (t) => t.participants.filter((p) => p.status === 'inscrit');
const pid = (t, id) => t.participants.find((p) => p.id === id);

function addMatch(t, m) {
  const match = { id: `m${t.matches.length + 1}`, a: null, b: null, winner: null, loser: null, status: 'attente', games: [], roomCode: null, ...m };
  t.matches.push(match);
  return match;
}

function start(t) {
  if (t.status !== 'inscriptions') fail('Le tournoi a déjà commencé.');
  const ps = active(t);
  if (ps.length < 2) fail('Il faut au moins 2 participants inscrits.');
  const seeded = ps.map((p) => p.id).sort(() => randomInt(3) - 1);
  t.status = 'en_cours';
  t.startedAt = Date.now();
  if (t.format === 'elimination') buildBracket(t, seeded, 'Tableau');
  else if (t.format === 'championnat') roundRobin(t, seeded, 'Championnat');
  else if (t.format === 'poules') {
    const groups = Math.max(2, Math.ceil(seeded.length / 4));
    t.groups = Array.from({ length: groups }, (_, g) => ({ name: `Poule ${String.fromCharCode(65 + g)}`, ids: seeded.filter((_, i) => i % groups === g) }));
    for (const g of t.groups) roundRobin(t, g.ids, g.name);
    t.phase = 'poules';
  } else if (t.format === 'double') {
    t.losses = Object.fromEntries(seeded.map((id) => [id, 0]));
    nextDoubleRound(t);
  }
  t.log.push(`▶ Le tournoi commence : ${ps.length} ${t.teams ? 'équipes' : 'participants'}, ${FORMATS[t.format].toLowerCase()}.`);
  advance(t);
}

/** Élimination directe : tableau complet à la puissance de 2 supérieure, exemptions qualifiées d'office. */
function buildBracket(t, ids, label) {
  let size = 2;
  while (size < ids.length) size *= 2;
  const rounds = Math.log2(size);
  const names = (r) => (r === rounds ? 'Finale' : r === rounds - 1 ? 'Demi-finales' : r === rounds - 2 ? 'Quarts de finale' : `Tour ${r}`);
  let prev = [];
  for (let r = 1; r <= rounds; r++) {
    const count = size / 2 ** r;
    const cur = [];
    for (let i = 0; i < count; i++) cur.push(addMatch(t, { round: r, roundName: names(r), stage: label, slot: i }));
    if (r === 1) {
      const slots = [...ids, ...Array(size - ids.length).fill(null)];
      // les exemptions affrontent un « vide » : répartis pour éviter deux vides ensemble
      const order = [];
      for (let i = 0; i < size / 2; i++) order.push([slots[i], slots[size - 1 - i]]);
      order.forEach(([a, b], i) => {
        cur[i].a = a;
        cur[i].b = b;
      });
    } else prev.forEach((m, i) => (m.next = { id: cur[Math.floor(i / 2)].id, slot: i % 2 ? 'b' : 'a' }));
    prev = cur;
  }
}

/** Championnat : méthode du cercle, chacun rencontre tous les autres une fois. */
function roundRobin(t, ids, label) {
  const list = [...ids];
  if (list.length % 2) list.push(null);
  const n = list.length;
  for (let r = 0; r < n - 1; r++) {
    for (let i = 0; i < n / 2; i++) {
      const a = list[i];
      const b = list[n - 1 - i];
      if (a && b) addMatch(t, { round: r + 1, roundName: `Journée ${r + 1}`, stage: label, a, b });
    }
    list.splice(1, 0, list.pop());
  }
}

/** Double élimination : à chaque tour, on oppose les joueurs ayant le même nombre de défaites (0 ou 1). */
function nextDoubleRound(t) {
  const alive = Object.entries(t.losses).filter(([, l]) => l < 2).map(([id]) => id);
  if (alive.length <= 1) return finishTournament(t, alive[0] ?? null);
  t.round = (t.round ?? 0) + 1;
  const pools = [alive.filter((id) => t.losses[id] === 0), alive.filter((id) => t.losses[id] === 1)];
  const leftovers = [];
  pools.forEach((pool, k) => {
    const shuffled = [...pool].sort(() => randomInt(3) - 1);
    while (shuffled.length >= 2) addMatch(t, { round: t.round, roundName: `Tour ${t.round}`, stage: k === 0 ? 'Tableau des invaincus' : 'Repêchage', a: shuffled.pop(), b: shuffled.pop() });
    leftovers.push(...shuffled);
  });
  if (leftovers.length === 2) addMatch(t, { round: t.round, roundName: `Tour ${t.round}`, stage: alive.length === 2 ? 'Grande finale' : 'Barrage', a: leftovers[0], b: leftovers[1] });
  else if (leftovers.length === 1) t.log.push(`${pid(t, leftovers[0]).name} est exempt ce tour-ci.`);
}

/* ---------- déroulement ---------- */

/** Fait avancer le tournoi : exemptions, ouverture des rencontres prêtes, phases suivantes, champion. */
function advance(t) {
  if (t.status !== 'en_cours') return;
  let moved = true;
  while (moved) {
    moved = false;
    for (const m of t.matches) {
      if (m.status !== 'attente') continue;
      // Exemption (élimination directe) : un seul adversaire et l'autre case ne sera jamais remplie
      if ((t.format === 'elimination' || m.stage === 'Tableau final') && m.round === 1 && (m.a === null) !== (m.b === null)) {
        decide(t, m, m.a ?? m.b, null, 'exemption');
        moved = true;
      } else if ((t.format === 'elimination' || m.stage === 'Tableau final') && m.round === 1 && m.a === null && m.b === null) {
        m.status = 'terminee';
        if (m.next) moved = true;
      } else if (m.a && m.b) {
        openMatch(t, m);
      }
    }
  }
  if (t.format === 'double' && t.matches.every((m) => m.status === 'terminee')) nextDoubleRound(t), advance(t);
  if ((t.format === 'championnat' || (t.format === 'poules' && t.phase === 'finale') || t.format === 'elimination') && t.matches.every((m) => m.status === 'terminee')) {
    if (t.format === 'championnat') finishTournament(t, standingsOf(t, t.matches)[0]?.id ?? null);
    else {
      const final = t.matches.filter((m) => m.stage === 'Tableau final' || t.format === 'elimination').at(-1);
      finishTournament(t, final?.winner ?? null);
    }
  }
  if (t.format === 'poules' && t.phase === 'poules' && t.matches.every((m) => m.status === 'terminee')) {
    // Les deux premiers de chaque poule se qualifient ; tableau croisé (1er A contre 2e B…)
    const quals = t.groups.map((g) => standingsOf(t, t.matches.filter((m) => m.stage === g.name)).slice(0, 2).map((s) => s.id));
    const seeds = [];
    for (let i = 0; i < quals.length; i += 2) {
      const A = quals[i];
      const B = quals[i + 1] ?? [];
      seeds.push(A[0], B[1] ?? null, B[0] ?? null, A[1]);
    }
    t.phase = 'finale';
    t.log.push(`🎯 Fin des poules : ${quals.flat().map((id) => pid(t, id)?.name).join(', ')} qualifiés.`);
    buildBracket(t, seeds.filter(Boolean), 'Tableau final');
    advance(t);
  }
}

function openMatch(t, m) {
  m.status = 'prete';
  m.openedAt = Date.now();
  createRoom(t, m);
  t.log.push(`🎮 Rencontre ouverte : ${pid(t, m.a).name} contre ${pid(t, m.b).name}.`);
}

function createRoom(t, m) {
  const A = pid(t, m.a);
  const B = pid(t, m.b);
  const room = new LudoRoom({
    name: `${t.name} · ${m.roundName}`,
    adminName: null,
    settings: { game: t.game, mode: t.teams ? 'equipes' : 'duel', options: t.settings.options, time: t.settings.time, increment: t.settings.increment, turnTime: t.settings.turnTime, teamChat: t.settings.teamChat, absence: 5 },
    meta: { tournament: { id: t.id, code: t.code, match: m.id }, locked: true, autoStart: true },
  });
  if (t.teams) {
    room.reserve(A.players[0], 0);
    room.reserve(B.players[0], 1);
    room.reserve(A.players[1], 2);
    room.reserve(B.players[1], 3);
  } else {
    room.reserve(A.players[0], 0);
    room.reserve(B.players[0], 1);
  }
  room.addLog(`🏆 Rencontre du tournoi « ${t.name} » (${m.roundName}). La partie démarre quand tout le monde est prêt.`);
  adoptRoom(room);
  ludoRooms.set(room.code, room);
  room.persist({ type: 'tournoi:ouverture' });
  m.roomCode = room.code;
}

let adoptRoom = (room) => room;
export function setRoomAdopter(fn) {
  adoptRoom = fn;
}

function decide(t, m, winner, loser, how) {
  m.winner = winner;
  m.loser = loser;
  m.status = 'terminee';
  m.how = how;
  m.finishedAt = Date.now();
  if (t.format === 'double' && loser) t.losses[loser]++;
  if (m.next) {
    const nm = t.matches.find((x) => x.id === m.next.id);
    nm[m.next.slot] = winner;
  }
  if (how !== 'exemption') t.log.push(`✅ ${pid(t, winner)?.name ?? '—'} ${how === 'forfait' ? 'gagne par forfait contre' : 'bat'} ${pid(t, loser)?.name ?? '—'}${how === 'nul' ? ' (match nul : avantage au premier tiré au sort)' : ''}.`);
}

/** Résultat d'une partie de tournoi : il vient du moteur de jeu (événement « finished » du salon). */
async function onGameFinished(room, results) {
  const meta = room.meta?.tournament;
  if (!meta) return;
  const t = [...tournaments.values()].find((x) => x.id === meta.id);
  const m = t?.matches.find((x) => x.id === meta.match);
  if (!t || !m || m.status === 'terminee') return;
  const sideOf = (key) => (pid(t, m.a).keys.includes(key) ? m.a : pid(t, m.b).keys.includes(key) ? m.b : null);
  const winnerId = results.draw ? null : sideOf(results.winners[0]);
  m.games.push({ winner: winnerId, reason: results.reason, at: Date.now() });
  const needed = Math.ceil(t.bestOf / 2);
  const wins = (id) => m.games.filter((g) => g.winner === id).length;
  const forfeit = results.forfeit ? sideOf(results.forfeit) : null;
  if (forfeit) decide(t, m, forfeit === m.a ? m.b : m.a, forfeit, 'forfait');
  else if (winnerId && wins(winnerId) >= needed) decide(t, m, winnerId, winnerId === m.a ? m.b : m.a, 'victoire');
  else if (t.format === 'championnat' || (t.format === 'poules' && t.phase === 'poules')) {
    if (results.draw && m.games.length >= t.bestOf) decide(t, m, null, null, 'nul');
    else if (m.games.length >= t.bestOf) {
      const w = wins(m.a) > wins(m.b) ? m.a : wins(m.b) > wins(m.a) ? m.b : null;
      decide(t, m, w, w ? (w === m.a ? m.b : m.a) : null, w ? 'victoire' : 'nul');
    } else replay(room, t);
  } else replay(room, t); // match nul en élimination ou manche suivante : on rejoue (camps inversés)
  advance(t);
  await save(t);
}

function replay(room, t) {
  room.restart(true);
  room.addLog(`🔁 ${t.bestOf > 1 ? 'Manche suivante' : 'Match nul : on rejoue'} — déclarez-vous prêts.`);
  room.persist({ type: 'tournoi:manche' });
  room.onChange({ type: 'tournoi:manche' });
}

function standingsOf(t, matches) {
  const table = new Map();
  const row = (id) => {
    if (!table.has(id)) table.set(id, { id, name: pid(t, id)?.name, played: 0, wins: 0, draws: 0, losses: 0, points: 0 });
    return table.get(id);
  };
  for (const m of matches) {
    if (!m.a || !m.b) continue;
    row(m.a);
    row(m.b);
    if (m.status !== 'terminee') continue;
    const A = row(m.a);
    const B = row(m.b);
    A.played++;
    B.played++;
    if (!m.winner) {
      A.draws++;
      B.draws++;
      A.points++;
      B.points++;
    } else {
      const W = row(m.winner);
      const L = row(m.winner === m.a ? m.b : m.a);
      W.wins++;
      W.points += 3;
      L.losses++;
    }
  }
  return [...table.values()].sort((x, y) => y.points - x.points || y.wins - x.wins || x.losses - y.losses || x.name.localeCompare(y.name));
}

function finishTournament(t, championId) {
  if (t.status !== 'en_cours') return;
  t.status = 'termine';
  t.finishedAt = Date.now();
  t.champion = championId;
  // Classement final
  const all = active(t).map((p) => p.id);
  let order;
  if (t.format === 'championnat') order = standingsOf(t, t.matches).map((s) => s.id);
  else {
    const lastLoss = (id) => Math.max(0, ...t.matches.filter((m) => m.loser === id).map((m) => m.finishedAt ?? 0));
    const winsOf = (id) => t.matches.filter((m) => m.winner === id && m.how !== 'exemption').length;
    order = [...all].sort((a, b) => (a === championId ? -1 : b === championId ? 1 : lastLoss(b) - lastLoss(a) || winsOf(b) - winsOf(a)));
  }
  t.standings = order.map((id, i) => ({ rank: i + 1, id, name: pid(t, id)?.name, wins: t.matches.filter((m) => m.winner === id && m.how !== 'exemption').length }));
  const champion = pid(t, championId);
  t.log.push(champion ? `🏆 ${champion.name} remporte le tournoi !` : 'Tournoi terminé.');
  // Historique commun + récompenses (XP, badge, titre)
  const players = [];
  for (const s of t.standings) {
    const p = pid(t, s.id);
    for (const name of p.players) players.push({ key: normalize(name), name, team: t.teams ? p.name : null, role: null, rank: s.rank, result: s.rank === 1 ? 'win' : 'loss', points: s.rank === 1 ? 10 : s.rank === 2 ? 5 : 1, alive: null, stats: { wins: s.wins, tournament: t.code } });
  }
  recordMatch({ id: t.id, game: 'tournoi', roomCode: t.code, roomName: t.name, adminName: t.organizer.name, startedAt: new Date(t.startedAt), status: 'finished', winnerLabel: champion?.name ?? null, details: { game: t.game, format: t.format, teams: t.teams, participants: all.length, standings: t.standings }, players });
  for (const s of t.standings) {
    const p = pid(t, s.id);
    const xp = s.rank === 1 ? t.reward.champion : s.rank === 2 ? t.reward.finalist : t.reward.participant;
    for (const name of p.players) {
      db.write(`INSERT INTO rewards (name_key, source, xp, coins, badge, title) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`, [normalize(name), `tournoi:${t.code}`, xp, s.rank === 1 ? 50 : 10, s.rank === 1 ? 'champion_tournoi' : null, s.rank === 1 ? `Champion · ${t.name}` : null]);
    }
  }
}

function forfeit(t, matchId, loserId) {
  const m = t.matches.find((x) => x.id === matchId);
  if (!m || m.status === 'terminee' || !m.a || !m.b) fail('Rencontre introuvable ou déjà jouée.');
  if (![m.a, m.b].includes(loserId)) fail('Ce participant ne joue pas cette rencontre.');
  decide(t, m, loserId === m.a ? m.b : m.a, loserId, 'forfait');
  const room = m.roomCode && ludoRooms.get(m.roomCode);
  if (room && room.phase !== 'finished') {
    room.meta.tournament = null; // la salle n'enverra plus de résultat
    room.addLog('🏳️ Rencontre décidée par forfait par l’organisateur.');
    room.onChange({ type: 'tournoi:forfait' });
  }
  advance(t);
}

/** Toutes les 30 s : départ à l'heure prévue, forfaits pour absence. */
export function sweepTournaments(now = Date.now()) {
  for (const t of tournaments.values()) {
    let changed = false;
    if (t.status === 'inscriptions' && t.startsAt && now >= t.startsAt && active(t).length >= 2) {
      try {
        start(t);
        changed = true;
      } catch {
        /* rien */
      }
    }
    if (t.status === 'en_cours') {
      for (const m of t.matches) {
        if (m.status !== 'prete' || now - (m.openedAt ?? now) < NO_SHOW_MS) continue;
        const room = ludoRooms.get(m.roomCode);
        if (!room || room.phase !== 'lobby') continue;
        const present = (id) => pid(t, id).keys.some((k) => (room.members.get(k)?.lastSeen ?? 0) > m.openedAt && room.online(room.members.get(k)));
        const pa = present(m.a);
        const pb = present(m.b);
        if (pa !== pb) {
          forfeit(t, m.id, pa ? m.b : m.a);
          t.log.push('⌛ Forfait automatique : adversaire absent 10 minutes après l’ouverture de la rencontre.');
          changed = true;
        }
      }
    }
    if (changed) save(t);
  }
}

/* ---------- vues ---------- */

export function publicView(t) {
  return {
    id: t.id,
    code: t.code,
    name: t.name,
    description: t.description,
    game: t.game,
    gameLabel: LUDO_ENGINES[t.game]?.label,
    teams: t.teams,
    format: t.format,
    formatLabel: FORMATS[t.format],
    maxParticipants: t.maxParticipants,
    startsAt: t.startsAt,
    access: t.access,
    bestOf: t.bestOf,
    maxMinutes: t.maxMinutes,
    reward: t.reward,
    organizer: t.organizer.name,
    status: t.status,
    participants: t.participants.map((p) => ({ id: p.id, name: p.name, players: p.players, status: p.status })),
    matches: t.matches.map((m) => ({ id: m.id, round: m.round, roundName: m.roundName, stage: m.stage, a: m.a, b: m.b, winner: m.winner, status: m.status, how: m.how ?? null, roomCode: m.roomCode, games: m.games })),
    groups: t.groups ?? null,
    standings: t.standings ?? (t.format === 'championnat' ? standingsOf(t, t.matches) : null),
    groupStandings: t.groups ? t.groups.map((g) => ({ name: g.name, rows: standingsOf(t, t.matches.filter((m) => m.stage === g.name)) })) : null,
    champion: t.champion,
    losses: t.losses ?? null,
    rematch: t.rematch ?? null,
    log: t.log.slice(-30),
    updatedAt: t.updatedAt,
  };
}

/* ---------- API ---------- */

const wrap = (fn) => (req, res) =>
  Promise.resolve()
    .then(() => fn(req, res))
    .catch((err) => {
    if (err instanceof GameError) res.status(400).json({ error: err.message });
    else {
      console.error('[tournois]', err);
      res.status(500).json({ error: 'Erreur serveur.' });
    }
  });
const find = (code) => {
  const t = tournaments.get(String(code ?? '').toUpperCase());
  if (!t) fail('Tournoi introuvable.');
  return t;
};
const asOrganizer = (t, secret) => {
  if (secret !== t.organizer.secret) fail('Action réservée à l’organisateur.');
};

router.get(
  '/tournois',
  wrap((req, res) => {
    const me = normalize(req.query.name);
    const list = [...tournaments.values()]
      .filter((t) => t.access === 'libre' || (me && (t.organizer.key === me || t.participants.some((p) => p.keys.includes(me)))))
      .sort((a, b) => ({ en_cours: 0, inscriptions: 1, termine: 2 })[a.status] - ({ en_cours: 0, inscriptions: 1, termine: 2 })[b.status] || (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
      .slice(0, 60)
      .map((t) => ({ code: t.code, name: t.name, game: t.game, format: t.format, formatLabel: FORMATS[t.format], status: t.status, teams: t.teams, startsAt: t.startsAt, organizer: t.organizer.name, count: active(t).length, max: t.maxParticipants, access: t.access, champion: pid(t, t.champion)?.name ?? null, mine: Boolean(me && (t.organizer.key === me || t.participants.some((p) => p.keys.includes(me)))) }));
    res.json({ tournaments: list });
  }),
);

router.get(
  '/tournois/palmares',
  wrap((_req, res) => {
    const table = new Map();
    for (const t of tournaments.values()) {
      if (t.status !== 'termine' || !t.standings) continue;
      for (const s of t.standings.slice(0, 2)) {
        for (const name of pid(t, s.id).players) {
          const k = normalize(name);
          const r = table.get(k) ?? { key: k, name, titles: 0, finals: 0, games: new Set() };
          if (s.rank === 1) r.titles++;
          else r.finals++;
          r.games.add(t.game);
          table.set(k, r);
        }
      }
    }
    res.json({ players: [...table.values()].map((r) => ({ ...r, games: [...r.games] })).sort((a, b) => b.titles - a.titles || b.finals - a.finals).slice(0, 30) });
  }),
);

router.post(
  '/tournois',
  express.json(),
  wrap(async (req, res) => {
    req.body = { ...(req.body ?? {}), organizer: await playName(req.user, req.body?.organizer) };
    const t = createTournament(req.body);
    t.inviteSecret = randomUUID().slice(0, 8);
    if (req.body?.join !== false) {
      const p = register(t, { name: req.body.organizer, partner: req.body.partner, teamName: req.body.teamName, invite: t.inviteSecret });
      await save(t);
      return res.json({ code: t.code, organizerSecret: t.organizer.secret, invite: t.inviteSecret, secret: p.secret, participantId: p.id });
    }
    await save(t);
    res.json({ code: t.code, organizerSecret: t.organizer.secret, invite: t.inviteSecret });
  }),
);

router.get(
  '/tournois/:code',
  wrap((req, res) => {
    const t = find(req.params.code);
    const org = req.query.org && req.query.org === t.organizer.secret;
    res.json({ tournament: publicView(t), organizer: org ? { invite: t.inviteSecret } : null });
  }),
);

router.post(
  '/tournois/:code/inscription',
  express.json(),
  wrap(async (req, res) => {
    const t = find(req.params.code);
    const p = register(t, { ...(req.body ?? {}), name: await playName(req.user, req.body?.name) });
    await save(t);
    res.json({ secret: p.secret, participantId: p.id, status: p.status });
  }),
);

/** Billet d'entrée : le jeton du salon de SA rencontre (ou de la revanche), sur présentation du secret de participant. */
router.post(
  '/tournois/:code/billet',
  express.json(),
  wrap(async (req, res) => {
    const t = find(req.params.code);
    const p = t.participants.find((x) => x.secret === req.body?.secret);
    if (!p) fail('Billet invalide : inscris-toi depuis ce navigateur.');
    const m = t.matches.find((x) => (x.a === p.id || x.b === p.id) && (x.status === 'prete' || x.status === 'en_cours') && x.roomCode);
    const code = req.body?.rematch && t.rematch ? t.rematch.roomCode : m?.roomCode;
    const room = code && (await ensureRoom(code));
    if (!room) fail('Pas de rencontre ouverte pour toi pour l’instant.');
    const who = normalize(req.body?.player) && p.keys.includes(normalize(req.body.player)) ? normalize(req.body.player) : p.keys[0];
    const member = room.members.get(who);
    if (!member) fail('Place introuvable dans ce salon.');
    res.json({ room: room.code, token: member.token });
  }),
);

router.post(
  '/tournois/:code/organisateur',
  express.json(),
  wrap(async (req, res) => {
    const t = find(req.params.code);
    const b = req.body ?? {};
    asOrganizer(t, b.secret);
    switch (b.action) {
      case 'start':
        start(t);
        break;
      case 'accept': {
        const p = t.participants.find((x) => x.id === b.id);
        if (!p || t.status !== 'inscriptions') fail('Inscription introuvable.');
        if (active(t).length >= t.maxParticipants) fail('Le tournoi est complet.');
        p.status = 'inscrit';
        t.log.push(`${p.name} est accepté.`);
        break;
      }
      case 'remove': {
        if (t.status !== 'inscriptions') fail('Le tournoi a commencé : utilise le forfait.');
        t.participants = t.participants.filter((x) => x.id !== b.id);
        break;
      }
      case 'replace': {
        // Remplacement d'un participant AVANT le départ
        if (t.status !== 'inscriptions') fail('Remplacement possible seulement avant le départ.');
        const p = t.participants.find((x) => x.id === b.id);
        const name = clean(b.name, 24);
        if (!p || !normalize(name)) fail('Remplaçant invalide.');
        if (t.participants.some((x) => x !== p && x.keys.includes(normalize(name)))) fail('Ce joueur est déjà inscrit.');
        const old = p.name;
        p.players = t.teams ? [name, p.players[1]] : [name];
        p.keys = p.players.map(normalize);
        if (!t.teams) p.name = name;
        p.secret = randomUUID();
        t.log.push(`🔄 ${old} est remplacé par ${name}.`);
        await save(t);
        return res.json({ ok: true, secret: p.secret });
      }
      case 'forfeit':
        forfeit(t, b.match, b.loser);
        break;
      case 'cancel':
        t.status = 'annule';
        t.log.push('Tournoi annulé par l’organisateur.');
        break;
      case 'rematch': {
        if (t.status !== 'termine') fail('La revanche se joue après la finale.');
        const final = t.matches.filter((m) => m.winner && m.loser).at(-1);
        if (!final) fail('Pas de finale.');
        const room = new LudoRoom({ name: `Revanche · ${t.name}`, adminName: null, settings: { game: t.game, mode: t.teams ? 'equipes' : 'duel', options: t.settings.options, time: t.settings.time, increment: t.settings.increment, turnTime: t.settings.turnTime }, meta: { locked: true, autoStart: true } });
        const W = pid(t, final.winner);
        const L = pid(t, final.loser);
        if (t.teams) [W.players[0], L.players[0], W.players[1], L.players[1]].forEach((n, i) => room.reserve(n, i));
        else [W.players[0], L.players[0]].forEach((n, i) => room.reserve(n, i));
        adoptRoom(room);
        ludoRooms.set(room.code, room);
        await room.persist({ type: 'tournoi:revanche' });
        t.rematch = { roomCode: room.code };
        t.log.push('🔁 Revanche entre finalistes ouverte !');
        break;
      }
      default:
        fail('Action inconnue.');
    }
    await save(t);
    res.json({ ok: true });
  }),
);

ludoBus.on('finished', (room, results) => {
  onGameFinished(room, results).catch((err) => console.error('[tournois] résultat', err));
});
// Quand une partie démarre, la rencontre passe « en cours »
ludoBus.on('started', (room) => {
  const meta = room.meta?.tournament;
  const t = meta && [...tournaments.values()].find((x) => x.id === meta.id);
  const m = t?.matches.find((x) => x.id === meta.match);
  if (m && m.status === 'prete') {
    m.status = 'en_cours';
    save(t);
  }
});
setInterval(() => sweepTournaments(), 30_000).unref();
