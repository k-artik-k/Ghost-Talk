# GhostTalk v2

**A private room for two. Nothing stays.**

GhostTalk v2 is an ephemeral, end-to-end encrypted 1-on-1 chat platform running on **Cloudflare Workers + Durable Objects**. No accounts, no emails, no phone numbers, no databases, and no stored media.

> Legacy Node.js / Socket.IO v1 is preserved on the `v1` git branch.

---

## What's New in v2

- **Cloudflare Workers + Durable Objects** — Global edge static serving + native WebSocket Durable Object rooms (`*.workers.dev`).
- **True End-to-End Encryption (ECDH P-256 + AES-GCM 256)** — Keys are derived in your browser via Web Crypto API. The server only relays ciphertext.
- **View-Once Images (Never Stored)** — Images have EXIF/GPS metadata stripped via canvas, are compressed client-side, encrypted E2EE, relayed in memory only if your peer is online, rendered on `<canvas>` for your chosen timer (`3s` / `5s` / `10s` / `30s`), and wiped immediately.
- **4-Word Room Codes** — Memorable `word-word-word-word` codes from a curated ~1,000-word list ($10^{12}$ combinations).
- **64-Char Burner Session IDs** — A temporary 64-hex-character join token (`10m` TTL, auto-rotates, destroyed when the room ends) as an alternative to room codes and local QR scanning.
- **Ghost Protocol Aesthetic** — Terminal / classified log UI (`JetBrains Mono`, zero message bubbles, `#080808` void + `#00FF9D` accents).
- **Installable PWA** — `manifest.json` and Service Worker (`sw.js`) for standalone mobile/desktop app install.

---

## Development & Deployment

### Prerequisites
- Node.js 18+
- A Cloudflare account (free tier supports Workers + Assets + Durable Objects SQLite migrations)

### Run Locally
```bash
npm install
npm run dev
```
Open `http://localhost:8787`.

### Typecheck
```bash
npm run build
```

### Deploy to Cloudflare Workers (`ghosttalk.workers.dev`)
```bash
npx wrangler login
npm run deploy
```

---

## Project Structure

```
ghosttalk/
├── wrangler.toml              # Cloudflare Worker, static assets & Durable Object config
├── package.json
├── tsconfig.json
├── src/
│   ├── index.ts               # Worker router, security headers, origin checks, rate limiting
│   ├── room-do.ts             # RoomDO: WebSocket hibernation hub, 2-peer lock, grace timer
│   ├── session-do.ts          # SessionDO: 64-char burner session IDs (10m RAM TTL)
│   ├── protocol.ts            # Shared message types, crypto/random helpers
│   └── words.ts               # Curated 4-word code generator
└── public/                    # Static frontend + PWA
    ├── index.html
    ├── create.html
    ├── join.html
    ├── chat.html
    ├── manifest.json
    ├── sw.js
    ├── css/style.css
    ├── icons/
    └── js/
        ├── app.js             # GhostSocket, GhostCrypto (ECDH + AES-GCM), PWA & utils
        ├── qr.js              # Offline local QR generator (zero external requests)
        ├── create.js
        ├── join.js
        ├── image.js           # EXIF-stripped view-once image compress/encrypt/canvas viewer
        └── chat.js
```

---

## Security Architecture

- **Zero plaintext on wire:** All text messages and view-once images are encrypted with `AES-GCM 256` in browser memory before WebSocket transmission.
- **Zero media storage:** Images are relayed directly to a connected peer and immediately discarded; if the peer is offline, the image is dropped.
- **256-bit `memberToken` auth:** Room slots are bound to 64-char random tokens issued during `/api/rooms` or `/api/rooms/join`, preventing room-lock bypass on reconnect.
- **Salted password hashing:** Optional room passwords are salted and hashed with SHA-256 and verified in constant time.
- **Hardened HTTP headers:** Strict CSP, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, same-origin API/WebSocket enforcement, and IP rate limiting.
- **Local QR generation:** QR codes are rendered entirely offline in `public/js/qr.js` so room links never leak to external APIs.
