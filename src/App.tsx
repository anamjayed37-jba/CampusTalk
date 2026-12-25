import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Mic, Volume2, X } from 'lucide-react';
import { api, ApiError, getSessionToken } from './lib/api';
import {
  clearAllBrowserData,
  getLocalProfile,
  getLocalSessionInfo,
  saveLocalIdentity,
  saveLocalProfile,
} from './lib/browserStore';
import {
  queryMicPermission,
  requestVoicePermissions,
  unlockAudioPlayback,
  type MicPermissionStatus,
} from './lib/voiceMedia';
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
  const [showPermPrompt, setShowPermPrompt] = useState(false);

  const handleAllowAudio = useCallback(async () => {
    setShowPermPrompt(false);
    const res = await requestVoicePermissions({ releaseImmediately: true });
    setMicPermission(res.status);
  }, []);

  // Ask for microphone & sound permissions cleanly when entering the site
  useEffect(() => {
    let active = true;
    const initAudioPermissions = async () => {
      const current = await queryMicPermission();
      if (!active) return;
      setMicPermission(current);
      if (current === 'granted') {
        void unlockAudioPlayback();
        return;
      }
      if (current === 'prompt') {
        // Attempt immediate native browser prompt when allowed; show a sleek 1-tap banner if blocked without gesture
        let dismissed = false;
        try {
          dismissed = window.sessionStorage.getItem('ct_audio_prompt_dismissed') === '1';
        } catch {
          // ignore
        }
        if (!dismissed) {
          setShowPermPrompt(true);
        }
        const onFirstGesture = () => {
          void unlockAudioPlayback();
          window.removeEventListener('pointerdown', onFirstGesture);
        };
        window.addEventListener('pointerdown', onFirstGesture, { once: true, passive: true });
      }
    };
    void initAudioPermissions();
    return () => {
      active = false;
    };
  }, []);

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

      {showPermPrompt && micPermission === 'prompt' && (
        <div
          role="dialog"
          aria-label="Microphone and sound permission"
          className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-[150] w-[calc(100%-1.5rem)] max-w-md ct-popup-fade"
        >
          <div className="ct-glass-panel rounded-2xl p-4 shadow-2xl border border-[#9278ff]/45 flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#9278ff]/30 to-[#6ee7c2]/25 border border-white/15 flex items-center justify-center text-[#c8baff] shrink-0">
              <Mic className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-bold text-white">Enable Mic &amp; Sound for Voice Chat</div>
              <p className="text-xs text-[#b8c4de] mt-0.5 leading-relaxed">
                Allow microphone and audio once so live anonymous Voice Chat works instantly. Your mic stays off until you join a call.
              </p>
              <div className="flex flex-wrap items-center gap-2 mt-3">
                <button
                  type="button"
                  onClick={() => void handleAllowAudio()}
                  className="ct-btn-primary px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>Allow Mic &amp; Sound</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowPermPrompt(false);
                    try {
                      window.sessionStorage.setItem('ct_audio_prompt_dismissed', '1');
                    } catch {
                      // ignore
                    }
                  }}
                  className="px-3 py-2 rounded-xl text-xs font-bold text-[#c6d0e8] bg-white/[0.06] border border-white/12 hover:bg-white/12 cursor-pointer"
                >
                  Not now
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowPermPrompt(false);
                try {
                  window.sessionStorage.setItem('ct_audio_prompt_dismissed', '1');
                } catch {
                  // ignore
                }
              }}
              aria-label="Dismiss audio prompt"
              className="p-1 rounded-lg text-[#95a4c6] hover:text-white cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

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
