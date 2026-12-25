import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Camera,
  Check,
  ChevronDown,
  Clock,
  Compass,
  Dices,
  Gamepad2,
  HeartHandshake,
  Lock,
  MessageSquare,
  Mic,
  Palette,
  Pause,
  Play,
  RefreshCw,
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
import { useBodyScrollLock } from '../lib/useBodyScrollLock';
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
type StoryKey = 'stranger' | 'voice' | 'interest' | 'forums' | 'friends';

const STORY_ORDER: StoryKey[] = ['stranger', 'voice', 'interest', 'forums', 'friends'];

const Reveal: React.FC<{
  children: React.ReactNode;
  className?: string;
  delayMs?: number;
  variant?: 'up' | 'left' | 'right';
}> = ({ children, className = '', delayMs = 0, variant = 'up' }) => {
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
      { threshold: 0.08, rootMargin: '0px 0px -30px 0px' }
    );
    io.observe(node);

    const fallback = window.setTimeout(() => {
      setVisible(true);
      io.disconnect();
    }, 1600);

    return () => {
      io.disconnect();
      window.clearTimeout(fallback);
    };
  }, [visible]);

  const baseClass =
    variant === 'left'
      ? 'ct-reveal-left'
      : variant === 'right'
        ? 'ct-reveal-right'
        : 'ct-reveal';

  return (
    <div
      ref={ref}
      style={delayMs ? { transitionDelay: `${delayMs}ms` } : undefined}
      className={`${baseClass} ${visible ? 'ct-reveal-visible' : ''} ${className}`}
    >
      {children}
    </div>
  );
};

function handleSpotlightMove(e: React.MouseEvent<HTMLElement>) {
  const rect = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`);
  e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`);
}

export const LandingPage: React.FC<LandingPageProps> = ({
  onStartJoin,
  isAuthenticated,
  onEnterApp,
}) => {
  const railRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const [activeUni, setActiveUni] = useState<FeaturedUniversity | null>(null);
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const [infoModal, setInfoModal] = useState<'about' | 'privacy' | 'guidelines' | null>(null);
  const [uniFilter, setUniFilter] = useState<UniFilter>('all');
  const [railPaused, setRailPaused] = useState(false);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  // Automatic Hero Campus Showcase state
  const [heroIndex, setHeroIndex] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);

  // Interactive Feature Story Swipe Stage state
  const [storyKey, setStoryKey] = useState<StoryKey>('stranger');
  const [storyDir, setStoryDir] = useState<'next' | 'prev'>('next');
  const storySwipeStartXRef = useRef<number | null>(null);

  // Interactive Homepage Poll Sandbox state (local-only preview)
  const [samplePollIdx, setSamplePollIdx] = useState(0);
  const [sampleVotes, setSampleVotes] = useState<Record<number, 'a' | 'b'>>({});
  // Expandable FAQ accordion state
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  useBodyScrollLock(Boolean(infoModal));

  useEffect(() => {
    if (!infoModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInfoModal(null);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [infoModal]);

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

  const marqueeRowA = useMemo(() => [...heroSlides, ...heroSlides], [heroSlides]);
  const marqueeRowB = useMemo(() => {
    const rev = [...heroSlides].reverse();
    return [...rev, ...rev];
  }, [heroSlides]);

  const primaryAction = isAuthenticated ? onEnterApp : onStartJoin;

  // Silky compositor-only top scroll progress bar (scaleX)
  useEffect(() => {
    let rafId = 0;
    const updateProgress = () => {
      rafId = 0;
      const el = progressRef.current;
      if (!el) return;
      const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const pct = Math.min(1, Math.max(0, window.scrollY / max));
      el.style.transform = `scaleX(${pct})`;
    };
    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(updateProgress);
    };
    updateProgress();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  // Auto-advance hero campus showcase (paused while hovering, manually paused, modal open, or hidden tab)
  const showcaseBlocked = heroPaused || Boolean(activeUni) || directoryOpen || Boolean(infoModal);
  useEffect(() => {
    if (showcaseBlocked || heroSlides.length <= 1) return;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      setHeroIndex((prev) => (prev + 1) % heroSlides.length);
    }, 4200);
    return () => window.clearInterval(timer);
  }, [showcaseBlocked, heroSlides.length]);

  const goHero = useCallback(
    (delta: 1 | -1) => {
      setHeroIndex((prev) => (prev + delta + heroSlides.length) % heroSlides.length);
    },
    [heroSlides.length]
  );

  // Interactive Story Stage switching & swiping
  const selectStory = useCallback(
    (next: StoryKey) => {
      if (next === storyKey) return;
      const curIdx = STORY_ORDER.indexOf(storyKey);
      const nextIdx = STORY_ORDER.indexOf(next);
      setStoryDir(nextIdx > curIdx ? 'next' : 'prev');
      setStoryKey(next);
    },
    [storyKey]
  );

  const stepStory = useCallback(
    (delta: 1 | -1) => {
      const curIdx = STORY_ORDER.indexOf(storyKey);
      const nextIdx = (curIdx + delta + STORY_ORDER.length) % STORY_ORDER.length;
      setStoryDir(delta > 0 ? 'next' : 'prev');
      setStoryKey(STORY_ORDER[nextIdx]);
    },
    [storyKey]
  );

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
      if (document.hidden || !railRef.current) return;
      const node = railRef.current;
      const atEnd = node.scrollLeft + node.clientWidth >= node.scrollWidth - 16;
      if (atEnd) {
        node.scrollTo({ left: 0, behavior: 'smooth' });
      } else {
        node.scrollBy({ left: 286, behavior: 'smooth' });
      }
    }, 3400);

    return () => window.clearInterval(timer);
  }, [railPaused, activeUni, directoryOpen, infoModal, filteredUniversities.length]);

  const handleFilterChange = (next: UniFilter) => {
    setUniFilter(next);
    railRef.current?.scrollTo({ left: 0, behavior: 'smooth' });
  };

  const stories: Array<{
    key: StoryKey;
    title: string;
    shortTitle: string;
    desc: string;
    cta: string;
    accentText: string;
    accentBg: string;
    icon: React.ReactNode;
    previewLines: Array<{ from: 'a' | 'b'; text: string }>;
    meta: string;
  }> = [
    {
      key: 'stranger',
      title: 'Stranger Chat',
      shortTitle: 'Stranger',
      desc: 'Jump into instant 1-on-1 conversations with verified students from any university across Bangladesh. Play Tic-Tac-Toe, RPS Duel, or write your own Truth, Dare & Trivia.',
      cta: 'Start chatting',
      accentText: 'text-[#6246ea]',
      accentBg: 'bg-[#f1edff] text-[#6246ea]',
      icon: <HeartHandshake className="w-5 h-5" />,
      meta: 'All Bangladesh campuses · Anonymous 1:1',
      previewLines: [
        { from: 'a', text: 'Hey! Which campus are you from?' },
        { from: 'b', text: 'Guess in 3 tries! Want to play an RPS duel?' },
        { from: 'a', text: 'You’re on! Dropping the card now.' },
      ],
    },
    {
      key: 'voice',
      title: 'Voice Chat',
      shortTitle: 'Voice',
      desc: 'Skip the typing and talk live 1-on-1 anonymously using direct browser-to-browser audio. Mute, skip anytime, and play Tic-Tac-Toe or RPS Duel while talking.',
      cta: 'Try Voice Chat',
      accentText: 'text-[#0ea5a4]',
      accentBg: 'bg-[#e6faf8] text-[#0ea5a4]',
      icon: <Mic className="w-5 h-5" />,
      meta: 'Direct P2P audio · Mute, skip & games',
      previewLines: [
        { from: 'a', text: 'Live voice connected · 01:24' },
        { from: 'b', text: 'Mic on! Let’s play Tic-Tac-Toe while chatting.' },
        { from: 'a', text: 'Game card dropped — your move!' },
      ],
    },
    {
      key: 'interest',
      title: 'Interest Chat',
      shortTitle: 'Interests',
      desc: 'Locked strictly to your own university. Combine up to 8 preset and custom hobbies to match with people who share your exact wavelength.',
      cta: 'Find a match',
      accentText: 'text-[#0f9f78]',
      accentBg: 'bg-[#e6faf3] text-[#0f9f78]',
      icon: <Compass className="w-5 h-5" />,
      meta: 'Same campus only · Up to 8 shared hobbies',
      previewLines: [
        { from: 'a', text: 'Matched on Late-night Coding & Coffee' },
        { from: 'b', text: 'Best tea stall near campus after 8pm?' },
        { from: 'a', text: 'Right behind the central library!' },
      ],
    },
    {
      key: 'forums',
      title: 'University Forums',
      shortTitle: 'Forums',
      desc: 'Open anonymous campus boards for 100+ universities. Launch live polls, drop GIFs and emoji bursts — everything resets fresh every 24 hours.',
      cta: 'Join forums',
      accentText: 'text-[#4355d6]',
      accentBg: 'bg-[#eef2ff] text-[#4355d6]',
      icon: <MessageSquare className="w-5 h-5" />,
      meta: '100+ universities · Daily 24h auto-reset',
      previewLines: [
        { from: 'a', text: 'Poll: 8am lecture or 2pm lab?' },
        { from: 'b', text: '72% voted 2pm lab.' },
        { from: 'a', text: 'How is finals week going for everyone?' },
      ],
    },
    {
      key: 'friends',
      title: 'Friends',
      shortTitle: 'Friends',
      desc: 'Turn great anonymous conversations into lasting private friendships with instant friend requests, live presence, and themeable DM rooms.',
      cta: 'Build your circle',
      accentText: 'text-[#1778c2]',
      accentBg: 'bg-[#e9f5ff] text-[#1778c2]',
      icon: <Users className="w-5 h-5" />,
      meta: 'Permanent DMs · Live online status',
      previewLines: [
        { from: 'a', text: 'Same canteen table tomorrow at 1pm?' },
        { from: 'b', text: 'Deal! Switching this chat to Aurora theme.' },
        { from: 'a', text: 'Tic-Tac-Toe rematch first?' },
      ],
    },
  ];

  const activeStory = stories.find((s) => s.key === storyKey) || stories[0];

  const activeHeroUni = heroSlides[heroIndex] || heroSlides[0];

  return (
    <div className="min-h-screen flex flex-col ct-page-landing">
      {/* Silky Scroll Progress Ribbon */}
      <div
        ref={progressRef}
        aria-hidden="true"
        className="ct-scroll-progress fixed top-0 left-0 right-0 h-[3px] z-50 bg-gradient-to-r from-[#9278ff] via-[#54b8ff] to-[#6ee7c2] pointer-events-none"
        style={{ transform: 'scaleX(0)' }}
      />

      <main className="flex-1">
        {/* Band 1: Kinetic Dark Midnight Hero with Interactive Swipeable Card Deck */}
        <section className="relative overflow-hidden">
          <div aria-hidden="true" className="absolute inset-0 ct-subtle-grid opacity-55 pointer-events-none" />
          <div
            aria-hidden="true"
            className="absolute -top-28 -right-12 w-[520px] h-[520px] rounded-full ct-glow-violet opacity-85 pointer-events-none"
          />
          <div
            aria-hidden="true"
            className="absolute top-36 -left-24 w-[420px] h-[420px] rounded-full ct-glow-cyan opacity-55 pointer-events-none"
          />

          <div className="relative max-w-[1240px] mx-auto px-4 sm:px-7 pt-5 sm:pt-10 pb-14 sm:pb-20">
            {/* Minimal wordmark row */}
            <header className="flex items-center justify-between gap-4 mb-9 sm:mb-12">
              <div className="flex items-center gap-2.5 font-display font-extrabold text-[22px] tracking-tight whitespace-nowrap shrink-0">
                <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#9278ff] to-[#54b8ff] flex items-center justify-center shadow-[0_8px_25px_rgba(111,105,255,0.35)]">
                  <MessageSquare className="w-4 h-4 text-white" />
                </span>
                <span className="text-[#f5f7ff]">
                  campus<em className="not-italic text-[#b7a7ff]">talk</em>
                </span>
              </div>

              <div className="flex items-center gap-4">
                <button
                  onClick={() => setDirectoryOpen(true)}
                  className="hidden sm:inline-block text-sm font-semibold text-[#c6d0e8] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  Universities
                </button>
                <button
                  onClick={primaryAction}
                  className="px-4 py-2.5 rounded-xl text-sm font-bold text-[#e6eaff] bg-white/[0.08] border border-white/15 hover:bg-white/16 hover:-translate-y-0.5 transition-all cursor-pointer whitespace-nowrap shrink-0"
                >
                  {isAuthenticated ? 'Open App →' : 'Scan ID →'}
                </button>
              </div>
            </header>

            <div className="grid grid-cols-1 lg:grid-cols-[0.96fr_1.04fr] items-center gap-12 lg:gap-14">
              <div className="max-w-[620px]">
                <p className="inline-flex items-center gap-2.5 text-sm font-semibold text-[#b9aaff] tracking-wide mb-4 ct-stage-swap">
                  <span className="w-6 h-px bg-[#9278ff]" aria-hidden="true" />
                  Bangladesh’s anonymous student network
                </p>

                <h1
                  className="font-display font-extrabold text-[#f5f7ff] tracking-[-1.4px] leading-[1.04] mb-5 ct-stage-swap ct-stagger-1"
                  style={{ fontSize: 'clamp(38px, 6.2vw, 70px)', textWrap: 'balance' }}
                >
                  Your campus.
                  <br />
                  Your people.
                  <br />
                  <span className="ct-grad-text-kinetic">A little less ordinary.</span>
                </h1>

                <p className="text-[15.5px] sm:text-[17px] text-[#c8d2e8] leading-[1.7] max-w-[560px] mb-7 ct-stage-swap ct-stagger-2">
                  Meet verified students across Bangladesh, jump into 24-hour university forums, play live mini-games mid-chat, and build real friendships — zero email, zero password.
                </p>

                <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3 mb-8 ct-stage-swap ct-stagger-3">
                  <button
                    onClick={primaryAction}
                    className="ct-btn-primary inline-flex items-center justify-center gap-2 px-7 py-4 sm:py-3.5 rounded-2xl text-[15px] font-bold cursor-pointer whitespace-nowrap group"
                  >
                    <span>{isAuthenticated ? 'Enter CampusTalk' : 'Scan ID & Enter'}</span>
                    <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                  </button>
                  <button
                    onClick={() => setDirectoryOpen(true)}
                    className="inline-flex items-center justify-center gap-2 px-5 py-4 sm:py-3.5 rounded-2xl text-[15px] font-bold text-[#e6eaff] bg-white/[0.06] border border-white/14 hover:bg-white/12 hover:-translate-y-0.5 transition-all cursor-pointer whitespace-nowrap"
                  >
                    <span>Explore 100+ campuses</span>
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-4 sm:gap-6 max-w-md pt-5 border-t border-white/10 ct-stage-swap ct-stagger-4">
                  <div>
                    <div className="font-display font-extrabold text-2xl sm:text-[26px] text-white tabular-nums">1 : 1</div>
                    <div className="text-xs sm:text-sm text-[#b3bfd8] mt-0.5">Live chat & games</div>
                  </div>
                  <div>
                    <div className="font-display font-extrabold text-2xl sm:text-[26px] text-white tabular-nums">100+</div>
                    <div className="text-xs sm:text-sm text-[#b3bfd8] mt-0.5">BD universities</div>
                  </div>
                  <div>
                    <div className="font-display font-extrabold text-2xl sm:text-[26px] text-white tabular-nums">24h</div>
                    <div className="text-xs sm:text-sm text-[#b3bfd8] mt-0.5">Forum resets</div>
                  </div>
                </div>
              </div>

              {/* Automatic Full-Campus Showcase (smooth crossfade + subtle zoom, zero edge bleed) */}
              <div
                className="w-full max-w-[620px] mx-auto space-y-3.5"
                onMouseEnter={() => setHeroPaused(true)}
                onMouseLeave={() => setHeroPaused(false)}
              >
                <div className="relative ct-depth-float-slow">
                  <div
                    aria-hidden="true"
                    className="hidden sm:block absolute -inset-x-2 inset-y-2.5 translate-y-2 rounded-[28px] bg-gradient-to-br from-[#9278ff]/22 via-[#54b8ff]/12 to-[#6ee7c2]/16 border border-white/10 pointer-events-none"
                  />
                  <div
                    role="region"
                    aria-roledescription="carousel"
                    aria-label="Featured Bangladesh university campuses"
                    className="ct-hero-showcase-clip relative w-full aspect-[4/3] sm:aspect-[16/10] rounded-[24px] overflow-hidden bg-[#070d1d] isolate shadow-[0_32px_80px_rgba(0,0,0,0.58)]"
                  >
                  {/* Crossfading full-bleed campus layers */}
                  {heroSlides.map((uni, idx) => {
                    const isActive = idx === heroIndex;
                    const isAdjacent =
                      idx === (heroIndex + 1) % heroSlides.length ||
                      idx === (heroIndex - 1 + heroSlides.length) % heroSlides.length;
                    if (!isActive && !isAdjacent) return null;
                    const showPhoto = Boolean(uni.image) && !brokenImages[uni.slug];

                    return (
                      <div
                        key={uni.slug}
                        aria-hidden={!isActive}
                        className={`absolute inset-0 transition-opacity duration-700 ease-out ${
                          isActive ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'
                        }`}
                      >
                        {showPhoto ? (
                          <img
                            src={uni.image}
                            alt={`${uni.name} campus`}
                            draggable={false}
                            referrerPolicy="no-referrer"
                            loading={isActive ? 'eager' : 'lazy'}
                            decoding="async"
                            onError={() =>
                              setBrokenImages((prev) => ({ ...prev, [uni.slug]: true }))
                            }
                            className={`block w-full h-full object-cover object-center ${
                              isActive ? 'ct-hero-kenburns' : ''
                            }`}
                          />
                        ) : (
                          <div
                            className={`w-full h-full bg-gradient-to-br ${uni.gradient} flex items-center justify-center font-display font-extrabold text-6xl text-white/25`}
                          >
                            {uni.shortName}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* Seamless dark bottom scrim for guaranteed contrast & clean bottom edge */}
                  <div
                    aria-hidden="true"
                    className="ct-hero-scrim absolute inset-x-0 -bottom-px h-[58%] z-20 pointer-events-none"
                  />

                  {/* Subtle top vignette */}
                  <div
                    aria-hidden="true"
                    className="absolute inset-x-0 top-0 h-20 z-20 bg-gradient-to-b from-[#070d1d]/45 to-transparent pointer-events-none"
                  />

                  {/* Active campus caption + clickable details trigger */}
                  {activeHeroUni && (
                    <button
                      type="button"
                      onClick={() => setActiveUni(activeHeroUni)}
                      className="group absolute inset-0 z-30 flex items-end p-5 sm:p-6 text-left cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#9278ff] rounded-[24px]"
                    >
                      <div
                        key={activeHeroUni.slug}
                        className="ct-stage-swap w-full flex items-end justify-between gap-4"
                      >
                        <div className="min-w-0">
                          <div className="text-[11px] sm:text-xs font-semibold text-[#6ee7c2] mb-1">
                            {activeHeroUni.shortName} · {activeHeroUni.type} · {activeHeroUni.location}
                          </div>
                          <div className="font-display font-extrabold text-lg sm:text-[22px] text-white leading-snug truncate">
                            {activeHeroUni.name}
                          </div>
                          <div className="text-xs sm:text-[13px] text-[#d6ddf0] truncate mt-0.5">
                            {activeHeroUni.tagline}
                          </div>
                        </div>
                        <span className="hidden sm:inline-flex items-center gap-1 text-xs font-bold text-[#e6eaff] group-hover:text-white shrink-0 pb-0.5">
                          Details
                          <ArrowUpRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                        </span>
                      </div>
                    </button>
                  )}

                  {/* Hairline auto-advance progress bar flush inside bottom edge */}
                  <div
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[3px] z-30 bg-white/10 pointer-events-none overflow-hidden"
                  >
                    <div
                      key={`${heroIndex}-${showcaseBlocked ? 'p' : 'r'}`}
                      className={`h-full w-full origin-left bg-gradient-to-r from-[#9278ff] via-[#54b8ff] to-[#6ee7c2] ${
                        showcaseBlocked ? 'scale-x-0' : 'ct-slide-progress'
                      }`}
                    />
                  </div>

                  {/* Crisp inset border ring rendered ABOVE slides so zero subpixel image edge bleeds */}
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 z-40 rounded-[24px] ring-1 ring-inset ring-white/15 pointer-events-none"
                    />
                  </div>
                </div>

                {/* Minimal Auto-Showcase Footer Row */}
                <div className="flex items-center justify-between gap-4 px-1">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="text-xs font-semibold text-[#9eb0d4] tabular-nums whitespace-nowrap">
                      {String(heroIndex + 1).padStart(2, '0')} / {heroSlides.length}
                    </span>
                    <span aria-hidden="true" className="text-white/20">
                      ·
                    </span>
                    <span className="text-xs text-[#a8b6d4] truncate">
                      {activeHeroUni?.shortName} campus showcase
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setHeroPaused((p) => !p)}
                      aria-label={heroPaused ? 'Resume automatic transition' : 'Pause automatic transition'}
                      className="w-9 h-9 rounded-full bg-white/[0.06] border border-white/14 text-[#e6eaff] flex items-center justify-center hover:bg-white/14 transition-colors cursor-pointer"
                    >
                      {heroPaused ? <Play className="w-3.5 h-3.5 ml-0.5" /> : <Pause className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => goHero(-1)}
                      aria-label="Previous campus"
                      className="w-9 h-9 rounded-full bg-white/[0.06] border border-white/14 text-white flex items-center justify-center hover:bg-white/14 transition-colors cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => goHero(1)}
                      aria-label="Next campus"
                      className="w-9 h-9 rounded-full bg-white/[0.06] border border-white/14 text-white flex items-center justify-center hover:bg-white/14 transition-colors cursor-pointer"
                    >
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Dual-Direction Infinite Campus Marquee */}
        <section
          aria-label="Universities on CampusTalk"
          className="ct-marquee-wrap py-5 border-y border-white/10 bg-[#0b1224]/90 overflow-hidden space-y-2.5"
        >
          <div className="ct-marquee-track gap-3">
            {marqueeRowA.map((uni, i) => (
              <button
                key={`a-${uni.slug}-${i}`}
                type="button"
                onClick={() => setActiveUni(uni)}
                className="px-4 py-2 rounded-xl border border-white/10 bg-white/[0.03] hover:bg-[#9278ff]/18 hover:border-[#9278ff]/45 transition-colors text-xs sm:text-sm font-semibold text-[#dce4f7] whitespace-nowrap cursor-pointer inline-flex items-center gap-2"
              >
                <span className="font-display font-extrabold text-[#b7a7ff]">{uni.shortName}</span>
                <span className="text-white/30">·</span>
                <span>{uni.name}</span>
              </button>
            ))}
          </div>
          <div className="ct-marquee-track-rev gap-3">
            {marqueeRowB.map((uni, i) => (
              <button
                key={`b-${uni.slug}-${i}`}
                type="button"
                onClick={() => setActiveUni(uni)}
                className="px-4 py-2 rounded-xl border border-white/10 bg-white/[0.02] hover:bg-[#54b8ff]/16 hover:border-[#54b8ff]/45 transition-colors text-xs sm:text-sm font-medium text-[#b5c2de] whitespace-nowrap cursor-pointer inline-flex items-center gap-2"
              >
                <span className="font-display font-bold text-[#6ee7c2]">{uni.location}</span>
                <span className="text-white/30">/</span>
                <span>{uni.shortName}</span>
                <span className="text-white/30">·</span>
                <span>{uni.type}</span>
              </button>
            ))}
          </div>
        </section>

        {/* Band 2: Crisp White Contrast Band — Swipeable Interactive Experience Stage */}
        <section className="ct-light-band ct-defer relative py-16 sm:py-24 overflow-hidden">
          <div className="max-w-[1240px] mx-auto px-4 sm:px-7">
            <div className="grid grid-cols-1 lg:grid-cols-[1.06fr_0.94fr] gap-10 lg:gap-14 items-center mb-14">
              <Reveal variant="left">
                <div>
                  <p className="inline-flex items-center gap-2.5 text-sm font-semibold text-[#6246ea] mb-3">
                    <span className="w-6 h-px bg-[#7c5cff]" aria-hidden="true" />
                    One space, five ways to connect
                  </p>
                  <h2 className="font-display font-extrabold text-3xl sm:text-[44px] leading-[1.08] tracking-tight text-[#0e152b] mb-4">
                    Swipe between vibes.
                    <br />
                    <span className="ct-grad-text-dark">Never a dull chat.</span>
                  </h2>
                  <p className="text-[#4a5672] text-[15.5px] sm:text-[17px] leading-relaxed max-w-[560px] mb-6">
                    Switch effortlessly between nationwide Stranger Chat, live peer-to-peer Voice Chat, same-campus Interest Chat, daily 24-hour University Forums, and permanent private Friends messaging.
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
                      Built-in live games
                    </span>
                  </div>
                </div>
              </Reveal>

              <Reveal variant="right" delayMs={80}>
                <div className="relative">
                  <div
                    aria-hidden="true"
                    className="absolute -inset-4 rounded-[36px] ct-glow-cyan opacity-45 pointer-events-none"
                  />
                  <div className="ct-depth-light ct-depth-float-alt relative rounded-[28px] bg-white border border-[#e3e8f6] p-3 sm:p-4 overflow-hidden">
                    <img
                      src={campusConnectImg}
                      alt="University students connecting via CampusTalk"
                      loading="lazy"
                      decoding="async"
                      className="w-full h-auto rounded-[20px] object-cover aspect-[4/3]"
                    />
                  </div>
                </div>
              </Reveal>
            </div>

            {/* Interactive Swipeable Mode Explorer */}
            <Reveal>
              <div className="ct-depth-light rounded-[30px] bg-white border border-[#e2e7f4] overflow-hidden">
                {/* Segmented Tab Bar */}
                <div className="p-2.5 sm:p-3 border-b border-[#ebeff9] bg-[#f7f9ff] flex items-center justify-between gap-3">
                  <div className="flex gap-1.5 overflow-x-auto ct-rail">
                    {stories.map((s) => {
                      const active = s.key === storyKey;
                      return (
                        <button
                          key={s.key}
                          type="button"
                          onClick={() => selectStory(s.key)}
                          className={`px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-bold whitespace-nowrap inline-flex items-center gap-2 transition-all cursor-pointer ${
                            active
                              ? 'bg-[#0e152b] text-white shadow-md -translate-y-px'
                              : 'text-[#52607d] hover:text-[#0e152b] hover:bg-white'
                          }`}
                        >
                          {s.icon}
                          <span>{s.shortTitle}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="hidden sm:flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => stepStory(-1)}
                      aria-label="Previous mode"
                      className="w-9 h-9 rounded-xl border border-[#dde4f2] text-[#0e152b] hover:bg-[#eef2ff] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => stepStory(1)}
                      aria-label="Next mode"
                      className="w-9 h-9 rounded-xl border border-[#dde4f2] text-[#0e152b] hover:bg-[#eef2ff] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Swipeable Live Story Body */}
                <div
                  key={activeStory.key}
                  onTouchStart={(e) => {
                    storySwipeStartXRef.current = e.touches[0].clientX;
                  }}
                  onTouchEnd={(e) => {
                    if (storySwipeStartXRef.current === null) return;
                    const dx = e.changedTouches[0].clientX - storySwipeStartXRef.current;
                    storySwipeStartXRef.current = null;
                    if (dx < -50) stepStory(1);
                    else if (dx > 50) stepStory(-1);
                  }}
                  className={`${
                    storyDir === 'next' ? 'ct-swipe-in-right' : 'ct-swipe-in-left'
                  } p-6 sm:p-10 grid grid-cols-1 lg:grid-cols-[1.05fr_0.95fr] gap-8 items-center`}
                >
                  <div className="space-y-4">
                    <div className="text-xs font-semibold text-[#647391]">{activeStory.meta}</div>
                    <h3 className="font-display font-extrabold text-2xl sm:text-4xl text-[#0e152b] tracking-tight">
                      {activeStory.title}
                    </h3>
                    <p className="text-sm sm:text-base text-[#4f5d7c] leading-relaxed max-w-lg">
                      {activeStory.desc}
                    </p>
                    <button
                      onClick={primaryAction}
                      className="ct-btn-primary inline-flex items-center gap-2 px-6 py-3 rounded-xl text-sm font-bold cursor-pointer mt-2 group"
                    >
                      <span>{activeStory.cta}</span>
                      <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                    </button>
                  </div>

                  {/* Interactive Chat Preview Card */}
                  <div className="ct-depth-card ct-depth-float rounded-3xl bg-[#0c1429] border border-[#1d2846] p-5 sm:p-6 space-y-3">
                    <div className="flex items-center justify-between text-xs text-[#9fb0d4] pb-3 border-b border-white/10">
                      <span className="font-bold text-white">{activeStory.title}</span>
                      <span>Live preview</span>
                    </div>
                    <div className="space-y-2.5 pt-1">
                      {activeStory.previewLines.map((line, i) => (
                        <div
                          key={`${activeStory.key}-${i}`}
                          style={{ animationDelay: `${i * 110}ms` }}
                          className={`ct-msg-in flex ${
                            line.from === 'b' ? 'justify-end' : 'justify-start'
                          }`}
                        >
                          <div
                            className={`max-w-[85%] px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-medium leading-relaxed ${
                              line.from === 'b'
                                ? 'bg-gradient-to-r from-[#7e64f5] to-[#4f7dff] text-white rounded-br-sm'
                                : 'bg-[#1c2848] text-[#edf1ff] rounded-bl-sm'
                            }`}
                          >
                            {line.text}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </Reveal>
          </div>
        </section>

        {/* Band 3: Dark Midnight — Universities Rail with Interactive Pop-ups */}
        <section className="ct-defer py-16 sm:py-24 border-y border-white/10 bg-gradient-to-b from-[#0b1224] via-[#0d162e] to-[#090f1f]">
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
                    <span className="ct-grad-text-kinetic">One student community.</span>
                  </h2>
                  <p className="text-[#a8b2ca] text-base">
                    Swipe through real campuses across Bangladesh. Tap any card to inspect details.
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
                      className="w-10 h-10 rounded-full bg-white/[0.06] border border-white/12 text-white flex items-center justify-center hover:bg-white/14 transition-colors cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => scrollRail(1)}
                      aria-label="Scroll universities right"
                      className="w-10 h-10 rounded-full bg-white/[0.06] border border-white/12 text-white flex items-center justify-center hover:bg-white/14 transition-colors cursor-pointer"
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
                    className="ct-depth-card group relative min-w-[270px] max-w-[270px] h-[340px] rounded-[24px] overflow-hidden border border-white/15 bg-[#1a2744] snap-start text-left cursor-pointer shrink-0"
                  >
                    {showPhoto ? (
                      <img
                        src={uni.image}
                        alt={`${uni.name} campus`}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        decoding="async"
                        onError={() =>
                          setBrokenImages((prev) => ({ ...prev, [uni.slug]: true }))
                        }
                        className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-108"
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
                        View campus <ArrowUpRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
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

        {/* Band 4: Crisp White Contrast Feature Panel with Live Scan Animation */}
        <section className="ct-defer max-w-[1240px] mx-auto px-4 sm:px-7 py-16 sm:py-24">
          <Reveal>
            <div className="ct-depth-section relative rounded-[32px] bg-white text-[#0e152b] p-6 sm:p-10 lg:p-14 overflow-hidden">
              <div
                aria-hidden="true"
                className="absolute -top-24 -right-24 w-80 h-80 rounded-full ct-glow-violet opacity-40 pointer-events-none"
              />
              <div
                aria-hidden="true"
                className="absolute -bottom-24 -left-24 w-80 h-80 rounded-full ct-glow-cyan opacity-40 pointer-events-none"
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

                {/* Bespoke Student ID Illustration with Live Animated Scanner Sweep */}
                <div className="flex flex-col items-center">
                  <div className="ct-depth-card-light ct-depth-float-slow relative w-full max-w-md rounded-[26px] bg-[#f8f9ff] border border-[#e3e8f6] p-4 sm:p-5 overflow-hidden">
                    <img
                      src={studentIdImg}
                      alt="Scanning a student ID card with a smartphone"
                      loading="lazy"
                      decoding="async"
                      className="w-full h-auto rounded-[18px] object-cover aspect-[4/3] mix-blend-multiply"
                    />
                    <div
                      aria-hidden="true"
                      className="ct-scan-line pointer-events-none absolute left-6 right-6 top-6 h-[3px] rounded-full bg-gradient-to-r from-transparent via-[#0ea5a4] to-transparent shadow-[0_0_12px_rgba(14,165,164,0.6)]"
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

        {/* Band 5: Dark Midnight — Interest Cloud + Spotlight Games Deck */}
        <section className="ct-defer py-16 sm:py-24 bg-gradient-to-b from-transparent via-[#7468ff]/[0.07] to-transparent">
          <div className="max-w-[1240px] mx-auto px-5 sm:px-7 space-y-16">
            <div className="grid grid-cols-1 lg:grid-cols-[0.95fr_1.05fr] gap-10 lg:gap-14 items-center">
              <Reveal variant="left" className="order-2 lg:order-1">
                <div className="ct-depth-card ct-depth-float-alt relative rounded-[28px] overflow-hidden border border-white/12 bg-[#090f1f]">
                  <img
                    src={campusCommunityImg}
                    alt="Connected Bangladesh university student communities"
                    loading="lazy"
                    decoding="async"
                    className="w-full h-auto object-cover aspect-[16/9]"
                  />
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-t from-[#090f1f]/60 via-transparent to-transparent pointer-events-none"
                  />
                </div>
              </Reveal>

              <Reveal variant="right" className="order-1 lg:order-2">
                <div>
                  <p className="inline-flex items-center gap-2.5 text-xs font-semibold text-[#b9aaff] mb-3">
                    <span className="w-6 h-px bg-[#9278ff]" aria-hidden="true" />
                    Find a shared wavelength
                  </p>
                  <h2 className="font-display font-extrabold text-3xl sm:text-[42px] leading-[1.1] tracking-tight text-white mb-3">
                    From “what’s your major?”
                    <br />
                    to <span className="ct-grad-text-kinetic">“same here!”</span>
                  </h2>
                  <p className="text-[#a8b2ca] text-base mb-7">
                    Pick up to 8 interests total — mix preset hobbies or add your own custom ones inside your profile to find students who think like you.
                  </p>

                  <div className="flex flex-wrap gap-2.5 mb-8">
                    {HERO_INTEREST_BUBBLES.map((item, i) => (
                      <button
                        key={item}
                        onClick={primaryAction}
                        className={`px-4 py-2 rounded-full text-sm text-[#e5e9fb] border transition-all duration-200 cursor-pointer hover:-translate-y-1 hover:scale-[1.04] ${
                          i % 3 === 0
                            ? 'bg-[#7d70ff]/16 border-[#9278ff]/38'
                            : i % 2 === 0
                            ? 'bg-white/[0.06] border-white/15'
                            : 'bg-white/[0.05] border-white/15'
                        } hover:border-[#b7a7ff] hover:bg-[#9278ff]/28`}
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
              </Reveal>
            </div>

            {/* Interactive Spotlight Showcase: Built-in Games & Vibes (Swipe rail on mobile!) */}
            <Reveal delayMs={80}>
              <div className="ct-depth-section rounded-[28px] border border-white/12 bg-gradient-to-br from-[#121c38]/92 via-[#0e162c]/95 to-[#171738]/92 p-6 sm:p-8">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
                  <div>
                    <p className="inline-flex items-center gap-2 text-xs font-bold text-[#6ee7c2] uppercase tracking-wider mb-2">
                      <Sparkles className="w-3.5 h-3.5" />
                      Built right into every chat
                    </p>
                    <h3 className="font-display font-extrabold text-2xl sm:text-3xl text-white">
                      Never run out of things to say.
                    </h3>
                  </div>
                  <button
                    onClick={primaryAction}
                    className="px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold text-white bg-white/[0.07] border border-white/14 hover:bg-white/14 transition-colors cursor-pointer whitespace-nowrap self-start sm:self-auto"
                  >
                    Try them live →
                  </button>
                </div>

                <div className="flex sm:grid sm:grid-cols-2 lg:grid-cols-3 gap-3.5 overflow-x-auto sm:overflow-visible snap-x snap-mandatory pb-2 sm:pb-0 ct-rail">
                  {[
                    {
                      icon: <Gamepad2 className="w-5 h-5" />,
                      title: 'Tic-Tac-Toe Arena',
                      desc: 'Drop a live 3×3 board right inside 1-on-1 Stranger or Friend chats with instant rematch.',
                      accent: 'bg-[#9278ff]/18 text-[#c8baff] border-[#9278ff]/35',
                    },
                    {
                      icon: <Dices className="w-5 h-5" />,
                      title: 'Rock Paper Scissors Duel',
                      desc: 'Hidden simultaneous picks that reveal at once — zero peeking, instant winner banner.',
                      accent: 'bg-[#54b8ff]/15 text-[#9ad9ff] border-[#54b8ff]/30',
                    },
                    {
                      icon: <BarChart3 className="w-5 h-5" />,
                      title: 'Custom Forum Polls',
                      desc: 'Inside University Forums, write your own question with up to 5 answer options and watch live animated vote bars.',
                      accent: 'bg-[#6ee7c2]/15 text-[#9ef3d5] border-[#6ee7c2]/30',
                    },
                    {
                      icon: <Sparkles className="w-5 h-5" />,
                      title: 'Custom Trivia Quiz',
                      desc: 'Challenge anyone with your own trivia question and a hidden answer that stays concealed until tapped.',
                      accent: 'bg-[#ffd27a]/15 text-[#ffe1a6] border-[#ffd27a]/30',
                    },
                    {
                      icon: <HeartHandshake className="w-5 h-5" />,
                      title: 'Your Own Truth or Dare',
                      desc: 'No recycled prompts — type your own Truth question or Dare challenge straight into the chat.',
                      accent: 'bg-[#ff8eb2]/15 text-[#ffbcd2] border-[#ff8eb2]/30',
                    },
                    {
                      icon: <Palette className="w-5 h-5" />,
                      title: '5 Vibe Themes & Reactions',
                      desc: 'Switch chat rooms between Midnight, Aurora, Sakura, Sunset, or Ocean and trigger floating emoji bursts.',
                      accent: 'bg-[#9278ff]/18 text-[#d7cbff] border-[#9278ff]/35',
                    },
                  ].map((feat) => (
                    <div
                      key={feat.title}
                      onMouseMove={handleSpotlightMove}
                      className="ct-spotlight-card ct-depth-card min-w-[260px] sm:min-w-0 snap-start rounded-2xl border border-white/10 bg-white/[0.03] hover:border-[#b7a7ff]/45 p-5 flex flex-col gap-2.5"
                    >
                      <div className={`w-10 h-10 rounded-xl border flex items-center justify-center ${feat.accent}`}>
                        {feat.icon}
                      </div>
                      <div className="font-bold text-[15px] text-white">{feat.title}</div>
                      <p className="text-xs sm:text-[13px] text-[#aeb9d4] leading-relaxed">
                        {feat.desc}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </Reveal>

            {/* NEW Section A: Try a Live Campus Poll Right Here */}
            <Reveal delayMs={100}>
              {(() => {
                const samplePolls = [
                  {
                    q: 'What keeps you going during late-night study sessions?',
                    a: 'Chai & singara from the stall',
                    b: 'Iced latte & brownies',
                    baseA: 72,
                    baseB: 28,
                  },
                  {
                    q: 'Pick one campus superpower for the semester:',
                    a: 'Never miss the campus bus',
                    b: 'Guaranteed quiet library seat',
                    baseA: 48,
                    baseB: 52,
                  },
                  {
                    q: 'Group project survival mode — be honest:',
                    a: 'Finish it solo early',
                    b: 'Make the slides at 2am',
                    baseA: 57,
                    baseB: 43,
                  },
                ];
                const poll = samplePolls[samplePollIdx % samplePolls.length];
                const picked = sampleVotes[samplePollIdx];
                const totalA = poll.baseA + (picked === 'a' ? 1 : 0);
                const totalB = poll.baseB + (picked === 'b' ? 1 : 0);
                const sum = totalA + totalB;
                const pctA = Math.round((totalA / sum) * 100);
                const pctB = 100 - pctA;

                return (
                  <div className="ct-depth-section rounded-[28px] border border-[#54b8ff]/25 bg-gradient-to-br from-[#0f1f3d]/95 via-[#111c39]/95 to-[#1b173c]/95 p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-[0.95fr_1.05fr] gap-7 items-center">
                    <div className="space-y-3">
                      <p className="inline-flex items-center gap-2 text-xs font-bold text-[#7dd3fc]">
                        <BarChart3 className="w-3.5 h-3.5" />
                        Interactive preview · Try tapping
                      </p>
                      <h3 className="font-display font-extrabold text-2xl sm:text-3xl text-white">
                        Drop a custom poll in any forum.
                      </h3>
                      <p className="text-sm text-[#aeb9d4] leading-relaxed">
                        Inside University Forums, ask your own question with up to 5 answer options. Vote on this preview to see the live animated bars.
                      </p>
                      <button
                        type="button"
                        onClick={() => setSamplePollIdx((i) => (i + 1) % samplePolls.length)}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold text-[#e6eaff] bg-white/[0.06] border border-white/14 hover:bg-white/12 transition-colors cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Next sample poll</span>
                      </button>
                    </div>

                    <div
                      key={samplePollIdx}
                      className="ct-popup-fade ct-depth-card ct-depth-float rounded-2xl border border-white/12 bg-[#0a1226]/90 p-5 space-y-3"
                    >
                      <div className="flex items-center justify-between text-xs text-[#9ad9ff] font-bold">
                        <span>Forum Poll</span>
                        <span className="tabular-nums text-[#a8b2ca]">
                          {picked ? 'You voted' : 'Tap an option'}
                        </span>
                      </div>
                      <div className="text-sm sm:text-base font-bold text-white leading-snug">
                        {poll.q}
                      </div>
                      <div className="space-y-2.5">
                        {(
                          [
                            { key: 'a' as const, label: poll.a, pct: pctA },
                            { key: 'b' as const, label: poll.b, pct: pctB },
                          ]
                        ).map((opt) => {
                          const isPicked = picked === opt.key;
                          return (
                            <button
                              key={opt.key}
                              type="button"
                              onClick={() =>
                                setSampleVotes((prev) => ({
                                  ...prev,
                                  [samplePollIdx]: opt.key,
                                }))
                              }
                              className={`relative w-full text-left overflow-hidden rounded-xl border px-4 py-3 text-sm font-semibold transition-colors cursor-pointer min-h-[44px] ${
                                isPicked
                                  ? 'border-[#6ee7c2]/75 bg-[#6ee7c2]/10 text-white'
                                  : 'border-white/14 bg-white/[0.04] text-[#e2e8f6] hover:border-[#9278ff]/60'
                              }`}
                            >
                              {picked && (
                                <span
                                  aria-hidden="true"
                                  className={`absolute inset-0 origin-left transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                                    opt.key === 'a'
                                      ? 'bg-gradient-to-r from-[#7c66f5]/40 to-[#54b8ff]/26'
                                      : 'bg-gradient-to-r from-[#ff7aa8]/34 to-[#9278ff]/26'
                                  }`}
                                  style={{ transform: `scaleX(${opt.pct / 100})` }}
                                />
                              )}
                              <span className="relative flex items-center justify-between gap-2">
                                <span>{opt.label}</span>
                                {picked && (
                                  <span className="tabular-nums text-xs font-extrabold text-white">
                                    {opt.pct}%
                                  </span>
                                )}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </Reveal>
          </div>
        </section>

        {/* NEW Section B: Privacy & Safety Promise */}
        <section className="ct-defer max-w-[1240px] mx-auto px-4 sm:px-7 py-12 sm:py-16">
          <Reveal>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {[
                {
                  icon: <Lock className="w-5 h-5" />,
                  title: 'Zero Login, Zero Tracking',
                  desc: 'No email, phone number, or password needed. Your Student ID photo is never stored and no face scan is used.',
                  tint: 'text-[#b7a7ff] bg-[#9278ff]/15 border-[#9278ff]/30',
                },
                {
                  icon: <Clock className="w-5 h-5" />,
                  title: 'Fresh 24-Hour Forums',
                  desc: 'Every public university forum clears itself automatically after 24 hours so discussions always stay current and light.',
                  tint: 'text-[#7dd3fc] bg-[#54b8ff]/15 border-[#54b8ff]/30',
                },
                {
                  icon: <ShieldCheck className="w-5 h-5" />,
                  title: 'Instant Shield & Block',
                  desc: 'Automatic English profanity filtering keeps chats, polls, and nicknames clean. Block or leave any conversation in one tap.',
                  tint: 'text-[#6ee7c2] bg-[#6ee7c2]/14 border-[#6ee7c2]/30',
                },
              ].map((card, i) => (
                <div
                  key={card.title}
                  className={`ct-depth-card ${
                    i % 2 === 1 ? 'ct-depth-float-alt' : 'ct-depth-float'
                  } rounded-3xl border border-white/12 bg-white/[0.035] p-6 space-y-3`}
                >
                  <div className={`w-11 h-11 rounded-2xl border flex items-center justify-center ${card.tint}`}>
                    {card.icon}
                  </div>
                  <h3 className="font-display font-extrabold text-lg text-white">
                    {card.title}
                  </h3>
                  <p className="text-sm text-[#aeb9d4] leading-relaxed">{card.desc}</p>
                </div>
              ))}
            </div>
          </Reveal>
        </section>

        {/* NEW Section C: Quick Student FAQ Accordion (Smooth Fade-In) */}
        <section className="ct-defer max-w-[920px] mx-auto px-4 sm:px-7 py-10 sm:py-16">
          <Reveal>
            <div className="text-center mb-8">
              <p className="text-xs font-bold text-[#b9aaff] mb-2">Quick answers</p>
              <h2 className="font-display font-extrabold text-2xl sm:text-4xl text-white">
                Before you jump in
              </h2>
            </div>

            <div className="space-y-3">
              {[
                {
                  q: 'Do I need to create an account or give my email?',
                  a: 'No. CampusTalk is completely login-free and passwordless. You scan or upload your Student ID once as proof you are an active student, pick an anonymous nickname, and step straight in.',
                },
                {
                  q: 'Do my private Friend chats disappear after 24 hours?',
                  a: 'No. Only public University Forum discussions reset every 24 hours. Your Friends list and private messages stay saved until you delete them, block the user, or clear your browser data.',
                },
                {
                  q: 'What is the difference between Stranger Chat and Interest Chat?',
                  a: 'Stranger Chat connects you with any verified student across all Bangladesh universities. Interest Chat locks strictly to your own campus and matches you using up to 8 combined preset and custom hobbies.',
                },
                {
                  q: 'Can I play mini-games and change chat themes on mobile?',
                  a: 'Yes! Open the Games & Fun bar to play Tic-Tac-Toe and Rock-Paper-Scissors in 1-on-1 chats, write your own Truth, Dare & Trivia questions, switch between 5 color vibe themes, send emoji bursts, or create custom polls with up to 5 options inside University Forums.',
                },
                {
                  q: 'Why does the app ask to leave a chat when internet turns off?',
                  a: 'CampusTalk syncs live presence across devices so dead sessions clear out right away. Minimizing your browser keeps you connected, while turning off Wi-Fi or mobile data disconnects the chat automatically.',
                },
              ].map((item, idx) => {
                const open = openFaqIdx === idx;
                return (
                  <div
                    key={item.q}
                    className="rounded-2xl border border-white/12 bg-white/[0.035] overflow-hidden transition-colors"
                  >
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => setOpenFaqIdx(open ? null : idx)}
                      className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 cursor-pointer min-h-[52px]"
                    >
                      <span className="font-bold text-sm sm:text-[15px] text-white">
                        {item.q}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 text-[#b7a7ff] shrink-0 transition-transform duration-200 ${
                          open ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {open && (
                      <div className="ct-popup-fade px-5 pb-4 text-sm text-[#b7c2dc] leading-relaxed">
                        {item.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Reveal>
        </section>

        {/* Band 6: Crisp White Final Call to Action (Anonymous Vibe Preserved) */}
        <section className="ct-defer max-w-[1240px] mx-auto px-4 sm:px-7 py-12 sm:py-20">
          <Reveal>
            <div className="ct-depth-section relative rounded-[32px] p-8 sm:p-12 bg-white text-[#0e152b] overflow-hidden flex flex-col md:flex-row md:items-center justify-between gap-7">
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
                  className="ct-btn-primary inline-flex items-center gap-2 px-7 py-4 rounded-2xl text-sm font-bold cursor-pointer whitespace-nowrap group"
                >
                  <span>{isAuthenticated ? 'Open CampusTalk' : 'Scan ID & Enter'}</span>
                  <ArrowUpRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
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
      {infoModal &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={infoModal === 'guidelines' ? 'Community guidelines' : infoModal}
            className="fixed inset-0 z-[200] h-[100dvh] w-full max-h-[100dvh] overscroll-contain flex items-center justify-center p-4 bg-[#050914]/84 ct-backdrop-fade"
            onClick={() => setInfoModal(null)}
          >
            <div
              className="ct-popup-fade ct-glass-panel w-full max-w-md max-h-[85dvh] overflow-y-auto ct-scroll rounded-3xl p-7 shadow-2xl"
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
          </div>,
          document.body
        )}
    </div>
  );
};
