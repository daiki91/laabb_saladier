import type { ReactElement } from 'react';
import type { GameKey } from '../pages/shared';

/*
 * Illustrations du catalogue : un gros plan du matériel de chaque jeu, dessiné en aplats. Pas d'image à télécharger,
 * net à toutes les tailles. Une couleur de boîte par jeu, reprise par la carte.
 */
const range = (n: number) => [...Array(n).keys()];
const disc = (x: number, y: number, r: number, fill: string, edge = '#0003') => (
  <g key={`${x}-${y}`}>
    <circle cx={x} cy={y + 2} r={r} fill={edge} />
    <circle cx={x} cy={y} r={r} fill={fill} />
  </g>
);
const tile = (x: number, y: number, l: string, v: number | string = '', rot = 0) => (
  <g key={`${l}${x}${y}`} transform={`rotate(${rot} ${x + 13} ${y + 13})`}>
    <rect x={x} y={y + 2.5} width={26} height={26} rx={3.5} fill="#0004" />
    <rect x={x} y={y} width={26} height={26} rx={3.5} fill="#fbeecb" />
    <text x={x + 12} y={y + 19} textAnchor="middle" fontSize="17" fontWeight="800" fill="#2b1d0e" fontFamily="Poppins, sans-serif">
      {l}
    </text>
    <text x={x + 22.5} y={y + 23.5} textAnchor="middle" fontSize="6.5" fontWeight="700" fill="#2b1d0e">
      {v}
    </text>
  </g>
);
const card = (x: number, y: number, fill: string, label: string, rot: number, ink = '#fff') => (
  <g key={`${label}${x}`} transform={`rotate(${rot} ${x + 17} ${y + 25})`}>
    <rect x={x} y={y} width={34} height={50} rx={5} fill="#fff" />
    <rect x={x + 2.5} y={y + 2.5} width={29} height={45} rx={3.5} fill={fill} />
    <text x={x + 17} y={y + 32} textAnchor="middle" fontSize="19" fontWeight="800" fill={ink} fontFamily="Poppins, sans-serif">
      {label}
    </text>
  </g>
);
const mask = (x: number, fill: string, bad = false) => (
  <g key={x}>
    <path d={`M${x} 100c0-24 8-34 20-34s20 10 20 34z`} fill={fill} />
    <circle cx={x + 20} cy={50} r={15} fill={fill} />
    {bad ? <path d={`M${x + 11} 47l7 3-7 2zM${x + 29} 47l-7 3 7 2z`} fill="#fff" /> : <path d={`M${x + 13} 48h3M${x + 24} 48h3`} stroke="#fff" strokeWidth="3" strokeLinecap="round" />}
  </g>
);

const ART: Partial<Record<GameKey, { bg: string; art: () => ReactElement }>> = {
  scrabble: {
    bg: '#1f7a55',
    art: () => (
      <>
        {range(6).flatMap((r) => range(9).map((c) => <rect key={`${r}${c}`} x={c * 19 - 6} y={r * 19 - 8} width={17} height={17} rx={2} fill={(r + c) % 5 === 0 ? '#e9695c' : (r * 2 + c) % 7 === 0 ? '#58a6dd' : '#2b8e66'} />))}
        {tile(28, 36, 'J', 8)}
        {tile(56, 36, 'O', 1)}
        {tile(84, 36, 'U', 1)}
        {tile(112, 36, 'E', 1)}
        {tile(84, 64, 'N', 1)}
        {tile(84, 8, 'R', 1)}
      </>
    ),
  },
  puissance4: {
    bg: '#f3b51f',
    art: () => (
      <>
        <rect x="14" y="16" width="132" height="100" rx="12" fill="#1f4fd8" />
        {range(3).flatMap((r) => range(5).map((c) => disc(32 + c * 24, 34 + r * 25, 9.5, ([['', '', '', 'r', ''], ['', '', 'r', 'j', ''], ['j', 'r', 'j', 'r', 'j']][r][c] === 'r' && '#ef4a50') || ([['', '', '', 'r', ''], ['', '', 'r', 'j', ''], ['j', 'r', 'j', 'r', 'j']][r][c] === 'j' && '#ffd54a') || '#f3b51f', '#0000')))}
        <circle cx="128" cy="10" r="9.5" fill="#ef4a50" />
      </>
    ),
  },
  othello: {
    bg: '#0f8a5f',
    art: () => (
      <>
        <path d="M0 20h160M0 50h160M0 80h160M20 0v100M50 0v100M80 0v100M110 0v100M140 0v100" stroke="#0b6b49" strokeWidth="2" />
        {disc(35, 35, 11.5, '#16181d')}
        {disc(65, 35, 11.5, '#f7f7f2')}
        {disc(95, 35, 11.5, '#f7f7f2')}
        {disc(65, 65, 11.5, '#16181d')}
        {disc(95, 65, 11.5, '#16181d')}
        <ellipse cx="125" cy="37" rx="5" ry="11.5" fill="#f7f7f2" />
        <ellipse cx="128" cy="37" rx="5" ry="11.5" fill="#16181d" />
      </>
    ),
  },
  morpion: {
    bg: '#0f766e',
    art: () => (
      <>
        <path d="M62 8v84M98 8v84M30 34h100M30 66h100" stroke="#ffffff55" strokeWidth="4" strokeLinecap="round" />
        <path d="M36 11l20 18M56 11l-20 18M70 41l20 18M90 41l-20 18M104 71l20 18M124 71l-20 18" stroke="#ffd54a" strokeWidth="6" strokeLinecap="round" />
        <circle cx="114" cy="20" r="10" fill="none" stroke="#fff" strokeWidth="6" />
        <circle cx="46" cy="50" r="10" fill="none" stroke="#fff" strokeWidth="6" />
      </>
    ),
  },
  gomoku: {
    bg: '#d9a441',
    art: () => (
      <>
        <path d="M0 14h160M0 38h160M0 62h160M0 86h160M16 0v100M40 0v100M64 0v100M88 0v100M112 0v100M136 0v100" stroke="#8a5d14" strokeWidth="1.4" />
        {[[40, 86], [64, 62], [88, 38], [112, 14]].map(([x, y]) => disc(x, y, 10.5, '#16181d'))}
        {[[40, 62], [64, 38], [112, 62], [88, 62]].map(([x, y]) => disc(x, y, 10.5, '#faf7ef'))}
        <circle cx="136" cy="-10" r="14" fill="none" stroke="#d6312b" strokeWidth="3" />
      </>
    ),
  },
  dames: {
    bg: '#8c4a2f',
    art: () => (
      <>
        {range(5).flatMap((r) => range(8).map((c) => ((r + c) % 2 ? null : <rect key={`${r}${c}`} x={c * 22 - 8} y={r * 22 - 4} width={22} height={22} fill="#f0d3a4" />)))}
        {disc(47, 73, 9.5, '#fff6e4')}
        {disc(69, 51, 9.5, '#231511')}
        {disc(113, 7, 9.5, '#231511')}
        {disc(25, 95, 9.5, '#fff6e4')}
        <path d="M52 66 Q66 20 90 29" fill="none" stroke="#1f6bff" strokeWidth="3" strokeDasharray="5 4" strokeLinecap="round" />
        <circle cx="91" cy="29" r="5" fill="#1f6bff" />
      </>
    ),
  },
  echecs: {
    bg: '#38507a',
    art: () => (
      <>
        {range(5).flatMap((r) => range(8).map((c) => ((r + c) % 2 ? null : <rect key={`${r}${c}`} x={c * 24 - 10} y={r * 24 - 6} width={24} height={24} fill="#4a6696" />)))}
        <path d="M58 92h44l-5-10H63zM66 80c-2-14 0-20 5-28h-6v-7h30v7h-6c5 8 7 14 5 28zM69 43c-6-7-9-15-3-20 5-4 11 0 14 5 3-5 9-9 14-5 6 5 3 13-3 20z" fill="#f7f1e3" />
        <path d="M80 6v12M75 11h10" stroke="#f7f1e3" strokeWidth="4" strokeLinecap="round" />
        <path d="M118 96h26l-4-8h-18zM124 86c0-10 2-14 4-18h-4v-5h14v5h-4c2 4 4 8 4 18z" fill="#14203a" />
        <circle cx="131" cy="56" r="8" fill="#14203a" />
      </>
    ),
  },
  bataille: {
    bg: '#0f5d8c',
    art: () => (
      <>
        <path d="M0 20h160M0 44h160M0 68h160M0 92h160M20 0v100M44 0v100M68 0v100M92 0v100M116 0v100M140 0v100" stroke="#3b86b3" strokeWidth="1.2" />
        <rect x="24" y="48" width="88" height="17" rx="8.5" fill="#c9d6df" />
        <rect x="52" y="51" width="26" height="11" rx="3" fill="#7d93a3" />
        <circle cx="104" cy="56" r="7.5" fill="#ef4a50" />
        <circle cx="128" cy="32" r="5" fill="#fff" />
        <circle cx="56" cy="80" r="5" fill="#fff" />
      </>
    ),
  },
  backgammon: {
    bg: '#5d2f3c',
    art: () => (
      <>
        {range(7).map((k) => <path key={k} d={`M${k * 24 - 4} 0h22l-11 52z`} fill={k % 2 ? '#e8b66b' : '#8f4a56'} />)}
        {range(7).map((k) => <path key={`b${k}`} d={`M${k * 24 - 4} 100h22l-11-34z`} fill={k % 2 ? '#8f4a56' : '#e8b66b'} />)}
        {[10, 28, 46].map((y) => disc(31, y, 8.5, '#fff6e4'))}
        {[10, 28].map((y) => disc(103, y, 8.5, '#1b1216'))}
        <rect x="62" y="52" width="25" height="25" rx="5" fill="#fff" transform="rotate(-10 74 64)" />
        {[[68, 59], [80, 70], [74, 64.5]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="2.6" fill="#5d2f3c" />)}
      </>
    ),
  },
  chevaux: {
    bg: '#f2ede1',
    art: () => (
      <>
        <rect x="-10" y="-20" width="66" height="60" fill="#e5484d" />
        <rect x="104" y="-20" width="66" height="60" fill="#17a673" />
        <rect x="-10" y="74" width="66" height="60" fill="#1f6bff" />
        <rect x="104" y="74" width="66" height="60" fill="#f6c23b" />
        {range(9).map((k) => <circle key={k} cx={4 + k * 19} cy="57" r="7" fill="#fff" stroke="#c9c1ad" strokeWidth="1.5" />)}
        <path d="M66 74h28l-3-9H69zM70 63c-2-12 1-26 14-31l8 6 5 9-6 3-8-3c2 6 6 9 5 16z" fill="#e5484d" />
        <circle cx="86" cy="41" r="1.8" fill="#fff" />
      </>
    ),
  },
  dominos: {
    bg: '#2f7d6d',
    art: () => (
      <>
        {([[14, 42, 0, 6, 4], [70, 42, 0, 4, 4], [112, 14, 90, 4, 1]] as const).map(([x, y, rot, a, b], k) => (
          <g key={k} transform={`rotate(${rot} ${x + 24} ${y + 12})`}>
            <rect x={x} y={y + 2.5} width="50" height="25" rx="5" fill="#0004" />
            <rect x={x} y={y} width="50" height="25" rx="5" fill="#fffaf0" />
            <path d={`M${x + 25} ${y + 4}v17`} stroke="#c9bfa8" strokeWidth="1.5" />
            {[a, b].map((n, h) => ({ 6: [[0, 0], [1, 0], [2, 0], [0, 2], [1, 2], [2, 2]], 4: [[0, 0], [2, 0], [0, 2], [2, 2]], 1: [[1, 1]] })[n]!.map(([c, r]) => <circle key={`${h}${c}${r}`} cx={x + 6.5 + h * 25 + c * 6} cy={y + 6.5 + r * 6} r="2.1" fill="#1d2b28" />))}
          </g>
        ))}
      </>
    ),
  },
  couleurs: { bg: '#16181d', art: () => <>{card(28, 28, '#e5484d', '7', -18)}{card(54, 20, '#f6c23b', '+2', -6)}{card(80, 20, '#17a673', '7', 6)}{card(106, 28, '#1f6bff', '⇄', 18)}</> },
  rami: { bg: '#a3273f', art: () => <>{card(30, 30, '#fff', '9♠', -16, '#16181d')}{card(56, 22, '#fff', '10♠', -5, '#16181d')}{card(82, 22, '#fff', 'V♠', 6, '#16181d')}{card(108, 30, '#fff', 'D♥', 17, '#d6312b')}</> },
  rummikub: {
    bg: '#2a6f97',
    art: () => (
      <>
        {[['5', '#d6312b', 18], ['6', '#d6312b', 48], ['7', '#d6312b', 78], ['8', '#d6312b', 108]].map(([l, c, x]) => (
          <g key={l as string}>
            <rect x={x as number} y="25" width="27" height="38" rx="4" fill="#0004" />
            <rect x={x as number} y="22" width="27" height="38" rx="4" fill="#fdf6e3" />
            <text x={(x as number) + 13.5} y="44" textAnchor="middle" fontSize="19" fontWeight="800" fill={c as string} fontFamily="Poppins, sans-serif">
              {l}
            </text>
            <circle cx={(x as number) + 13.5} cy="52" r="2.5" fill={c as string} />
          </g>
        ))}
        <path d="M0 74h160v26H0z" fill="#1c4f6d" />
        <path d="M0 74h160v4H0z" fill="#3b89b5" />
      </>
    ),
  },
  dessin: {
    bg: '#fff4d6',
    art: () => (
      <>
        <path d="M18 80c14-36 30-50 42-32s-16 32-6 34 24-46 44-44" fill="none" stroke="#1f6bff" strokeWidth="6" strokeLinecap="round" />
        <circle cx="34" cy="24" r="10" fill="none" stroke="#f3a712" strokeWidth="5" />
        <g transform="rotate(38 110 40)">
          <rect x="100" y="-6" width="18" height="52" fill="#e5484d" />
          <rect x="106" y="-6" width="6" height="52" fill="#f2777a" />
          <path d="M100 46h18l-9 17z" fill="#f6dcb4" />
          <path d="M106 57h6l-3 6z" fill="#1f6bff" />
        </g>
      </>
    ),
  },
  quiz: {
    bg: '#6b4ce6',
    art: () => (
      <>
        {[['#ffd54a', 14, 22], ['#ff8fa3', 84, 22], ['#7ee0b8', 14, 56], ['#8ec5ff', 84, 56]].map(([c, x, y]) => <rect key={`${x}${y}`} x={x as number} y={y as number} width="62" height="26" rx="8" fill={c as string} />)}
        <circle cx="80" cy="52" r="21" fill="#2c1b7a" />
        <text x="80" y="63" textAnchor="middle" fontSize="31" fontWeight="800" fill="#fff" fontFamily="Poppins, sans-serif">?</text>
      </>
    ),
  },
  imposteur: { bg: '#c7dcf5', art: () => <>{mask(4, '#2a4b80')}{mask(44, '#2a4b80')}{mask(84, '#d6312b', true)}{mask(124, '#2a4b80')}</> },
  loupgarou: {
    bg: '#1b2150',
    art: () => (
      <>
        <circle cx="112" cy="36" r="25" fill="#f5e7a8" />
        <path d="M0 84l22-18 18 12 26-22 30 24 24-14 40 22v14H0z" fill="#0d1130" />
        <path d="M44 96c0-24 8-34 12-42l2-16 9 10h10l9-10 2 16c4 8 12 18 12 42z" fill="#343c78" />
        <path d="M59 62l8 4-8 3zM85 62l-8 4 8 3z" fill="#f5e7a8" />
        <path d="M67 76l5 5 5-5z" fill="#0d1130" />
      </>
    ),
  },
  assassin: {
    bg: '#e8dfd0',
    art: () => (
      <>
        <circle cx="80" cy="50" r="38" fill="none" stroke="#c8b99c" strokeWidth="2" strokeDasharray="4 6" />
        {range(7).map((k) => <circle key={k} cx={80 + 38 * Math.cos((k * 2 * Math.PI) / 7 - 1.57)} cy={50 + 38 * Math.sin((k * 2 * Math.PI) / 7 - 1.57)} r="8" fill={k === 3 ? '#b3202b' : '#3d4b46'} />)}
        <g transform="rotate(40 80 50)">
          <path d="M77 24h6l1 30h-8z" fill="#8f9aa5" />
          <path d="M80 18l4 6h-8z" fill="#8f9aa5" />
          <rect x="70" y="53" width="20" height="5" rx="2" fill="#3d2a1c" />
          <rect x="77" y="57" width="6" height="16" rx="2.5" fill="#5b3a1e" />
        </g>
      </>
    ),
  },
  pression: {
    bg: '#e4572e',
    art: () => (
      <>
        {tile(16, 38, 'C', '', -6)}
        {tile(48, 34, 'H', '', 3)}
        {tile(80, 38, 'A', '', -3)}
        <rect x="112" y="36" width="28" height="28" rx="4" fill="none" stroke="#fff" strokeWidth="2.5" strokeDasharray="5 4" />
        <text x="126" y="57" textAnchor="middle" fontSize="19" fontWeight="800" fill="#fff" fontFamily="Poppins, sans-serif">?</text>
        <path d="M16 80h124" stroke="#a93612" strokeWidth="7" strokeLinecap="round" />
        <path d="M16 80h72" stroke="#ffd54a" strokeWidth="7" strokeLinecap="round" />
      </>
    ),
  },
  saladier: {
    bg: '#a9d66e',
    art: () => (
      <>
        {[['#fff', 44, 20, -14], ['#ffe08a', 66, 8, 8], ['#fff', 90, 18, 16], ['#ffd0c2', 72, 28, -4]].map(([c, x, y, r]) => (
          <g key={x as number} transform={`rotate(${r} ${(x as number) + 14} ${(y as number) + 10})`}>
            <rect x={x as number} y={y as number} width="30" height="20" rx="2" fill={c as string} />
            <path d={`M${(x as number) + 5} ${(y as number) + 8}h20M${(x as number) + 5} ${(y as number) + 13}h12`} stroke="#5b6b45" strokeWidth="2" strokeLinecap="round" />
          </g>
        ))}
        <path d="M24 46h112c0 28-20 46-56 46S24 74 24 46z" fill="#f7f3e8" />
        <path d="M24 46h112c0 4-.4 8-1.4 11H25.400C24.4 54 24 50 24 46z" fill="#e4572e" />
      </>
    ),
  },
  motmystere: {
    bg: '#23324f',
    art: () => (
      <>
        {['MANGO', 'MIXTE', 'M....'].flatMap((w, r) =>
          [...w].map((l, c) => (
            <g key={`${r}${c}`}>
              <rect x={14 + c * 27} y={9 + r * 28} width="24" height="24" rx="4" fill={l === '.' ? '#35486f' : c === 0 ? '#17a673' : (r === 0 && c === 3) || (r === 1 && c === 4) ? '#eab308' : '#5b6b8c'} />
              <text x={26 + c * 27} y={27 + r * 28} textAnchor="middle" fontSize="15" fontWeight="800" fill="#fff" fontFamily="Poppins, sans-serif">
                {l === '.' ? '' : l}
              </text>
            </g>
          )),
        )}
      </>
    ),
  },
  pendu: {
    bg: '#f4c7c3',
    art: () => (
      <>
        {[...'BA_BAB'].map((l, k) => (
          <g key={k}>
            <path d={`M${14 + k * 23} 66h17`} stroke="#7a1f2b" strokeWidth="4" strokeLinecap="round" />
            <text x={22.5 + k * 23} y="58" textAnchor="middle" fontSize="23" fontWeight="800" fill="#7a1f2b" fontFamily="Poppins, sans-serif">
              {l === '_' ? '' : l}
            </text>
          </g>
        ))}
        {range(7).map((k) => <circle key={k} cx={35 + k * 15} cy="84" r="4.5" fill={k < 3 ? '#d6312b' : '#fff'} />)}
      </>
    ),
  },
  memoire: {
    bg: '#0e7490',
    art: () => (
      <>
        {range(8).map((k) => {
          const x = 13 + (k % 4) * 35;
          const y = 8 + Math.floor(k / 4) * 44;
          const up = k === 1 || k === 6;
          return (
            <g key={k}>
              <rect x={x} y={y} width="29" height="38" rx="5" fill={up ? '#fff' : '#15a0c4'} />
              {up ? <path d={`M${x + 14.5} ${y + 9}l3 7 7.5.5-6 5 2 7.5-6.5-4-6.5 4 2-7.5-6-5 7.5-.5z`} fill="#f3a712" /> : <circle cx={x + 14.5} cy={y + 19} r="7" fill="none" stroke="#0e7490" strokeWidth="3" />}
            </g>
          );
        })}
      </>
    ),
  },
};

export const artColor = (key: GameKey) => ART[key]?.bg ?? '#1f6bff';
export default function GameArt({ game, className = '' }: { game: GameKey; className?: string }) {
  const a = ART[game];
  return (
    <svg className={`game-art ${className}`} viewBox="0 0 160 100" preserveAspectRatio="xMidYMid slice" aria-hidden focusable="false">
      <rect width="160" height="100" fill={a?.bg ?? '#1f6bff'} />
      {a?.art()}
    </svg>
  );
}
