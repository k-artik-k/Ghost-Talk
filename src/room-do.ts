import { DurableObject } from 'cloudflare:workers';
import {
  ClientMessage,
  Env,
  MAX_CIPHERTEXT_B64_LEN,
  MAX_IMAGE_CIPHERTEXT_LEN,
  ServerMessage,
  TimerOption,
  VALID_IMAGE_DURATIONS,
  VALID_TIMERS,
  constantTimeEqual,
  generateUsername,
  randomHex,
  sha256Hex,
} from './protocol';

interface MemberRecord {
  username: string;
  tokenHash: string;
  joinedAt: number;
  connected: boolean;
  disconnectedAt: number | null;
}

interface RoomState {
  code: string;
  passwordSalt: string | null;
  passwordHash: string | null;
  failedPasswordAttempts: number;
  passwordBlockedUntil: number;
  timer: TimerOption;
  members: MemberRecord[];
  locked: boolean;
  createdAt: number;
  lastActivityAt: number;
  nextPruneAt: number | null;
}

interface SocketAttachment {
  authenticated: boolean;
  username: string | null;
  tokenHash: string | null;
}

const DISCONNECT_GRACE_MS = 10_000;
const IDLE_EXPIRE_MS = 2 * 60 * 60 * 1000;
const MAX_PASSWORD_FAILURES = 5;
const PASSWORD_LOCKOUT_MS = 60_000;
const MAX_SOCKETS_PER_ROOM = 4;
const VALID_ID_RE = /^[a-z0-9-]{4,32}$/;
const VALID_B64_RE = /^[A-Za-z0-9+/=]{1,64}$/;

const TIMER_MS: Record<TimerOption, number | null> = {
  'on-leave': null,
  '5m': 5 * 60 * 1000,
  '30m': 30 * 60 * 1000,
  '1h': 60 * 60 * 1000,
};

function isValidEcdhJwk(jwk: unknown): jwk is JsonWebKey {
  if (!jwk || typeof jwk !== 'object') return false;
  const k = jwk as Record<string, unknown>;
  return (
    k.kty === 'EC' &&
    k.crv === 'P-256' &&
    typeof k.x === 'string' &&
    typeof k.y === 'string' &&
    k.x.length > 20 &&
    k.x.length < 100 &&
    k.y.length > 20 &&
    k.y.length < 100 &&
    k.d === undefined
  );
}

export class RoomDO extends DurableObject<Env> {
  private msgRates = new WeakMap<WebSocket, { count: number; windowStart: number }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  private async getRoom(): Promise<RoomState | null> {
    return (await this.ctx.storage.get<RoomState>('room')) ?? null;
  }

  private async saveRoom(room: RoomState): Promise<void> {
    await this.ctx.storage.put('room', room);
    await this.syncAlarm(room);
  }

  private async syncAlarm(room: RoomState): Promise<void> {
    const candidates: number[] = [room.lastActivityAt + IDLE_EXPIRE_MS];
    for (const m of room.members) {
      if (m.disconnectedAt !== null) {
        candidates.push(m.disconnectedAt + DISCONNECT_GRACE_MS);
      }
    }
    if (room.nextPruneAt !== null) {
      candidates.push(room.nextPruneAt);
    }
    await this.ctx.storage.setAlarm(Math.min(...candidates));
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Socket closed
    }
  }

  private getAuthedSockets(): Array<{ ws: WebSocket; att: SocketAttachment }> {
    const out: Array<{ ws: WebSocket; att: SocketAttachment }> = [];
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as SocketAttachment | null;
      if (att && att.authenticated && att.username) {
        out.push({ ws, att });
      }
    }
    return out;
  }

  private broadcast(msg: ServerMessage, excludeWs?: WebSocket): void {
    const raw = JSON.stringify(msg);
    for (const { ws } of this.getAuthedSockets()) {
      if (excludeWs && ws === excludeWs) continue;
      try {
        ws.send(raw);
      } catch {
        // Ignore closed socket
      }
    }
  }

  private async invalidateSessions(code: string): Promise<void> {
    try {
      const stub = this.env.SESSIONS.get(this.env.SESSIONS.idFromName('global-sessions'));
      await stub.fetch('https://internal/invalidate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ roomCode: code, internal: true }),
      });
    } catch {
      // Best-effort cleanup
    }
  }

  private async destroyRoom(reason: string): Promise<void> {
    const room = await this.getRoom();
    if (room) {
      this.broadcast({ type: 'room-ended', reason });
      await this.invalidateSessions(room.code);
    }
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.close(1000, 'Room ended');
      } catch {
        // Ignore
      }
    }
    await this.ctx.storage.deleteAll();
  }

  private checkRateLimit(ws: WebSocket): boolean {
    const now = Date.now();
    const rec = this.msgRates.get(ws);
    if (!rec || now - rec.windowStart > 5000) {
      this.msgRates.set(ws, { count: 1, windowStart: now });
      return true;
    }
    if (rec.count >= 25) return false;
    rec.count += 1;
    return true;
  }

  async alarm(): Promise<void> {
    const room = await this.getRoom();
    if (!room) return;

    const now = Date.now();
    if (now - room.lastActivityAt >= IDLE_EXPIRE_MS) {
      await this.destroyRoom('Room expired due to inactivity.');
      return;
    }

    let changed = false;
    const remainingMembers: MemberRecord[] = [];
    for (const member of room.members) {
      if (member.disconnectedAt !== null && now >= member.disconnectedAt + DISCONNECT_GRACE_MS) {
        const hasActiveSocket = this.getAuthedSockets().some(
          ({ att }) => att.username === member.username
        );
        if (!hasActiveSocket) {
          this.broadcast({ type: 'peer-left', username: member.username });
          changed = true;
          continue;
        }
        member.disconnectedAt = null;
        member.connected = true;
        changed = true;
      }
      remainingMembers.push(member);
    }

    if (changed) {
      room.members = remainingMembers;
      if (room.members.length === 0) {
        await this.destroyRoom('All participants left.');
        return;
      }
    }

    const timerDuration = TIMER_MS[room.timer];
    if (timerDuration && room.nextPruneAt !== null && now >= room.nextPruneAt) {
      this.broadcast({ type: 'prune-messages', beforeTimestamp: now - timerDuration });
      room.nextPruneAt = now + 30_000;
      changed = true;
    }

    if (changed) {
      await this.saveRoom(room);
    } else {
      await this.syncAlarm(room);
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // ── Init Room ──
    if (request.method === 'POST' && url.pathname === '/init') {
      const existing = await this.getRoom();
      if (existing) {
        return Response.json({ error: 'Room code collision' }, { status: 409 });
      }

      const body = (await request.json().catch(() => null)) as {
        code?: string;
        password?: string | null;
        timer?: TimerOption;
      } | null;

      if (!body || typeof body.code !== 'string') {
        return Response.json({ error: 'Invalid room creation payload' }, { status: 400 });
      }

      const timer: TimerOption = body.timer && VALID_TIMERS.has(body.timer) ? body.timer : 'on-leave';
      let passwordSalt: string | null = null;
      let passwordHash: string | null = null;
      if (typeof body.password === 'string' && body.password.trim().length > 0) {
        if (body.password.length > 256) {
          return Response.json({ error: 'Password payload too long.' }, { status: 400 });
        }
        passwordSalt = randomHex(16);
        passwordHash = await sha256Hex(`${passwordSalt}:${body.password}`);
      }

      const username = generateUsername();
      const memberToken = randomHex(32);
      const tokenHash = await sha256Hex(memberToken);
      const now = Date.now();

      const room: RoomState = {
        code: body.code,
        passwordSalt,
        passwordHash,
        failedPasswordAttempts: 0,
        passwordBlockedUntil: 0,
        timer,
        members: [
          {
            username,
            tokenHash,
            joinedAt: now,
            connected: false,
            disconnectedAt: null,
          },
        ],
        locked: false,
        createdAt: now,
        lastActivityAt: now,
        nextPruneAt: null,
      };

      await this.saveRoom(room);
      return Response.json({ code: body.code, username, memberToken, timer });
    }

    // ── Join Room ──
    if (request.method === 'POST' && url.pathname === '/join') {
      const room = await this.getRoom();
      if (!room) {
        return Response.json({ error: 'Room not found. Check the code and try again.' }, { status: 404 });
      }
      if (room.locked || room.members.length >= 2) {
        return Response.json({ error: 'Room is locked. Only two participants are allowed.' }, { status: 403 });
      }

      const now = Date.now();
      if (room.passwordBlockedUntil > now) {
        const waitSec = Math.ceil((room.passwordBlockedUntil - now) / 1000);
        return Response.json(
          { error: `Too many wrong passwords. Wait ${waitSec}s.` },
          { status: 429 }
        );
      }

      const body = (await request.json().catch(() => ({}))) as { password?: string | null };
      if (room.passwordHash && room.passwordSalt) {
        const provided = typeof body.password === 'string' ? body.password : '';
        const providedHash = await sha256Hex(`${room.passwordSalt}:${provided}`);
        if (!constantTimeEqual(providedHash, room.passwordHash)) {
          room.failedPasswordAttempts += 1;
          if (room.failedPasswordAttempts >= MAX_PASSWORD_FAILURES) {
            room.passwordBlockedUntil = now + PASSWORD_LOCKOUT_MS;
            room.failedPasswordAttempts = 0;
          }
          await this.saveRoom(room);
          return Response.json({ error: 'Incorrect password.' }, { status: 401 });
        }
      }

      let username = generateUsername();
      while (room.members.some((m) => m.username === username)) {
        username = generateUsername();
      }

      const memberToken = randomHex(32);
      const tokenHash = await sha256Hex(memberToken);

      room.failedPasswordAttempts = 0;
      room.passwordBlockedUntil = 0;
      room.members.push({
        username,
        tokenHash,
        joinedAt: now,
        connected: false,
        disconnectedAt: null,
      });
      room.locked = true;
      room.lastActivityAt = now;

      if (TIMER_MS[room.timer] && room.nextPruneAt === null) {
        room.nextPruneAt = now + 30_000;
      }

      await this.saveRoom(room);

      const peer = room.members.find((m) => m.username !== username);
      return Response.json({
        code: room.code,
        username,
        memberToken,
        peerUsername: peer ? peer.username : null,
        timer: room.timer,
      });
    }

    // ── WebSocket Upgrade ──
    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const room = await this.getRoom();
      if (!room) {
        return new Response('Room not found', { status: 404 });
      }

      if (this.ctx.getWebSockets().length >= MAX_SOCKETS_PER_ROOM) {
        return new Response('Too many open connections for this room', { status: 429 });
      }

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);

      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({
        authenticated: false,
        username: null,
        tokenHash: null,
      } satisfies SocketAttachment);

      return new Response(null, { status: 101, webSocket: client });
    }

    return Response.json({ error: 'Not found' }, { status: 404 });
  }

  async webSocketMessage(ws: WebSocket, rawMessage: string | ArrayBuffer): Promise<void> {
    if (typeof rawMessage !== 'string') {
      this.send(ws, { type: 'error', message: 'Binary frames not supported.' });
      return;
    }

    if (rawMessage.length > MAX_IMAGE_CIPHERTEXT_LEN + 1024) {
      this.send(ws, { type: 'error', message: 'Payload exceeds maximum allowed size.' });
      return;
    }

    let msg: ClientMessage;
    try {
      msg = JSON.parse(rawMessage) as ClientMessage;
    } catch {
      this.send(ws, { type: 'error', message: 'Invalid JSON frame.' });
      return;
    }

    if (!msg || typeof msg.type !== 'string') return;

    if (msg.type === 'ping') {
      this.send(ws, { type: 'pong' });
      return;
    }

    const room = await this.getRoom();
    if (!room) {
      this.send(ws, { type: 'room-ended', reason: 'Room no longer exists.' });
      ws.close(1000, 'Room gone');
      return;
    }

    // ── Authentication handshake ──
    if (msg.type === 'auth') {
      if (typeof msg.memberToken !== 'string' || !/^[a-f0-9]{64}$/.test(msg.memberToken)) {
        this.send(ws, { type: 'error', message: 'Invalid member token.' });
        ws.close(1008, 'Unauthorized');
        return;
      }

      const candidateHash = await sha256Hex(msg.memberToken);
      const member = room.members.find((m) => constantTimeEqual(m.tokenHash, candidateHash));
      if (!member) {
        this.send(ws, { type: 'error', message: 'Unauthorized for this room.' });
        ws.close(1008, 'Unauthorized');
        return;
      }

      for (const { ws: otherWs, att } of this.getAuthedSockets()) {
        if (otherWs !== ws && att.username === member.username) {
          otherWs.serializeAttachment({
            authenticated: false,
            username: null,
            tokenHash: null,
          } satisfies SocketAttachment);
          try {
            otherWs.close(1000, 'Replaced by new connection');
          } catch {
            // Ignore
          }
        }
      }

      const wasConnectedBefore = member.connected || member.disconnectedAt !== null;
      member.connected = true;
      member.disconnectedAt = null;
      room.lastActivityAt = Date.now();

      ws.serializeAttachment({
        authenticated: true,
        username: member.username,
        tokenHash: member.tokenHash,
      } satisfies SocketAttachment);

      await this.saveRoom(room);

      const peer = room.members.find((m) => m.username !== member.username) ?? null;
      const peerConnected = Boolean(
        peer && this.getAuthedSockets().some(({ att }) => att.username === peer.username)
      );

      this.send(ws, {
        type: 'room-joined',
        code: room.code,
        username: member.username,
        peerUsername: peer ? peer.username : null,
        peerConnected,
        timer: room.timer,
      });

      if (peer && peerConnected) {
        this.broadcast(
          wasConnectedBefore
            ? { type: 'peer-reconnected', peerUsername: member.username }
            : { type: 'peer-joined', peerUsername: member.username },
          ws
        );
      }
      return;
    }

    const att = ws.deserializeAttachment() as SocketAttachment | null;
    if (!att || !att.authenticated || !att.username) {
      this.send(ws, { type: 'error', message: 'Authenticate first.' });
      ws.close(1008, 'Unauthenticated');
      return;
    }

    if (!this.checkRateLimit(ws)) {
      this.send(ws, { type: 'error', message: 'Rate limit exceeded. Slow down.' });
      return;
    }

    room.lastActivityAt = Date.now();

    switch (msg.type) {
      case 'key-exchange': {
        if (!isValidEcdhJwk(msg.publicKey)) {
          this.send(ws, { type: 'error', message: 'Invalid ECDH public key.' });
          return;
        }
        // Only forward minimal validated JWK fields
        const cleanJwk: JsonWebKey = {
          kty: 'EC',
          crv: 'P-256',
          x: msg.publicKey.x,
          y: msg.publicKey.y,
          ext: true,
        };
        this.broadcast({ type: 'key-exchange', publicKey: cleanJwk, from: att.username }, ws);
        await this.syncAlarm(room);
        break;
      }

      case 'chat-message': {
        if (
          typeof msg.id !== 'string' ||
          typeof msg.iv !== 'string' ||
          typeof msg.ciphertext !== 'string' ||
          !VALID_ID_RE.test(msg.id) ||
          !VALID_B64_RE.test(msg.iv) ||
          msg.ciphertext.length === 0 ||
          msg.ciphertext.length > MAX_CIPHERTEXT_B64_LEN
        ) {
          this.send(ws, { type: 'error', message: 'Invalid encrypted message.' });
          return;
        }
        this.broadcast({
          type: 'chat-message',
          id: msg.id,
          username: att.username,
          iv: msg.iv,
          ciphertext: msg.ciphertext,
          timestamp: Date.now(),
        });
        await this.saveRoom(room);
        break;
      }

      case 'image': {
        if (
          typeof msg.id !== 'string' ||
          typeof msg.iv !== 'string' ||
          typeof msg.ciphertext !== 'string' ||
          !VALID_IMAGE_DURATIONS.has(msg.duration) ||
          !VALID_ID_RE.test(msg.id) ||
          !VALID_B64_RE.test(msg.iv) ||
          msg.ciphertext.length === 0 ||
          msg.ciphertext.length > MAX_IMAGE_CIPHERTEXT_LEN
        ) {
          this.send(ws, { type: 'error', message: 'Invalid image payload.' });
          return;
        }

        const peerSocket = this.getAuthedSockets().find(
          ({ att: other }) => other.username !== att.username
        );
        if (!peerSocket) {
          this.send(ws, {
            type: 'error',
            message: 'Peer is offline — view-once image discarded (never stored).',
          });
          return;
        }

        this.send(peerSocket.ws, {
          type: 'image',
          id: msg.id,
          username: att.username,
          iv: msg.iv,
          ciphertext: msg.ciphertext,
          duration: msg.duration,
          timestamp: Date.now(),
        });
        await this.saveRoom(room);
        break;
      }

      case 'image-viewed': {
        if (typeof msg.id !== 'string' || !VALID_ID_RE.test(msg.id)) return;
        this.broadcast({ type: 'image-viewed', id: msg.id }, ws);
        break;
      }

      case 'typing': {
        this.broadcast({ type: 'typing', username: att.username }, ws);
        break;
      }

      case 'stop-typing': {
        this.broadcast({ type: 'stop-typing', username: att.username }, ws);
        break;
      }

      case 'screenshot-attempt': {
        this.broadcast({ type: 'screenshot-attempt', username: att.username }, ws);
        break;
      }

      case 'leave-room': {
        ws.serializeAttachment({
          authenticated: false,
          username: null,
          tokenHash: null,
        } satisfies SocketAttachment);
        room.members = room.members.filter((m) => m.username !== att.username);
        this.broadcast({ type: 'peer-left', username: att.username }, ws);
        try {
          ws.close(1000, 'Left room');
        } catch {
          // Ignore
        }
        if (room.members.length === 0) {
          await this.destroyRoom('All participants left.');
        } else {
          await this.saveRoom(room);
        }
        break;
      }

      case 'end-room': {
        await this.destroyRoom(`Room ended by ${att.username}.`);
        break;
      }
    }
  }

  private async handleDisconnect(ws: WebSocket): Promise<void> {
    const att = ws.deserializeAttachment() as SocketAttachment | null;
    if (!att || !att.authenticated || !att.username) return;

    const room = await this.getRoom();
    if (!room) return;

    const stillActive = this.getAuthedSockets().some(
      ({ ws: otherWs, att: otherAtt }) => otherWs !== ws && otherAtt.username === att.username
    );
    if (stillActive) return;

    const member = room.members.find((m) => m.username === att.username);
    if (!member) return;

    member.connected = false;
    member.disconnectedAt = Date.now();
    await this.saveRoom(room);
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.handleDisconnect(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.handleDisconnect(ws);
  }
}
