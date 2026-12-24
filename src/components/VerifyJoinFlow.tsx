import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ChevronLeft,
  Loader2,
  ShieldCheck,
  Smartphone,
  Laptop,
  Upload,
  AlertCircle,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import { api, ApiError, compressImageForScan, enhanceCanvasForScan } from '../lib/api';
import { checkSlang } from '../shared/slangFilter';
import { DEPARTMENTS } from '../shared/universities';
import type { PublicProfile, SessionInfo, VerificationResult } from '../types';

interface VerifyJoinFlowProps {
  onBackHome: () => void;
  onEntered: (profile: PublicProfile, sessionInfo: SessionInfo) => void;
}

type Step = 1 | 2;

export const VerifyJoinFlow: React.FC<VerifyJoinFlowProps> = ({
  onBackHome,
  onEntered,
}) => {
  const [step, setStep] = useState<Step>(1);
  const [isMobile, setIsMobile] = useState(false);

  // Step 1: Fast Camera / Any-Photo Student ID check (proof of human)
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [imageMime, setImageMime] = useState<string>('image/jpeg');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState('');
  const [result, setResult] = useState<VerificationResult | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Step 2: Confirm campus & pick anonymous nickname — enter immediately!
  const [department, setDepartment] = useState('');
  const [nickname, setNickname] = useState('');
  const [entering, setEntering] = useState(false);
  const [enterError, setEnterError] = useState('');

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

  // Reliably bind active MediaStream as soon as the <video> element mounts (fixes first-tap blank camera bug)
  useEffect(() => {
    if (!cameraActive || !streamRef.current) return;
    const video = videoRef.current;
    if (!video) return;

    const stream = streamRef.current;
    if (video.srcObject !== stream) {
      video.srcObject = stream;
    }
    video.play().catch(() => {
      // Some mobile browsers trigger play on loadedmetadata
    });
  }, [cameraActive]);

  const startCamera = async () => {
    setCameraError('');
    setVerifyError('');

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        'Camera access is unavailable in this browser. Tap "Upload Any Photo" to scan your Student ID.'
      );
      return;
    }

    stopCamera();
    setCameraLoading(true);
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
      } catch {
        // Fallback for laptops/devices that reject rear-camera constraints
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
      }
      streamRef.current = stream;
      setCameraActive(true);
    } catch {
      setCameraError(
        'Camera permission was denied or unavailable. Tap "Upload Any Photo" to pick a photo from your device.'
      );
    } finally {
      setCameraLoading(false);
    }
  };

  const runScanWithImage = async (dataUrl: string, mimeType: string) => {
    setVerifying(true);
    setVerifyError('');
    try {
      const data = await api.verifyStudentId(dataUrl, mimeType);
      setResult(data);
      if (data.verified && data.matchedUniversity && data.verificationToken) {
        setDepartment(data.program || data.department || '');
        setEnterError('');
        setStep(2);
      } else {
        setVerifyError(
          data.failureReason ||
            'Could not confirm this as an active Bangladesh student ID. Try a brighter photo showing your university, program, ID number, and study period (English or Bangla).'
        );
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setVerifyError(err.message || 'Could not scan this photo. Please try again.');
      } else {
        setVerifyError('Network error while scanning your ID. Check your connection and try again.');
      }
    } finally {
      setVerifying(false);
    }
  };

  const captureFromCamera = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) {
      setCameraError('Camera is warming up — wait a second and tap Capture again.');
      return;
    }
    const maxDim = 800;
    let w = video.videoWidth;
    let h = video.videoHeight;
    if (w > maxDim || h > maxDim) {
      if (w >= h) {
        h = Math.round((h * maxDim) / w);
        w = maxDim;
      } else {
        w = Math.round((w * maxDim) / h);
        h = maxDim;
      }
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, w, h);
    enhanceCanvasForScan(canvas);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.74);
    setImageDataUrl(dataUrl);
    setImageMime('image/jpeg');
    setResult(null);
    setVerifyError('');
    stopCamera();
    await runScanWithImage(dataUrl, 'image/jpeg');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setVerifyError('');
    setResult(null);
    try {
      const optimized = await compressImageForScan(file);
      setImageDataUrl(optimized.dataUrl);
      setImageMime(optimized.mimeType);
      await runScanWithImage(optimized.dataUrl, optimized.mimeType);
    } catch {
      setVerifyError('Could not read that photo. Please try another image.');
    }
  };

  const handleEnter = async (e: React.FormEvent) => {
    e.preventDefault();
    setEnterError('');

    if (!result?.verificationToken) {
      setEnterError('Your ID scan expired. Please scan your Student ID card again.');
      return;
    }

    const cleanNick = nickname.trim();
    if (cleanNick) {
      const nickCheck = checkSlang(cleanNick);
      if (nickCheck.blocked) {
        setEnterError('Nickname contains restricted language. Please choose another nickname.');
        return;
      }
      if (cleanNick.length < 2 || cleanNick.length > 24) {
        setEnterError('Choose an anonymous nickname between 2 and 24 characters.');
        return;
      }
    }

    setEntering(true);
    try {
      const chosenProgram = department.trim() || result.program || result.department || 'Other';
      const data = await api.enterWithStudentId({
        verificationToken: result.verificationToken,
        nickname: cleanNick,
        department: chosenProgram,
        program: chosenProgram,
      });
      setImageDataUrl(null);
      onEntered(data.profile, data.sessionInfo);
    } catch (err) {
      setEnterError((err as Error)?.message || 'Could not enter CampusTalk right now. Please try scanning again.');
    } finally {
      setEntering(false);
    }
  };

  const nickSlang = checkSlang(nickname);

  return (
    <div className="ct-page-verify min-h-[100dvh] py-5 sm:py-10 px-4 sm:px-7 ct-safe-top ct-safe-bottom">
      <div className="max-w-2xl mx-auto">
        <div className="flex items-center justify-between gap-3 mb-6">
          <button
            onClick={step === 1 ? onBackHome : () => setStep(1)}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#c8d2e8] hover:text-white transition-colors cursor-pointer py-1.5"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>{step === 1 ? 'Home' : 'Scan again'}</span>
          </button>

          <span className="text-xs sm:text-sm font-semibold text-[#9ef3d5]">
            No login · No password
          </span>
        </div>

        {/* Simple 2-Step Strip */}
        <div className="grid grid-cols-2 gap-3 mb-6">
          {[
            { id: 1, label: '1. Scan Student ID' },
            { id: 2, label: '2. Pick Nickname & Enter' },
          ].map((item) => (
            <div key={item.id} className="space-y-1.5">
              <div
                className={`h-1.5 rounded-full transition-colors ${
                  step >= item.id ? 'bg-gradient-to-r from-[#9278ff] to-[#54b8ff]' : 'bg-white/10'
                }`}
              />
              <div
                className={`text-xs sm:text-sm font-semibold ${
                  step >= item.id ? 'text-[#f5f7ff]' : 'text-[#8492b0]'
                }`}
              >
                {item.label}
              </div>
            </div>
          ))}
        </div>

        {/* STEP 1: Fast Camera / Any-Photo Scan */}
        {step === 1 && (
          <div className="ct-card rounded-3xl p-5 sm:p-8 ct-swipe-in-left">
            <div className="flex items-start justify-between gap-3 mb-5">
              <div>
                <h1 className="font-display font-extrabold text-2xl sm:text-4xl text-white tracking-tight">
                  Scan your <span className="ct-grad-text">Student ID</span>
                </h1>
                <p className="text-[15px] text-[#b3bfd8] mt-2 leading-relaxed">
                  No signup, no email, no password. Just scan or upload your Student ID card as quick proof you’re a student and jump straight in.
                </p>
              </div>
              <div className="hidden sm:flex items-center gap-1.5 text-xs font-semibold text-[#c8baff] bg-[#9278ff]/15 border border-[#9278ff]/30 px-3 py-1.5 rounded-xl shrink-0">
                {isMobile ? <Smartphone className="w-3.5 h-3.5" /> : <Laptop className="w-3.5 h-3.5" />}
                <span>Fast scan</span>
              </div>
            </div>

            <div className="flex items-start gap-3 p-4 rounded-2xl bg-[#6ee7c2]/[0.08] border border-[#6ee7c2]/25 mb-5">
              <ShieldCheck className="w-5 h-5 text-[#6ee7c2] shrink-0 mt-0.5" />
              <div className="text-sm leading-relaxed text-[#d8f7ec]">
                <strong>Saved only in this browser:</strong> Everything stays on this device until you clear your cookies or browser history. Your ID photo is never stored.
              </div>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />

            {!cameraActive && !imageDataUrl && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <button
                  type="button"
                  onClick={startCamera}
                  disabled={cameraLoading}
                  className="py-8 px-5 rounded-2xl border-2 border-dashed border-[#9278ff]/55 bg-[#9278ff]/[0.1] hover:bg-[#9278ff]/[0.16] transition-colors flex flex-col items-center justify-center text-center cursor-pointer disabled:opacity-60"
                >
                  <div className="w-14 h-14 rounded-2xl bg-[#9278ff]/25 text-[#d7cbff] flex items-center justify-center mb-3">
                    {cameraLoading ? (
                      <Loader2 className="w-7 h-7 animate-spin" />
                    ) : (
                      <Camera className="w-7 h-7" />
                    )}
                  </div>
                  <div className="text-base font-bold text-white">
                    {cameraLoading ? 'Opening Camera…' : 'Open Camera'}
                  </div>
                  <div className="text-xs text-[#b3bfd8] mt-1">English & Bangla ID cards supported</div>
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="py-8 px-5 rounded-2xl border-2 border-dashed border-[#54b8ff]/45 bg-[#54b8ff]/[0.07] hover:bg-[#54b8ff]/[0.13] transition-colors flex flex-col items-center justify-center text-center cursor-pointer"
                >
                  <div className="w-14 h-14 rounded-2xl bg-[#54b8ff]/20 text-[#9ad9ff] flex items-center justify-center mb-3">
                    <Upload className="w-7 h-7" />
                  </div>
                  <div className="text-base font-bold text-white">Upload Any Photo</div>
                  <div className="text-xs text-[#b3bfd8] mt-1">Gallery, screenshot, HEIC, PNG, JPG…</div>
                </button>
              </div>
            )}

            {cameraActive && (
              <div className="mt-4 space-y-3">
                <div className="relative rounded-2xl overflow-hidden bg-black border border-white/15">
                  <video
                    ref={(el) => {
                      videoRef.current = el;
                      if (el && streamRef.current && el.srcObject !== streamRef.current) {
                        el.srcObject = streamRef.current;
                        el.play().catch(() => {});
                      }
                    }}
                    autoPlay
                    playsInline
                    muted
                    onLoadedMetadata={(e) => {
                      e.currentTarget.play().catch(() => {});
                    }}
                    className="w-full h-[56vw] max-h-[360px] object-cover"
                  />
                  <div className="absolute inset-4 sm:inset-8 border-2 border-[#6ee7c2]/80 rounded-2xl pointer-events-none overflow-hidden">
                    <div
                      aria-hidden="true"
                      className="ct-scan-line absolute left-2 right-2 top-0 h-[3px] rounded-full bg-gradient-to-r from-transparent via-[#6ee7c2] to-transparent shadow-[0_0_14px_rgba(110,231,194,0.85)]"
                    />
                  </div>
                </div>
                <div className="flex gap-3">
                  <button
                    onClick={captureFromCamera}
                    className="ct-btn-primary flex-1 py-4 rounded-xl text-base font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Camera className="w-5 h-5" />
                    <span>Capture & Scan</span>
                  </button>
                  <button
                    onClick={stopCamera}
                    className="px-4 py-4 rounded-xl text-sm font-bold bg-white/5 border border-white/12 text-white hover:bg-white/10 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {cameraError && (
              <div className="mt-4 flex items-start gap-2.5 p-4 rounded-xl bg-[#ffd27a]/10 border border-[#ffd27a]/30 text-sm text-[#f6e0ae]">
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <span>{cameraError}</span>
              </div>
            )}

            {imageDataUrl && !cameraActive && (
              <div className="mt-4 space-y-4">
                <div className="rounded-2xl overflow-hidden border border-white/15 bg-[#060b18] p-2.5 relative">
                  <img
                    src={imageDataUrl}
                    alt="Student ID preview"
                    className="max-h-60 w-full mx-auto rounded-xl object-contain"
                  />
                  {verifying && (
                    <div className="absolute inset-0 bg-[#080e1e]/75 backdrop-blur-xs flex flex-col items-center justify-center gap-2.5 rounded-2xl">
                      <Loader2 className="w-9 h-9 text-[#9278ff] animate-spin" />
                      <span className="text-sm font-bold text-white">Checking Student ID…</span>
                    </div>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row gap-3">
                  <button
                    onClick={() => runScanWithImage(imageDataUrl, imageMime)}
                    disabled={verifying}
                    className="ct-btn-primary flex-1 inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl text-[15px] font-bold cursor-pointer"
                  >
                    {verifying ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Checking…</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4" />
                        <span>Scan Again</span>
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
                    className="inline-flex items-center justify-center gap-2 px-4 py-3.5 rounded-xl text-sm font-semibold text-[#e6eaff] bg-white/6 border border-white/14 hover:bg-white/12 cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>Choose another photo</span>
                  </button>
                </div>
              </div>
            )}

            {verifyError && (
              <div className="mt-4 flex items-start gap-3 p-4 rounded-2xl bg-[#ff8eb2]/10 border border-[#ff8eb2]/30 text-sm text-[#ffc4d6]">
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-white mb-0.5">Could not verify this ID</div>
                  <div className="leading-relaxed">{verifyError}</div>
                </div>
              </div>
            )}

            {result && !result.verified && (
              <div className="mt-4 p-4 rounded-2xl bg-white/[0.04] border border-white/10 text-sm text-[#c6d0e8] space-y-1">
                <div>Name: <b className="text-white">{result.studentName || 'Not detected'}</b></div>
                <div>Program: <b className="text-white">{result.program || result.department || 'Not detected'}</b></div>
                <div>University: <b className="text-white">{result.detectedUniversityName || 'Not detected'}</b></div>
                <div>Student ID: <b className="text-white">{result.rawStudentId || 'Not detected'}</b></div>
                <div>Validity / Study period: <b className="text-white">{result.studyPeriod || result.graduationYear || 'Not detected'}</b></div>
              </div>
            )}
          </div>
        )}

        {/* STEP 2: Confirm University & Pick Nickname — Enter Straight In! */}
        {step === 2 && result && (
          <form onSubmit={handleEnter} className="ct-card rounded-3xl p-5 sm:p-8 ct-swipe-in-right space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-[#6ee7c2]/20 text-[#6ee7c2] flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h2 className="font-display font-extrabold text-2xl sm:text-3xl text-white">
                  You’re Verified!
                </h2>
                <p className="text-xs sm:text-sm text-[#9ef3d5] mt-0.5">
                  No email or password needed. Your ID photo was not saved.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10">
                <div className="text-xs text-[#a8b2ca]">Name</div>
                <div className="text-sm sm:text-[15px] font-bold text-white mt-1">
                  {result.studentName || 'Verified Student'}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10">
                <div className="text-xs text-[#a8b2ca]">Student ID</div>
                <div className="text-sm sm:text-[15px] font-bold text-white mt-1 tabular-nums">
                  {result.rawStudentId || result.studentIdMasked}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10 sm:col-span-2">
                <div className="text-xs text-[#a8b2ca]">University</div>
                <div className="text-sm sm:text-[15px] font-bold text-white mt-1">
                  {result.matchedUniversity?.name || result.detectedUniversityName}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10">
                <div className="text-xs text-[#a8b2ca]">Program</div>
                <div className="text-sm sm:text-[15px] font-bold text-white mt-1">
                  {result.program || result.department || 'Not specified'}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-white/[0.04] border border-white/10">
                <div className="text-xs text-[#a8b2ca]">Validity / Study Period</div>
                <div className="text-sm sm:text-[15px] font-bold text-white mt-1 tabular-nums">
                  {result.studyPeriod || `Expected ${result.graduationYear}`}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-sm font-bold text-[#dce3f5] mb-1.5">
                Anonymous nickname (leave blank for a random one)
              </label>
              <input
                type="text"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                maxLength={24}
                placeholder="e.g. Moonlight27"
                className="w-full rounded-xl bg-[#070d1d] border border-white/15 px-4 py-3.5 text-base text-white placeholder-[#74809c] focus:outline-none focus:border-[#9278ff]"
              />
              {nickSlang.blocked && (
                <p className="text-xs text-[#ff8eb2] mt-1">{nickSlang.reason}</p>
              )}
            </div>

            <div>
              <label className="block text-sm font-bold text-[#dce3f5] mb-1.5">
                Department (editable anytime in Profile)
              </label>
              <select
                value={DEPARTMENTS.includes(department) ? department : department ? 'Other' : ''}
                onChange={(e) => setDepartment(e.target.value)}
                className="w-full rounded-xl bg-[#070d1d] border border-white/15 px-4 py-3.5 text-base text-white focus:outline-none focus:border-[#9278ff]"
              >
                <option value="">Select your department</option>
                {DEPARTMENTS.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            </div>

            <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 text-xs sm:text-sm text-[#a8b2ca] leading-relaxed">
              Your profile, friends, and friend chats stay saved in this browser until you clear your cookies or history. On another device, just scan your ID again.
            </div>

            {enterError && (
              <div className="p-3.5 rounded-xl bg-[#ff8eb2]/10 border border-[#ff8eb2]/30 text-sm text-[#ffc4d6] flex items-start justify-between gap-3">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{enterError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEnterError('');
                    setStep(1);
                  }}
                  className="text-xs font-bold text-white underline underline-offset-2 shrink-0 cursor-pointer"
                >
                  Scan again
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={entering || nickSlang.blocked}
              className="ct-btn-primary w-full inline-flex items-center justify-center gap-2 py-4 rounded-xl text-base font-bold cursor-pointer"
            >
              {entering ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>Entering CampusTalk…</span>
                </>
              ) : (
                <>
                  <span>Enter CampusTalk</span>
                  <ArrowRight className="w-5 h-5" />
                </>
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
