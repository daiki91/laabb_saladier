import { Component, StrictMode, Suspense, lazy, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import HomePage from './pages/HomePage';
import { applyPrefs, getPrefs } from './prefs';
import { LiveToast } from './components/Shell';
import { boot } from './session';
import './styles.css';
import './plateforme.css';

// Chaque page (donc chaque jeu) se charge à la demande : l'accueil n'attend pas les autres.
const GamesPage = lazy(() => import('./pages/GamesPage'));
const SaladierHome = lazy(() => import('./pages/SaladierHome'));
const RoomPage = lazy(() => import('./pages/RoomPage'));
const ScreenPage = lazy(() => import('./pages/ScreenPage'));
const AssassinHome = lazy(() => import('./pages/AssassinHome'));
const AssassinRoomPage = lazy(() => import('./pages/AssassinRoomPage'));
const LoupGarouHome = lazy(() => import('./pages/LoupGarouHome'));
const LoupGarouRoomPage = lazy(() => import('./pages/LoupGarouRoomPage'));
const MatchesPage = lazy(() => import('./pages/MatchesPage'));
const LeaderboardPage = lazy(() => import('./pages/LeaderboardPage'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));
const BinomesPage = lazy(() => import('./pages/BinomesPage'));
const MonitoringPage = lazy(() => import('./pages/MonitoringPage'));
const WordsPage = lazy(() => import('./pages/WordsPage'));
const FriendsPage = lazy(() => import('./pages/FriendsPage'));
const ImposteurHome = lazy(() => import('./pages/ImposteurHome'));
const ImposteurRoomPage = lazy(() => import('./pages/ImposteurRoomPage'));
const SoloHub = lazy(() => import('./pages/solo/SoloHub'));
const PressionHome = lazy(() => import('./pages/PressionHome'));
const PressionRoomPage = lazy(() => import('./pages/PressionRoomPage'));
const MotMysterePage = lazy(() => import('./pages/solo/MotMysterePage'));
const PenduPage = lazy(() => import('./pages/solo/PenduPage'));
const MemoirePage = lazy(() => import('./pages/solo/MemoirePage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const MotDuJourPage = lazy(() => import('./pages/solo/MotDuJourPage'));
const DefiRoomPage = lazy(() => import('./pages/DefiRoomPage'));
const LudoHome = lazy(() => import('./pages/ludo/LudoHome'));
const LudoRoomPage = lazy(() => import('./pages/ludo/LudoRoomPage'));
const TournoisPage = lazy(() => import('./pages/events/TournoisPage').then((m) => ({ default: m.TournoisPage })));
const TournoiPage = lazy(() => import('./pages/events/TournoisPage').then((m) => ({ default: m.TournoiPage })));
const SoireeResume = lazy(() => import('./pages/events/SoireePages').then((m) => ({ default: m.SoireeResume })));
const SoireeRoomPage = lazy(() => import('./pages/events/SoireePages').then((m) => ({ default: m.SoireeRoomPage })));
const SoireesPage = lazy(() => import('./pages/events/SoireePages').then((m) => ({ default: m.SoireesPage })));
const ParcoursPage = lazy(() => import('./pages/events/ParcoursPage'));
const PartiesPage = lazy(() => import('./pages/PartiesPage'));
const FavoritesPage = lazy(() => import('./pages/GamesPage').then((m) => ({ default: m.FavoritesPage })));
const SocialPage = lazy(() => import('./pages/SocialPage'));
const StatsPage = lazy(() => import('./pages/StatsPage'));
const AccountPage = lazy(() => import('./pages/AccountPage'));
const AdminPage = lazy(() => import('./pages/AdminPage'));

applyPrefs();
boot();

/* Rappel du Mot du jour : notification (si autorisée) quand l'onglet est ouvert et qu'on n'a pas encore joué. */
function dailyReminder() {
  const p = getPrefs();
  if (!p.reminder || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const today = new Date().toISOString().slice(0, 10);
  const now = new Date();
  const [h, m] = p.reminderTime.split(':').map(Number);
  if (now.getHours() * 60 + now.getMinutes() < h * 60 + m) return;
  if (localStorage.getItem('comlaab:daily:played') === today || localStorage.getItem('comlaab:daily:notified') === today) return;
  localStorage.setItem('comlaab:daily:notified', today);
  const n = new Notification('🔤 Mot du jour COMLAAB', { body: 'Le nouveau mot du jour t’attend !' });
  n.onclick = () => window.location.assign('/solo/mot-du-jour');
}
dailyReminder();
setInterval(dailyReminder, 10 * 60_000);

/** Une erreur d'affichage ne laisse jamais une page blanche : la partie est sur le serveur, recharger suffit à la retrouver. */
class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="center-screen">
        <div className="card narrow" role="alert">
          <h2>L’affichage s’est interrompu</h2>
          <p>Ta partie est enregistrée. Recharge la page pour la reprendre où elle en était.</p>
          <button className="btn primary" onClick={() => window.location.reload()}>
            Recharger la page
          </button>
          <a href="/">Retour à l’accueil</a>
        </div>
      </div>
    );
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Guard>
      <LiveToast />
      <Suspense fallback={<div className="center-screen"><span className="spinner" /> Chargement…</div>}>
      <Routes>
        {/* Plateforme COMLAAB */}
        <Route path="/" element={<HomePage />} />
        <Route path="/jeux" element={<GamesPage />} />
        <Route path="/amis" element={<FriendsPage />} />
        <Route path="/historique" element={<MatchesPage />} />
        <Route path="/classement" element={<LeaderboardPage />} />
        <Route path="/profil" element={<ProfilePage />} />
        <Route path="/parties" element={<PartiesPage />} />
        <Route path="/favoris" element={<FavoritesPage />} />
        <Route path="/mes-amis" element={<SocialPage />} />
        <Route path="/statistiques" element={<StatsPage />} />
        <Route path="/compte" element={<AccountPage />} />
        <Route path="/admin" element={<AdminPage />} />
        {/* Saladier */}
        <Route path="/saladier" element={<SaladierHome />} />
        <Route path="/r/:code" element={<RoomPage />} />
        <Route path="/r/:code/ecran" element={<ScreenPage />} />
        <Route path="/monitoring" element={<MonitoringPage />} />
        <Route path="/mots" element={<WordsPage />} />
        <Route path="/binomes" element={<BinomesPage />} />
        {/* Assassin */}
        <Route path="/assassin" element={<AssassinHome />} />
        <Route path="/a/:code" element={<AssassinRoomPage />} />
        {/* Loup-Garou */}
        <Route path="/loupgarou" element={<LoupGarouHome />} />
        <Route path="/l/:code" element={<LoupGarouRoomPage />} />
        {/* L'Imposteur */}
        <Route path="/imposteur" element={<ImposteurHome />} />
        <Route path="/i/:code" element={<ImposteurRoomPage />} />
        {/* Le Mot sous Pression */}
        <Route path="/pression" element={<PressionHome />} />
        <Route path="/p/:code" element={<PressionRoomPage />} />
        {/* Jeux en solo */}
        <Route path="/solo" element={<SoloHub />} />
        <Route path="/solo/mot-mystere" element={<MotMysterePage />} />
        <Route path="/solo/mot-du-jour" element={<MotDuJourPage />} />
        <Route path="/m/:code" element={<DefiRoomPage />} />
        <Route path="/ludotheque" element={<LudoHome />} />
        <Route path="/j/:code" element={<LudoRoomPage />} />
        <Route path="/tournois" element={<TournoisPage />} />
        <Route path="/tournois/:code" element={<TournoiPage />} />
        <Route path="/soirees" element={<SoireesPage />} />
        <Route path="/s/:code" element={<SoireeRoomPage />} />
        <Route path="/soiree/:code/resume" element={<SoireeResume />} />
        <Route path="/parcours" element={<ParcoursPage />} />
        <Route path="/parametres" element={<SettingsPage />} />
        <Route path="/solo/pendu" element={<PenduPage />} />
        <Route path="/solo/memoire" element={<MemoirePage />} />
        <Route path="*" element={<HomePage />} />
      </Routes>
      </Suspense>
      </Guard>
    </BrowserRouter>
  </StrictMode>,
);
