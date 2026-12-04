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
import './styles.css';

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
        <Route path="*" element={<HomePage />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
