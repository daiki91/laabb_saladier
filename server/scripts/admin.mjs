// Donne (ou retire) le rôle d'administrateur : npm run admin -- <pseudo> [--retirer]
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
for (const f of ['../../.env.local', '../../.env', '../.env']) dotenv.config({ path: fileURLToPath(new URL(f, import.meta.url)), quiet: true });
const db = await import('../src/db.js');
const { normalize } = await import('../src/game.js');
const args = process.argv.slice(2);
const off = args.includes('--retirer');
const name = args.filter((a) => a !== '--retirer').join(' ');
if (!db.enabled || !name) {
  console.error(db.enabled ? 'Usage : npm run admin -- <pseudo> [--retirer]' : 'DATABASE_URL est absente du fichier .env.');
  process.exit(1);
}
const { rowCount } = await db.query(`UPDATE users SET role = $2 WHERE name_key = $1 AND kind = 'member'`, [normalize(name), off ? 'player' : 'admin']);
console.log(rowCount ? `${name} ${off ? 'n’est plus' : 'est maintenant'} administrateur.` : `Aucun compte au pseudo « ${name} ». Crée d’abord le compte sur le site.`);
process.exit(rowCount ? 0 : 1);
