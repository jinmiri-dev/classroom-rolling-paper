// 서버. 방 하나가 Durable Object 하나이고, 접속한 사람들의 웹소켓을 그 안에서 서로 이어 준다.
// 화면 파일(public)은 Cloudflare가 직접 내려 주므로 여기에는 /api 요청만 온다.
import { DurableObject } from 'cloudflare:workers';
import {
  LIMITS, cleanText, cleanLook, cleanFace, cleanNote, cleanState, cleanWish, cleanPhoto, youtubeId,
  makeRoomCode, isRoomCode, kstDay,
} from '../public/js/shared.js';

const ROOM_TTL_MS = 30 * 24 * 3600 * 1000; // 마지막 입장 뒤 30일이 지나면 방을 지운다
const KICK_MS = 10 * 60 * 1000; // 내보낸 사람은 10분 동안 다시 못 들어온다
const TV_MAX_MS = 12 * 3600 * 1000; // 틀어 둔 영상은 12시간이 지나면 꺼진 것으로 본다
const JOIN_WAIT_MS = 15 * 1000; // 연결하고 이 시간 안에 입장하지 않으면 자리를 비운다
const SOCKETS_MAX = LIMITS.MAX_PLAYERS + 10; // 방 하나가 받는 연결 수. 입장한 사람과 입장을 기다리는 연결을 합친 수다
const STRAY_MAX = 20; // 입장 전에 보낸 엉뚱한 메시지가 이만큼 쌓이면 끊는다
const ROOMS_PER_10MIN = 10; // 한곳(IP)에서 만들 수 있는 교실 수
const ROOMS_PER_DAY = 40;
const STAT_KEYS = ['rooms', 'joins', 'devices', 'daily_devices', 'notes', 'saves', 'photos'];

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  });

async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

const randomHex = (bytes) =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, '0')).join('');

const statsOf = (env) => env.STATS.get(env.STATS.idFromName('global'));

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts[0] !== 'api') return new Response('Not found', { status: 404 });

    if (parts[1] === 'stats' && parts.length === 2 && request.method === 'GET') {
      return json(await statsOf(env).summary());
    }

    if (parts[1] === 'rooms') {
      if (parts.length === 2 && request.method === 'POST') {
        // 한곳에서 교실을 마구 만들지 못하게 한다. 주소는 해시로만, 하루 동안만 기억한다.
        // 로컬 개발 서버에서는 x-test-ip를 준 요청만 센다(통합 테스트용). 실제 서버에서는 이 값을 보지 않는다.
        const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
        const ip = local ? request.headers.get('x-test-ip') : request.headers.get('cf-connecting-ip') || 'unknown';
        if (ip && !(await statsOf(env).allowRoom((await sha256(`room:${ip}`)).slice(0, 16)))) return json({ error: 'slow_down' }, 429);

        let body = {};
        const size = Number(request.headers.get('content-length'));
        if (size > 0 && size < 2000) {
          try { body = JSON.parse(await request.text()); } catch { /* 이름 없이 만든다 */ }
        }
        const name = cleanText(body?.name, LIMITS.ROOM_NAME) || '우리 반';
        for (let i = 0; i < 5; i++) {
          const code = makeRoomCode();
          const hostKey = randomHex(24);
          const room = env.ROOM.get(env.ROOM.idFromName(code));
          if (await room.create(name, await sha256(hostKey))) {
            await statsOf(env).bump('rooms');
            return json({ code, hostKey, name });
          }
        }
        return json({ error: 'busy' }, 503);
      }

      const code = parts[2];
      if (!isRoomCode(code)) return json({ error: 'not_found' }, 404);
      const room = env.ROOM.get(env.ROOM.idFromName(code));

      if (parts.length === 3 && request.method === 'GET') {
        const info = await room.info();
        return info ? json(info) : json({ error: 'not_found' }, 404);
      }
      if (parts[3] === 'photos' && parts.length === 5 && request.method === 'GET' && /^[0-9]{1,9}$/.test(parts[4])) {
        const data = await room.photo(Number(parts[4]));
        if (!data) return json({ error: 'not_found' }, 404);
        return new Response(data, {
          headers: {
            'content-type': 'image/jpeg',
            'cache-control': 'private, max-age=86400, immutable',
            'x-content-type-options': 'nosniff',
          },
        });
      }
      if (parts[3] === 'ws' && parts.length === 4) {
        if (request.headers.get('Upgrade') !== 'websocket') return json({ error: 'upgrade_required' }, 426);
        return room.fetch(request);
      }
    }
    return json({ error: 'not_found' }, 404);
  },
};

/** 다른 사람에게 보여 줄 정보만 고른다. au(기기 구분값)는 내보내지 않는다. */
const pub = (a) => ({
  id: a.cid, host: a.host, name: a.name, look: a.look, face: a.face,
  x: a.x, z: a.z, ry: a.ry, vx: a.vx, vz: a.vz, run: a.run, a: a.a, seat: a.seat, say: a.say,
});

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.meta = null; // { name, host(방장 열쇠의 해시), created, bans: { au: 풀리는 시각 } }
    this.rate = new WeakMap();
    this.stray = new WeakMap();
    // 'ping'에는 방을 깨우지 않고 바로 'pong'으로 답한다.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => {
      this.meta = (await ctx.storage.get('meta')) ?? null;
      if (this.meta) this.tables();
    });
  }

  // ---- worker.js에서 부르는 메서드 ----

  async create(name, hostHash) {
    if (this.meta) return false;
    this.tables();
    this.meta = { name, host: hostHash, created: Date.now(), bans: {}, tv: null };
    await this.ctx.storage.put('meta', this.meta);
    await this.touch();
    return true;
  }

  info() {
    if (!this.meta) return null;
    return { name: this.meta.name, count: this.players().length, max: LIMITS.MAX_PLAYERS };
  }

  /** 게시판 사진 한 장의 파일 내용 */
  photo(id) {
    if (!this.meta) return null;
    const rows = this.sql.exec('SELECT data FROM photos WHERE id = ?', id).toArray();
    return rows.length ? rows[0].data : null;
  }

  async fetch() {
    if (!this.meta) return new Response('gone', { status: 404 });
    // 연결만 열어 두고 입장하지 않는 자리가 교실을 막지 못하게 한다.
    // 오래 기다린 연결은 끊는다. 그래도 자리가 없으면 입장을 기다리는 연결 중 먼저 온 것을 끊어 새 연결에 자리를 내준다.
    // (반 전체가 한꺼번에 들어올 때 멀쩡한 연결을 끊지 않도록, 자리가 찼을 때만 끊는다.)
    const now = Date.now();
    const waiting = [];
    let joined = 0;
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment();
      if (a && a.cid) joined++;
      else if (!a || now - a.t0 > JOIN_WAIT_MS) this.drop(ws);
      else waiting.push([a.t0, ws]);
    }
    waiting.sort((x, y) => x[0] - y[0]);
    while (waiting.length && joined + waiting.length >= SOCKETS_MAX) this.drop(waiting.shift()[1]);
    if (joined + waiting.length >= SOCKETS_MAX) return new Response('full', { status: 503 });

    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]); // 쉬는 동안 방이 잠들 수 있는 방식(Hibernation)
    pair[1].serializeAttachment({ t0: now });
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  /** 입장하지 않은 연결을 끊는다. */
  drop(ws) {
    try { ws.serializeAttachment(null); ws.close(4003, 'idle'); } catch { /* 이미 끊긴 연결 */ }
  }

  async alarm() {
    if (this.ctx.getWebSockets().length) return this.touch();
    await this.ctx.storage.deleteAll();
    this.meta = null;
  }

  // ---- 내부 도구 ----

  /** 칠판 쪽지, 소원 쪽지, 게시판 사진. au는 쓴 기기의 구분값, by는 그때의 이름이다. */
  tables() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS notes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        au TEXT NOT NULL, by TEXT NOT NULL, body TEXT NOT NULL, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS wishes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        au TEXT NOT NULL, by TEXT NOT NULL, body TEXT NOT NULL, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS photos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        au TEXT NOT NULL, by TEXT NOT NULL, data BLOB NOT NULL, at INTEGER NOT NULL);
    `);
  }

  touch() {
    return this.ctx.storage.setAlarm(Date.now() + ROOM_TTL_MS);
  }

  saveMeta() {
    return this.ctx.storage.put('meta', this.meta);
  }

  /** 입장을 마친 연결만 [웹소켓, 정보] 쌍으로 돌려준다. */
  players() {
    const out = [];
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment();
      if (a && a.cid) out.push([ws, a]);
    }
    return out;
  }

  find(cid) {
    return this.players().find(([, a]) => a.cid === cid) ?? null;
  }

  send(ws, msg) {
    try { ws.send(JSON.stringify(msg)); } catch { /* 이미 끊긴 연결 */ }
  }

  broadcast(msg, except = null) {
    const text = JSON.stringify(msg);
    for (const [ws] of this.players()) {
      if (ws === except) continue;
      try { ws.send(text); } catch { /* 이미 끊긴 연결 */ }
    }
  }

  /** 연결 하나가 1초에 30개, 종류별로는 정해진 간격보다 자주 보내지 못하게 한다. */
  allow(ws, kind = null, gapMs = 0) {
    const now = Date.now();
    let r = this.rate.get(ws);
    if (!r) { r = { t: now, n: 0, last: {} }; this.rate.set(ws, r); }
    if (now - r.t > 1000) { r.t = now; r.n = 0; }
    if (++r.n > 30) return false;
    if (kind) {
      if (now - (r.last[kind] ?? 0) < gapMs) return false;
      r.last[kind] = now;
    }
    return true;
  }

  stat(method, arg) {
    this.ctx.waitUntil((async () => {
      try { await statsOf(this.env)[method](arg); } catch { /* 통계 실패는 무시 */ }
    })());
  }

  noteFor(row, viewer) {
    const body = JSON.parse(row.body);
    const out = { id: row.id, body, mine: row.au === viewer.au };
    // 쓴 사람 이름은 본인이 남기기로 했을 때와 방장에게만 보인다.
    if (body.sign || viewer.host) out.by = row.by;
    return out;
  }

  wishFor(row, viewer) {
    const body = JSON.parse(row.body);
    const out = { id: row.id, text: body.text, c: body.c, mine: row.au === viewer.au };
    if (body.sign || viewer.host) out.by = row.by;
    return out;
  }

  /** 지금 TV에 틀어 둔 것. 영상이면 튼 뒤로 몇 초가 지났는지(el)를 함께 보낸다. */
  tvNow() {
    const tv = this.meta.tv;
    if (!tv) return null;
    if (tv.k === 'photo') return { k: 'photo', id: tv.id };
    const ms = Date.now() - tv.at;
    return ms > TV_MAX_MS ? null : { k: 'yt', v: tv.v, el: Math.max(0, Math.round(ms / 1000)) };
  }

  async setTv(tv) {
    this.meta.tv = tv;
    await this.saveMeta();
    this.broadcast({ t: 'tv', tv: this.tvNow() });
  }

  /** 게시판에서 사진을 뗀다. TV에 띄워 둔 사진이면 TV도 끈다. */
  async dropPhoto(id) {
    this.sql.exec('DELETE FROM photos WHERE id = ?', id);
    this.broadcast({ t: 'photo_del', id });
    if (this.meta.tv?.k === 'photo' && this.meta.tv.id === id) await this.setTv(null);
  }

  reject(ws, code) {
    this.send(ws, { t: 'bye', code });
    try { ws.close(4002, code); } catch { /* 이미 끊긴 연결 */ }
  }

  // ---- 웹소켓 ----

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > LIMITS.PHOTO_CHARS + 200) return;
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    if (raw.length > 60000 && m.t !== 'photo') return; // 사진만 큰 메시지를 받는다

    const me = ws.deserializeAttachment();
    if (!me || !me.cid) {
      if (m.t === 'join') return this.onJoin(ws, m);
      const n = (this.stray.get(ws) ?? 0) + 1;
      this.stray.set(ws, n);
      if (n > STRAY_MAX) this.drop(ws);
      return;
    }
    if (!this.allow(ws)) return;

    switch (m.t) {
      case 's': { // 위치와 동작
        const s = cleanState(m);
        if (!s) return;
        Object.assign(me, s);
        ws.serializeAttachment(me);
        this.broadcast({ t: 's', id: me.cid, ...s }, ws);
        return;
      }
      case 'j': // 점프
        this.broadcast({ t: 'j', id: me.cid }, ws);
        return;
      case 'say': { // 머리 위 말풍선. 빈 글이면 지운다.
        if (!this.allow(ws, 'say', 500)) return;
        me.say = cleanText(m.text, LIMITS.SAY);
        ws.serializeAttachment(me);
        this.broadcast({ t: 'say', id: me.cid, text: me.say });
        return;
      }
      case 'note': { // 칠판에 글이나 그림 남기기
        if (!this.allow(ws, 'note', 700)) return;
        const body = cleanNote(m.note);
        if (!body) return;
        const count = this.sql.exec('SELECT COUNT(*) AS n FROM notes').one().n;
        if (count >= LIMITS.MAX_NOTES) return this.send(ws, { t: 'err', code: 'board_full' });
        this.sql.exec('INSERT INTO notes (au, by, body, at) VALUES (?, ?, ?, ?)', me.au, me.name, JSON.stringify(body), Date.now());
        const id = this.sql.exec('SELECT last_insert_rowid() AS id').one().id;
        const row = { id, au: me.au, by: me.name, body: JSON.stringify(body) };
        for (const [ows, a] of this.players()) this.send(ows, { t: 'note', note: this.noteFor(row, a) });
        this.stat('bump', 'notes');
        return;
      }
      case 'note_del': { // 내가 쓴 것이나, 방장이면 아무것이나 지운다
        if (!Number.isInteger(m.id)) return;
        const rows = this.sql.exec('SELECT au FROM notes WHERE id = ?', m.id).toArray();
        if (!rows.length || !(me.host || rows[0].au === me.au)) return;
        this.sql.exec('DELETE FROM notes WHERE id = ?', m.id);
        this.broadcast({ t: 'note_del', id: m.id });
        return;
      }
      case 'wish': { // 소원 나무에 쪽지 매달기
        if (!this.allow(ws, 'wish', 700)) return;
        const body = cleanWish(m.wish);
        if (!body) return;
        if (this.sql.exec('SELECT COUNT(*) AS n FROM wishes').one().n >= LIMITS.MAX_WISHES) return this.send(ws, { t: 'err', code: 'tree_full' });
        if (this.sql.exec('SELECT COUNT(*) AS n FROM wishes WHERE au = ?', me.au).one().n >= LIMITS.WISHES_EACH) return this.send(ws, { t: 'err', code: 'wish_limit' });
        this.sql.exec('INSERT INTO wishes (au, by, body, at) VALUES (?, ?, ?, ?)', me.au, me.name, JSON.stringify(body), Date.now());
        const id = this.sql.exec('SELECT last_insert_rowid() AS id').one().id;
        const row = { id, au: me.au, by: me.name, body: JSON.stringify(body) };
        for (const [ows, a] of this.players()) this.send(ows, { t: 'wish', w: this.wishFor(row, a) });
        return;
      }
      case 'wish_del': {
        if (!Number.isInteger(m.id)) return;
        const rows = this.sql.exec('SELECT au FROM wishes WHERE id = ?', m.id).toArray();
        if (!rows.length || !(me.host || rows[0].au === me.au)) return;
        this.sql.exec('DELETE FROM wishes WHERE id = ?', m.id);
        this.broadcast({ t: 'wish_del', id: m.id });
        return;
      }
      case 'photo': { // 찍은 사진을 뒤 게시판에 붙이기
        if (!this.allow(ws, 'photo', 4000)) return;
        const b64 = cleanPhoto(m.data);
        if (!b64) return;
        let bytes;
        try { bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); } catch { return; }
        // 한 사람 3장, 모두 12장까지. 넘치면 오래된 것부터 뗀다.
        const mine = this.sql.exec('SELECT id FROM photos WHERE au = ? ORDER BY id', me.au).toArray();
        const drop = mine.slice(0, Math.max(0, mine.length - LIMITS.PHOTOS_EACH + 1)).map((r) => r.id);
        const rest = this.sql.exec('SELECT id FROM photos ORDER BY id').toArray().map((r) => r.id).filter((id) => !drop.includes(id));
        drop.push(...rest.slice(0, Math.max(0, rest.length - LIMITS.MAX_PHOTOS + 1)));
        for (const id of drop) await this.dropPhoto(id);
        this.sql.exec('INSERT INTO photos (au, by, data, at) VALUES (?, ?, ?, ?)', me.au, me.name, bytes.buffer, Date.now());
        const id = this.sql.exec('SELECT last_insert_rowid() AS id').one().id;
        for (const [ows, a] of this.players()) this.send(ows, { t: 'photo', p: { id, by: me.name, mine: a.au === me.au } });
        return;
      }
      case 'photo_del': {
        if (!Number.isInteger(m.id)) return;
        const rows = this.sql.exec('SELECT au FROM photos WHERE id = ?', m.id).toArray();
        if (!rows.length || !(me.host || rows[0].au === me.au)) return;
        await this.dropPhoto(m.id);
        return;
      }
      case 'rename': { // 내 이름, 방장이면 다른 사람 이름도
        const targetId = typeof m.id === 'string' ? m.id : me.cid;
        if (targetId !== me.cid && !me.host) return;
        if (!this.allow(ws, 'rename', 500)) return;
        const name = cleanText(m.name, LIMITS.NAME);
        const target = this.find(targetId);
        if (!name || !target) return;
        target[1].name = name;
        target[0].serializeAttachment(target[1]);
        this.broadcast({ t: 'name', id: targetId, name });
        return;
      }
      case 'look': { // 들어온 뒤에 꾸미기 바꾸기
        if (!this.allow(ws, 'look', 1000)) return;
        const look = cleanLook(m.look);
        const face = look.customFace ? cleanFace(m.face) : null;
        look.customFace = !!face;
        me.look = look;
        me.face = face;
        ws.serializeAttachment(me);
        this.broadcast({ t: 'look', id: me.cid, look, face });
        return;
      }
      case 'stat': // 칠판 저장, 사진 저장 횟수
        if (!['saves', 'photos'].includes(m.k) || !this.allow(ws, 'stat', 3000)) return;
        this.stat('bump', m.k);
        return;
    }

    // 여기부터는 방장만 할 수 있다.
    if (!me.host) return;
    switch (m.t) {
      case 'board_clear':
        this.sql.exec('DELETE FROM notes');
        this.broadcast({ t: 'board_clear' });
        return;
      case 'hush': { // 다른 사람의 말풍선 지우기
        const target = this.find(m.id);
        if (!target) return;
        target[1].say = '';
        target[0].serializeAttachment(target[1]);
        this.broadcast({ t: 'say', id: m.id, text: '' });
        return;
      }
      case 'kick': {
        const target = this.find(m.id);
        if (!target || target[1].host) return;
        const [tws, t] = target;
        const now = Date.now();
        for (const [au, until] of Object.entries(this.meta.bans)) if (until < now) delete this.meta.bans[au];
        this.meta.bans[t.au] = now + KICK_MS;
        await this.saveMeta();
        tws.serializeAttachment(null); // 닫히면서 나감 알림이 두 번 가지 않게 한다
        this.send(tws, { t: 'bye', code: 'kicked' });
        try { tws.close(4001, 'kicked'); } catch { /* 이미 끊긴 연결 */ }
        this.broadcast({ t: 'leave', id: t.cid });
        return;
      }
      case 'room': { // 교실 이름이나 급훈 바꾸기. 급훈은 비울 수 있고, 비우면 액자에 교실 이름이 보인다.
        let changed = false;
        if (typeof m.name === 'string') {
          const name = cleanText(m.name, LIMITS.ROOM_NAME);
          if (name) { this.meta.name = name; changed = true; }
        }
        if (typeof m.motto === 'string') { this.meta.motto = cleanText(m.motto, LIMITS.MOTTO); changed = true; }
        if (!changed) return;
        await this.saveMeta();
        this.broadcast({ t: 'room', name: this.meta.name, motto: this.meta.motto || '' });
        return;
      }
      case 'tv': { // 교실 TV: 유튜브 영상, 게시판 사진, 끄기
        if (!this.allow(ws, 'tv', 1000)) return;
        if (m.off === true) return this.setTv(null);
        if (Number.isInteger(m.photo)) {
          if (!this.sql.exec('SELECT id FROM photos WHERE id = ?', m.photo).toArray().length) return;
          return this.setTv({ k: 'photo', id: m.photo });
        }
        const v = youtubeId(m.url);
        if (!v) return this.send(ws, { t: 'err', code: 'bad_link' });
        return this.setTv({ k: 'yt', v, at: Date.now() });
      }
      case 'shot': // 단체 사진 카운트다운을 모두에게 알린다
        if (!this.allow(ws, 'shot', 5000)) return;
        this.broadcast({ t: 'shot' });
        return;
    }
  }

  async onJoin(ws, m) {
    if (!this.meta) return this.reject(ws, 'gone');
    if (typeof m.pid !== 'string' || !/^[a-f0-9]{16,64}$/.test(m.pid)) return this.reject(ws, 'bad');
    // pid는 브라우저에 저장된 무작위 값이다. 서버는 해시의 앞부분만 쓴다.
    const au = (await sha256(m.pid)).slice(0, 16);
    if ((this.meta.bans[au] ?? 0) > Date.now()) return this.reject(ws, 'kicked');

    const current = this.players();
    if (current.length >= LIMITS.MAX_PLAYERS) return this.reject(ws, 'full');

    const host = typeof m.hostKey === 'string' && m.hostKey.length < 100 && (await sha256(m.hostKey)) === this.meta.host;
    const look = cleanLook(m.look);
    const face = look.customFace ? cleanFace(m.face) : null;
    look.customFace = !!face;

    let cid;
    do { cid = randomHex(4); } while (current.some(([, a]) => a.cid === cid));

    const me = {
      cid, au, host,
      name: cleanText(m.name, LIMITS.NAME) || '이름 없음',
      look, face,
      // 뒷문 근처에서 시작해 칠판 쪽을 본다
      x: Math.round((4.4 + Math.random() * 0.8) * 100) / 100,
      z: Math.round((4.6 + Math.random() * 1.0) * 100) / 100,
      ry: Math.PI, vx: 0, vz: 0, run: false, a: '', seat: -1, say: '',
    };
    ws.serializeAttachment(me);

    const notes = this.sql.exec('SELECT id, au, by, body FROM notes ORDER BY id').toArray();
    this.send(ws, {
      t: 'welcome',
      you: pub(me),
      room: { name: this.meta.name, motto: this.meta.motto || '' },
      players: current.map(([, a]) => pub(a)),
      notes: notes.map((row) => this.noteFor(row, me)),
      wishes: this.sql.exec('SELECT id, au, by, body FROM wishes ORDER BY id').toArray().map((row) => this.wishFor(row, me)),
      photos: this.sql.exec('SELECT id, au, by FROM photos ORDER BY id').toArray().map((row) => ({ id: row.id, by: row.by, mine: row.au === me.au })),
      tv: this.tvNow(),
    });
    this.broadcast({ t: 'join', p: pub(me) }, ws);
    await this.touch();
    this.stat('visit', au);
  }

  leave(ws) {
    const me = ws.deserializeAttachment();
    if (!me || !me.cid) return;
    ws.serializeAttachment(null);
    this.broadcast({ t: 'leave', id: me.cid }, ws);
  }

  webSocketClose(ws) {
    this.leave(ws);
    try { ws.close(1000, 'bye'); } catch { /* 이미 끊긴 연결 */ }
  }

  webSocketError(ws) {
    this.leave(ws);
  }
}

/** 공개 통계. 사람을 구분하는 정보는 기기 구분값의 해시뿐이고, 날짜별 횟수만 내보낸다. */
export class Stats extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS counts (day TEXT NOT NULL, k TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, k));
      CREATE TABLE IF NOT EXISTS devices (h TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS seen (day TEXT NOT NULL, h TEXT NOT NULL, PRIMARY KEY (day, h));
      CREATE TABLE IF NOT EXISTS makers (h TEXT NOT NULL, at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS makers_h ON makers (h, at);
    `);
  }

  /** 교실을 만들어도 되는지. 한곳에서 10분에 10개, 하루에 40개까지 허락하고 만든 시각을 적어 둔다. */
  allowRoom(h) {
    if (typeof h !== 'string' || h.length > 64) return false;
    const now = Date.now();
    this.sql.exec('DELETE FROM makers WHERE at < ?', now - 24 * 3600 * 1000);
    const day = this.sql.exec('SELECT COUNT(*) AS n FROM makers WHERE h = ?', h).one().n;
    const recent = this.sql.exec('SELECT COUNT(*) AS n FROM makers WHERE h = ? AND at > ?', h, now - 10 * 60 * 1000).one().n;
    if (day >= ROOMS_PER_DAY || recent >= ROOMS_PER_10MIN) return false;
    this.sql.exec('INSERT INTO makers (h, at) VALUES (?, ?)', h, now);
    return true;
  }

  bump(k, n = 1) {
    if (!STAT_KEYS.includes(k)) return;
    this.sql.exec(
      'INSERT INTO counts (day, k, n) VALUES (?, ?, ?) ON CONFLICT (day, k) DO UPDATE SET n = n + excluded.n',
      kstDay(Date.now()), k, n,
    );
  }

  inserted(query, ...args) {
    const cursor = this.sql.exec(query, ...args);
    cursor.toArray();
    return cursor.rowsWritten > 0;
  }

  /** 입장 한 번. 처음 보는 기기면 누적 기기 수를, 오늘 처음이면 오늘 기기 수를 올린다. */
  visit(h) {
    if (typeof h !== 'string' || h.length > 64) return;
    const day = kstDay(Date.now());
    this.sql.exec('DELETE FROM seen WHERE day < ?', day);
    if (this.inserted('INSERT OR IGNORE INTO devices (h) VALUES (?)', h)) this.bump('devices');
    if (this.inserted('INSERT OR IGNORE INTO seen (day, h) VALUES (?, ?)', day, h)) this.bump('daily_devices');
    this.bump('joins');
  }

  summary() {
    const totals = Object.fromEntries(STAT_KEYS.map((k) => [k, 0]));
    for (const r of this.sql.exec('SELECT k, SUM(n) AS n FROM counts GROUP BY k')) totals[r.k] = r.n;
    delete totals.daily_devices; // 날짜별 값을 더한 숫자는 뜻이 없다

    const since = kstDay(Date.now() - 13 * 24 * 3600 * 1000);
    const byDay = new Map();
    for (const r of this.sql.exec('SELECT day, k, n FROM counts WHERE day >= ? ORDER BY day DESC', since)) {
      if (!byDay.has(r.day)) byDay.set(r.day, { day: r.day });
      byDay.get(r.day)[r.k] = r.n;
    }
    return { totals, days: [...byDay.values()], today: kstDay(Date.now()) };
  }
}
