import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';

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
  { to: '/', label: 'Accueil', end: true },
  { to: '/jeux', label: 'Jeux' },
  { to: '/historique', label: 'Historique' },
  { to: '/classement', label: 'Classement' },
  { to: '/profil', label: 'Profil' },
];

/** Barre de navigation principale de la plateforme COMLAAB. */
export function Navbar() {
  return (
    <header className="navbar">
      <Link to="/" className="navbar-brand" aria-label="Accueil COMLAAB">
        <Logo />
      </Link>
      <nav className="navbar-links">
        {LINKS.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.end}>
            {l.label}
          </NavLink>
        ))}
      </nav>
    </header>
  );
}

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
      <main className={`page ${wide ? 'wide' : ''}`}>{children}</main>
      <footer className="site-foot">
        <div className="site-foot-inner">
          <Promo />
          <div className="foot-links">
            <Logo />
            <span className="muted small">La plateforme de jeux multijoueurs de la communauté COMLAAB.</span>
            <span className="small">
              <Link to="/saladier">Saladier</Link> · <Link to="/assassin">Assassin</Link> · <Link to="/loupgarou">Loup-Garou</Link> · <Link to="/monitoring">Monitoring</Link> ·{' '}
              <Link to="/mots">Banque de mots</Link> · <Link to="/binomes">Binômes</Link>
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
