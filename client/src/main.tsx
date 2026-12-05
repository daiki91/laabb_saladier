import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import HomePage from './pages/HomePage';
import GamesPage from './pages/GamesPage';
import SaladierHome from './pages/SaladierHome';
import RoomPage from './pages/RoomPage';
import ScreenPage from './pages/ScreenPage';
import AssassinHome from './pages/AssassinHome';
import AssassinRoomPage from './pages/AssassinRoomPage';
import LoupGarouHome from './pages/LoupGarouHome';
import LoupGarouRoomPage from './pages/LoupGarouRoomPage';
import MatchesPage from './pages/MatchesPage';
import LeaderboardPage from './pages/LeaderboardPage';
import ProfilePage from './pages/ProfilePage';
import BinomesPage from './pages/BinomesPage';
import MonitoringPage from './pages/MonitoringPage';
import WordsPage from './pages/WordsPage';
import FriendsPage from './pages/FriendsPage';
import ImposteurHome from './pages/ImposteurHome';
import ImposteurRoomPage from './pages/ImposteurRoomPage';
import SoloHub from './pages/solo/SoloHub';
import PressionHome from './pages/PressionHome';
import PressionRoomPage from './pages/PressionRoomPage';
import MotMysterePage from './pages/solo/MotMysterePage';
import PenduPage from './pages/solo/PenduPage';
import MemoirePage from './pages/solo/MemoirePage';
import SettingsPage from './pages/SettingsPage';
import MotDuJourPage from './pages/solo/MotDuJourPage';
import DefiRoomPage from './pages/DefiRoomPage';
import LudoHome from './pages/ludo/LudoHome';
import LudoRoomPage from './pages/ludo/LudoRoomPage';
import { TournoiPage, TournoisPage } from './pages/events/TournoisPage';
import { SoireeResume, SoireeRoomPage, SoireesPage } from './pages/events/SoireePages';
import ParcoursPage from './pages/events/ParcoursPage';
import { applyPrefs, getPrefs } from './prefs';
import './styles.css';

applyPrefs();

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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        {/* Plateforme COMLAAB */}
        <Route path="/" element={<HomePage />} />
        <Route path="/jeux" element={<GamesPage />} />
        <Route path="/amis" element={<FriendsPage />} />
        <Route path="/historique" element={<MatchesPage />} />
        <Route path="/classement" element={<LeaderboardPage />} />
        <Route path="/profil" element={<ProfilePage />} />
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
    </BrowserRouter>
  </StrictMode>,
);
