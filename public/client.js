/* 客户端：大厅 + 棋盘对弈 */
(function () {
  const $ = (id) => document.getElementById(id);
  const canvas = $('board');
  const ctx = canvas.getContext('2d');

  const MARGIN = 40, CELL = 60, PIECE_R = 26;
  const GLYPH = {
    R: '車', N: '馬', B: '相', A: '仕', K: '帥', C: '炮', P: '兵',
    r: '車', n: '馬', b: '象', a: '士', k: '將', c: '砲', p: '卒',
  };

  let ws = null;
  let myColor = null;
  let board = null;
  let turn = 'red';
  let over = false;
  let started = false;
  let selected = null;      // [r,c]
  let targets = [];         // [[r,c],...]
  let lastMove = null;      // {fr,fc,tr,tc}

  // ---------- 网络 ----------
  let wsQueue = [];
  function connect() {
    let url;
    try {
      if (!location.host) throw new Error('no host');
      url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
      ws = new WebSocket(url);
    } catch {
      $('lobby-error').textContent = '无法连接服务器：请通过 http://localhost:7100 访问（不要直接双击打开 html 文件）';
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
      $('lobby-error').textContent = '连接失败：请确认服务器已启动（npm run dev）';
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
        $('room-code').textContent = m.room;
        $('lobby').classList.add('hidden');
        $('game').classList.remove('hidden');
        board = XiangqiRules.initialBoard(); // 立即画出棋盘，不等对手
        started = false;
        render();
        setStatus('等待对手加入… 把邀请链接发给朋友吧', 'wait');
        break;
      case 'waiting':
        setStatus('等待对手加入…', 'wait');
        break;
      case 'start':
        board = m.board; turn = m.turn; over = m.over; started = true;
        selected = null; targets = []; lastMove = null;
        $('overlay').classList.add('hidden');
        if (over) showOverlay(m.winner);
        updateStatus();
        render();
        break;
      case 'move':
        XiangqiRules.applyMove(board, m.fr, m.fc, m.tr, m.tc);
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
    $('overlay-text').textContent = winner === 'red' ? '红方胜！' : '黑方胜！';
    $('overlay-text').style.color = winner === 'red' ? '#ff6b5e' : '#ddd';
    $('overlay').classList.remove('hidden');
  }

  function updateStatus() {
    if (!started) return;
    if (over) { setStatus('本局结束，点「重新开始」再来一局', 'wait'); return; }
    const me = myColor === 'red' ? '红方' : '黑方';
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

  // ---------- 坐标变换（黑方视角翻转棋盘）----------
  function toDisplay(r, c) { return myColor === 'black' ? [9 - r, 8 - c] : [r, c]; }
  function toBoard(dr, dc) { return myColor === 'black' ? [9 - dr, 8 - dc] : [dr, dc]; }
  const px = (c) => MARGIN + c * CELL;
  const py = (r) => MARGIN + r * CELL;

  // ---------- 绘制 ----------
  function render() {
    if (!board) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawGrid();
    // 上一步高亮
    if (lastMove) {
      for (const [r, c] of [[lastMove.fr, lastMove.fc], [lastMove.tr, lastMove.tc]]) {
        const [dr, dc] = toDisplay(r, c);
        ctx.strokeStyle = '#2e86de';
        ctx.lineWidth = 3;
        ctx.strokeRect(px(dc) - PIECE_R - 3, py(dr) - PIECE_R - 3, (PIECE_R + 3) * 2, (PIECE_R + 3) * 2);
      }
    }
    // 棋子
    for (let r = 0; r < 10; r++)
      for (let c = 0; c < 9; c++)
        if (board[r][c]) drawPiece(r, c, board[r][c]);
    // 选中与落点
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

  function drawGrid() {
    ctx.strokeStyle = '#5a4020';
    ctx.lineWidth = 1.5;
    for (let r = 0; r < 10; r++) line(px(0), py(r), px(8), py(r));
    for (let c = 0; c < 9; c++) {
      if (c === 0 || c === 8) line(px(c), py(0), px(c), py(9));
      else { line(px(c), py(0), px(c), py(4)); line(px(c), py(5), px(c), py(9)); }
    }
    // 外框加粗
    ctx.lineWidth = 3;
    ctx.strokeRect(px(0) - 6, py(0) - 6, CELL * 8 + 12, CELL * 9 + 12);
    // 九宫斜线
    ctx.lineWidth = 1.5;
    line(px(3), py(0), px(5), py(2)); line(px(5), py(0), px(3), py(2));
    line(px(3), py(7), px(5), py(9)); line(px(5), py(7), px(3), py(9));
    // 楚河汉界
    ctx.fillStyle = '#5a4020';
    ctx.font = '34px KaiTi, STKaiti, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const ry = (py(4) + py(5)) / 2;
    ctx.fillText('楚  河', px(2), ry);
    ctx.fillText('漢  界', px(6), ry);
    // 炮位/兵位标记
    const stars = [[2,1],[2,7],[7,1],[7,7],[3,0],[3,2],[3,4],[3,6],[3,8],[6,0],[6,2],[6,4],[6,6],[6,8]];
    ctx.lineWidth = 1.5;
    for (const [r, c] of stars) starMarks(px(c), py(r), r, c);
  }

  function starMarks(x, y, r, c) {
    const g = 5, l = 9;
    const dirs = [];
    if (c > 0) dirs.push([-1, -1], [-1, 1]);
    if (c < 8) dirs.push([1, -1], [1, 1]);
    for (const [sx, sy] of dirs) {
      line(x + sx * g, y + sy * g, x + sx * (g + l), y + sy * g);
      line(x + sx * g, y + sy * g, x + sx * g, y + sy * (g + l));
    }
  }

  function line(x1, y1, x2, y2) {
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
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

  // ---------- 走棋交互 ----------
  canvas.addEventListener('click', (e) => {
    if (!started || over || !board) return;
    if (turn !== myColor) { flash('还没轮到你走'); return; }
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const dc = Math.round(((e.clientX - rect.left) * scaleX - MARGIN) / CELL);
    const dr = Math.round(((e.clientY - rect.top) * scaleY - MARGIN) / CELL);
    if (dr < 0 || dr > 9 || dc < 0 || dc > 8) return;
    const [r, c] = toBoard(dr, dc);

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
  });

  // ---------- 大厅与按钮 ----------
  $('btn-create').onclick = () => send({ t: 'create' });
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

  connect();
})();
