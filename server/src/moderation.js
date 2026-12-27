/*
 * CHAT — masque les insultes les plus courantes. Volontairement courte et prudente : mots entiers seulement, pour ne pas
 * abîmer un message normal. Le reste passe par le blocage et le signalement.
 */
const WORDS = ['connard', 'connasse', 'conard', 'enculé', 'encule', 'enculer', 'salope', 'pute', 'putes', 'fdp', 'ntm', 'nique', 'niquer', 'batard', 'bâtard', 'pd', 'pédé', 'tapette', 'négro', 'negro', 'bougnoule', 'youpin', 'fuck', 'bitch', 'nigger', 'nigga', 'faggot'];
const RE = new RegExp(`(?<![\\p{L}\\p{N}])(${WORDS.join('|')})(?![\\p{L}\\p{N}])`, 'giu');
export const soften = (text) => text.replace(RE, (w) => w[0] + '•'.repeat(w.length - 1));
