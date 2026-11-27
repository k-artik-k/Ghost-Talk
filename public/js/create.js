// ── Create Room Logic ─────────────────────────────────────────────────────

(function () {
  const togglePassword = document.getElementById('toggle-password');
  const passwordGroup = document.getElementById('password-group');
  const passwordInput = document.getElementById('room-password');
  const btnCreate = document.getElementById('btn-create-room');
  const createForm = document.getElementById('create-form');
  const shareSection = document.getElementById('share-section');
  const displayCode = document.getElementById('display-code');
  const displaySessionId = document.getElementById('display-session-id');
  const sessionTtl = document.getElementById('session-ttl');
  const btnCopyCode = document.getElementById('btn-copy-code');
  const btnCopyLink = document.getElementById('btn-copy-link');
  const btnCopySession = document.getElementById('btn-copy-session');
  const btnRotateSession = document.getElementById('btn-rotate-session');
  const qrCanvas = document.getElementById('qr-canvas');
  const waitingIndicator = document.getElementById('waiting-indicator');
  const btnEnterChat = document.getElementById('btn-enter-chat');
  const errorDiv = document.getElementById('error');

  let roomCode = null;
  let roomLink = null;
  let memberToken = null;
  let sessionId = null;
  let sessionExpiresAt = 0;
  let ttlTimer = null;
  let socket = null;

  togglePassword.addEventListener('change', () => {
    passwordGroup.style.display = togglePassword.checked ? 'block' : 'none';
    if (!togglePassword.checked) passwordInput.value = '';
  });

  function showError(msg) {
    errorDiv.textContent = msg;
    errorDiv.classList.add('visible');
  }

  async function registerSession() {
    if (!roomCode || !memberToken) return;
    sessionId = generateHexId(32);
    const res = await apiPost('/api/session', {
      action: 'register',
      sessionId,
      roomCode,
      ownerToken: memberToken,
    });
    sessionExpiresAt = res.expiresAt;
    displaySessionId.textContent = sessionId;
    sessionStorage.setItem('ghosttalk_session_id', sessionId);
    startTtlCountdown();
  }

  function startTtlCountdown() {
    if (ttlTimer) clearInterval(ttlTimer);
    const tick = async () => {
      const remainingMs = Math.max(0, sessionExpiresAt - Date.now());
      const totalSec = Math.ceil(remainingMs / 1000);
      const mm = String(Math.floor(totalSec / 60)).padStart(2, '0');
      const ss = String(totalSec % 60).padStart(2, '0');
      sessionTtl.textContent = `${mm}:${ss}`;
      if (remainingMs <= 0) {
        clearInterval(ttlTimer);
        try {
          await registerSession();
          showToast('// session id rotated');
        } catch {
          sessionTtl.textContent = 'expired';
        }
      }
    };
    tick();
    ttlTimer = setInterval(tick, 1000);
  }

  btnCreate.addEventListener('click', async () => {
    errorDiv.classList.remove('visible');
    const rawPassword = togglePassword.checked ? passwordInput.value.trim() : '';
    const timer = document.querySelector('input[name="timer"]:checked').value;

    btnCreate.disabled = true;
    btnCreate.textContent = '>_ Initializing...';

    try {
      // Raw password stays in browser; server gets hashed verifier only
      const password = await deriveAuthVerifier(rawPassword);
      const data = await apiPost('/api/rooms', { password, timer });
      roomCode = data.code;
      memberToken = data.memberToken;
      roomLink = `${location.origin}/join.html?code=${encodeURIComponent(roomCode)}`;

      const e2eePsk = await deriveRoomPsk(roomCode, rawPassword);
      if (e2eePsk) {
        sessionStorage.setItem('ghosttalk_psk', e2eePsk);
      } else {
        sessionStorage.removeItem('ghosttalk_psk');
      }

      sessionStorage.setItem('ghosttalk_room', roomCode);
      sessionStorage.setItem('ghosttalk_username', data.username);
      sessionStorage.setItem('ghosttalk_token', memberToken);
      sessionStorage.setItem('ghosttalk_timer', data.timer);
      sessionStorage.setItem('ghosttalk_role', 'creator');

      createForm.style.display = 'none';
      shareSection.classList.add('active');
      displayCode.textContent = roomCode;

      if (typeof window.renderQrToCanvas === 'function') {
        window.renderQrToCanvas(qrCanvas, roomLink);
      }

      await registerSession();

      socket = new GhostSocket(roomCode, memberToken);
      socket.on('peer-joined', (msg) => {
        waitingIndicator.textContent = `// ${msg.peerUsername} joined — ready`;
        waitingIndicator.style.color = 'var(--accent)';
        btnEnterChat.textContent = '>_ Enter Channel Now';
      });
      socket.on('room-joined', (msg) => {
        if (msg.peerConnected) {
          waitingIndicator.textContent = `// ${msg.peerUsername} is in channel`;
          waitingIndicator.style.color = 'var(--accent)';
        }
      });
      socket.connect();
    } catch (err) {
      showError(err.message);
      btnCreate.disabled = false;
      btnCreate.textContent = '>_ Initialize Room';
    }
  });

  btnCopyCode.addEventListener('click', async () => {
    if (!roomCode) return;
    await copyToClipboard(roomCode);
    showToast('// room code copied');
  });

  btnCopyLink.addEventListener('click', async () => {
    if (!roomLink) return;
    await copyToClipboard(roomLink);
    showToast('// join link copied');
  });

  btnCopySession.addEventListener('click', async () => {
    if (!sessionId) return;
    await copyToClipboard(sessionId);
    showToast('// session id copied');
  });

  btnRotateSession.addEventListener('click', async () => {
    try {
      await registerSession();
      showToast('// session id rotated');
    } catch (err) {
      showToast(`// ${err.message}`);
    }
  });

  btnEnterChat.addEventListener('click', () => {
    if (ttlTimer) clearInterval(ttlTimer);
    if (socket) socket.close();
    window.location.href = '/chat.html';
  });
})();
