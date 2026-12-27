import express from 'express';
import * as db from './db.js';
import { normalize } from './game.js';
import { LUDO_GAMES, SOLO_GAMES, winStreaks } from './matches.js';
import { streaksOf } from './solo.js';
import { rewardsOf } from './ludo/parcours.js';

/*
 * PROGRESSION — XP de profil, niveaux, succès et statistiques personnelles.
 *
 * Deux systèmes distincts :
 *  - les points de partie (propres à chaque jeu, servent aux classements par jeu) ;
 *  - l'XP de profil (progression générale sur toute la plateforme) :
 *      20 XP par partie terminée + 30 XP par victoire
 *      + jeux en solo : le score normalisé (0–100) de la partie
 *      + jeux de société : 5 XP par point gagné.
 *  Niveau n atteint à 50 × n × (n − 1) XP : 100 XP pour le niveau 2, 300 pour le 3, 600 pour le 4…
 */

export const levelOf = (xp) => {
  let n = 1;
  while (50 * (n + 1) * n <= xp) n++;
  return { level: n, from: 50 * n * (n - 1), to: 50 * (n + 1) * n };
};

const winsAt = (g) => (s) => s.byGame[g]?.wins ?? 0;
const BADGES = [
  { key: 'premiers_pas', icon: '👣', label: 'Premiers pas', desc: 'Terminer une première partie', target: 1, of: (s) => s.played },
  { key: 'dix_victoires', icon: '🥇', label: 'Dix victoires', desc: 'Gagner 10 parties', target: 10, of: (s) => s.wins },
  { key: 'cinquante_parties', icon: '🎮', label: 'Habitué', desc: 'Terminer 50 parties', target: 50, of: (s) => s.played },
  { key: 'cent_parties', icon: '💯', label: 'Centurion', desc: 'Terminer 100 parties', target: 100, of: (s) => s.played },
  { key: 'serie_cinq', icon: '🌟', label: 'Imbattable', desc: 'Gagner 5 parties d’affilée', target: 5, of: (s) => s.bestStreak },
  { key: 'maitre_scrabble', icon: '🔠', label: 'Maître du Scrabble', desc: 'Gagner 10 parties de Scrabble', target: 10, of: winsAt('scrabble') },
  { key: 'champion_p4', icon: '🔴', label: 'Champion de Puissance 4', desc: 'Gagner 10 parties de Puissance 4', target: 10, of: winsAt('puissance4') },
  { key: 'stratege_dames', icon: '⚪', label: 'Stratège des dames', desc: 'Gagner 10 parties de dames', target: 10, of: winsAt('dames') },
  { key: 'esprit_vif', icon: '⚡', label: 'Esprit vif', desc: 'Trouver 10 mots mystères', target: 10, of: (s) => s.mysteryWins },
  { key: 'fidele', icon: '📅', label: 'Fidèle', desc: 'Jouer le mot du jour 7 jours de suite', target: 7, of: (s) => s.daily.playBest },
  { key: 'en_feu', icon: '🔥', label: 'En feu', desc: 'Trouver le mot du jour 5 jours d’affilée', target: 5, of: (s) => s.daily.best },
  { key: 'lexicographe', icon: '📖', label: 'Lexicographe', desc: 'Trouver 50 mots au pendu', target: 50, of: (s) => s.hangmanWins },
  { key: 'sans_faute', icon: '🎯', label: 'Sans faute', desc: 'Gagner une partie de pendu sans erreur', target: 1, of: (s) => s.hangmanPerfect },
  { key: 'memoire_or', icon: '🧠', label: 'Mémoire d’or', desc: 'Terminer 10 grilles expert', target: 10, of: (s) => s.memoryExpert },
  { key: 'bluffeur', icon: '⚔️', label: 'Fin limier', desc: 'Réussir 5 contestations au Mot sous Pression', target: 5, of: (s) => s.challengesWon },
  { key: 'sociable', icon: '🎲', label: 'Sociable', desc: 'Jouer 10 parties de jeux de société', target: 10, of: (s) => s.social },
  { key: 'ludophile', icon: '🧩', label: 'Ludophile', desc: 'Jouer à 8 jeux différents de la ludothèque', target: 8, of: (s) => LUDO.filter((g) => s.byGame[g]).length },
  { key: 'champion_tournoi', icon: '🏆', label: 'Champion', desc: 'Remporter un tournoi', target: 1, of: (s) => s.rewardBadges.filter((b) => b === 'champion_tournoi').length },
  { key: 'roi_soiree', icon: '🎉', label: 'Roi de la soirée', desc: 'Finir premier d’une soirée jeux', target: 1, of: (s) => s.rewardBadges.filter((b) => b === 'roi_soiree').length },
  { key: 'explorateur', icon: '🗺️', label: 'Explorateur', desc: 'Terminer 3 parcours', target: 3, of: (s) => s.journeys },
];
const LUDO = LUDO_GAMES;

export const router = express.Router();

router.get('/players/:name/progress', async (req, res) => {
  try {
    const key = normalize(req.params.name);
    const hidden = await db.query(
      `SELECT 1 FROM users u WHERE u.name_key = $1 AND u.kind = 'member' AND u.privacy <> 'public' AND u.id IS DISTINCT FROM $2
          AND (u.privacy = 'prive' OR NOT EXISTS (SELECT 1 FROM friendships f WHERE f.user_a = LEAST(u.id, $2) AND f.user_b = GREATEST(u.id, $2) AND f.status = 'accepted'))`,
      [key, req.user?.id ?? null],
    );
    if (hidden.rows.length && req.user?.role !== 'admin') return res.status(403).json({ error: 'Ce joueur garde ses statistiques privées.' });
    const { rows } = await db.query(
      `SELECT m.game, m.details, p.result, p.points, p.stats
         FROM match_players p JOIN matches m ON m.id = p.match_id
        WHERE p.name_key = $1 AND m.status = 'finished'
        ORDER BY m.finished_at DESC LIMIT 5000`,
      [key],
    );
    const s = { played: rows.length, wins: 0, xp: 0, mysteryWins: 0, hangmanWins: 0, hangmanPerfect: 0, memoryExpert: 0, challengesWon: 0, social: 0, byGame: {} };
    const dailyDays = [];
    for (const r of rows) {
      const solo = SOLO_GAMES.includes(r.game);
      const won = r.result === 'win';
      if (won) s.wins++;
      s.xp += 20 + (won ? 30 : 0) + (solo ? Number(r.points) || 0 : 5 * (Number(r.points) || 0));
      const g = (s.byGame[r.game] ??= { played: 0, wins: 0, best: 0 });
      g.played++;
      if (won) g.wins++;
      g.best = Math.max(g.best, Number(r.stats?.score ?? r.points) || 0);
      if (!solo) s.social++;
      if (r.game === 'motmystere' && won) s.mysteryWins++;
      if (r.game === 'motmystere' && r.details?.daily) dailyDays.push({ date: r.details.daily, won });
      if (r.game === 'pendu' && won) {
        s.hangmanWins++;
        if (Number(r.stats?.errors) === 0) s.hangmanPerfect = 1;
      }
      if (r.game === 'memoire' && won && r.stats?.level === 'expert') s.memoryExpert++;
      if (r.game === 'pression') s.challengesWon += Number(r.stats?.challengesWon) || 0;
    }
    s.daily = streaksOf(dailyDays);
    s.bestStreak = winStreaks(rows.map((r) => r.result)).best;
    // Récompenses des parcours, tournois et soirées
    const rw = db.enabled ? await rewardsOf(key) : { xp: 0, coins: 0, list: [] };
    s.xp += rw.xp;
    const lv = levelOf(s.xp);
    res.json({
      database: db.enabled,
      key,
      xp: s.xp,
      ...lv,
      played: s.played,
      wins: s.wins,
      winRate: s.played ? Math.round((100 * s.wins) / s.played) : 0,
      daily: s.daily,
      byGame: s.byGame,
      coins: rw.coins,
      titles: rw.list.filter((r) => r.title).map((r) => ({ title: r.title, source: r.source, at: r.at })),
      rewards: rw.list.slice(0, 20),
      badges: BADGES.map((b) => {
        s.rewardBadges = rw.list.map((r) => r.badge).filter(Boolean);
        s.journeys = rw.list.filter((r) => r.source.startsWith('parcours:')).length;
        const v = b.of(s);
        return { key: b.key, icon: b.icon, label: b.label, desc: b.desc, target: b.target, progress: Math.min(v, b.target), got: v >= b.target };
      }),
    });
  } catch (err) {
    console.error('[progression]', err);
    res.status(500).json({ error: 'Erreur en lisant la base.' });
  }
});
