import { config } from '../config';

interface RateLimitBucket {
    count: number;
    resetAt: number;
}

export interface RateLimitResult {
    allowed: boolean;
    remaining: number;
    retryAfterSeconds: number;
}

export interface RequestIpProvider {
    requestIP(request: Request): { address: string } | null;
}

const DEFAULT_MAX_BUCKETS = 10_000;

export class RateLimiter {
    private readonly buckets = new Map<string, RateLimitBucket>();
    private readonly windowMs: number;
    private readonly max: number;
    private readonly skipInTest: boolean;
    private readonly maxBuckets: number;
    private readonly pruneThreshold: number;
    private readonly pruneIntervalMs: number;
    private lastPruneAt = 0;

    constructor(options: {
        windowMs: number;
        max: number;
        skipInTest?: boolean;
        maxBuckets?: number;
    }) {
        this.windowMs = options.windowMs;
        this.max = options.max;
        this.skipInTest = options.skipInTest ?? true;
        this.maxBuckets = Math.max(1, options.maxBuckets ?? DEFAULT_MAX_BUCKETS);
        this.pruneThreshold = Math.min(1000, this.maxBuckets);
        this.pruneIntervalMs = Math.min(this.windowMs, 30_000);
    }

    get size(): number {
        return this.buckets.size;
    }

    check(key: string, now: number = Date.now()): RateLimitResult {
        if (this.skipInTest && config.NODE_ENV === 'test') {
            return { allowed: true, remaining: this.max, retryAfterSeconds: 0 };
        }

        if (
            this.buckets.size >= this.pruneThreshold &&
            now - this.lastPruneAt >= this.pruneIntervalMs
        ) {
            this.pruneExpired(now);
        }

        const existing = this.buckets.get(key);
        if (existing && existing.resetAt > now) {
            if (existing.count >= this.max) {
                return {
                    allowed: false,
                    remaining: 0,
                    retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
                };
            }

            existing.count += 1;
            return {
                allowed: true,
                remaining: Math.max(0, this.max - existing.count),
                retryAfterSeconds: 0,
            };
        }

        if (existing) {
            this.buckets.delete(key);
        }

        if (this.buckets.size >= this.maxBuckets) {
            this.pruneExpired(now);
        }

        if (this.buckets.size >= this.maxBuckets) {
            let evicted = false;
            let earliestResetAt = Number.POSITIVE_INFINITY;

            for (const [bucketKey, bucket] of this.buckets) {
                if (bucket.resetAt < earliestResetAt) {
                    earliestResetAt = bucket.resetAt;
                }
                if (bucket.count < this.max) {
                    this.buckets.delete(bucketKey);
                    evicted = true;
                    break;
                }
            }

            if (!evicted) {
                const retryMs = Number.isFinite(earliestResetAt)
                    ? Math.max(1000, earliestResetAt - now)
                    : this.windowMs;
                return {
                    allowed: false,
                    remaining: 0,
                    retryAfterSeconds: Math.max(1, Math.ceil(retryMs / 1000)),
                };
            }
        }

        this.buckets.set(key, { count: 1, resetAt: now + this.windowMs });
        return {
            allowed: true,
            remaining: Math.max(0, this.max - 1),
            retryAfterSeconds: 0,
        };
    }

    reset(key?: string): void {
        if (key) {
            this.buckets.delete(key);
            return;
        }
        this.buckets.clear();
        this.lastPruneAt = 0;
    }

    private pruneExpired(now: number): void {
        this.lastPruneAt = now;
        for (const [key, bucket] of this.buckets) {
            if (bucket.resetAt <= now) {
                this.buckets.delete(key);
            }
        }
    }
}

function normalizeIp(raw: string | null | undefined): string | null {
    const trimmed = raw?.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith('::ffff:')) {
        return trimmed.slice(7);
    }
    return trimmed;
}

export function getClientIp(
    request: Request,
    trustProxy: boolean = config.TRUST_PROXY,
    server?: RequestIpProvider | null
): string {
    if (trustProxy) {
        const forwarded = request.headers.get('x-forwarded-for');
        if (forwarded) {
            const first = normalizeIp(forwarded.split(',')[0]);
            if (first) return first;
        }
        const realIp = normalizeIp(request.headers.get('x-real-ip'));
        if (realIp) return realIp;
    }

    const socketIp = normalizeIp(server?.requestIP(request)?.address);
    if (socketIp) {
        return socketIp;
    }

    return 'local';
}

export const authRateLimiter = new RateLimiter({
    windowMs: 5 * 60 * 1000,
    max: 15,
});

export const profileSensitiveRateLimiter = new RateLimiter({
    windowMs: 5 * 60 * 1000,
    max: 10,
});

export const e2eeRateLimiter = new RateLimiter({
    windowMs: 60 * 1000,
    max: 30,
});

export const uploadRateLimiter = new RateLimiter({
    windowMs: 60 * 1000,
    max: 20,
});

export const wsMessageRateLimiter = new RateLimiter({
    windowMs: 10 * 1000,
    max: 25,
});

export const wsTypingRateLimiter = new RateLimiter({
    windowMs: 10 * 1000,
    max: 30,
});

export const wsReadRateLimiter = new RateLimiter({
    windowMs: 10 * 1000,
    max: 30,
});
