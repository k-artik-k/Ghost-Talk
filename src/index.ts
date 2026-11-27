import { Env, TimerOption, VALID_TIMERS } from './protocol';
import { RoomDO } from './room-do';
import { SessionDO } from './session-do';
import { generateRoomCode, isKnownRoomCode, normalizeRoomCode } from './words';

export { RoomDO, SessionDO };

// Per-isolate IP rate limiter for API routes (best-effort edge guard)
const ipBuckets = new Map<string, { count: number; resetAt: number }>();

function checkIpRateLimit(ip: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const rec = ipBuckets.get(ip);
  if (!rec || now >= rec.resetAt) {
    if (ipBuckets.size > 5000) ipBuckets.clear();
    ipBuckets.set(ip, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (rec.count >= limit) return false;
  rec.count += 1;
  return true;
}

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self' wss: ws:; frame-ancestors 'none'; base-uri 'self'; form-action 'self';",
};

function withSecurityHeaders(response: Response): Response {
  // WebSocket 101 upgrades cannot be wrapped with new Response()
  if (response.status === 101) return response;
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    headers.set(k, v);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function isAllowedOrigin(request: Request): boolean {
  const origin = request.headers.get('Origin');
  if (!origin) return true; // Non-browser or same-origin navigation without Origin header
  try {
    const reqUrl = new URL(request.url);
    const origUrl = new URL(origin);
    return reqUrl.host === origUrl.host;
  } catch {
    return false;
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return await handleRequest(request, env);
    } catch {
      const accept = request.headers.get('Accept') || '';
      if (accept.includes('text/html') && !new URL(request.url).pathname.startsWith('/api/')) {
        try {
          const errAsset = await env.ASSETS.fetch(new Request(new URL('/500', request.url)));
          if (errAsset.status === 200) {
            return withSecurityHeaders(
              new Response(errAsset.body, {
                status: 500,
                headers: { 'Content-Type': 'text/html; charset=utf-8' },
              })
            );
          }
        } catch {
          // Fallback plain 500
        }
      }
      return withSecurityHeaders(
        Response.json({ error: 'Internal server error' }, { status: 500 })
      );
    }
  },
};

async function handleRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);

  // Non-API routes -> static assets with security headers (serves 404.html on missing routes)
  if (!url.pathname.startsWith('/api/')) {
    const assetRes = await env.ASSETS.fetch(request);
    if (assetRes.status === 404) {
      const notFoundRes = await env.ASSETS.fetch(new Request(new URL('/404', request.url)));
      if (notFoundRes.status === 200) {
        return withSecurityHeaders(
          new Response(notFoundRes.body, {
            status: 404,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          })
        );
      }
    }
    return withSecurityHeaders(assetRes);
  }

    // Strict same-origin check on API & WebSocket upgrade requests
    if (!isAllowedOrigin(request)) {
      return withSecurityHeaders(Response.json({ error: 'Origin not allowed' }, { status: 403 }));
    }

    const clientIp = request.headers.get('CF-Connecting-IP') || 'local';

    // ── WebSocket upgrade: GET /api/ws?code=word-word-word-word ──
    if (url.pathname === '/api/ws' && request.method === 'GET') {
      const code = normalizeRoomCode(url.searchParams.get('code'));
      if (!code || !isKnownRoomCode(code)) {
        return withSecurityHeaders(Response.json({ error: 'Invalid room code' }, { status: 400 }));
      }
      const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
      return stub.fetch(request);
    }

    // Rate limit state-mutating API endpoints (25 req/min per IP) & guard JSON body size
    if (!checkIpRateLimit(clientIp, 25, 60_000)) {
      return withSecurityHeaders(
        Response.json({ error: 'Too many requests. Wait a minute.' }, { status: 429 })
      );
    }

    const contentLength = Number(request.headers.get('content-length') || '0');
    if (contentLength > 8192) {
      return withSecurityHeaders(
        Response.json({ error: 'Request payload too large.' }, { status: 413 })
      );
    }

    // ── Create Room: POST /api/rooms ──
    if (url.pathname === '/api/rooms' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as {
        password?: string | null;
        timer?: TimerOption;
      };

      const timer: TimerOption = body.timer && VALID_TIMERS.has(body.timer) ? body.timer : 'on-leave';
      const password = typeof body.password === 'string' && body.password.trim() ? body.password.trim() : null;

      // Retry up to 3 times on rare room code collision
      for (let attempt = 0; attempt < 3; attempt++) {
        const code = generateRoomCode();
        const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
        const res = await stub.fetch('https://internal/init', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code, password, timer }),
        });
        if (res.status === 409) continue;
        const data = await res.json();
        return withSecurityHeaders(Response.json(data, { status: res.status }));
      }

      return withSecurityHeaders(
        Response.json({ error: 'Failed to allocate room code. Retry.' }, { status: 503 })
      );
    }

    // ── Join Room: POST /api/rooms/join ──
    if (url.pathname === '/api/rooms/join' && request.method === 'POST') {
      const body = (await request.json().catch(() => null)) as {
        code?: string;
        password?: string | null;
      } | null;

      const code = normalizeRoomCode(body?.code);
      if (!code || !isKnownRoomCode(code)) {
        return withSecurityHeaders(
          Response.json({ error: 'Invalid 4-word room code.' }, { status: 400 })
        );
      }

      const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
      const res = await stub.fetch('https://internal/join', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password: body?.password ?? null }),
      });
      const data = await res.json();
      return withSecurityHeaders(Response.json(data, { status: res.status }));
    }

    // ── Session ID API: POST /api/session ──
    if (url.pathname === '/api/session' && request.method === 'POST') {
      const body = (await request.json().catch(() => null)) as {
        action?: 'register' | 'lookup' | 'invalidate';
        sessionId?: string;
        roomCode?: string;
        ownerToken?: string;
      } | null;

      if (!body || !body.action) {
        return withSecurityHeaders(Response.json({ error: 'Missing action' }, { status: 400 }));
      }

      const stub = env.SESSIONS.get(env.SESSIONS.idFromName('global-sessions'));

      if (body.action === 'register') {
        const code = normalizeRoomCode(body.roomCode);
        if (!code || !isKnownRoomCode(code)) {
          return withSecurityHeaders(Response.json({ error: 'Invalid room code' }, { status: 400 }));
        }
        const res = await stub.fetch('https://internal/register', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            sessionId: body.sessionId,
            roomCode: code,
            ownerToken: body.ownerToken,
          }),
        });
        const data = await res.json();
        return withSecurityHeaders(Response.json(data, { status: res.status }));
      }

      if (body.action === 'lookup') {
        const res = await stub.fetch('https://internal/lookup', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ sessionId: body.sessionId }),
        });
        const data = await res.json();
        return withSecurityHeaders(Response.json(data, { status: res.status }));
      }

      if (body.action === 'invalidate') {
        const res = await stub.fetch('https://internal/invalidate', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            sessionId: body.sessionId,
            ownerToken: body.ownerToken,
          }),
        });
        const data = await res.json();
        return withSecurityHeaders(Response.json(data, { status: res.status }));
      }

      return withSecurityHeaders(Response.json({ error: 'Unknown action' }, { status: 400 }));
    }

  return withSecurityHeaders(Response.json({ error: 'Not found' }, { status: 404 }));
}
