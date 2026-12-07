// 화면 전체의 흐름: 첫 화면 → 캐릭터 만들기 → 교실. 입력, 카메라, 서버와의 통신을 여기서 잇는다.
import * as THREE from 'three';
import {
  LIMITS, LOOK, SKIN, HAIR_COLORS, TOP_COLORS, BOTTOM_COLORS, ACCENT_COLORS,
  HAIR_NAMES, TOP_NAMES, NECK_NAMES, BOTTOM_NAMES, SHOE_NAMES, GLASSES_NAMES, HAT_NAMES,
  FACE_NAMES, FACE_INK, ROOM, DANCES, cleanLook, isRoomCode,
} from './shared.js';
import { Avatar, drawFace } from './avatar.js';
import { buildWorld } from './world.js';
import { Board, BoardEditor } from './board.js';
import { setupThings } from './things.js';
import { createSound } from './sound.js';

// http로 들어오면 https로 옮긴다. 암호화되지 않은 연결로 방장 열쇠가 나가지 않게 하려는 것이다. (내 컴퓨터에서 돌릴 때는 예외)
if (location.protocol === 'http:' && !/^(localhost|127[.]0[.]0[.]1)$/.test(location.hostname)) {
  location.replace('https://' + location.host + location.pathname + location.search);
}

const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const store = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 저장 못 해도 계속 쓴다 */ } },
};
const lerpAngle = (a, b, k) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
};

const WALK = 2.6, RUN = 5.2, CROUCH = 1.2, JUMP_V = 4.6, GRAVITY = 14, RADIUS = 0.22;
const HEARTBEAT_MS = 1000; // 움직이는 동안 위치를 다시 알리는 간격

// ---------- 상태 ----------
let mode = 'boot'; // home | setup | joining | play | ended
let roomCode = '';
let roomName = '';
let ws = null;
let byeCode = '';
let world = null;
let editor = null;

/** 처음 온 사람에게 주는 무작위 차림. 안경과 머리 장식은 가끔만 나온다. */
function randomLook() {
  const look = {};
  for (const k of Object.keys(LOOK)) look[k] = Math.floor(Math.random() * LOOK[k]);
  if (Math.random() < 0.65) look.glasses = 0;
  if (Math.random() < 0.55) look.hat = 0;
  return cleanLook(look);
}

const me = {
  id: null, host: false,
  name: store.get('name', ''),
  look: store.get('look') ? cleanLook(store.get('look')) : randomLook(),
  face: store.get('face', null),
  x: 1.3, z: -5.5, y: 0, vy: 0, ry: 0, vx: 0, vz: 0, speed: 0,
  run: false, act: '', seat: -1, say: '', avatar: null,
};
if (!Array.isArray(me.face)) { me.face = null; me.look.customFace = false; }
const others = new Map();
const cam = { yaw: 0, pitch: 0.34, dist: 4.4 };

// ---------- 3D 준비 ----------
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 60);
const board = new Board(() => { if (world) world.boardTex.needsUpdate = true; editor?.paint(); });
world = buildWorld(scene, board.canvas);
me.avatar = new Avatar(me);
scene.add(me.avatar.root);
const things = setupThings({ send, toast, me, world, room: () => roomCode });
const sound = createSound(store.get('sound', true) !== false);
window.addEventListener('pointerdown', () => sound.unlock(), { capture: true });
window.addEventListener('keydown', () => sound.unlock(), { capture: true });

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // 안내 판이 화면을 가리는 동안에는 캐릭터가 남은 자리 가운데에 오도록 화면을 민다.
  if (mode === 'home' || mode === 'setup') {
    if (w > 720) camera.setViewOffset(w, h, -Math.min(208, w * 0.18), 0, w, h);
    else camera.setViewOffset(w, h, 0, h * 0.27, w, h);
  } else camera.clearViewOffset();
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

// ---------- 작은 도구 ----------
function toast(text, ms = 2600) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  $('toasts').append(el);
  setTimeout(() => el.remove(), ms);
}
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));
const dialogOpen = () => !!document.querySelector('dialog[open]');
const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '');
const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return { day: `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`, file: `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}` };
};

function setMode(next) {
  mode = next;
  $('home').hidden = next !== 'home';
  $('setup').hidden = next !== 'setup' && next !== 'joining';
  $('hud').hidden = next !== 'play';
  $('ended').hidden = next !== 'ended';
  resize();
}

let roomMotto = '';
function setRoomName(name, motto = roomMotto) {
  roomName = name;
  roomMotto = motto || '';
  const frame = roomMotto || name; // 액자에는 급훈을, 없으면 교실 이름을 적는다
  $('room-title').textContent = name;
  $('setup-room').textContent = `${name} 교실`;
  document.title = `${name} · 교실 롤링페이퍼`;
  world.setRoomName(frame);
  document.fonts?.load('40px Gaegu', frame + '우리 반 사진소원 나무').then(() => { world.setRoomName(roomMotto || roomName); world.drawSigns(); }, () => {});
}

function showEnded(code) {
  const text = {
    lost: ['연결이 끊어졌어요', '인터넷이 잠깐 끊겼을 수 있어요. 다시 들어가면 칠판은 그대로 있어요.'],
    kicked: ['방장이 내보냈어요', '10분이 지나면 다시 들어올 수 있어요.'],
    full: ['교실이 가득 찼어요', `한 교실에는 ${LIMITS.MAX_PLAYERS}명까지 들어올 수 있어요.`],
    not_found: ['없는 교실이에요', '주소를 다시 확인해 주세요. 30일 동안 아무도 오지 않은 교실은 사라져요.'],
  }[code] || ['들어갈 수 없어요', '잠시 뒤에 다시 해 주세요.'];
  $('ended-title').textContent = text[0];
  $('ended-text').textContent = text[1];
  $('ended-retry').hidden = code === 'not_found';
  setMode('ended');
}
$('ended-retry').addEventListener('click', () => location.reload());

// ---------- 첫 화면: 교실 만들기 ----------
$('create-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('button');
  btn.disabled = true;
  try {
    const res = await fetch('./api/rooms', { method: 'POST', body: JSON.stringify({ name: $('room-name').value }) });
    if (res.status === 429) return toast('교실을 너무 많이 만들었어요. 10분쯤 뒤에 다시 해 주세요.');
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.json();
    roomCode = data.code;
    store.set(`host:${roomCode}`, data.hostKey);
    history.replaceState(null, '', `?room=${roomCode}`);
    setRoomName(data.name);
    showSetup();
  } catch {
    toast('교실을 만들지 못했어요. 잠시 뒤에 다시 해 주세요.');
  } finally {
    btn.disabled = false;
  }
});

// ---------- 캐릭터 만들기 ----------
// [항목 이름, 제목, 색 목록 또는 null, 이름 목록 또는 null]
const TABS = [
  ['얼굴', [
    ['skin', '피부', SKIN, null],
    ['face', '표정', null, FACE_NAMES],
    ['glasses', '안경', null, GLASSES_NAMES],
  ]],
  ['머리', [
    ['hair', '머리 모양', null, HAIR_NAMES],
    ['hairColor', '머리 색', HAIR_COLORS, null],
    ['hat', '머리 장식', null, HAT_NAMES],
  ]],
  ['옷', [
    ['top', '윗옷', null, TOP_NAMES],
    ['topColor', '윗옷 색', TOP_COLORS, null],
    ['neck', '목 장식', null, NECK_NAMES],
    ['bottom', '아래옷', null, BOTTOM_NAMES],
    ['bottomColor', '아래옷 색', BOTTOM_COLORS, null],
    ['shoes', '신발', null, SHOE_NAMES],
    ['accent', '포인트 색 (넥타이, 리본, 머리 장식, 실내화)', ACCENT_COLORS, null],
  ]],
];
let lookTab = 0;

function refreshLook() {
  me.avatar.setLook(me.look, me.face);
  store.set('look', me.look);
  store.set('face', me.face);
  document.querySelectorAll('#look-options [data-key]').forEach((b) => {
    const key = b.dataset.key;
    const on = key === 'face'
      ? (b.dataset.value === 'custom' ? me.look.customFace : !me.look.customFace && me.look.face === Number(b.dataset.value))
      : me.look[key] === Number(b.dataset.value);
    b.setAttribute('aria-checked', String(on));
  });
  // 고른 윗옷에 쓰이지 않는 항목은 숨긴다. 하복 셔츠는 흰색뿐이고, 넥타이와 리본은 깃 있는 옷에만 맨다.
  const group = (key) => document.querySelector(`#look-options [data-group="${key}"]`);
  if (group('topColor')) group('topColor').hidden = me.look.top === 0;
  if (group('neck')) group('neck').hidden = me.look.top > 3;
}

function showLookTab(i) {
  lookTab = i;
  document.querySelectorAll('#look-options [role="tab"]').forEach((b, k) => b.setAttribute('aria-selected', String(k === i)));
  document.querySelectorAll('#look-options [role="tabpanel"]').forEach((p, k) => { p.hidden = k !== i; });
}

function buildLookOptions() {
  const host = $('look-options');
  host.textContent = '';
  const tabs = document.createElement('div');
  tabs.className = 'tabs';
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', '꾸밀 곳');
  host.append(tabs);
  TABS.forEach(([tabName, options], t) => {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'btn small';
    tab.textContent = tabName;
    tab.setAttribute('role', 'tab');
    tab.addEventListener('click', () => showLookTab(t));
    tabs.append(tab);
    const panel = document.createElement('div');
    panel.className = 'stack';
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-label', tabName);
    for (const [key, label, colors, names] of options) {
      const group = document.createElement('div');
      group.className = 'option';
      group.dataset.group = key;
      const title = document.createElement('span');
      title.textContent = label;
      title.id = `opt-${key}`;
      const choices = document.createElement('div');
      choices.className = 'choices';
      choices.setAttribute('role', 'radiogroup');
      choices.setAttribute('aria-labelledby', title.id);
      (colors || names).forEach((item, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.key = key;
        b.dataset.value = String(i);
        b.setAttribute('role', 'radio');
        if (colors) { b.className = 'swatch'; b.style.background = item; b.setAttribute('aria-label', `${label} ${i + 1}번`); }
        else { b.className = 'chip'; b.textContent = item; }
        b.addEventListener('click', () => {
          me.look[key] = i;
          if (key === 'face') me.look.customFace = false;
          refreshLook();
        });
        choices.append(b);
      });
      if (key === 'face') {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'chip';
        b.dataset.key = 'face';
        b.dataset.value = 'custom';
        b.setAttribute('role', 'radio');
        b.textContent = '직접 그리기';
        b.addEventListener('click', openFaceEditor);
        choices.append(b);
      }
      group.append(title, choices);
      panel.append(group);
    }
    host.append(panel);
  });
  const random = document.createElement('button');
  random.type = 'button';
  random.className = 'btn small';
  random.textContent = '무작위로';
  random.addEventListener('click', () => {
    const keep = me.look.customFace; // 직접 그린 얼굴은 그대로 둔다
    me.look = randomLook();
    me.look.customFace = keep;
    refreshLook();
  });
  tabs.append(random);
  showLookTab(lookTab);
  refreshLook();
}

function showSetup() {
  $('my-name').value = me.name;
  buildLookOptions();
  me.x = 1.3; me.z = -5.5; me.ry = 0;
  setMode('setup');
}

// 교실 안에서 다시 꾸미기. 꾸미는 동안은 내 화면에서만 칠판 앞 자리로 옮겨 가까이서 본다.
let restyle = null; // { x, z, ry, before(바꾸기 전 꾸밈), name }
function openRestyle() {
  if (mode !== 'play') return;
  if (me.seat >= 0) stand();
  me.act = baseAct();
  updateActions();
  restyle = { x: me.x, z: me.z, ry: me.ry, before: JSON.stringify([me.look, me.face]), name: me.name };
  $('setup-title').textContent = '내 캐릭터 꾸미기';
  $('enter-btn').textContent = '다 꾸몄어요';
  $('enter-btn').disabled = false;
  lookTab = 1;
  showSetup();
}
function closeRestyle(name) {
  const r = restyle;
  restyle = null;
  me.x = r.x; me.z = r.z; me.ry = r.ry;
  setMode('play');
  if (name !== r.name) send({ t: 'rename', name });
  if (JSON.stringify([me.look, me.face]) !== r.before) {
    send({ t: 'look', look: me.look, face: me.look.customFace ? me.face : null });
    toast('꾸미기를 바꿨어요.');
  }
}

$('setup-form').addEventListener('submit', (e) => {
  e.preventDefault();
  sound.unlock();
  const name = $('my-name').value.trim();
  if (!name) return $('my-name').focus();
  if (restyle) return closeRestyle(name);
  me.name = name;
  store.set('name', name);
  $('enter-btn').disabled = true;
  $('enter-btn').textContent = '들어가는 중...';
  setMode('joining');
  connect();
});

// ---------- 얼굴 직접 그리기 ----------
const faceEd = { strokes: [], stroke: null, ink: 0, width: 9, points: 0 };
const faceCanvas = $('face-canvas');
const faceCtx = faceCanvas.getContext('2d');

function paintFaceEditor() {
  faceCtx.clearRect(0, 0, 256, 256);
  faceCtx.fillStyle = SKIN[me.look.skin];
  faceCtx.fillRect(0, 0, 256, 256);
  const all = faceEd.stroke ? [...faceEd.strokes, faceEd.stroke] : faceEd.strokes;
  if (!all.length) return;
  const tmp = document.createElement('canvas');
  tmp.width = tmp.height = 256;
  drawFace(tmp.getContext('2d'), { customFace: true }, all);
  faceCtx.drawImage(tmp, 0, 0);
}

function openFaceEditor() {
  faceEd.strokes = me.look.customFace && me.face ? me.face.map((s) => ({ ...s, p: [...s.p] })) : [];
  faceEd.points = faceEd.strokes.reduce((n, s) => n + s.p.length / 2, 0);
  paintFaceEditor();
  $('face-dialog').showModal();
}

FACE_INK.forEach((c, i) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'swatch';
  b.style.background = c;
  b.setAttribute('role', 'radio');
  b.setAttribute('aria-label', ['검정', '갈색', '빨강', '파랑', '분홍'][i] + ' 펜');
  b.setAttribute('aria-checked', String(i === 0));
  b.addEventListener('click', () => {
    faceEd.ink = i;
    [...$('face-inks').children].forEach((x, k) => x.setAttribute('aria-checked', String(k === i)));
  });
  $('face-inks').append(b);
});
document.querySelectorAll('[data-face-w]').forEach((b) => b.addEventListener('click', () => {
  faceEd.width = Number(b.dataset.faceW);
  document.querySelectorAll('[data-face-w]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
}));
const facePos = (e) => {
  const r = faceCanvas.getBoundingClientRect();
  return [clamp(Math.round(((e.clientX - r.left) / r.width) * 255), 0, 255), clamp(Math.round(((e.clientY - r.top) / r.height) * 255), 0, 255)];
};
faceCanvas.addEventListener('pointerdown', (e) => {
  if (faceEd.points >= LIMITS.FACE_POINTS || faceEd.strokes.length >= LIMITS.FACE_STROKES) return toast('더 그릴 수 없어요. 한 획 되돌리기로 지워 주세요.');
  faceCanvas.setPointerCapture(e.pointerId);
  faceEd.stroke = { c: faceEd.ink, w: faceEd.width, p: facePos(e) };
  faceEd.points++;
  paintFaceEditor();
});
faceCanvas.addEventListener('pointermove', (e) => {
  const s = faceEd.stroke;
  if (!s || faceEd.points >= LIMITS.FACE_POINTS) return;
  const [x, y] = facePos(e);
  const dx = x - s.p[s.p.length - 2], dy = y - s.p[s.p.length - 1];
  if (dx * dx + dy * dy < 9) return;
  s.p.push(x, y);
  faceEd.points++;
  paintFaceEditor();
});
const faceUp = () => { if (faceEd.stroke) { faceEd.strokes.push(faceEd.stroke); faceEd.stroke = null; } };
faceCanvas.addEventListener('pointerup', faceUp);
faceCanvas.addEventListener('pointercancel', faceUp);
$('face-undo').addEventListener('click', () => {
  faceEd.strokes.pop();
  faceEd.points = faceEd.strokes.reduce((n, s) => n + s.p.length / 2, 0);
  paintFaceEditor();
});
$('face-clear').addEventListener('click', () => { faceEd.strokes = []; faceEd.points = 0; paintFaceEditor(); });
$('face-done').addEventListener('click', () => {
  if (!faceEd.strokes.length) return toast('먼저 얼굴을 그려 주세요.');
  me.face = faceEd.strokes;
  me.look.customFace = true;
  refreshLook();
  $('face-dialog').close();
});

// ---------- 서버와 통신 ----------
function send(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function connect() {
  let pid = store.get('pid');
  if (typeof pid !== 'string' || !/^[a-f0-9]{32}$/.test(pid)) {
    pid = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    store.set('pid', pid);
  }
  byeCode = '';
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/api/rooms/${roomCode}/ws`);
  ws.onopen = () => send({
    t: 'join', pid, name: me.name, look: me.look,
    face: me.look.customFace ? me.face : null,
    hostKey: store.get(`host:${roomCode}`) || undefined,
  });
  ws.onmessage = (e) => {
    if (e.data === 'pong') return;
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    onMessage(m);
  };
  ws.onclose = () => {
    clearInterval(pingTimer);
    if (mode === 'play' || mode === 'joining' || restyle) { restyle = null; showEnded(byeCode || 'lost'); }
  };
}
let pingTimer = 0;

function addOther(p) {
  if (others.has(p.id)) removeOther(p.id);
  const avatar = new Avatar(p);
  avatar.setSay(p.say);
  scene.add(avatar.root);
  others.set(p.id, {
    ...p, avatar, nx: p.x, nz: p.z, nry: p.ry, nvx: p.vx, nvz: p.vz, act: p.a, y: 0, vy: 0, lastT: performance.now(),
  });
  updatePeople();
}

function removeOther(id) {
  const o = others.get(id);
  if (!o) return;
  o.avatar.dispose();
  others.delete(id);
  updatePeople();
}

function onMessage(m) {
  switch (m.t) {
    case 'welcome': {
      me.id = m.you.id;
      me.host = m.you.host;
      me.name = m.you.name;
      me.x = m.you.x; me.z = m.you.z; me.ry = m.you.ry;
      me.avatar.setName(me.name, me.host);
      setRoomName(m.room.name, m.room.motto);
      for (const p of m.players) addOther(p);
      board.set(m.notes);
      things.welcome(m);
      enterPlay();
      break;
    }
    case 'join': addOther(m.p); toast(`${m.p.name} 들어왔어요`); break;
    case 'leave': removeOther(m.id); break;
    case 's': {
      const o = others.get(m.id);
      if (!o) break;
      Object.assign(o, { nx: m.x, nz: m.z, nry: m.ry, nvx: m.vx, nvz: m.vz, run: m.run, act: m.a, seat: m.seat, lastT: performance.now() });
      break;
    }
    case 'j': { const o = others.get(m.id); if (o && o.y === 0) o.vy = JUMP_V; break; }
    case 'say':
      if (m.id === me.id) {
        me.say = m.text;
        me.avatar.setSay(m.text);
        if (!m.text && me.act === 'hand') me.act = '';
        updateActions();
      } else {
        const o = others.get(m.id);
        if (o) { o.say = m.text; o.avatar.setSay(m.text); }
      }
      if ($('people-dialog').open) updatePeople();
      break;
    case 'name':
      if (m.id === me.id) { me.name = m.name; store.set('name', m.name); me.avatar.setName(m.name, me.host); }
      else { const o = others.get(m.id); if (o) { o.name = m.name; o.avatar.setName(m.name, o.host); } }
      updatePeople();
      break;
    case 'note': board.add(m.note); break;
    case 'note_del': board.remove(m.id); break;
    case 'board_clear': board.clear(); toast('방장이 칠판을 모두 지웠어요'); break;
    case 'room': setRoomName(m.name, m.motto); $('room-motto').value = roomMotto; break;
    case 'look': {
      const o = others.get(m.id);
      if (o) { o.look = m.look; o.face = m.face; o.avatar.setLook(m.look, m.face); }
      break;
    }
    case 'shot': takePhoto(true); break;
    case 'err':
      if (m.code === 'board_full') toast('칠판이 가득 찼어요. 방장에게 정리를 부탁해 주세요.');
      else things.message(m);
      break;
    case 'bye': byeCode = m.code; break;
    default: things.message(m);
  }
}

function enterPlay() {
  cam.yaw = 0.35; cam.pitch = 0.3; cam.dist = 5.2;
  $('host-section').hidden = !me.host;
  $('room-rename').value = roomName;
  setMode('play');
  updatePeople();
  updateActions();
  clearInterval(pingTimer);
  pingTimer = setInterval(() => { if (ws?.readyState === WebSocket.OPEN) ws.send('ping'); }, 50000);
  const touch = window.matchMedia('(pointer: coarse)').matches;
  toast(touch ? '왼쪽 아래 조이스틱으로 걸어요. 칠판, 뒤 게시판, 소원 나무, TV는 누르면 열려요.' : 'W A S D로 걸어요. 칠판, 뒤 게시판, 소원 나무, TV는 누르면 열려요.', 6000);
}

// ---------- 친구들 목록 ----------
let renameTarget = null;

function updatePeople() {
  $('people-count').textContent = String(others.size + (me.id ? 1 : 0));
  const list = $('people-list');
  if (!list) return;
  list.textContent = '';
  const row = (p, mine) => {
    const li = document.createElement('li');
    const who = document.createElement('span');
    who.className = 'who';
    who.textContent = p.name;
    li.append(who);
    const badge = (text, cls = '') => { const b = document.createElement('span'); b.className = `badge ${cls}`; b.textContent = text; li.append(b); };
    if (p.host) badge('방장');
    if (mine) badge('나', 'me');
    const btn = (text, fn, cls = '') => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `btn small ${cls}`;
      b.textContent = text;
      b.addEventListener('click', fn);
      li.append(b);
    };
    if (mine || me.host) btn('이름 고치기', () => {
      renameTarget = p.id;
      $('rename-text').value = p.name;
      $('rename-dialog').showModal();
    });
    if (me.host && !mine) {
      if (p.say) btn('말풍선 지우기', () => send({ t: 'hush', id: p.id }));
      if (!p.host) btn('내보내기', () => {
        if (window.confirm(`${p.name} 친구를 내보낼까요? 10분 동안 다시 들어올 수 없어요.`)) send({ t: 'kick', id: p.id });
      }, 'danger');
    }
    list.append(li);
  };
  if (me.id) row({ id: me.id, name: me.name, host: me.host, say: me.say }, true);
  for (const o of others.values()) row(o, false);
}
$('people-btn').addEventListener('click', () => { updatePeople(); $('people-dialog').showModal(); });
$('rename-form').addEventListener('submit', () => {
  const name = $('rename-text').value.trim();
  if (name) send({ t: 'rename', id: renameTarget, name });
});

// ---------- 메뉴(방장 기능, 도움말, 나가기), 초대 ----------
function openMenu() {
  $('room-rename').value = roomName;
  $('room-motto').value = roomMotto;
  $('sound-btn').textContent = sound.enabled ? '효과음 켜짐' : '효과음 꺼짐';
  $('sound-btn').setAttribute('aria-pressed', String(sound.enabled));
  $('menu-dialog').showModal();
}
$('menu-btn').addEventListener('click', openMenu);
$('restyle-btn').addEventListener('click', () => { $('menu-dialog').close(); openRestyle(); });
$('sound-btn').addEventListener('click', () => {
  sound.setEnabled(!sound.enabled);
  store.set('sound', sound.enabled);
  $('sound-btn').textContent = sound.enabled ? '효과음 켜짐' : '효과음 꺼짐';
  $('sound-btn').setAttribute('aria-pressed', String(sound.enabled));
});
$('motto-form').addEventListener('submit', (e) => {
  e.preventDefault();
  send({ t: 'room', motto: $('room-motto').value.trim() });
  toast($('room-motto').value.trim() ? '급훈을 바꿨어요' : '급훈을 지웠어요');
});
$('room-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('room-rename').value.trim();
  if (name) { send({ t: 'room', name }); toast('교실 이름을 바꿨어요'); }
});
$('group-shot-btn').addEventListener('click', () => { $('menu-dialog').close(); send({ t: 'shot' }); });
$('clear-board-btn').addEventListener('click', () => {
  if (window.confirm('칠판의 글과 그림을 모두 지울까요? 되돌릴 수 없어요.')) send({ t: 'board_clear' });
});
$('help-btn').addEventListener('click', () => { $('menu-dialog').close(); $('help-dialog').showModal(); });
$('leave-btn').addEventListener('click', () => {
  if (!window.confirm('교실에서 나갈까요? 초대 링크로 언제든 다시 들어올 수 있어요.')) return;
  mode = 'left'; ws?.close(); location.href = './';
});
$('invite-btn').addEventListener('click', async () => {
  const link = `${location.origin}${location.pathname}?room=${roomCode}`;
  try {
    await navigator.clipboard.writeText(link);
    toast('초대 링크를 복사했어요. 친구들에게 붙여 넣어 보내세요.');
  } catch {
    window.prompt('아래 주소를 복사해 친구들에게 보내세요.', link);
  }
});

// ---------- 동작 ----------
let emoteTimer = 0;
let runToggle = false;
const baseAct = () => (me.say ? 'hand' : '');
const seatTaken = (i) => { for (const o of others.values()) if (o.seat === i) return true; return false; };

function nearestSeat(maxDist = 1.7) {
  let best = -1, bd = maxDist * maxDist;
  world.seats.forEach((s, i) => {
    if (seatTaken(i)) return;
    const d = (s.x - me.x) ** 2 + (s.z - me.z) ** 2;
    if (d < bd) { bd = d; best = i; }
  });
  return best;
}

function sit(i) {
  if (seatTaken(i)) return toast('이미 다른 친구가 앉아 있어요.');
  me.seat = i;
  me.x = world.seats[i].x; me.z = world.seats[i].z; me.ry = Math.PI;
  me.y = 0; me.vy = 0;
  if (me.act === 'crouch') me.act = baseAct();
  updateActions();
}

function stand() {
  me.seat = -1;
  if (me.act === 'sleep') me.act = baseAct();
  updateActions();
}

let danceAt = -1;
const LASTING = [...DANCES, 'read', 'sleep', 'crouch']; // 그만할 때까지 이어지는 동작
function doAct(kind) {
  if (mode !== 'play') return;
  switch (kind) {
    case 'sit':
      if (me.seat >= 0) stand();
      else {
        const i = nearestSeat();
        if (i < 0) toast('의자 가까이 가서 눌러 주세요.');
        else sit(i);
      }
      break;
    case 'read': me.act = me.act === 'read' ? baseAct() : 'read'; break;
    case 'dance': // 누를 때마다 다음 춤으로 넘어간다. 멈추는 것은 그만하기 단추다.
      danceAt = (danceAt + 1) % DANCES.length;
      me.act = DANCES[danceAt];
      break;
    case 'stop': me.act = baseAct(); break;
    case 'ask':
      if (me.say) send({ t: 'say', text: '' });
      else { $('ask-text').value = ''; $('ask-dialog').showModal(); }
      break;
    case 'wave':
    case 'clap':
      me.act = kind;
      clearTimeout(emoteTimer);
      emoteTimer = setTimeout(() => { if (me.act === kind) { me.act = baseAct(); updateActions(); } }, 2400);
      break;
    case 'sleep':
      if (me.seat < 0) toast('의자에 앉으면 엎드릴 수 있어요.');
      else me.act = me.act === 'sleep' ? baseAct() : 'sleep';
      break;
    case 'crouch':
      if (me.seat >= 0) stand();
      me.act = me.act === 'crouch' ? baseAct() : 'crouch';
      break;
    case 'run': runToggle = !runToggle; break;
    case 'jump':
      if (me.seat >= 0) stand();
      if (me.act === 'crouch') me.act = baseAct();
      if (me.y === 0) { me.vy = JUMP_V; send({ t: 'j' }); }
      break;
  }
  updateActions();
}

function updateActions() {
  const label = (act, text, on) => {
    const b = document.querySelector(`[data-act="${act}"]`);
    if (!b) return;
    b.textContent = text;
    b.setAttribute('aria-pressed', String(!!on));
  };
  const dancing = DANCES.includes(me.act);
  label('sit', me.seat >= 0 ? '일어서기' : '앉기', me.seat >= 0);
  label('read', '책 읽기', me.act === 'read');
  label('dance', dancing ? '다른 춤' : '춤추기', dancing);
  // 펼침 단추는 그 안의 동작이 켜져 있으면 눌린 모양으로 보인다
  $('act-more').setAttribute('aria-pressed', String([...LASTING, 'wave', 'clap'].includes(me.act)));
  // 이어지는 동작을 하는 동안에는 바로 멈출 수 있는 단추를 보여 준다
  $('act-stop').hidden = !LASTING.includes(me.act);
  $('act-stop').textContent = dancing ? '춤 그만' : me.act === 'read' ? '책 덮기' : '그만하기';
  // 엎드리기는 의자에 앉았을 때만 된다
  document.querySelector('[data-act="sleep"]').setAttribute('aria-disabled', String(me.seat < 0));
  label('ask', me.say ? '질문 그만' : '질문하기', !!me.say);
  label('wave', '인사', me.act === 'wave');
  label('clap', '박수', me.act === 'clap');
  label('sleep', '엎드리기', me.act === 'sleep');
  label('crouch', '쭈그려 앉기', me.act === 'crouch');
  label('run', '뛰기', runToggle);
}
const showActMenu = (on) => { $('act-menu').hidden = !on; $('act-more').setAttribute('aria-expanded', String(on)); };
$('act-more').addEventListener('click', () => showActMenu($('act-menu').hidden));
document.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => { doAct(b.dataset.act); showActMenu(false); b.blur(); }));
$('jump-btn').addEventListener('click', () => doAct('jump'));
$('ask-form').addEventListener('submit', () => {
  const text = $('ask-text').value.trim();
  if (!text) return;
  send({ t: 'say', text });
  me.act = 'hand';
  updateActions();
});

// ---------- 칠판과 사진 ----------
editor = new BoardEditor(board, {
  send: (note) => send({ t: 'note', note }),
  del: (id) => send({ t: 'note_del', id }),
  isHost: () => me.host,
  toast,
});
const openBoard = () => { if (mode === 'play') { editor.setTool(editor.tool); editor.open(); } };
$('board-btn').addEventListener('click', openBoard);

function download(href, filename) {
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
}

$('board-save').addEventListener('click', () => {
  const s = stamp();
  const out = board.exportCanvas({ left: `${roomName} 롤링페이퍼`, right: `${s.day} · ${location.host}` });
  out.toBlob((blob) => {
    if (!blob) return toast('저장하지 못했어요.');
    const url = URL.createObjectURL(blob);
    download(url, `칠판-${s.file}.png`);
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    send({ t: 'stat', k: 'saves' });
    toast('칠판을 그림 파일로 저장했어요.');
  }, 'image/png');
});

let shooting = false;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function takePhoto(group) {
  if (shooting || mode !== 'play') return;
  shooting = true;
  const cd = $('countdown');
  cd.hidden = false;
  for (const n of group ? ['단체 사진!', '3', '2', '1'] : ['3', '2', '1']) {
    cd.textContent = n;
    cd.style.fontSize = n.length > 1 ? '72px' : '';
    await sleep(n.length > 1 ? 1200 : 900);
  }
  cd.hidden = true;
  // 방금 그린 화면을 바로 옮겨야 빈 그림이 되지 않는다.
  renderer.render(scene, camera);
  sound.shutter();
  const src = renderer.domElement;
  const foot = Math.round(src.height * 0.07);
  const out = document.createElement('canvas');
  out.width = src.width;
  out.height = src.height + foot;
  const ctx = out.getContext('2d');
  ctx.drawImage(src, 0, 0);
  ctx.fillStyle = '#f7f2e8';
  ctx.fillRect(0, src.height, out.width, foot);
  ctx.fillStyle = '#22302b';
  ctx.font = `${Math.round(foot * 0.56)}px Gaegu, "Malgun Gothic", sans-serif`;
  ctx.textBaseline = 'middle';
  const s = stamp();
  ctx.fillText(`${roomName} · ${s.day}`, foot * 0.4, src.height + foot / 2);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#55635d';
  ctx.fillText(location.host, out.width - foot * 0.4, src.height + foot / 2);
  const url = out.toDataURL('image/jpeg', 0.92);
  // 혼자 찍은 사진은 바로 게시판에 붙인다. 단체 사진은 방장 것 한 장만 붙인다.
  const posted = !group || me.host;
  if (posted) things.postPhoto(src);
  $('photo-hint').textContent = posted ? '이 사진은 교실 뒤 게시판에도 붙어요. 게시판을 누르면 뗄 수 있어요.' : '단체 사진은 방장이 찍은 한 장만 뒤 게시판에 붙어요.';

  $('flash').hidden = false;
  setTimeout(() => { $('flash').hidden = true; }, 500);
  $('photo-title').textContent = group ? '단체 사진' : '찍은 사진';
  $('photo-img').src = url;
  $('photo-save').href = url;
  $('photo-save').download = `교실사진-${s.file}.jpg`;
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  $('photo-dialog').showModal();
  shooting = false;
}
$('photo-btn').addEventListener('click', () => takePhoto(false));
$('photo-save').addEventListener('click', () => send({ t: 'stat', k: 'photos' }));

// ---------- 입력 ----------
const keys = new Set();
window.addEventListener('keydown', (e) => {
  if (mode !== 'play' || typing(e) || dialogOpen() || e.ctrlKey || e.metaKey || e.altKey) return;
  // 한글 입력 상태에서도 되도록 글자가 아니라 자판 위치(code)로 본다.
  if (/^(Arrow|Space)/.test(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'Space') doAct('jump');
  else if (e.code === 'KeyC') doAct('crouch');
  else if (e.code === 'KeyE') doAct('sit');
  else if (e.code === 'KeyQ') doAct('ask');
  else if (e.code === 'KeyB') openBoard();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

const stick = { x: 0, y: 0, id: null };
const stickEl = $('stick');
const moveStick = (e) => {
  const r = stickEl.getBoundingClientRect();
  let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
  const len = Math.hypot(dx, dy), max = 44;
  if (len > max) { dx *= max / len; dy *= max / len; }
  stick.x = dx / max; stick.y = -dy / max;
  $('stick-knob').style.transform = `translate(${dx}px, ${dy}px)`;
};
stickEl.addEventListener('pointerdown', (e) => { stick.id = e.pointerId; stickEl.setPointerCapture(e.pointerId); moveStick(e); });
stickEl.addEventListener('pointermove', (e) => { if (e.pointerId === stick.id) moveStick(e); });
const endStick = () => { stick.id = null; stick.x = stick.y = 0; $('stick-knob').style.transform = ''; };
stickEl.addEventListener('pointerup', endStick);
stickEl.addEventListener('pointercancel', endStick);

function inputVector() {
  const k = (a, b) => (keys.has(a) || keys.has(b) ? 1 : 0);
  let x = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft') + stick.x;
  let y = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown') + stick.y;
  const len = Math.hypot(x, y);
  if (len > 1) { x /= len; y /= len; }
  return { x, y, len: Math.min(1, len) };
}

// 화면 끌기: 둘러보기. 짧게 누르면 의자나 칠판 고르기.
const pointers = new Map();
let dragDist = 0, downAt = 0, pinch = 0;
const raycaster = new THREE.Raycaster();

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) { dragDist = 0; downAt = performance.now(); }
  if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
});
let hoverAt = 0;
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) {
    // 마우스를 올렸을 때 누를 수 있는 물건이면 손 모양으로 바꾼다
    if (mode === 'play' && e.pointerType === 'mouse' && performance.now() - hoverAt > 80) {
      hoverAt = performance.now();
      canvas.style.cursor = hitAt(e) ? 'pointer' : '';
    }
    return;
  }
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  if (pointers.size === 1) {
    dragDist += Math.abs(dx) + Math.abs(dy);
    if (mode === 'play') {
      cam.yaw -= dx * 0.006;
      cam.pitch = clamp(cam.pitch + dy * 0.005, 0.02, 1.25);
    } else if (mode === 'setup') me.ry += dx * 0.012; // 꾸미는 동안에는 캐릭터를 돌려 본다
  } else if (pointers.size === 2 && mode === 'play') {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    cam.dist = clamp(cam.dist * (pinch / d), 2, 9);
    pinch = d;
  }
});
const pointerEnd = (e) => {
  if (!pointers.has(e.pointerId)) return;
  const tap = pointers.size === 1 && dragDist < 8 && performance.now() - downAt < 450;
  pointers.delete(e.pointerId);
  if (tap && mode === 'play' && e.type === 'pointerup') pick(e);
};
canvas.addEventListener('pointerup', pointerEnd);
canvas.addEventListener('pointercancel', pointerEnd);
canvas.addEventListener('wheel', (e) => {
  if (mode !== 'play') return;
  e.preventDefault();
  cam.dist = clamp(cam.dist + e.deltaY * 0.004, 2, 9);
}, { passive: false });

function hitAt(e) {
  const r = canvas.getBoundingClientRect();
  raycaster.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
  return raycaster.intersectObjects(world.pickables, false)[0] || null;
}

function pick(e) {
  showActMenu(false);
  const hit = hitAt(e);
  if (!hit) return;
  const name = hit.object.name;
  if (name === 'board') return openBoard();
  if (name === 'motto') {
    if (!me.host) return toast('급훈은 방장이 정해요.');
    openMenu();
    return $('room-motto').focus();
  }
  if (name === 'chair' && hit.instanceId != null) {
    const s = world.seats[hit.instanceId];
    if ((s.x - me.x) ** 2 + (s.z - me.z) ** 2 > 9) return toast('의자 가까이 가서 눌러 주세요.');
    return sit(hit.instanceId);
  }
  things.open(name);
}

// ---------- 매 프레임 ----------
function collide(x, z) {
  x = clamp(x, -ROOM.X, ROOM.X);
  z = clamp(z, ROOM.Z_MIN, ROOM.Z_MAX);
  for (const b of world.colliders) {
    const cx = clamp(x, b.x0, b.x1), cz = clamp(z, b.z0, b.z1);
    const dx = x - cx, dz = z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= RADIUS * RADIUS) continue;
    if (d2 > 1e-8) {
      const d = Math.sqrt(d2);
      x = cx + (dx / d) * RADIUS;
      z = cz + (dz / d) * RADIUS;
    } else {
      // 상자 안에 들어와 버렸으면 가장 가까운 면으로 밀어낸다
      const left = x - b.x0, right = b.x1 - x, front = z - b.z0, back = b.z1 - z;
      const m = Math.min(left, right, front, back);
      if (m === left) x = b.x0 - RADIUS;
      else if (m === right) x = b.x1 + RADIUS;
      else if (m === front) z = b.z0 - RADIUS;
      else z = b.z1 + RADIUS;
    }
  }
  return [x, z];
}

let lastKey = '', lastSent = 0;
let heardAct = '', nextPage = 0;
const HEAR = 7; // 다른 사람의 소리가 들리는 거리(m)
const nearness = (o) => Math.max(0, 1 - Math.hypot(o.x - me.x, o.z - me.z) / HEAR);

function updateMe(dt, now) {
  const inp = mode === 'play' && !dialogOpen() ? inputVector() : { x: 0, y: 0, len: 0 };
  me.run = (keys.has('ShiftLeft') || keys.has('ShiftRight') || runToggle) && me.act !== 'crouch';
  let dirKey = 'x';
  if (inp.len > 0.12) {
    if (me.seat >= 0) stand();
    if (me.act === 'read') { me.act = baseAct(); updateActions(); }
    // 카메라가 보는 방향을 기준으로 움직인다
    const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw);
    const rx = Math.cos(cam.yaw), rz = -Math.sin(cam.yaw);
    let dx = fx * inp.y + rx * inp.x, dz = fz * inp.y + rz * inp.x;
    const dl = Math.hypot(dx, dz) || 1;
    dx /= dl; dz /= dl;
    const speed = (me.act === 'crouch' ? CROUCH : me.run ? RUN : WALK) * inp.len;
    me.vx = dx * speed; me.vz = dz * speed; me.speed = speed;
    me.ry = lerpAngle(me.ry, Math.atan2(dx, dz), 1 - Math.exp(-dt * 14));
    [me.x, me.z] = collide(me.x + me.vx * dt, me.z + me.vz * dt);
    dirKey = String(Math.round(Math.atan2(dx, dz) / 0.4));
  } else {
    me.vx = me.vz = me.speed = 0;
  }
  if (me.y > 0 || me.vy > 0) {
    me.vy -= GRAVITY * dt;
    me.y += me.vy * dt;
    if (me.y <= 0) { me.y = 0; me.vy = 0; }
  }
  me.avatar.root.position.set(me.x, 0, me.z);
  me.avatar.root.rotation.y = me.ry;
  me.avatar.update(dt, { speed: me.speed, run: me.run, y: me.y, act: me.act, seated: me.seat >= 0 });

  if (mode !== 'play') { sound.setDance(null); return; }
  // 내 동작의 소리: 박수, 책장(읽는 동안 가끔 한 장씩), 춤 장단
  if (me.act !== heardAct) {
    heardAct = me.act;
    if (me.act === 'clap') sound.claps(1);
    if (me.act === 'read') { sound.page(1); nextPage = now + 4000 + Math.random() * 3000; }
  }
  if (me.act === 'read' && now > nextPage) { sound.page(1); nextPage = now + 4000 + Math.random() * 3000; }
  // 상태가 바뀌었을 때와, 움직이는 동안 1초에 한 번만 서버에 알린다.
  const key = `${dirKey}|${me.run}|${me.act}|${me.seat}`;
  const since = now - lastSent;
  if ((key !== lastKey && since > 100) || (me.speed > 0 && since > HEARTBEAT_MS)) {
    lastKey = key;
    lastSent = now;
    const r2 = (v) => Math.round(v * 100) / 100;
    send({ t: 's', x: r2(me.x), z: r2(me.z), ry: r2(lerpAngle(0, me.ry, 1)), vx: r2(me.vx), vz: r2(me.vz), run: me.run, a: me.act, seat: me.seat });
  }
}

function updateOthers(dt, now) {
  const k = 1 - Math.exp(-dt * 10);
  let danceNear = 0, danceKind = null;
  for (const o of others.values()) {
    let speed = 0;
    if (o.seat >= 0 && world.seats[o.seat]) {
      const s = world.seats[o.seat];
      o.nx = s.x; o.nz = s.z; o.nry = Math.PI;
    } else if (now - o.lastT < 1600) {
      // 다음 소식이 올 때까지는 마지막으로 들은 속도로 계속 간다고 본다
      o.nx = clamp(o.nx + o.nvx * dt, -ROOM.X, ROOM.X);
      o.nz = clamp(o.nz + o.nvz * dt, ROOM.Z_MIN, ROOM.Z_MAX);
      speed = Math.hypot(o.nvx, o.nvz);
    }
    o.x += (o.nx - o.x) * k;
    o.z += (o.nz - o.z) * k;
    o.ry = lerpAngle(o.ry, o.nry, k);
    if (o.y > 0 || o.vy > 0) {
      o.vy -= GRAVITY * dt;
      o.y += o.vy * dt;
      if (o.y <= 0) { o.y = 0; o.vy = 0; }
    }
    o.avatar.root.position.set(o.x, 0, o.z);
    o.avatar.root.rotation.y = o.ry;
    o.avatar.update(dt, { speed, run: o.run, y: o.y, act: o.act, seated: o.seat >= 0 });
    // 가까이 있는 사람의 박수와 춤은 작게 들린다
    if (o.act !== o.heard) {
      o.heard = o.act;
      if (o.act === 'clap') sound.claps(nearness(o) * 0.6);
    }
    if (DANCES.includes(o.act) && nearness(o) > danceNear) { danceNear = nearness(o); danceKind = o.act; }
  }
  // 춤 장단은 한 번에 하나만 튼다. 내가 추면 내 춤, 아니면 가장 가까운 사람의 춤이다.
  if (mode !== 'play') return;
  if (DANCES.includes(me.act)) sound.setDance(me.act, 1);
  else sound.setDance(danceNear > 0.05 ? danceKind : null, danceNear * 0.5);
}

const target = new THREE.Vector3();
const setupCam = { y: 0.68, d: 2.4 };
let tagHidden = false;
const CAM_ROOM = { x: 5.7, y: 3.15, z0: -6.7, z1: 6.7 }; // 벽(x ±6, z ±7)과 천장(3.4) 안쪽
function updateCamera() {
  if (mode === 'play') {
    target.set(me.x, 1.0 + me.y * 0.4, me.z);
    const c = Math.cos(cam.pitch);
    // 카메라는 교실 안에 머문다. 벽 밖으로 나가면 벽이 사라져 교실 밖 빈 곳이 보이기 때문이다.
    // 벽에 닿으면 먼저 캐릭터 쪽으로 다가가고(절반까지), 그래도 모자라면 벽을 따라 미끄러진다.
    const ox = cam.dist * Math.sin(cam.yaw) * c, oy = cam.dist * Math.sin(cam.pitch), oz = cam.dist * Math.cos(cam.yaw) * c;
    const room = (o, t, lo, hi) => (o > 0 ? (hi - t) / o : o < 0 ? (lo - t) / o : 1);
    const fit = clamp(Math.min(room(ox, target.x, -CAM_ROOM.x, CAM_ROOM.x), room(oy, target.y, 0.3, CAM_ROOM.y), room(oz, target.z, CAM_ROOM.z0, CAM_ROOM.z1)), 0.45, 1);
    // 벽 때문에 다가간 만큼 카메라를 들어 올려 머리 너머로 내려다본다. 그러지 않으면 캐릭터 뒤통수가 화면을 가린다.
    // 구석에 몰려 옆으로 물러날 자리가 없으면 그만큼 더 높이 올라가, 캐릭터와의 거리를 원래의 절반 이상으로 지킨다.
    const squeeze = 1 - fit;
    const px = clamp(target.x + ox * fit, -CAM_ROOM.x, CAM_ROOM.x);
    const pz = clamp(target.z + oz * fit, CAM_ROOM.z0, CAM_ROOM.z1);
    const flat = Math.hypot(px - target.x, pz - target.z);
    const up = Math.max(oy * fit + squeeze * 1.2, Math.sqrt(Math.max(0, (cam.dist * 0.5) ** 2 - flat * flat)));
    camera.position.set(px, clamp(target.y + up, 0.3, CAM_ROOM.y), pz);
    target.y += squeeze * 0.9;
  } else {
    // 얼굴과 머리를 고를 때는 가까이에서, 옷을 고를 때는 온몸이 보이게 비춘다
    const close = mode !== 'home' && lookTab < 2;
    tagHidden = close; // 가까이 비출 때는 이름표가 화면 위로 잘려서 잠깐 숨긴다
    setupCam.y += ((close ? 0.97 : 0.68) - setupCam.y) * 0.12;
    setupCam.d += ((close ? 1.25 : 2.4) - setupCam.d) * 0.12;
    target.set(1.3, setupCam.y, -5.5);
    camera.position.set(1.3, setupCam.y + 0.12, -5.5 + setupCam.d);
  }
  if (mode === 'play') tagHidden = false;
  if (me.avatar) me.avatar.nameTag.sprite.visible = !tagHidden && !!me.avatar.name;
  camera.lookAt(target);
  world.updateWalls(camera.position);
}

let prev = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - prev) / 1000);
  prev = now;
  updateMe(dt, now);
  updateOthers(dt, now);
  updateCamera();
  world.updateClock();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

// ---------- 시작 ----------
async function start() {
  const code = (new URLSearchParams(location.search).get('room') || '').trim().toUpperCase();
  requestAnimationFrame(frame);
  if (!code) {
    world.setRoomName('우리 반');
    document.fonts?.load('40px Gaegu', '우리 반').then(() => world.setRoomName('우리 반'), () => {});
    return setMode('home');
  }
  if (!isRoomCode(code)) return showEnded('not_found');
  roomCode = code;
  try {
    const res = await fetch(`./api/rooms/${code}`);
    if (res.status === 404) return showEnded('not_found');
    if (!res.ok) throw new Error(String(res.status));
    const info = await res.json();
    setRoomName(info.name);
    if (info.count >= info.max) return showEnded('full');
    showSetup();
  } catch {
    showEnded('lost');
  }
}
resize();
start();
