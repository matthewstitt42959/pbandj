import { BrowserRouter as Router, Routes, Route, useLocation } from 'react-router-dom';
import { GameProvider } from './context/GameContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import Navbar from './components/Navbar';
import PrivateRoute from './components/PrivateRoute';
import AerialWarPage from './pages/AerialWarPage';
import Dogfight21Page from './pages/Dogfight21Page';
import ChessAtSeaPage from './pages/ChessAtSeaPage';
import HomePage from './pages/HomePage';
import GameBoard from './pages/GameBoard';
import NotFound from './pages/NotFound';
import LoginPage from './pages/LoginPage';
import AuthCallback from './pages/AuthCallback';
import RegisterPage from './pages/RegisterPage';
import ArchiveWelcome from './pages/ArchiveWelcome';
import ForgotPasswordPage from './pages/ForgotPasswordPage';
import ResetPasswordPage from './pages/ResetPasswordPage';
import CharacterCreate from './pages/CharacterCreate';
import CharacterSheet from './pages/CharacterSheet';
import DashboardPage from './pages/DashboardPage';
import DmPage from './pages/DmPage';
import AdminPage from './pages/AdminPage';
import CampaignBuilderPage from './pages/CampaignBuilderPage';
import CampaignListPage from './pages/CampaignListPage';
import CampaignManagePage from './pages/CampaignManagePage';
import RulesPage from './pages/RulesPage';
import WikiPage from './pages/WikiPage';
import BossBattlePage from './pages/BossBattlePage';

// Arcade-wide pages are chrome-free: the plane-card games and auth (sign-in is
// entered from the Games Hub on the main platform, not PB & Jay specifically —
// PB & Jay's navbar only makes sense once you're inside the PB & Jay app itself).
const ARCADE_WIDE_PATHS = ['/login', '/register', '/forgot-password', '/auth/reset', '/auth/callback'];
function AppShell() {
  const location = useLocation();
  const { user, archive } = useAuth();
  const needsName = !user && archive?.email; // signed in to Broken Archive, new here
  const hideChrome =
    location.pathname.startsWith('/games/') ||
    ARCADE_WIDE_PATHS.includes(location.pathname);

  const routes = (
    <Routes>
      {/* Other games living in this app */}
      <Route path="/games/aerial-war" element={<AerialWarPage />} />
      <Route path="/games/dogfight-21" element={<Dogfight21Page />} />
      <Route path="/games/chess-at-sea" element={<ChessAtSeaPage />} />

      {/* PB & Jay — public routes (this host's root is the RPG itself now; the arcade-wide
          listing of every game lives on the Broken Archive games platform instead) */}
      <Route path="/" element={<HomePage />} />
      <Route path="/pbj" element={<HomePage />} />
      <Route path="/rules" element={<RulesPage />} />
      <Route path="/login" element={needsName ? <ArchiveWelcome /> : <LoginPage />} />
      <Route path="/register" element={needsName ? <ArchiveWelcome /> : <RegisterPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/auth/reset" element={<ResetPasswordPage />} />
      <Route path="/auth/callback" element={<AuthCallback />} />

      {/* PB & Jay — auth-required routes */}
      <Route path="/character/create" element={
        <PrivateRoute><CharacterCreate /></PrivateRoute>
      } />
      <Route path="/character/:id" element={
        <PrivateRoute><CharacterSheet /></PrivateRoute>
      } />
      <Route path="/dashboard" element={
        <PrivateRoute><DashboardPage /></PrivateRoute>
      } />
      <Route path="/boss" element={
        <PrivateRoute><BossBattlePage /></PrivateRoute>
      } />
      <Route path="/game" element={
        <PrivateRoute><GameBoard /></PrivateRoute>
      } />
      <Route path="/dm" element={
        <PrivateRoute><DmPage /></PrivateRoute>
      } />
      <Route path="/admin" element={
        <PrivateRoute><AdminPage /></PrivateRoute>
      } />
      <Route path="/campaigns" element={
        <PrivateRoute><CampaignListPage /></PrivateRoute>
      } />
      <Route path="/campaigns/new" element={
        <PrivateRoute><CampaignBuilderPage /></PrivateRoute>
      } />
      <Route path="/campaigns/:id" element={
        <PrivateRoute><CampaignBuilderPage /></PrivateRoute>
      } />
      <Route path="/campaigns/:id/manage" element={
        <PrivateRoute><CampaignManagePage /></PrivateRoute>
      } />
      <Route path="/wiki" element={<WikiPage />} />

      <Route path="*" element={<NotFound />} />
    </Routes>
  );

  if (hideChrome) return routes;

  return (
    <>
      <Navbar />
      <main className="app-main">{routes}</main>
    </>
  );
}

function App() {
  return (
    <AuthProvider>
      <GameProvider>
        <Router>
          <AppShell />
        </Router>
      </GameProvider>
    </AuthProvider>
  );
}

export default App;
