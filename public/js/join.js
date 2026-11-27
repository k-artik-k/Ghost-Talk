// ── Join Room Logic ───────────────────────────────────────────────────────

(function () {
  const tabCode = document.getElementById('tab-code');
  const tabSession = document.getElementById('tab-session');
  const panelCode = document.getElementById('panel-code');
  const panelSession = document.getElementById('panel-session');
  const wordInputs = [
    document.getElementById('word-0'),
    document.getElementById('word-1'),
    document.getElementById('word-2'),
    document.getElementById('word-3'),
  ];
  const sessionIdInput = document.getElementById('session-id-input');
  const passwordInput = document.getElementById('join-password');
  const btnJoin = document.getElementById('btn-join-room');
  const errorDiv = document.getElementById('error');

  let mode = 'code';

  function setMode(next) {
    mode = next;
    errorDiv.classList.remove('visible');
    if (next === 'code') {
      tabCode.classList.add('active');
      tabSession.classList.remove('active');
      panelCode.style.display = 'block';
      panelSession.style.display = 'none';
      wordInputs[0].focus();
    } else {
      tabSession.classList.add('active');
      tabCode.classList.remove('active');
      panelSession.style.display = 'block';
      panelCode.style.display = 'none';
      sessionIdInput.focus();
    }
  }

  tabCode.addEventListener('click', () => setMode('code'));
  tabSession.addEventListener('click', () => setMode('session'));

  function showError(msg) {
    errorDiv.textContent = msg;
    errorDiv.classList.add('visible');
  }

  function fillCode(raw) {
    const parts = raw.trim().toLowerCase().split(/[\s-]+/).filter(Boolean).slice(0, 4);
    parts.forEach((word, i) => {
      if (wordInputs[i]) wordInputs[i].value = word.replace(/[^a-z]/g, '');
    });
    const last = Math.min(parts.length, 3);
    wordInputs[last].focus();
  }

  wordInputs.forEach((input, idx) => {
    input.addEventListener('input', (e) => {
      const val = e.target.value;
      if (val.includes('-') || val.includes(' ')) {
        const clean = val.replace(/[-\s]+/g, '').replace(/[^a-zA-Z]/g, '').toLowerCase();
        e.target.value = clean;
        if (clean && idx < 3) wordInputs[idx + 1].focus();
        return;
      }
      e.target.value = val.replace(/[^a-zA-Z]/g, '').toLowerCase();
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !input.value && idx > 0) {
        wordInputs[idx - 1].focus();
      } else if (e.key === 'Enter') {
        joinRoom();
      }
    });

    input.addEventListener('paste', (e) => {
      const pasted = e.clipboardData.getData('text') || '';
      if (pasted.includes('-') || pasted.includes(' ')) {
        e.preventDefault();
        fillCode(pasted);
      }
    });
  });

  sessionIdInput.addEventListener('input', () => {
    sessionIdInput.value = sessionIdInput.value.replace(/[^a-fA-F0-9]/g, '').toLowerCase();
  });

  sessionIdInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') joinRoom();
  });

  passwordInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') joinRoom();
  });

  const params = new URLSearchParams(window.location.search);
  const codeParam = params.get('code');
  const sessionParam = params.get('session');
  if (codeParam) {
    fillCode(codeParam);
  } else if (sessionParam) {
    setMode('session');
    sessionIdInput.value = sessionParam.replace(/[^a-fA-F0-9]/g, '').toLowerCase().slice(0, 64);
  } else {
    wordInputs[0].focus();
  }

  async function joinRoom() {
    errorDiv.classList.remove('visible');
    const rawPassword = passwordInput.value.trim();

    btnJoin.disabled = true;
    btnJoin.textContent = '>_ Connecting...';

    try {
      let code = null;
      if (mode === 'code') {
        const words = wordInputs.map((i) => i.value.trim().toLowerCase());
        if (words.some((w) => !/^[a-z]{3,8}$/.test(w))) {
          throw new Error('Enter all 4 words of the room code.');
        }
        code = words.join('-');
      } else {
        const sid = sessionIdInput.value.trim().toLowerCase();
        if (!/^[a-f0-9]{64}$/.test(sid)) {
          throw new Error('Session ID must be 64 hexadecimal characters.');
        }
        const lookup = await apiPost('/api/session', { action: 'lookup', sessionId: sid });
        code = lookup.code;
      }

      const password = await deriveAuthVerifier(rawPassword);
      const data = await apiPost('/api/rooms/join', { code, password });

      const e2eePsk = await deriveRoomPsk(data.code, rawPassword);
      if (e2eePsk) {
        sessionStorage.setItem('ghosttalk_psk', e2eePsk);
      } else {
        sessionStorage.removeItem('ghosttalk_psk');
      }

      sessionStorage.setItem('ghosttalk_room', data.code);
      sessionStorage.setItem('ghosttalk_username', data.username);
      sessionStorage.setItem('ghosttalk_token', data.memberToken);
      sessionStorage.setItem('ghosttalk_timer', data.timer);
      sessionStorage.setItem('ghosttalk_role', 'joiner');

      window.location.href = '/chat.html';
    } catch (err) {
      showError(err.message);
      btnJoin.disabled = false;
      btnJoin.textContent = '>_ Connect to Room';
    }
  }

  btnJoin.addEventListener('click', joinRoom);
})();
