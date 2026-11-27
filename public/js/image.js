// ── View-Once E2EE Image Handler (Never Stored Anywhere) ──────────────────

(function () {
  const MAX_DIM = 1920;
  const MAX_BYTES = 1_800_000;
  const VALID_ID_RE = /^[a-z0-9-]{4,32}$/;

  let activeSocket = null;
  let activeCrypto = null;
  let activeRoomCode = '';
  let activeViewerModal = null;
  let activeViewerDestroy = null;

  function genId() {
    return Date.now().toString(36) + '-' + generateHexId(4);
  }

  // Drawing onto canvas strips EXIF/GPS metadata automatically
  function compressImageToJpegBytes(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to read image file.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Unsupported or corrupted image.'));
        img.onload = async () => {
          let { width, height } = img;
          if (width > MAX_DIM || height > MAX_DIM) {
            const scale = Math.min(MAX_DIM / width, MAX_DIM / height);
            width = Math.max(1, Math.round(width * scale));
            height = Math.max(1, Math.round(height * scale));
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);

          let quality = 0.85;
          let blob = null;
          while (quality >= 0.3) {
            blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', quality));
            if (blob && blob.size <= MAX_BYTES) break;
            quality -= 0.12;
          }

          ctx.clearRect(0, 0, width, height);
          canvas.width = 0;
          canvas.height = 0;

          if (!blob || blob.size > MAX_BYTES) {
            reject(new Error('Image too large after compression.'));
            return;
          }

          const buf = await blob.arrayBuffer();
          resolve({ bytes: new Uint8Array(buf), previewBlob: blob });
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function showSendPreview(bytes, previewBlob) {
    let selectedDuration = 5;
    const previewUrl = URL.createObjectURL(previewBlob);

    const modal = document.createElement('div');
    modal.className = 'image-modal';

    const box = document.createElement('div');
    box.className = 'modal-box';

    const head = document.createElement('div');
    head.className = 'modal-head';
    const hLeft = document.createElement('span');
    hLeft.textContent = '// VIEW-ONCE';
    const hRight = document.createElement('span');
    hRight.textContent = 'EXIF STRIPPED';
    head.appendChild(hLeft);
    head.appendChild(hRight);

    const img = document.createElement('img');
    img.className = 'modal-preview-img';
    img.src = previewUrl;
    img.alt = 'Preview';

    const durLabel = document.createElement('div');
    durLabel.className = 'form-label';
    durLabel.textContent = 'View timer';

    const durGrid = document.createElement('div');
    durGrid.className = 'duration-grid';
    [3, 5, 10, 30].forEach((sec) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'duration-btn' + (sec === selectedDuration ? ' active' : '');
      btn.textContent = `${sec}s`;
      btn.addEventListener('click', () => {
        selectedDuration = sec;
        durGrid.querySelectorAll('.duration-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        btnSend.textContent = `>_ send (${selectedDuration}s)`;
      });
      durGrid.appendChild(btn);
    });

    const actions = document.createElement('div');
    actions.className = 'modal-actions';

    const btnCancel = document.createElement('button');
    btnCancel.type = 'button';
    btnCancel.className = 'btn btn-small btn-secondary';
    btnCancel.textContent = 'cancel';

    const btnSend = document.createElement('button');
    btnSend.type = 'button';
    btnSend.className = 'btn btn-small btn-primary';
    btnSend.textContent = `>_ send (${selectedDuration}s)`;

    const cleanup = () => {
      URL.revokeObjectURL(previewUrl);
      modal.remove();
    };

    btnCancel.addEventListener('click', cleanup);

    btnSend.addEventListener('click', async () => {
      if (!activeSocket || !activeCrypto || !activeCrypto.isReady()) {
        showToast('// peer offline or e2ee not ready');
        cleanup();
        return;
      }
      btnSend.disabled = true;
      btnSend.textContent = '>_ encrypting...';
      try {
        const id = genId();
        const aad = `${activeRoomCode}|img|${id}`;
        const { iv, ciphertext } = await activeCrypto.encryptBytes(bytes, aad);
        const ok = activeSocket.emit('image', {
          id,
          iv,
          ciphertext,
          duration: selectedDuration,
        });
        if (ok && typeof window.appendSentImageCard === 'function') {
          window.appendSentImageCard(id, selectedDuration);
        }
      } catch (err) {
        showToast(`// ${err.message}`);
      } finally {
        cleanup();
      }
    });

    actions.appendChild(btnCancel);
    actions.appendChild(btnSend);
    box.appendChild(head);
    box.appendChild(img);
    box.appendChild(durLabel);
    box.appendChild(durGrid);
    box.appendChild(actions);
    modal.appendChild(box);
    document.body.appendChild(modal);
  }

  function openViewOnceModal(plainBytes, duration, imageId, cardEl) {
    if (activeViewerModal) return;

    const modal = document.createElement('div');
    modal.className = 'image-modal';
    activeViewerModal = modal;

    modal.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      showToast('// disabled');
    });

    const topbar = document.createElement('div');
    topbar.className = 'viewer-topbar';

    const countdown = document.createElement('span');
    countdown.className = 'image-countdown';
    countdown.textContent = `${duration}s`;

    const btnClose = document.createElement('button');
    btnClose.type = 'button';
    btnClose.className = 'btn btn-small btn-secondary';
    btnClose.textContent = '[close]';

    topbar.appendChild(countdown);
    topbar.appendChild(btnClose);

    const wrap = document.createElement('div');
    wrap.className = 'viewer-canvas-wrap';

    const canvas = document.createElement('canvas');
    canvas.className = 'viewer-canvas';
    wrap.appendChild(canvas);

    const note = document.createElement('div');
    note.className = 'viewer-note';
    note.textContent = '// view-once — wiped on close';

    modal.appendChild(topbar);
    modal.appendChild(wrap);
    modal.appendChild(note);
    document.body.appendChild(modal);

    const blob = new Blob([plainBytes], { type: 'image/jpeg' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
    };
    img.src = url;

    // Wall-clock deadline prevents background-tab timer throttling from extending exposure
    const expiresAt = Date.now() + duration * 1000;
    let destroyed = false;

    const destroy = () => {
      if (destroyed) return;
      destroyed = true;
      clearInterval(timer);

      const ctx = canvas.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
      canvas.width = 0;
      canvas.height = 0;
      plainBytes.fill(0);

      modal.remove();
      activeViewerModal = null;
      activeViewerDestroy = null;

      cardEl.classList.add('viewed');
      cardEl.replaceChildren();
      const t = document.createElement('div');
      t.className = 'image-card-title';
      t.textContent = '// viewed & wiped';
      cardEl.appendChild(t);

      if (activeSocket) {
        activeSocket.emit('image-viewed', { id: imageId });
      }
    };

    const timer = setInterval(() => {
      const rem = Math.ceil((expiresAt - Date.now()) / 1000);
      if (rem <= 0) {
        destroy();
      } else {
        countdown.textContent = `${rem}s`;
      }
    }, 250);

    activeViewerDestroy = destroy;
    btnClose.addEventListener('click', destroy);
  }

  window.forceCloseViewOnceImage = function () {
    if (typeof activeViewerDestroy === 'function') {
      activeViewerDestroy();
    }
  };

  window.initImageSupport = function (socket, cryptoMgr, roomCode) {
    activeSocket = socket;
    activeCrypto = cryptoMgr;
    activeRoomCode = roomCode;

    const btnImage = document.getElementById('btn-image');
    if (!btnImage) return;

    btnImage.addEventListener('click', () => {
      if (!activeCrypto || !activeCrypto.isReady()) {
        showToast('// waiting for peer e2ee');
        return;
      }
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.addEventListener('change', async () => {
        const file = input.files && input.files[0];
        if (!file) return;
        try {
          const { bytes, previewBlob } = await compressImageToJpegBytes(file);
          showSendPreview(bytes, previewBlob);
        } catch (err) {
          showToast(`// ${err.message}`);
        }
      });
      input.click();
    });
  };

  window.createPeerImageCard = async function (msg, cryptoMgr, roomCode) {
    const card = document.createElement('div');
    card.className = 'image-card';

    if (!VALID_ID_RE.test(String(msg.id || ''))) {
      card.classList.add('viewed');
      return card;
    }
    card.dataset.imageId = msg.id;

    const title = document.createElement('div');
    title.className = 'image-card-title';
    title.textContent = 'VIEW ONCE // tap';

    const sub = document.createElement('div');
    sub.className = 'image-card-sub';
    sub.textContent = `${msg.duration}s`;

    card.appendChild(title);
    card.appendChild(sub);

    let plainBytes = null;
    try {
      const aad = `${roomCode}|img|${msg.id}`;
      plainBytes = await cryptoMgr.decryptBytes(msg.iv, msg.ciphertext, aad);
    } catch {
      title.textContent = '// decrypt failed';
      card.classList.add('viewed');
      return card;
    }

    msg.ciphertext = '';
    msg.iv = '';

    card.addEventListener('click', () => {
      if (!plainBytes || card.classList.contains('viewed')) return;
      const bytesRef = plainBytes;
      plainBytes = null;
      openViewOnceModal(bytesRef, msg.duration, msg.id, card);
    }, { once: true });

    return card;
  };

  window.markImageViewed = function (imageId) {
    if (!VALID_ID_RE.test(String(imageId || ''))) return;
    const card = document.querySelector(`.image-card[data-image-id="${CSS.escape(imageId)}"]`);
    if (!card) return;
    card.classList.remove('sent');
    card.classList.add('viewed');
    const sub = card.querySelector('.image-card-sub');
    if (sub) sub.textContent = '// viewed ✓';
  };
})();
