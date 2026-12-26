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

export class RateLimiter {
    private readonly buckets = new Map<string, RateLimitBucket>();
    private readonly windowMs: number;
    private readonly max: number;
    private readonly skipInTest: boolean;

    constructor(options: { windowMs: number; max: number; skipInTest?: boolean }) {
        this.windowMs = options.windowMs;
        this.max = options.max;
        this.skipInTest = options.skipInTest ?? true;
    }

    check(key: string, now: number = Date.now()): RateLimitResult {
        if (this.skipInTest && config.NODE_ENV === 'test') {
            return { allowed: true, remaining: this.max, retryAfterSeconds: 0 };
        }

        this.pruneIfNeeded(now);

        const existing = this.buckets.get(key);
        if (!existing || existing.resetAt <= now) {
            this.buckets.set(key, { count: 1, resetAt: now + this.windowMs });
            return {
                allowed: true,
                remaining: Math.max(0, this.max - 1),
                retryAfterSeconds: 0,
            };
        }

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

    reset(key?: string): void {
        if (key) {
            this.buckets.delete(key);
            return;
        }
        this.buckets.clear();
    }

    private pruneIfNeeded(now: number): void {
        if (this.buckets.size < 1000) return;
        for (const [key, bucket] of this.buckets) {
            if (bucket.resetAt <= now) {
                this.buckets.delete(key);
            }
        }
    }
}

export function getClientIp(request: Request, trustProxy: boolean = config.TRUST_PROXY): string {
    if (trustProxy) {
        const forwarded = request.headers.get('x-forwarded-for');
        if (forwarded) {
            const first = forwarded.split(',')[0]?.trim();
            if (first) return first;
        }
        const realIp = request.headers.get('x-real-ip')?.trim();
        if (realIp) return realIp;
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
