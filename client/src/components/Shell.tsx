import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { GAME_INFO, type GameKey } from '../pages/shared';
import { api, closeToast, readNotes, socialChanged, useSession, type Note } from '../session';
import { getPseudo } from '../socket';

export const INCUBATOR_URL = 'https://comlaab-contact.vercel.app';

export function Logo({ white = false, className = '' }: { white?: boolean; className?: string }) {
  return (
    <img
      className={`logo ${className}`}
      src={white ? '/brand/lockup_white.png' : '/brand/lockup.png'}
      alt="COMLAAB"
      width={164}
      height={34}
    />
  );
}

const LINKS = [
  { to: '/', label: 'Accueil', icon: 'home', end: true },
  { to: '/jeux', label: 'Tous les jeux', short: 'Jeux', icon: 'grid' },
  { to: '/amis', label: 'Jouer avec mes amis', short: 'Jouer', icon: 'play' },
  { to: '/parties', label: 'Parties publiques', short: 'Parties', icon: 'globe' },
  { to: '/mes-amis', label: 'Mes amis', short: 'Amis', icon: 'people' },
  { to: '/statistiques', label: 'Mes statistiques', short: 'Stats', icon: 'chart' },
  { to: '/favoris', label: 'Mes favoris', short: 'Favoris', icon: 'heart' },
];
const TABS = ['/', '/jeux', '/amis', '/mes-amis'];

const ICONS: Record<string, string> = {
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  play: 'M7 4l13 8-13 8z',
  globe: 'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  people: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20c0-4 3-6.5 6.5-6.5s6.5 2.5 6.5 6.5M16 4.5a3.5 3.5 0 010 6.5M17.5 14c2.5.7 4 2.9 4 6',
  chart: 'M4 20V10M10 20V4M16 20v-7M21 20H3',
  heart: 'M12 20s-7.5-4.6-9-9.2C2 7.5 4 4.5 7.2 4.5c2 0 3.7 1.1 4.800 2.9 1.1-1.800 2.800-2.9 4.800-2.9C20 4.5 22 7.5 21 10.800c-1.5 4.6-9 9.2-9 9.2z',
  bell: 'M6 17V11a6 6 0 0112 0v6l2 2H4zM10 21h4',
  menu: 'M4 7h16M4 12h16M4 17h16',
};
export function Icon({ name, size = 22 }: { name: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden>
      <path d={ICONS[name]} />
    </svg>
  );
}

export function Avatar({ value, name, size = 40 }: { value?: string | null; name: string; size?: number }) {
  const [icon, color] = (value ?? '').split('|');
  return (
    <span className="avatar-chip" style={{ width: size, height: size, fontSize: size * 0.52, background: color || '#334155' }} aria-hidden>
      {icon || name.slice(0, 1).toUpperCase()}
    </span>
  );
}

const ago = (d: string) => {
  const m = Math.round((Date.now() - Date.parse(d)) / 60_000);
  return m < 1 ? 'à l’instant' : m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.floor(m / 60)} h` : `il y a ${Math.floor(m / 1440)} j`;
};
const gameName = (k?: string) => GAME_INFO[k as GameKey]?.name ?? 'une partie';
export function noteText(n: Note) {
  const who = n.payload.name ?? 'Un joueur';
  switch (n.type) {
    case 'ami:demande':
      return `${who} veut devenir ton ami.`;
    case 'ami:accepte':
      return `${who} et toi êtes maintenant amis.`;
    case 'invitation':
      return `${who} t’invite à jouer : ${gameName(n.payload.game)}.`;
    case 'ami:salon':
      return `${who} vient d’ouvrir une partie publique : ${gameName(n.payload.game)}.`;
    case 'partie:debut':
      return `Ta partie commence : ${gameName(n.payload.game)}.`;
    default:
      return n.payload.text ?? '';
  }
}
function NoteActions({ n, done }: { n: Note; done: () => void }) {
  const [state, setState] = useState('');
  if (n.payload.path)
    return (
      <Link className="btn primary tiny" to={n.payload.path} onClick={done}>
        Rejoindre
      </Link>
    );
  if (n.type === 'ami:demande' && n.payload.id)
    return state ? (
      <span className="small muted">{state}</span>
    ) : (
      <button
        className="btn primary tiny"
        onClick={() =>
          api('POST', `/social/friends/${n.payload.id}/accept`).then(
            () => (setState('Ajouté'), socialChanged()),
            (e: Error) => setState(e.message),
          )
        }
      >
        Accepter
      </button>
    );
  return null;
}

function Bell() {
  const { notes, unread, me } = useSession();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: Event) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', out);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', out);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  if (!me) return null;
  return (
    <div className="bell" ref={box}>
      <button
        type="button"
        className="icon-btn"
        aria-expanded={open}
        aria-label={unread ? `Notifications, ${unread} non lue${unread > 1 ? 's' : ''}` : 'Notifications'}
        onClick={() => {
          setOpen(!open);
          if (!open) readNotes();
        }}
      >
        <Icon name="bell" />
        {unread > 0 && <span className="bell-dot">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div className="bell-pop">
          <h2>Notifications</h2>
          {notes.length === 0 && <p className="muted small">Rien pour l’instant. Les invitations de tes amis arriveront ici.</p>}
          <ul>
            {notes.map((n) => (
              <li key={n.id}>
                <Avatar value={n.payload.avatar} name={n.payload.name ?? '!'} size={34} />
                <span className="grow">
                  {noteText(n)}
                  <small className="muted">{ago(n.createdAt)}</small>
                </span>
                <NoteActions n={n} done={() => setOpen(false)} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Notification en direct : visible partout, y compris pendant une partie. */
export function LiveToast() {
  const { toast } = useSession();
  if (!toast) return null;
  return (
    <div className="live-toast" role="status">
      <Avatar value={toast.payload.avatar} name={toast.payload.name ?? '!'} size={36} />
      <span className="grow">{noteText(toast)}</span>
      <NoteActions n={toast} done={closeToast} />
      <button className="icon-btn" onClick={closeToast} aria-label="Fermer">
        ✕
      </button>
    </div>
  );
}

/** Barre de navigation principale de la plateforme COMLAAB. */
export function Navbar() {
  const { me, announcement } = useSession();
  const [menu, setMenu] = useState(false);
  const loc = useLocation();
  useEffect(() => setMenu(false), [loc.pathname]);
  const [seen, setSeen] = useState(() => localStorage.getItem('comlaab:annonce') ?? '');
  return (
    <>
      <a className="skip" href="#contenu">
        Aller au contenu
      </a>
      {announcement && seen !== announcement.at && (
        <div className="announce" role="status">
          <span>{announcement.text}</span>
          <button
            className="icon-btn"
            aria-label="Masquer l’annonce"
            onClick={() => {
              localStorage.setItem('comlaab:annonce', announcement.at);
              setSeen(announcement.at);
            }}
          >
            ✕
          </button>
        </div>
      )}
      <header className="navbar">
        <Link to="/" className="navbar-brand" aria-label="Accueil COMLAAB">
          <Logo />
        </Link>
        <nav className="navbar-links" aria-label="Navigation principale">
          {LINKS.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end}>
              {l.label}
            </NavLink>
          ))}
        </nav>
        <div className="navbar-me">
          <Bell />
          <NavLink to="/profil" className="me-link">
            <Avatar value={me?.avatar} name={me?.pseudo ?? getPseudo() ?? 'J'} size={34} />
            <span>
              {me?.pseudo ?? (getPseudo() || 'Mon profil')}
              {me?.kind === 'guest' && <small>Invité</small>}
            </span>
          </NavLink>
        </div>
      </header>
      {/* Sur téléphone : navigation en bas de l'écran, à portée de pouce */}
      <nav className="tabbar" aria-label="Navigation principale (mobile)">
        {LINKS.filter((l) => TABS.includes(l.to)).map((l) => (
          <NavLink key={l.to} to={l.to} end={l.end}>
            <Icon name={l.icon} />
            <span>{l.short ?? l.label}</span>
          </NavLink>
        ))}
        <button type="button" aria-expanded={menu} className={menu ? 'active' : ''} onClick={() => setMenu(!menu)}>
          <Icon name="menu" />
          <span>Plus</span>
        </button>
      </nav>
      {menu && (
        <div className="more-sheet" role="dialog" aria-label="Autres pages">
          {LINKS.filter((l) => !TABS.includes(l.to)).map((l) => (
            <Link key={l.to} to={l.to}>
              <Icon name={l.icon} /> {l.label}
            </Link>
          ))}
          {MORE.map(([to, label]) => (
            <Link key={to} to={to}>
              {label}
            </Link>
          ))}
          {me?.role === 'admin' && <Link to="/admin">Administration</Link>}
        </div>
      )}
    </>
  );
}
const MORE = [
  ['/profil', 'Mon profil'],
  ['/historique', 'Historique'],
  ['/classement', 'Classements'],
  ['/tournois', 'Tournois'],
  ['/soirees', 'Soirées jeux'],
  ['/parcours', 'Parcours'],
  ['/parametres', 'Paramètres'],
];

/** Publicité discrète de l'incubateur COMLAAB. */
export function Promo({ variant = 'card' }: { variant?: 'card' | 'strip' }) {
  if (variant === 'strip')
    return (
      <a className="promo-strip" href={INCUBATOR_URL} target="_blank" rel="noopener noreferrer">
        <span className="promo-dot" /> <strong>Incubateur COMLAAB</strong> · Un projet innovant ? Rejoignez-nous <span aria-hidden>↗</span>
      </a>
    );
  return (
    <aside className="promo" aria-label="Publicité Incubateur COMLAAB">
      <img src="/brand/favicon.png" alt="" className="promo-mark" width={56} height={56} />
      <div className="promo-text">
        <span className="promo-tag">Incubateur COMLAAB</span>
        <strong>Vous avez un projet innovant ? Rejoignez notre incubateur !</strong>
        <p>Découvrez COMLAAB et les possibilités d'accompagnement pour développer votre projet entrepreneurial.</p>
      </div>
      <a className="btn primary" href={INCUBATOR_URL} target="_blank" rel="noopener noreferrer">
        Découvrir ↗
      </a>
    </aside>
  );
}

/** Mise en page commune : navigation, contenu, publicité et pied de page. */
export default function Shell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="app shell">
      <Navbar />
      <main id="contenu" className={`page ${wide ? 'wide' : ''}`}>{children}</main>
      <footer className="site-foot">
        <div className="site-foot-inner">
          <Promo />
          <div className="foot-links">
            <Logo />
            <span className="muted small">La plateforme de jeux multijoueurs de la communauté COMLAAB.</span>
            <span className="small foot-nav">
              {[['/historique', 'Historique'], ['/classement', 'Classements'], ['/tournois', 'Tournois'], ['/soirees', 'Soirées jeux'], ['/parcours', 'Parcours'], ['/ludotheque', 'Ludothèque'], ['/solo', 'Mini-jeux'], ['/solo/mot-du-jour', 'Mot du jour'], ['/parametres', 'Paramètres'], ['/mots', 'Banque de mots'], ['/binomes', 'Binômes'], ['/monitoring', 'Monitoring']].map(([to, label]) => (
                <Link key={to} to={to}>
                  {label}
                </Link>
              ))}
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
