import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ChevronLeft,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
  Smartphone,
  Laptop,
  Upload,
  AlertCircle,
  Lock,
  ArrowRight,
  RefreshCw,
  ZoomIn,
} from 'lucide-react';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithPopup,
} from 'firebase/auth';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { getApiUrl } from '../lib/endpoints';
import { checkSlang } from '../shared/slangFilter';
import { DEPARTMENTS, UNIVERSITY_DIRECTORY } from '../shared/universities';
import type { PublicProfile, VerificationResult } from '../types';

interface VerifyJoinFlowProps {
  onBackHome: () => void;
  onGoLogin: () => void;
  onAccountReady: (profile: PublicProfile) => void;
}

type Step = 1 | 2 | 3;

export const VerifyJoinFlow: React.FC<VerifyJoinFlowProps> = ({
  onBackHome,
  onGoLogin,
  onAccountReady,
}) => {
  const [step, setStep] = useState<Step>(1);
  const [isMobile, setIsMobile] = useState(false);

  // Step 1: Camera / Upload & verification
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [imageMime, setImageMime] = useState<'image/jpeg' | 'image/png' | 'image/webp'>('image/jpeg');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraZoom, setCameraZoom] = useState<1 | 1.5>(1);
  const [cameraError, setCameraError] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState('');
  const [result, setResult] = useState<VerificationResult | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Step 2: Review editable campus metadata
  const [selectedUni, setSelectedUni] = useState('');
  const [department, setDepartment] = useState('');

  // Step 3: Account creation
  const [nickname, setNickname] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [creating, setCreating] = useState(false);
  const [authError, setAuthError] = useState('');
  const [needsConsoleGuide, setNeedsConsoleGuide] = useState(false);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setCameraLoading(false);
    setCameraReady(false);
    setCameraZoom(1);
  };

  useEffect(() => {
    const mobileQuery =
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
      window.matchMedia('(max-width: 768px)').matches;
    setIsMobile(mobileQuery);
    return () => {
      stopCamera();
    };
  }, []);

  // Attach MediaStream reliably once <video> mounts — eliminates first-click black flash & glitch
  useEffect(() => {
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!cameraActive || !video || !stream) return;

    video.srcObject = stream;
    const handleReady = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        setCameraReady(true);
        setCameraLoading(false);
      }
    };
    video.addEventListener('loadedmetadata', handleReady);
    video.addEventListener('canplay', handleReady);
    video.play().then(handleReady).catch(() => {});

    return () => {
      video.removeEventListener('loadedmetadata', handleReady);
      video.removeEventListener('canplay', handleReady);
    };
  }, [cameraActive]);

  const startCamera = async () => {
    if (cameraLoading) return;
    setCameraError('');
    setVerifyError('');
    setCameraReady(false);
    setCameraLoading(true);
    setCameraActive(true);
    setCameraZoom(1);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920, min: 1280 },
          height: { ideal: 1080, min: 720 },
          aspectRatio: { ideal: 16 / 10 },
        },
        audio: false,
      });

      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
        try {
          const caps = videoTrack.getCapabilities() as MediaTrackCapabilities & {
            focusMode?: string[];
          };
          if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
            await videoTrack.applyConstraints({
              advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
            });
          }
        } catch {
          // Device does not support continuous focus constraint; keep default autofocus
        }
      }

      streamRef.current = stream;
      // If <video> is already mounted, attach immediately; effect also handles mount timing
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => {});
      }
    } catch {
      stopCamera();
      setCameraError('Camera access was denied or unavailable. Please allow camera permission or upload a clear photo of your ID.');
    }
  };

  // Optimize captured/uploaded image to keep small text razor-sharp while staying well under serverless body limits
  const optimizeImageForScan = (
    source: HTMLVideoElement | HTMLImageElement,
    srcW: number,
    srcH: number,
    zoomFactor = 1
  ): string => {
    const cropW = zoomFactor > 1 ? srcW / zoomFactor : srcW;
    const cropH = zoomFactor > 1 ? srcH / zoomFactor : srcH;
    const cropX = (srcW - cropW) / 2;
    const cropY = (srcH - cropH) / 2;

    const maxEdge = 1920;
    const scale = Math.min(1, maxEdge / Math.max(cropW, cropH));
    const outW = Math.max(1, Math.round(cropW * scale));
    const outH = Math.max(1, Math.round(cropH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, cropX, cropY, cropW, cropH, 0, 0, outW, outH);
    return canvas.toDataURL('image/jpeg', 0.92);
  };

  const captureFromCamera = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !cameraReady) {
      setCameraError('Camera is still focusing. Wait a moment and try again.');
      return;
    }
    const dataUrl = optimizeImageForScan(video, video.videoWidth, video.videoHeight, cameraZoom);
    if (!dataUrl) {
      setCameraError('Could not capture a frame from the camera. Please try again.');
      return;
    }
    setImageDataUrl(dataUrl);
    setImageMime('image/jpeg');
    setResult(null);
    setVerifyError('');
    stopCamera();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setVerifyError('Please upload a JPG, PNG, or WEBP image.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setVerifyError('Please upload an image smaller than 10 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const rawUrl = reader.result;
      const img = new Image();
      img.onload = () => {
        const optimized = optimizeImageForScan(img, img.naturalWidth, img.naturalHeight, 1);
        setImageDataUrl(optimized || rawUrl);
        setImageMime(optimized ? 'image/jpeg' : (file.type as 'image/jpeg' | 'image/png' | 'image/webp'));
        setResult(null);
        setVerifyError('');
      };
      img.onerror = () => {
        setImageDataUrl(rawUrl);
        setImageMime(file.type as 'image/jpeg' | 'image/png' | 'image/webp');
        setResult(null);
        setVerifyError('');
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  };

  const runVerification = async () => {
    if (!imageDataUrl) {
      setVerifyError('Please scan or upload your Student ID card first.');
      return;
    }
    setVerifying(true);
    setVerifyError('');
    try {
      const resp = await fetch(getApiUrl('/api/verify-id'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: imageDataUrl,
          mimeType: imageMime,
        }),
      });
      const contentType = resp.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        setVerifyError(
          resp.status === 404
            ? 'Verification endpoint (/api/verify-id) was not found on this host. Make sure you deployed with Vercel/Netlify functions or the Node server enabled.'
            : 'Verification service returned an unexpected response. Please check that GEMINI_API_KEY is configured in your host environment variables and try again.'
        );
        return;
      }
      const data = (await resp.json()) as VerificationResult & { error?: string };
      if (!resp.ok) {
        setVerifyError(data.error || 'Verification service could not process this image.');
        return;
      }
      setResult(data);
      if (data.verified && data.matchedUniversity) {
        setSelectedUni(data.matchedUniversity.name);
        setDepartment(data.department || '');
        setStep(2);
      } else {
        setVerifyError(
          data.failureReason || 'We could not confirm this as a currently active Bangladesh university student ID.'
        );
      }
    } catch {
      setVerifyError('Network error while checking your Student ID. Please verify your internet connection and host API settings, then try again.');
    } finally {
      setVerifying(false);
    }
  };

  const persistNewStudent = async (uid: string, accountEmail: string) => {
    const cleanNickname = nickname.trim();
    const uni = selectedUni || result?.matchedUniversity?.name || UNIVERSITY_DIRECTORY[0].name;
    const dept = department.trim() || 'Other';
    const gradYear = result?.graduationYear && result.graduationYear >= 2024 ? result.graduationYear : new Date().getFullYear() + 2;

    const publicProfile: PublicProfile = {
      uid,
      nickname: cleanNickname.slice(0, 24),
      university: uni.slice(0, 120),
      department: dept.slice(0, 100),
      bio: '',
      interests: [],
      customInterests: [],
      showUniversityInGlobal: false,
      showInterestsInGlobal: false,
      verified: true,
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'users', uid), {
      uid,
      email: accountEmail.slice(0, 120),
      studentIdMasked: result?.studentIdMasked || 'Verified',
      university: uni.slice(0, 120),
      department: dept.slice(0, 100),
      graduationYear: gradYear,
      verified: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'profiles', uid), {
      ...publicProfile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();

    // Clear ID preview from memory immediately after account setup
    setImageDataUrl(null);
    onAccountReady(publicProfile);
  };

  const handleEmailSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setNeedsConsoleGuide(false);

    const nickCheck = checkSlang(nickname);
    if (nickCheck.blocked) {
      setAuthError('Nickname contains restricted language. Please choose another nickname.');
      return;
    }
    if (nickname.trim().length < 2 || nickname.trim().length > 24) {
      setAuthError('Choose an anonymous nickname between 2 and 24 characters.');
      return;
    }

    const existingUser = auth.currentUser;
    if (!existingUser) {
      if (!email.trim().includes('@')) {
        setAuthError('Enter a valid email address.');
        return;
      }
      if (password.length < 8) {
        setAuthError('Password must be at least 8 characters long.');
        return;
      }
    }

    setCreating(true);
    try {
      if (existingUser) {
        await persistNewStudent(existingUser.uid, existingUser.email || email.trim());
        return;
      }
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await persistNewStudent(cred.user.uid, cred.user.email || email.trim());
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setNeedsConsoleGuide(true);
        setAuthError(
          'Email/Password sign-up is not yet enabled in your Firebase project. Enable it in Firebase Console or continue instantly with Google below.'
        );
      } else if (code === 'auth/email-already-in-use') {
        setAuthError('This email already has an account. Please use Log in instead.');
      } else if (code === 'auth/weak-password') {
        setAuthError('Password is too weak. Use at least 8 characters with letters and numbers.');
      } else if (code === 'auth/invalid-email') {
        setAuthError('Please enter a valid email address.');
      } else if (code === 'auth/too-many-requests') {
        setAuthError('Too many attempts. Please wait a few minutes and try again.');
      } else if (code === 'auth/network-request-failed') {
        setAuthError('Network error while creating your account. Check your connection and try again.');
      } else {
        setAuthError((err as Error)?.message || 'Could not create your account right now.');
      }
    } finally {
      setCreating(false);
    }
  };

  const handleGoogleSignup = async () => {
    setAuthError('');
    const nickCheck = checkSlang(nickname);
    if (nickCheck.blocked) {
      setAuthError('Nickname contains restricted language. Please choose another nickname.');
      return;
    }
    if (nickname.trim().length < 2 || nickname.trim().length > 24) {
      setAuthError('First choose your anonymous nickname (2–24 characters), then continue with Google.');
      return;
    }

    setCreating(true);
    try {
      if (auth.currentUser) {
        await persistNewStudent(auth.currentUser.uid, auth.currentUser.email || '');
        return;
      }
      const provider = new GoogleAuthProvider();
      const cred = await signInWithPopup(auth, provider);
      await persistNewStudent(cred.user.uid, cred.user.email || '');
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-blocked') {
        setAuthError('Popup was blocked by your browser. Please allow popups or use Email sign-up above.');
      } else if (code === 'auth/unauthorized-domain') {
        setAuthError('This domain is not authorized yet in Firebase Console (Authentication → Settings → Authorized domains).');
      } else if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setAuthError((err as Error)?.message || 'Google sign-in failed. Please try again.');
      }
    } finally {
      setCreating(false);
    }
  };

  const nickSlang = checkSlang(nickname);

  return (
    <div className="min-h-screen py-8 sm:py-12 px-5 sm:px-7">
      <div className="max-w-3xl mx-auto">
        {/* Top return strip */}
        <div className="flex items-center justify-between mb-8">
          <button
            onClick={step === 1 ? onBackHome : () => setStep((s) => (s - 1) as Step)}
            className="inline-flex items-center gap-2 text-sm font-semibold text-[#bdc7df] hover:text-white transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>{step === 1 ? 'Back to home' : 'Back'}</span>
          </button>

          <button
            onClick={onGoLogin}
            className="text-xs font-bold text-[#b7a7ff] hover:text-white transition-colors cursor-pointer"
          >
            Already have an account? Log in
          </button>
        </div>

        {/* Step progress strip */}
        <div className="grid grid-cols-3 gap-2 mb-8">
          {[
            { id: 1, label: 'Verify Student ID' },
            { id: 2, label: 'Review details' },
            { id: 3, label: 'Create account' },
          ].map((item) => (
            <div key={item.id} className="space-y-2">
              <div
                className={`h-1.5 rounded-full transition-colors ${
                  step >= item.id ? 'bg-gradient-to-r from-[#9278ff] to-[#54b8ff]' : 'bg-white/10'
                }`}
              />
              <div className={`text-xs font-semibold ${step >= item.id ? 'text-[#f5f7ff]' : 'text-[#7f8ba8]'}`}>
                {item.label}
              </div>
            </div>
          ))}
        </div>

        {/* STEP 1: Scan or Upload Student ID */}
        {step === 1 && (
          <div className="ct-card rounded-3xl p-6 sm:p-9 ct-enter">
            <div className="flex items-start justify-between gap-4 mb-6">
              <div>
                <h1 className="font-display font-extrabold text-3xl sm:text-4xl text-white tracking-tight">
                  Show your <span className="ct-grad-text">Student ID</span>
                </h1>
                <p className="text-sm text-[#a8b2ca] mt-2 leading-relaxed max-w-xl">
                  We verify your university against our Bangladesh database, check that your graduation year is currently active, and confirm card authenticity markers.
                </p>
              </div>
              <div className="hidden sm:flex items-center gap-1.5 text-xs font-semibold text-[#c8baff] bg-[#9278ff]/15 border border-[#9278ff]/30 px-3 py-1.5 rounded-xl shrink-0">
                {isMobile ? <Smartphone className="w-3.5 h-3.5" /> : <Laptop className="w-3.5 h-3.5" />}
                <span>{isMobile ? 'Mobile scan' : 'Laptop upload'}</span>
              </div>
            </div>

            {/* Privacy Assurance Notice */}
            <div className="flex items-start gap-3 p-4 rounded-2xl bg-[#6ee7c2]/[0.08] border border-[#6ee7c2]/25 mb-6">
              <ShieldCheck className="w-5 h-5 text-[#6ee7c2] shrink-0 mt-0.5" />
              <div className="text-xs leading-relaxed text-[#d8f7ec]">
                <span className="font-bold text-[#9ef3d5]">Privacy first:</span> We do{' '}
                <strong>not</strong> check your face, take a selfie, or store your Student ID photo or personal details. We only confirm whether you are an active student.
              </div>
            </div>

            {/* Primary action adapts to Mobile (Camera) vs Laptop (Upload) */}
            {isMobile ? (
              <div className="space-y-4">
                {!cameraActive && !imageDataUrl && (
                  <button
                    onClick={startCamera}
                    className="w-full py-12 px-6 rounded-2xl border-2 border-dashed border-[#9278ff]/50 bg-[#9278ff]/[0.08] hover:bg-[#9278ff]/[0.14] transition-colors flex flex-col items-center justify-center text-center cursor-pointer"
                  >
                    <div className="w-14 h-14 rounded-2xl bg-[#9278ff]/25 text-[#d7cbff] flex items-center justify-center mb-4">
                      <Camera className="w-7 h-7" />
                    </div>
                    <div className="text-base font-bold text-white">Scan Student ID with Camera</div>
                    <div className="text-xs text-[#a8b2ca] mt-1">
                      Align the front of your card inside the frame
                    </div>
                  </button>
                )}

                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 text-xs font-bold text-[#b7a7ff] hover:text-white cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Or upload a photo from gallery</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {!cameraActive && !imageDataUrl && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full py-12 px-6 rounded-2xl border-2 border-dashed border-[#9278ff]/50 bg-[#9278ff]/[0.08] hover:bg-[#9278ff]/[0.14] transition-colors flex flex-col items-center justify-center text-center cursor-pointer"
                  >
                    <div className="w-14 h-14 rounded-2xl bg-[#9278ff]/25 text-[#d7cbff] flex items-center justify-center mb-4">
                      <Upload className="w-7 h-7" />
                    </div>
                    <div className="text-base font-bold text-white">Upload Student ID Image</div>
                    <div className="text-xs text-[#a8b2ca] mt-1">
                      JPG, PNG, or WEBP · Clear photo of the front of your card (max 8 MB)
                    </div>
                  </button>
                )}

                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={cameraActive ? stopCamera : startCamera}
                    className="inline-flex items-center gap-2 text-xs font-bold text-[#b7a7ff] hover:text-white cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>{cameraActive ? 'Stop camera' : 'Or scan using webcam / camera'}</span>
                  </button>
                </div>
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              className="hidden"
            />

            {/* Live Camera Feed — wide landscape CR80 ID card viewfinder with smooth loading & zoom */}
            {cameraActive && (
              <div className="mt-5 space-y-3">
                <div className="relative w-full aspect-[16/10] rounded-2xl overflow-hidden bg-[#050914] border border-white/15">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className={`w-full h-full object-contain origin-center transition-all duration-200 ${
                      cameraZoom > 1 ? 'scale-150' : 'scale-100'
                    } ${cameraReady ? 'opacity-100' : 'opacity-0'}`}
                  />

                  {/* Loading state until first video frame renders (eliminates black flash/glitch) */}
                  {cameraLoading && !cameraReady && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-[#c6d0e8]">
                      <Loader2 className="w-6 h-6 animate-spin text-[#9278ff]" />
                      <span>Starting wide camera…</span>
                    </div>
                  )}

                  {/* Wide Student ID card guide box (standard landscape CR80 aspect ratio) */}
                  {cameraReady && (
                    <>
                      <div className="absolute inset-0 flex items-center justify-center p-3 sm:p-5 pointer-events-none">
                        <div className="w-full max-w-[94%] aspect-[1.586/1] border-2 border-[#6ee7c2]/85 rounded-2xl shadow-[0_0_0_9999px_rgba(5,9,20,0.28)]" />
                      </div>
                      <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-black/65 backdrop-blur-sm text-[11px] font-semibold text-[#e6eaff] whitespace-nowrap pointer-events-none">
                        Keep full Student ID inside the wide frame
                      </div>
                    </>
                  )}
                </div>
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={captureFromCamera}
                    disabled={!cameraReady}
                    className="ct-btn-primary flex-1 min-w-[160px] py-3 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Camera className="w-4 h-4" />
                    <span>{cameraReady ? 'Capture ID Card' : 'Focusing…'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCameraZoom((z) => (z === 1 ? 1.5 : 1))}
                    disabled={!cameraReady}
                    className="inline-flex items-center gap-1.5 px-3.5 py-3 rounded-xl text-xs font-bold bg-white/[0.06] border border-white/15 text-[#dce3f5] hover:bg-white/12 cursor-pointer disabled:opacity-50"
                    title="Toggle camera zoom for distant text"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                    <span>{cameraZoom === 1 ? '1× Wide' : '1.5× Zoom'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="px-4 py-3 rounded-xl text-sm font-bold bg-white/5 border border-white/12 text-white hover:bg-white/10 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {cameraError && (
              <div className="mt-4 flex items-start gap-2.5 p-3.5 rounded-xl bg-[#ffd27a]/10 border border-[#ffd27a]/30 text-xs text-[#f6e0ae]">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{cameraError}</span>
              </div>
            )}

            {/* Preview Captured/Uploaded Image */}
            {imageDataUrl && !cameraActive && (
              <div className="mt-5 space-y-4">
                <div className="rounded-2xl overflow-hidden border border-white/15 bg-[#060b18] p-3">
                  <img
                    src={imageDataUrl}
                    alt="Student ID preview"
                    className="max-h-64 mx-auto rounded-xl object-contain"
                  />
                </div>
                <div className="flex flex-wrap gap-3">
                  <button
                    onClick={runVerification}
                    disabled={verifying}
                    className="ct-btn-primary flex-1 inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl text-sm font-bold cursor-pointer"
                  >
                    {verifying ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Checking Student ID…</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4" />
                        <span>Verify Student Status</span>
                      </>
                    )}
                  </button>
                  <button
                    onClick={() => {
                      setImageDataUrl(null);
                      setVerifyError('');
                      setResult(null);
                    }}
                    disabled={verifying}
                    className="inline-flex items-center gap-2 px-4 py-3.5 rounded-xl text-sm font-semibold text-[#e6eaff] bg-white/5 border border-white/12 hover:bg-white/10 cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>Retake / Replace</span>
                  </button>
                </div>
              </div>
            )}

            {verifyError && (
              <div className="mt-5 flex items-start gap-3 p-4 rounded-2xl bg-[#ff8eb2]/10 border border-[#ff8eb2]/30 text-sm text-[#ffc4d6]">
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-white mb-0.5">Could not verify this Student ID</div>
                  <div className="text-xs leading-relaxed">{verifyError}</div>
                </div>
              </div>
            )}

            {/* Quick feedback if card read partially */}
            {result && !result.verified && (
              <div className="mt-4 p-4 rounded-2xl bg-white/[0.04] border border-white/10 text-xs text-[#c6d0e8] space-y-1">
                <div>University detected: <b className="text-white">{result.detectedUniversityName || 'Not clearly legible'}</b></div>
                <div>Graduation / validity year: <b className="text-white">{result.graduationYear || 'Not detected'}</b></div>
                <div>Authenticity check: <b className="text-white capitalize">{result.authenticityLevel}</b></div>
              </div>
            )}
          </div>
        )}

        {/* STEP 2: Review Extracted Verification Data */}
        {step === 2 && result && (
          <div className="ct-card rounded-3xl p-6 sm:p-9 ct-enter">
            <div className="flex items-center gap-3 mb-5">
              <div className="w-12 h-12 rounded-2xl bg-[#6ee7c2]/20 text-[#6ee7c2] flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h2 className="font-display font-extrabold text-2xl sm:text-3xl text-white">
                  Student status verified
                </h2>
                <p className="text-xs text-[#9ef3d5] mt-0.5">{result.privacyNote}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 my-6">
              <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10">
                <div className="text-[11px] text-[#a8b2ca]">Matched university</div>
                <div className="text-sm font-bold text-white mt-1">
                  {result.matchedUniversity?.name || result.detectedUniversityName}
                </div>
                <div className="text-[11px] text-[#9ef3d5] mt-1">
                  {result.matchedUniversity?.type} · Bangladesh register match
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10">
                <div className="text-[11px] text-[#a8b2ca]">Student ID (masked)</div>
                <div className="text-sm font-bold text-white mt-1 tabular-nums">
                  {result.studentIdMasked}
                </div>
                <div className="text-[11px] text-[#a8b2ca] mt-1">
                  Never shown to other students
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10">
                <div className="text-[11px] text-[#a8b2ca]">Graduation / valid timeline</div>
                <div className="text-sm font-bold text-white mt-1 tabular-nums">
                  {result.graduationYear} {result.validThroughLabel ? `(${result.validThroughLabel})` : ''}
                </div>
                <div className="text-[11px] text-[#9ef3d5] mt-1">Active running student</div>
              </div>

              <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10">
                <div className="text-[11px] text-[#a8b2ca]">Card authenticity check</div>
                <div className="text-sm font-bold text-white mt-1 capitalize">
                  {result.authenticityLevel} confidence
                </div>
                <div className="text-[11px] text-[#a8b2ca] mt-1 truncate">
                  {result.authenticitySignals.join(' · ') || 'Official card layout & seal verified'}
                </div>
              </div>
            </div>

            <div className="space-y-4 mb-7">
              <div>
                <label className="block text-xs font-bold text-[#dce3f5] mb-1.5">
                  Department (you can edit this anytime in Profile)
                </label>
                <select
                  value={DEPARTMENTS.includes(department) ? department : department ? 'Other' : ''}
                  onChange={(e) => setDepartment(e.target.value)}
                  className="w-full rounded-xl bg-[#070d1d] border border-white/15 px-4 py-3 text-sm text-white focus:outline-none focus:border-[#9278ff]"
                >
                  <option value="">Select your department</option>
                  {DEPARTMENTS.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              onClick={() => setStep(3)}
              className="ct-btn-primary w-full inline-flex items-center justify-center gap-2 py-3.5 rounded-xl text-sm font-bold cursor-pointer"
            >
              <span>Continue to create account</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* STEP 3: Create Email/Password Account (or Google) + Anonymous Nickname */}
        {step === 3 && (
          <div className="ct-card rounded-3xl p-6 sm:p-9 ct-enter">
            <div className="flex items-center gap-2 text-xs text-[#9ef3d5] mb-2">
              <CheckCircle2 className="w-4 h-4" />
              <span>{selectedUni} verified</span>
            </div>
            <h2 className="font-display font-extrabold text-2xl sm:text-3xl text-white">
              Create your <span className="ct-grad-text">CampusTalk account</span>
            </h2>
            <p className="text-sm text-[#a8b2ca] mt-1.5 mb-6">
              Your email and password stay private. Other students only see the anonymous nickname you pick here.
            </p>

            <form onSubmit={handleEmailSignup} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#dce3f5] mb-1.5">
                  Anonymous nickname
                </label>
                <input
                  type="text"
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  maxLength={24}
                  placeholder="e.g. Moonlight27"
                  className="w-full rounded-xl bg-[#070d1d] border border-white/15 px-4 py-3 text-sm text-white placeholder-[#74809c] focus:outline-none focus:border-[#9278ff]"
                  required
                />
                {nickSlang.blocked && (
                  <p className="text-xs text-[#ff8eb2] mt-1">{nickSlang.reason}</p>
                )}
              </div>

              {auth.currentUser ? (
                <div className="p-4 rounded-xl bg-[#6ee7c2]/10 border border-[#6ee7c2]/25 text-xs text-[#d8f7ec]">
                  Signed in as <strong className="text-white">{auth.currentUser.email || 'Verified account'}</strong>. Just pick your anonymous nickname above to finish setup.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-[#dce3f5] mb-1.5">
                      Your email
                    </label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      autoComplete="email"
                      className="w-full rounded-xl bg-[#070d1d] border border-white/15 px-4 py-3 text-sm text-white placeholder-[#74809c] focus:outline-none focus:border-[#9278ff]"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#dce3f5] mb-1.5">
                      New password
                    </label>
                    <div className="relative">
                      <input
                        type={showPass ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="At least 8 characters"
                        autoComplete="new-password"
                        minLength={8}
                        className="w-full rounded-xl bg-[#070d1d] border border-white/15 pl-4 pr-11 py-3 text-sm text-white placeholder-[#74809c] focus:outline-none focus:border-[#9278ff]"
                        required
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
                </div>
              )}

              {authError && (
                <div className="p-3.5 rounded-xl bg-[#ff8eb2]/10 border border-[#ff8eb2]/30 text-xs text-[#ffc4d6] space-y-1.5">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{authError}</span>
                  </div>
                  {needsConsoleGuide && (
                    <div className="pl-6 text-[#ffd27a]">
                      In Firebase Console → Authentication → Sign-in method, turn on <strong>Email/Password</strong> to activate email sign-up.
                    </div>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={creating || nickSlang.blocked}
                className="ct-btn-primary w-full py-3.5 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {creating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{auth.currentUser ? 'Finishing setup…' : 'Creating account…'}</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4" />
                    <span>{auth.currentUser ? 'Finish & Enter CampusTalk' : 'Create Account & Enter CampusTalk'}</span>
                  </>
                )}
              </button>
            </form>

            {!auth.currentUser && (
              <>
                <div className="flex items-center gap-3 my-5 text-xs text-[#8e9bb7]">
                  <div className="h-px flex-1 bg-white/10" />
                  <span>or</span>
                  <div className="h-px flex-1 bg-white/10" />
                </div>

                <button
                  type="button"
                  onClick={handleGoogleSignup}
                  disabled={creating || nickSlang.blocked}
                  className="w-full py-3 rounded-xl text-sm font-bold text-white bg-white/[0.06] border border-white/15 hover:bg-white/[0.12] transition-colors cursor-pointer disabled:opacity-50"
                >
                  Continue with Google
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
