const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const rateLimit = require('express-rate-limit');
const QRCode = require('qrcode');
const path = require('path');

// ─── App Setup ───────────────────────────────────────────────────────────────
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingInterval: 10000,
  pingTimeout: 5000,
});

const PORT = process.env.PORT || 3000;
const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Rate limiter for room creation API
const createRoomLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 5,
  message: { error: 'Too many rooms created. Please wait a minute.' },
});

// ─── Username Generator ─────────────────────────────────────────────────────
const adjectives = [
  'silent','gray','frozen','hidden','faint','hollow','pale','dark','quiet',
  'misty','lone','faded','swift','sharp','cold','bright','calm','deep',
  'empty','gentle','lost','blind','dull','thin','vast','wild','still',
  'burnt','low','blank','hazy','bare','slow','dim','dry','flat','raw',
  'rough','soft','warm','cool','bold','clear','dense','fierce','grand',
  'heavy','keen','light','mild','noble','odd','plain','rare','sly',
  'stern','tame','tired','vivid','weary','young','brave','crisp','eerie',
  'foggy','grim','icy','jade','lucid','muted','numb','opaque','prime',
  'rigid','sheer','taut','ultra','vapid','wiry','zesty','amber','ashen',
  'azure','coral','dusky','ebony','ivory','mauve','onyx','pearl',
];

const nouns = [
  'fox','owl','lake','stone','crow','moth','pine','wolf','hawk','reef',
  'cave','fern','dusk','mist','void','echo','shade','drift','peak','vale',
  'glen','marsh','brook','cliff','ember','frost','ghost','haven','isle',
  'knoll','ledge','marsh','nexus','oasis','plume','quill','ridge','shoal',
  'thorn','umbra','veil','whirl','spark','flame','cloud','river','storm',
  'rain','dust','sand','steel','glass','silk','iron','bone','leaf','root',
  'bark','tide','surf','coral','shell','smoke','vapor','prism','orbit',
  'comet','flint','agate','birch','cedar','dune','forge','grove','heron',
  'indigo','lark','maple','north','olive','pixel','raven','slate','trail',
  'aspen','delta','fjord','ionic','lotus','onyx','polar','sigma','theta',
];

function generateUsername() {
  const adj = adjectives[Math.floor(Math.random() * adjectives.length)];
  const noun = nouns[Math.floor(Math.random() * nouns.length)];
  const num = Math.floor(Math.random() * 900) + 100; // 100-999
  return `${adj}-${noun}-${num}`;
}

// ─── Room Manager ────────────────────────────────────────────────────────────
// rooms: Map<code, { password, timer, users: [{socketId, username}], messages: [], locked, createdAt, timerHandle }>
const rooms = new Map();
// Track pending disconnect timeouts so reconnections can cancel them
// Map<username, { timeout, code }>
const pendingDisconnects = new Map();

function generateRoomCode() {
  let code;
  do {
    code = String(Math.floor(100000 + Math.random() * 900000));
  } while (rooms.has(code));
  return code;
}

function sanitizeText(text) {
  if (typeof text !== 'string') return '';
  return text
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/&/g, '&amp;')
    .slice(0, 1000);
}

function destroyRoom(code) {
  const room = rooms.get(code);
  if (!room) return;
  if (room.timerHandle) clearTimeout(room.timerHandle);
  if (room.messageTimerHandle) clearInterval(room.messageTimerHandle);
  // Notify remaining users
  room.users.forEach((u) => {
    const sock = io.sockets.sockets.get(u.socketId);
    if (sock) {
      sock.emit('room-ended', { reason: 'Room has been ended.' });
      sock.leave(code);
    }
  });
  rooms.delete(code);
  console.log(`[Room ${code}] Destroyed`);
}

// Auto-expire idle rooms after 2 hours
setInterval(() => {
  const now = Date.now();
  rooms.forEach((room, code) => {
    if (now - room.createdAt > 2 * 60 * 60 * 1000) {
      console.log(`[Room ${code}] Expired due to inactivity`);
      destroyRoom(code);
    }
  });
}, 60 * 1000);

// ─── REST API ────────────────────────────────────────────────────────────────

// QR code generation endpoint
app.get('/api/qr/:code', async (req, res) => {
  const { code } = req.params;
  if (!rooms.has(code)) return res.status(404).json({ error: 'Room not found' });
  try {
    const url = `${BASE_URL}/join.html?code=${code}`;
    const qrDataURL = await QRCode.toDataURL(url, {
      width: 256,
      margin: 2,
      color: { dark: '#F0F0F0', light: '#0E0E0E' },
    });
    res.json({ qr: qrDataURL });
  } catch (err) {
    res.status(500).json({ error: 'Failed to generate QR code' });
  }
});

// Serve SPA-style routes
app.get('/create', (req, res) => res.sendFile(path.join(__dirname, 'public', 'create.html')));
app.get('/join', (req, res) => res.sendFile(path.join(__dirname, 'public', 'join.html')));
app.get('/chat', (req, res) => res.sendFile(path.join(__dirname, 'public', 'chat.html')));

// ─── Socket.IO Events ───────────────────────────────────────────────────────
io.on('connection', (socket) => {
  console.log(`[Socket] Connected: ${socket.id}`);

  // ── Create Room ──
  socket.on('create-room', ({ password, timer } = {}) => {
    const code = generateRoomCode();
    const username = generateUsername();

    const room = {
      code,
      password: password || null,
      timer: timer || 'on-leave', // 'on-leave' | '5m' | '30m' | '1h'
      users: [{ socketId: socket.id, username }],
      messages: [],
      locked: false,
      createdAt: Date.now(),
      timerHandle: null,
      messageTimerHandle: null,
    };

    rooms.set(code, room);
    socket.join(code);
    socket.roomCode = code;
    socket.username = username;

    console.log(`[Room ${code}] Created by ${username}`);

    socket.emit('room-created', {
      code,
      username,
      link: `${BASE_URL}/join.html?code=${code}`,
    });
  });

  // ── Join Room ──
  socket.on('join-room', ({ code, password } = {}) => {
    const room = rooms.get(code);
    if (!room) {
      return socket.emit('error-msg', { message: 'Room not found. Check the code and try again.' });
    }
    if (room.locked || room.users.length >= 2) {
      return socket.emit('error-msg', { message: 'Room is full. Only two people can join a room.' });
    }
    if (room.password && room.password !== password) {
      return socket.emit('error-msg', { message: 'Incorrect password.' });
    }

    const username = generateUsername();
    room.users.push({ socketId: socket.id, username });
    room.locked = true;
    socket.join(code);
    socket.roomCode = code;
    socket.username = username;

    console.log(`[Room ${code}] ${username} joined. Room locked.`);

    // Notify the joiner
    const peerUsername = room.users.find((u) => u.socketId !== socket.id)?.username;
    socket.emit('room-joined', { code, username, peerUsername });

    // Notify the creator
    socket.to(code).emit('peer-joined', { peerUsername: username });

    // Start message auto-destruct timer if set
    startMessageTimer(room);
  });

  // ── Rejoin Room (page navigation reconnect) ──
  socket.on('rejoin-room', ({ code, username } = {}) => {
    // Cancel any pending disconnect timeout for this user
    const pending = pendingDisconnects.get(username);
    if (pending) {
      clearTimeout(pending.timeout);
      pendingDisconnects.delete(username);
      console.log(`[Room ${code}] Cancelled pending disconnect for ${username}`);
    }

    const room = rooms.get(code);
    if (!room) {
      return socket.emit('error-msg', { message: 'Room no longer exists.' });
    }

    // Find existing user by username and update their socket ID
    let existingUser = room.users.find((u) => u.username === username);
    if (existingUser) {
      // Remove old socket from room
      const oldSocket = io.sockets.sockets.get(existingUser.socketId);
      if (oldSocket && oldSocket.id !== socket.id) {
        oldSocket.roomCode = null;
        oldSocket.username = null;
        oldSocket.leave(code);
      }
      existingUser.socketId = socket.id;
    } else {
      // User was removed during grace period race or reconnecting — re-add them
      existingUser = { socketId: socket.id, username };
      room.users.push(existingUser);
    }

    socket.join(code);
    socket.roomCode = code;
    socket.username = username;

    const peer = room.users.find((u) => u.username !== username);
    const peerName = peer ? peer.username : null;

    socket.emit('room-joined', { code, username, peerUsername: peerName });

    // Notify peer of reconnection (silent — no system message)
    if (peer) {
      const peerSock = io.sockets.sockets.get(peer.socketId);
      if (peerSock) {
        peerSock.emit('peer-reconnected', { peerUsername: username });
      }
    }

    console.log(`[Room ${code}] ${username} rejoined (new socket: ${socket.id})`);
  });

  // ── Chat Message ──
  socket.on('chat-message', ({ text } = {}) => {
    const code = socket.roomCode;
    const room = rooms.get(code);
    if (!room) return;

    const sanitized = sanitizeText(text);
    if (!sanitized.trim()) return;

    const msg = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      username: socket.username,
      text: sanitized,
      timestamp: Date.now(),
    };

    room.messages.push(msg);
    io.to(code).emit('chat-message', msg);
  });

  // ── Typing Indicators ──
  socket.on('typing', () => {
    const code = socket.roomCode;
    if (code) socket.to(code).emit('typing', { username: socket.username });
  });

  socket.on('stop-typing', () => {
    const code = socket.roomCode;
    if (code) socket.to(code).emit('stop-typing', { username: socket.username });
  });

  // ── End Room ──
  socket.on('end-room', () => {
    const code = socket.roomCode;
    if (code) {
      console.log(`[Room ${code}] Ended by ${socket.username}`);
      destroyRoom(code);
    }
  });

  // ── Leave / Disconnect ──
  // Use a grace period to allow page-navigation reconnects
  socket.on('disconnect', () => {
    const code = socket.roomCode;
    const username = socket.username;
    if (!code || !username) return;

    const room = rooms.get(code);
    if (!room) return;

    console.log(`[Room ${code}] ${username} disconnected — waiting 10s for reconnect...`);

    // Set a pending disconnect with 10-second grace period
    const timeout = setTimeout(() => {
      pendingDisconnects.delete(username);

      const currentRoom = rooms.get(code);
      if (!currentRoom) return;

      // Check if user has already reconnected with a new socket
      const user = currentRoom.users.find((u) => u.username === username);
      if (user) {
        // Check if this socket ID still matches (hasn't been replaced by a rejoin)
        const activeSocket = io.sockets.sockets.get(user.socketId);
        if (activeSocket && activeSocket.connected) {
          // User reconnected with a new socket — do NOT remove
          console.log(`[Room ${code}] ${username} already reconnected, skipping removal`);
          return;
        }

        console.log(`[Room ${code}] ${username} did not reconnect — removing`);

        // Notify remaining user
        currentRoom.users
          .filter((u) => u.username !== username)
          .forEach((u) => {
            const sock = io.sockets.sockets.get(u.socketId);
            if (sock) sock.emit('peer-left', { username });
          });

        // Remove user from room
        currentRoom.users = currentRoom.users.filter((u) => u.username !== username);

        // If room is empty, destroy it
        if (currentRoom.users.length === 0) {
          destroyRoom(code);
        }
      }
    }, 10000); // 10 second grace period

    pendingDisconnects.set(username, { timeout, code });
  });
});

// ─── Message Auto-Destruct Timer ─────────────────────────────────────────────
function startMessageTimer(room) {
  if (room.timer === 'on-leave') return; // handled on disconnect

  const durations = { '5m': 5 * 60 * 1000, '30m': 30 * 60 * 1000, '1h': 60 * 60 * 1000 };
  const duration = durations[room.timer];
  if (!duration) return;

  room.messageTimerHandle = setInterval(() => {
    const now = Date.now();
    const before = room.messages.length;
    room.messages = room.messages.filter((m) => now - m.timestamp < duration);
    if (room.messages.length < before) {
      io.to(room.code).emit('messages-cleared', { remaining: room.messages });
    }
  }, 30 * 1000); // check every 30s
}

// ─── Start Server ────────────────────────────────────────────────────────────
server.listen(PORT, () => {
  console.log(`\n  👻 GhostTalk server running at ${BASE_URL}\n`);
});
