// 가짜 접속으로 서버를 검증한다. 먼저 `npm run dev`로 서버를 띄운 뒤 실행한다.
//   node tools/sim.mjs [주소] [인원] [움직이는 시간(초)]
// 기능 검사(입장, 칠판, 권한, 내보내기, 통계)를 하고, 30명이 움직일 때 서버가 받는 메시지 수를 잰다.
import { randomBytes } from 'node:crypto';

const BASE = process.argv[2] || 'http://localhost:8787';
const N = Number(process.argv[3] || 30);
const SECONDS = Number(process.argv[4] || 20);
const WS_BASE = BASE.replace(/^http/, 'ws');

let failed = 0;
const check = (ok, label) => {
  console.log(`${ok ? '통과' : '실패'}  ${label}`);
  if (!ok) failed++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 4000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await sleep(25);
  }
  return fn();
}

class Client {
  constructor(code, name, opts = {}) {
    this.name = name;
    this.pid = opts.pid || randomBytes(16).toString('hex');
    this.msgs = [];
    this.sent = 0;
    this.players = new Map();
    this.notes = new Map();
    this.wishes = new Map();
    this.photos = new Map();
    this.tv = undefined;
    this.closed = false;
    this.ws = new WebSocket(`${WS_BASE}/api/rooms/${code}/ws`);
    this.ws.onmessage = (e) => {
      if (e.data === 'pong') return;
      const m = JSON.parse(e.data);
      this.msgs.push(m);
      if (m.t === 'welcome') {
        this.me = m.you;
        for (const p of m.players) this.players.set(p.id, p);
        for (const n of m.notes) this.notes.set(n.id, n);
        for (const w of m.wishes) this.wishes.set(w.id, w);
        for (const p of m.photos) this.photos.set(p.id, p);
        this.tv = m.tv;
      } else if (m.t === 'wish') this.wishes.set(m.w.id, m.w);
      else if (m.t === 'wish_del') this.wishes.delete(m.id);
      else if (m.t === 'photo') this.photos.set(m.p.id, m.p);
      else if (m.t === 'photo_del') this.photos.delete(m.id);
      else if (m.t === 'tv') this.tv = m.tv; else if (m.t === 'join') this.players.set(m.p.id, m.p);
      else if (m.t === 'leave') this.players.delete(m.id);
      else if (m.t === 'note') this.notes.set(m.note.id, m.note);
      else if (m.t === 'note_del') this.notes.delete(m.id);
      else if (m.t === 'bye') this.bye = m.code;
      else if (m.t === 'say' && this.players.has(m.id)) this.players.get(m.id).say = m.text;
      else if (m.t === 'name' && this.players.has(m.id)) this.players.get(m.id).name = m.name;
      else if (m.t === 'look' && this.players.has(m.id)) Object.assign(this.players.get(m.id), { look: m.look, face: m.face });
    };
    this.ws.onclose = () => { this.closed = true; };
    this.ready = new Promise((resolve, reject) => {
      this.ws.onopen = () => {
        this.send({ t: 'join', pid: this.pid, name, hostKey: opts.hostKey, look: opts.look || { hair: 1, top: 2 }, face: opts.face });
        resolve();
      };
      this.ws.onerror = () => reject(new Error(`연결 실패: ${name}`));
    });
  }
  send(m) { this.sent++; this.ws.send(JSON.stringify(m)); }
  last(t) { return this.msgs.findLast((m) => m.t === t); }
}

const api = async (path, init) => {
  const res = await fetch(BASE + path, init);
  return { status: res.status, body: await res.json().catch(() => null) };
};

// 1. 방 만들기
const created = await api('/api/rooms', { method: 'POST', body: JSON.stringify({ name: '  3학년 2반  ' }) });
check(created.status === 200 && /^[A-HJ-NP-Z2-9]{6}$/.test(created.body.code), '방을 만들면 6자 코드와 방장 열쇠를 받는다');
const { code, hostKey } = created.body;
check(created.body.name === '3학년 2반', '교실 이름의 앞뒤 공백이 정리된다');
check((await api(`/api/rooms/${code}`)).body?.name === '3학년 2반', '코드로 교실 정보를 볼 수 있다');
check((await api('/api/rooms/ZZZZZZ')).status === 404, '없는 교실은 404');
check((await api('/api/rooms/ZZZZZZ/ws')).status !== 101, '없는 교실에는 접속할 수 없다');

// 2. 30명 입장
const face = [{ c: 0, w: 6, p: [80, 110, 90, 112] }, { c: 2, w: 8, p: [100, 170, 128, 185, 156, 170] }];
const host = new Client(code, '선생님', { hostKey, look: { hair: 2, top: 1, customFace: true }, face });
await host.ready;
await until(() => host.me);
check(host.me?.host === true, '방장 열쇠가 있으면 방장으로 들어간다');
check(Array.isArray(host.me?.face) && host.me.face.length === 2, '직접 그린 얼굴이 저장된다');

const students = [];
for (let i = 1; i < N; i++) students.push(new Client(code, `학생${i}`, i === 1 ? { hostKey: 'wrong-key' } : {}));
await Promise.all(students.map((s) => s.ready));
const all = [host, ...students];
check(await until(() => all.every((c) => c.me && c.players.size === N - 1), 8000), `${N}명이 모두 서로를 본다`);
check(students[0].me?.host === false, '틀린 열쇠로는 방장이 될 수 없다');
check((await api(`/api/rooms/${code}`)).body?.count === N, `교실 정보의 인원이 ${N}명`);
check(students.every((s) => s.players.get(host.me.id)?.face?.length === 2), '방장의 그린 얼굴이 모두에게 전달된다');

// 3. 칠판
const [s1, s2, s3] = students;
host.send({ t: 'note', note: { k: 't', x: 200, y: 100, s: 1, c: 0, text: '모두 수고했어요', sign: true } });
s1.send({ t: 'note', note: { k: 't', x: 400, y: 300, s: 0, c: 1, text: '익명으로 남깁니다', sign: false } });
s2.send({ t: 'note', note: { k: 'd', strokes: [{ c: 2, w: 6, p: [10, 10, 60, 60, 120, 20] }] } });
s3.send({ t: 'note', note: { k: 't', x: 99999, y: 1, text: '범위 밖' } });
s3.send({ t: 'note', note: { k: 'img', url: 'http://example.com/x.png' } });
check(await until(() => all.every((c) => c.notes.size === 3)), '글 2개와 그림 1개가 모두에게 보이고, 잘못된 쪽지 2개는 버려진다');
const anonId = [...s1.notes.values()].find((n) => n.body.text === '익명으로 남깁니다')?.id;
const hostNoteId = [...s1.notes.values()].find((n) => n.body.text === '모두 수고했어요')?.id;
check(s2.notes.get(anonId)?.by === undefined, '이름을 안 남긴 글은 다른 학생에게 쓴 사람이 안 보인다');
check(host.notes.get(anonId)?.by === '학생1', '방장에게는 쓴 사람이 보인다');
check(s1.notes.get(anonId)?.mine === true && s2.notes.get(anonId)?.mine === false, '내가 쓴 글에만 내 글 표시가 붙는다');
check(s2.notes.get(hostNoteId)?.by === '선생님', '이름을 남긴 글은 모두에게 이름이 보인다');

s2.send({ t: 'note_del', id: hostNoteId });
await sleep(300);
check(all.every((c) => c.notes.has(hostNoteId)), '학생은 남의 글을 지울 수 없다');
s1.send({ t: 'note_del', id: anonId });
check(await until(() => all.every((c) => !c.notes.has(anonId))), '자기 글은 지울 수 있다');
host.send({ t: 'note_del', id: [...host.notes.keys()].find((id) => id !== hostNoteId) });
check(await until(() => all.every((c) => c.notes.size === 1)), '방장은 아무 글이나 지울 수 있다');
s1.send({ t: 'board_clear' });
await sleep(300);
check(all.every((c) => c.notes.size === 1), '학생은 칠판 전체를 지울 수 없다');

// 4. 말풍선, 이름
s1.send({ t: 'say', text: '선생님 질문 있어요! ' + '가'.repeat(100) });
check(await until(() => s2.players.get(s1.me.id)?.say?.length === 40), '질문 말풍선이 40자로 잘려 전달된다');
host.send({ t: 'hush', id: s1.me.id });
check(await until(() => s2.players.get(s1.me.id)?.say === ''), '방장이 말풍선을 지울 수 있다');
s2.send({ t: 'rename', id: s1.me.id, name: '바보' });
await sleep(300);
check(s3.players.get(s1.me.id)?.name === '학생1', '학생은 남의 이름을 바꿀 수 없다');
host.send({ t: 'rename', id: s1.me.id, name: '김민수' });
check(await until(() => s3.players.get(s1.me.id)?.name === '김민수'), '방장은 학생 이름을 고칠 수 있다');
s2.send({ t: 'rename', name: '이서연' });
check(await until(() => s3.players.get(s2.me.id)?.name === '이서연'), '자기 이름은 고칠 수 있다');
host.send({ t: 'room', name: '졸업 축하 교실' });
check(await until(() => s3.last('room')?.name === '졸업 축하 교실'), '방장이 교실 이름을 바꾸면 모두에게 전달된다');

// 4-0. 들어온 뒤에 꾸미기 바꾸기, 급훈
s1.send({ t: 'look', look: { hair: 7, top: 5, hat: 99 }, face: null });
check(await until(() => { const p = s2.players.get(s1.me.id); return p?.look.hair === 7 && p.look.top === 5 && p.look.hat === 0; }), '들어온 뒤에 바꾼 꾸미기가 다른 사람에게 보이고, 범위 밖 값은 0이 된다');
s2.send({ t: 'room', motto: '학생이 쓴 급훈' });
await sleep(300);
check(!s3.last('room')?.motto, '학생은 급훈을 바꿀 수 없다');
host.send({ t: 'room', motto: '   서로 돕는   우리 반 ' });
check(await until(() => s3.last('room')?.motto === '서로 돕는 우리 반' && s3.last('room').name === '졸업 축하 교실'), '방장이 급훈을 바꾸면 모두에게 전달되고 교실 이름은 그대로다');

// 4-1. 소원 나무
s1.send({ t: 'wish', wish: { text: '  한국대 합격  ', c: 1, sign: false } });
check(await until(() => all.every((c) => c.wishes.size === 1)), '소원 쪽지가 모두에게 보인다');
const wishId = [...s1.wishes.keys()][0];
check(s2.wishes.get(wishId)?.text === '한국대 합격' && s2.wishes.get(wishId)?.by === undefined && host.wishes.get(wishId)?.by, '이름을 숨긴 소원은 방장에게만 쓴 사람이 보인다');
for (let i = 0; i < 3; i++) { await sleep(750); s1.send({ t: 'wish', wish: { text: '소원 ' + i, c: 0, sign: true } }); }
check(await until(() => s1.last('err')?.code === 'wish_limit') && s2.wishes.size === 3, '한 사람은 소원을 3개까지만 매달 수 있다');
s2.send({ t: 'wish_del', id: wishId });
await sleep(300);
check(s3.wishes.has(wishId), '학생은 남의 소원을 뗄 수 없다');
host.send({ t: 'wish_del', id: wishId });
check(await until(() => all.every((c) => !c.wishes.has(wishId))), '방장은 소원을 뗄 수 있다');

// 4-2. 사진 게시판 (1x1 크기의 진짜 JPEG에 뒤를 채워 길이를 맞춘다)
const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=';
s1.send({ t: 'photo', data: jpeg });
s2.send({ t: 'photo', data: 'data:image/png;base64,' + 'A'.repeat(300) });
check(await until(() => all.every((c) => c.photos.size === 1)), '찍은 사진이 게시판에 붙고, JPEG가 아닌 것은 버려진다');
const photoId = [...s1.photos.keys()][0];
const got = await fetch(BASE + '/api/rooms/' + code + '/photos/' + photoId);
check(got.status === 200 && got.headers.get('content-type') === 'image/jpeg' && (await got.arrayBuffer()).byteLength > 100, '붙은 사진을 주소로 받아 볼 수 있다');
check((await fetch(BASE + '/api/rooms/' + code + '/photos/99999')).status === 404, '없는 사진은 404');
s2.send({ t: 'tv', photo: photoId });
await sleep(300);
check(host.tv === null, '학생은 TV를 틀 수 없다');
host.send({ t: 'tv', photo: photoId });
check(await until(() => s2.tv?.k === 'photo' && s2.tv.id === photoId), '방장이 사진을 TV에 띄우면 모두에게 전달된다');
s2.send({ t: 'photo_del', id: photoId });
await sleep(300);
check(s3.photos.has(photoId), '학생은 남의 사진을 뗄 수 없다');
s1.send({ t: 'photo_del', id: photoId });
check(await until(() => all.every((c) => !c.photos.has(photoId) && c.tv === null)), '자기 사진을 떼면 게시판과 TV에서 함께 사라진다');
for (let i = 0; i < 4; i++) { host.send({ t: 'photo', data: jpeg }); await sleep(4100); }
check(await until(() => s1.photos.size === 3), '한 사람의 사진은 3장까지만 남고 오래된 것부터 떼어진다');

// 4-3. TV
host.send({ t: 'tv', url: 'https://example.com/watch?v=dQw4w9WgXcQ' });
check(await until(() => host.last('err')?.code === 'bad_link') && s1.tv === null, '유튜브가 아닌 주소는 TV에 틀 수 없다');
await sleep(1100);
host.send({ t: 'tv', url: 'https://youtu.be/dQw4w9WgXcQ' });
check(await until(() => s1.tv?.k === 'yt' && s1.tv.v === 'dQw4w9WgXcQ'), '방장이 유튜브 주소를 넣으면 모두의 TV에 전달된다');
const late = new Client(code, '늦게 온 학생');
await late.ready;
check(await until(() => late.tv?.k === 'yt' && late.wishes.size === 2 && late.photos.size === 3 && late.last('welcome').room.motto === '서로 돕는 우리 반' && late.players.get(s1.me.id)?.look.hair === 7), '나중에 들어온 사람도 TV, 소원, 사진, 급훈, 바뀐 꾸미기를 그대로 본다');
late.ws.close();
await until(() => !host.players.has(late.me?.id));
await sleep(1100);
host.send({ t: 'tv', off: true });
check(await until(() => s1.tv === null), '방장이 TV를 끌 수 있다');

// 5. 움직임 전달과 메시지 수 측정
s3.send({ t: 's', x: 999, z: 1, ry: 0, vx: 0, vz: 0, run: false, a: 'read', seat: 4 });
check(await until(() => {
  const m = s1.msgs.findLast((x) => x.t === 's' && x.id === s3.me.id);
  return m && m.x === 5.7 && m.a === 'read' && m.seat === 4;
}), '교실 밖 좌표는 벽 안으로 맞춰져 전달된다');

console.log(`\n${N}명 중 절반이 ${SECONDS}초 동안 움직이는 상황을 흉내 냅니다...`);
const before = all.reduce((n, c) => n + c.sent, 0);
const movers = all.filter((_, i) => i % 2 === 0);
const started = Date.now();
while (Date.now() - started < SECONDS * 1000) {
  for (const c of movers) {
    // 화면의 전송 규칙을 흉내 낸다: 움직이는 동안 1초에 한 번, 방향을 바꿀 때 한 번 더(2초에 한 번꼴로 가정)
    c.send({ t: 's', x: Math.random() * 8 - 4, z: Math.random() * 8 - 4, ry: 1, vx: 1.5, vz: 1.5, run: false, a: '', seat: -1 });
  }
  await sleep(667);
}
await sleep(500);
const inbound = all.reduce((n, c) => n + c.sent, 0) - before;
const perHour = Math.round((inbound / SECONDS) * 3600);
const lastMove = s2.msgs.findLast((m) => m.t === 's' && m.id === host.me.id);
check(!!lastMove, '움직임이 다른 사람에게 전달된다');
console.log(`서버가 받은 메시지: ${SECONDS}초에 ${inbound}건 → 1시간이면 약 ${perHour.toLocaleString()}건`);
console.log(`  하루 한도 10만 건을 1건씩 그대로 세면 약 ${(100000 / perHour).toFixed(1)}시간, 20건을 1건으로 세면 약 ${((100000 * 20) / perHour).toFixed(0)}시간`);

// 6. 내보내기
host.send({ t: 'kick', id: s3.me.id });
check(await until(() => s3.bye === 'kicked' && s3.closed), '방장이 내보내면 연결이 끊긴다');
check(await until(() => all.filter((c) => c !== s3).every((c) => !c.players.has(s3.me.id))), '나간 사람이 모두의 화면에서 사라진다');
const again = new Client(code, '다시 온 학생', { pid: s3.pid });
await again.ready;
check(await until(() => again.bye === 'kicked'), '내보낸 사람은 바로 다시 들어올 수 없다');
s1.send({ t: 'kick', id: s2.me.id });
await sleep(300);
check(!s2.closed, '학생은 다른 학생을 내보낼 수 없다');

// 7. 나가기와 통계
s2.ws.close();
check(await until(() => !host.players.has(s2.me.id)), '창을 닫으면 다른 사람 화면에서 사라진다');
const stats = (await api('/api/stats')).body;
check(stats?.totals?.rooms >= 1 && stats.totals.joins >= N && stats.totals.notes >= 3, '공개 통계에 방, 입장, 칠판 글 횟수가 쌓인다');
check(stats?.days?.[0]?.daily_devices >= N, '오늘 방문 기기 수가 집계된다');
console.log('통계:', JSON.stringify(stats.totals));

// 8. 남용 막기
// 입장하지 않고 연결만 열어 둔 자리로는 교실을 막을 수 없다.
const rawOpen = (roomCode) => new Promise((resolve) => {
  const ws = new WebSocket(`${WS_BASE}/api/rooms/${roomCode}/ws`);
  const o = { ws, opened: false, closed: false, code: 0 };
  ws.onopen = () => { o.opened = true; resolve(o); };
  ws.onclose = (e) => { o.closed = true; o.code = e.code; resolve(o); };
  ws.onerror = () => resolve(o);
});
// 서버가 끊은 연결은 닫는 중(2)이나 닫힘(3) 상태가 된다. 개발 서버에서는 닫힘 알림까지 오지 않을 때가 있어 상태로 본다.
const gone = (o) => o.ws.readyState >= 2;
const quiet = (await api('/api/rooms', { method: 'POST', body: '{}' })).body;
const idle = [];
for (let i = 0; i < 60; i++) idle.push(await rawOpen(quiet.code));
check(idle.every((o) => o.opened), '빈 연결 60개를 열어도 서버는 받아 준다');
await sleep(300);
check(idle.filter((o) => !gone(o)).length <= 50 && gone(idle[0]) && !gone(idle[59]), '자리가 차면 입장하지 않은 연결 중 오래된 것부터 끊긴다');
const real = new Client(quiet.code, '진짜 학생');
await real.ready;
check(await until(() => !!real.me), '빈 연결이 가득해도 진짜 학생은 들어올 수 있다');
const noisy = await rawOpen(quiet.code);
for (let i = 0; i < 25; i++) noisy.ws.send(JSON.stringify({ t: 'say', text: '입장 안 하고 말하기' }));
check(await until(() => gone(noisy)), '입장하지 않고 다른 메시지만 계속 보내면 연결이 끊긴다');
const slow = await rawOpen(quiet.code);
await sleep(16000);
const poke = await rawOpen(quiet.code);
check(await until(() => gone(slow)) && !gone(poke), '15초 안에 입장하지 않은 연결은 다음 접속 때 정리된다');
check(!!real.me && !real.closed, '정리되는 동안 입장한 사람의 연결은 그대로다');
for (const o of [...idle, noisy, slow, poke]) try { o.ws.close(); } catch { /* 이미 닫힘 */ }
real.ws.close();

// 같은 곳에서 교실을 연달아 만들면 막힌다. (x-test-ip는 로컬 개발 서버에서만 통하는 시험용 값이다)
const testIp = { 'x-test-ip': `sim-${randomBytes(6).toString('hex')}` };
const burst = [];
for (let i = 0; i < 11; i++) burst.push((await api('/api/rooms', { method: 'POST', body: '{}', headers: testIp })).status);
check(burst.slice(0, 10).every((x) => x === 200) && burst[10] === 429, '한곳에서 10분 안에 교실은 10개까지만 만들 수 있다');
check((await api('/api/rooms', { method: 'POST', body: '{}', headers: { 'x-test-ip': `sim-${randomBytes(6).toString('hex')}` } })).status === 200, '다른 곳에서는 그대로 만들 수 있다');
check((await api('/api/rooms', { method: 'POST', body: JSON.stringify({ name: 'x'.repeat(5000) }) })).body?.name === '우리 반', '너무 긴 요청 본문은 읽지 않고 기본 이름으로 만든다');

for (const c of all) try { c.ws.close(); } catch { /* 이미 닫힘 */ }
await sleep(300);
console.log(failed ? `\n실패 ${failed}건` : '\n모두 통과');
process.exit(failed ? 1 : 0);
