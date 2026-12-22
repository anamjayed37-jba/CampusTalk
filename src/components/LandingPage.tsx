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
  isAuthenticated: boolean;
  onEnterApp: () => void;
}

type UniFilter = 'all' | 'Public' | 'Private';

export const LandingPage: React.FC<LandingPageProps> = ({
  onStartJoin,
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
  const [portraitImages, setPortraitImages] = useState<Record<string, boolean>>({ iub: true });
  const [heroIndex, setHeroIndex] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);

  const heroSlides = useMemo(() => {
    const order = [
      'university_of_dhaka',
      'buet',
      'kuet',
      'ruet',
      'cuet',
      'sust',
      'brac_university',
      'north_south_university',
      'aiub',
      'iub',
      'diu',
      'jahangirnagar_university',
      'university_of_rajshahi',
      'university_of_chittagong',
      'aust',
      'ewu',
      'uiu',
    ];
    return [...FEATURED_UNIVERSITIES].sort((a, b) => {
      const ia = order.indexOf(a.slug);
      const ib = order.indexOf(b.slug);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
  }, []);

  const primaryAction = isAuthenticated ? onEnterApp : onStartJoin;

  useEffect(() => {
    if (heroPaused || heroSlides.length <= 1) return;
    const timer = window.setInterval(() => {
      setHeroIndex((prev) => (prev + 1) % heroSlides.length);
    }, 3600);
    return () => window.clearInterval(timer);
  }, [heroPaused, heroSlides.length]);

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
        <section className="max-w-[1240px] mx-auto px-4 sm:px-7 pt-5 sm:pt-12 pb-14 sm:pb-24">
          {/* Minimal wordmark row without navigation links */}
          <div className="flex items-center justify-between gap-4 mb-7 sm:mb-12">
            <div className="flex items-center gap-2.5 font-display font-extrabold text-[22px] tracking-tight whitespace-nowrap shrink-0">
              <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#9278ff] to-[#54b8ff] flex items-center justify-center shadow-[0_8px_25px_rgba(111,105,255,0.35)]">
                <MessageSquare className="w-4 h-4 text-white" />
              </span>
              <span className="text-[#f5f7ff]">
                campus<em className="not-italic text-[#b7a7ff]">talk</em>
              </span>
            </div>

            <button
              onClick={primaryAction}
              className="px-4 py-2.5 rounded-xl text-sm font-bold text-[#e6eaff] bg-white/[0.08] border border-white/15 hover:bg-white/14 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {isAuthenticated ? 'Open App →' : 'Scan ID →'}
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[0.95fr_1.05fr] items-center gap-9 lg:gap-12">
            <div className="max-w-[630px]">
              <p className="inline-flex items-center gap-2.5 text-sm font-semibold text-[#b9aaff] tracking-wide mb-4">
                <span className="w-6 h-px bg-[#9278ff]" aria-hidden="true" />
                A new kind of campus connection
              </p>

              <h1
                className="font-display font-extrabold text-[#f5f7ff] tracking-[-1.2px] leading-[1.06] mb-5"
                style={{ fontSize: 'clamp(36px, 6vw, 68px)', textWrap: 'balance' }}
              >
                Your campus.
                <br />
                Your people.
                <br />
                <span className="ct-grad-text">A little less ordinary.</span>
              </h1>

              <p className="text-[15.5px] sm:text-[17px] text-[#c8d2e8] leading-[1.7] max-w-[580px] mb-7">
                A student-verified space to meet new people, join anonymous university discussion forums, and build real friendships across Bangladesh. No email, no password, no login — just scan your Student ID card and step right in.
              </p>

              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3 mb-7">
                <button
                  onClick={primaryAction}
                  className="ct-btn-primary inline-flex items-center justify-center gap-2 px-6 py-4 sm:py-3.5 rounded-2xl text-[15px] font-bold cursor-pointer whitespace-nowrap"
                >
                  <span>{isAuthenticated ? 'Enter CampusTalk' : 'Scan ID & Enter'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setDirectoryOpen(true)}
                  className="inline-flex items-center justify-center gap-2 px-5 py-4 sm:py-3.5 rounded-2xl text-[15px] font-bold text-[#e6eaff] bg-white/[0.06] border border-white/14 hover:bg-white/12 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Explore universities</span>
                </button>
              </div>

              <div className="flex items-center gap-3 text-sm text-[#c6d0e8] mb-8">
                <div className="flex -space-x-2 shrink-0">
                  {['#9076ff', '#54b8ff', '#6ee7c2', '#ff8eb2'].map((c, idx) => (
                    <span
                      key={c}
                      className="w-8 h-8 rounded-full border-2 border-[#090f1f] flex items-center justify-center text-xs font-bold text-[#090f1f]"
                      style={{ background: c }}
                    >
                      {['D', 'B', 'N', 'J'][idx]}
                    </span>
                  ))}
                </div>
                <span>Verified students · All Bangladesh campuses · Anonymous</span>
              </div>

              <div className="grid grid-cols-3 gap-4 sm:gap-6 max-w-md pt-5 border-t border-white/10">
                <div>
                  <div className="font-display font-extrabold text-2xl text-white tabular-nums">1 : 1</div>
                  <div className="text-xs sm:text-sm text-[#b3bfd8] mt-0.5">Anonymous chats</div>
                </div>
                <div>
                  <div className="font-display font-extrabold text-2xl text-white tabular-nums">100+</div>
                  <div className="text-xs sm:text-sm text-[#b3bfd8] mt-0.5">BD universities</div>
                </div>
                <div>
                  <div className="font-display font-extrabold text-2xl text-white tabular-nums">24h</div>
                  <div className="text-xs sm:text-sm text-[#b3bfd8] mt-0.5">Forum resets</div>
                </div>
              </div>
            </div>

            {/* Wide Landscape Multi-University Campus Slideshow — enhanced blur & depth, real campus photos */}
            <div className="w-full space-y-3.5">
              <div className="relative">
                {/* Ambient atmospheric color glow matching active campus photo */}
                {heroSlides[heroIndex]?.image && !brokenImages[heroSlides[heroIndex].slug] && (
                  <div
                    aria-hidden="true"
                    className="absolute -inset-4 sm:-inset-6 rounded-[36px] overflow-hidden pointer-events-none opacity-45 blur-3xl transition-opacity duration-700"
                  >
                    <img
                      src={heroSlides[heroIndex].image}
                      alt=""
                      className="w-full h-full object-cover scale-125 transition-all duration-1000"
                    />
                  </div>
                )}
                <div
                  aria-hidden="true"
                  className="absolute -inset-px rounded-[25px] sm:rounded-[29px] bg-gradient-to-br from-white/25 via-[#9278ff]/20 to-[#54b8ff]/20 pointer-events-none"
                />

                <div
                  className="group relative w-full aspect-[16/9] sm:aspect-[16/9.5] rounded-[24px] sm:rounded-[28px] overflow-hidden border border-white/20 shadow-[0_32px_80px_rgba(0,0,0,0.58),0_0_0_1px_rgba(255,255,255,0.06)] bg-[#0b1224]"
                  onMouseEnter={() => setHeroPaused(true)}
                  onMouseLeave={() => setHeroPaused(false)}
                  onTouchStart={() => setHeroPaused(true)}
                  onTouchEnd={() => setHeroPaused(false)}
                >
                  {/* Sliding horizontal track with depth blur between slides */}
                  <div
                    className="flex h-full w-full transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
                    style={{ transform: `translateX(-${heroIndex * 100}%)` }}
                  >
                    {heroSlides.map((uni, idx) => {
                      const showPhoto = uni.image && !brokenImages[uni.slug];
                      const isActive = idx === heroIndex;
                      const isPortrait = Boolean(portraitImages[uni.slug]);
                      return (
                        <button
                          key={uni.slug}
                          type="button"
                          onClick={() => setActiveUni(uni)}
                          aria-label={`View ${uni.name}`}
                          className="relative w-full h-full shrink-0 text-left cursor-pointer overflow-hidden"
                        >
                          {showPhoto ? (
                            <div
                              className={`relative w-full h-full transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                                isActive
                                  ? 'scale-100 blur-0 brightness-100 opacity-100'
                                  : 'scale-[0.93] blur-[5px] brightness-75 opacity-65'
                              }`}
                            >
                              {/* Full-bleed blurred backdrop layer for atmospheric depth (especially crisp for portrait photos like IUB) */}
                              <img
                                src={uni.image}
                                alt=""
                                aria-hidden="true"
                                referrerPolicy="no-referrer"
                                loading={idx < 2 ? 'eager' : 'lazy'}
                                className="absolute inset-0 w-full h-full object-cover scale-125 blur-2xl brightness-75 saturate-125"
                              />
                              <img
                                src={uni.image}
                                alt={`${uni.name} campus`}
                                referrerPolicy="no-referrer"
                                loading={idx < 2 ? 'eager' : 'lazy'}
                                onLoad={(e) => {
                                  const img = e.currentTarget;
                                  if (img.naturalHeight > img.naturalWidth * 1.05 && !portraitImages[uni.slug]) {
                                    setPortraitImages((prev) => ({ ...prev, [uni.slug]: true }));
                                  }
                                }}
                                onError={() =>
                                  setBrokenImages((prev) => ({ ...prev, [uni.slug]: true }))
                                }
                                className={`relative w-full h-full transition-transform duration-[4500ms] ease-out ${
                                  isPortrait
                                    ? 'object-contain object-center drop-shadow-[0_14px_34px_rgba(0,0,0,0.65)]'
                                    : isActive
                                      ? 'object-cover object-center scale-[1.04]'
                                      : 'object-cover object-center scale-100'
                                }`}
                              />
                            </div>
                          ) : (
                            <div
                              className={`w-full h-full bg-gradient-to-br ${uni.gradient} flex items-center justify-center font-display font-extrabold text-6xl text-white/20`}
                            >
                              {uni.shortName}
                            </div>
                          )}

                          {/* Deep vignette & perimeter focus blur for layered depth */}
                          <div className="absolute inset-0 bg-gradient-to-t from-[#050a18]/92 via-[#060c1d]/20 to-[#060c1d]/25 pointer-events-none" />
                          <div
                            className="absolute inset-0 pointer-events-none shadow-[inset_0_0_52px_rgba(4,9,22,0.58)]"
                          />
                          {/* Soft bottom frosted-glass caption shelf */}
                          <div className="absolute inset-x-0 bottom-0 h-28 sm:h-32 backdrop-blur-[6px] bg-gradient-to-t from-[#050a18]/78 via-[#070f24]/38 to-transparent [mask-image:linear-gradient(to_top,black_55%,transparent)] pointer-events-none" />

                          <div className="absolute left-4 right-4 bottom-8 sm:bottom-9">
                            <div className="min-w-0">
                              <div className="inline-flex items-center gap-2 text-[11px] font-bold text-[#6ee7c2] mb-1">
                                <span>{uni.shortName}</span>
                                <span>·</span>
                                <span className="text-[#dce4f7]">{uni.type}</span>
                              </div>
                              <div className="text-sm sm:text-base font-extrabold text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.6)] truncate">
                                {uni.name}
                              </div>
                              <div className="text-xs text-[#dce4f7]/90 truncate mt-0.5 drop-shadow-[0_1px_6px_rgba(0,0,0,0.55)]">
                                {uni.location} · {uni.tagline}
                              </div>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Slide controls (Prev / Next) */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setHeroIndex((prev) => (prev - 1 + heroSlides.length) % heroSlides.length);
                    }}
                    aria-label="Previous university slide"
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[#070d1d]/60 backdrop-blur-md border border-white/20 text-white flex items-center justify-center opacity-80 sm:opacity-0 sm:group-hover:opacity-100 hover:bg-[#070d1d]/90 transition-all shadow-lg cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setHeroIndex((prev) => (prev + 1) % heroSlides.length);
                    }}
                    aria-label="Next university slide"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[#070d1d]/60 backdrop-blur-md border border-white/20 text-white flex items-center justify-center opacity-80 sm:opacity-0 sm:group-hover:opacity-100 hover:bg-[#070d1d]/90 transition-all shadow-lg cursor-pointer"
                  >
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  {/* Centered progress dots (no slide count number) */}
                  <div className="absolute left-4 right-4 bottom-3 flex items-center justify-center pointer-events-none">
                    <div className="flex items-center gap-1.5 pointer-events-auto overflow-x-auto max-w-full px-2.5 py-1 rounded-full bg-[#060b18]/45 backdrop-blur-md border border-white/10">
                      {heroSlides.map((uni, idx) => (
                        <button
                          key={uni.slug}
                          type="button"
                          onClick={() => setHeroIndex(idx)}
                          aria-label={`Show ${uni.shortName}`}
                          className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer shrink-0 ${
                            idx === heroIndex
                              ? 'w-5 bg-[#6ee7c2] shadow-[0_0_8px_rgba(110,231,194,0.75)]'
                              : 'w-1.5 bg-white/40 hover:bg-white/80'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Clean horizontal feature highlights below the wide campus photo */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-2xl p-4 bg-[#141e39]/85 border border-white/14 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-[#aeb9d1]">Anonymous 1-on-1</div>
                    <div className="text-sm sm:text-[15px] font-bold text-white mt-0.5">Someone who gets your vibe.</div>
                  </div>
                  <div className="flex -space-x-2 shrink-0">
                    <span className="w-7 h-7 rounded-full border-2 border-[#16213e] bg-gradient-to-br from-[#ffc98e] to-[#ff8ea9]" />
                    <span className="w-7 h-7 rounded-full border-2 border-[#16213e] bg-gradient-to-br from-[#9ce4df] to-[#608efc]" />
                    <span className="w-7 h-7 rounded-full border-2 border-[#16213e] bg-gradient-to-br from-[#ddb5ff] to-[#8b74ff]" />
                  </div>
                </div>

                <div className="rounded-2xl p-4 bg-[#141e39]/85 border border-white/14">
                  <div className="text-xs font-semibold text-[#6ee7c2]">University Forums</div>
                  <div className="text-sm sm:text-[15px] font-bold text-white mt-0.5">Daily 24h resets · Mobile GIFs & stickers.</div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Ways to connect */}
        <section className="max-w-[1240px] mx-auto px-4 sm:px-7 py-14 sm:py-24">
          <div className="max-w-[720px] mb-9">
            <p className="inline-flex items-center gap-2.5 text-sm font-semibold text-[#b9aaff] mb-3">
              <span className="w-6 h-px bg-[#9278ff]" aria-hidden="true" />
              One space, four ways to connect
            </p>
            <h2 className="font-display font-extrabold text-3xl sm:text-[42px] leading-[1.12] tracking-tight text-white mb-3">
              There’s more than one way
              <br />
              to <span className="ct-grad-text">find your people.</span>
            </h2>
            <p className="text-[#b3bfd8] text-[15px] sm:text-base leading-relaxed">
              Match 1-on-1 globally, connect inside your campus, post anonymously in university forums, or message friends privately — saved in your browser until you clear cookies.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <button
              onClick={primaryAction}
              className="ct-card ct-card-hover text-left rounded-3xl p-6 flex flex-col justify-between min-h-[225px] cursor-pointer"
            >
              <div>
                <div className="w-12 h-12 rounded-2xl bg-[#9278ff]/20 text-[#c8baff] flex items-center justify-center mb-5">
                  <HeartHandshake className="w-6 h-6" />
                </div>
                <h3 className="text-xl font-bold text-white mb-2">Global Chat</h3>
                <p className="text-sm text-[#b3bfd8] leading-relaxed">
                  Meet a verified student from any university in Bangladesh anonymously.
                </p>
              </div>
              <span className="mt-5 text-sm font-bold text-[#c8baff] inline-flex items-center gap-1.5">
                Start chatting <ArrowRight className="w-4 h-4" />
              </span>
            </button>

            <button
              onClick={primaryAction}
              className="ct-card ct-card-hover text-left rounded-3xl p-6 flex flex-col justify-between min-h-[225px] cursor-pointer"
            >
              <div>
                <div className="w-12 h-12 rounded-2xl bg-[#6ee7c2]/20 text-[#9ef3d5] flex items-center justify-center mb-5">
                  <Compass className="w-6 h-6" />
                </div>
                <h3 className="text-xl font-bold text-white mb-2">Interest Chat</h3>
                <p className="text-sm text-[#b3bfd8] leading-relaxed">
                  Match strictly with students from your own university who share your hobbies.
                </p>
              </div>
              <span className="mt-5 text-sm font-bold text-[#9ef3d5] inline-flex items-center gap-1.5">
                Find a match <ArrowRight className="w-4 h-4" />
              </span>
            </button>

            <button
              onClick={primaryAction}
              className="ct-card ct-card-hover text-left rounded-3xl p-6 flex flex-col justify-between min-h-[225px] cursor-pointer"
            >
              <div>
                <div className="w-12 h-12 rounded-2xl bg-[#ffd27a]/20 text-[#ffd27a] flex items-center justify-center mb-5">
                  <MessageSquare className="w-6 h-6" />
                </div>
                <h3 className="text-xl font-bold text-white mb-2">University Forums</h3>
                <p className="text-sm text-[#b3bfd8] leading-relaxed">
                  Anonymous discussion groups for every university. Auto-resets every 24 hours with GIF & sticker support.
                </p>
              </div>
              <span className="mt-5 text-sm font-bold text-[#ffd27a] inline-flex items-center gap-1.5">
                Join forums <ArrowRight className="w-4 h-4" />
              </span>
            </button>

            <button
              onClick={primaryAction}
              className="ct-card ct-card-hover text-left rounded-3xl p-6 flex flex-col justify-between min-h-[225px] cursor-pointer"
            >
              <div>
                <div className="w-12 h-12 rounded-2xl bg-[#54b8ff]/20 text-[#9ad9ff] flex items-center justify-center mb-5">
                  <Users className="w-6 h-6" />
                </div>
                <h3 className="text-xl font-bold text-white mb-2">Friends</h3>
                <p className="text-sm text-[#b3bfd8] leading-relaxed">
                  Private messages stay forever until you delete them, with live online status.
                </p>
              </div>
              <span className="mt-5 text-sm font-bold text-[#9ad9ff] inline-flex items-center gap-1.5">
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
                    title: 'Scan on mobile or upload any photo',
                    desc: 'Use your camera or upload any photo format of your Student ID card for an instant check.',
                  },
                  {
                    no: '02',
                    title: 'Fast student & campus check',
                    desc: 'Reads your name, Student ID, university, and study period to verify you are an active student.',
                  },
                  {
                    no: '03',
                    title: 'Pick a nickname & step straight in',
                    desc: 'No email, no password, no login. Everything stays saved on this browser until you clear cookies or history.',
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
                      <div className="font-bold text-[15px] text-white">{step.title}</div>
                      <p className="text-sm text-[#b3bfd8] mt-1 leading-relaxed">{step.desc}</p>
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
                <span>{isAuthenticated ? 'Open CampusTalk' : 'Scan ID & Enter'}</span>
                <ArrowUpRight className="w-4 h-4" />
              </button>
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
                CampusTalk connects verified university students across Bangladesh through anonymous Global Chat, same-university Interest Chat, University Discussion Forums (auto-reset every 24 hours with GIFs & stickers), customizable profiles, and permanent private Friends messaging.
              </p>
            )}
            {infoModal === 'privacy' && (
              <p className="text-sm text-[#c6d0e8] leading-relaxed">
                We never store your face photo, Student ID image, email, or password. Your Student ID card is only checked once as quick proof you are a student. All profile info, friends, and chats live on this browser until you clear cookies/history. Forum messages reset every 24 hours.
              </p>
            )}
            {infoModal === 'guidelines' && (
              <p className="text-sm text-[#c6d0e8] leading-relaxed">
                Treat every student with respect. CampusTalk enforces an automatic English slang and profanity filter on all chats, forums, nicknames, bios, and custom hobbies. You can skip, report, unfriend, or block any user instantly at any time.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
