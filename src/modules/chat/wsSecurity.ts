import { config } from '../../config';

export function isAllowedWsOrigin(
    request: Request,
    options?: {
        allowedOrigins?: string[];
        nodeEnv?: 'development' | 'production' | 'test';
    }
): boolean {
    const rawOrigin = request.headers.get('origin')?.trim();
    if (!rawOrigin || rawOrigin === 'null') {
        return false;
    }

    let parsedOrigin: URL;
    try {
        parsedOrigin = new URL(rawOrigin);
    } catch {
        return false;
    }

    if (
        (parsedOrigin.protocol !== 'http:' && parsedOrigin.protocol !== 'https:') ||
        parsedOrigin.origin !== rawOrigin
    ) {
        return false;
    }

    const allowedOrigins = options?.allowedOrigins ?? config.ALLOWED_ORIGINS;
    if (allowedOrigins.length > 0) {
        return allowedOrigins.includes(parsedOrigin.origin);
    }

    let requestUrl: URL;
    try {
        requestUrl = new URL(request.url);
    } catch {
        return false;
    }

    const expectedHost = request.headers.get('host')?.trim() || requestUrl.host;
    if (!expectedHost) {
        return false;
    }

    const nodeEnv = options?.nodeEnv ?? config.NODE_ENV;
    let expectedProtocol: 'http:' | 'https:';
    if (nodeEnv === 'production') {
        expectedProtocol = 'https:';
    } else {
        const forwardedProto = request.headers
            .get('x-forwarded-proto')
            ?.split(',')[0]
            ?.trim()
            .toLowerCase();
        if (forwardedProto === 'https') {
            expectedProtocol = 'https:';
        } else if (forwardedProto === 'http') {
            expectedProtocol = 'http:';
        } else {
            expectedProtocol = requestUrl.protocol === 'https:' ? 'https:' : 'http:';
        }
    }

    let expectedOrigin: string;
    try {
        expectedOrigin = new URL(`${expectedProtocol}//${expectedHost}`).origin;
    } catch {
        return false;
    }

    return parsedOrigin.origin === expectedOrigin;
}

export function buildWsConnectUrl(baseWsUrl: string, wsToken?: string): string {
    const trimmedToken = wsToken?.trim();
    if (!trimmedToken) {
        return baseWsUrl;
    }
    const separator = baseWsUrl.includes('?') ? '&' : '?';
    return `${baseWsUrl}${separator}token=${encodeURIComponent(trimmedToken)}`;
}
