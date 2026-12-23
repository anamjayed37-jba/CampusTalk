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
  X,
  Users,
} from 'lucide-react';
import {
  FEATURED_UNIVERSITIES,
  type FeaturedUniversity,
} from '../shared/universities';
import { HERO_INTEREST_BUBBLES } from '../shared/interests';
import { DirectoryModal, UniversityDetailModal } from './UniversityModal';
import campusConnectImg from '../assets/images/campus_connect_illustration_1798040769273.jpg';
import studentIdImg from '../assets/images/student_id_illustration_1798040768703.jpg';
import campusCommunityImg from '../assets/images/campus_community_illustration_1798040768515.jpg';

interface LandingPageProps {
  onStartJoin: () => void;
  isAuthenticated: boolean;
  onEnterApp: () => void;
}

type UniFilter = 'all' | 'Public' | 'Private';

const Reveal: React.FC<{
  children: React.ReactNode;
  className?: string;
  delayMs?: number;
}> = ({ children, className = '', delayMs = 0 }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(
    () => typeof window === 'undefined' || typeof IntersectionObserver === 'undefined'
  );

  useEffect(() => {
    if (visible) return;
    const node = ref.current;
    if (!node) return;

    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -36px 0px' }
    );
    io.observe(node);

    // Safety fallback so nothing ever stays hidden on older mobile WebViews
    const fallback = window.setTimeout(() => {
      setVisible(true);
      io.disconnect();
    }, 1800);

    return () => {
      io.disconnect();
      window.clearTimeout(fallback);
    };
  }, [visible]);

  return (
    <div
      ref={ref}
      style={delayMs ? { transitionDelay: `${delayMs}ms` } : undefined}
      className={`ct-reveal ${visible ? 'ct-reveal-visible' : ''} ${className}`}
    >
      {children}
    </div>
  );
};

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
      <main className="flex-1">
        {/* Band 1: Dark Midnight Hero */}
        <section className="relative overflow-hidden">
          <div aria-hidden="true" className="absolute inset-0 ct-subtle-grid opacity-60 pointer-events-none" />
          <div
            aria-hidden="true"
            className="absolute -top-28 right-0 w-[480px] h-[480px] rounded-full bg-[#9278ff]/18 blur-[120px] pointer-events-none"
          />

          <div className="relative max-w-[1240px] mx-auto px-4 sm:px-7 pt-5 sm:pt-11 pb-16 sm:pb-24">
            {/* Minimal wordmark row */}
            <div className="flex items-center justify-between gap-4 mb-8 sm:mb-12">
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

            <div className="grid grid-cols-1 lg:grid-cols-[0.95fr_1.05fr] items-center gap-10 lg:gap-12">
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
                  <span>Student ID only · All Bangladesh campuses · Anonymous</span>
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

              {/* Wide Landscape Multi-University Campus Slideshow */}
              <div className="w-full space-y-3.5">
                <div className="relative">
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

                            <div className="absolute inset-0 bg-gradient-to-t from-[#050a18]/92 via-[#060c1d]/20 to-[#060c1d]/25 pointer-events-none" />
                            <div className="absolute inset-0 pointer-events-none shadow-[inset_0_0_52px_rgba(4,9,22,0.58)]" />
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

                {/* Contrast Highlight Cards below slideshow — crisp white + deep violet */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-2xl p-4 bg-white text-[#0e152b] shadow-[0_14px_34px_rgba(0,0,0,0.28)] flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold text-[#6246ea]">Anonymous 1-on-1</div>
                      <div className="text-sm sm:text-[15px] font-bold text-[#0e152b] mt-0.5">Someone who gets your vibe.</div>
                    </div>
                    <div className="flex -space-x-2 shrink-0">
                      <span className="w-7 h-7 rounded-full border-2 border-white bg-gradient-to-br from-[#9278ff] to-[#5d6dff]" />
                      <span className="w-7 h-7 rounded-full border-2 border-white bg-gradient-to-br from-[#54b8ff] to-[#2e86de]" />
                      <span className="w-7 h-7 rounded-full border-2 border-white bg-gradient-to-br from-[#6ee7c2] to-[#10b981]" />
                    </div>
                  </div>

                  <div className="rounded-2xl p-4 bg-[#141e39]/90 border border-white/15">
                    <div className="text-xs font-semibold text-[#6ee7c2]">University Forums</div>
                    <div className="text-sm sm:text-[15px] font-bold text-white mt-0.5">Daily 24h resets · GIFs & emojis.</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Band 2: Crisp White Contrast Band — Editorial Illustration + 4 Ways to Connect */}
        <section className="ct-light-band relative py-16 sm:py-24 overflow-hidden">
          <div className="max-w-[1240px] mx-auto px-4 sm:px-7">
            <Reveal>
              <div className="grid grid-cols-1 lg:grid-cols-[1.08fr_0.92fr] gap-10 lg:gap-14 items-center mb-14">
                <div>
                  <p className="inline-flex items-center gap-2.5 text-sm font-semibold text-[#6246ea] mb-3">
                    <span className="w-6 h-px bg-[#7c5cff]" aria-hidden="true" />
                    One space, four ways to connect
                  </p>
                  <h2 className="font-display font-extrabold text-3xl sm:text-[44px] leading-[1.1] tracking-tight text-[#0e152b] mb-4">
                    There’s more than one way
                    <br />
                    to <span className="ct-grad-text-dark">find your people.</span>
                  </h2>
                  <p className="text-[#4a5672] text-[15.5px] sm:text-[17px] leading-relaxed max-w-[580px] mb-6">
                    Match 1-on-1 across Bangladesh, connect inside your own campus, post anonymously in 24-hour university forums, or keep permanent private conversations with friends you meet along the way.
                  </p>
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-[#4f5d7c]">
                    <span className="inline-flex items-center gap-2 font-medium">
                      <Check className="w-4 h-4 text-[#6246ea]" />
                      Real-time across every network
                    </span>
                    <span className="inline-flex items-center gap-2 font-medium">
                      <Check className="w-4 h-4 text-[#6246ea]" />
                      Zero email or password
                    </span>
                    <span className="inline-flex items-center gap-2 font-medium">
                      <Check className="w-4 h-4 text-[#6246ea]" />
                      Permanent friend chats
                    </span>
                  </div>
                </div>

                {/* Custom Editorial Illustration on Crisp White Card */}
                <div className="relative">
                  <div
                    aria-hidden="true"
                    className="absolute -inset-3 rounded-[32px] bg-gradient-to-br from-[#9278ff]/20 via-transparent to-[#54b8ff]/20 blur-xl pointer-events-none"
                  />
                  <div className="relative rounded-[28px] bg-white border border-[#e3e8f6] shadow-[0_24px_60px_rgba(20,28,68,0.1)] p-3 sm:p-4 overflow-hidden">
                    <img
                      src={campusConnectImg}
                      alt="University students connecting via CampusTalk"
                      loading="lazy"
                      className="w-full h-auto rounded-[20px] object-cover aspect-[4/3]"
                    />
                  </div>
                </div>
              </div>
            </Reveal>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
              {[
                {
                  title: 'Stranger Chat',
                  desc: 'Meet a verified student from any university in Bangladesh anonymously.',
                  cta: 'Start chatting',
                  icon: <HeartHandshake className="w-6 h-6" />,
                  iconBg: 'bg-[#f1edff] text-[#6246ea]',
                  ctaColor: 'text-[#6246ea]',
                  delay: 0,
                },
                {
                  title: 'Interest Chat',
                  desc: 'Match strictly with students from your own university who share your hobbies.',
                  cta: 'Find a match',
                  icon: <Compass className="w-6 h-6" />,
                  iconBg: 'bg-[#e6faf3] text-[#0f9f78]',
                  ctaColor: 'text-[#0f9f78]',
                  delay: 70,
                },
                {
                  title: 'University Forums',
                  desc: 'Anonymous campus boards that auto-reset every 24 hours with GIF and emoji support.',
                  cta: 'Join forums',
                  icon: <MessageSquare className="w-6 h-6" />,
                  iconBg: 'bg-[#eef2ff] text-[#4355d6]',
                  ctaColor: 'text-[#4355d6]',
                  delay: 140,
                },
                {
                  title: 'Friends',
                  desc: 'Instant friend requests and permanent private messages with live online status.',
                  cta: 'Build your circle',
                  icon: <Users className="w-6 h-6" />,
                  iconBg: 'bg-[#e9f5ff] text-[#1778c2]',
                  ctaColor: 'text-[#1778c2]',
                  delay: 210,
                },
              ].map((card) => (
                <Reveal key={card.title} delayMs={card.delay}>
                  <button
                    onClick={primaryAction}
                    className="ct-white-card w-full h-full text-left rounded-[26px] p-6 flex flex-col justify-between min-h-[232px] cursor-pointer"
                  >
                    <div>
                      <div className={`w-12 h-12 rounded-2xl ${card.iconBg} flex items-center justify-center mb-5`}>
                        {card.icon}
                      </div>
                      <h3 className="font-display text-xl font-extrabold text-[#0e152b] mb-2">
                        {card.title}
                      </h3>
                      <p className="text-sm text-[#52607d] leading-relaxed">
                        {card.desc}
                      </p>
                    </div>
                    <span className={`mt-6 text-sm font-bold ${card.ctaColor} inline-flex items-center gap-1.5`}>
                      {card.cta} <ArrowRight className="w-4 h-4" />
                    </span>
                  </button>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* Band 3: Dark Midnight — Universities Rail with Interactive Pop-ups */}
        <section className="py-16 sm:py-24 border-y border-white/10 bg-gradient-to-b from-[#0b1224] via-[#0d162e] to-[#090f1f]">
          <div className="max-w-[1240px] mx-auto px-5 sm:px-7">
            <Reveal>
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
                    Real campus photos from leading public and private universities across Bangladesh. Tap any card to view details.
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
            </Reveal>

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
                    <div className="absolute top-4 right-4 text-[11px] font-bold text-[#dce4f7] drop-shadow">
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

        {/* Band 4: Crisp White Contrast Feature Panel inside Dark Midnight Canvas */}
        <section className="max-w-[1240px] mx-auto px-4 sm:px-7 py-16 sm:py-24">
          <Reveal>
            <div className="relative rounded-[32px] bg-white text-[#0e152b] p-6 sm:p-10 lg:p-14 shadow-[0_32px_90px_rgba(0,0,0,0.4)] overflow-hidden">
              <div
                aria-hidden="true"
                className="absolute -top-24 -right-24 w-72 h-72 rounded-full bg-[#9278ff]/12 blur-3xl pointer-events-none"
              />
              <div
                aria-hidden="true"
                className="absolute -bottom-24 -left-24 w-72 h-72 rounded-full bg-[#54b8ff]/12 blur-3xl pointer-events-none"
              />

              <div className="relative grid grid-cols-1 lg:grid-cols-[1.05fr_0.95fr] gap-10 lg:gap-14 items-center">
                <div>
                  <p className="inline-flex items-center gap-2.5 text-xs font-semibold text-[#6246ea] mb-3">
                    <span className="w-6 h-px bg-[#7c5cff]" aria-hidden="true" />
                    A simple way in
                  </p>
                  <h2 className="font-display font-extrabold text-3xl sm:text-[42px] leading-[1.1] tracking-tight text-[#0e152b] mb-4">
                    One quick check.
                    <br />
                    <span className="ct-grad-text-dark">Then you’re in.</span>
                  </h2>
                  <p className="text-[#4a5672] text-base leading-relaxed mb-7 max-w-[540px]">
                    CampusTalk is built exclusively for active university students. Scan or upload your Student ID card — we never check or store your face.
                  </p>

                  <div className="space-y-4">
                    {[
                      {
                        no: '01',
                        title: 'Scan on mobile or upload any photo',
                        desc: 'Use your camera or upload any photo format of your Student ID card — English or Bangla.',
                      },
                      {
                        no: '02',
                        title: 'Fast student & campus check',
                        desc: 'Reads your name, Student ID, university, and study period in seconds.',
                      },
                      {
                        no: '03',
                        title: 'Pick a nickname & step straight in',
                        desc: 'No email, no password, no login. Saved on this browser until you clear cookies or history.',
                      },
                    ].map((step) => (
                      <div
                        key={step.no}
                        className="grid grid-cols-[42px_1fr] gap-4 pb-4 border-b border-[#e8ecf7] last:border-b-0 last:pb-0"
                      >
                        <div className="w-10 h-10 rounded-xl bg-[#f1edff] text-[#6246ea] font-display font-extrabold text-sm flex items-center justify-center tabular-nums">
                          {step.no}
                        </div>
                        <div>
                          <div className="font-bold text-[15px] text-[#0e152b]">{step.title}</div>
                          <p className="text-sm text-[#52607d] mt-1 leading-relaxed">{step.desc}</p>
                        </div>
                      </div>
                    ))}
                  </div>

                  <button
                    onClick={primaryAction}
                    className="ct-btn-primary mt-8 inline-flex items-center gap-2 px-6 py-3.5 rounded-2xl text-sm font-bold cursor-pointer whitespace-nowrap"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Verify Student ID & Join</span>
                  </button>
                </div>

                {/* Bespoke Student ID Verification Illustration */}
                <div className="flex flex-col items-center">
                  <div className="w-full max-w-md rounded-[26px] bg-[#f8f9ff] border border-[#e3e8f6] p-4 sm:p-5">
                    <img
                      src={studentIdImg}
                      alt="Scanning a student ID card with a smartphone"
                      loading="lazy"
                      className="w-full h-auto rounded-[18px] object-cover aspect-[4/3] mix-blend-multiply"
                    />
                  </div>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs font-medium text-[#52607d]">
                    <span className="inline-flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5 text-[#0f9f78]" />
                      No face recognition
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5 text-[#0f9f78]" />
                      Raw ID image never stored
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </Reveal>
        </section>

        {/* Band 5: Dark Midnight — Campus Constellation Illustration + Interest Cloud */}
        <section className="py-16 sm:py-24 bg-gradient-to-b from-transparent via-[#7468ff]/[0.07] to-transparent">
          <div className="max-w-[1240px] mx-auto px-5 sm:px-7">
            <Reveal>
              <div className="grid grid-cols-1 lg:grid-cols-[0.95fr_1.05fr] gap-10 lg:gap-14 items-center">
                <div className="order-2 lg:order-1">
                  <div className="relative rounded-[28px] overflow-hidden border border-white/12 bg-[#090f1f] shadow-[0_26px_70px_rgba(0,0,0,0.45)]">
                    <img
                      src={campusCommunityImg}
                      alt="Connected Bangladesh university student communities"
                      loading="lazy"
                      className="w-full h-auto object-cover aspect-[16/9]"
                    />
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 bg-gradient-to-t from-[#090f1f]/60 via-transparent to-transparent pointer-events-none"
                    />
                  </div>
                </div>

                <div className="order-1 lg:order-2">
                  <p className="inline-flex items-center gap-2.5 text-xs font-semibold text-[#b9aaff] mb-3">
                    <span className="w-6 h-px bg-[#9278ff]" aria-hidden="true" />
                    Find a shared wavelength
                  </p>
                  <h2 className="font-display font-extrabold text-3xl sm:text-[42px] leading-[1.1] tracking-tight text-white mb-3">
                    From “what’s your major?”
                    <br />
                    to <span className="ct-grad-text">“same here!”</span>
                  </h2>
                  <p className="text-[#a8b2ca] text-base mb-7">
                    Pick up to 8 interests total — mix preset hobbies or add your own custom ones inside your profile to find students who think like you.
                  </p>

                  <div className="flex flex-wrap gap-2.5 mb-8">
                    {HERO_INTEREST_BUBBLES.map((item, i) => (
                      <button
                        key={item}
                        onClick={primaryAction}
                        className={`px-4 py-2 rounded-full text-sm text-[#e5e9fb] border transition-colors cursor-pointer ct-float ${
                          i % 3 === 0
                            ? 'bg-[#7d70ff]/16 border-[#9278ff]/38 ct-float-delay-2'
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
                    className="px-5 py-3 rounded-xl text-sm font-bold text-[#e6eaff] bg-white/[0.06] border border-white/14 hover:bg-white/12 transition-colors cursor-pointer"
                  >
                    Build your profile →
                  </button>
                </div>
              </div>
            </Reveal>
          </div>
        </section>

        {/* Band 6: Crisp White Final Call to Action */}
        <section className="max-w-[1240px] mx-auto px-4 sm:px-7 py-12 sm:py-20">
          <Reveal>
            <div className="relative rounded-[32px] p-8 sm:p-12 bg-white text-[#0e152b] shadow-[0_30px_80px_rgba(0,0,0,0.38)] overflow-hidden flex flex-col md:flex-row md:items-center justify-between gap-7">
              <div
                aria-hidden="true"
                className="absolute right-0 top-0 bottom-0 w-1/2 bg-gradient-to-l from-[#f0edff] via-[#f6f8ff]/60 to-transparent pointer-events-none"
              />
              <div className="relative">
                <p className="inline-flex items-center gap-2.5 text-xs font-semibold text-[#6246ea] mb-3">
                  <span className="w-6 h-px bg-[#7c5cff]" aria-hidden="true" />
                  Your next conversation starts here
                </p>
                <h2 className="font-display font-extrabold text-3xl sm:text-[42px] leading-[1.1] text-[#0e152b]">
                  No names. Just strangers.
                  <br />
                  <span className="ct-grad-text-dark">And real campus talk.</span>
                </h2>
              </div>

              <div className="relative flex flex-wrap gap-3 shrink-0">
                <button
                  onClick={primaryAction}
                  className="ct-btn-primary inline-flex items-center gap-2 px-7 py-4 rounded-2xl text-sm font-bold cursor-pointer whitespace-nowrap"
                >
                  <span>{isAuthenticated ? 'Open CampusTalk' : 'Scan ID & Enter'}</span>
                  <ArrowUpRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </Reveal>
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
                aria-label="Close modal"
                className="w-9 h-9 rounded-full bg-white/5 border border-white/10 text-white flex items-center justify-center hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {infoModal === 'about' && (
              <p className="text-sm text-[#c6d0e8] leading-relaxed">
                CampusTalk connects verified university students across Bangladesh through anonymous Stranger Chat, same-university Interest Chat, University Discussion Forums (auto-reset every 24 hours with GIFs & emojis), customizable profiles, and permanent private Friends messaging.
              </p>
            )}
            {infoModal === 'privacy' && (
              <p className="text-sm text-[#c6d0e8] leading-relaxed">
                We never store your face photo, Student ID image, email, or password. Your Student ID card is only checked once as quick proof you are a student. All profile info, friends, and chats stay saved until you clear cookies/history, delete them, or block a user. Forum messages reset every 24 hours.
              </p>
            )}
            {infoModal === 'guidelines' && (
              <p className="text-sm text-[#c6d0e8] leading-relaxed">
                Treat every student with respect. CampusTalk enforces an automatic English slang and profanity filter on all chats, forums, nicknames, bios, and custom hobbies. You can skip, unfriend, or block any user instantly at any time.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
