const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const bodyParser = require('body-parser');
const Database = require('better-sqlite3');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'change_this_secret';
const PORT = process.env.PORT || process.env.PORT || 4000;

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(cors());
app.use(bodyParser.json());

// SQLite DB (data.sqlite)
const db = new Database('data.sqlite');
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_number TEXT UNIQUE NOT NULL,
    username TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT DEFAULT 'user',
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_usernum TEXT,
    receiver_usernum TEXT,
    content TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );
`);

function signToken(user){ return jwt.sign({ id: user.id, role: user.role, user_number: user.user_number }, JWT_SECRET, { expiresIn: '7d' }); }
function verifyToken(token){ return jwt.verify(token, JWT_SECRET); }

app.post('/api/register', async (req, res) => {
  const { username, user_number, password } = req.body;
  if (!username || !user_number || !password) return res.status(400).json({ error: 'missing fields' });
  if (!/^[0-9]{8}$/.test(user_number)) return res.status(400).json({ error: 'user_number must be 8 digits' });
  const exists = db.prepare('SELECT id FROM users WHERE user_number = ?').get(user_number);
  if (exists) return res.status(409).json({ error: 'user_number_taken' });
  const hash = await bcrypt.hash(password, 10);
  const info = db.prepare('INSERT INTO users (user_number, username, password_hash) VALUES (?, ?, ?)').run(user_number, username, hash);
  const user = db.prepare('SELECT id, user_number, username, role FROM users WHERE id = ?').get(info.lastInsertRowid);
  const token = signToken(user);
  res.json({ user, token });
});

app.post('/api/login', async (req, res) => {
  const { user_number, password } = req.body;
  if (!user_number || !password) return res.status(400).json({ error: 'missing' });
  const user = db.prepare('SELECT id, user_number, username, password_hash, role FROM users WHERE user_number = ?').get(user_number);
  if (!user) return res.status(404).json({ error: 'not_found' });
  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) return res.status(401).json({ error: 'invalid' });
  const token = signToken(user);
  res.json({ user: { id: user.id, user_number: user.user_number, username: user.username, role: user.role }, token });
});

app.get('/api/lookup/:user_number', (req, res) => {
  const user = db.prepare('SELECT id, user_number, username FROM users WHERE user_number = ?').get(req.params.user_number);
  if (!user) return res.status(404).json({ error: 'not_found' });
  res.json({ user });
});

function requireAdmin(req, res, next){
  const auth = req.headers.authorization?.split(' ')[1];
  if (!auth) return res.status(401).json({ error:'missing' });
  try {
    const p = verifyToken(auth);
    if (p.role !== 'admin') return res.status(403).json({ error:'forbidden' });
    req.user = p; next();
  } catch(e){ return res.status(401).json({ error:'invalid' }); }
}

app.get('/api/admin/messages', requireAdmin, (req, res) => {
  const rows = db.prepare('SELECT * FROM messages ORDER BY created_at DESC LIMIT 1000').all();
  res.json({ messages: rows });
});

app.get('/api/health', (req, res) => res.json({ ok: true }));

// Socket.IO
const socketsByUser = {};

io.on('connection', (socket) => {
  console.log('socket connected', socket.id);

  socket.on('register-socket', ({ user_number, token }) => {
    try { if (token) verifyToken(token); } catch(e){ }
    if (!user_number) return;
    socketsByUser[user_number] = socket.id;
    socket.user_number = user_number;
    io.emit('presence', { user_number, online: true });
  });

  socket.on('call-user', ({ to_user_number, offer, from_user_number }) => {
    const targetSocket = socketsByUser[to_user_number];
    if (!targetSocket) { socket.emit('user-offline', { to_user_number }); return; }
    io.to(targetSocket).emit('incoming-call', { from_user_number, offer });
  });

  socket.on('answer-call', ({ to_user_number, answer, from_user_number }) => {
    const targetSocket = socketsByUser[to_user_number];
    if (targetSocket) io.to(targetSocket).emit('call-answered', { from_user_number, answer });
  });

  socket.on('ice-candidate', ({ to_user_number, candidate }) => {
    const targetSocket = socketsByUser[to_user_number];
    if (targetSocket) io.to(targetSocket).emit('ice-candidate', { from_user_number: socket.user_number, candidate });
  });

  socket.on('send-message', ({ to_user_number, from_user_number, content }) => {
    db.prepare('INSERT INTO messages (sender_usernum, receiver_usernum, content) VALUES (?, ?, ?)').run(from_user_number, to_user_number, content);
    const targetSocket = socketsByUser[to_user_number];
    if (targetSocket) io.to(targetSocket).emit('message', { from_user_number, content });
  });

  socket.on('disconnect', () => {
    if (socket.user_number) {
      delete socketsByUser[socket.user_number];
      io.emit('presence', { user_number: socket.user_number, online: false });
    }
  });
});

server.listen(PORT, ()=> console.log('Server listening', PORT));
