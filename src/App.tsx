import { useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { Loader2 } from 'lucide-react';
import { auth, db } from './lib/firebase';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingPage } from './components/LandingPage';
import { VerifyJoinFlow } from './components/VerifyJoinFlow';
import { LoginView } from './components/LoginView';
import { AppShell } from './components/AppShell';
import type { PublicProfile, ViewRoute } from './types';

function CampusTalkApp() {
  const [route, setRoute] = useState<ViewRoute>('landing');
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [profileError, setProfileError] = useState('');

  const loadProfileForUid = async (uid: string): Promise<'found' | 'missing' | 'error'> => {
    try {
      const snap = await getDoc(doc(db, 'profiles', uid));
      setProfileError('');
      if (snap.exists()) {
        setProfile(snap.data() as PublicProfile);
        return 'found';
      }
      setProfile(null);
      return 'missing';
    } catch (err) {
      console.error('Could not load user profile:', err);
      setProfileError('Could not load your account right now. Please check your connection and try again.');
      return 'error';
    }
  };

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (user) {
        await loadProfileForUid(user.uid);
      } else {
        setProfile(null);
        setProfileError('');
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const handleSignedIn = async (uid: string) => {
    const status = await loadProfileForUid(uid);
    if (status === 'found') {
      setRoute('app');
    } else if (status === 'missing') {
      // Signed in with Google but hasn't verified Student ID yet
      setRoute('verify');
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="ct-ambient" />
        <div className="flex flex-col items-center gap-3 text-[#c6d0e8]">
          <Loader2 className="w-7 h-7 text-[#9278ff] animate-spin" />
          <span className="text-sm font-medium">Loading CampusTalk…</span>
        </div>
      </div>
    );
  }

  if (profileError && auth.currentUser && route !== 'landing') {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="ct-ambient" />
        <div className="ct-card max-w-md w-full rounded-3xl p-7 text-center space-y-4">
          <h2 className="font-display font-bold text-xl text-white">Connection hiccup</h2>
          <p className="text-xs text-[#a8b2ca] leading-relaxed">{profileError}</p>
          <div className="flex justify-center gap-3">
            <button
              onClick={() => auth.currentUser && handleSignedIn(auth.currentUser.uid)}
              className="ct-btn-primary px-5 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
            >
              Retry
            </button>
            <button
              onClick={() => {
                setProfileError('');
                setRoute('landing');
              }}
              className="px-4 py-2.5 rounded-xl text-xs font-bold bg-white/5 border border-white/12 text-white cursor-pointer"
            >
              Home
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen relative">
      <div className="ct-ambient" />

      {route === 'landing' && (
        <LandingPage
          isAuthenticated={Boolean(profile)}
          onStartJoin={() => setRoute('verify')}
          onGoLogin={() => setRoute('login')}
          onEnterApp={() => setRoute('app')}
        />
      )}

      {route === 'verify' && (
        <VerifyJoinFlow
          onBackHome={() => setRoute('landing')}
          onGoLogin={() => setRoute('login')}
          onAccountReady={(newProfile) => {
            setProfile(newProfile);
            setRoute('app');
          }}
        />
      )}

      {route === 'login' && (
        <LoginView
          onBackHome={() => setRoute('landing')}
          onStartJoin={() => setRoute('verify')}
          onSignedIn={(uid) => handleSignedIn(uid)}
        />
      )}

      {route === 'app' && profile && (
        <AppShell
          profile={profile}
          onProfileUpdated={(next) => setProfile(next)}
          onSignedOut={() => {
            setProfile(null);
            setRoute('landing');
          }}
          onBackLanding={() => setRoute('landing')}
        />
      )}

      {route === 'app' && !profile && (
        <VerifyJoinFlow
          onBackHome={() => setRoute('landing')}
          onGoLogin={() => setRoute('login')}
          onAccountReady={(newProfile) => {
            setProfile(newProfile);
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
