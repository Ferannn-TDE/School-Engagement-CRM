import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, Outlet } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { Toaster } from 'react-hot-toast';
import { AuthProvider } from './context/AuthContext';
import { useAuth } from './context/useAuth';
import { AppProvider } from './context/AppContext';
import { LoadingSpinner } from './components/common/LoadingSpinner';
import { AppLayout } from './components/layout/AppLayout';
import { RegionScope } from './components/layout/RegionScope';
import { LoginPage } from './pages/LoginPage';
import { SignUpPage } from './pages/SignUpPage';
import { DashboardPage } from './pages/DashboardPage';
import { SchoolsPage } from './pages/SchoolsPage';
import { SchoolDetailPage } from './pages/SchoolDetailPage';
import { ContactsPage } from './pages/ContactsPage';
import { EventsPage } from './pages/EventsPage';
import { ImportPage } from './pages/ImportPage';
import { ImportsPage } from './pages/ImportsPage';
import { ImportDetailPage } from './pages/ImportDetailPage';
import { UnlinkedListsPage } from './pages/UnlinkedListsPage';
import { GenerateListsPage } from './pages/GenerateListsPage';
import { ReportsPage } from './pages/ReportsPage';
import { MeetingSummaryPage } from './pages/MeetingSummaryPage';
import { PrioritiesPage } from './pages/PrioritiesPage';
import { SettingsPage } from './pages/SettingsPage';
import { ArchivedPage } from './pages/ArchivedPage';
import { BugReportsPage } from './pages/BugReportsPage';
import { TeamPage } from './pages/TeamPage';
import { CountiesPage } from './pages/CountiesPage';
import { CountyDetailPage } from './pages/CountyDetailPage';
import { NotFoundPage } from './pages/NotFoundPage';

// Shared components for the browser checks: development builds only, never in production.
const ComponentGallery = import.meta.env.DEV ? lazy(() => import('./dev/ComponentGallery')) : null;


function AuthGuard() {
  const { user, loading } = useAuth();

  // Only the first check (and a different account signing in) shows the spinner: background
  // events after a token refresh or tab focus are quiet (AuthContext), so the app below
  // stays mounted with its data and the page keeps its place.
  if (loading) return <LoadingSpinner />;
  if (!user) return <Navigate to="/login" replace />;

  // Email and password is the whole sign-in, for every role (db/037). What someone may
  // change comes from their role (RoleContext), and the database enforces it.
  return (
    // Keyed by account: a different person signing in always gets a fresh load.
    <AppProvider key={user.id}>
      <Outlet />
    </AppProvider>
  );
}

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<SignUpPage />} />
          {/* The old authenticator screens (removed with db/037): bookmarks go home. */}
          <Route path="/mfa/*" element={<Navigate to="/" replace />} />
          <Route element={<AuthGuard />}>
            <Route element={<AppLayout />}>
              <Route path="/" element={<DashboardPage />} />
              {/* Pages limited by the shared All / IL / MO filter. */}
              <Route element={<RegionScope><Outlet /></RegionScope>}>
                <Route path="/priorities" element={<PrioritiesPage />} />
                <Route path="/schools" element={<SchoolsPage />} />
                <Route path="/contacts" element={<ContactsPage />} />
                <Route path="/events" element={<EventsPage />} />
                <Route path="/generate" element={<GenerateListsPage />} />
                <Route path="/reports" element={<ReportsPage />} />
                <Route path="/reports/summary" element={<MeetingSummaryPage />} />
                <Route path="/counties" element={<CountiesPage />} />
              </Route>
              <Route path="/schools/:id" element={<SchoolDetailPage />} />
              <Route path="/import" element={<ImportPage />} />
              <Route path="/imports" element={<ImportsPage />} />
              <Route path="/imports/unlinked" element={<UnlinkedListsPage />} />
              <Route path="/imports/:id" element={<ImportDetailPage />} />
              {/* Kept so existing bookmarks and links to the old Analytics page still work. */}
              <Route path="/analytics" element={<Navigate to="/reports" replace />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/settings/archived" element={<ArchivedPage />} />
              <Route path="/settings/problem-reports" element={<BugReportsPage />} />
              <Route path="/settings/team" element={<TeamPage />} />
              {ComponentGallery && <Route path="/dev/components" element={<Suspense fallback={null}><ComponentGallery /></Suspense>} />}
              <Route path="/counties/:state/:countyName" element={<CountyDetailPage />} />
              {/* Older links without a state: redirects, or asks when both states have the name. */}
              <Route path="/counties/:countyName" element={<CountyDetailPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>
        </Routes>
      </BrowserRouter>
      {/* Outside #root: a dialog makes the app behind it inert (Modal), and a toast must
          still be seen and announced while a dialog is open. */}
      {createPortal(
        <Toaster
          position="top-right"
          toastOptions={{
            duration: 3000,
            style: {
              borderRadius: '10px',
              background: '#373A3C',
              color: '#fff',
              fontSize: '14px',
            },
            success: {
              iconTheme: { primary: '#0F7837', secondary: '#fff' },
            },
            error: {
              iconTheme: { primary: '#C41E3A', secondary: '#fff' },
            },
          }}
        />,
        document.body,
      )}
    </AuthProvider>
  );
}

export default App;