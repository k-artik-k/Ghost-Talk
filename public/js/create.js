// ── Create Room Logic ─────────────────────────────────────────────────────

(function () {
  const socket = io();
  let roomCode = null;
  let roomLink = null;

  // DOM
  const togglePassword = document.getElementById('toggle-password');
  const passwordGroup = document.getElementById('password-group');
  const passwordInput = document.getElementById('room-password');
  const btnCreate = document.getElementById('btn-create-room');
  const createForm = document.getElementById('create-form');
  const shareSection = document.getElementById('share-section');
  const displayCode = document.getElementById('display-code');
  const btnCopyLink = document.getElementById('btn-copy-link');
  const btnCopyCode = document.getElementById('btn-copy-code');
  const qrImage = document.getElementById('qr-image');
  const qrContainer = document.getElementById('qr-container');
  const btnEnterChat = document.getElementById('btn-enter-chat');
  const errorDiv = document.getElementById('error');

  // Toggle password field
  togglePassword.addEventListener('change', () => {
    passwordGroup.style.display = togglePassword.checked ? 'block' : 'none';
    if (!togglePassword.checked) passwordInput.value = '';
  });

  // Create Room
  btnCreate.addEventListener('click', () => {
    const password = togglePassword.checked ? passwordInput.value.trim() : null;
    const timer = document.querySelector('input[name="timer"]:checked').value;

    btnCreate.disabled = true;
    btnCreate.textContent = 'Creating…';

    socket.emit('create-room', { password, timer });
  });

  // Room Created
  socket.on('room-created', async (data) => {
    roomCode = data.code;
    roomLink = data.link;

    // Store in sessionStorage for the chat page
    sessionStorage.setItem('ghosttalk_room', roomCode);
    sessionStorage.setItem('ghosttalk_username', data.username);
    sessionStorage.setItem('ghosttalk_role', 'creator');

    // Show share section
    createForm.style.display = 'none';
    shareSection.classList.add('active');
    displayCode.textContent = roomCode;

    // Fetch QR code
    try {
      const res = await fetch(`/api/qr/${roomCode}`);
      const json = await res.json();
      if (json.qr) {
        qrImage.src = json.qr;
        qrContainer.style.display = 'block';
      }
    } catch (e) {
      qrContainer.style.display = 'none';
    }
  });

  // Copy actions
  btnCopyLink.addEventListener('click', async () => {
    if (roomLink) {
      await copyToClipboard(roomLink);
      showToast('Join link copied!');
    }
  });

  btnCopyCode.addEventListener('click', async () => {
    if (roomCode) {
      await copyToClipboard(roomCode);
      showToast('Room code copied!');
    }
  });

  // Peer joined → show enter chat button
  socket.on('peer-joined', (data) => {
    btnEnterChat.style.display = 'block';
    document.querySelector('.waiting-indicator').innerHTML =
      `<p style="color: var(--text-secondary);">${data.peerUsername} joined the room</p>`;
  });

  // Enter Chat
  btnEnterChat.addEventListener('click', () => {
    window.location.href = '/chat.html';
  });

  // Error
  socket.on('error-msg', (data) => {
    errorDiv.textContent = data.message;
    errorDiv.classList.add('visible');
    btnCreate.disabled = false;
    btnCreate.textContent = 'Create Room';
  });
})();
