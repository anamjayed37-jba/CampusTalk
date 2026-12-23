import { useEffect, useState } from 'react';
import { api, ApiError, getSessionToken } from './lib/api';
import {
  clearAllBrowserData,
  getLocalProfile,
  getLocalSessionInfo,
  saveLocalIdentity,
  saveLocalProfile,
} from './lib/browserStore';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingPage } from './components/LandingPage';
import { VerifyJoinFlow } from './components/VerifyJoinFlow';
import { AppShell } from './components/AppShell';
import type { PublicProfile, SessionInfo, ViewRoute } from './types';

function CampusTalkApp() {
  const [route, setRoute] = useState<ViewRoute>('landing');
  const [profile, setProfile] = useState<PublicProfile | null>(() => getLocalProfile());
  const [sessionInfo, setSessionInfo] = useState<SessionInfo | null>(() => getLocalSessionInfo());

  useEffect(() => {
    let active = true;
    // Never block first paint on slow mobile/neighbor Wi-Fi.
    // Validate existing session in the background (or silently check cookie for returning users).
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
        // Only wipe local identity when the server explicitly says the session is missing/expired (401).
        // Never wipe a user's session just because neighbor's Wi-Fi timed out temporarily!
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
        <VerifyJoinFlow
          onBackHome={() => setRoute('landing')}
          onEntered={(newProfile, newSession) => {
            saveLocalIdentity(newProfile, newSession);
            setProfile(newProfile);
            setSessionInfo(newSession);
            setRoute('app');
          }}
        />
      )}

      {route === 'app' && profile && sessionInfo && (
        <AppShell
          profile={profile}
          sessionInfo={sessionInfo}
          onProfileUpdated={(next) => {
            saveLocalProfile(next);
            setProfile(next);
          }}
          onResetSession={handleResetSession}
          onBackLanding={() => setRoute('landing')}
        />
      )}

      {route === 'app' && (!profile || !sessionInfo) && (
        <VerifyJoinFlow
          onBackHome={() => setRoute('landing')}
          onEntered={(newProfile, newSession) => {
            saveLocalIdentity(newProfile, newSession);
            setProfile(newProfile);
            setSessionInfo(newSession);
            setRoute('app');
          }}
        />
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
