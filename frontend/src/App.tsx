import { lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import { Navbar } from './components/Navbar';
import { ToastProvider } from './components/Toast';
import { DataProvider } from './context/DataContext';
import { ScrollToTop } from './components/ScrollToTop';
import { PwaInstallBanner } from './components/PwaInstallBanner';
import { Helmet } from 'react-helmet-async';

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

function App() {
  return (
    <Router>
      <ScrollToTop />
      <DataProvider>
        <ToastProvider>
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
