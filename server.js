// Сервер арены: раздаёт arena2.html и синхронизирует зрителей по WebSocket.
// Запуск:  npm i ws  &&  node server.js   ->  http://localhost:8000
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const PORT = process.env.PORT || 8000, NS = 11040; // NS = число мест в арене (как в arena2.html)
const players = new Map();
let nid = 1;

const http_ = http.createServer((q, r) => {
  fs.readFile(path.join(__dirname, 'arena2.html'), (e, d) => {
    if (e) { r.writeHead(500); return r.end('arena2.html не найден рядом с server.js'); }
    r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); r.end(d);
  });
});
const wss = new WebSocketServer({ server: http_ });
const int = (v, a, b) => Math.min(b, Math.max(a, Number.isInteger(v) ? v : a));
const clean = a => ({
  skin: int(a && a.skin, 0, 7), hair: int(a && a.hair, 0, 4), team: int(a && a.team, 0, 5), hat: int(a && a.hat, 0, 4),
  hcol: /^#[0-9a-f]{6}$/i.test(a && a.hcol) ? a.hcol : '#3b2a20',
  name: String((a && a.name) || 'Fan').replace(/[<>]/g, '').slice(0, 10) || 'Fan'
});
const cleanStream = s => (s && ['twitch', 'kick', 'youtube'].includes(s.p) && typeof s.v === 'string' && s.v.trim()) ? { p: s.p, v: s.v.trim().slice(0, 120) } : null;
const busy = (s, me) => [...players.values()].some(p => p !== me && p.seat === s);
const valid = s => Number.isInteger(s) && s >= 0 && s < NS;
const send = (ws, m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
const bc = (m, ex) => wss.clients.forEach(c => c !== ex && send(c, m));

wss.on('connection', ws => {
  send(ws, { t: 'init', players: [...players.values()] }); // лобби: видно, кто где сидит
  ws.on('message', d => {
    let m; try { m = JSON.parse(d); } catch (e) { return; }
    if (m.t === 'enter' && !ws.pid) {
      if (players.size >= NS) return ws.close();
      let s = m.seat; if (!valid(s) || busy(s)) do s = Math.floor(Math.random() * NS); while (busy(s));
      const p = { id: ws.pid = nid++, av: clean(m.av), seat: s, x: 0, z: 0, ry: 0, stream: cleanStream(m.stream) }; players.set(p.id, p);
      send(ws, { t: 'entered', id: p.id, seat: p.seat });
      return bc({ t: 'join', p }, ws);
    }
    const p = players.get(ws.pid); if (!p) return;
    if (m.t === 'seat' && m.seat === -1) { p.seat = -1; bc({ t: 'seat', id: p.id, seat: -1 }, ws); }
    else if (m.t === 'stream') { p.stream = cleanStream({ p: m.p, v: m.v }); bc({ t: 'stream', id: p.id, p: p.stream && p.stream.p, v: p.stream && p.stream.v }, ws); }
    else if (m.t === 'move') { const f = v => Math.max(-120, Math.min(120, +v || 0)); p.x = f(m.x); p.z = f(m.z); p.ry = +m.ry || 0; p.y = Math.max(0, Math.min(5, +m.y || 0)); bc({ t: 'move', id: p.id, x: p.x, z: p.z, ry: p.ry, y: p.y }, ws); }
    else if (m.t === 'chat') { const now = Date.now(); if (now - (ws.lastChat || 0) < 600) return; ws.lastChat = now; const text = String(m.text || '').replace(/[<>]/g, '').trim().slice(0, 120); if (text) bc({ t: 'chat', id: p.id, name: p.av.name, text }, ws); }
    else if (m.t === 'seat') {
      if (valid(m.seat) && !busy(m.seat, p)) { p.seat = m.seat; bc({ t: 'seat', id: p.id, seat: p.seat }, ws); }
      else send(ws, { t: 'seat', id: p.id, seat: p.seat }); // место занято — остаёмся на прежнем
    } else if (m.t === 'av') { p.av = clean(m.av); bc({ t: 'av', id: p.id, av: p.av }, ws); }
    else if (m.t === 'emote') bc({ t: 'emote', id: p.id, k: ['cheer', 'clap', 'fire', 'wave', 'like', 'heart', 'dance', 'facepalm', 'point', 'whistle'].includes(m.k) ? m.k : 'cheer' }, ws);
  });
  ws.on('close', () => { if (players.delete(ws.pid)) bc({ t: 'leave', id: ws.pid }); });
});
http_.listen(PORT, () => console.log('Арена: http://localhost:' + PORT));
