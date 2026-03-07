// ── Chat Room Logic ───────────────────────────────────────────────────────

(function () {
  // ── Session Check ──
  const roomCode = sessionStorage.getItem('ghosttalk_room');
  const username = sessionStorage.getItem('ghosttalk_username');
  const role = sessionStorage.getItem('ghosttalk_role');

  if (!roomCode || !username) {
    window.location.href = '/';
    return;
  }

  // ── Socket Connection ──
  const socket = io();

  // ── DOM Elements ──
  const headerCode = document.getElementById('header-code');
  const headerUsername = document.getElementById('header-username');
  const statusDot = document.getElementById('status-dot');
  const statusText = document.getElementById('status-text');
  const messagesDiv = document.getElementById('messages');
  const typingIndicator = document.getElementById('typing-indicator');
  const typingText = document.getElementById('typing-text');
  const chatInput = document.getElementById('chat-input');
  const charCount = document.getElementById('char-count');
  const btnSend = document.getElementById('btn-send');
  const btnLeave = document.getElementById('btn-leave');
  const btnEnd = document.getElementById('btn-end');
  const blurOverlay = document.getElementById('blur-overlay');

  let peerUsername = null;
  let typingTimeout = null;
  let isTyping = false;

  // ── Initialize ──
  headerCode.textContent = roomCode;
  headerUsername.textContent = username;

  // Socket events — rejoin happens in the 'connect' handler below

  // ── Socket Events ──

  socket.on('room-joined', (data) => {
    peerUsername = data.peerUsername;
    if (peerUsername) {
      setPeerOnline(peerUsername);
    }
  });

  socket.on('peer-joined', (data) => {
    peerUsername = data.peerUsername;
    setPeerOnline(peerUsername);
    addSystemMessage(`${peerUsername} joined the room`);
  });

  // Silent reconnection — update status without system message
  socket.on('peer-reconnected', (data) => {
    peerUsername = data.peerUsername;
    setPeerOnline(peerUsername);
  });

  socket.on('peer-left', (data) => {
    addSystemMessage(`${data.username} left the room`);
    statusDot.className = 'status-dot waiting';
    statusText.textContent = `${data.username} disconnected`;
    peerUsername = null;
  });

  socket.on('chat-message', (msg) => {
    const isSelf = msg.username === username;
    addMessage(msg, isSelf);
  });

  socket.on('typing', (data) => {
    typingText.textContent = `${data.username} is typing…`;
    typingIndicator.classList.add('active');
  });

  socket.on('stop-typing', () => {
    typingIndicator.classList.remove('active');
  });

  socket.on('room-ended', (data) => {
    sessionStorage.clear();
    addSystemMessage(data.reason || 'Room has been ended.');
    setTimeout(() => {
      window.location.href = '/';
    }, 1500);
  });

  socket.on('messages-cleared', (data) => {
    // Re-render remaining messages
    messagesDiv.innerHTML = '';
    data.remaining.forEach((msg) => {
      const isSelf = msg.username === username;
      addMessage(msg, isSelf);
    });
    addSystemMessage('Old messages have been auto-deleted');
  });

  socket.on('error-msg', (data) => {
    showToast(data.message);
  });

  socket.on('disconnect', () => {
    statusDot.className = 'status-dot waiting';
    statusText.textContent = 'Reconnecting…';
  });

  socket.on('connect', () => {
    // Join/rejoin the room on every (re)connection — fires exactly once per connection
    socket.emit('rejoin-room', { code: roomCode, username });
  });

  // ── Helper: Set peer online ──
  function setPeerOnline(name) {
    statusDot.className = 'status-dot online';
    statusText.textContent = `${name} is in the room`;
  }

  // ── Add Message to DOM ──
  function addMessage(msg, isSelf) {
    const div = document.createElement('div');
    div.className = `message ${isSelf ? 'self' : 'peer'}`;

    const usernameEl = document.createElement('div');
    usernameEl.className = 'message-username';
    usernameEl.textContent = msg.username;

    const bubble = document.createElement('div');
    bubble.className = 'message-bubble';
    bubble.textContent = msg.text;

    const time = document.createElement('div');
    time.className = 'message-time';
    time.textContent = formatTime(msg.timestamp);

    div.appendChild(usernameEl);
    div.appendChild(bubble);
    div.appendChild(time);
    messagesDiv.appendChild(div);

    // Auto-scroll
    messagesDiv.scrollTop = messagesDiv.scrollHeight;
  }

  // ── Add System Message ──
  function addSystemMessage(text) {
    const div = document.createElement('div');
    div.className = 'system-message';
    div.textContent = text;
    messagesDiv.appendChild(div);
    messagesDiv.scrollTop = messagesDiv.scrollHeight;
  }

  // ── Send Message ──
  function sendMessage() {
    const text = chatInput.value.trim();
    if (!text || text.length > 1000) return;

    socket.emit('chat-message', { text });
    chatInput.value = '';
    updateCharCount();

    // Stop typing
    if (isTyping) {
      socket.emit('stop-typing');
      isTyping = false;
    }

    // Reset textarea height
    chatInput.style.height = 'auto';
  }

  btnSend.addEventListener('click', sendMessage);

  chatInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });

  // ── Typing Indicator ──
  chatInput.addEventListener('input', () => {
    updateCharCount();
    autoResizeTextarea();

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

  // ── Character Count ──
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

  // ── Auto-resize textarea ──
  function autoResizeTextarea() {
    chatInput.style.height = 'auto';
    chatInput.style.height = Math.min(chatInput.scrollHeight, 120) + 'px';
  }

  // ── Leave Room ──
  btnLeave.addEventListener('click', () => {
    if (confirm('Leave this room? Your session will end.')) {
      socket.disconnect();
      sessionStorage.clear();
      window.location.href = '/';
    }
  });

  // ── End Room ──
  btnEnd.addEventListener('click', () => {
    if (confirm('End this room? Both users will be disconnected and all messages deleted.')) {
      socket.emit('end-room');
    }
  });

  // ═══════════════════════════════════════════════════════════════════════
  // PRIVACY FEATURES
  // ═══════════════════════════════════════════════════════════════════════

  // ── Tab Blur ──
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      blurOverlay.classList.add('active');
    } else {
      blurOverlay.classList.remove('active');
    }
  });

  blurOverlay.addEventListener('click', () => {
    blurOverlay.classList.remove('active');
  });

  // ── Screenshot Detection (PrintScreen) ──
  document.addEventListener('keyup', (e) => {
    if (e.key === 'PrintScreen') {
      showToast('🔒 Reminder: This conversation is private and temporary.');
    }
  });

  // Detect common screenshot shortcuts
  document.addEventListener('keydown', (e) => {
    // Windows: Win+Shift+S, Win+PrintScreen
    if (e.key === 'PrintScreen') {
      showToast('🔒 Reminder: This conversation is private and temporary.');
    }
    // macOS: Cmd+Shift+3, Cmd+Shift+4
    if ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === '3' || e.key === '4')) {
      showToast('🔒 Reminder: This conversation is private and temporary.');
    }
  });

  // ── Clipboard Copy Detection ──
  document.addEventListener('copy', (e) => {
    showToast('🔒 Copied text is temporary. This conversation will disappear.');
  });

  // ── Prevent context menu in chat area ──
  messagesDiv.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    showToast('🔒 Context menu disabled for privacy.');
  });

  // Note: Do NOT disconnect or clear sessionStorage on beforeunload —
  // it fires during normal page navigation and would break reconnection.
  // Explicit Leave/End buttons handle intentional exits.

  // ── Initial system message ──
  addSystemMessage('🔒 This conversation is private and temporary. All messages will disappear when the room closes.');

})();
