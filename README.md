# GhostTalk

**A private room for two. Nothing stays.**

- **v2 (Current — E2EE + Cloudflare Edge):** https://ghosttalk.kartikk.workers.dev
- **v1 (Legacy — Node.js / Socket.IO):** https://ghost-talk-dxlx.onrender.com/ (source preserved on the [`v1`](../../tree/v1) branch)

---

## Philosophy

GhostTalk is an ephemeral, end-to-end encrypted 1-on-1 chat designed so conversations leave no trace:

- **No accounts, no emails, no phone numbers.** Random temporary usernames (`adjective-noun-number`) are generated per room session.
- **Zero message & media storage.** Messages and view-once images are encrypted in the browser and relayed only to an active peer—never stored in a database, bucket, or disk.
- **Strictly two participants.** Once a second user joins, the room locks (`locked = true`) and rejects any further connections.
- **Self-destructing by design.** Rooms, session tokens, and state are purged when either participant ends the room, both leave, or 2 hours pass without activity.

---

## How It Works

### 1. Architecture Overview

```
Browser A                               Cloudflare Edge                               Browser B
    |                                          |                                          |
    |--- POST /api/rooms --------------------> | Worker -> RoomDO (/init)                 |
    |<-- { code, username, memberToken } ------|                                          |
    |                                          |                                          |
    |--- POST /api/session (register) -------> | Worker -> SessionDO (10m RAM TTL)        |
    |                                          |                                          |
    |                                          | <---- POST /api/session (lookup) --------|
    |                                          | <---- POST /api/rooms/join --------------|
    |                                          | ----- { code, username, memberToken } -->|
    |                                          |                                          |
    |<== WSS /api/ws?code=... ===============> | RoomDO (WebSocket Hibernation) <========>|
    |    auth (memberToken)                    |                                          |
    |    key-exchange (ECDH P-256 JWK) <-----> | blind relay                              |
    |    chat-message (AES-GCM ciphertext) <-> | blind relay (not stored)                 |
    |    image (AES-GCM ciphertext) ---------> | relay if peer online, else discard       |
```

- **Static Edge Assets (`public/`):** HTML, CSS, JavaScript, and PWA files are served directly from Cloudflare's edge network with strict security headers (`public/_headers`).
- **Worker Router (`src/index.ts`):** Enforces same-origin checks, per-IP rate limiting (25 req/min), 8 KB JSON payload caps, and routes `/api/*` and WebSocket upgrades to Durable Objects.
- **Room Coordinator (`src/room-do.ts`):** One `RoomDO` Durable Object per active room manages membership, 2-person locks, password verification, WebSocket Hibernation connections, 10-second reconnect grace periods, message auto-destruct ticks, and 2-hour idle cleanup via Durable Object `alarm()`.
- **Burner Session Registry (`src/session-do.ts`):** Holds 64-hex-character Session ID mappings strictly in volatile memory with a 10-minute TTL and automatic invalidation when a room ends.

---

### 2. Room Codes, Passwords & Burner Session IDs

#### 4-Word Room Codes (`src/words.ts`)
Rooms use four hyphenated lowercase words (`word-word-word-word`) drawn uniformly using `crypto.getRandomValues` from a curated list of 955 short words (`WORD_LIST`).

#### Password Protection (Zero-Knowledge Server Verification)
When a room password is set:
1. The browser derives `SHA-256("ghosttalk-auth-v2:" + password)` before calling `/api/rooms` or `/api/rooms/join`—the raw password never leaves the device.
2. `RoomDO` generates a random 16-byte `passwordSalt` and stores `SHA-256(passwordSalt + ":" + verifier)` for constant-time comparison.
3. After **5 failed password attempts**, `RoomDO` locks `/join` on that room for **60 seconds** (`HTTP 429`).

#### 64-Char Session ID (`public/js/create.js`, `public/js/join.js`)
As an alternative to typing the 4-word code or scanning the locally generated QR code (`public/js/qr.js`, zero external API calls):
- The room creator receives a random 64-hex-character Session ID (`256-bit` entropy) registered in `SessionDO`.
- It automatically expires and rotates every **10 minutes**, can be rotated manually at any time, and is wiped immediately when the room ends.
- A peer can paste that Session ID in **Join Room → Session ID** to resolve and connect to the room.

---

### 3. End-to-End Encryption (`public/js/app.js`, `public/js/chat.js`)

All chat text and images are encrypted inside the browser using the Web Crypto API before leaving over WebSockets:

1. **Key Agreement:** Each peer generates an ephemeral `ECDH (P-256)` keypair in memory and exchanges public JWKs (`key-exchange`).
2. **Key Derivation (`HKDF-SHA-256`):** The 256-bit ECDH shared secret is combined with an optional room-password PSK (`SHA-256("ghosttalk-e2ee-v2:" + roomCode + ":" + password)`) and derived into an `AES-GCM 256` key using `ghosttalk-v2:<roomCode>` as salt. Mixing the room password into HKDF prevents relay MITM attacks on password-protected rooms.
3. **Safety Fingerprint:** Both clients compute a deterministic 4-hex fingerprint (`E2EE · XXXX`) from the sorted public keys so peers can verify key integrity out-of-band.
4. **Authenticated Payloads & Replay Defense:** Every message uses a fresh 96-bit random IV and binds `roomCode | type | id` as AES-GCM Additional Authenticated Data (AAD). Encrypted chat payloads include `{ t, u, ts }` so receivers verify sender identity and reject duplicate message IDs.

---

### 4. View-Once Images (`public/js/image.js`)

Images are never written to any server, bucket, or CDN:

1. **Metadata Stripping & Compression:** Selected images are decoded onto an offscreen `<canvas>` (automatically stripping EXIF/GPS camera metadata), scaled to max `1920px`, and compressed to JPEG (≤ 1.8 MB).
2. **Sender Timer:** Before sending, the sender chooses a self-destruct view timer (`3s`, `5s`, `10s`, or `30s`).
3. **In-Memory Relay Only:** The encrypted image bytes are sent over WebSocket. `RoomDO` forwards the frame **only if the peer is currently connected**—otherwise it immediately discards it.
4. **Canvas Reveal & Wipe:** The recipient taps the redacted `VIEW ONCE` card to decrypt and draw the image onto a `<canvas>` (the temporary `Blob` URL is revoked immediately after draw). When the wall-clock deadline expires or the modal is closed, the canvas pixel buffer and byte array are zeroed out and `image-viewed` notifies the sender (`// viewed ✓`).

---

### 5. Privacy, Anti-Screenshot & PWA

- **Privacy Shield (`public/js/chat.js`, `public/css/style.css`):** Switching tabs (`visibilitychange`), losing window focus (`window.blur`, e.g. snipping tools), `beforeprint`, or pressing screenshot/print shortcuts (`PrintScreen`, `Cmd/Ctrl+Shift+3/4/5/S`, `Cmd/Ctrl+P/S`) immediately replaces the screen with a solid `#080808` blackout shield, hides message/input elements, closes any open view-once image, clears the clipboard where permitted, and notifies the peer (`// <username> attempted a screenshot`).
- **Print & Copy Blocking:** `@media print` hides the page completely; context menus, text selection, dragging, and copying outside the composer are blocked. *(Note: web browsers cannot technically block OS-level hardware screenshot buttons or external cameras.)*
- **PWA (`public/manifest.json`, `public/sw.js`):** Installable as a standalone app on mobile and desktop with offline fallback (`public/offline.html`) and custom `404` / `500` Ghost Protocol error pages.

---

## Project Structure

```
ghosttalk/
├── wrangler.toml              # Worker, static assets, 404 handling & Durable Object bindings
├── package.json
├── tsconfig.json
├── src/
│   ├── index.ts               # Worker router, origin/size/rate guards, 404/500 fallback
│   ├── room-do.ts             # RoomDO: WebSocket Hibernation, auth tokens, lockout, relay, alarms
│   ├── session-do.ts          # SessionDO: 64-char burner session IDs (10m RAM TTL)
│   ├── protocol.ts            # Shared message types, crypto & username helpers
│   └── words.ts               # Curated 4-word code generator
└── public/                    # Edge-cached static frontend & PWA
    ├── index.html             # Minimal landing page
    ├── create.html            # Room creation, code/QR/session ID sharing
    ├── join.html              # Join via 4-word code or 64-char session ID
    ├── chat.html              # Ghost Protocol log-style E2EE chat interface
    ├── 404.html               # 404 error page
    ├── 500.html               # 500 error page
    ├── offline.html           # PWA offline page
    ├── _headers               # CSP, X-Frame-Options, Referrer-Policy & Permissions-Policy
    ├── manifest.json          # PWA manifest
    ├── sw.js                  # Service Worker
    ├── css/style.css          # Ghost Protocol terminal design system
    ├── icons/                 # SVG & PNG app icons
    └── js/
        ├── app.js             # GhostSocket, GhostCrypto (ECDH+HKDF+AES-GCM), auth & utils
        ├── qr.js              # Offline canvas QR generator
        ├── create.js          # Room creation & 10m Session ID rotation
        ├── join.js            # 4-word & Session ID join logic
        ├── image.js           # EXIF-stripped view-once image compress/encrypt/canvas viewer
        └── chat.js            # E2EE chat, replay check, privacy shield & anti-screenshot
```

---

## WebSocket Protocol

### Client → Server
| `type` | Payload | Description |
|---|---|---|
| `auth` | `{ memberToken }` | Authenticate socket to creator/joiner slot |
| `key-exchange` | `{ publicKey }` | Relay validated `ECDH P-256` public JWK |
| `chat-message` | `{ id, iv, ciphertext }` | Relay AES-GCM encrypted message |
| `image` | `{ id, iv, ciphertext, duration }` | Relay encrypted view-once image (`3 \| 5 \| 10 \| 30`s) |
| `image-viewed` | `{ id }` | Notify sender that view-once image was opened & wiped |
| `typing` / `stop-typing` | `{}` | Typing indicator state |
| `screenshot-attempt` | `{}` | Alert peer of screenshot/print shortcut attempt |
| `leave-room` | `{}` | Exit room immediately and notify peer |
| `end-room` | `{}` | Terminate room for both peers and purge state |
| `ping` | `{}` | Keepalive heartbeat |

### Server → Client
`room-joined`, `peer-joined`, `peer-reconnected`, `peer-left`, `key-exchange`, `chat-message`, `image`, `image-viewed`, `typing`, `stop-typing`, `screenshot-attempt`, `prune-messages`, `room-ended`, `pong`, `error`.

---

## License

MIT
