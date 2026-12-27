/*
 * MANCHES — « le meilleur des 1, 3 ou 5 » pour les jeux courts à deux camps. Le moteur joue une manche ; ce module compte,
 * attend 5 secondes (chacun voit l'alignement gagnant), puis relance avec l'autre camp en premier.
 */
const PAUSE = 5000;
export const ROUNDS = [1, 3, 5];

export const startMatch = (rounds) => ({ rounds, played: 0, wins: [0, 0], list: [] });

/** Fin d'une manche. `winner` : 0, 1 ou null (nulle). Écrit `st.result` si la rencontre est décidée. */
export function endRound(st, winner, reason) {
  const m = st.match;
  m.played++;
  if (winner !== null) m.wins[winner]++;
  m.list.push(winner);
  const left = m.rounds - m.played;
  const [a, b] = m.wins;
  if (left > 0 && Math.abs(a - b) <= left) {
    st.roundOver = true;
    st.nextAt = Date.now() + PAUSE;
    return;
  }
  const score = m.rounds > 1 ? ` (${a} à ${b})` : '';
  st.result = a === b ? { winners: [], reason: m.rounds > 1 ? `Égalité ${a} partout` : reason } : { winners: [a > b ? 0 : 1], reason: `${reason}${score}` };
}
/** Champs communs d'un moteur à manches ; `deal(st)` remet le plateau à zéro. */
export const roundHooks = (deal) => ({
  deadline: (st) => (st.roundOver && !st.result ? st.nextAt : null),
  timeout(st, now) {
    if (!st.roundOver || now < st.nextAt) return;
    st.roundOver = false;
    st.nextAt = null;
    deal(st);
  },
  shift(st, ms) {
    if (st.nextAt) st.nextAt += ms;
  },
});
/** À manche terminée, celui qui n'avait pas commencé ouvre la suivante. */
export const nextStarter = (st) => (st.starter = 1 - st.starter);
