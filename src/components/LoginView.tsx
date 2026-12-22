import React, { useState } from 'react';
import { ChevronLeft, Loader2, AlertCircle, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import {
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
} from 'firebase/auth';
import { auth } from '../lib/firebase';

interface LoginViewProps {
  onBackHome: () => void;
  onStartJoin: () => void;
  onSignedIn: (uid: string, email: string | null) => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  onBackHome,
  onStartJoin,
  onSignedIn,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [resetMode, setResetMode] = useState(false);
  const [resetSent, setResetSent] = useState('');

  const formatAuthError = (err: unknown): string => {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/operation-not-allowed') {
      return 'Email/Password sign-in is not enabled yet in Firebase Console. Use Continue with Google below or enable Email/Password under Authentication → Sign-in method.';
    }
    if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
      return 'Incorrect email or password. New to CampusTalk? Verify your Student ID to join.';
    }
    if (code === 'auth/invalid-email') {
      return 'Please enter a valid email address.';
    }
    if (code === 'auth/too-many-requests') {
      return 'Too many attempts. Please wait a few minutes before trying again.';
    }
    if (code === 'auth/network-request-failed') {
      return 'Network error. Please check your internet connection and try again.';
    }
    if (code === 'auth/popup-blocked') {
      return 'Sign-in popup was blocked by your browser. Please allow popups or use Email login.';
    }
    if (code === 'auth/unauthorized-domain') {
      return 'This domain is not authorized yet in Firebase Console (Authentication → Settings → Authorized domains).';
    }
    return (err as Error)?.message || 'Sign-in failed. Please try again.';
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setResetSent('');
    setLoading(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      onSignedIn(cred.user.uid, cred.user.email);
    } catch (err: unknown) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setResetSent('');
    const cleanEmail = email.trim();
    if (!cleanEmail.includes('@')) {
      setError('Enter your registered email address first.');
      return;
    }
    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      setResetSent(`Password reset link sent to ${cleanEmail}. Please check your inbox and spam folder.`);
    } catch (err: unknown) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError('');
    setResetSent('');
    setLoading(true);
    try {
      const cred = await signInWithPopup(auth, new GoogleAuthProvider());
      onSignedIn(cred.user.uid, cred.user.email);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setError(formatAuthError(err));
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen py-10 px-5 sm:px-7 flex flex-col justify-center">
      <div className="max-w-md w-full mx-auto">
        <button
          onClick={onBackHome}
          className="inline-flex items-center gap-2 text-sm font-semibold text-[#bdc7df] hover:text-white transition-colors mb-7 cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Back to home</span>
        </button>

        <div className="ct-card rounded-3xl p-7 sm:p-8 ct-enter">
          <h1 className="font-display font-extrabold text-3xl text-white tracking-tight">
            Welcome <span className="ct-grad-text">back</span>
          </h1>
          <p className="text-sm text-[#a8b2ca] mt-1.5 mb-6">
            Sign in to rejoin your Two Strangers conversations, campus circles, and friends.
          </p>

          <form onSubmit={resetMode ? handlePasswordReset : handleEmailLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-[#dce3f5] mb-1.5">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                required
                className="w-full rounded-xl bg-[#070d1d] border border-white/15 px-4 py-3 text-sm text-white placeholder-[#74809c] focus:outline-none focus:border-[#9278ff]"
              />
            </div>

            {!resetMode && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-bold text-[#dce3f5]">Password</label>
                  <button
                    type="button"
                    onClick={() => {
                      setResetMode(true);
                      setError('');
                      setResetSent('');
                    }}
                    className="text-[11px] font-semibold text-[#b7a7ff] hover:text-white cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showPass ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    autoComplete="current-password"
                    required
                    className="w-full rounded-xl bg-[#070d1d] border border-white/15 pl-4 pr-11 py-3 text-sm text-white placeholder-[#74809c] focus:outline-none focus:border-[#9278ff]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    aria-label="Toggle password visibility"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#a8b2ca] hover:text-white cursor-pointer"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#ff8eb2]/10 border border-[#ff8eb2]/30 text-xs text-[#ffc4d6]">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {resetSent && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#6ee7c2]/12 border border-[#6ee7c2]/30 text-xs text-[#9ef3d5]">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{resetSent}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="ct-btn-primary w-full py-3.5 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{resetMode ? 'Send reset link' : 'Log in'}</span>
            </button>

            {resetMode && (
              <button
                type="button"
                onClick={() => {
                  setResetMode(false);
                  setError('');
                  setResetSent('');
                }}
                className="w-full py-2 text-xs font-bold text-[#a8b2ca] hover:text-white cursor-pointer"
              >
                ← Back to password login
              </button>
            )}
          </form>

          <div className="flex items-center gap-3 my-5 text-xs text-[#8e9bb7]">
            <div className="h-px flex-1 bg-white/10" />
            <span>or</span>
            <div className="h-px flex-1 bg-white/10" />
          </div>

          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={loading}
            className="w-full py-3 rounded-xl text-sm font-bold text-white bg-white/[0.06] border border-white/15 hover:bg-white/[0.12] transition-colors cursor-pointer disabled:opacity-50"
          >
            Continue with Google
          </button>

          <p className="text-xs text-[#a8b2ca] text-center mt-6">
            New to CampusTalk?{' '}
            <button onClick={onStartJoin} className="text-[#b7a7ff] font-bold hover:text-white cursor-pointer">
              Verify Student ID & Join →
            </button>
          </p>
        </div>
      </div>
    </div>
  );
};
