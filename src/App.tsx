import { lazy, Suspense, useEffect, useState } from 'react';
import { api, ApiError, getSessionToken } from './lib/api';
import {
  clearAllBrowserData,
  getLocalProfile,
  getLocalSessionInfo,
  saveLocalIdentity,
  saveLocalProfile,
} from './lib/browserStore';
import type { MicPermissionStatus } from './lib/voiceMedia';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingPage } from './components/LandingPage';
import type { PublicProfile, SessionInfo, ViewRoute } from './types';

// Lazy-load heavy verification and messaging bundles so initial landing paint is instant.
const VerifyJoinFlow = lazy(() =>
  import('./components/VerifyJoinFlow').then((m) => ({ default: m.VerifyJoinFlow }))
);
const AppShell = lazy(() =>
  import('./components/AppShell').then((m) => ({ default: m.AppShell }))
);

function RouteLoader() {
  return (
    <div className="min-h-[100dvh] flex items-center justify-center p-6 ct-enter">
      <div className="flex flex-col items-center gap-3">
        <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#9278ff] to-[#54b8ff] animate-pulse shadow-[0_0_24px_rgba(146,120,255,0.45)]" />
        <span className="text-xs font-bold text-[#c6d0e8] tracking-wide">Loading CampusTalk…</span>
      </div>
    </div>
  );
}

function CampusTalkApp() {
  const [route, setRoute] = useState<ViewRoute>('landing');
  const [profile, setProfile] = useState<PublicProfile | null>(() => getLocalProfile());
  const [sessionInfo, setSessionInfo] = useState<SessionInfo | null>(() => getLocalSessionInfo());
  const [micPermission, setMicPermission] = useState<MicPermissionStatus>('prompt');

  useEffect(() => {
    let active = true;
    const hadCached = Boolean(getLocalProfile() && getLocalSessionInfo());
    const hadToken = Boolean(getSessionToken());

    api
      .getMe()
      .then((data) => {
        if (!active) return;
        setProfile(data.profile);
        setSessionInfo(data.sessionInfo);
        saveLocalIdentity(data.profile, data.sessionInfo);
      })
      .catch((err) => {
        if (!active) return;
        const status = err instanceof ApiError ? err.status : 0;
        if (status === 401) {
          if (hadCached || hadToken) {
            clearAllBrowserData();
            setProfile(null);
            setSessionInfo(null);
            setRoute((curr) => (curr === 'app' ? 'verify' : curr));
          }
        }
      });

    const handlePageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      const latestProfile = getLocalProfile();
      const latestSession = getLocalSessionInfo();
      setProfile(latestProfile);
      setSessionInfo(latestSession);
      if (!latestProfile || !latestSession) {
        setRoute((curr) => (curr === 'app' ? 'landing' : curr));
      }
    };
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      active = false;
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, []);

  const handleResetSession = async () => {
    await api.resetBrowserSession();
    clearAllBrowserData();
    setProfile(null);
    setSessionInfo(null);
    setRoute('landing');
  };

  return (
    <div className="min-h-[100dvh] relative">
      <div className="ct-ambient" />

      {route === 'landing' && (
        <LandingPage
          isAuthenticated={Boolean(profile && sessionInfo)}
          onStartJoin={() => setRoute('verify')}
          onEnterApp={() => setRoute('app')}
        />
      )}

      {route === 'verify' && (
        <Suspense fallback={<RouteLoader />}>
          <VerifyJoinFlow
            onBackHome={() => setRoute('landing')}
            onEntered={(newProfile, newSession) => {
              saveLocalIdentity(newProfile, newSession);
              setProfile(newProfile);
              setSessionInfo(newSession);
              setRoute('app');
            }}
          />
        </Suspense>
      )}

      {route === 'app' && profile && sessionInfo && (
        <Suspense fallback={<RouteLoader />}>
          <AppShell
            profile={profile}
            sessionInfo={sessionInfo}
            micPermission={micPermission}
            onMicPermissionChange={setMicPermission}
            onProfileUpdated={(next) => {
              saveLocalProfile(next);
              setProfile(next);
            }}
            onResetSession={handleResetSession}
            onBackLanding={() => setRoute('landing')}
          />
        </Suspense>
      )}

      {route === 'app' && (!profile || !sessionInfo) && (
        <Suspense fallback={<RouteLoader />}>
          <VerifyJoinFlow
            onBackHome={() => setRoute('landing')}
            onEntered={(newProfile, newSession) => {
              saveLocalIdentity(newProfile, newSession);
              setProfile(newProfile);
              setSessionInfo(newSession);
              setRoute('app');
            }}
          />
        </Suspense>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <CampusTalkApp />
    </ErrorBoundary>
  );
}
