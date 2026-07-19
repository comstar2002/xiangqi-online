/* 端到端测试：起服务器 + 两个 WebSocket 客户端模拟完整对弈 */
const { spawn } = require('child_process');
const http = require('http');
const WebSocket = require('ws');
const Rules = require('./public/rules.js');

const PORT = 7891;
let passed = 0;
function assert(cond, name) {
  if (cond) { passed++; console.log('  ✔ ' + name); }
  else { console.error('  ✘ ' + name); process.exitCode = 1; }
}

class Client {
  constructor(name) {
    this.name = name;
    this.inbox = [];
    this.waiters = [];
    this.ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
    this.ready = new Promise((resolve) => this.ws.on('open', resolve));
    this.ws.on('message', (raw) => {
      const m = JSON.parse(raw);
      const i = this.waiters.findIndex((w) => w.pred(m));
      if (i !== -1) this.waiters.splice(i, 1)[0].resolve(m);
      else this.inbox.push(m);
    });
  }
  send(o) { this.ws.send(JSON.stringify(o)); }
  wait(pred, ms = 3000) {
    const i = this.inbox.findIndex(pred);
    if (i !== -1) return Promise.resolve(this.inbox.splice(i, 1)[0]);
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(this.name + ' 等待消息超时')), ms);
      this.waiters.push({ pred, resolve: (m) => { clearTimeout(t); resolve(m); } });
    });
  }
  waitType(t) { return this.wait((m) => m.t === t); }
  close() { this.ws.close(); }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  // 1. 规则单元测试
  console.log('规则测试:');
  const b = Rules.initialBoard();
  assert(Rules.validateMove(b, 7, 1, 7, 4, 'red').ok, '炮二平五合法');
  assert(!Rules.validateMove(b, 6, 0, 4, 0, 'red').ok, '兵不能走两步');
  assert(Rules.validateMove(b, 9, 1, 7, 2, 'red').ok, '马二进三合法');
  assert(!Rules.validateMove(b, 9, 1, 7, 2, 'black').ok, '红方不能走黑棋');
  assert(Rules.validateMove(b, 0, 1, 2, 2, 'black').ok, '黑马8进7合法');
  assert(Rules.validateMove(b, 9, 6, 7, 4, 'red').ok, '相六进四合法');
  assert(!Rules.validateMove(b, 9, 6, 8, 5, 'red').ok, '相不能斜走一步');
  const rb = Array.from({ length: 10 }, () => Array(9).fill(null));
  rb[5][2] = 'B'; rb[0][4] = 'k'; rb[9][4] = 'K';
  assert(!Rules.validateMove(rb, 5, 2, 3, 4, 'red').ok, '相不能过河');
  rb[4][1] = 'n';
  assert(!Rules.validateMove(rb, 5, 2, 3, 0, 'red').ok, '塞象眼不能走');
  assert(!Rules.validateMove(b, 7, 1, 2, 1, 'red').ok, '炮无炮架不能吃子');
  assert(Rules.validateMove(b, 7, 1, 0, 1, 'red').ok, '炮隔一子吃子合法');
  // 飞将测试：构造照面局面
  const fb = Array.from({ length: 10 }, () => Array(9).fill(null));
  fb[0][4] = 'k'; fb[9][4] = 'K';
  assert(Rules.generalsFacing(fb), '两将照面检测');
  assert(Rules.validateMove(fb, 9, 4, 0, 4, 'red').ok, '飞将可直接吃将');
  fb[5][4] = 'R';
  assert(!Rules.validateMove(fb, 5, 4, 5, 3, 'red').ok, '走开遮挡子造成照面属违规');

  // 2. 启动服务器
  console.log('服务器与双人对弈测试:');
  const server = spawn(process.execPath, ['server.js', '--port', String(PORT)], { cwd: __dirname });
  server.stdout.on('data', () => {});
  server.stderr.on('data', (d) => console.error('[server]', String(d)));
  await sleep(700);

  // 静态页面
  const html = await new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${PORT}/`, (res) => {
      let s = '';
      res.on('data', (d) => (s += d));
      res.on('end', () => resolve(s));
    }).on('error', reject);
  });
  assert(html.includes('双人对弈'), '首页可访问');

  // 3. 双人对弈
  const A = new Client('A');
  await A.ready;
  A.send({ t: 'create' });
  const ja = await A.waitType('joined');
  assert(ja.color === 'red' && ja.room.length === 4, 'A 创建房间成为红方, 房间号 ' + ja.room);
  await A.waitType('waiting');

  const B = new Client('B');
  await B.ready;
  B.send({ t: 'join', room: ja.room });
  const jb = await B.waitType('joined');
  assert(jb.color === 'black', 'B 加入成为黑方');
  const start = await A.waitType('start');
  await B.waitType('start');
  assert(start.turn === 'red' && start.board[9][4] === 'K', '开局红先，棋盘正确');

  // 房间满
  const C = new Client('C');
  await C.ready;
  C.send({ t: 'join', room: ja.room });
  const je = await C.waitType('error');
  assert(je.msg.includes('满'), '第三人加入被拒');

  // 黑方抢跑
  B.send({ t: 'move', fr: 0, fc: 1, tr: 2, tc: 2 });
  assert((await B.waitType('error')).msg.includes('轮'), '未轮到走棋被拒');

  // 红 炮二平五
  A.send({ t: 'move', fr: 7, fc: 1, tr: 7, tc: 4 });
  const mv1 = await B.waitType('move');
  await A.waitType('move');
  assert(mv1.fr === 7 && mv1.tc === 4 && mv1.turn === 'black' && !mv1.over, '红走炮广播正确');

  // 红方非法走法
  A.send({ t: 'move', fr: 6, fc: 0, tr: 4, tc: 0 });
  assert(!(await A.waitType('error')) === false, '非法走法收到错误');

  // 黑 马8进7
  B.send({ t: 'move', fr: 0, fc: 1, tr: 2, tc: 2 });
  const mv2 = await A.waitType('move');
  await B.waitType('move');
  assert(mv2.fr === 0 && mv2.tr === 2 && mv2.turn === 'red', '黑走马广播正确');

  // 重新开始（双方确认）
  A.send({ t: 'restart' });
  await A.waitType('restart-vote');
  B.send({ t: 'restart' });
  await A.waitType('restarted');
  await B.waitType('restarted');
  const s2 = await A.waitType('start');
  assert(s2.turn === 'red' && s2.board[7][1] === 'C' && s2.board[0][1] === 'n', '重新开始后棋盘复位');

  // 断线通知
  B.close();
  await A.waitType('peer-left');
  assert(true, '对手断线收到通知');

  // 4. 五子棋对弈
  console.log('五子棋测试:');
  const D = new Client('D');
  await D.ready;
  D.send({ t: 'create', game: 'gomoku' });
  const jd = await D.waitType('joined');
  assert(jd.color === 'red' && jd.game === 'gomoku', 'D 创建五子棋房间执黑(先手)');
  const E = new Client('E');
  await E.ready;
  E.send({ t: 'join', room: jd.room });
  const je2 = await E.waitType('joined');
  assert(je2.game === 'gomoku', 'E 加入五子棋房间');
  const gs = await D.waitType('start');
  await E.waitType('start');
  assert(gs.game === 'gomoku' && gs.board.length === 15 && gs.turn === 'red', '五子棋开局 15x15 黑先');

  // 白方抢跑
  E.send({ t: 'move', tr: 0, tc: 0 });
  assert((await E.waitType('error')).msg.includes('轮'), '五子棋未轮到走棋被拒');

  const seq = [
    [D, 7, 3], [E, 0, 0],
    [D, 7, 4], [E, 0, 1],
    [D, 7, 5], [E, 0, 2],
    [D, 7, 6],
  ];
  for (const [P, r, c] of seq) {
    P.send({ t: 'move', tr: r, tc: c });
    const mv = await D.waitType('move');
    await E.waitType('move');
    assert(mv.tr === r && mv.tc === c && !mv.over, `落子 (${r},${c}) 广播正确`);
  }
  // 落子在已有棋子的位置
  E.send({ t: 'move', tr: 7, tc: 6 });
  assert((await E.waitType('error')).msg.includes('已有棋子'), '重复落子被拒');
  // 白方继续，黑方五连获胜
  E.send({ t: 'move', tr: 0, tc: 3 });
  await D.waitType('move'); await E.waitType('move');
  D.send({ t: 'move', tr: 7, tc: 7 });
  const fin = await D.waitType('move');
  await E.waitType('move');
  assert(fin.over && fin.winner === 'red', '黑方五连获胜判定正确');
  // 终局后不能继续走
  E.send({ t: 'move', tr: 1, tc: 1 });
  assert((await E.waitType('error')).msg.includes('结束'), '终局后拒绝走棋');
  D.close(); E.close();

  // 5. 悔棋（象棋）
  console.log('悔棋测试:');
  const F = new Client('F'); await F.ready;
  F.send({ t: 'create' });
  const jf = await F.waitType('joined');
  const G = new Client('G'); await G.ready;
  G.send({ t: 'join', room: jf.room });
  await G.waitType('joined');
  await F.waitType('start'); await G.waitType('start');
  F.send({ t: 'undo' });
  assert((await F.waitType('error')).msg.includes('还没有'), '无棋可悔提示');
  F.send({ t: 'move', fr: 7, fc: 1, tr: 7, tc: 4 }); // 炮二平五
  await F.waitType('move'); await G.waitType('move');
  F.send({ t: 'undo' });
  const uv = await G.waitType('undo-vote');
  assert(uv.from === 'red', '对方收到悔棋请求');
  G.send({ t: 'undo' }); // 对方同意
  const ua = await F.waitType('undo-applied');
  await G.waitType('undo-applied');
  assert(ua.turn === 'red' && ua.board[7][1] === 'C' && !ua.board[7][4], '象棋悔棋还原棋盘、轮回落子方');
  F.close(); G.close();

  // 6. 悔棋（五子棋）
  const H = new Client('H'); await H.ready;
  H.send({ t: 'create', game: 'gomoku' });
  const jh = await H.waitType('joined');
  const I = new Client('I'); await I.ready;
  I.send({ t: 'join', room: jh.room });
  await I.waitType('joined');
  await H.waitType('start'); await I.waitType('start');
  H.send({ t: 'move', tr: 7, tc: 7 });
  await H.waitType('move'); await I.waitType('move');
  H.send({ t: 'undo' });
  await I.waitType('undo-vote');
  I.send({ t: 'undo' });
  const gu = await H.waitType('undo-applied');
  assert(gu.turn === 'red' && !gu.board[7][7], '五子棋悔棋还原棋盘');
  H.close(); I.close();

  A.close(); C.close();
  server.kill();
  console.log(`\n共 ${passed} 项断言${process.exitCode ? '，存在失败' : '，全部通过'}`);
  process.exit(process.exitCode || 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
