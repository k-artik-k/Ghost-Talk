import { DurableObject } from 'cloudflare:workers';
import { Env, constantTimeEqual } from './protocol';

interface SessionEntry {
  roomCode: string;
  ownerToken: string;
  expiresAt: number;
}

const SESSION_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_SESSIONS = 10_000;

export class SessionDO extends DurableObject<Env> {
  private sessions = new Map<string, SessionEntry>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  private pruneExpired(now = Date.now()): void {
    for (const [id, entry] of this.sessions.entries()) {
      if (entry.expiresAt <= now) {
        this.sessions.delete(id);
      }
    }
  }

  private async scheduleCleanup(): Promise<void> {
    if (this.sessions.size > 0) {
      await this.ctx.storage.setAlarm(Date.now() + 60_000);
    }
  }

  async alarm(): Promise<void> {
    this.pruneExpired();
    await this.scheduleCleanup();
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const now = Date.now();
    this.pruneExpired(now);

    if (request.method === 'POST' && url.pathname === '/register') {
      const body = (await request.json().catch(() => null)) as {
        sessionId?: string;
        roomCode?: string;
        ownerToken?: string;
      } | null;

      if (
        !body ||
        typeof body.sessionId !== 'string' ||
        !/^[a-f0-9]{64}$/.test(body.sessionId) ||
        typeof body.roomCode !== 'string' ||
        typeof body.ownerToken !== 'string' ||
        !/^[a-f0-9]{64}$/.test(body.ownerToken)
      ) {
        return Response.json({ error: 'Invalid session payload' }, { status: 400 });
      }

      // Remove any older session IDs belonging to this room or owner token
      for (const [id, entry] of this.sessions.entries()) {
        if (entry.roomCode === body.roomCode || constantTimeEqual(entry.ownerToken, body.ownerToken)) {
          this.sessions.delete(id);
        }
      }

      if (this.sessions.size >= MAX_SESSIONS) {
        return Response.json({ error: 'Session capacity reached. Try again shortly.' }, { status: 503 });
      }

      const expiresAt = now + SESSION_TTL_MS;
      this.sessions.set(body.sessionId, {
        roomCode: body.roomCode,
        ownerToken: body.ownerToken,
        expiresAt,
      });

      await this.scheduleCleanup();
      return Response.json({ ok: true, expiresAt });
    }

    if (request.method === 'POST' && url.pathname === '/lookup') {
      const body = (await request.json().catch(() => null)) as { sessionId?: string } | null;
      if (!body || typeof body.sessionId !== 'string' || !/^[a-f0-9]{64}$/.test(body.sessionId)) {
        return Response.json({ error: 'Session ID must be 64 hex characters.' }, { status: 400 });
      }

      const entry = this.sessions.get(body.sessionId);
      if (!entry || entry.expiresAt <= now) {
        this.sessions.delete(body.sessionId);
        return Response.json({ error: 'Session ID expired or not found.' }, { status: 404 });
      }

      return Response.json({ code: entry.roomCode, expiresAt: entry.expiresAt });
    }

    if (request.method === 'POST' && url.pathname === '/invalidate') {
      const body = (await request.json().catch(() => null)) as {
        roomCode?: string;
        sessionId?: string;
        ownerToken?: string;
        internal?: boolean;
      } | null;

      if (body?.internal && body?.roomCode) {
        for (const [id, entry] of this.sessions.entries()) {
          if (entry.roomCode === body.roomCode) {
            this.sessions.delete(id);
          }
        }
        return Response.json({ ok: true });
      }

      if (body?.sessionId && typeof body.ownerToken === 'string') {
        const entry = this.sessions.get(body.sessionId);
        if (entry && constantTimeEqual(entry.ownerToken, body.ownerToken)) {
          this.sessions.delete(body.sessionId);
          return Response.json({ ok: true });
        }
        return Response.json({ error: 'Unauthorized' }, { status: 403 });
      }

      return Response.json({ error: 'Invalid invalidate request' }, { status: 400 });
    }

    return Response.json({ error: 'Not found' }, { status: 404 });
  }
}
