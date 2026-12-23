import type { ForumMessage, ForumSummary } from '../types.ts';

export const EDGE_FORUM_RETENTION_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_MESSAGES_PER_FORUM = 200;

// In-isolate memory fallback + Cloudflare Cache API persistence when available
const memoryForums = new Map<string, ForumMessage[]>();
const memorySummaries = new Map<string, { messageCount: number; lastActivityAt: number }>();

const SUMMARIES_CACHE_URL = 'https://campustalk-edge-store.internal/forums-summaries-index';

function getCacheKeyRequest(slug: string): Request {
  return new Request(`https://campustalk-edge-store.internal/forums/${encodeURIComponent(slug)}`);
}

function getEdgeCache(): Cache | null {
  try {
    const c = (globalThis as { caches?: { default?: Cache } }).caches?.default;
    return c || null;
  } catch {
    return null;
  }
}

function prune24h(list: ForumMessage[]): ForumMessage[] {
  const now = Date.now();
  return list.filter((m) => m && now < m.expiresAt && now - m.createdAt < EDGE_FORUM_RETENTION_MS);
}

async function updateSummaryIndex(slug: string, pruned: ForumMessage[]): Promise<void> {
  const last = pruned[pruned.length - 1];
  const entry = {
    messageCount: pruned.length,
    lastActivityAt: last ? last.createdAt : 0,
  };
  if (entry.messageCount > 0) {
    memorySummaries.set(slug, entry);
  } else {
    memorySummaries.delete(slug);
  }

  const cache = getEdgeCache();
  if (!cache) return;
  try {
    let mapObj: Record<string, { messageCount: number; lastActivityAt: number }> = {};
    const hit = await cache.match(new Request(SUMMARIES_CACHE_URL));
    if (hit) {
      const parsed = (await hit.json()) as Record<string, { messageCount: number; lastActivityAt: number }>;
      if (parsed && typeof parsed === 'object') {
        mapObj = parsed;
      }
    }
    const cutoff = Date.now() - EDGE_FORUM_RETENTION_MS;
    for (const key of Object.keys(mapObj)) {
      if (!mapObj[key] || mapObj[key].lastActivityAt < cutoff || mapObj[key].messageCount <= 0) {
        delete mapObj[key];
      }
    }
    if (entry.messageCount > 0) {
      mapObj[slug] = entry;
    } else {
      delete mapObj[slug];
    }
    await cache.put(
      new Request(SUMMARIES_CACHE_URL),
      new Response(JSON.stringify(mapObj), {
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=86400',
        },
      })
    );
  } catch {
    // ignore cache errors gracefully
  }
}

export async function readEdgeForumSummaries(slugs: string[]): Promise<ForumSummary[]> {
  const cutoff = Date.now() - EDGE_FORUM_RETENTION_MS;
  let cachedMap: Record<string, { messageCount: number; lastActivityAt: number }> = {};
  const cache = getEdgeCache();
  if (cache) {
    try {
      const hit = await cache.match(new Request(SUMMARIES_CACHE_URL));
      if (hit) {
        const parsed = (await hit.json()) as Record<string, { messageCount: number; lastActivityAt: number }>;
        if (parsed && typeof parsed === 'object') {
          cachedMap = parsed;
        }
      }
    } catch {
      // ignore cache errors gracefully
    }
  }

  return slugs.map((slug) => {
    const memList = memoryForums.get(slug);
    if (memList) {
      const pruned = prune24h(memList);
      memoryForums.set(slug, pruned);
      const last = pruned[pruned.length - 1];
      return {
        slug,
        messageCount: pruned.length,
        activeCount: pruned.length > 0 ? 1 : 0,
        lastActivityAt: last ? last.createdAt : 0,
      };
    }
    const memSum = memorySummaries.get(slug);
    const cacheSum = cachedMap[slug];
    const best =
      (cacheSum && cacheSum.lastActivityAt >= cutoff ? cacheSum : null) ||
      (memSum && memSum.lastActivityAt >= cutoff ? memSum : null);
    return {
      slug,
      messageCount: best ? best.messageCount : 0,
      activeCount: best && best.messageCount > 0 ? 1 : 0,
      lastActivityAt: best ? best.lastActivityAt : 0,
    };
  });
}

export async function readEdgeForumMessages(slug: string): Promise<ForumMessage[]> {
  let list: ForumMessage[] = [];
  const cache = getEdgeCache();
  if (cache) {
    try {
      const hit = await cache.match(getCacheKeyRequest(slug));
      if (hit) {
        const parsed = (await hit.json()) as ForumMessage[];
        if (Array.isArray(parsed)) {
          list = parsed;
        }
      }
    } catch {
      // fall through to memory map
    }
  }
  if (list.length === 0) {
    list = memoryForums.get(slug) || [];
  }
  const pruned = prune24h(list);
  memoryForums.set(slug, pruned);
  return pruned;
}

export async function writeEdgeForumMessages(
  slug: string,
  messages: ForumMessage[]
): Promise<ForumMessage[]> {
  const pruned = prune24h(messages).slice(-MAX_MESSAGES_PER_FORUM);
  memoryForums.set(slug, pruned);
  const cache = getEdgeCache();
  if (cache) {
    try {
      await cache.put(
        getCacheKeyRequest(slug),
        new Response(JSON.stringify(pruned), {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'public, max-age=86400',
          },
        })
      );
    } catch {
      // ignore cache errors gracefully
    }
  }
  await updateSummaryIndex(slug, pruned);
  return pruned;
}

export async function hashAnonSuffix(uid: string, slug: string, now: number): Promise<string> {
  const dayBucket = Math.floor(now / EDGE_FORUM_RETENTION_MS);
  const data = new TextEncoder().encode(`${uid}:${slug}:${dayBucket}`);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < 2; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex.toUpperCase();
}
