export interface Env {
  ROOMS: DurableObjectNamespace;
  SESSIONS: DurableObjectNamespace;
  ASSETS: Fetcher;
}

export type TimerOption = 'on-leave' | '5m' | '30m' | '1h';
export type ImageDuration = 3 | 5 | 10 | 30;

export type ClientMessage =
  | { type: 'auth'; memberToken: string }
  | { type: 'key-exchange'; publicKey: JsonWebKey }
  | { type: 'chat-message'; id: string; iv: string; ciphertext: string }
  | { type: 'image'; id: string; iv: string; ciphertext: string; duration: ImageDuration }
  | { type: 'image-viewed'; id: string }
  | { type: 'typing' }
  | { type: 'stop-typing' }
  | { type: 'screenshot-attempt' }
  | { type: 'leave-room' }
  | { type: 'end-room' }
  | { type: 'ping' };

export type ServerMessage =
  | {
      type: 'room-joined';
      code: string;
      username: string;
      peerUsername: string | null;
      peerConnected: boolean;
      timer: TimerOption;
    }
  | { type: 'peer-joined'; peerUsername: string }
  | { type: 'peer-reconnected'; peerUsername: string }
  | { type: 'peer-left'; username: string }
  | { type: 'key-exchange'; publicKey: JsonWebKey; from: string }
  | { type: 'chat-message'; id: string; username: string; iv: string; ciphertext: string; timestamp: number }
  | {
      type: 'image';
      id: string;
      username: string;
      iv: string;
      ciphertext: string;
      duration: ImageDuration;
      timestamp: number;
    }
  | { type: 'image-viewed'; id: string }
  | { type: 'typing'; username: string }
  | { type: 'stop-typing'; username: string }
  | { type: 'screenshot-attempt'; username: string }
  | { type: 'room-ended'; reason: string }
  | { type: 'prune-messages'; beforeTimestamp: number }
  | { type: 'pong' }
  | { type: 'error'; message: string };

export const VALID_TIMERS: ReadonlySet<TimerOption> = new Set(['on-leave', '5m', '30m', '1h']);
export const VALID_IMAGE_DURATIONS: ReadonlySet<number> = new Set([3, 5, 10, 30]);
export const MAX_CIPHERTEXT_B64_LEN = 16_384; // ~12 KB encrypted text payload ceiling
export const MAX_IMAGE_CIPHERTEXT_LEN = 3_600_000; // ~2.7 MB encrypted image payload ceiling

export function randomHex(byteCount: number): string {
  const bytes = new Uint8Array(byteCount);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function randomInt(maxExclusive: number): number {
  if (maxExclusive <= 0) return 0;
  const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
  const buf = new Uint32Array(1);
  let val = 0;
  do {
    crypto.getRandomValues(buf);
    val = buf[0];
  } while (val >= limit);
  return val % maxExclusive;
}

export async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  const bytes = new Uint8Array(digest);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

const ADJECTIVES = [
  'silent', 'gray', 'frozen', 'hidden', 'faint', 'hollow', 'pale', 'dark', 'quiet',
  'misty', 'lone', 'faded', 'swift', 'sharp', 'cold', 'null', 'calm', 'deep',
  'empty', 'ghost', 'lost', 'blind', 'thin', 'vast', 'still', 'burnt', 'low',
  'blank', 'hazy', 'bare', 'slow', 'dim', 'dry', 'raw', 'soft', 'cool',
  'clear', 'dense', 'grim', 'icy', 'jade', 'lucid', 'muted', 'numb', 'opaque',
  'prime', 'rigid', 'sheer', 'taut', 'ultra', 'wiry', 'amber', 'ashen', 'azure',
  'dusky', 'ebony', 'ivory', 'onyx', 'pearl', 'velvet', 'static', 'cipher', 'lunar',
  'solar', 'crypt', 'bleak', 'stern', 'stark', 'matte', 'sable', 'slate', 'steel',
  'iron', 'smoke', 'vapor', 'frost', 'polar', 'sigma', 'delta', 'theta', 'omega',
] as const;

const NOUNS = [
  'fox', 'owl', 'lake', 'stone', 'crow', 'moth', 'pine', 'wolf', 'hawk', 'reef',
  'cave', 'fern', 'dusk', 'mist', 'void', 'echo', 'shade', 'drift', 'peak', 'vale',
  'glen', 'brook', 'cliff', 'ember', 'frost', 'ghost', 'haven', 'isle', 'knoll',
  'ledge', 'nexus', 'oasis', 'plume', 'quill', 'ridge', 'shoal', 'thorn', 'umbra',
  'veil', 'whirl', 'spark', 'cloud', 'river', 'storm', 'rain', 'dust', 'sand',
  'steel', 'glass', 'silk', 'iron', 'bone', 'leaf', 'root', 'bark', 'tide',
  'surf', 'shell', 'smoke', 'vapor', 'prism', 'orbit', 'comet', 'flint', 'agate',
  'birch', 'cedar', 'dune', 'forge', 'grove', 'heron', 'lark', 'maple', 'north',
  'pixel', 'raven', 'slate', 'trail', 'aspen', 'fjord', 'lotus', 'proxy', 'node',
] as const;

export function generateUsername(): string {
  const adj = ADJECTIVES[randomInt(ADJECTIVES.length)];
  const noun = NOUNS[randomInt(NOUNS.length)];
  const num = 100 + randomInt(900);
  return `${adj}-${noun}-${num}`;
}
