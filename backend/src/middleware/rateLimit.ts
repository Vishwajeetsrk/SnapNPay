export class RateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private checks = 0;

  constructor(maxRequests = 120, windowMs = 60_000) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  private pruneExpired(now: number): void {
    for (const [k, list] of this.hits.entries()) {
      const fresh = list.filter((ts) => now - ts < this.windowMs);
      if (fresh.length === 0) this.hits.delete(k);
      else this.hits.set(k, fresh);
    }
  }

  allow(key: string): boolean {
    const now = Date.now();
    this.checks++;
    if (this.checks % 250 === 0 || this.hits.size > 5000) {
      this.pruneExpired(now);
    }
    const recent = (this.hits.get(key) || []).filter((ts) => now - ts < this.windowMs);
    if (recent.length >= this.maxRequests) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    return true;
  }
}
