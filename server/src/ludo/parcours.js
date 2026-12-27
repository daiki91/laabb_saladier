import express from 'express';
import * as db from '../db.js';
import { playName } from '../identity.js';
import { GameError, normalize } from '../game.js';

/*
 * PARCOURS DE JEUX — une suite d'épreuves avec des objectifs, une récompense finale (XP, pièces, badge, titre).
 * Types : découverte, expert, duo (avec un ami : les épreuves se réussissent ENSEMBLE, dans la même partie),
 * compétitif (classement au temps), thématiques.
 * La progression est vérifiée par le serveur à partir de l'historique des parties (rien n'est déclaré par le joueur)
 * et sauvegardée dans `journey_progress` : on peut reprendre un parcours à tout moment.
 *
 * Une épreuve : { game?, mode?, win?, stat?, min?, sum?, together?, coop?, any? }
 *   win      : gagner la partie          stat + min : une partie où la statistique atteint `min`
 *   sum      : cumul de la statistique   together   : (duo) le partenaire était dans la même partie et dans la même équipe
 */
export const JOURNEYS = [
  {
    key: 'maitre',
    type: 'decouverte',
    title: 'Maître des jeux',
    icon: '🗺️',
    desc: 'Découvre six jeux de la ludothèque.',
    reward: { xp: 500, coins: 100, badge: 'maitre_jeux', title: 'Maître des jeux' },
    steps: [
      { key: 'ludo', title: 'Découverte du Ludo', desc: 'Gagner une partie de Ludo.', check: { game: 'chevaux', win: true } },
      { key: 'vocab', title: 'Défi de vocabulaire', desc: 'Obtenir au moins 100 points au Scrabble.', check: { game: 'scrabble', stat: 'score', min: 100 } },
      { key: 'stratege', title: 'Stratège', desc: 'Remporter une partie de Backgammon.', check: { game: 'backgammon', win: true } },
      { key: 'quiz', title: 'Défi de culture', desc: 'Réussir un quiz avec au moins 80 % de bonnes réponses.', check: { game: 'quiz', stat: 'accuracy', min: 80 } },
      { key: 'crea', title: 'Créativité', desc: 'Faire deviner 5 mots en dessinant.', check: { game: 'dessin', stat: 'drawnFound', sum: 5 } },
      { key: 'champion', title: 'Champion final', desc: 'Gagner un duel contre un autre joueur.', check: { mode: 'duel', win: true } },
    ],
  },
  {
    key: 'strateges',
    type: 'expert',
    title: 'Défi des stratèges',
    icon: '♟️',
    desc: 'Pour les joueurs qui maîtrisent les règles et les stratégies.',
    reward: { xp: 800, coins: 200, badge: 'grand_stratege', title: 'Grand stratège' },
    steps: [
      { key: 'echecs3', title: 'Trois mats', desc: 'Gagner 3 parties d’échecs.', check: { game: 'echecs', win: true, sum: 3 } },
      { key: 'dames', title: 'Dame volante', desc: 'Gagner une partie de dames internationales.', check: { game: 'dames', win: true, option: ['variant', 'internationale'] } },
      { key: 'bg5', title: 'Match long', desc: 'Gagner un match de backgammon en 5 points ou plus.', check: { game: 'backgammon', win: true, optionMin: ['match', 5] } },
      { key: 'rummi', title: 'Tacticien des tuiles', desc: 'Gagner une partie de Rummikub.', check: { game: 'rummikub', win: true } },
      { key: 'survie', title: 'Survivant', desc: 'Gagner un quiz en mode survie.', check: { game: 'quiz', win: true, option: ['format', 'survie'] } },
    ],
  },
  {
    key: 'duo',
    type: 'duo',
    title: 'Parcours duo',
    icon: '🤝',
    desc: 'Deux amis avancent ensemble : chaque épreuve se réussit dans la même partie, dans la même équipe.',
    reward: { xp: 600, coins: 150, badge: 'duo_de_choc', title: 'Duo de choc' },
    steps: [
      { key: 'ludo2', title: 'Écurie commune', desc: 'Gagner ensemble une partie de Ludo en 2 contre 2.', check: { game: 'chevaux', win: true, together: true } },
      { key: 'quiz2', title: 'Têtes bien faites', desc: 'Gagner ensemble un quiz en équipes.', check: { game: 'quiz', win: true, together: true } },
      { key: 'dessin2', title: 'Télépathie', desc: 'Jouer ensemble à Dessiner et deviner et faire deviner 3 mots chacun au total.', check: { game: 'dessin', stat: 'drawnFound', sum: 3, together: true } },
      { key: 'consult', title: 'Consultation', desc: 'Gagner ensemble une partie d’échecs ou de dames en 2 contre 2.', check: { games: ['echecs', 'dames'], win: true, together: true } },
      { key: 'coop', title: 'Coopération', desc: 'Réussir ensemble un défi Pendu ou Mémoire en coopération.', check: { game: 'defi', win: true, together: true, coop: true } },
    ],
  },
  {
    key: 'sprint',
    type: 'competitif',
    title: 'Sprint des cartes',
    icon: '⏱️',
    desc: 'Les mêmes étapes pour tous : classement selon le temps mis pour tout réussir.',
    reward: { xp: 400, coins: 80, badge: 'sprinteur', title: 'As du sprint' },
    steps: [
      { key: 'couleurs', title: 'Dernière carte', desc: 'Gagner une partie de Couleurs (type UNO).', check: { game: 'couleurs', win: true } },
      { key: 'rami', title: 'Combinaisons', desc: 'Gagner une partie de Rami.', check: { game: 'rami', win: true } },
      { key: 'rummikub', title: 'Chevalet vide', desc: 'Gagner une partie de Rummikub.', check: { game: 'rummikub', win: true } },
      { key: 'dominos', title: 'Le double-six', desc: 'Gagner une partie de dominos.', check: { game: 'dominos', win: true } },
    ],
  },
  {
    key: 'vocabulaire',
    type: 'thematique',
    title: 'Champion du vocabulaire',
    icon: '🔤',
    desc: 'Mots, lettres et dictionnaire.',
    reward: { xp: 450, coins: 90, badge: 'plume_or', title: 'Plume d’or' },
    steps: [
      { key: 'scrabble150', title: 'Joli coup', desc: 'Marquer au moins 150 points dans une partie de Scrabble.', check: { game: 'scrabble', stat: 'score', min: 150 } },
      { key: 'mystere', title: 'Mot mystère', desc: 'Trouver 3 mots mystères.', check: { game: 'motmystere', win: true, sum: 3 } },
      { key: 'pendu', title: 'Sauvé !', desc: 'Gagner une partie de Pendu.', check: { game: 'pendu', win: true } },
      { key: 'pression', title: 'Sous pression', desc: 'Gagner une partie du Mot sous Pression.', check: { game: 'pression', win: true } },
    ],
  },
  {
    key: 'cartes',
    type: 'thematique',
    title: 'Soirée des jeux de cartes',
    icon: '🃏',
    desc: 'Joue à tous les jeux de cartes et de tuiles.',
    reward: { xp: 300, coins: 60, badge: 'croupier', title: 'Croupier' },
    steps: [
      { key: 'c1', title: 'Couleurs', desc: 'Terminer une partie de Couleurs (type UNO).', check: { game: 'couleurs' } },
      { key: 'c2', title: 'Rami', desc: 'Terminer une partie de Rami.', check: { game: 'rami' } },
      { key: 'c3', title: 'Rummikub', desc: 'Terminer une partie de Rummikub.', check: { game: 'rummikub' } },
      { key: 'c4', title: 'Dominos', desc: 'Terminer une partie de dominos.', check: { game: 'dominos' } },
    ],
  },
  {
    key: 'culture',
    type: 'thematique',
    title: 'Défi culture générale',
    icon: '🧠',
    desc: 'Le quiz sous toutes ses formes.',
    reward: { xp: 350, coins: 70, badge: 'encyclopedie', title: 'Encyclopédie vivante' },
    steps: [
      { key: 'q1', title: 'Premier quiz', desc: 'Terminer un quiz en duel.', check: { game: 'quiz' } },
      { key: 'q80', title: 'Sans faute ou presque', desc: 'Réussir un quiz avec 80 % de bonnes réponses.', check: { game: 'quiz', stat: 'accuracy', min: 80 } },
      { key: 'q3', title: 'Série de victoires', desc: 'Gagner 3 quiz.', check: { game: 'quiz', win: true, sum: 3 } },
    ],
  },
  {
    key: 'afrique',
    type: 'thematique',
    title: 'Spécial jeux africains',
    icon: '🌍',
    desc: 'Les jeux et la culture qu’on aime au Sénégal et en Afrique.',
    reward: { xp: 400, coins: 80, badge: 'teranga', title: 'Esprit Teranga' },
    steps: [
      { key: 'quizafr', title: 'Connais ton continent', desc: 'Réussir un quiz « Afrique et Sénégal » à 80 %.', check: { game: 'quiz', stat: 'accuracy', min: 80, option: ['category', 'afrique'] } },
      { key: 'dominos', title: 'La table du quartier', desc: 'Gagner une partie de dominos.', check: { game: 'dominos', win: true } },
      { key: 'dames', title: 'Le damier', desc: 'Gagner une partie de dames.', check: { game: 'dames', win: true } },
      { key: 'saladier', title: 'L’esprit COMLAAB', desc: 'Terminer une partie de Saladier.', check: { game: 'saladier' } },
    ],
  },
];

export const TYPES = { decouverte: 'Découverte', expert: 'Expert', duo: 'Duo', competitif: 'Compétitif', thematique: 'Thématique' };

/** Recalcule la progression à partir de l'historique (depuis le début du parcours) et la sauvegarde. */
export async function evaluate(nameKey, journeyKey) {
  const j = JOURNEYS.find((x) => x.key === journeyKey);
  const { rows: pr } = await db.query(`SELECT * FROM journey_progress WHERE name_key = $1 AND journey = $2`, [nameKey, journeyKey]);
  const row = pr[0];
  if (!j || !row) return null;
  const steps = row.steps ?? {};
  if (!row.completed_at) {
    const { rows } = await db.query(
      `SELECT m.id, m.game, m.details, m.finished_at AS at, p.result, p.stats, p.team,
              (SELECT array_agg(p2.name_key || '|' || COALESCE(p2.team, '')) FROM match_players p2 WHERE p2.match_id = m.id) AS everyone
         FROM match_players p JOIN matches m ON m.id = p.match_id
        WHERE p.name_key = $1 AND m.status = 'finished' AND m.finished_at >= $2
        ORDER BY m.finished_at`,
      [nameKey, row.started_at],
    );
    for (const step of j.steps) {
      if (steps[step.key]) continue;
      const c = step.check;
      let total = 0;
      for (const r of rows) {
        const games = c.games ?? (c.game ? [c.game] : null);
        if (games && !games.includes(r.game)) continue;
        if (c.mode && r.details?.mode !== c.mode) continue;
        if (c.mode === 'duel' && r.details?.ranked === false) continue;
        if (c.win && r.result !== 'win') continue;
        if (c.coop && r.details?.mode !== 'coop') continue;
        if (c.option && String(r.details?.options?.[c.option[0]] ?? r.details?.[c.option[0]]) !== String(c.option[1])) continue;
        if (c.optionMin && Number(r.details?.options?.[c.optionMin[0]] ?? r.details?.[c.optionMin[0]] ?? 0) < c.optionMin[1]) continue;
        if (c.together) {
          const mates = (r.everyone ?? []).map((x) => x.split('|'));
          if (!row.partner_key || !mates.some(([k, team]) => k === row.partner_key && team === (r.team ?? ''))) continue;
        }
        const v = c.stat ? Number(r.stats?.[c.stat] ?? 0) : 1;
        if (c.sum) {
          total += c.stat ? v : 1;
          if (total >= c.sum) {
            steps[step.key] = { at: r.at, match: r.id };
            break;
          }
        } else if (!c.stat || v >= c.min) {
          steps[step.key] = { at: r.at, match: r.id };
          break;
        }
      }
      if (c.sum && !steps[step.key]) steps[step.key + ':progress'] = { value: total, target: c.sum };
    }
    const done = j.steps.every((s) => steps[s.key]);
    await db.query(`UPDATE journey_progress SET steps = $3, completed_at = CASE WHEN $4 THEN now() ELSE completed_at END WHERE name_key = $1 AND journey = $2`, [nameKey, journeyKey, JSON.stringify(steps), done]);
    if (done) {
      await db.query(`INSERT INTO rewards (name_key, source, xp, coins, badge, title) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`, [nameKey, `parcours:${j.key}`, j.reward.xp, j.reward.coins, j.reward.badge, j.reward.title]);
      row.completed_at = new Date();
    }
  }
  return {
    key: j.key,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    partner: row.partner_key,
    steps: j.steps.map((s) => ({ key: s.key, done: Boolean(steps[s.key]), at: steps[s.key]?.at ?? null, progress: steps[`${s.key}:progress`] ?? null })),
  };
}

const wrap = (fn) => (req, res) =>
  Promise.resolve()
    .then(() => fn(req, res))
    .catch((err) => {
    if (err instanceof GameError) res.status(400).json({ error: err.message });
    else {
      console.error('[parcours]', err);
      res.status(500).json({ error: 'Erreur serveur.' });
    }
  });

export const router = express.Router();

router.get(
  '/parcours',
  wrap(async (req, res) => {
    const key = normalize(req.query.name);
    const mine = {};
    if (key && db.enabled) {
      const { rows } = await db.query(`SELECT journey FROM journey_progress WHERE name_key = $1`, [key]);
      for (const r of rows) mine[r.journey] = await evaluate(key, r.journey);
    }
    res.json({ database: db.enabled, types: TYPES, journeys: JOURNEYS.map((j) => ({ ...j, steps: j.steps.map(({ check, ...s }) => s), progress: mine[j.key] ?? null })) });
  }),
);

router.post(
  '/parcours/:key/start',
  express.json(),
  wrap(async (req, res) => {
    if (!db.enabled) throw new GameError('La base de données est nécessaire pour sauvegarder les parcours.');
    const j = JOURNEYS.find((x) => x.key === req.params.key);
    const name = String(await playName(req.user, req.body?.name)).slice(0, 24);
    const key = normalize(name);
    if (!j || !key) throw new GameError('Parcours ou pseudo invalide.');
    let partner = null;
    if (j.type === 'duo') {
      partner = normalize(req.body?.partner);
      if (!partner || partner === key) throw new GameError('Indique le pseudo de ton binôme.');
    }
    await db.query(
      `INSERT INTO journey_progress (name_key, journey, display_name, partner_key) VALUES ($1, $2, $3, $4)
       ON CONFLICT (name_key, journey) DO NOTHING`,
      [key, j.key, name, partner],
    );
    // Parcours duo : le binôme est inscrit en même temps, avec la même date de départ
    if (partner) await db.query(`INSERT INTO journey_progress (name_key, journey, display_name, partner_key) VALUES ($1, $2, $3, $4) ON CONFLICT (name_key, journey) DO NOTHING`, [partner, j.key, String(req.body?.partner).trim().slice(0, 24), key]);
    res.json({ progress: await evaluate(key, j.key) });
  }),
);

router.post(
  '/parcours/:key/restart',
  express.json(),
  wrap(async (req, res) => {
    const key = normalize(await playName(req.user, req.body?.name));
    await db.query(`UPDATE journey_progress SET steps = '{}', completed_at = NULL, started_at = now() WHERE name_key = $1 AND journey = $2 AND completed_at IS NOT NULL`, [key, req.params.key]);
    res.json({ progress: await evaluate(key, req.params.key) });
  }),
);

/** Parcours compétitif : classement selon le temps mis pour tout réussir. */
router.get(
  '/parcours/:key/classement',
  wrap(async (req, res) => {
    const { rows } = await db.query(
      `SELECT display_name AS name, started_at AS "startedAt", completed_at AS "completedAt",
              EXTRACT(EPOCH FROM (completed_at - started_at))::int AS seconds,
              (SELECT count(*) FROM jsonb_object_keys(steps) k WHERE k NOT LIKE '%:progress')::int AS done
         FROM journey_progress WHERE journey = $1
        ORDER BY completed_at IS NULL, seconds ASC NULLS LAST, done DESC LIMIT 50`,
      [req.params.key],
    );
    res.json({ players: rows });
  }),
);

/** Récompenses d'un joueur (pour le profil) : XP, pièces, badges et titres gagnés en parcours, tournois et soirées. */
export async function rewardsOf(key) {
  const { rows } = await db.query(`SELECT source, xp, coins, badge, title, created_at AS at FROM rewards WHERE name_key = $1 ORDER BY created_at DESC`, [key]);
  return { xp: rows.reduce((a, r) => a + r.xp, 0), coins: rows.reduce((a, r) => a + r.coins, 0), list: rows };
}
