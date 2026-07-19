/* 客户端：选棋类大厅 + 象棋/五子棋对弈 */
(function () {
  const $ = (id) => document.getElementById(id);
  const canvas = $('board');
  const ctx = canvas.getContext('2d');

  const GAME_NAMES = { xiangqi: '象棋', gomoku: '五子棋' };

  let ws = null;
  let game = null;          // 'xiangqi' | 'gomoku'
  let selectedGame = null;  // 大厅选择的棋类
  let myColor = null;       // 'red'(先手) | 'black'(后手)
  let board = null;
  let turn = 'red';
  let over = false;
  let started = false;
  let selected = null;      // 象棋选中子 [r,c]
  let targets = [];         // 象棋合法落点
  let lastMove = null;      // {fr,fc,tr,tc}

  // 座位颜色 → 显示名称
  function colorName(color) {
    if (game === 'gomoku') return color === 'red' ? '黑方' : '白方';
    return color === 'red' ? '红方' : '黑方';
  }

  // ---------- 网络 ----------
  let wsQueue = [];
  function connect() {
    try {
      if (!location.host) throw new Error('no host');
      ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
    } catch {
      $('lobby-error').textContent = '无法连接服务器：请通过服务器地址访问（不要直接双击打开 html 文件）';
      return;
    }
    $('lobby-error').textContent = '正在连接服务器…';
    ws.onopen = () => {
      $('lobby-error').textContent = '';
      wsQueue.forEach((m) => ws.send(JSON.stringify(m)));
      wsQueue = [];
      const code = new URLSearchParams(location.search).get('room');
      if (code) send({ t: 'join', room: code });
    };
    ws.onmessage = (e) => handle(JSON.parse(e.data));
    ws.onclose = () => {
      setStatus('连接已断开，请刷新页面', 'wait');
      $('lobby-error').textContent = '与服务器断开，请刷新页面重试';
    };
    ws.onerror = () => {
      $('lobby-error').textContent = '连接失败：请确认服务器已启动';
    };
  }
  function send(obj) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
    else if (ws && ws.readyState === 0) wsQueue.push(obj);
    else $('lobby-error').textContent = '未连接服务器，请确认已启动后刷新页面';
  }

  function handle(m) {
    switch (m.t) {
      case 'joined':
        myColor = m.color;
        game = m.game || 'xiangqi';
        $('room-code').textContent = m.room;
        $('game-name').textContent = GAME_NAMES[game];
        document.title = GAME_NAMES[game] + ' · 双人对弈';
        $('lobby').classList.add('hidden');
        $('game').classList.remove('hidden');
        board = game === 'gomoku' ? GomokuRules.initialBoard() : XiangqiRules.initialBoard();
        started = false;
        render();
        setStatus('等待对手加入… 把邀请链接发给朋友吧', 'wait');
        break;
      case 'waiting':
        setStatus('等待对手加入…', 'wait');
        break;
      case 'start':
        board = m.board; turn = m.turn; over = m.over; started = true;
        if (m.game) game = m.game;
        selected = null; targets = []; lastMove = null;
        $('overlay').classList.add('hidden');
        if (over) showOverlay(m.winner);
        updateStatus();
        render();
        break;
      case 'move':
        if (game === 'gomoku') GomokuRules.applyMove(board, m.tr, m.tc, turn);
        else XiangqiRules.applyMove(board, m.fr, m.fc, m.tr, m.tc);
        lastMove = { fr: m.fr, fc: m.fc, tr: m.tr, tc: m.tc };
        turn = m.turn; over = m.over;
        selected = null; targets = [];
        if (m.over) showOverlay(m.winner);
        updateStatus();
        render();
        break;
      case 'restart-vote':
        flash(m.from === myColor ? '已发送重新开始请求，等待对方同意…' : '对方请求重新开始，点「重新开始」同意');
        break;
      case 'undo-vote':
        flash(m.from === myColor ? '已发送悔棋请求，等待对方同意…' : '对方请求悔棋，点「悔棋」同意');
        break;
      case 'undo-applied':
        board = m.board; turn = m.turn; over = m.over;
        selected = null; targets = []; lastMove = null;
        $('overlay').classList.add('hidden');
        updateStatus();
        render();
        flash('已悔棋，轮到' + colorName(m.turn));
        break;
      case 'restarted':
        $('overlay').classList.add('hidden');
        break;
      case 'peer-left':
        started = false;
        setStatus('对手已离开，等待 TA 重新加入…', 'wait');
        break;
      case 'error':
        if ($('game').classList.contains('hidden')) $('lobby-error').textContent = m.msg;
        else flash(m.msg);
        break;
    }
  }

  function showOverlay(winner) {
    const el = $('overlay-text');
    if (winner === 'draw') { el.textContent = '平局！'; el.style.color = '#ffd57e'; }
    else {
      el.textContent = colorName(winner) + '胜！';
      el.style.color = (winner === 'red' && game === 'xiangqi') ? '#ff6b5e' : '#ddd';
    }
    $('overlay').classList.remove('hidden');
  }

  function updateStatus() {
    if (!started) return;
    if (over) { setStatus('本局结束，点「重新开始」再来一局', 'wait'); return; }
    const me = colorName(myColor);
    if (turn === myColor) setStatus(`轮到你走（你执${me}）`, 'my');
    else setStatus(`等待对方走棋…（你执${me}）`, 'wait');
  }

  let flashTimer = null;
  function flash(text) {
    setStatus(text, 'wait');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(updateStatus, 2200);
  }
  function setStatus(text, cls) {
    const s = $('status');
    s.textContent = text;
    s.className = 'status ' + (cls || '');
  }

  // ==================== 象棋 ====================
  const MARGIN = 40, CELL = 60, PIECE_R = 26;
  const GLYPH = {
    R: '車', N: '馬', B: '相', A: '仕', K: '帥', C: '炮', P: '兵',
    r: '車', n: '馬', b: '象', a: '士', k: '將', c: '砲', p: '卒',
  };

  function toDisplay(r, c) { return myColor === 'black' ? [9 - r, 8 - c] : [r, c]; }
  function toBoard(dr, dc) { return myColor === 'black' ? [9 - dr, 8 - dc] : [dr, dc]; }
  const px = (c) => MARGIN + c * CELL;
  const py = (r) => MARGIN + r * CELL;

  function renderXiangqi() {
    drawXiangqiGrid();
    if (lastMove) {
      for (const [r, c] of [[lastMove.fr, lastMove.fc], [lastMove.tr, lastMove.tc]]) {
        const [dr, dc] = toDisplay(r, c);
        ctx.strokeStyle = '#2e86de';
        ctx.lineWidth = 3;
        ctx.strokeRect(px(dc) - PIECE_R - 3, py(dr) - PIECE_R - 3, (PIECE_R + 3) * 2, (PIECE_R + 3) * 2);
      }
    }
    for (let r = 0; r < 10; r++)
      for (let c = 0; c < 9; c++)
        if (board[r][c]) drawPiece(r, c, board[r][c]);
    if (selected) {
      const [dr, dc] = toDisplay(selected[0], selected[1]);
      ctx.strokeStyle = '#27ae60';
      ctx.lineWidth = 3;
      ctx.strokeRect(px(dc) - PIECE_R - 4, py(dr) - PIECE_R - 4, (PIECE_R + 4) * 2, (PIECE_R + 4) * 2);
      ctx.fillStyle = 'rgba(39,174,96,.85)';
      for (const [r, c] of targets) {
        const [tr, tc] = toDisplay(r, c);
        ctx.beginPath();
        ctx.arc(px(tc), py(tr), board[r][c] ? 10 : 7, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawXiangqiGrid() {
    ctx.strokeStyle = '#5a4020';
    ctx.lineWidth = 1.5;
    for (let r = 0; r < 10; r++) line(px(0), py(r), px(8), py(r));
    for (let c = 0; c < 9; c++) {
      if (c === 0 || c === 8) line(px(c), py(0), px(c), py(9));
      else { line(px(c), py(0), px(c), py(4)); line(px(c), py(5), px(c), py(9)); }
    }
    ctx.lineWidth = 3;
    ctx.strokeRect(px(0) - 6, py(0) - 6, CELL * 8 + 12, CELL * 9 + 12);
    ctx.lineWidth = 1.5;
    line(px(3), py(0), px(5), py(2)); line(px(5), py(0), px(3), py(2));
    line(px(3), py(7), px(5), py(9)); line(px(5), py(7), px(3), py(9));
    ctx.fillStyle = '#5a4020';
    ctx.font = '34px KaiTi, STKaiti, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const ry = (py(4) + py(5)) / 2;
    ctx.fillText('楚  河', px(2), ry);
    ctx.fillText('漢  界', px(6), ry);
    const stars = [[2,1],[2,7],[7,1],[7,7],[3,0],[3,2],[3,4],[3,6],[3,8],[6,0],[6,2],[6,4],[6,6],[6,8]];
    ctx.lineWidth = 1.5;
    for (const [r, c] of stars) starMarks(px(c), py(r), c);
  }

  function starMarks(x, y, c) {
    const g = 5, l = 9;
    const dirs = [];
    if (c > 0) dirs.push([-1, -1], [-1, 1]);
    if (c < 8) dirs.push([1, -1], [1, 1]);
    for (const [sx, sy] of dirs) {
      line(x + sx * g, y + sy * g, x + sx * (g + l), y + sy * g);
      line(x + sx * g, y + sy * g, x + sx * g, y + sy * (g + l));
    }
  }

  function drawPiece(r, c, p) {
    const [dr, dc] = toDisplay(r, c);
    const x = px(dc), y = py(dr);
    const red = p === p.toUpperCase();
    ctx.beginPath();
    ctx.arc(x, y, PIECE_R, 0, Math.PI * 2);
    ctx.fillStyle = '#f8e6c0';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = red ? '#b03a2e' : '#222';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, PIECE_R - 4, 0, Math.PI * 2);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = red ? '#b03a2e' : '#222';
    ctx.font = `bold 30px KaiTi, STKaiti, "Microsoft YaHei", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(GLYPH[p], x, y + 1);
  }

  function clickXiangqi(r, c) {
    if (selected && targets.some(([tr, tc]) => tr === r && tc === c)) {
      send({ t: 'move', fr: selected[0], fc: selected[1], tr: r, tc: c });
      return;
    }
    const p = board[r][c];
    if (p && XiangqiRules.colorOf(p) === myColor) {
      selected = [r, c];
      targets = XiangqiRules.legalMoves(board, r, c);
    } else {
      selected = null;
      targets = [];
    }
    render();
  }

  // ==================== 五子棋 ====================
  const G_CELL = 36, G_SIZE = 15, G_R = 16;
  const G_OX = (560 - G_CELL * (G_SIZE - 1)) / 2;   // 28
  const G_OY = (620 - G_CELL * (G_SIZE - 1)) / 2;   // 58
  const gx = (c) => G_OX + c * G_CELL;
  const gy = (r) => G_OY + r * G_CELL;

  function renderGomoku() {
    ctx.strokeStyle = '#5a4020';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < G_SIZE; i++) {
      line(gx(0), gy(i), gx(G_SIZE - 1), gy(i));
      line(gx(i), gy(0), gx(i), gy(G_SIZE - 1));
    }
    ctx.lineWidth = 3;
    ctx.strokeRect(gx(0) - 6, gy(0) - 6, G_CELL * (G_SIZE - 1) + 12, G_CELL * (G_SIZE - 1) + 12);
    // 星位
    ctx.fillStyle = '#5a4020';
    for (const [r, c] of [[3, 3], [3, 11], [7, 7], [11, 3], [11, 11]]) {
      ctx.beginPath();
      ctx.arc(gx(c), gy(r), 4, 0, Math.PI * 2);
      ctx.fill();
    }
    // 棋子
    for (let r = 0; r < G_SIZE; r++)
      for (let c = 0; c < G_SIZE; c++)
        if (board[r][c]) drawStone(r, c, board[r][c]);
    // 最后一手标记
    if (lastMove && board[lastMove.tr][lastMove.tc]) {
      const x = gx(lastMove.tc), y = gy(lastMove.tr);
      ctx.strokeStyle = board[lastMove.tr][lastMove.tc] === 'red' ? '#ff5a4e' : '#e74c3c';
      ctx.lineWidth = 2;
      ctx.strokeRect(x - 6, y - 6, 12, 12);
    }
  }

  function drawStone(r, c, seat) {
    const x = gx(c), y = gy(r);
    const isBlackStone = seat === 'red'; // red 座位执黑
    ctx.beginPath();
    ctx.arc(x, y, G_R, 0, Math.PI * 2);
    ctx.fillStyle = isBlackStone ? '#1c1c1c' : '#f5f5f5';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = isBlackStone ? '#000' : '#999';
    ctx.stroke();
  }

  function clickGomoku(clientX, clientY, rect) {
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x = (clientX - rect.left) * scaleX;
    const y = (clientY - rect.top) * scaleY;
    const c = Math.round((x - G_OX) / G_CELL);
    const r = Math.round((y - G_OY) / G_CELL);
    if (r < 0 || r >= G_SIZE || c < 0 || c >= G_SIZE) return;
    if (Math.abs(x - gx(c)) > G_CELL * 0.55 || Math.abs(y - gy(r)) > G_CELL * 0.55) return;
    if (board[r][c]) { flash('此处已有棋子'); return; }
    send({ t: 'move', tr: r, tc: c });
  }

  // ==================== 通用 ====================
  function line(x1, y1, x2, y2) {
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }

  function render() {
    if (!board) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (game === 'gomoku') renderGomoku();
    else renderXiangqi();
  }

  canvas.addEventListener('click', (e) => {
    if (!started || over || !board) return;
    if (turn !== myColor) { flash('还没轮到你走'); return; }
    const rect = canvas.getBoundingClientRect();
    if (game === 'gomoku') {
      clickGomoku(e.clientX, e.clientY, rect);
      return;
    }
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const dc = Math.round(((e.clientX - rect.left) * scaleX - MARGIN) / CELL);
    const dr = Math.round(((e.clientY - rect.top) * scaleY - MARGIN) / CELL);
    if (dr < 0 || dr > 9 || dc < 0 || dc > 8) return;
    clickXiangqi(...toBoard(dr, dc));
  });

  // ---------- 大厅与按钮 ----------
  document.querySelectorAll('.game-card').forEach((btn) => {
    btn.onclick = () => {
      selectedGame = btn.dataset.game;
      $('chosen-game').textContent = GAME_NAMES[selectedGame];
      $('game-select').classList.add('hidden');
      $('room-actions').classList.remove('hidden');
      $('lobby-error').textContent = '';
    };
  });
  $('btn-back').onclick = () => {
    $('room-actions').classList.add('hidden');
    $('game-select').classList.remove('hidden');
    $('lobby-error').textContent = '';
  };
  $('btn-create').onclick = () => send({ t: 'create', game: selectedGame || 'xiangqi' });
  $('btn-join').onclick = () => {
    const code = $('join-code').value.trim();
    if (code.length !== 4) { $('lobby-error').textContent = '请输入 4 位房间号'; return; }
    send({ t: 'join', room: code });
  };
  $('join-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btn-join').click(); });
  $('btn-copy').onclick = () => {
    const link = location.origin + '/?room=' + $('room-code').textContent;
    navigator.clipboard.writeText(link).then(() => flash('邀请链接已复制，发给朋友即可'));
  };
  $('btn-restart').onclick = () => send({ t: 'restart' });
  $('btn-undo').onclick = () => {
    if (!started) { flash('对手还未加入'); return; }
    send({ t: 'undo' });
  };

  connect();
})();
