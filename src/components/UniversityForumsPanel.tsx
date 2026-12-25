import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBodyScrollLock } from '../lib/useBodyScrollLock';
import {
  Ban,
  Check,
  ChevronLeft,
  Clock,
  EyeOff,
  ImagePlus,
  Loader2,
  MessageSquareText,
  MoreVertical,
  Search,
  Send,
  ShieldAlert,
  Smile,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api, prepareStickerMedia } from '../lib/api';
import {
  MAX_FORUM_GIF_FIRESTORE_BYTES,
  deleteGlobalForumMessage,
  fetchGlobalForumRecentCount,
  postGlobalForumMessage,
  reportForumMessage,
  subscribeForumBan,
  subscribeGlobalForumMessages,
} from '../lib/firestoreForums';
import {
  FEATURED_UNIVERSITIES,
  UNIVERSITY_DIRECTORY,
  type UniversityEntry,
  type UniversityType,
} from '../shared/universities';
import { checkSlang } from '../shared/slangFilter';
import {
  decodeActivity,
  getChatVibeTheme,
  type ChatVibeId,
} from '../shared/chatActivities';
import {
  ChatActivityMessageCard,
  ChatFunToolbar,
  FloatingReactionsOverlay,
  useParsedChatActivities,
  type BurstItem,
} from './ChatActivityCards';
import type { ForumMessage, ForumSummary, PublicProfile } from '../types';

const VIBE_STORAGE_KEY = 'campustalk_chat_vibe';
function loadSavedVibe(): ChatVibeId {
  try {
    const v = window.localStorage.getItem(VIBE_STORAGE_KEY);
    if (v === 'midnight' || v === 'aurora' || v === 'sakura' || v === 'sunset' || v === 'ocean') {
      return v;
    }
  } catch {
    // ignore
  }
  return 'midnight';
}

const FEATURED_BY_SLUG = new Map(FEATURED_UNIVERSITIES.map((u) => [u.slug, u]));

const TYPE_GRADIENTS: Record<UniversityType, string> = {
  Public: 'from-[#281e54] via-[#1c284f] to-[#0f1730]',
  Private: 'from-[#1e2752] via-[#262359] to-[#0f1730]',
  Special: 'from-[#17304d] via-[#1f2952] to-[#0d152a]',
  International: 'from-[#183049] via-[#1b3a54] to-[#0d1829]',
};

function getUniShortCode(uni: UniversityEntry): string {
  const featured = FEATURED_BY_SLUG.get(uni.slug);
  if (featured) return featured.shortName;
  const words = uni.name
    .replace(/\bof\b|\band\b|\bthe\b|\bin\b|\bfor\b/gi, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) {
    return words
      .slice(0, 4)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('');
  }
  return uni.name.slice(0, 4).toUpperCase();
}

function getUniGradient(uni: UniversityEntry): string {
  return FEATURED_BY_SLUG.get(uni.slug)?.gradient || TYPE_GRADIENTS[uni.type];
}

export interface ForumLiveEvent {
  type: 'forum:message' | 'forum:deleted' | 'forum:presence';
  slug: string;
  message?: ForumMessage;
  messageId?: string;
  activeCount?: number;
  seq: number;
}

interface UniversityForumsPanelProps {
  profile: PublicProfile;
  activeSlug: string | null;
  onSelectSlug: (slug: string | null) => void;
  liveEvent: ForumLiveEvent | null;
  friendUids?: Set<string>;
  blockedUids?: Set<string>;
  outgoingRequestUids?: Set<string>;
  onAddFriend?: (target: { uid: string; label: string; university?: string }) => Promise<void>;
  onBlockUser?: (targetUid: string, targetLabel: string) => Promise<void>;
}

type CategoryFilter = 'All' | 'My Campus' | 'Public' | 'Private' | 'Special' | 'International';

const QUICK_STICKERS = [
  '🔥', '😂', '😭', '👍', '❤️', '🎓', '☕', '🎉',
  '💯', '🤝', '🙌', '👀', '😅', '😎', '📚', '✨',
];

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr}h ago`;
}

const FORUM_CACHE_PREFIX = 'campustalk_local_v1_forum_';
const FORUM_TTL_MS = 24 * 60 * 60 * 1000;

function loadCachedForumMessages(slug: string): ForumMessage[] {
  try {
    const raw = window.localStorage.getItem(`${FORUM_CACHE_PREFIX}${slug}`);
    if (!raw) return [];
    const list = JSON.parse(raw) as ForumMessage[];
    if (!Array.isArray(list)) return [];
    const now = Date.now();
    return list.filter((m) => m && now < m.expiresAt && now - m.createdAt < FORUM_TTL_MS);
  } catch {
    return [];
  }
}

function saveCachedForumMessages(slug: string, list: ForumMessage[]) {
  try {
    const now = Date.now();
    const kept = list
      .filter((m) => m && now < m.expiresAt && now - m.createdAt < FORUM_TTL_MS)
      .slice(-40);
    window.localStorage.setItem(`${FORUM_CACHE_PREFIX}${slug}`, JSON.stringify(kept));
  } catch {
    // Ignore storage quota errors (e.g., very large GIFs)
  }
}

export const UniversityForumsPanel: React.FC<UniversityForumsPanelProps> = ({
  profile,
  activeSlug,
  onSelectSlug,
  liveEvent,
  friendUids,
  blockedUids,
  outgoingRequestUids,
  onAddFriend,
  onBlockUser,
}) => {
  const [summaries, setSummaries] = useState<Record<string, ForumSummary>>({});
  const [loadingSummaries, setLoadingSummaries] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('All');

  // Active Forum Chat State
  const [messages, setMessages] = useState<ForumMessage[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [activeCount, setActiveCount] = useState(1);
  const [draft, setDraft] = useState('');
  const [hideNickname, setHideNickname] = useState(true);
  const [mediaPreview, setMediaPreview] = useState<string | null>(null);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [showStickers, setShowStickers] = useState(false);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [warning, setWarning] = useState('');
  const [statusNotice, setStatusNotice] = useState('');
  const [bannedUntilMs, setBannedUntilMs] = useState<number | null>(null);
  const [hiddenMsgIds, setHiddenMsgIds] = useState<Set<string>>(() => new Set());
  const [selectedProfileMsg, setSelectedProfileMsg] = useState<ForumMessage | null>(null);
  const [actionSheetMsg, setActionSheetMsg] = useState<ForumMessage | null>(null);
  useBodyScrollLock(Boolean(selectedProfileMsg || actionSheetMsg));
  const [socialBusy, setSocialBusy] = useState(false);
  const [locallySentFriendUids, setLocallySentFriendUids] = useState<Set<string>>(() => new Set());
  const [vibeId, setVibeId] = useState<ChatVibeId>(loadSavedVibe);
  const [bursts, setBursts] = useState<BurstItem[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const keyboardBoxRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const seenReactionIdsRef = useRef<Set<string>>(new Set());
  const burstSeqRef = useRef(0);
  const [dragActive, setDragActive] = useState(false);

  const parsed = useParsedChatActivities(messages);
  const vibe = getChatVibeTheme(vibeId);

  const handleChangeVibe = useCallback((next: ChatVibeId) => {
    setVibeId(next);
    try {
      window.localStorage.setItem(VIBE_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const triggerBurst = useCallback((emoji: string) => {
    const newItems: BurstItem[] = Array.from({ length: 4 }, (_, idx) => ({
      key: ++burstSeqRef.current,
      emoji,
      leftPct: 18 + Math.random() * 64 + (idx - 1.5) * 4,
      driftPx: (Math.random() - 0.5) * 44,
    }));
    setBursts((prev) => [...prev.slice(-14), ...newItems]);
    const keys = new Set(newItems.map((i) => i.key));
    window.setTimeout(() => {
      setBursts((prev) => prev.filter((b) => !keys.has(b.key)));
    }, 1900);
  }, []);

  useEffect(() => {
    seenReactionIdsRef.current = new Set();
  }, [activeSlug]);

  useEffect(() => {
    for (const r of parsed.reactions) {
      if (seenReactionIdsRef.current.has(r.id)) continue;
      seenReactionIdsRef.current.add(r.id);
      if (r.senderUid !== profile.uid) {
        triggerBurst(r.emoji);
      }
    }
  }, [parsed.reactions, profile.uid, triggerBurst]);

  const showTransientNotice = (msg: string) => {
    setStatusNotice(msg);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setStatusNotice(''), 3500);
  };

  useEffect(() => {
    if (!selectedProfileMsg && !actionSheetMsg) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedProfileMsg(null);
        setActionSheetMsg(null);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [selectedProfileMsg, actionSheetMsg]);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const myUniversity = useMemo(
    () =>
      UNIVERSITY_DIRECTORY.find(
        (u) => u.name.toLowerCase() === profile.university.toLowerCase()
      ) || null,
    [profile.university]
  );

  const activeUni: UniversityEntry | null = useMemo(
    () => (activeSlug ? UNIVERSITY_DIRECTORY.find((u) => u.slug === activeSlug) || null : null),
    [activeSlug]
  );

  // Load summary stats (message count & active count per campus)
  useEffect(() => {
    let mounted = true;
    const load = async () => {
      try {
        const data = await api.getForumSummaries();
        if (!mounted) return;
        const map: Record<string, ForumSummary> = {};
        for (const s of data.summaries) {
          map[s.slug] = s;
        }
        setSummaries((prev) => ({ ...prev, ...map }));
      } catch {
        // Fallback silently; active and home campus counts load directly from global Firestore
      } finally {
        if (mounted) setLoadingSummaries(false);
      }

      if (myUniversity?.slug && mounted) {
        try {
          const globalMine = await fetchGlobalForumRecentCount(myUniversity.slug);
          if (!mounted) return;
          setSummaries((prev) => ({
            ...prev,
            [myUniversity.slug]: {
              slug: myUniversity.slug,
              messageCount: globalMine.count,
              activeCount: prev[myUniversity.slug]?.activeCount || 0,
              lastActivityAt: globalMine.lastActivityAt,
            },
          }));
        } catch {
          // non-fatal
        }
      }
    };
    void load();
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void load();
    }, 180_000);
    return () => {
      mounted = false;
      window.clearInterval(timer);
    };
  }, [myUniversity?.slug]);

  // Subscribe to real-time global messages for selected university forum
  useEffect(() => {
    if (!activeSlug) {
      setMessages([]);
      setErrorMsg('');
      setMediaPreview(null);
      setShowStickers(false);
      return;
    }
    const cached = loadCachedForumMessages(activeSlug);
    if (cached.length > 0) {
      setMessages(cached);
    } else {
      setMessages([]);
    }
    setLoadingMsgs(cached.length === 0);
    setErrorMsg('');
    setWarning('');

    const unsubscribe = subscribeGlobalForumMessages(
      activeSlug,
      (liveMsgs) => {
        setMessages(liveMsgs);
        saveCachedForumMessages(activeSlug, liveMsgs);
        const uniqueSenders = new Set(liveMsgs.map((m) => m.senderUid).filter(Boolean)).size;
        setActiveCount(Math.max(1, uniqueSenders));
        setSummaries((prev) => ({
          ...prev,
          [activeSlug]: {
            slug: activeSlug,
            messageCount: liveMsgs.length,
            activeCount: uniqueSenders,
            lastActivityAt: liveMsgs.length > 0 ? liveMsgs[liveMsgs.length - 1].createdAt : 0,
          },
        }));
        setLoadingMsgs(false);
      },
      (err) => {
        console.error('Global forum stream error:', err);
        setLoadingMsgs(false);
        if (cached.length === 0) {
          setErrorMsg('Could not connect to this forum right now. Please try again.');
        }
      }
    );

    const unsubscribeBan = subscribeForumBan(activeSlug, profile.uid, (untilMs) => {
      setBannedUntilMs(untilMs);
    });

    return () => {
      unsubscribe();
      unsubscribeBan();
    };
  }, [activeSlug, profile.uid]);

  // Automatically restore access when a forum restriction expires
  useEffect(() => {
    if (!bannedUntilMs) return;
    const remaining = bannedUntilMs - Date.now();
    if (remaining <= 0) {
      setBannedUntilMs(null);
      return;
    }
    const timer = window.setTimeout(() => setBannedUntilMs(null), Math.min(remaining + 250, 2_147_000_000));
    return () => window.clearTimeout(timer);
  }, [bannedUntilMs]);

  const isForumRestricted = Boolean(bannedUntilMs && bannedUntilMs > Date.now());

  // Apply real-time WebSocket forum events
  useEffect(() => {
    if (!liveEvent) return;
    if (liveEvent.type === 'forum:presence') {
      const nextCount = Math.max(0, liveEvent.activeCount ?? 0);
      if (liveEvent.slug === activeSlug) {
        setActiveCount(Math.max(1, nextCount));
      }
      setSummaries((prev) => ({
        ...prev,
        [liveEvent.slug]: {
          slug: liveEvent.slug,
          messageCount: prev[liveEvent.slug]?.messageCount || 0,
          activeCount: nextCount,
          lastActivityAt: prev[liveEvent.slug]?.lastActivityAt || 0,
        },
      }));
    } else if (liveEvent.type === 'forum:message' && liveEvent.message) {
      const incoming = liveEvent.message;
      if (liveEvent.slug === activeSlug) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === incoming.id)) return prev;
          return [...prev, incoming];
        });
      }
      setSummaries((prev) => ({
        ...prev,
        [liveEvent.slug]: {
          slug: liveEvent.slug,
          messageCount: (prev[liveEvent.slug]?.messageCount || 0) + 1,
          activeCount: prev[liveEvent.slug]?.activeCount || 1,
          lastActivityAt: incoming.createdAt,
        },
      }));
    } else if (liveEvent.type === 'forum:deleted' && liveEvent.messageId) {
      if (liveEvent.slug === activeSlug) {
        setMessages((prev) => prev.filter((m) => m.id !== liveEvent.messageId));
      }
      setSummaries((prev) => ({
        ...prev,
        [liveEvent.slug]: {
          slug: liveEvent.slug,
          messageCount: Math.max(0, (prev[liveEvent.slug]?.messageCount || 1) - 1),
          activeCount: prev[liveEvent.slug]?.activeCount || 0,
          lastActivityAt: prev[liveEvent.slug]?.lastActivityAt || 0,
        },
      }));
    }
  }, [liveEvent, activeSlug]);

  useEffect(() => {
    if (activeSlug) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, activeSlug]);

  const filteredUniversities = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = UNIVERSITY_DIRECTORY.filter((u) => {
      if (category === 'My Campus') {
        if (!myUniversity || u.slug !== myUniversity.slug) return false;
      } else if (category !== 'All' && u.type !== category) {
        return false;
      }
      if (!q) return true;
      const featured = FEATURED_BY_SLUG.get(u.slug);
      return (
        u.name.toLowerCase().includes(q) ||
        getUniShortCode(u).toLowerCase().includes(q) ||
        (featured?.location.toLowerCase().includes(q) ?? false) ||
        u.type.toLowerCase().includes(q)
      );
    });

    return list.sort((a, b) => {
      const aMine = myUniversity?.slug === a.slug ? 1 : 0;
      const bMine = myUniversity?.slug === b.slug ? 1 : 0;
      if (aMine !== bMine) return bMine - aMine;
      const aActive = summaries[a.slug]?.activeCount || 0;
      const bActive = summaries[b.slug]?.activeCount || 0;
      if (aActive !== bActive) return bActive - aActive;
      const aMsgs = summaries[a.slug]?.messageCount || 0;
      const bMsgs = summaries[b.slug]?.messageCount || 0;
      if (aMsgs !== bMsgs) return bMsgs - aMsgs;
      return a.name.localeCompare(b.name);
    });
  }, [search, category, myUniversity, summaries]);

  const dataUrlToBlob = (dataUrl: string): Blob | null => {
    const match = dataUrl.match(/^data:(image\/(?:gif|webp|png|jpeg));base64,([A-Za-z0-9+/=\s]+)$/);
    if (!match || dataUrl.length > 3_200_000) return null;
    try {
      const bin = atob(match[2].replace(/\s+/g, ''));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) {
        bytes[i] = bin.charCodeAt(i);
      }
      return new Blob([bytes], { type: match[1] });
    } catch {
      return null;
    }
  };

  const sendMediaFile = async (file: File | Blob) => {
    if (!activeSlug || isForumRestricted) return;
    setErrorMsg('');
    setWarning('');
    setMediaBusy(true);
    setSending(true);
    try {
      const dataUrl = await prepareStickerMedia(file, {
        maxBytes: MAX_FORUM_GIF_FIRESTORE_BYTES,
      });
      const posted = await postGlobalForumMessage({
        slug: activeSlug,
        senderUid: profile.uid,
        nickname: profile.nickname,
        hideNickname,
        text: '',
        mediaBase64: dataUrl,
      });
      setMessages((prev) => {
        const next = prev.some((m) => m.id === posted.id) ? prev : [...prev, posted];
        saveCachedForumMessages(activeSlug, next);
        return next;
      });
      setMediaPreview(null);
      setShowStickers(false);
    } catch (err) {
      setErrorMsg(
        (err as Error)?.message ||
          'Could not send that GIF or sticker. Try a smaller GIF, WebP, PNG, or JPG.'
      );
    } finally {
      setMediaBusy(false);
      setSending(false);
    }
  };

  const extractImageFromTransfer = (dt: DataTransfer | null): File | Blob | null => {
    if (!dt) return null;
    if (dt.files && dt.files.length > 0) {
      for (let i = 0; i < dt.files.length; i += 1) {
        const f = dt.files[i];
        if (f && f.type.startsWith('image/')) return f;
      }
    }
    if (dt.items && dt.items.length > 0) {
      for (let i = 0; i < dt.items.length; i += 1) {
        const item = dt.items[i];
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) return f;
        }
      }
    }
    const html = dt.getData?.('text/html') || '';
    if (html && html.includes('<img')) {
      try {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const img = doc.querySelector('img');
        const src = img?.getAttribute('src') || '';
        if (src.startsWith('data:image/')) {
          return dataUrlToBlob(src);
        }
      } catch {
        // ignore malformed clipboard HTML
      }
    }
    return null;
  };

  const handleTransferSend = (dt: DataTransfer | null): boolean => {
    const media = extractImageFromTransfer(dt);
    if (!media) return false;
    void sendMediaFile(media);
    return true;
  };

  const handleComposerPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    if (handleTransferSend(e.clipboardData)) {
      e.preventDefault();
    }
  };

  const handleKeyboardBoxBeforeInput = (e: React.FormEvent<HTMLDivElement>) => {
    const native = e.nativeEvent as InputEvent;
    const dt = native?.dataTransfer ?? null;
    if (dt && handleTransferSend(dt)) {
      e.preventDefault();
      if (keyboardBoxRef.current) keyboardBoxRef.current.innerHTML = '';
    }
  };

  const handleKeyboardBoxInput = () => {
    const el = keyboardBoxRef.current;
    if (!el) return;
    const injectedImg = el.querySelector('img');
    if (injectedImg) {
      const src = injectedImg.getAttribute('src') || '';
      el.innerHTML = '';
      if (src.startsWith('data:image/')) {
        const blob = dataUrlToBlob(src);
        if (blob) {
          void sendMediaFile(blob);
          return;
        }
      } else if (src.startsWith('blob:')) {
        void (async () => {
          try {
            const resp = await fetch(src);
            const blob = await resp.blob();
            await sendMediaFile(blob);
          } catch {
            setErrorMsg('Could not read that keyboard sticker. Try uploading it with GIF / Sticker.');
          }
        })();
        return;
      } else {
        setErrorMsg(
          'Your keyboard inserted an external link instead of a sticker file. Use the GIF / Sticker button to upload it.'
        );
        return;
      }
    }
    const text = (el.textContent || '').trim();
    if (text) {
      el.innerHTML = '';
      void handleSend(undefined, text);
    }
  };

  const handleStickerPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setErrorMsg('');
    setWarning('');
    setMediaBusy(true);
    try {
      const dataUrl = await prepareStickerMedia(file, {
        maxBytes: MAX_FORUM_GIF_FIRESTORE_BYTES,
      });
      setMediaPreview(dataUrl);
      setShowStickers(false);
    } catch (err) {
      setErrorMsg(
        (err as Error)?.message ||
          'Only GIF, WebP, PNG, and JPG stickers under 650 KB are supported here.'
      );
    } finally {
      setMediaBusy(false);
    }
  };

  const draftCheck = useMemo(() => checkSlang(draft), [draft]);

  const sendForumActivity = async (encoded: string) => {
    if (!activeSlug || isForumRestricted) return;
    const act = decodeActivity(encoded);
    if (act && act.t === 'poll') {
      const check = checkSlang(`${act.q} ${act.o.join(' ')}`);
      if (check.blocked) {
        setWarning(check.reason || 'This poll contains restricted language.');
        return;
      }
    }
    if (act && act.t === 'tod') {
      const check = checkSlang(`${act.q} ${act.a || ''}`);
      if (check.blocked) {
        setWarning(check.reason || 'This prompt contains restricted language.');
        return;
      }
    }
    setWarning('');
    setErrorMsg('');
    try {
      const posted = await postGlobalForumMessage({
        slug: activeSlug,
        senderUid: profile.uid,
        nickname: profile.nickname,
        hideNickname,
        text: encoded.slice(0, 800),
      });
      setMessages((prev) => {
        const next = prev.some((m) => m.id === posted.id) ? prev : [...prev, posted];
        saveCachedForumMessages(activeSlug, next);
        return next;
      });
    } catch (err) {
      setErrorMsg((err as Error)?.message || 'Could not share activity right now.');
    }
  };

  const handleSend = async (e?: React.FormEvent, quickEmoji?: string) => {
    e?.preventDefault();
    if (!activeSlug || isForumRestricted) return;
    const text = quickEmoji !== undefined ? quickEmoji : draft.trim();
    const media = quickEmoji !== undefined ? undefined : mediaPreview || undefined;

    if (!text && !media) return;
    if (text) {
      const check = checkSlang(text);
      if (check.blocked) {
        setWarning(check.reason || 'This message contains restricted language.');
        return;
      }
    }

    setWarning('');
    setErrorMsg('');
    setSending(true);
    try {
      const posted = await postGlobalForumMessage({
        slug: activeSlug,
        senderUid: profile.uid,
        nickname: profile.nickname,
        hideNickname,
        text: text.slice(0, 800),
        mediaBase64: media,
      });
      setMessages((prev) => {
        const next = prev.some((m) => m.id === posted.id) ? prev : [...prev, posted];
        saveCachedForumMessages(activeSlug, next);
        return next;
      });
      if (quickEmoji === undefined) {
        setDraft('');
        setMediaPreview(null);
      }
      setShowStickers(false);
    } catch (err) {
      setErrorMsg((err as Error)?.message || 'Could not send message right now.');
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMessage = async (msgId: string) => {
    if (!activeSlug) return;
    setErrorMsg('');
    try {
      await deleteGlobalForumMessage(activeSlug, msgId);
      setMessages((prev) => {
        const next = prev.filter((m) => m.id !== msgId);
        saveCachedForumMessages(activeSlug, next);
        return next;
      });
    } catch (err) {
      setErrorMsg((err as Error)?.message || 'Could not delete message.');
    }
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartRef.current = null;
  };

  const startLongPress = (msg: ForumMessage, e: React.PointerEvent) => {
    if (msg.senderUid === profile.uid) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    cancelLongPress();
    longPressStartRef.current = { x: e.clientX, y: e.clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      setActionSheetMsg(msg);
    }, 500);
  };

  const moveLongPress = (e: React.PointerEvent) => {
    if (!longPressStartRef.current || !longPressTimerRef.current) return;
    const dx = Math.abs(e.clientX - longPressStartRef.current.x);
    const dy = Math.abs(e.clientY - longPressStartRef.current.y);
    if (dx > 10 || dy > 10) {
      cancelLongPress();
    }
  };

  const handleAddFriendFromForum = async (msg: ForumMessage) => {
    if (!onAddFriend || msg.senderUid === profile.uid || socialBusy) return;
    if (friendUids?.has(msg.senderUid) || blockedUids?.has(msg.senderUid)) return;
    setSocialBusy(true);
    setErrorMsg('');
    try {
      await onAddFriend({
        uid: msg.senderUid,
        label: msg.senderLabel,
        university: activeUni?.name || '',
      });
      setLocallySentFriendUids((prev) => new Set(prev).add(msg.senderUid));
      setSelectedProfileMsg(null);
      setActionSheetMsg(null);
      showTransientNotice(`Friend request sent to ${msg.senderLabel}.`);
    } catch (err) {
      setErrorMsg((err as Error)?.message || 'Could not send friend request right now.');
    } finally {
      setSocialBusy(false);
    }
  };

  const handleBlockOnlyFromForum = async (msg: ForumMessage) => {
    if (!onBlockUser || msg.senderUid === profile.uid || socialBusy) return;
    setSocialBusy(true);
    setErrorMsg('');
    try {
      await onBlockUser(msg.senderUid, msg.senderLabel);
      setHiddenMsgIds((prev) => new Set(prev).add(msg.id));
      setSelectedProfileMsg(null);
      setActionSheetMsg(null);
      showTransientNotice(`${msg.senderLabel} has been blocked.`);
    } catch (err) {
      setErrorMsg((err as Error)?.message || 'Could not block user right now.');
    } finally {
      setSocialBusy(false);
    }
  };

  const handleReportAndBlock = async (msg: ForumMessage) => {
    if (!activeSlug || msg.senderUid === profile.uid || socialBusy) return;
    setSocialBusy(true);
    setErrorMsg('');
    setHiddenMsgIds((prev) => new Set(prev).add(msg.id));
    setActionSheetMsg(null);
    setSelectedProfileMsg(null);
    try {
      await Promise.allSettled([
        reportForumMessage({
          slug: activeSlug,
          messageId: msg.id,
          targetUid: msg.senderUid,
          reporterUid: profile.uid,
        }),
        onBlockUser ? onBlockUser(msg.senderUid, msg.senderLabel) : Promise.resolve(),
      ]);
      showTransientNotice('Message reported and user blocked.');
    } catch {
      showTransientNotice('Message reported and user blocked.');
    } finally {
      setSocialBusy(false);
    }
  };

  const visibleMessages = useMemo(
    () =>
      messages.filter(
        (m) =>
          !parsed.hiddenIds.has(m.id) &&
          !hiddenMsgIds.has(m.id) &&
          (m.senderUid === profile.uid || !blockedUids?.has(m.senderUid))
      ),
    [messages, parsed.hiddenIds, hiddenMsgIds, blockedUids, profile.uid]
  );

  // --- FORUM CHAT VIEW ---
  if (activeUni) {
    return (
      <div className="flex flex-col h-[calc(100dvh-9rem)] lg:h-[calc(100dvh-5rem)] min-h-[460px] ct-swipe-in-right">
        <div
          onDragOver={(e) => {
            if (isForumRestricted) return;
            if (e.dataTransfer?.types?.includes('Files')) {
              e.preventDefault();
              if (!dragActive) setDragActive(true);
            }
          }}
          onDragLeave={(e) => {
            if (e.currentTarget === e.target) setDragActive(false);
          }}
          onDrop={(e) => {
            setDragActive(false);
            if (isForumRestricted) return;
            if (handleTransferSend(e.dataTransfer)) {
              e.preventDefault();
            }
          }}
          className={`ct-card rounded-2xl sm:rounded-3xl overflow-hidden flex flex-col flex-1 min-h-0 ${
            dragActive ? 'ring-2 ring-[#9278ff]/70' : ''
          }`}
        >
          {/* Header */}
          <div className="px-4 sm:px-5 py-3.5 bg-white/[0.04] border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => onSelectSlug(null)}
                aria-label="Back to university forums"
                className="w-9 h-9 rounded-xl bg-white/[0.06] border border-white/12 text-white flex items-center justify-center hover:bg-white/12 transition-colors cursor-pointer shrink-0"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="font-display font-extrabold text-base sm:text-lg text-white truncate">
                    {activeUni.name}
                  </h2>
                </div>
                <div className="flex items-center gap-2.5 text-xs text-[#a8b2ca] mt-0.5">
                  <span className="inline-flex items-center gap-1 text-[#6ee7c2] font-semibold tabular-nums">
                    <Users className="w-3.5 h-3.5" />
                    {activeCount} active
                  </span>
                  <span>·</span>
                  <span>{activeUni.type}</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setHideNickname((v) => !v)}
              title="Toggle anonymous posting mode"
              className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border transition-colors cursor-pointer shrink-0 ${
                hideNickname
                  ? 'bg-[#9278ff]/22 border-[#9278ff]/50 text-[#e4dcff]'
                  : 'bg-white/[0.05] border-white/12 text-[#c6d0e8] hover:bg-white/10'
              }`}
            >
              <EyeOff className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{hideNickname ? 'Anon ID' : profile.nickname}</span>
            </button>
          </div>

          {/* 24-Hour Auto-Reset Notice */}
          <div className="px-4 sm:px-5 py-2 bg-[#54b8ff]/[0.08] border-b border-white/8 flex items-center gap-2 text-xs text-[#b7e1ff] shrink-0">
            <Clock className="w-3.5 h-3.5 shrink-0 text-[#54b8ff]" />
            <span>
              Anonymous discussion forum — all forum messages, GIFs, and stickers reset automatically every <strong>24 hours</strong>.
            </span>
          </div>

          {/* Messages Stream OR Neutral Access Restriction */}
          {isForumRestricted ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center px-6 py-16 bg-[#020711]/35 min-h-0">
              <div className="w-14 h-14 rounded-2xl bg-[#ff8eb2]/15 border border-[#ff8eb2]/35 text-[#ff9fbd] flex items-center justify-center mb-4">
                <Ban className="w-7 h-7" />
              </div>
              <h3 className="font-display font-extrabold text-xl text-white mb-2">
                Forum unavailable
              </h3>
              <p className="text-sm text-[#a8b2ca] max-w-sm leading-relaxed mb-6">
                You cannot access this forum right now. Please try again later.
              </p>
              <button
                type="button"
                onClick={() => onSelectSlug(null)}
                className="px-5 py-2.5 rounded-xl text-sm font-bold text-white bg-white/[0.08] border border-white/15 hover:bg-white/14 transition-colors cursor-pointer"
              >
                Back to University Forums
              </button>
            </div>
          ) : (
            <>
              <div className={`relative flex-1 flex flex-col min-h-0 ${vibe.stageClass}`}>
                <FloatingReactionsOverlay bursts={bursts} />
                <div className="flex-1 overflow-y-auto ct-scroll px-3.5 sm:px-5 py-4 space-y-3 min-h-0">
                {loadingMsgs ? (
                  <div className="flex flex-col items-center justify-center py-16 gap-2.5 text-[#a8b2ca]">
                    <Loader2 className="w-6 h-6 text-[#9278ff] animate-spin" />
                    <span className="text-sm">Loading campus discussion…</span>
                  </div>
                ) : visibleMessages.length === 0 ? (
                  <div className="flex flex-col items-center justify-center text-center py-16 px-4 text-[#a8b2ca]">
                    <MessageSquareText className="w-10 h-10 mb-3 opacity-45" />
                    <div className="text-base font-bold text-white">Start the conversation</div>
                    <p className="text-sm mt-1 max-w-sm leading-relaxed">
                      Share campus updates, ask about courses, or drop a GIF, sticker, or emoji. Messages here reset every 24 hours.
                    </p>
                  </div>
                ) : (
                  visibleMessages.map((m) => {
                    const mine = m.senderUid === profile.uid;
                    const activity = parsed.byMessageId.get(m.id);
                    return (
                      <div
                        key={m.id}
                        className={`ct-msg-in flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                      >
                        <div className="flex items-center gap-2 mb-1 px-1">
                          {mine ? (
                            <span className="text-xs font-bold text-[#b9c6e4]">You</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setSelectedProfileMsg(m)}
                              className="inline-flex items-center gap-1.5 group cursor-pointer"
                              title={`View ${m.senderLabel}`}
                            >
                              <span className="w-5 h-5 rounded-full bg-gradient-to-br from-[#ae96ff] to-[#56c5e8] text-[#090f1f] text-[10px] font-extrabold flex items-center justify-center shrink-0">
                                {m.senderLabel.slice(0, 1).toUpperCase()}
                              </span>
                              <span className="text-xs font-bold text-[#c8baff] group-hover:underline">
                                {m.senderLabel}
                              </span>
                            </button>
                          )}
                          <span className="text-[11px] text-[#7f8ba8] tabular-nums">
                            {formatRelativeTime(m.createdAt)}
                          </span>
                        </div>
                        <div className={`flex items-end gap-1.5 max-w-[90%] sm:max-w-[78%] ${mine ? 'flex-row-reverse' : 'flex-row'}`}>
                          {activity ? (
                            <ChatActivityMessageCard
                              activity={activity}
                              myUid={profile.uid}
                              senderLabel={mine ? 'You' : m.senderLabel}
                              parsed={parsed}
                              onSendActivity={(enc) => void sendForumActivity(enc)}
                              disabled={sending}
                            />
                          ) : (
                            <div
                              onPointerDown={(e) => startLongPress(m, e)}
                              onPointerMove={moveLongPress}
                              onPointerUp={cancelLongPress}
                              onPointerLeave={cancelLongPress}
                              onPointerCancel={cancelLongPress}
                              onContextMenu={(e) => {
                                if (mine) return;
                                e.preventDefault();
                                cancelLongPress();
                                setActionSheetMsg(m);
                              }}
                              className={`rounded-2xl overflow-hidden break-words shadow-sm ${
                                mine
                                  ? `${vibe.myBubble} rounded-br-sm`
                                  : `${vibe.otherBubble} rounded-bl-sm select-none`
                              } ${m.text ? 'px-4 py-2.5' : 'p-1.5'}`}
                            >
                              {m.mediaUrl && (
                                <img
                                  src={m.mediaUrl}
                                  alt="Forum GIF or sticker"
                                  loading="lazy"
                                  className={`max-w-[220px] sm:max-w-[260px] max-h-[240px] w-auto h-auto rounded-xl object-contain block ${
                                    m.text ? 'mb-2' : ''
                                  }`}
                                />
                              )}
                              {m.text && (
                                <div className="text-[15px] leading-relaxed whitespace-pre-wrap">
                                  {m.text}
                                </div>
                              )}
                            </div>
                          )}
                          {mine ? (
                            <button
                              type="button"
                              onClick={() => handleDeleteMessage(m.id)}
                              aria-label="Delete message"
                              title="Delete message"
                              className="p-1.5 rounded-lg text-[#95a4c6] hover:text-[#ff8eb2] hover:bg-[#ff8eb2]/12 transition-colors cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setActionSheetMsg(m)}
                              aria-label="Message options"
                              title="More options"
                              className="p-1.5 rounded-lg text-[#7f8ba8] hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                            >
                              <MoreVertical className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={endRef} />
                </div>
              </div>

              {/* Status Notice */}
              {statusNotice && (
                <div className="px-4 py-2 bg-[#6ee7c2]/12 border-t border-[#6ee7c2]/30 flex items-center gap-2 text-xs sm:text-sm text-[#9ef3d5] shrink-0">
                  <Check className="w-4 h-4 shrink-0" />
                  <span>{statusNotice}</span>
                </div>
              )}

              {/* Warnings / Errors */}
              {(draftCheck.blocked || warning || errorMsg) && (
                <div className="px-4 py-2 bg-[#ff8eb2]/12 border-t border-[#ff8eb2]/30 flex items-center gap-2 text-xs sm:text-sm text-[#ffc4d6] shrink-0">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>{draftCheck.reason || warning || errorMsg}</span>
                </div>
              )}

              {/* Selected GIF/Sticker Preview */}
              {mediaPreview && (
                <div className="px-4 py-2.5 bg-[#0b1326] border-t border-white/10 flex items-center justify-between gap-3 shrink-0">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={mediaPreview}
                      alt="Selected GIF or sticker preview"
                      className="h-14 w-auto max-w-[100px] rounded-xl border border-white/15 object-contain bg-black/30"
                    />
                    <span className="text-xs sm:text-sm text-[#c8d2e8] truncate">
                      GIF / sticker ready to send
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMediaPreview(null)}
                    aria-label="Remove GIF"
                    className="p-1.5 rounded-lg bg-white/[0.06] text-white hover:bg-white/15 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Quick Emoji & Mobile Keyboard GIF / Sticker Tray */}
              {showStickers && (
                <div className="ct-pop-in px-3.5 py-2.5 bg-[#0c1429] border-t border-white/10 shrink-0 space-y-2.5">
                  <div className="relative">
                    <div
                      ref={keyboardBoxRef}
                      role="textbox"
                      aria-label="Keyboard GIF, sticker, or emoji box"
                      contentEditable={!sending && !mediaBusy}
                      suppressContentEditableWarning
                      enterKeyHint="send"
                      onBeforeInput={handleKeyboardBoxBeforeInput}
                      onInput={handleKeyboardBoxInput}
                      onPaste={(e) => {
                        if (handleTransferSend(e.clipboardData)) {
                          e.preventDefault();
                          if (keyboardBoxRef.current) keyboardBoxRef.current.innerHTML = '';
                        }
                      }}
                      onDrop={(e) => {
                        if (handleTransferSend(e.dataTransfer)) {
                          e.preventDefault();
                          if (keyboardBoxRef.current) keyboardBoxRef.current.innerHTML = '';
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleKeyboardBoxInput();
                        }
                      }}
                      className="w-full min-h-[42px] px-3.5 py-2.5 rounded-xl bg-white/[0.06] border border-[#9278ff]/40 text-sm text-white focus:outline-none focus:border-[#9278ff] cursor-text"
                    />
                    <span className="pointer-events-none absolute inset-0 flex items-center gap-2 px-3.5 text-xs sm:text-[13px] text-[#aeb9d4] select-none">
                      <Smile className="w-4 h-4 text-[#b7a7ff] shrink-0" />
                      <span className="truncate">
                        Tap here to send a GIF, sticker, or emoji straight from your keyboard…
                      </span>
                    </span>
                  </div>
                  <div className="grid grid-cols-8 gap-1.5">
                    {QUICK_STICKERS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => void handleSend(undefined, emoji)}
                        disabled={sending}
                        className="h-10 rounded-xl bg-white/[0.05] hover:bg-white/14 text-xl flex items-center justify-center transition-colors cursor-pointer"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Forum Fun Toolbar: Custom Polls (up to 5 options), Custom Truth/Dare/Trivia, Reactions & Vibe Themes */}
              <ChatFunToolbar
                myUid={profile.uid}
                vibeId={vibeId}
                onChangeVibe={handleChangeVibe}
                onSendActivity={(enc) => void sendForumActivity(enc)}
                onTriggerLocalBurst={triggerBurst}
                allowGames={false}
                allowPolls
                disabled={sending}
              />

              {/* Composer */}
              <form
                onSubmit={handleSend}
                className="p-3 sm:p-3.5 border-t border-white/10 flex items-center gap-2 bg-[#0d152a] shrink-0"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/gif,image/webp,image/png,image/jpeg,.gif,.webp,.png,.jpg,.jpeg"
                  onChange={handleStickerPick}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={mediaBusy || sending}
                  title="Upload GIF or sticker (max 650 KB)"
                  aria-label="Upload GIF or sticker from your device (max 650 KB)"
                  className="h-11 px-3 rounded-xl bg-white/[0.06] border border-white/12 text-[#d7cbff] hover:bg-[#9278ff]/20 hover:border-[#9278ff]/45 flex items-center gap-1.5 text-xs font-bold transition-colors cursor-pointer shrink-0"
                >
                  {mediaBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ImagePlus className="w-4 h-4" />
                  )}
                  <span className="hidden sm:inline">GIF</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowStickers((v) => {
                      const next = !v;
                      if (next) {
                        window.setTimeout(() => keyboardBoxRef.current?.focus(), 60);
                      }
                      return next;
                    });
                  }}
                  title="Emojis & keyboard GIFs/stickers"
                  aria-label="Emojis and keyboard GIFs or stickers"
                  className={`h-11 w-11 rounded-xl border flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                    showStickers
                      ? 'bg-[#9278ff]/25 border-[#9278ff]/55 text-white'
                      : 'bg-white/[0.06] border-white/12 text-[#c6d0e8] hover:bg-white/12'
                  }`}
                >
                  <Smile className="w-5 h-5" />
                </button>
                <input
                  type="text"
                  value={draft}
                  onPaste={handleComposerPaste}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    setWarning('');
                  }}
                  maxLength={800}
                  placeholder={
                    hideNickname ? 'Post anonymously…' : `Post as ${profile.nickname}…`
                  }
                  className="flex-1 min-w-0 h-11 px-3.5 sm:px-4 rounded-xl bg-white/[0.06] border border-white/12 text-base text-white placeholder-[#7f8ba8] focus:outline-none focus:border-[#9278ff]"
                />
                <button
                  type="submit"
                  disabled={sending || (!draft.trim() && !mediaPreview) || draftCheck.blocked}
                  className="ct-btn-primary h-11 px-4 rounded-xl text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  <span className="hidden sm:inline">Send</span>
                </button>
              </form>
            </>
          )}
        </div>

        {/* Profile Tap Popover: Add Friend / Block */}
        {selectedProfileMsg &&
          createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Profile options for ${selectedProfileMsg.senderLabel}`}
              className="fixed inset-0 z-[200] h-[100dvh] w-full max-h-[100dvh] overscroll-contain flex items-center justify-center p-4 bg-black/70 ct-backdrop-fade"
              onClick={() => setSelectedProfileMsg(null)}
            >
              <div
                className="ct-popup-fade ct-glass-panel w-full max-w-xs rounded-2xl p-5 shadow-2xl space-y-4"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#ae96ff] to-[#56c5e8] text-[#090f1f] font-extrabold text-base flex items-center justify-center shrink-0">
                      {selectedProfileMsg.senderLabel.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="text-base font-bold text-white truncate">
                        {selectedProfileMsg.senderLabel}
                      </div>
                      <div className="text-xs text-[#a8b2ca] truncate">
                        {activeUni.name}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedProfileMsg(null)}
                    aria-label="Close"
                    className="w-8 h-8 rounded-full bg-white/10 text-white flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-2">
                  {friendUids?.has(selectedProfileMsg.senderUid) ? (
                    <div className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold text-[#9ef3d5] bg-[#6ee7c2]/15 border border-[#6ee7c2]/30">
                      <Check className="w-4 h-4" />
                      <span>Already friends</span>
                    </div>
                  ) : outgoingRequestUids?.has(selectedProfileMsg.senderUid) ||
                    locallySentFriendUids.has(selectedProfileMsg.senderUid) ? (
                    <div className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold text-[#c8baff] bg-[#9278ff]/15 border border-[#9278ff]/30">
                      <Clock className="w-4 h-4" />
                      <span>Request sent</span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={socialBusy || !onAddFriend}
                      onClick={() => void handleAddFriendFromForum(selectedProfileMsg)}
                      className="ct-btn-primary w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold cursor-pointer disabled:opacity-50"
                    >
                      {socialBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
                      <span>Add Friend</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={socialBusy || !onBlockUser}
                    onClick={() => void handleBlockOnlyFromForum(selectedProfileMsg)}
                    className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold text-[#ff8eb2] bg-[#ff8eb2]/10 border border-[#ff8eb2]/25 hover:bg-[#ff8eb2]/20 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Ban className="w-4 h-4" />
                    <span>Block</span>
                  </button>
                </div>
              </div>
            </div>,
            document.body
          )}

        {/* Long-Press / Menu Action Sheet: Report & Block / Add Friend */}
        {actionSheetMsg &&
          createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Message options for ${actionSheetMsg.senderLabel}`}
              className="fixed inset-0 z-[200] h-[100dvh] w-full max-h-[100dvh] overscroll-contain flex items-end sm:items-center justify-center p-4 bg-black/70 ct-backdrop-fade"
              onClick={() => setActionSheetMsg(null)}
            >
              <div
                className="ct-popup-fade ct-glass-panel w-full max-w-xs rounded-2xl p-4 shadow-2xl space-y-2.5"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="px-1 pb-2 border-b border-white/10">
                  <div className="text-sm font-bold text-white truncate">
                    {actionSheetMsg.senderLabel}
                  </div>
                  {actionSheetMsg.text && !parsed.byMessageId.has(actionSheetMsg.id) && (
                    <p className="text-xs text-[#a8b2ca] truncate mt-0.5">
                      {actionSheetMsg.text}
                    </p>
                  )}
                </div>

                {!friendUids?.has(actionSheetMsg.senderUid) &&
                  !outgoingRequestUids?.has(actionSheetMsg.senderUid) &&
                  !locallySentFriendUids.has(actionSheetMsg.senderUid) && (
                    <button
                      type="button"
                      disabled={socialBusy || !onAddFriend}
                      onClick={() => void handleAddFriendFromForum(actionSheetMsg)}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-bold text-white bg-[#9278ff]/20 border border-[#9278ff]/35 hover:bg-[#9278ff]/30 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <UserPlus className="w-4 h-4 text-[#c8baff]" />
                      <span>Add Friend</span>
                    </button>
                  )}

                <button
                  type="button"
                  disabled={socialBusy}
                  onClick={() => void handleReportAndBlock(actionSheetMsg)}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-bold text-[#ff9fbd] bg-[#ff8eb2]/15 border border-[#ff8eb2]/35 hover:bg-[#ff8eb2]/25 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <ShieldAlert className="w-4 h-4" />
                  <span>Report &amp; Block</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActionSheetMsg(null)}
                  className="w-full px-3.5 py-2 rounded-xl text-xs font-bold text-[#a8b2ca] bg-white/[0.05] hover:bg-white/10 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>,
            document.body
          )}
      </div>
    );
  }

  // --- UNIVERSITY FORUMS DIRECTORY ---
  const categories: CategoryFilter[] = [
    'All',
    'My Campus',
    'Public',
    'Private',
    'Special',
    'International',
  ];

  return (
    <div className="space-y-5 ct-swipe-in-left">
      <div>
        <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-white">
          University Forums
        </h1>
        <p className="text-sm sm:text-[15px] text-[#b3bfd8] mt-1 leading-relaxed">
          Open anonymous campus discussions and live polls for 100+ universities — everything resets fresh every 24 hours.
        </p>
      </div>

      {/* 24h Auto-Reset Callout */}
      <div className="p-4 rounded-2xl bg-[#54b8ff]/[0.08] border border-[#54b8ff]/25 flex items-start gap-3">
        <Clock className="w-5 h-5 text-[#54b8ff] shrink-0 mt-0.5" />
        <div className="text-sm text-[#d4ecff] leading-relaxed">
          <strong>Daily fresh start:</strong> Only University Forum discussions reset every 24 hours. Your private Friends messages stay saved until you delete them or clear cookies.
        </div>
      </div>

      {/* Search & Filter */}
      <div className="space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-[#8d9bb9] absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search all 100+ universities (e.g. DU, BUET, NSU, Dhaka)…"
            className="w-full h-12 pl-11 pr-4 rounded-2xl bg-[#070d1d] border border-white/15 text-base text-white placeholder-[#7f8ba8] focus:outline-none focus:border-[#9278ff]"
          />
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1 ct-scroll">
          {categories.map((cat) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                onClick={() => setCategory(cat)}
                className={`px-4 py-2 rounded-xl text-sm font-bold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#9278ff]/25 border-[#9278ff]/55 text-white'
                    : 'bg-white/[0.04] border-white/10 text-[#b9c6e4] hover:bg-white/[0.09]'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      {/* Forum Grid */}
      {loadingSummaries ? (
        <div className="flex items-center justify-center py-12 gap-2.5 text-[#a8b2ca]">
          <Loader2 className="w-5 h-5 text-[#9278ff] animate-spin" />
          <span className="text-sm">Loading university forums…</span>
        </div>
      ) : filteredUniversities.length === 0 ? (
        <div className="ct-card rounded-2xl p-10 text-center text-sm text-[#a8b2ca]">
          No universities matched “{search}”.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {filteredUniversities.map((uni) => {
            const stats = summaries[uni.slug];
            const isMine = myUniversity?.slug === uni.slug;
            return (
              <button
                key={uni.slug}
                onClick={() => onSelectSlug(uni.slug)}
                className={`text-left p-4 rounded-2xl border transition-all cursor-pointer flex items-center gap-3.5 hover:-translate-y-0.5 ${
                  isMine
                    ? 'bg-gradient-to-br from-[#9278ff]/20 to-[#54b8ff]/10 border-[#9278ff]/50'
                    : 'ct-card hover:border-[#9278ff]/45'
                }`}
              >
                <div
                  className={`w-12 h-12 rounded-2xl bg-gradient-to-br ${getUniGradient(uni)} border border-white/15 flex items-center justify-center text-white font-display font-extrabold text-xs shrink-0`}
                >
                  {getUniShortCode(uni).slice(0, 4)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-[15px] text-white truncate">{uni.name}</span>
                    {isMine && (
                      <span className="px-2 py-0.5 rounded-md bg-[#6ee7c2]/20 text-[#9ef3d5] text-[11px] font-bold shrink-0">
                        You
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-[#a8b2ca] mt-1">
                    <span>{uni.type}</span>
                    <span>·</span>
                    <span className="tabular-nums">
                      {stats?.messageCount || 0} msgs (24h)
                    </span>
                    {Boolean(stats?.activeCount) && (
                      <span className="text-[#6ee7c2] font-semibold tabular-nums">
                        · {stats.activeCount} live
                      </span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
