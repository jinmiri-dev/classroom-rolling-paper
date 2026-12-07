// 캐릭터. 둥근 도형(공, 원통, 돌려 깎은 몸통)을 조립하고, 관절 각도를 매 프레임 조금씩 목표로 옮겨 움직임을 만든다.
// 머리가 큰 2.5등신이다. 캐릭터는 자기 기준 +Z 쪽을 본다. 팔다리는 아래로 늘어진 상태가 0이고, x축 음수 회전이 앞으로 드는 방향이다.
// 한 교실에 40명까지 들어오므로, 같이 움직이는 조각(머리, 몸통, 팔, 다리)은 하나로 합쳐 그리는 횟수를 줄인다.
import * as THREE from 'three';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';
import { SKIN, HAIR_COLORS, TOP_COLORS, BOTTOM_COLORS, ACCENT_COLORS, FACE_INK } from './shared.js';

export const HIP_Y = 0.4;
export const SEAT_Y = 0.46;
const HEAD_R = 0.25;
const HAIR = { r: 0.275, y: 0.035, z: -0.045 }; // 머리카락 덩어리의 기본 공. 머리보다 크고 뒤로 물러나 있어 얼굴만 드러난다.
const WHITE = '#f6f3ec';
const DARK = '#2a2623';
const PI = Math.PI;

const MAT = new THREE.MeshLambertMaterial({ vertexColors: true });
const MAT_DOUBLE = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
const SHADOW_MAT = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18, depthWrite: false });
const SHADOW_GEO = new THREE.CircleGeometry(0.24, 20);

const shade = (hex, k) => `#${new THREE.Color(hex).multiplyScalar(k).getHexString()}`;
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const ball = (r = 1, ws = 16, hs = 12) => new THREE.SphereGeometry(r, ws, hs);
const tube = (r0, r1, h, seg = 12) => new THREE.CylinderGeometry(r0, r1, h, seg);

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

/** 색이 다른 도형 여러 개를 모아 한 덩어리 메시로 만든다. */
export class Part {
  constructor() { this.geos = []; }

  add(geo, color, x = 0, y = 0, z = 0, { rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
    _q.setFromEuler(_e.set(rx, ry, rz));
    geo.applyMatrix4(_m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz)));
    _c.set(color);
    const n = geo.attributes.position.count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { colors[i * 3] = _c.r; colors[i * 3 + 1] = _c.g; colors[i * 3 + 2] = _c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.geos.push(geo);
    return this;
  }

  mesh(material = MAT) {
    const merged = mergeGeometries(this.geos);
    for (const g of this.geos) g.dispose();
    return new THREE.Mesh(merged, material);
  }
}

/** 얼굴 그림. 256x256 투명 캔버스에 기본 얼굴이나 직접 그린 획을 그린다. */
export function drawFace(ctx, look, face) {
  ctx.clearRect(0, 0, 256, 256);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (look.customFace && face && face.length) {
    for (const s of face) {
      ctx.strokeStyle = ctx.fillStyle = FACE_INK[s.c] || FACE_INK[0];
      ctx.lineWidth = s.w;
      ctx.beginPath();
      ctx.moveTo(s.p[0], s.p[1]);
      if (s.p.length === 2) ctx.lineTo(s.p[0] + 0.1, s.p[1]);
      for (let i = 2; i < s.p.length; i += 2) ctx.lineTo(s.p[i], s.p[i + 1]);
      ctx.stroke();
    }
    return;
  }
  const ink = FACE_INK[0];
  const oval = (x, y, rx, ry) => { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, PI * 2); ctx.fill(); };
  const L = 84, R = 172, EY = 144; // 두 눈의 x, 눈높이
  // 반짝이는 큰 눈
  const eye = (x, rx = 16, ry = 21) => {
    ctx.fillStyle = ink; oval(x, EY, rx, ry);
    ctx.fillStyle = '#7a4a34'; oval(x, EY + ry * 0.38, rx * 0.66, ry * 0.46); // 눈동자 아래쪽의 갈색 빛
    ctx.fillStyle = '#fff'; oval(x - rx * 0.3, EY - ry * 0.42, rx * 0.42, ry * 0.36); oval(x + rx * 0.4, EY + ry * 0.4, rx * 0.2, rx * 0.2);
  };
  const brow = (x, y, tilt) => {
    ctx.strokeStyle = ink; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(x - 13, y + tilt); ctx.quadraticCurveTo(x, y - 5, x + 13, y - tilt); ctx.stroke();
  };
  const smile = (r = 15, y = 166) => {
    ctx.strokeStyle = ink; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(128, y, r, 0.14 * PI, 0.86 * PI); ctx.stroke();
  };
  ctx.fillStyle = 'rgba(255, 128, 140, 0.42)'; // 볼
  oval(54, 174, 21, 12); oval(202, 174, 21, 12);
  const kind = look.face;
  if (kind === 0) { // 웃는 얼굴
    eye(L); eye(R); brow(L, 110, 2); brow(R, 110, -2); smile(15, 170);
  } else if (kind === 1) { // 차분한 얼굴: 반쯤 감은 눈
    for (const x of [L, R]) {
      ctx.fillStyle = ink;
      ctx.beginPath(); ctx.ellipse(x, EY - 2, 13, 15, 0, 0, PI); ctx.fill();
      ctx.strokeStyle = ink; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(x - 16, EY - 2); ctx.lineTo(x + 16, EY - 2); ctx.stroke();
      ctx.fillStyle = '#fff'; oval(x - 4, EY + 3, 4, 3.5);
    }
    brow(L, 118, 0); brow(R, 118, 0);
    ctx.strokeStyle = ink; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(118, 180); ctx.lineTo(138, 180); ctx.stroke();
  } else if (kind === 2) { // 윙크
    ctx.strokeStyle = ink; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.arc(L, EY + 10, 15, 1.12 * PI, 1.88 * PI); ctx.stroke();
    eye(R); brow(L, 112, 2); brow(R, 107, -3);
    ctx.fillStyle = ink; // 벌린 입
    ctx.beginPath(); ctx.arc(128, 168, 15, 0, PI); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e8707a';
    ctx.beginPath(); ctx.ellipse(128, 178, 8, 4.5, 0, 0, PI * 2); ctx.fill();
  } else { // 깜짝
    eye(L, 17, 19); eye(R, 17, 19); brow(L, 104, 3); brow(R, 104, -3);
    ctx.fillStyle = ink; oval(128, 184, 8, 10);
  }
}

/**
 * 머리카락. 얇은 껍데기가 아니라 덩어리(늘린 공)를 겹쳐 만든다.
 * 기본 덩어리는 머리보다 조금 크고 뒤로 물러난 공이라, 두 공이 만나는 선이 자연스러운 이마선이 된다.
 * 좌표는 머리 중심 기준이고 얼굴이 +Z, 캐릭터의 왼쪽이 +X다.
 */
function addHair(part, style, color, hat = 0) {
  const under = hat >= 3; // 모자나 비니를 쓰면 그 밖으로 머리카락이 뚫고 나오지 않게 납작하게 누른다
  const mass = (x, y, z, sx, sy, sz, o = {}) => part.add(ball(1, 20, 14), color, x, y, z, { sx, sy, sz, ...o });
  const base = (r = HAIR.r, y = HAIR.y, z = HAIR.z) => part.add(ball(1, 28, 20), color, 0, y, z, { sx: r, sy: r, sz: r });
  // 머리에 딱 붙는 반구. 뒤로 기울여 이마는 드러내고 뒤통수는 덮는다. 가장자리가 곧 이마선이라 선이 매끈하다.
  const cap = (extra, tilt, y = 0) => part.add(new THREE.SphereGeometry(HEAD_R + extra, 32, 12, 0, PI * 2, 0, 0.5 * PI), color, 0, y, 0, { rx: -tilt });
  // 앞머리: 이마 곡선을 따라 둘러 놓는 납작한 덩어리들. [정면에서 옆으로 돈 각, 높이, 폭, 길이, 기울기]
  const fringe = (pieces) => {
    for (const [a, y, w, h, tilt = 0] of pieces) {
      if (under) mass(Math.sin(a) * 0.195, y - 0.03, Math.cos(a) * 0.195, w * 0.9, h * 0.7, 0.046, { ry: a, rz: tilt });
      else mass(Math.sin(a) * 0.195, y, Math.cos(a) * 0.195, w, h, 0.078, { ry: a, rz: tilt });
    }
  };
  const bangs = {
    full: () => fringe([[0, 0.105, 0.115, 0.105], [-0.72, 0.1, 0.105, 0.11], [0.72, 0.1, 0.105, 0.11]]),
    swept: (d = 1) => fringe([[d * -0.62, 0.135, 0.1, 0.09, d * 0.3], [d * 0.08, 0.118, 0.13, 0.1, d * 0.22], [d * 0.8, 0.085, 0.1, 0.12, d * 0.12]]),
    parted: () => fringe([[0.5, 0.13, 0.12, 0.085, -0.5], [-0.5, 0.13, 0.12, 0.085, 0.5], [1.02, 0.08, 0.085, 0.115, -0.1], [-1.02, 0.08, 0.085, 0.115, 0.1]]),
    wispy: () => fringe([[-0.86, 0.1, 0.07, 0.115, 0.1], [-0.42, 0.11, 0.05, 0.11, 0.05], [0, 0.115, 0.05, 0.105], [0.42, 0.11, 0.05, 0.11, -0.05], [0.86, 0.1, 0.07, 0.115, -0.1]]),
  };
  // 귀 앞으로 내려오는 옆머리
  const sideLocks = (len = 0.13, y = -0.07) => {
    mass(0.215, y, 0.085, 0.045, len, 0.055, { rz: 0.08 });
    mass(-0.215, y, 0.085, 0.045, len, 0.055, { rz: -0.08 });
  };

  switch (style) {
    case 0: // 짧은 머리: 옆으로 넘긴 앞머리
      base(0.272, 0.04, -0.04); bangs.swept(1);
      break;
    case 1: // 가르마
      base(0.274, 0.04, -0.04); bangs.parted();
      break;
    case 2: // 일자 앞머리: 귀를 살짝 덮는 바가지 머리
      base(); bangs.full();
      mass(0, -0.01, -0.04, 0.282, 0.2, 0.26);
      break;
    case 3: // 단발: 턱선까지
      base(0.28); bangs.full(); sideLocks(0.15, -0.08);
      mass(0, -0.06, -0.085, 0.292, 0.25, 0.215);
      break;
    case 4: // 긴 생머리: 등까지
      base(0.28); bangs.wispy(); sideLocks(0.2, -0.12);
      mass(0, -0.05, -0.09, 0.288, 0.26, 0.21);
      mass(0, -0.33, -0.135, 0.215, 0.3, 0.085);
      break;
    case 5: // 포니테일
      base(0.272, 0.04, -0.04); bangs.swept(-1); sideLocks(0.1, -0.05);
      mass(0, 0.15, -0.29, 0.065, 0.065, 0.065);
      mass(0, -0.04, -0.375, 0.07, 0.21, 0.075, { rx: 0.3 });
      break;
    case 6: // 양갈래
      base(); bangs.full();
      mass(0.275, -0.17, -0.04, 0.08, 0.17, 0.08, { rz: 0.18 });
      mass(-0.275, -0.17, -0.04, 0.08, 0.17, 0.08, { rz: -0.18 });
      break;
    case 7: // 똥머리
      base(0.272, 0.04, -0.04); bangs.parted(); sideLocks(0.11, -0.06);
      if (!under) mass(0, 0.335, -0.075, 0.11, 0.1, 0.11);
      break;
    case 8: // 곱슬머리: 작은 공을 머리 둘레에 둘러 붙인다
      cap(0.012, 0.42, 0.01);
      for (const [elev, count, twist] of [[90, 1, 0], [58, 6, 0], [28, 10, 0.314], [-2, 9, 0], [-32, 7, 0.4]]) {
        for (let i = 0; i < count; i++) {
          const e = (elev * PI) / 180;
          const az = (i / count) * PI * 2 + twist;
          const x = Math.cos(e) * Math.sin(az), y = Math.sin(e), z = Math.cos(e) * Math.cos(az);
          if (elev < 20 && z > 0.05) continue; // 얼굴 자리는 비운다
          if (under && elev > 20) continue;    // 모자에 덮이는 곱슬은 만들지 않는다
          const front = elev < 40 && z > 0.55; // 이마 위 곱슬은 작게, 조금 위로
          const r = front ? 0.07 : 0.092;
          part.add(ball(1, 12, 9), color, x * 0.235, y * 0.235 + (front ? 0.05 : 0.02), z * 0.235 - 0.01, { sx: r, sy: r, sz: r });
        }
      }
      break;
    default: // 까까머리
      cap(0.008, 0.5, 0.004);
  }
}

function addHat(part, hat, color, hair = 0) {
  const { r, y, z } = HAIR;
  if (hat === 1) { // 머리띠
    // 머리카락 공의 가장 넓은 둘레 바로 앞에 붙인다. 앞으로 나올수록 화면에서 커 보여 머리에서 뜬다.
    // 까까머리는 머리에 바짝, 곱슬머리는 곱슬 위로 보이게 둘레를 따로 잡는다.
    if (hair === 9) part.add(new THREE.TorusGeometry(HEAD_R + 0.014, 0.015, 8, 32, PI), color, 0, 0, 0.005, { rx: 0.1 });
    else if (hair === 8) part.add(new THREE.TorusGeometry(0.292, 0.02, 8, 32, PI), color, 0, 0.03, 0.03, { rx: 0.1 });
    else part.add(new THREE.TorusGeometry(r + 0.006, 0.015, 8, 32, PI), color, 0, y - 0.005, z + 0.015, { rx: 0.1 });
  } else if (hat === 2) { // 리본 핀
    const k = hair === 8 ? 1.22 : hair === 9 ? 0.9 : 1; // 곱슬 위로 올리고, 까까머리에는 바짝 붙인다
    part.add(box(0.085, 0.06, 0.03), color, 0.115 * k, 0.235 * k, 0.15 * k, { ry: 0.45, rz: 0.4 });
    part.add(box(0.085, 0.06, 0.03), color, 0.195 * k, 0.2 * k, 0.105 * k, { ry: 0.45, rz: -0.5 });
    part.add(ball(0.027, 10, 8), shade(color, 0.8), 0.158 * k, 0.22 * k, 0.135 * k);
  } else if (hat === 3) { // 야구 모자
    part.add(new THREE.SphereGeometry(r + 0.036, 24, 10, 0, PI * 2, 0, 0.5 * PI), color, 0, y + 0.01, z, { rx: -0.1 });
    part.add(new THREE.CylinderGeometry(0.18, 0.18, 0.018, 22, 1, false, -PI / 2, PI), shade(color, 0.82), 0, y + 0.045, z + 0.262, { rx: 0.12 });
    part.add(ball(0.022, 8, 6), shade(color, 0.82), 0, y + r + 0.046, z - 0.03);
  } else if (hat === 4) { // 비니
    const rr = r + 0.036;
    part.add(new THREE.SphereGeometry(rr, 24, 10, 0, PI * 2, 0, 0.5 * PI), color, 0, y + 0.02, z, { rx: -0.22 });
    part.add(new THREE.SphereGeometry(rr + 0.014, 24, 3, 0, PI * 2, 0.38 * PI, 0.14 * PI), shade(color, 0.84), 0, y + 0.02, z, { rx: -0.22 });
    part.add(ball(0.058, 10, 8), WHITE, 0, y + 0.02 + (rr + 0.03) * Math.cos(0.22), z - (rr + 0.03) * Math.sin(0.22));
  }
}

function addGlasses(part, kind, hair = 0) {
  if (!kind) return;
  // 다리는 귀까지 머리 둘레를 따라간다. 옆머리가 귀를 덮는 머리는 머리카락 속으로 들어가는 데까지만 그린다.
  const covered = hair === 3 || hair === 4;
  const from = covered ? 0.5 : 0.07, len = 1.05 - from;
  for (const side of [1, -1]) {
    const geo = kind === 1 ? new THREE.TorusGeometry(0.056, 0.008, 8, 22) : new THREE.TorusGeometry(0.066, 0.008, 6, 4);
    if (kind === 2) geo.rotateZ(PI / 4);
    part.add(geo, DARK, side * 0.084, -0.022, 0.243, { ry: side * 0.32 });
    const arc = new THREE.TorusGeometry(HEAD_R + (covered ? 0.016 : 0.008), 0.006, 6, 14, len);
    part.add(arc, DARK, 0, -0.02, 0, { rx: PI / 2, rz: side > 0 ? from : PI - from - len });
  }
  part.add(box(0.05, 0.01, 0.01), DARK, 0, -0.014, 0.262);
}

// 몸통은 옆모습 선을 한 바퀴 돌려 만들고 앞뒤로 눌러 납작하게 한다. [반지름, 높이]
const TORSO = [[0.128, 0], [0.152, 0.035], [0.158, 0.12], [0.148, 0.23], [0.124, 0.3], [0.075, 0.355], [0.048, 0.39]];
const TORSO_FLAT = 0.78;
function torsoRadius(y) {
  for (let i = 1; i < TORSO.length; i++) {
    const [r0, y0] = TORSO[i - 1], [r1, y1] = TORSO[i];
    if (y <= y1) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
  }
  return TORSO[TORSO.length - 1][0];
}
const lathe = (points, seg = 18) => new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.001), y)), seg);

function makeSprite() {
  const canvas = document.createElement('canvas');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sprite.center.set(0.5, 0);
  sprite.renderOrder = 10;
  return { sprite, canvas, tex };
}

const FONT = '"Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif';

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export class Avatar {
  constructor(data) {
    this.root = new THREE.Group();
    this.look = data.look;
    this.face = data.face || null;
    this.name = data.name || '';
    this.host = !!data.host;
    this.t = Math.random() * 10;
    this.phase = 0;
    this.j = { legL: 0, legR: 0, kneeL: 0, kneeR: 0, armLx: 0, armRx: 0, armLz: 0, armRz: 0, lean: 0, head: 0, y: 0, sway: 0, twist: 0 };

    this.nameTag = makeSprite();
    this.nameTag.sprite.position.y = 1.42;
    this.bubble = makeSprite();
    this.bubble.sprite.position.y = 1.68;
    this.bubble.sprite.visible = false;
    this.figure = new THREE.Group();
    this.root.add(this.figure, this.nameTag.sprite, this.bubble.sprite);

    this.faceCanvas = document.createElement('canvas');
    this.faceCanvas.width = this.faceCanvas.height = 256;
    this.faceTex = new THREE.CanvasTexture(this.faceCanvas);
    this.faceTex.colorSpace = THREE.SRGBColorSpace;
    this.faceMat = new THREE.MeshLambertMaterial({ map: this.faceTex, transparent: true, depthWrite: false });

    this.build();
    this.setName(this.name, this.host);
  }

  setLook(look, face) {
    this.look = look;
    this.face = face || null;
    this.build();
  }

  clearFigure() {
    this.figure.traverse((o) => { if (o.isMesh && o.geometry !== SHADOW_GEO) o.geometry.dispose(); });
    this.figure.clear();
  }

  build() {
    this.clearFigure();
    const L = this.look;
    const skin = SKIN[L.skin];
    const topC = TOP_COLORS[L.topColor];
    const botC = BOTTOM_COLORS[L.bottomColor];
    const acc = ACCENT_COLORS[L.accent];
    // 윗옷: 0 하복 셔츠, 1 동복 재킷, 2 니트 조끼, 3 가디건, 4 후드티, 5 체육복, 6 생활복
    const top = L.top;
    const torsoC = top === 0 ? WHITE : topC;
    const sleeveC = top === 0 || top === 2 ? WHITE : topC;
    const shortSleeve = top === 0 || top === 6;
    // 아래옷: 0 긴 바지, 1 반바지, 2 치마, 3 긴 치마, 4 체육복 바지
    const bottom = L.bottom;
    const skirt = bottom === 2 || bottom === 3;
    const thighC = skirt ? skin : botC;
    const shinC = bottom === 0 || bottom === 4 ? botC : skin;
    const shoeC = L.shoes === 1 ? DARK : WHITE;

    const shadow = new THREE.Mesh(SHADOW_GEO, SHADOW_MAT);
    shadow.rotation.x = -PI / 2;
    shadow.position.y = 0.012;
    this.figure.add(shadow);

    this.body = new THREE.Group();
    this.figure.add(this.body);
    this.hip = new THREE.Group();
    this.hip.position.y = HIP_Y;
    this.body.add(this.hip);

    // 다리: 허벅지와 종아리 두 마디
    const leg = (side) => {
      const g = new THREE.Group();
      g.position.x = side * 0.074;
      const thigh = new Part()
        .add(tube(0.066, 0.057, 0.2), thighC, 0, -0.1, 0)
        .add(ball(0.057, 12, 8), thighC, 0, -0.2, 0); // 무릎
      if (bottom === 4) thigh.add(box(0.012, 0.2, 0.04), WHITE, side * 0.06, -0.1, 0);
      g.add(thigh.mesh());
      const knee = new THREE.Group();
      knee.position.y = -0.2;
      const shin = new Part().add(tube(0.055, 0.046, 0.16), shinC, 0, -0.08, 0);
      if (bottom === 4) shin.add(box(0.012, 0.16, 0.04), WHITE, side * 0.051, -0.08, 0);
      if (shinC === skin) shin.add(tube(0.05, 0.049, 0.07), WHITE, 0, -0.125, 0); // 양말
      shin.add(ball(1, 14, 10), shoeC, 0, -0.158, 0.03, { sx: 0.064, sy: 0.044, sz: 0.1 });
      if (L.shoes === 0) shin.add(box(0.1, 0.016, 0.17), '#c9ccd1', 0, -0.193, 0.03); // 운동화 밑창
      if (L.shoes === 1) shin.add(box(0.09, 0.02, 0.07), '#15120f', 0, -0.19, -0.02); // 구두 굽
      if (L.shoes === 2) shin.add(ball(1, 12, 8), acc, 0, -0.156, 0.085, { sx: 0.06, sy: 0.042, sz: 0.05 }); // 실내화 앞코
      knee.add(shin.mesh());
      g.add(knee);
      this.hip.add(g);
      return { g, knee };
    };
    this.legL = leg(1);
    this.legR = leg(-1);

    this.skirt = null;
    if (skirt) {
      const long = bottom === 3;
      const part = new Part().add(
        lathe(long ? [[0.14, 0.04], [0.18, -0.04], [0.225, -0.2], [0.25, -0.37]] : [[0.14, 0.04], [0.185, -0.04], [0.245, -0.2]], 20),
        botC, 0, 0, 0, { sz: 0.9 });
      part.add(tube(0.146, 0.146, 0.04, 18), shade(botC, 0.82), 0, 0.03, 0, { sz: 0.82 });
      this.skirt = part.mesh(MAT_DOUBLE);
      this.skirt.userData.long = long;
      this.hip.add(this.skirt);
    }

    // 몸통과 옷 장식
    this.spine = new THREE.Group();
    this.hip.add(this.spine);
    const torso = new Part().add(lathe([[0, 0], ...TORSO, [0, 0.39]]), torsoC, 0, 0, 0, { sz: TORSO_FLAT });
    if (!skirt) torso.add(ball(1, 14, 10), botC, 0, 0.005, 0, { sx: 0.135, sy: 0.07, sz: 0.108 }); // 골반
    // 몸통 앞면에 장식을 붙인다. 둥근 표면을 따라 z를 잡는다.
    const front = (geo, color, x, y, out = 0.004, o = {}) =>
      torso.add(geo, color, x, y, Math.sqrt(Math.max(0, torsoRadius(y) ** 2 - x * x)) * TORSO_FLAT + out, o);
    const collar = (color) => { // 깃: 목둘레 고리와 앞쪽 두 장
      torso.add(new THREE.TorusGeometry(0.066, 0.02, 6, 16), color, 0, 0.368, 0, { rx: PI / 2 });
      front(box(0.06, 0.035, 0.014), color, 0.036, 0.345, 0.012, { rz: -0.5 });
      front(box(0.06, 0.035, 0.014), color, -0.036, 0.345, 0.012, { rz: 0.5 });
    };
    const hem = (color) => torso.add(tube(0.134, 0.132, 0.035, 18), color, 0, 0.018, 0, { sz: TORSO_FLAT });
    if (top === 0) { // 하복 셔츠
      collar(WHITE);
      front(box(0.055, 0.05, 0.008), shade(WHITE, 0.9), 0.085, 0.22);
    } else if (top === 1) { // 동복 재킷: 브이 깃 사이로 흰 셔츠가 보인다
      front(box(0.075, 0.12, 0.01), WHITE, 0, 0.3, 0.002);
      front(box(0.03, 0.15, 0.014), shade(topC, 0.78), 0.04, 0.285, 0.006, { rz: 0.32 });
      front(box(0.03, 0.15, 0.014), shade(topC, 0.78), -0.04, 0.285, 0.006, { rz: -0.32 });
      for (const y of [0.165, 0.095]) front(ball(0.013, 8, 6), '#d9b25a', 0, y, 0.006);
      front(box(0.04, 0.045, 0.008), acc, -0.095, 0.25, 0.004);
      collar(WHITE);
    } else if (top === 2) { // 니트 조끼
      front(box(0.07, 0.09, 0.01), WHITE, 0, 0.315, 0.002);
      hem(shade(topC, 0.8));
      collar(WHITE);
    } else if (top === 3) { // 가디건
      for (const y of [0.3, 0.2, 0.1]) front(box(0.05, 0.11, 0.008), WHITE, 0, y, 0.002);
      for (const y of [0.24, 0.16, 0.08]) front(ball(0.012, 8, 6), shade(topC, 0.6), 0.04, y, 0.006);
      hem(shade(topC, 0.82));
      collar(WHITE);
    } else if (top === 4) { // 후드티
      torso.add(ball(1, 14, 10), topC, 0, 0.36, -0.085, { sx: 0.135, sy: 0.085, sz: 0.085 });
      torso.add(new THREE.TorusGeometry(0.075, 0.026, 6, 16), topC, 0, 0.365, 0.01, { rx: PI / 2 });
      front(box(0.17, 0.075, 0.016), shade(topC, 0.84), 0, 0.095, 0.004);
      front(box(0.01, 0.08, 0.01), WHITE, 0.03, 0.29, 0.008);
      front(box(0.01, 0.08, 0.01), WHITE, -0.03, 0.29, 0.008);
      hem(shade(topC, 0.84));
    } else if (top === 5) { // 체육복
      for (const y of [0.3, 0.2, 0.1]) front(box(0.016, 0.11, 0.008), WHITE, 0, y, 0.003);
      torso.add(new THREE.TorusGeometry(0.07, 0.026, 6, 16), WHITE, 0, 0.368, 0, { rx: PI / 2 });
      hem(shade(topC, 0.84));
    } else { // 생활복
      collar(WHITE);
      front(box(0.028, 0.09, 0.008), WHITE, 0, 0.29, 0.003);
      front(ball(0.008, 6, 5), shade(topC, 0.6), 0, 0.3, 0.008);
    }
    if (top <= 3) { // 목 장식: 0 넥타이, 1 리본
      if (L.neck === 0) {
        front(box(0.042, 0.036, 0.02), acc, 0, 0.328, 0.016);
        front(box(0.04, 0.13, 0.012), acc, 0, 0.25, 0.01, { rx: -0.1 });
        front(box(0.03, 0.03, 0.012), acc, 0, 0.178, 0.008, { rz: PI / 4 });
      } else if (L.neck === 1) {
        front(box(0.07, 0.048, 0.02), acc, -0.045, 0.322, 0.014, { rz: 0.3 });
        front(box(0.07, 0.048, 0.02), acc, 0.045, 0.322, 0.014, { rz: -0.3 });
        front(ball(0.02, 8, 6), shade(acc, 0.8), 0, 0.322, 0.02);
      }
    }
    this.spine.add(torso.mesh());

    const arm = (side) => {
      const g = new THREE.Group();
      g.position.set(side * 0.162, 0.3, 0);
      const part = new Part().add(ball(0.055, 12, 8), sleeveC, 0, 0, 0);
      if (shortSleeve) {
        part.add(tube(0.055, 0.058, 0.1), sleeveC, 0, -0.05, 0)
          .add(tube(0.041, 0.037, 0.18), skin, 0, -0.185, 0);
      } else {
        part.add(tube(0.053, 0.044, 0.26), sleeveC, 0, -0.13, 0);
        if (top === 5) part.add(box(0.012, 0.25, 0.03), WHITE, side * 0.047, -0.13, 0);
      }
      part.add(ball(0.047, 12, 8), skin, 0, -0.285, 0);
      g.add(part.mesh());
      this.spine.add(g);
      return g;
    };
    this.armL = arm(1);
    this.armR = arm(-1);

    // 머리: 얼굴 그림만 따로, 나머지(귀, 머리카락, 장식, 안경)는 한 덩어리
    this.head = new THREE.Group();
    this.head.position.y = 0.6;
    this.head.scale.set(1.06, 0.98, 1.02); // 볼이 살짝 넓은 얼굴
    const head = new Part().add(new THREE.SphereGeometry(HEAD_R, 28, 20), skin);
    if (L.hair !== 3 && L.hair !== 4) { // 단발과 긴 머리는 귀를 덮는다
      head.add(ball(0.04, 10, 8), skin, 0.243, -0.03, 0);
      head.add(ball(0.04, 10, 8), skin, -0.243, -0.03, 0);
    }
    addHair(head, L.hair, HAIR_COLORS[L.hairColor], L.hat);
    addHat(head, L.hat, acc, L.hair);
    addGlasses(head, L.glasses, L.hair);
    this.head.add(head.mesh(MAT_DOUBLE));
    this.head.add(new THREE.Mesh(new THREE.SphereGeometry(HEAD_R + 0.004, 24, 16, PI / 2 - 0.95, 1.9, 0.9, 1.4), this.faceMat));
    this.spine.add(this.head);
    drawFace(this.faceCanvas.getContext('2d'), L, this.face);
    this.faceTex.needsUpdate = true;

    // 책 읽기에서만 보이는 책
    this.book = new Part()
      .add(box(0.28, 0.02, 0.19), '#8c2f39', 0, -0.012, 0)
      .add(box(0.26, 0.015, 0.17), '#f6f1e2', 0, 0.004, 0)
      .mesh();
    this.book.position.set(0, 0.2, 0.27);
    this.book.rotation.x = 0.9;
    this.book.visible = false;
    this.spine.add(this.book);
  }

  setName(name, host = this.host) {
    this.name = name;
    this.host = host;
    const { canvas, tex, sprite } = this.nameTag;
    const ctx = canvas.getContext('2d');
    sprite.visible = !!name;
    const label = host ? `방장 ${name}` : name;
    ctx.font = `700 40px ${FONT}`;
    const w = Math.ceil(ctx.measureText(label).width) + 40;
    canvas.width = w;
    canvas.height = 64;
    ctx.font = `700 40px ${FONT}`;
    ctx.fillStyle = host ? 'rgba(47, 107, 79, 0.92)' : 'rgba(255, 255, 255, 0.9)';
    roundRect(ctx, 0, 0, w, 64, 16);
    ctx.fill();
    ctx.fillStyle = host ? '#fff' : '#22302b';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText(label, w / 2, 34);
    tex.dispose(); // 크기가 바뀐 캔버스는 새로 올려야 예전 그림이 남지 않는다
    tex.needsUpdate = true;
    sprite.scale.set((w / 64) * 0.17, 0.17, 1);
  }

  /** 머리 위 말풍선. 빈 글이면 숨긴다. */
  setSay(text) {
    const { canvas, tex, sprite } = this.bubble;
    if (!text) { sprite.visible = false; return; }
    const ctx = canvas.getContext('2d');
    const font = `700 44px ${FONT}`;
    ctx.font = font;
    const lines = ['']; // 두 줄까지 나눈다
    for (const ch of Array.from(text)) {
      const cur = lines[lines.length - 1];
      if (ctx.measureText(cur + ch).width > 520 && lines.length < 2) lines.push(ch);
      else lines[lines.length - 1] = cur + ch;
    }
    const w = Math.ceil(Math.max(...lines.map((l) => ctx.measureText(l).width))) + 56;
    const h = lines.length * 56 + 32;
    canvas.width = w;
    canvas.height = h + 22;
    ctx.font = font;
    ctx.fillStyle = '#fffdf5';
    ctx.strokeStyle = '#22302b';
    ctx.lineWidth = 5;
    roundRect(ctx, 3, 3, w - 6, h - 6, 22);
    ctx.fill(); ctx.stroke();
    ctx.beginPath(); // 꼬리
    ctx.moveTo(w / 2 - 16, h - 5); ctx.lineTo(w / 2, h + 18); ctx.lineTo(w / 2 + 16, h - 5);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fffdf5';
    ctx.fillRect(w / 2 - 13, h - 10, 26, 7);
    ctx.fillStyle = '#22302b';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    lines.forEach((l, i) => ctx.fillText(l, w / 2, 16 + 28 + i * 56));
    tex.dispose();
    tex.needsUpdate = true;
    const k = 0.0036;
    sprite.scale.set(canvas.width * k, canvas.height * k, 1);
    sprite.visible = true;
  }

  /**
   * @param dt 지난 시간(초)
   * @param s { speed, run, y(점프 높이), act, seated }
   */
  update(dt, s) {
    this.t += dt;
    const moving = s.speed > 0.1 && !s.seated;
    const air = s.y > 0.02;
    const crouch = s.act === 'crouch' && !s.seated;
    if (moving) this.phase += dt * (crouch ? 7 : s.run ? 14 : 9);

    const sw = moving ? Math.sin(this.phase) * (crouch ? 0.3 : s.run ? 0.95 : 0.55) : 0;
    const T = { legL: -sw, legR: sw, kneeL: 0, kneeR: 0, armLx: sw * 0.8, armRx: -sw * 0.8, armLz: 0, armRz: 0, lean: 0, head: 0, y: 0, sway: 0, twist: 0 };
    if (moving && !crouch) {
      T.kneeL = Math.max(0, -Math.cos(this.phase)) * 0.8;
      T.kneeR = Math.max(0, Math.cos(this.phase)) * 0.8;
      if (s.run) T.lean = 0.18;
    }

    let bounce = 0;
    if (s.seated) {
      T.legL = T.legR = -PI / 2;
      T.kneeL = T.kneeR = PI / 2;
      T.y = SEAT_Y - HIP_Y;
    } else if (crouch) {
      T.legL += -1.9; T.legR += -1.9;
      T.kneeL = T.kneeR = 2.5;
      T.y = -0.27;
      T.lean = 0.3;
      T.armLx = T.armRx = -0.9;
    } else if (air) {
      T.legL = T.legR = -0.35;
      T.kneeL = T.kneeR = 0.7;
      T.armLx = T.armRx = -2.5;
      T.armLz = -0.3; T.armRz = 0.3;
    }

    let book = false;
    if (s.act === 'hand') {
      T.armRx = -3.05; T.armRz = 0.02;
    } else if (s.act === 'wave') {
      T.armRx = -2.7; T.armRz = -0.15 + Math.sin(this.t * 11) * 0.4;
    } else if (s.act === 'clap') {
      const c = 0.5 + Math.sin(this.t * 20) * 0.2;
      T.armLx = T.armRx = -1.25; T.armLz = -c; T.armRz = c;
    } else if (s.act === 'read') {
      T.armLx = T.armRx = -1.05; T.armLz = -0.36; T.armRz = 0.36; T.head = 0.32;
      book = true;
    } else if (s.act === 'sleep' && s.seated) {
      T.lean = 1.05; T.head = 0.25; T.armLx = T.armRx = -1.9; T.armLz = -0.4; T.armRz = 0.4;
    } else if (s.act.startsWith('dance') && !air) {
      const b = this.t * 9; // 박자
      const beat = Math.sin(b);
      const side = Math.sin(b / 2);
      const legs = !s.seated && !moving; // 앉았거나 걷는 중이면 다리는 그대로 둔다
      if (s.act === 'dance') {
        // 찌르기: 두 박자에 한 번 좌우로 흔들고, 팔은 번갈아 위로 찌른다
        T.armLx = -2.3 + beat * 0.7; T.armRx = -2.3 - beat * 0.7;
        T.armLz = -0.45; T.armRz = 0.45;
        T.sway = side * 0.2;
        T.head = beat * 0.08;
        if (!s.seated) {
          T.twist = Math.sin(b / 4) * 0.5;
          bounce = Math.abs(beat) * 0.05;
        }
        if (legs) {
          T.legL = Math.max(0, side) * -0.6; T.kneeL = Math.max(0, side) * 1.0;
          T.legR = Math.max(0, -side) * -0.6; T.kneeR = Math.max(0, -side) * 1.0;
        }
      } else if (s.act === 'dance2') {
        // 파도: 옆으로 벌린 두 팔이 시소처럼 번갈아 오르내리고 몸도 따라 기운다
        T.armLz = 1.35 + side * 0.55; T.armRz = -1.35 + side * 0.55;
        T.armLx = T.armRx = -0.15;
        T.sway = -side * 0.22;
        T.head = Math.abs(beat) * 0.1;
        if (!s.seated) bounce = Math.abs(beat) * 0.04;
        if (legs) {
          T.legL = Math.max(0, -side) * -0.35; T.kneeL = Math.max(0, -side) * 0.7;
          T.legR = Math.max(0, side) * -0.35; T.kneeR = Math.max(0, side) * 0.7;
        }
      } else if (s.act === 'dance3') {
        // 트위스트: 무릎을 굽히고 허리를 빠르게 돌린다. 팔은 앞에서 엇갈려 흔든다
        T.armLx = -1.15 + beat * 0.55; T.armRx = -1.15 - beat * 0.55;
        T.armLz = -0.25; T.armRz = 0.25;
        T.lean = 0.14;
        T.head = -0.06;
        if (!s.seated) T.twist = beat * 0.6;
        if (legs) {
          T.legL = T.legR = -0.55;
          T.kneeL = T.kneeR = 1.1;
          T.y = -0.05 + Math.abs(beat) * 0.02;
        }
      } else {
        // 만세 뛰기: 두 팔을 들고 머리 위에서 손뼉을 치며 제자리에서 뛴다
        const clap = 0.25 + Math.sin(b * 2) * 0.25;
        T.armLx = T.armRx = -2.85;
        T.armLz = clap; T.armRz = -clap;
        T.head = -0.1 + Math.max(0, beat) * 0.1;
        if (legs) {
          const land = Math.max(0, -beat);
          T.legL = T.legR = -land * 0.35;
          T.kneeL = T.kneeR = land * 0.7;
          T.y = -land * 0.03;
        }
        if (!s.seated) bounce = Math.max(0, beat) * 0.16;
      }
    }
    this.book.visible = book;

    const k = 1 - Math.exp(-dt * 14);
    const j = this.j;
    for (const key in T) j[key] += (T[key] - j[key]) * k;

    this.legL.g.rotation.x = j.legL;
    this.legR.g.rotation.x = j.legR;
    this.legL.knee.rotation.x = j.kneeL;
    this.legR.knee.rotation.x = j.kneeR;
    // 팔은 몸통에 파묻히지 않게 살짝 벌린 채가 기본이다
    this.armL.rotation.set(j.armLx, 0, j.armLz + 0.12);
    this.armR.rotation.set(j.armRx, 0, j.armRz - 0.12);
    this.spine.rotation.set(j.lean, 0, j.sway);
    this.head.rotation.x = j.head;
    this.body.rotation.y = j.twist;
    // 치마는 두 다리의 중간을 따라가서, 앉으면 무릎을 덮는다.
    // 그대로 돌리기만 하면 치맛단이 커다란 원판처럼 서 버리므로, 다리를 올린 만큼 위아래로 눌러 허벅지에 붙인다.
    if (this.skirt) {
      const mid = (j.legL + j.legR) / 2;
      const fold = Math.min(1, Math.max(0, -mid / (PI / 2)));
      this.skirt.rotation.x = mid * 0.85;
      this.skirt.scale.set(1, this.skirt.userData.long ? 1 - fold * 0.28 : 1, 1 - fold * 0.52);
    }
    const bob = moving ? Math.abs(Math.sin(this.phase)) * 0.03 : Math.sin(this.t * 2) * 0.004;
    this.body.position.y = j.y + bob + bounce + s.y;
  }

  dispose() {
    this.clearFigure();
    this.faceTex.dispose();
    this.faceMat.dispose();
    this.nameTag.tex.dispose();
    this.bubble.tex.dispose();
    this.root.removeFromParent();
  }
}
