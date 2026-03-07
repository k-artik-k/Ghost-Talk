// ── Join Room Logic ───────────────────────────────────────────────────────

(function () {
  const socket = io();
  const digits = document.querySelectorAll('.code-digit');
  const passwordInput = document.getElementById('join-password');
  const btnJoin = document.getElementById('btn-join-room');
  const errorDiv = document.getElementById('error');

  // Auto-fill code from URL query param
  const params = new URLSearchParams(window.location.search);
  const codeFromUrl = params.get('code');
  if (codeFromUrl && codeFromUrl.length === 6) {
    codeFromUrl.split('').forEach((ch, i) => {
      if (digits[i]) digits[i].value = ch;
    });
  }

  // ── Code input UX: auto-focus next, backspace goes back ──
  digits.forEach((input, idx) => {
    input.addEventListener('input', (e) => {
      const val = e.target.value.replace(/\D/g, '');
      e.target.value = val;
      if (val && idx < 5) {
        digits[idx + 1].focus();
      }
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !input.value && idx > 0) {
        digits[idx - 1].focus();
      }
    });

    // Handle paste
    input.addEventListener('paste', (e) => {
      e.preventDefault();
      const pasted = (e.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, 6);
      pasted.split('').forEach((ch, i) => {
        if (digits[i]) digits[i].value = ch;
      });
      const focusIdx = Math.min(pasted.length, 5);
      digits[focusIdx].focus();
    });
  });

  // Focus first digit on load
  digits[0].focus();

  // ── Join Room ──
  btnJoin.addEventListener('click', joinRoom);

  // Also allow Enter key on last digit or password
  passwordInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') joinRoom();
  });
  digits[5].addEventListener('keydown', (e) => {
    if (e.key === 'Enter') joinRoom();
  });

  function joinRoom() {
    const code = Array.from(digits).map((d) => d.value).join('');
    if (code.length !== 6) {
      showError('Please enter a complete 6-digit code.');
      return;
    }

    const password = passwordInput.value.trim() || null;

    btnJoin.disabled = true;
    btnJoin.textContent = 'Joining…';
    errorDiv.classList.remove('visible');

    socket.emit('join-room', { code, password });
  }

  // ── Socket Events ──

  socket.on('room-joined', (data) => {
    sessionStorage.setItem('ghosttalk_room', data.code);
    sessionStorage.setItem('ghosttalk_username', data.username);
    sessionStorage.setItem('ghosttalk_role', 'joiner');
    window.location.href = '/chat.html';
  });

  socket.on('error-msg', (data) => {
    showError(data.message);
    btnJoin.disabled = false;
    btnJoin.textContent = 'Join Room';
  });

  function showError(msg) {
    errorDiv.textContent = msg;
    errorDiv.classList.add('visible');
  }
})();
