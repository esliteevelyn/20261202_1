const crypto = require('node:crypto');
const http = require('node:http');
const express = require('express');
const { Server } = require('socket.io');

const PORT = Number(process.env.PORT || 3000);
const MAX_NAME_LENGTH = 12;
const MAX_CHAT_LENGTH = 200;
const POSITION_LIMIT = 100;
const AUTH_WINDOW_MS = 60_000;
const AUTH_MAX_ATTEMPTS = 5;
const allowedOrigins = new Set(
  (process.env.ALLOW_ORIGIN || 'https://esliteevelyn.github.io,http://localhost:3000,http://127.0.0.1:3000,http://127.0.0.1:8768')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean)
);

if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535');
}

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin(origin, callback) {
      if (!origin || allowedOrigins.has(origin)) return callback(null, origin || false);
      return callback(new Error('Origin is not allowed'));
    },
    methods: ['GET', 'POST'],
  },
  maxHttpBufferSize: 16_384,
});

const players = new Map();
const rankings = new Map();
const chatHistory = new Map();
const completionCounters = new Map();
const authAttempts = new Map();
const reservedCustomTypes = new Set([
  'teacher-reset-request',
  'teacher-reset-result',
  'teacher-reset',
  'game-start',
]);

app.disable('x-powered-by');
app.use((request, response, next) => {
  const origin = request.headers.origin;
  if (origin && !allowedOrigins.has(origin)) {
    response.status(403).json({ error: 'Origin is not allowed' });
    return;
  }
  if (origin) {
    response.setHeader('Access-Control-Allow-Origin', origin);
    response.setHeader('Vary', 'Origin');
    response.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (request.method === 'OPTIONS') {
    response.sendStatus(204);
    return;
  }
  next();
});
app.get('/health', (request, response) => response.json({ ok: true }));

function isAllowedOrigin(origin) {
  return !origin || allowedOrigins.has(origin);
}

function reject(socket, message) {
  socket.emit('notice', message);
}

io.use((socket, next) => {
  if (!isAllowedOrigin(socket.handshake.headers.origin)) {
    next(new Error('Origin is not allowed'));
    return;
  }
  next();
});

function normalizedName(value) {
  if (typeof value !== 'string') return null;
  const name = Array.from(value.trim()).slice(0, MAX_NAME_LENGTH).join('');
  return name || null;
}

function resolveRoom(requestedRoom, origin) {
  if (typeof requestedRoom === 'string' && requestedRoom.trim()) {
    const room = requestedRoom.trim();
    return /^[A-Za-z0-9._-]{1,64}$/.test(room) ? room : null;
  }
  try {
    const hostname = new URL(origin).hostname.toLowerCase();
    if (hostname.endsWith('.github.io')) return hostname.split('.')[0];
    return hostname.slice(0, 64) || 'default';
  } catch {
    return 'default';
  }
}

function roomPlayers(room) {
  return [...players.values()].filter(player => player.room === room);
}

function roomRanking(room) {
  let board = rankings.get(room);
  if (!board) {
    board = new Map();
    rankings.set(room, board);
  }
  return board;
}

function emitRoster(room) {
  const roster = roomPlayers(room).map(player => [
    player.id,
    player.id,
    player.name,
    player.look,
  ]);
  io.to(room).emit('roster', roster);
}

function emitPositions(room) {
  const positions = roomPlayers(room).map(player => [
    player.id,
    player.x,
    player.z,
    player.r,
    player.n,
    player.done,
  ]);
  io.to(room).emit('p', positions);
}

function rankedEntries(room) {
  const entries = [...roomRanking(room).values()].sort((a, b) => {
    if (a.done !== b.done) return Number(b.done) - Number(a.done);
    if (a.done && b.done && a.completionOrder !== b.completionOrder) return a.completionOrder - b.completionOrder;
    return b.n - a.n || b.firstTry - a.firstTry || a.name.localeCompare(b.name);
  });
  return entries.map((entry, index) => ({ ...entry, rank: index + 1, order: index + 1 }));
}

function emitRank(room) {
  io.to(room).emit('rank', rankedEntries(room));
}

function emitCustom(socket, type, data) {
  socket.emit('custom', { type, data, from: 'server' });
}

function broadcastChat(room, message) {
  const history = chatHistory.get(room) || [];
  history.push(message);
  while (history.length > 100) history.shift();
  chatHistory.set(room, history);
  io.to(room).emit('chat', message);
}

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(left, 'utf8');
  const rightBuffer = Buffer.from(right, 'utf8');
  if (leftBuffer.length !== rightBuffer.length) {
    crypto.timingSafeEqual(leftBuffer, Buffer.alloc(leftBuffer.length));
    return false;
  }
  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function allowAuthAttempt(address, now) {
  if (authAttempts.size > 1000) {
    for (const [key, state] of authAttempts) {
      if (now - state.startedAt >= AUTH_WINDOW_MS) authAttempts.delete(key);
    }
  }
  const state = authAttempts.get(address);
  if (!state || now - state.startedAt >= AUTH_WINDOW_MS) {
    authAttempts.set(address, { startedAt: now, count: 1 });
    return true;
  }
  if (state.count >= AUTH_MAX_ATTEMPTS) return false;
  state.count += 1;
  return true;
}

function recordProgress(player, now) {
  const board = roomRanking(player.room);
  const old = board.get(player.id);
  if (player.n === 0 && player.firstTry === 0 && !player.done) {
    if (board.delete(player.id)) emitRank(player.room);
    return;
  }

  if (player.n === 6 && !player.done) {
    player.done = true;
    player.completionOrder = (completionCounters.get(player.room) || 0) + 1;
    completionCounters.set(player.room, player.completionOrder);
    player.completedAt = now;
    player.durationMs = Math.max(0, now - player.startedAt);
  }
  if (player.n < 6) {
    player.done = false;
    player.completionOrder = null;
    player.completedAt = null;
    player.durationMs = null;
  }

  const next = {
    id: player.id,
    name: player.name,
    n: player.n,
    firstTry: player.firstTry,
    done: player.done,
    completionOrder: player.completionOrder,
    completedAt: player.completedAt,
    durationMs: player.durationMs,
  };
  const changed = !old || Object.keys(next).some(key => old[key] !== next[key]);
  board.set(player.id, next);
  if (changed) emitRank(player.room);
}

function resetRoom(room) {
  const now = Date.now();
  roomPlayers(room).forEach(player => {
    player.x = 0;
    player.z = 1;
    player.r = 0;
    player.n = 0;
    player.firstTry = 0;
    player.done = false;
    player.startedAt = now;
    player.completionOrder = null;
    player.completedAt = null;
    player.durationMs = null;
  });
  rankings.delete(room);
  completionCounters.set(room, 0);
  emitRank(room);
  emitPositions(room);
  io.to(room).emit('custom', {
    type: 'teacher-reset',
    data: { roundId: crypto.randomBytes(12).toString('hex') },
    from: 'server',
  });
  broadcastChat(room, { name: '系統', text: '老師已清空排行榜並開啟新一局。', sys: true });
}

function handleTeacherReset(socket, player, data) {
  const now = Date.now();
  const address = socket.handshake.address || 'unknown';
  if (!allowAuthAttempt(address, now)) {
    emitCustom(socket, 'teacher-reset-result', { ok: false, message: '嘗試次數過多，請稍後再試。' });
    return;
  }

  const configuredUser = process.env.TEACHER_USER;
  const configuredKey = process.env.TEACHER_KEY;
  const username = typeof data?.username === 'string' ? data.username.trim() : '';
  const password = typeof data?.password === 'string' ? data.password : '';
  if (!configuredUser || !configuredKey) {
    emitCustom(socket, 'teacher-reset-result', { ok: false, message: '伺服器尚未設定教師帳號。' });
    return;
  }
  if (!username || !password || !safeEqual(username, configuredUser) || !safeEqual(password, configuredKey)) {
    emitCustom(socket, 'teacher-reset-result', { ok: false, message: '帳號或密碼錯誤。' });
    return;
  }

  authAttempts.delete(address);
  resetRoom(player.room);
  emitCustom(socket, 'teacher-reset-result', { ok: true, message: '已清空排行榜並開啟新一局。' });
}

io.on('connection', socket => {
  socket.on('join', options => {
    if (!options || typeof options !== 'object' || Array.isArray(options)) {
      reject(socket, '加入資料格式錯誤。');
      return;
    }
    const name = normalizedName(options.name);
    const look = options.look === undefined ? 0 : options.look;
    const room = resolveRoom(options.room, socket.handshake.headers.origin);
    if (!name || !Number.isInteger(look) || look < 0 || look > 3 || !room) {
      reject(socket, '暱稱、角色或房間資料不正確。');
      return;
    }
    const old = players.get(socket.id);
    if (old) {
      socket.leave(old.room);
      players.delete(socket.id);
      emitRoster(old.room);
    }
    const player = {
      id: socket.id,
      room,
      name,
      look,
      x: 0,
      z: 1,
      r: 0,
      n: 0,
      firstTry: 0,
      done: false,
      startedAt: Date.now(),
      completionOrder: null,
      completedAt: null,
      durationMs: null,
    };
    players.set(socket.id, player);
    socket.join(room);
    socket.emit('welcome', {
      id: player.id,
      room,
      name,
      x: player.x,
      z: player.z,
      history: chatHistory.get(room) || [],
    });
    emitRoster(room);
    emitPositions(room);
    socket.emit('rank', rankedEntries(room));
  });

  socket.on('move', data => {
    const player = players.get(socket.id);
    if (!player) {
      reject(socket, '請先加入遊戲再更新位置。');
      return;
    }
    if (!data || typeof data !== 'object') {
      reject(socket, '移動資料格式錯誤。');
      return;
    }
    const { x, z, r } = data;
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(r) ||
        Math.abs(x) > POSITION_LIMIT || Math.abs(z) > POSITION_LIMIT || Math.abs(r) > Math.PI * 2) {
      reject(socket, '移動位置超出允許範圍。');
      return;
    }
    player.x = x;
    player.z = z;
    player.r = r;
  });

  socket.on('progress', data => {
    const player = players.get(socket.id);
    if (!player) {
      reject(socket, '請先加入遊戲再更新答題進度。');
      return;
    }
    if (!data || typeof data !== 'object') {
      reject(socket, '答題進度資料格式錯誤。');
      return;
    }
    const { n, firstTry } = data;
    if (!Number.isInteger(n) || n < 0 || n > 6 ||
        !Number.isInteger(firstTry) || firstTry < 0 || firstTry > n) {
      reject(socket, '答題進度超出允許範圍。');
      return;
    }
    if (player.n === n && player.firstTry === firstTry) return;
    player.n = n;
    player.firstTry = firstTry;
    recordProgress(player, Date.now());
    io.to(player.room).emit('p', [[player.id, player.x, player.z, player.r, player.n, player.done]]);
  });

  socket.on('chat', value => {
    const player = players.get(socket.id);
    if (!player) {
      reject(socket, '請先加入遊戲再聊天。');
      return;
    }
    if (typeof value !== 'string') {
      reject(socket, '聊天訊息格式錯誤。');
      return;
    }
    const text = Array.from(value.trim()).slice(0, MAX_CHAT_LENGTH).join('');
    if (!text) {
      reject(socket, '聊天訊息不可為空。');
      return;
    }
    broadcastChat(player.room, { name: player.name, text, sys: false });
  });

  socket.on('custom', message => {
    const player = players.get(socket.id);
    if (!player) {
      reject(socket, '請先加入遊戲再傳送多人訊息。');
      return;
    }
    if (!message || typeof message !== 'object' ||
        typeof message.type !== 'string' || !/^[A-Za-z0-9._-]{1,48}$/.test(message.type)) {
      reject(socket, '自訂訊息格式錯誤。');
      return;
    }
    let dataSize;
    try {
      dataSize = Buffer.byteLength(JSON.stringify(message.data));
    } catch {
      reject(socket, '自訂訊息資料無效。');
      return;
    }
    if (dataSize > 4096) {
      reject(socket, '自訂訊息超出允許大小。');
      return;
    }
    if (message.type === 'teacher-reset-request') {
      handleTeacherReset(socket, player, message.data);
      return;
    }
    if (message.type === 'game-start') {
      player.startedAt = Date.now();
      return;
    }
    if (reservedCustomTypes.has(message.type)) {
      reject(socket, '這是伺服器保留的訊息種類。');
      return;
    }
    socket.to(player.room).emit('custom', {
      type: message.type,
      data: message.data,
      from: player.id,
    });
  });

  socket.on('disconnect', () => {
    const player = players.get(socket.id);
    if (!player) return;
    players.delete(socket.id);
    emitRoster(player.room);
    emitPositions(player.room);
  });
});

const positionBroadcastTimer = setInterval(() => {
  const rooms = new Set([...players.values()].map(player => player.room));
  rooms.forEach(emitPositions);
}, 100);

server.listen(PORT, () => {
  console.log(`Multiplayer server listening on port ${PORT}`);
  if (!process.env.TEACHER_USER || !process.env.TEACHER_KEY) {
    console.warn('Teacher reset is disabled until TEACHER_USER and TEACHER_KEY are configured.');
  }
});

function shutdown() {
  clearInterval(positionBroadcastTimer);
  io.close(() => server.close(() => process.exit(0)));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
