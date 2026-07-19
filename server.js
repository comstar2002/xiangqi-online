/* 极简双人联网棋类服务器：静态文件 + WebSocket 房间对战（象棋 / 五子棋） */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const Xiangqi = require('./public/rules.js');
const Gomoku = require('./public/gomoku.js');

// ---- 命令行参数：--port / --host（兼容 npm run dev -- --port 7100）----
function argValue(name, fallback) {
  const i = process.argv.indexOf(name);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const PORT = Number(process.env.PORT || argValue('--port', 7100));
const HOST = process.env.HOST || argValue('--host', '0.0.0.0');

const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

const server = http.createServer((req, res) => {
  let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  if (urlPath === '/') urlPath = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, urlPath));
  if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});

// ---- 房间管理 ----
// 座位固定为 red（先手）/ black（后手）：象棋中 red=红方，五子棋中 red=执黑先手
const rooms = new Map(); // code -> room
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const GAMES = new Set(['xiangqi', 'gomoku']);

function makeCode() {
  let code;
  do {
    code = Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function newRoom(game) {
  return {
    game,
    board: game === 'gomoku' ? Gomoku.initialBoard() : Xiangqi.initialBoard(),
    turn: 'red',
    over: false,
    winner: null, // 'red' | 'black' | 'draw'
    players: { red: null, black: null },
    restartVotes: new Set(),
    undoVotes: new Set(),
    history: [], // 走子历史，用于悔棋还原
  };
}

function send(ws, msg) {
  if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

function broadcast(room, msg) {
  send(room.players.red, msg);
  send(room.players.black, msg);
}

function stateMsg(room) {
  return { t: 'start', game: room.game, board: room.board, turn: room.turn, over: room.over, winner: room.winner };
}

const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  let room = null;
  let roomCode = null;
  let myColor = null;

  function joinRoom(code) {
    const r = rooms.get(code);
    if (!r) return send(ws, { t: 'error', msg: '房间不存在，请检查房间号' });
    const slot = !r.players.red ? 'red' : !r.players.black ? 'black' : null;
    if (!slot) return send(ws, { t: 'error', msg: '房间已满' });
    room = r; roomCode = code; myColor = slot;
    r.players[slot] = ws;
    send(ws, { t: 'joined', room: code, color: slot, game: r.game });
    if (r.players.red && r.players.black) broadcast(r, stateMsg(r));
    else send(ws, { t: 'waiting' });
  }

  function handleMove(m) {
    if (!room.players.red || !room.players.black) return send(ws, { t: 'error', msg: '对手还未加入' });
    if (room.over) return send(ws, { t: 'error', msg: '本局已结束' });
    if (room.turn !== myColor) return send(ws, { t: 'error', msg: '还没轮到你走' });

    if (room.game === 'gomoku') {
      const { tr, tc } = m;
      const v = Gomoku.validateMove(room.board, tr, tc);
      if (!v.ok) return send(ws, { t: 'error', msg: v.reason });
      Gomoku.applyMove(room.board, tr, tc, myColor);
      room.history.push({ tr, tc, color: myColor });
      room.undoVotes.clear();
      room.turn = myColor === 'red' ? 'black' : 'red';
      if (Gomoku.checkWin(room.board, tr, tc)) { room.over = true; room.winner = myColor; }
      else if (Gomoku.isFull(room.board)) { room.over = true; room.winner = 'draw'; }
      broadcast(room, { t: 'move', fr: -1, fc: -1, tr, tc, turn: room.turn, over: room.over, winner: room.winner });
    } else {
      const { fr, fc, tr, tc } = m;
      const v = Xiangqi.validateMove(room.board, fr, fc, tr, tc, myColor);
      if (!v.ok) return send(ws, { t: 'error', msg: v.reason });
      const captured = Xiangqi.applyMove(room.board, fr, fc, tr, tc);
      room.history.push({ fr, fc, tr, tc, captured, color: myColor });
      room.undoVotes.clear();
      room.turn = myColor === 'red' ? 'black' : 'red';
      if (captured && captured.toUpperCase() === 'K') { room.over = true; room.winner = myColor; }
      broadcast(room, { t: 'move', fr, fc, tr, tc, turn: room.turn, over: room.over, winner: room.winner });
    }
  }

  function handleUndo() {
    if (!room.players.red || !room.players.black) return send(ws, { t: 'error', msg: '对手还未加入' });
    if (!room.history.length) return send(ws, { t: 'error', msg: '还没有可以悔的棋' });
    room.undoVotes.add(myColor);
    if (room.undoVotes.size < 2) return broadcast(room, { t: 'undo-vote', from: myColor });
    const last = room.history.pop();
    if (room.game === 'gomoku') {
      room.board[last.tr][last.tc] = null;
    } else {
      room.board[last.fr][last.fc] = room.board[last.tr][last.tc];
      room.board[last.tr][last.tc] = last.captured || null;
    }
    room.turn = last.color; // 轮到被悔棋的一方重新走
    room.over = false;
    room.winner = null;
    room.undoVotes.clear();
    broadcast(room, { t: 'undo-applied', board: room.board, turn: room.turn, over: room.over, winner: room.winner });
  }

  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }

    if (m.t === 'create') {
      const game = GAMES.has(m.game) ? m.game : 'xiangqi';
      const code = makeCode();
      rooms.set(code, newRoom(game));
      joinRoom(code);
    } else if (m.t === 'join') {
      joinRoom(String(m.room || '').toUpperCase().trim());
    } else if (m.t === 'move' && room) {
      handleMove(m);
    } else if (m.t === 'undo' && room) {
      handleUndo();
    } else if (m.t === 'restart' && room) {
      if (!room.players.red || !room.players.black) return send(ws, { t: 'error', msg: '对手还未加入' });
      room.restartVotes.add(myColor);
      if (room.restartVotes.size >= 2) {
        room.board = room.game === 'gomoku' ? Gomoku.initialBoard() : Xiangqi.initialBoard();
        room.turn = 'red';
        room.over = false;
        room.winner = null;
        room.restartVotes.clear();
        room.undoVotes.clear();
        room.history = [];
        broadcast(room, { t: 'restarted' });
        broadcast(room, stateMsg(room));
      } else {
        broadcast(room, { t: 'restart-vote', from: myColor });
      }
    }
  });

  ws.on('close', () => {
    if (!room) return;
    if (room.players[myColor] === ws) room.players[myColor] = null;
    room.restartVotes.clear();
    room.undoVotes.clear();
    const peer = myColor === 'red' ? 'black' : 'red';
    send(room.players[peer], { t: 'peer-left' });
    if (!room.players.red && !room.players.black && roomCode) rooms.delete(roomCode);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`棋类服务器已启动: http://localhost:${PORT}（象棋/五子棋）`);
});
