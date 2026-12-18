import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { BrowserRouter as Router, Routes, Route, Link, useLocation, useNavigate } from 'react-router-dom';
import { Navbar } from './components/Navbar';
import { ToastProvider } from './components/Toast';
import { DataProvider } from './context/DataContext';
import { ScrollToTop } from './components/ScrollToTop';
import { PwaInstallBanner } from './components/PwaInstallBanner';
import { Helmet } from 'react-helmet-async';
import { useAppData } from './hooks/useAppData';
import { useToast } from './hooks/useToast';
import { getFollowedClubIds, saveFollowedClubIds, parseFollowParam, mergeFollowedClubIds } from './utils/followUtils';
import { syncPushPreferences } from './utils/pushUtils';

const Dashboard = lazy(() => import('./pages/Dashboard').then(m => ({ default: m.Dashboard })));
const ClubsDirectory = lazy(() => import('./pages/ClubsDirectory').then(m => ({ default: m.ClubsDirectory })));
const ClubPage = lazy(() => import('./pages/ClubPage').then(m => ({ default: m.ClubPage })));
const MasterCalendar = lazy(() => import('./pages/MasterCalendar').then(m => ({ default: m.MasterCalendar })));
const EventPage = lazy(() => import('./pages/EventPage').then(m => ({ default: m.EventPage })));
const AdminPortal = lazy(() => import('./pages/AdminPortal').then(m => ({ default: m.AdminPortal })));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard').then(m => ({ default: m.AdminDashboard })));

const PageLoader = () => (
  <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '50vh', width: '100%' }}>
    <div className="loading-spinner" />
  </div>
);

const NotFound = () => (
  <div className="card" style={{ padding: '60px 24px', textAlign: 'center', maxWidth: '540px', margin: '40px auto', background: '#FFFFFF' }}>
    <h2 style={{ fontSize: '1.8rem', color: 'var(--text-main)', marginBottom: '12px' }}>Page Not Found</h2>
    <p style={{ color: 'var(--text-muted)', marginBottom: '24px' }}>That page doesn't exist on the Burnaby Central calendar portal.</p>
    <Link to="/" className="btn btn-red">Back to Dashboard</Link>
  </div>
);

const FollowLinkHandler = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { clubs, loading, hasSynced } = useAppData();
  const { toast } = useToast();
  const processedRef = useRef<string | null>(null);
  const [syncWaitExpired, setSyncWaitExpired] = useState(false);

  useEffect(() => {
    const incoming = parseFollowParam(location.search);
    if (!incoming || hasSynced || syncWaitExpired) return;
    const timer = setTimeout(() => setSyncWaitExpired(true), 4000);
    return () => clearTimeout(timer);
  }, [location.search, hasSynced, syncWaitExpired]);

  useEffect(() => {
    const incoming = parseFollowParam(location.search);
    if (!incoming) {
      processedRef.current = null;
      return;
    }
    if (loading && clubs.length === 0) return;

    const knownClubIds = new Set(clubs.map(c => c.id));
    const hasUnknownId = incoming.some(id => !knownClubIds.has(id));
    if (hasUnknownId && !hasSynced && !syncWaitExpired) return;

    const sig = `${location.pathname}${location.search}`;
    if (processedRef.current === sig) return;
    processedRef.current = sig;

    const existing = getFollowedClubIds();
    const { merged, addedCount, validIncomingCount } = mergeFollowedClubIds(existing, incoming, knownClubIds);

    if (validIncomingCount > 0) {
      saveFollowedClubIds(merged);
      const apiUrl = import.meta.env.VITE_API_URL;
      if (apiUrl) {
        void syncPushPreferences(apiUrl, { followedClubs: merged });
      }
      toast(
        addedCount > 0
          ? `Synced ${addedCount} followed club${addedCount === 1 ? '' : 's'} to this device!`
          : 'Your followed clubs are already up to date.'
      );
    } else {
      toast('No matching clubs found in that follow link', 'error');
    }

    const params = new URLSearchParams(location.search);
    params.delete('follow');
    const remaining = params.toString();
    navigate(`${location.pathname}${remaining ? `?${remaining}` : ''}`, { replace: true });
  }, [location.pathname, location.search, clubs, loading, hasSynced, syncWaitExpired, navigate, toast]);

  return null;
};

function App() {
  return (
    <Router>
      <ScrollToTop />
      <DataProvider>
        <ToastProvider>
          <FollowLinkHandler />
          <Helmet>
            <title>BCSS Calendar</title>
          </Helmet>
          <div className="app-layout">
            <Navbar />
            <main className="main">
              <Suspense fallback={<PageLoader />}>
                <Routes>
                  <Route path="/" element={<Dashboard />} />
                  <Route path="/clubs" element={<ClubsDirectory />} />
                  <Route path="/clubs/:id" element={<ClubPage />} />
                  <Route path="/calendar" element={<MasterCalendar />} />
                  <Route path="/events/:id" element={<EventPage />} />
                  <Route path="/admin" element={<AdminPortal />} />
                  <Route path="/admin/dashboard" element={<AdminDashboard />} />
                  <Route path="*" element={<NotFound />} />
                </Routes>
              </Suspense>
            </main>
            <PwaInstallBanner />
          </div>
        </ToastProvider>
      </DataProvider>
    </Router>
  );
}

export default App;
