// ── Shared Utilities, WebSocket Manager, Web Crypto E2EE & PWA ──────────

(function () {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
  }

  let deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    const wrap = document.getElementById('install-wrap');
    const btn = document.getElementById('btn-install');
    if (wrap && btn) {
      wrap.classList.add('visible');
      btn.addEventListener('click', async () => {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        await deferredPrompt.userChoice;
        deferredPrompt = null;
        wrap.classList.remove('visible');
      }, { once: true });
    }
  });
})();

function generateHexId(byteLength = 32) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

async function sha256HexClient(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  const bytes = new Uint8Array(buf);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

// Raw room passwords never leave the browser
async function deriveAuthVerifier(password) {
  if (!password) return null;
  return sha256HexClient(`ghosttalk-auth-v2:${password}`);
}

async function deriveRoomPsk(roomCode, password) {
  if (!password) return null;
  return sha256HexClient(`ghosttalk-e2ee-v2:${roomCode}:${password}`);
}

function formatTime(timestamp) {
  const d = new Date(timestamp);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `[${hh}:${mm}]`;
}

async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    return true;
  }
}

function showToast(message, duration = 2600) {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'toast-container';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(-6px)';
    toast.style.transition = 'all 0.2s ease';
    setTimeout(() => toast.remove(), 220);
  }, duration);
}

async function apiPost(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

// ── Native WebSocket Wrapper ────────────────────────────────────────────────
class GhostSocket {
  constructor(roomCode, memberToken) {
    this.roomCode = roomCode;
    this.memberToken = memberToken;
    this.ws = null;
    this.handlers = new Map();
    this.closedByUser = false;
    this.attempts = 0;
    this.pingTimer = null;
    this.reconnectTimer = null;
  }

  on(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, []);
    this.handlers.get(type).push(fn);
  }

  _dispatch(type, payload) {
    const list = this.handlers.get(type);
    if (!list) return;
    for (const fn of list) fn(payload);
  }

  connect() {
    if (this.closedByUser) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${location.host}/api/ws?code=${encodeURIComponent(this.roomCode)}`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.addEventListener('open', () => {
      this.attempts = 0;
      this.send({ type: 'auth', memberToken: this.memberToken });
      this._startPing();
      this._dispatch('_open', {});
    });

    ws.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg && msg.type) {
          this._dispatch(msg.type, msg);
        }
      } catch {
        // Ignore malformed frames
      }
    });

    ws.addEventListener('close', (event) => {
      this._stopPing();
      this._dispatch('_close', event);
      if (!this.closedByUser && event.code !== 1000 && event.code !== 1008 && this.attempts < 6) {
        const delay = Math.min(1000 * Math.pow(2, this.attempts), 10000);
        this.attempts += 1;
        this.reconnectTimer = setTimeout(() => this.connect(), delay);
      }
    });

    ws.addEventListener('error', () => {
      this._dispatch('_error', {});
    });
  }

  send(obj) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(obj));
      return true;
    }
    return false;
  }

  emit(type, data = {}) {
    return this.send({ type, ...data });
  }

  _startPing() {
    this._stopPing();
    this.pingTimer = setInterval(() => {
      this.send({ type: 'ping' });
    }, 25000);
  }

  _stopPing() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  close() {
    this.closedByUser = true;
    this._stopPing();
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.ws) {
      try {
        this.ws.close(1000, 'Client disconnect');
      } catch {
        // Ignore
      }
    }
  }
}

// ── End-to-End Encryption (ECDH P-256 + HKDF + AES-GCM 256) ─────────────────
class GhostCrypto {
  constructor() {
    this.keyPair = null;
    this.publicJwk = null;
    this.sharedKey = null;
    this.fingerprint = null;
  }

  async init() {
    this.keyPair = await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveBits']
    );
    this.publicJwk = await crypto.subtle.exportKey('jwk', this.keyPair.publicKey);
    return this.publicJwk;
  }

  async deriveSharedKey(peerJwk, roomCode, pskHex = null) {
    if (!this.keyPair) await this.init();
    const peerPub = await crypto.subtle.importKey(
      'jwk',
      peerJwk,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      []
    );
    const ecdhBits = await crypto.subtle.deriveBits(
      { name: 'ECDH', public: peerPub },
      this.keyPair.privateKey,
      256
    );

    // Combine ECDH shared secret with optional room-password PSK
    const ecdhArr = new Uint8Array(ecdhBits);
    const pskArr = pskHex ? new TextEncoder().encode(pskHex) : new Uint8Array(0);
    const ikmBytes = new Uint8Array(ecdhArr.length + pskArr.length);
    ikmBytes.set(ecdhArr, 0);
    ikmBytes.set(pskArr, ecdhArr.length);

    const ikmKey = await crypto.subtle.importKey('raw', ikmBytes, 'HKDF', false, ['deriveKey']);
    this.sharedKey = await crypto.subtle.deriveKey(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: new TextEncoder().encode(`ghosttalk-v2:${roomCode}`),
        info: new TextEncoder().encode('aes-gcm-256'),
      },
      ikmKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );

    // Derive deterministic 4-hex safety fingerprint from sorted public keys
    const a = `${this.publicJwk.x}.${this.publicJwk.y}`;
    const b = `${peerJwk.x}.${peerJwk.y}`;
    const pairStr = a < b ? `${a}|${b}` : `${b}|${a}`;
    const fpHex = await sha256HexClient(`${roomCode}|${pairStr}`);
    this.fingerprint = fpHex.slice(0, 4).toUpperCase();
    return this.fingerprint;
  }

  isReady() {
    return this.sharedKey !== null;
  }

  async encryptBytes(plainBytes, aadText = '') {
    if (!this.sharedKey) throw new Error('E2EE key not established');
    const iv = new Uint8Array(12);
    crypto.getRandomValues(iv);
    const algo = { name: 'AES-GCM', iv };
    if (aadText) algo.additionalData = new TextEncoder().encode(aadText);
    const cipherBuf = await crypto.subtle.encrypt(algo, this.sharedKey, plainBytes);
    return {
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(cipherBuf)),
    };
  }

  async decryptBytes(ivB64, ctB64, aadText = '') {
    if (!this.sharedKey) throw new Error('E2EE key not established');
    const iv = base64ToBytes(ivB64);
    const ct = base64ToBytes(ctB64);
    const algo = { name: 'AES-GCM', iv };
    if (aadText) algo.additionalData = new TextEncoder().encode(aadText);
    const plainBuf = await crypto.subtle.decrypt(algo, this.sharedKey, ct);
    return new Uint8Array(plainBuf);
  }

  async encryptJson(obj, aadText = '') {
    const bytes = new TextEncoder().encode(JSON.stringify(obj));
    return this.encryptBytes(bytes, aadText);
  }

  async decryptJson(ivB64, ctB64, aadText = '') {
    const plain = await this.decryptBytes(ivB64, ctB64, aadText);
    return JSON.parse(new TextDecoder().decode(plain));
  }
}

function bytesToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(b64) {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}
