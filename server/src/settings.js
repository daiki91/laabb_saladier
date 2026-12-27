import * as db from './db.js';
import * as bus from './bus.js';

/* RÉGLAGES GÉNÉRAUX (table app_settings) : jeux désactivés, annonce. Gardés en mémoire, relus quand une instance les change. */
let disabled = new Set();
let announcement = null;

export const isDisabled = (game) => disabled.has(game);
export const publicSettings = () => ({ disabledGames: [...disabled], announcement: announcement && (!announcement.until || Date.parse(announcement.until) > Date.now()) ? announcement : null });

export async function loadSettings() {
  if (!db.enabled) return;
  const { rows } = await db.query('SELECT key, value FROM app_settings');
  const get = (k) => rows.find((r) => r.key === k)?.value;
  disabled = new Set(get('disabled_games') ?? []);
  announcement = get('announcement') ?? null;
}
export async function saveSetting(key, value) {
  await db.query('INSERT INTO app_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()', [key, JSON.stringify(value)]);
  await loadSettings();
  bus.publish('settings');
}
bus.on('settings', () => loadSettings().catch((err) => console.error('[réglages]', err.message)));
