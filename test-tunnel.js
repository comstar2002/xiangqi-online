/* 通过公网隧道验证双人对弈 */
const WebSocket = require('ws');
const BASE = 'wss://flavor-sing-specified-mazda.trycloudflare.com';

class Client {
  constructor(name) {
    this.name = name;
    this.inbox = [];
    this.waiters = [];
    this.ws = new WebSocket(BASE);
    this.ready = new Promise((res, rej) => { this.ws.on('open', res); this.ws.on('error', rej); });
    this.ws.on('message', (raw) => {
      const m = JSON.parse(raw);
      const i = this.waiters.findIndex((w) => w.pred(m));
      if (i !== -1) this.waiters.splice(i, 1)[0].resolve(m);
      else this.inbox.push(m);
    });
  }
  send(o) { this.ws.send(JSON.stringify(o)); }
  wait(pred, ms = 8000) {
    const i = this.inbox.findIndex(pred);
    if (i !== -1) return Promise.resolve(this.inbox.splice(i, 1)[0]);
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(this.name + ' 等待超时')), ms);
      this.waiters.push({ pred, resolve: (m) => { clearTimeout(t); resolve(m); } });
    });
  }
  waitType(t) { return this.wait((m) => m.t === t); }
  close() { this.ws.close(); }
}

(async () => {
  const A = new Client('甲');
  await A.ready;
  A.send({ t: 'create' });
  const ja = await A.waitType('joined');
  console.log('✔ 甲创建房间', ja.room, '执', ja.color);

  const B = new Client('乙');
  await B.ready;
  B.send({ t: 'join', room: ja.room });
  const jb = await B.waitType('joined');
  console.log('✔ 乙加入房间，执', jb.color);
  await A.waitType('start');
  await B.waitType('start');
  console.log('✔ 双方收到开局');

  A.send({ t: 'move', fr: 7, fc: 1, tr: 7, tc: 4 }); // 炮二平五
  const mv = await B.waitType('move');
  console.log('✔ 甲走炮二平五，乙实时收到，轮到', mv.turn);

  B.send({ t: 'move', fr: 0, fc: 1, tr: 2, tc: 2 }); // 马8进7
  await A.waitType('move');
  console.log('✔ 乙走马8进7，甲实时收到');

  A.close(); B.close();
  console.log('\n公网隧道对弈验证全部通过');
  process.exit(0);
})().catch((e) => { console.error('✘', e.message); process.exit(1); });
