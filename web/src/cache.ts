const CACHE_PREFIX = 'snp_web_cache_v1_';

interface CacheEnvelope<T> {
  savedAt: number;
  data: T;
}

export function readWebCache<T>(key: string, maxAgeMs = 1000 * 60 * 30): T | null {
  try {
    const raw = window.localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEnvelope<T>;
    if (!parsed || typeof parsed.savedAt !== 'number') return null;
    if (Date.now() - parsed.savedAt > maxAgeMs) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

export function writeWebCache<T>(key: string, data: T): void {
  try {
    const envelope: CacheEnvelope<T> = { savedAt: Date.now(), data };
    window.localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(envelope));
  } catch {
    // Ignore quota / private-browsing storage errors
  }
}

export function removeWebCache(key: string): void {
  try {
    window.localStorage.removeItem(CACHE_PREFIX + key);
  } catch {
    // Ignore
  }
}

export function clearAllWebCaches(): void {
  try {
    const toDelete: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(CACHE_PREFIX)) toDelete.push(k);
    }
    toDelete.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // Ignore
  }
}
