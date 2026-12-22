import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { api } from './lib/api';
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
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [sessionInfo, setSessionInfo] = useState<SessionInfo | null>(null);

  useEffect(() => {
    let active = true;
    // Optimistically show cached browser identity only while confirming cookie is still intact
    const cachedProfile = getLocalProfile();
    const cachedSession = getLocalSessionInfo();
    if (cachedProfile && cachedSession) {
      setProfile(cachedProfile);
      setSessionInfo(cachedSession);
    }

    api
      .getMe()
      .then((data) => {
        if (!active) return;
        setProfile(data.profile);
        setSessionInfo(data.sessionInfo);
        saveLocalIdentity(data.profile, data.sessionInfo);
      })
      .catch(() => {
        if (!active) return;
        // Cookie was cleared or missing — wipe ALL local browser data so everything starts fresh!
        clearAllBrowserData();
        setProfile(null);
        setSessionInfo(null);
        setRoute((curr) => (curr === 'app' ? 'verify' : curr));
      })
      .finally(() => {
        if (active) setAuthReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleResetSession = async () => {
    await api.resetBrowserSession();
    clearAllBrowserData();
    setProfile(null);
    setSessionInfo(null);
    setRoute('landing');
  };

  if (!authReady) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center">
        <div className="ct-ambient" />
        <div className="flex flex-col items-center gap-3 text-[#c6d0e8]">
          <Loader2 className="w-7 h-7 text-[#9278ff] animate-spin" />
          <span className="text-sm font-medium">Loading CampusTalk…</span>
        </div>
      </div>
    );
  }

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
