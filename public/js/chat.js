// ── Chat Room Logic (Ghost Protocol + Hardened E2EE) ──────────────────────

(function () {
  const roomCode = sessionStorage.getItem('ghosttalk_room');
  const username = sessionStorage.getItem('ghosttalk_username');
  const memberToken = sessionStorage.getItem('ghosttalk_token');
  const roomPsk = sessionStorage.getItem('ghosttalk_psk') || null;

  if (!roomCode || !username || !memberToken) {
    window.location.href = '/';
    return;
  }

  const headerCode = document.getElementById('header-code');
  const headerUsername = document.getElementById('header-username');
  const e2eeBadge = document.getElementById('e2ee-badge');
  const statusDot = document.getElementById('status-dot');
  const statusText = document.getElementById('status-text');
  const messagesDiv = document.getElementById('messages');
  const typingIndicator = document.getElementById('typing-indicator');
  const chatInput = document.getElementById('chat-input');
  const charCount = document.getElementById('char-count');
  const btnSend = document.getElementById('btn-send');
  const btnLeave = document.getElementById('btn-leave');
  const btnEnd = document.getElementById('btn-end');
  const blurOverlay = document.getElementById('blur-overlay');

  headerCode.textContent = roomCode;
  headerUsername.textContent = username;

  headerCode.addEventListener('click', async () => {
    await copyToClipboard(roomCode);
    showToast('// code copied');
  });

  const socket = new GhostSocket(roomCode, memberToken);
  const cryptoMgr = new GhostCrypto();
  const seenIds = new Set();

  let peerUsername = null;
  let lastMessageAuthor = null;
  let isTyping = false;
  let typingTimeout = null;
  let keyPairReady = false;

  async function ensureKeysAndExchange() {
    if (!keyPairReady) {
      await cryptoMgr.init();
      keyPairReady = true;
    }
    socket.emit('key-exchange', { publicKey: cryptoMgr.publicJwk });
  }

  function setPeerOnline(name) {
    statusDot.className = 'status-dot online';
    statusText.textContent = name;
  }

  function setPeerWaiting(text) {
    statusDot.className = 'status-dot waiting';
    statusText.textContent = text;
  }

  function addSystemMessage(text) {
    lastMessageAuthor = null;
    const div = document.createElement('div');
    div.className = 'system-message';
    div.textContent = `// ${text}`;
    messagesDiv.appendChild(div);
    messagesDiv.scrollTop = messagesDiv.scrollHeight;
  }

  function appendMessageBlock(author, timestamp, isSelf, contentEl) {
    const consecutive = lastMessageAuthor === author;
    lastMessageAuthor = author;

    const div = document.createElement('div');
    div.className = `message ${isSelf ? 'self' : 'peer'}${consecutive ? ' consecutive' : ''}`;
    div.dataset.timestamp = String(timestamp);

    const header = document.createElement('div');
    header.className = 'message-header';

    const timeEl = document.createElement('span');
    timeEl.className = 'message-time';
    timeEl.textContent = formatTime(timestamp);

    const authorEl = document.createElement('span');
    authorEl.className = 'message-author';
    authorEl.textContent = author;

    header.appendChild(timeEl);
    header.appendChild(authorEl);

    div.appendChild(header);
    div.appendChild(contentEl);
    messagesDiv.appendChild(div);
    messagesDiv.scrollTop = messagesDiv.scrollHeight;
  }

  window.appendSentImageCard = function (id, duration) {
    const card = document.createElement('div');
    card.className = 'image-card sent';
    card.dataset.imageId = id;

    const title = document.createElement('div');
    title.className = 'image-card-title';
    title.textContent = `VIEW ONCE // ${duration}s`;

    const sub = document.createElement('div');
    sub.className = 'image-card-sub';
    sub.textContent = '// sent';

    card.appendChild(title);
    card.appendChild(sub);
    appendMessageBlock(username, Date.now(), true, card);
  };

  socket.on('room-joined', async (data) => {
    peerUsername = data.peerUsername;
    if (data.peerConnected && peerUsername) {
      setPeerOnline(peerUsername);
      await ensureKeysAndExchange();
    } else {
      setPeerWaiting('waiting...');
    }
  });

  socket.on('peer-joined', async (data) => {
    peerUsername = data.peerUsername;
    setPeerOnline(peerUsername);
    addSystemMessage(`${peerUsername} joined`);
    await ensureKeysAndExchange();
  });

  socket.on('peer-reconnected', async (data) => {
    peerUsername = data.peerUsername;
    setPeerOnline(peerUsername);
    await ensureKeysAndExchange();
  });

  socket.on('peer-left', (data) => {
    addSystemMessage(`${data.username} left`);
    setPeerWaiting('peer left');
    peerUsername = null;
    cryptoMgr.sharedKey = null;
    cryptoMgr.fingerprint = null;
    e2eeBadge.textContent = 'E2EE';
    e2eeBadge.classList.remove('locked');
  });

  socket.on('key-exchange', async (data) => {
    try {
      if (!keyPairReady) await cryptoMgr.init();
      keyPairReady = true;
      const fp = await cryptoMgr.deriveSharedKey(data.publicKey, roomCode, roomPsk);
      e2eeBadge.textContent = `E2EE · ${fp}`;
      e2eeBadge.classList.add('locked');
    } catch {
      showToast('// key exchange failed');
    }
  });

  socket.on('chat-message', async (msg) => {
    if (!msg.id || seenIds.has(msg.id)) return;
    seenIds.add(msg.id);

    try {
      const aad = `${roomCode}|msg|${msg.id}`;
      const payload = await cryptoMgr.decryptJson(msg.iv, msg.ciphertext, aad);
      if (!payload || typeof payload.t !== 'string' || payload.u !== msg.username) {
        addSystemMessage('rejected tampered message');
        return;
      }
      const isSelf = msg.username === username;
      const textEl = document.createElement('div');
      textEl.className = 'message-text';
      textEl.textContent = payload.t;
      appendMessageBlock(msg.username, msg.timestamp, isSelf, textEl);
    } catch {
      addSystemMessage('undecryptable frame');
    }
  });

  socket.on('image', async (msg) => {
    if (!msg.id || seenIds.has(msg.id)) return;
    seenIds.add(msg.id);
    if (typeof window.createPeerImageCard !== 'function') return;
    const card = await window.createPeerImageCard(msg, cryptoMgr, roomCode);
    appendMessageBlock(msg.username, msg.timestamp, false, card);
  });

  socket.on('image-viewed', (msg) => {
    if (typeof window.markImageViewed === 'function') {
      window.markImageViewed(msg.id);
    }
  });

  socket.on('typing', () => {
    typingIndicator.textContent = '// typing...';
    typingIndicator.classList.add('active');
  });

  socket.on('stop-typing', () => {
    typingIndicator.classList.remove('active');
  });

  socket.on('screenshot-attempt', (data) => {
    addSystemMessage(`${data.username} attempted a screenshot`);
  });

  socket.on('prune-messages', (data) => {
    const cutoff = data.beforeTimestamp;
    let removed = 0;
    messagesDiv.querySelectorAll('.message[data-timestamp]').forEach((el) => {
      const ts = Number(el.dataset.timestamp);
      if (ts && ts < cutoff) {
        el.remove();
        removed += 1;
      }
    });
    if (removed > 0) addSystemMessage(`wiped ${removed} expired`);
  });

  socket.on('room-ended', (data) => {
    sessionStorage.clear();
    addSystemMessage(data.reason || 'ended.');
    setTimeout(() => {
      window.location.href = '/';
    }, 1200);
  });

  socket.on('error', (data) => {
    showToast(`// ${data.message}`);
  });

  socket.on('_close', () => {
    if (!socket.closedByUser) setPeerWaiting('reconnecting...');
  });

  async function sendMessage() {
    const text = chatInput.value.trim();
    if (!text || text.length > 1000) return;

    if (!cryptoMgr.isReady()) {
      showToast('// wait for peer e2ee');
      return;
    }

    try {
      const id = Date.now().toString(36) + '-' + generateHexId(4);
      const aad = `${roomCode}|msg|${id}`;
      const { iv, ciphertext } = await cryptoMgr.encryptJson(
        { t: text, u: username, ts: Date.now() },
        aad
      );
      const ok = socket.emit('chat-message', { id, iv, ciphertext });
      if (!ok) {
        showToast('// disconnected');
        return;
      }
      chatInput.value = '';
      updateCharCount();
      chatInput.style.height = 'auto';

      if (isTyping) {
        socket.emit('stop-typing');
        isTyping = false;
      }
    } catch (err) {
      showToast(`// ${err.message}`);
    }
  }

  btnSend.addEventListener('click', sendMessage);
  chatInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });

  chatInput.addEventListener('input', () => {
    updateCharCount();
    chatInput.style.height = 'auto';
    chatInput.style.height = Math.min(chatInput.scrollHeight, 120) + 'px';

    if (!isTyping) {
      isTyping = true;
      socket.emit('typing');
    }
    clearTimeout(typingTimeout);
    typingTimeout = setTimeout(() => {
      isTyping = false;
      socket.emit('stop-typing');
    }, 1500);
  });

  function updateCharCount() {
    const len = chatInput.value.length;
    if (len > 0) {
      charCount.textContent = `${len}/1000`;
      charCount.className = 'char-count';
      if (len > 900) charCount.classList.add('danger');
      else if (len > 700) charCount.classList.add('warning');
    } else {
      charCount.textContent = '';
    }
  }

  btnLeave.addEventListener('click', () => {
    if (confirm('Leave channel?')) {
      socket.emit('leave-room');
      setTimeout(() => {
        socket.close();
        sessionStorage.clear();
        window.location.href = '/';
      }, 60);
    }
  });

  btnEnd.addEventListener('click', () => {
    if (confirm('End room and wipe for both?')) {
      socket.emit('end-room');
    }
  });

  // Privacy & Anti-Screenshot Controls
  let lastScreenshotAlert = 0;

  function activatePrivacyShield() {
    document.body.classList.add('privacy-shield');
    blurOverlay.classList.add('active');
    if (typeof window.forceCloseViewOnceImage === 'function') {
      window.forceCloseViewOnceImage();
    }
  }

  function deactivatePrivacyShield() {
    document.body.classList.remove('privacy-shield');
    blurOverlay.classList.remove('active');
  }

  function handleScreenshotAttempt() {
    activatePrivacyShield();
    showToast('// screenshots disabled');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText('').catch(() => {});
    }
    const now = Date.now();
    if (now - lastScreenshotAlert > 3000) {
      lastScreenshotAlert = now;
      socket.emit('screenshot-attempt');
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) activatePrivacyShield();
    else deactivatePrivacyShield();
  });

  window.addEventListener('blur', activatePrivacyShield);
  window.addEventListener('focus', deactivatePrivacyShield);
  window.addEventListener('beforeprint', handleScreenshotAttempt);

  blurOverlay.addEventListener('click', deactivatePrivacyShield);

  document.addEventListener('keyup', (e) => {
    if (e.key === 'PrintScreen') handleScreenshotAttempt();
  });

  document.addEventListener('keydown', (e) => {
    const k = (e.key || '').toLowerCase();
    if (
      e.key === 'PrintScreen' ||
      ((e.metaKey || e.ctrlKey) && e.shiftKey && (k === '3' || k === '4' || k === '5' || k === 's'))
    ) {
      e.preventDefault();
      handleScreenshotAttempt();
    } else if ((e.metaKey || e.ctrlKey) && (k === 'p' || k === 's')) {
      e.preventDefault();
      handleScreenshotAttempt();
    }
  });

  document.addEventListener('copy', (e) => {
    if (e.target !== chatInput) {
      e.preventDefault();
      showToast('// copy disabled');
    }
  });

  document.addEventListener('dragstart', (e) => e.preventDefault());

  messagesDiv.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    showToast('// disabled');
  });

  addSystemMessage('e2ee · zero storage');
  if (typeof window.initImageSupport === 'function') {
    window.initImageSupport(socket, cryptoMgr, roomCode);
  }
  cryptoMgr.init().then(() => {
    keyPairReady = true;
    socket.connect();
  });
})();
