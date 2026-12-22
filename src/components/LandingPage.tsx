import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Camera,
  Check,
  Compass,
  HeartHandshake,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {
  FEATURED_UNIVERSITIES,
  type FeaturedUniversity,
} from '../shared/universities';
import { HERO_INTEREST_BUBBLES } from '../shared/interests';
import { DirectoryModal, UniversityDetailModal } from './UniversityModal';

interface LandingPageProps {
  onStartJoin: () => void;
  onGoLogin: () => void;
  isAuthenticated: boolean;
  onEnterApp: () => void;
}

type UniFilter = 'all' | 'Public' | 'Private';

export const LandingPage: React.FC<LandingPageProps> = ({
  onStartJoin,
  onGoLogin,
  isAuthenticated,
  onEnterApp,
}) => {
  const railRef = useRef<HTMLDivElement>(null);
  const [activeUni, setActiveUni] = useState<FeaturedUniversity | null>(null);
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const [infoModal, setInfoModal] = useState<'about' | 'privacy' | 'guidelines' | null>(null);
  const [uniFilter, setUniFilter] = useState<UniFilter>('all');
  const [railPaused, setRailPaused] = useState(false);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [heroBroken, setHeroBroken] = useState(false);

  const primaryAction = isAuthenticated ? onEnterApp : onStartJoin;

  const filteredUniversities = useMemo(() => {
    if (uniFilter === 'all') return FEATURED_UNIVERSITIES;
    return FEATURED_UNIVERSITIES.filter((u) => u.type === uniFilter);
  }, [uniFilter]);

  const scrollRail = (dir: -1 | 1) => {
    const el = railRef.current;
    if (!el) return;
    if (dir === 1 && el.scrollLeft + el.clientWidth >= el.scrollWidth - 20) {
      el.scrollTo({ left: 0, behavior: 'smooth' });
      return;
    }
    el.scrollBy({ left: dir * 320, behavior: 'smooth' });
  };

  useEffect(() => {
    if (railPaused || activeUni || directoryOpen || infoModal) return;
    const el = railRef.current;
    if (!el || filteredUniversities.length <= 1) return;

    const timer = window.setInterval(() => {
      if (!railRef.current) return;
      const node = railRef.current;
      const atEnd = node.scrollLeft + node.clientWidth >= node.scrollWidth - 16;
      if (atEnd) {
        node.scrollTo({ left: 0, behavior: 'smooth' });
      } else {
        node.scrollBy({ left: 286, behavior: 'smooth' });
      }
    }, 3200);

    return () => window.clearInterval(timer);
  }, [railPaused, activeUni, directoryOpen, infoModal, filteredUniversities.length]);

  const handleFilterChange = (next: UniFilter) => {
    setUniFilter(next);
    railRef.current?.scrollTo({ left: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* Intentionally minimal landing entry — no top multi-link header as requested */}
      <main className="flex-1">
        {/* Hero Section */}
        <section className="max-w-[1240px] mx-auto px-5 sm:px-7 pt-8 sm:pt-12 pb-16 sm:pb-24">
          {/* Minimal wordmark row without navigation links */}
          <div className="flex items-center justify-between gap-4 mb-10 sm:mb-14">
            <div className="flex items-center gap-2.5 font-display font-extrabold text-[22px] tracking-tight whitespace-nowrap shrink-0">
              <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#9278ff] to-[#54b8ff] flex items-center justify-center shadow-[0_8px_25px_rgba(111,105,255,0.35)]">
                <MessageSquare className="w-4 h-4 text-white" />
              </span>
              <span className="text-[#f5f7ff]">
                campus<em className="not-italic text-[#b7a7ff]">talk</em>
              </span>
            </div>

            <button
              onClick={isAuthenticated ? onEnterApp : onGoLogin}
              className="px-4 py-2 rounded-xl text-xs sm:text-sm font-bold text-[#e6eaff] bg-white/[0.06] border border-white/12 hover:bg-white/12 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {isAuthenticated ? 'Open App →' : 'Log in'}
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[1.05fr_0.95fr] items-center gap-12 lg:gap-10">
            <div className="max-w-[630px]">
              <p className="inline-flex items-center gap-2.5 text-xs font-semibold text-[#b9aaff] tracking-wide mb-5">
                <span className="w-6 h-px bg-[#9278ff]" aria-hidden="true" />
                A new kind of campus connection
              </p>

              <h1
                className="font-display font-extrabold text-[#f5f7ff] tracking-[-1.6px] leading-[1.04] mb-6"
                style={{ fontSize: 'clamp(40px, 5.6vw, 72px)', textWrap: 'balance' }}
              >
                Your campus.
                <br />
                Your people.
                <br />
                <span className="ct-grad-text">A little less ordinary.</span>
              </h1>

              <p className="text-base sm:text-[17px] text-[#bdc7df] leading-[1.75] max-w-[580px] mb-8">
                A student-powered space to meet new people, find your kind of conversation, and discover campus communities across Bangladesh. Come as yourself — show only the nickname you choose.
              </p>

              <div className="flex flex-wrap items-center gap-3 mb-7">
                <button
                  onClick={primaryAction}
                  className="ct-btn-primary inline-flex items-center gap-2 px-6 py-3.5 rounded-2xl text-sm font-bold cursor-pointer whitespace-nowrap"
                >
                  <span>{isAuthenticated ? 'Enter CampusTalk' : 'Join CampusTalk'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setDirectoryOpen(true)}
                  className="inline-flex items-center gap-2 px-5 py-3.5 rounded-2xl text-sm font-bold text-[#e6eaff] bg-white/[0.05] border border-white/12 hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Explore universities</span>
                </button>
              </div>

              <div className="flex items-center gap-3 text-xs text-[#bdc7df] mb-9">
                <div className="flex -space-x-2">
                  {['#9076ff', '#54b8ff', '#6ee7c2', '#ff8eb2'].map((c, idx) => (
                    <span
                      key={c}
                      className="w-7 h-7 rounded-full border-2 border-[#090f1f] flex items-center justify-center text-[10px] font-bold text-[#090f1f]"
                      style={{ background: c }}
                    >
                      {['D', 'B', 'N', 'J'][idx]}
                    </span>
                  ))}
                </div>
                <span>One verified student community · Many campuses · Real conversations</span>
              </div>

              <div className="grid grid-cols-3 gap-6 max-w-md pt-6 border-t border-white/10">
                <div>
                  <div className="font-display font-extrabold text-xl sm:text-2xl text-white tabular-nums">1 : 1</div>
                  <div className="text-[11px] text-[#a9b5ce] mt-0.5">Anonymous chats</div>
                </div>
                <div>
                  <div className="font-display font-extrabold text-xl sm:text-2xl text-white tabular-nums">100+</div>
                  <div className="text-[11px] text-[#a9b5ce] mt-0.5">BD universities</div>
                </div>
                <div>
                  <div className="font-display font-extrabold text-xl sm:text-2xl text-white tabular-nums">0</div>
                  <div className="text-[11px] text-[#a9b5ce] mt-0.5">Face data stored</div>
                </div>
              </div>
            </div>

            {/* Hero Visual Composition */}
            <div className="relative min-h-[420px] sm:min-h-[520px] max-w-[540px] w-full mx-auto">
              <div className="absolute inset-4 sm:inset-5 sm:left-10 rounded-[30px] overflow-hidden border border-white/20 shadow-[0_26px_70px_rgba(0,0,0,0.38)] rotate-[1.2deg] bg-gradient-to-br from-[#1d2a52] to-[#0f1730]">
                {!heroBroken ? (
                  <img
                    src="/assets/campuses/du_curzon.jpg"
                    alt="Curzon Hall at University of Dhaka, Bangladesh"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroBroken(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#1f2f5f] via-[#271f52] to-[#0d152b] flex items-center justify-center font-display font-extrabold text-6xl text-white/15">
                    DU
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#080e1e]/85 via-[#080e1e]/15 to-transparent" />
                <div className="absolute right-4 bottom-4 px-2.5 py-1 rounded-full bg-[#080e1e]/65 backdrop-blur-sm border border-white/15 text-[10px] font-medium text-[#d7e0f5]">
                  Curzon Hall · University of Dhaka
                </div>
              </div>

              <div className="absolute top-3 left-0 w-52 sm:w-56 z-10 rounded-2xl p-4 bg-[#141e39]/88 backdrop-blur-md border border-white/15 shadow-2xl ct-float">
                <div className="text-[11px] font-semibold text-[#aeb9d1]">A conversation is waiting</div>
                <div className="text-sm font-bold text-white mt-1">Someone who gets your vibe.</div>
                <div className="flex -space-x-2 mt-3">
                  <span className="w-6 h-6 rounded-full border-2 border-[#16213e] bg-gradient-to-br from-[#ffc98e] to-[#ff8ea9]" />
                  <span className="w-6 h-6 rounded-full border-2 border-[#16213e] bg-gradient-to-br from-[#9ce4df] to-[#608efc]" />
                  <span className="w-6 h-6 rounded-full border-2 border-[#16213e] bg-gradient-to-br from-[#ddb5ff] to-[#8b74ff]" />
                </div>
              </div>

              <div className="absolute right-0 bottom-16 sm:bottom-20 w-52 sm:w-56 z-10 rounded-2xl p-4 bg-[#141e39]/88 backdrop-blur-md border border-white/15 shadow-2xl ct-float ct-float-delay-1">
                <div className="text-[11px] font-semibold text-[#6ee7c2]">Campus circles</div>
                <div className="text-sm font-bold text-white mt-1">Your university, your corner.</div>
                <div className="text-[11px] text-[#a8b2ca] mt-1">Study · Sports · Ideas · Life</div>
              </div>

              <div className="absolute left-4 sm:left-8 bottom-1 z-10 rounded-2xl px-4 py-3 bg-[#141e39]/90 backdrop-blur-md border border-white/15 shadow-2xl ct-float ct-float-delay-2">
                <div className="text-sm font-bold text-white flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-[#b7a7ff]" />
                  Meet beyond your campus
                </div>
                <div className="text-[11px] text-[#a8b2ca] mt-0.5">Connect through shared interests</div>
              </div>
            </div>
          </div>
        </section>

        {/* Three ways to connect */}
        <section className="max-w-[1240px] mx-auto px-5 sm:px-7 py-16 sm:py-24">
          <div className="max-w-[700px] mb-10">
            <p className="inline-flex items-center gap-2.5 text-xs font-semibold text-[#b9aaff] mb-3">
              <span className="w-6 h-px bg-[#9278ff]" aria-hidden="true" />
              One space, many ways to connect
            </p>
            <h2 className="font-display font-extrabold text-3xl sm:text-[42px] leading-[1.1] tracking-tight text-white mb-3">
              There’s more than one way
              <br />
              to <span className="ct-grad-text">find your people.</span>
            </h2>
            <p className="text-[#a8b2ca] text-base">
              Make a new connection, keep up with your campus, or jump into a conversation that starts with something you love.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <button
              onClick={primaryAction}
              className="ct-card ct-card-hover text-left rounded-3xl p-7 flex flex-col justify-between min-h-[240px] cursor-pointer"
            >
              <div>
                <div className="w-12 h-12 rounded-2xl bg-[#9278ff]/20 text-[#c8baff] flex items-center justify-center mb-6">
                  <HeartHandshake className="w-6 h-6" />
                </div>
                <h3 className="text-xl font-bold text-white mb-2">Global Chat</h3>
                <p className="text-sm text-[#a8b2ca] leading-relaxed">
                  Meet a verified student from any university in Bangladesh anonymously. Only your nickname appears unless you opt in from Profile.
                </p>
              </div>
              <span className="mt-6 text-sm font-bold text-[#c8baff] inline-flex items-center gap-1.5">
                Start chatting <ArrowRight className="w-4 h-4" />
              </span>
            </button>

            <button
              onClick={primaryAction}
              className="ct-card ct-card-hover text-left rounded-3xl p-7 flex flex-col justify-between min-h-[240px] cursor-pointer"
            >
              <div>
                <div className="w-12 h-12 rounded-2xl bg-[#6ee7c2]/20 text-[#9ef3d5] flex items-center justify-center mb-6">
                  <Compass className="w-6 h-6" />
                </div>
                <h3 className="text-xl font-bold text-white mb-2">Interest Chat</h3>
                <p className="text-sm text-[#a8b2ca] leading-relaxed">
                  Match strictly with students from your own university who share your selected hobbies — from sports and coding to music and books.
                </p>
              </div>
              <span className="mt-6 text-sm font-bold text-[#9ef3d5] inline-flex items-center gap-1.5">
                Find a match <ArrowRight className="w-4 h-4" />
              </span>
            </button>

            <button
              onClick={primaryAction}
              className="ct-card ct-card-hover text-left rounded-3xl p-7 flex flex-col justify-between min-h-[240px] cursor-pointer"
            >
              <div>
                <div className="w-12 h-12 rounded-2xl bg-[#54b8ff]/20 text-[#9ad9ff] flex items-center justify-center mb-6">
                  <Users className="w-6 h-6" />
                </div>
                <h3 className="text-xl font-bold text-white mb-2">Friends</h3>
                <p className="text-sm text-[#a8b2ca] leading-relaxed">
                  Add students you click with, see live Online or Offline status, send private messages, or unfriend and block anytime.
                </p>
              </div>
              <span className="mt-6 text-sm font-bold text-[#9ad9ff] inline-flex items-center gap-1.5">
                Build your circle <ArrowRight className="w-4 h-4" />
              </span>
            </button>
          </div>
        </section>

        {/* Universities Rail with Interactive Pop-ups */}
        <section className="py-16 sm:py-24 border-y border-white/10 bg-gradient-to-b from-white/[0.015] via-[#5d6dff]/[0.05] to-white/[0.01]">
          <div className="max-w-[1240px] mx-auto px-5 sm:px-7">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-5 mb-9">
              <div className="max-w-[680px]">
                <p className="inline-flex items-center gap-2.5 text-xs font-semibold text-[#b9aaff] mb-3">
                  <span className="w-6 h-px bg-[#9278ff]" aria-hidden="true" />
                  A country full of campuses
                </p>
                <h2 className="font-display font-extrabold text-3xl sm:text-[42px] leading-[1.1] tracking-tight text-white mb-2">
                  Many universities.
                  <br />
                  <span className="ct-grad-text">One student community.</span>
                </h2>
                <p className="text-[#a8b2ca] text-base">
                  Real campus photos from leading public and private universities across Bangladesh. Tap any sliding card to pop up details.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex items-center p-1 rounded-2xl bg-white/[0.05] border border-white/12">
                  {(['all', 'Public', 'Private'] as UniFilter[]).map((filter) => {
                    const active = uniFilter === filter;
                    const label = filter === 'all' ? 'All' : filter;
                    return (
                      <button
                        key={filter}
                        onClick={() => handleFilterChange(filter)}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-gradient-to-r from-[#9278ff] to-[#627eff] text-white shadow-sm'
                            : 'text-[#b5c0d9] hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                <div className="hidden sm:flex items-center gap-2">
                  <button
                    onClick={() => scrollRail(-1)}
                    aria-label="Scroll universities left"
                    className="w-10 h-10 rounded-full bg-white/[0.06] border border-white/12 text-white flex items-center justify-center hover:bg-white/12 transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => scrollRail(1)}
                    aria-label="Scroll universities right"
                    className="w-10 h-10 rounded-full bg-white/[0.06] border border-white/12 text-white flex items-center justify-center hover:bg-white/12 transition-colors cursor-pointer"
                  >
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            <div
              ref={railRef}
              onMouseEnter={() => setRailPaused(true)}
              onMouseLeave={() => setRailPaused(false)}
              onTouchStart={() => setRailPaused(true)}
              onTouchEnd={() => setRailPaused(false)}
              onFocus={() => setRailPaused(true)}
              onBlur={() => setRailPaused(false)}
              className="ct-rail flex gap-4 overflow-x-auto pb-5 snap-x snap-mandatory scroll-smooth"
            >
              {filteredUniversities.map((uni) => {
                const showPhoto = Boolean(uni.image) && !brokenImages[uni.slug];
                return (
                  <button
                    key={uni.slug}
                    onClick={() => setActiveUni(uni)}
                    className="group relative min-w-[270px] max-w-[270px] h-[340px] rounded-[22px] overflow-hidden border border-white/15 bg-[#1a2744] snap-start text-left cursor-pointer shrink-0 transition-transform duration-300 hover:-translate-y-1.5"
                  >
                    {showPhoto ? (
                      <img
                        src={uni.image}
                        alt={`${uni.name} campus`}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        onError={() =>
                          setBrokenImages((prev) => ({ ...prev, [uni.slug]: true }))
                        }
                        className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                    ) : (
                      <div className={`w-full h-full bg-gradient-to-br ${uni.gradient} p-6 flex flex-col justify-between`}>
                        <div className="w-11 h-11 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-center text-white/80 font-display font-bold text-sm">
                          {uni.shortName}
                        </div>
                        <div className="font-display font-extrabold text-5xl text-white/[0.12] tracking-tight">
                          {uni.shortName}
                        </div>
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-[#050a16]/95 via-[#050a16]/30 to-transparent" />
                    <div className="absolute top-4 right-4 px-2.5 py-1 rounded-full bg-[#070e20]/65 backdrop-blur-sm border border-white/15 text-[10px] font-bold text-[#dce4f7]">
                      {uni.type}
                    </div>
                    <div className="absolute left-5 right-5 bottom-5">
                      <div className="text-[11px] text-[#d6daf0] mb-1.5">
                        {uni.location} · {uni.shortName}
                      </div>
                      <div className="font-display font-extrabold text-lg text-white leading-snug">
                        {uni.name}
                      </div>
                      <div className="text-xs text-[#9fb0d4] mt-2 inline-flex items-center gap-1 opacity-90 group-hover:text-[#c8baff] transition-colors">
                        View campus <ArrowUpRight className="w-3.5 h-3.5" />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 mt-4">
              <span className="text-xs text-[#a8b2ca]">
                Supports 100+ public, private, special, and international institutions in Bangladesh.
              </span>
              <button
                onClick={() => setDirectoryOpen(true)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-[#e6eaff] bg-white/[0.06] border border-white/12 hover:bg-white/12 transition-colors cursor-pointer whitespace-nowrap"
              >
                View full directory →
              </button>
            </div>
          </div>
        </section>

        {/* How it works / ID Verification preview */}
        <section className="max-w-[1240px] mx-auto px-5 sm:px-7 py-16 sm:py-24">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
            <div>
              <p className="inline-flex items-center gap-2.5 text-xs font-semibold text-[#b9aaff] mb-3">
                <span className="w-6 h-px bg-[#9278ff]" aria-hidden="true" />
                A simple way in
              </p>
              <h2 className="font-display font-extrabold text-3xl sm:text-[42px] leading-[1.1] tracking-tight text-white mb-4">
                One quick check.
                <br />
                <span className="ct-grad-text">Then you’re in.</span>
              </h2>
              <p className="text-[#a8b2ca] text-base mb-7">
                CampusTalk is built exclusively for active university students. Scan or upload your Student ID card — we never check or store your face.
              </p>

              <div className="space-y-3">
                {[
                  {
                    no: '01',
                    title: 'Scan on mobile or upload on laptop',
                    desc: 'Use your phone camera or upload a clear front image of your Student ID card.',
                  },
                  {
                    no: '02',
                    title: 'Instant student & campus check',
                    desc: 'Verifies your university against our Bangladesh register, active graduation timeline, and card authenticity cues.',
                  },
                  {
                    no: '03',
                    title: 'Create account & pick an anonymous nickname',
                    desc: 'Enter your email and password, choose your nickname, and step straight into Two Strangers and campus chat.',
                  },
                ].map((step) => (
                  <div
                    key={step.no}
                    className="grid grid-cols-[44px_1fr] gap-4 p-4 rounded-2xl bg-white/[0.035] border border-white/10"
                  >
                    <div className="w-10 h-10 rounded-xl bg-[#9278ff]/20 text-[#c7b9ff] font-bold text-sm flex items-center justify-center tabular-nums">
                      {step.no}
                    </div>
                    <div>
                      <div className="font-bold text-sm text-white">{step.title}</div>
                      <p className="text-xs text-[#a8b2ca] mt-1 leading-relaxed">{step.desc}</p>
                    </div>
                  </div>
                ))}
              </div>

              <button
                onClick={primaryAction}
                className="ct-btn-primary mt-7 inline-flex items-center gap-2 px-6 py-3.5 rounded-2xl text-sm font-bold cursor-pointer whitespace-nowrap"
              >
                <Camera className="w-4 h-4" />
                <span>Verify Student ID & Join</span>
              </button>
            </div>

            {/* Concept ID Card Visual */}
            <div className="relative max-w-md w-full mx-auto">
              <div className="absolute -inset-3 rounded-[30px] border border-[#8b7eff]/30 -rotate-2 pointer-events-none" />
              <div className="relative rounded-[28px] p-8 border border-white/16 bg-gradient-to-br from-[#202d50] to-[#121b35] shadow-[0_26px_70px_rgba(0,0,0,0.35)] -rotate-2">
                <div className="flex items-center justify-between text-xs text-[#bdc8e2]">
                  <span className="font-bold tracking-wider">STUDENT ID · CHECK</span>
                  <span className="text-[#b7a7ff]">CAMPUS</span>
                </div>

                <div className="flex items-center gap-5 my-8">
                  <div className="w-20 h-20 rounded-full bg-gradient-to-br from-[#9d86ff] to-[#53c5e8] flex items-center justify-center text-white shrink-0 shadow-lg">
                    <ShieldCheck className="w-9 h-9" />
                  </div>
                  <div className="flex-1 space-y-3">
                    <div className="h-2.5 w-3/4 rounded-full bg-white/55" />
                    <div className="h-2 w-11/12 rounded-full bg-white/20" />
                    <div className="h-2 w-1/2 rounded-full bg-white/20" />
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] text-[#aeb9d1] pt-4 border-t border-white/12 tabular-nums">
                  <span>University & validity check</span>
                  <span>•••• 2048</span>
                </div>

                <div className="mt-5 flex items-center gap-2 text-xs text-[#9fe8d0]">
                  <Check className="w-4 h-4 shrink-0" />
                  <span>No face recognition · Raw ID image never stored</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Interest Cloud */}
        <section className="py-16 sm:py-24 bg-gradient-to-b from-transparent via-[#7468ff]/[0.06] to-transparent">
          <div className="max-w-[1240px] mx-auto px-5 sm:px-7">
            <div className="max-w-[680px] mb-9">
              <p className="inline-flex items-center gap-2.5 text-xs font-semibold text-[#b9aaff] mb-3">
                <span className="w-6 h-px bg-[#9278ff]" aria-hidden="true" />
                Find a shared wavelength
              </p>
              <h2 className="font-display font-extrabold text-3xl sm:text-[42px] leading-[1.1] tracking-tight text-white mb-3">
                From “what’s your major?”
                <br />
                to <span className="ct-grad-text">“same here!”</span>
              </h2>
              <p className="text-[#a8b2ca] text-base">
                Pick preset rounded hobbies or add up to 10 custom tagline interests inside your profile to find students who think like you.
              </p>
            </div>

            <div className="flex flex-wrap gap-2.5 mb-8">
              {HERO_INTEREST_BUBBLES.map((item, i) => (
                <button
                  key={item}
                  onClick={primaryAction}
                  className={`px-4 py-2.5 rounded-full text-sm text-[#e5e9fb] border transition-colors cursor-pointer ct-float ${
                    i % 3 === 0
                      ? 'bg-[#7d70ff]/15 border-[#9278ff]/35 ct-float-delay-2'
                      : i % 2 === 0
                      ? 'bg-white/[0.06] border-white/15 ct-float-delay-1'
                      : 'bg-white/[0.05] border-white/15'
                  } hover:border-[#b7a7ff] hover:bg-[#9278ff]/25`}
                >
                  {item}
                </button>
              ))}
            </div>

            <button
              onClick={primaryAction}
              className="px-5 py-3 rounded-xl text-sm font-bold text-[#e6eaff] bg-white/[0.05] border border-white/12 hover:bg-white/10 transition-colors cursor-pointer"
            >
              Build your profile →
            </button>
          </div>
        </section>

        {/* Final Call to Action */}
        <section className="max-w-[1240px] mx-auto px-5 sm:px-7 py-12 sm:py-20">
          <div className="rounded-[28px] p-8 sm:p-11 border border-white/15 bg-gradient-to-br from-[#806dff]/20 to-[#3daad7]/10 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div>
              <p className="inline-flex items-center gap-2.5 text-xs font-semibold text-[#b9aaff] mb-3">
                <span className="w-6 h-px bg-[#9278ff]" aria-hidden="true" />
                Your next conversation starts here
              </p>
              <h2 className="font-display font-extrabold text-3xl sm:text-[40px] leading-[1.1] text-white">
                Find a new perspective.
                <br />
                <span className="ct-grad-text">Or a new favourite person.</span>
              </h2>
            </div>

            <div className="flex flex-wrap gap-3 shrink-0">
              <button
                onClick={primaryAction}
                className="ct-btn-primary inline-flex items-center gap-2 px-6 py-3.5 rounded-2xl text-sm font-bold cursor-pointer whitespace-nowrap"
              >
                <span>{isAuthenticated ? 'Open CampusTalk' : 'Join CampusTalk'}</span>
                <ArrowUpRight className="w-4 h-4" />
              </button>
              {!isAuthenticated && (
                <button
                  onClick={onGoLogin}
                  className="px-5 py-3.5 rounded-2xl text-sm font-bold text-[#e6eaff] bg-white/[0.06] border border-white/12 hover:bg-white/12 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Log in
                </button>
              )}
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-white/10 py-9 text-xs text-[#8e9bb7]">
        <div className="max-w-[1240px] mx-auto px-5 sm:px-7 flex flex-wrap items-center justify-between gap-4">
          <div>© {new Date().getFullYear()} CampusTalk · Built for Bangladesh university students.</div>
          <div className="flex flex-wrap items-center gap-5">
            <button onClick={() => setInfoModal('about')} className="hover:text-white transition-colors cursor-pointer">
              About
            </button>
            <button onClick={() => setInfoModal('privacy')} className="hover:text-white transition-colors cursor-pointer">
              Privacy
            </button>
            <button onClick={() => setInfoModal('guidelines')} className="hover:text-white transition-colors cursor-pointer">
              Community guidelines
            </button>
            <button onClick={primaryAction} className="text-[#b7a7ff] font-bold hover:text-white transition-colors cursor-pointer">
              Join CampusTalk
            </button>
            <button
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Back to top ↑
            </button>
          </div>
        </div>
      </footer>

      {/* University Popup Modal */}
      <UniversityDetailModal
        university={activeUni}
        onClose={() => setActiveUni(null)}
        onJoin={primaryAction}
      />

      {/* Full Directory Modal */}
      <DirectoryModal
        open={directoryOpen}
        onClose={() => setDirectoryOpen(false)}
        onJoin={primaryAction}
      />

      {/* Info Modal (About / Privacy / Community guidelines) */}
      {infoModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#050914]/80 backdrop-blur-md ct-enter"
          onClick={() => setInfoModal(null)}
        >
          <div
            className="w-full max-w-md rounded-3xl p-7 border border-white/15 bg-[#101930] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-xl font-extrabold text-white capitalize">
                {infoModal === 'guidelines' ? 'Community guidelines' : infoModal}
              </h3>
              <button
                onClick={() => setInfoModal(null)}
                className="w-9 h-9 rounded-full bg-white/5 border border-white/10 text-white flex items-center justify-center hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {infoModal === 'about' && (
              <p className="text-sm text-[#c6d0e8] leading-relaxed">
                CampusTalk connects verified university students across Bangladesh through anonymous Global Chat, same-university Interest Chat, customizable profiles, and private Friends messaging with live online status.
              </p>
            )}
            {infoModal === 'privacy' && (
              <p className="text-sm text-[#c6d0e8] leading-relaxed">
                We do not analyze, inspect, or store your face photo or Student ID card image. Only your verification status, university, graduation timeline, and nickname-led profile are used. In Global Chat, your university and interests stay hidden unless you opt in from Profile.
              </p>
            )}
            {infoModal === 'guidelines' && (
              <p className="text-sm text-[#c6d0e8] leading-relaxed">
                Treat every student with respect. CampusTalk enforces an automatic English slang and profanity filter on all chats, nicknames, bios, and custom hobbies. You can skip, report, unfriend, or block any user instantly at any time.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
