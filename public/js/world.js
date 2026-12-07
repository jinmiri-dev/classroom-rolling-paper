// 교실 공간. 앞(칠판)이 -Z, 뒤(사물함)가 +Z, 창문이 -X, 문이 +X 쪽이다. 단위는 미터.
import * as THREE from 'three';
import { BOARD, SEAT_COUNT, LIMITS } from './shared.js';
import { Part } from './avatar.js';

const W = 6;      // 벽까지 x 거리
const ZF = -7;    // 앞벽
const ZB = 7;     // 뒷벽
const H = 3.4;    // 천장 높이

const CW = 2.4;   // 복도 폭
const FONT = 'Gaegu, "Malgun Gothic", sans-serif';
const bg = (w, h, d) => new THREE.BoxGeometry(w, h, d);

const lam = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, ...extra });

function box(w, h, d, material, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  return m;
}

function canvasTexture(w, h, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function buildWorld(scene, boardCanvas) {
  scene.background = new THREE.Color('#cfe8f5');
  scene.add(new THREE.HemisphereLight(0xffffff, 0xc9b79a, 1.5));
  const sun = new THREE.DirectionalLight(0xfff1d6, 1.4);
  sun.position.set(-6, 6, 3);
  scene.add(sun);

  // 카메라가 벽 밖으로 나가도 교실 안이 보이도록, 벽에 붙은 물건을 벽별로 묶어 두고 가릴 때만 숨긴다.
  // 벽면 자체는 안쪽만 그려지는 판이라 밖에서는 저절로 안 보인다.
  const G = { front: new THREE.Group(), back: new THREE.Group(), left: new THREE.Group(), right: new THREE.Group(), top: new THREE.Group() };
  scene.add(...Object.values(G));
  const corridorTop = new THREE.Group();
  scene.add(corridorTop);
  function updateWalls(p) {
    G.front.visible = p.z > ZF;
    G.back.visible = p.z < ZB;
    G.left.visible = p.x > -W;
    G.right.visible = p.x < W;
    G.top.visible = p.y < H;
    corridorTop.visible = G.right.visible && G.top.visible;
  }

  // 바닥: 나무 널
  const floorTex = canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#c8a276';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)';
      ctx.fillRect(0, i * 64, w, 64);
      ctx.fillStyle = 'rgba(70,45,20,0.35)';
      ctx.fillRect(0, i * 64, w, 2);
      ctx.fillRect(((i * 197) % 400) + 40, i * 64, 2, 64);
    }
  });
  floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
  floorTex.repeat.set(4, 5);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, ZB - ZF), lam('#ffffff', { map: floorTex }));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, ZB - ZF), lam('#fbf8f1'));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = H;
  G.top.add(ceiling);
  for (const z of [-4, 0, 4]) for (const x of [-2.6, 2.6]) {
    G.top.add(box(1.4, 0.05, 0.3, new THREE.MeshBasicMaterial({ color: '#fffbe8' }), x, H - 0.03, z));
  }

  // 벽: 위는 미색, 아래 띠는 연두
  const wallMat = lam('#f4eee1');
  const bandMat = lam('#c9dccb');
  const wall = (w, x, z, ry) => {
    const g = new THREE.Group();
    const upper = new THREE.Mesh(new THREE.PlaneGeometry(w, H - 0.9), wallMat);
    upper.position.y = 0.9 + (H - 0.9) / 2;
    const band = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.9), bandMat);
    band.position.y = 0.45;
    g.add(upper, band);
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    scene.add(g);
  };
  wall(W * 2, 0, ZF, 0);
  wall(W * 2, 0, ZB, Math.PI);
  wall(ZB - ZF, -W, 0, Math.PI / 2);

  // 오른쪽 벽은 복도가 보이도록 창문 자리 두 곳을 비우고 조각으로 세운다.
  const WIN = { y0: 1.15, y1: 2.35, spans: [[-3.7, -0.5], [0.5, 3.7]] };
  const rightPiece = (z0, z1, y0, y1, material) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(z1 - z0, y1 - y0), material);
    m.position.set(W, (y0 + y1) / 2, (z0 + z1) / 2);
    m.rotation.y = -Math.PI / 2;
    scene.add(m);
  };
  rightPiece(ZF, ZB, 0, 0.9, bandMat);
  rightPiece(ZF, ZB, 0.9, WIN.y0, wallMat);
  rightPiece(ZF, ZB, WIN.y1, H, wallMat);
  let zPrev = ZF;
  for (const [a, b] of [...WIN.spans, [ZB, ZB]]) {
    rightPiece(zPrev, a, WIN.y0, WIN.y1, wallMat);
    zPrev = b;
  }

  // 창문(왼쪽 벽): 하늘빛 판과 흰 창틀
  const skyTex = canvasTexture(64, 128, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#8ec9f0');
    g.addColorStop(1, '#e6f4fb');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
  const frameMat = lam('#fbfaf5');
  for (const z of [-4.2, 0, 4.2]) {
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(3, 1.5), new THREE.MeshBasicMaterial({ map: skyTex }));
    pane.position.set(-W + 0.02, 1.9, z);
    pane.rotation.y = Math.PI / 2;
    G.left.add(pane);
    G.left.add(box(0.08, 0.08, 3.16, frameMat, -W + 0.04, 2.69, z));
    G.left.add(box(0.08, 0.08, 3.16, frameMat, -W + 0.04, 1.11, z));
    G.left.add(box(0.06, 1.5, 0.06, frameMat, -W + 0.04, 1.9, z));
    G.left.add(box(0.08, 1.66, 0.08, frameMat, -W + 0.04, 1.9, z - 1.54));
    G.left.add(box(0.08, 1.66, 0.08, frameMat, -W + 0.04, 1.9, z + 1.54));
    G.left.add(box(0.22, 0.05, 3.2, frameMat, -W + 0.11, 1.07, z));
  }

  const curtains = new Part();
  for (const z of [-4.2, 0, 4.2]) for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) curtains.add(bg(0.07, 1.74, 0.11), i % 2 ? '#e3d3b0' : '#efe2c4', -W + 0.13 + (i % 2) * 0.02, 1.87, z + side * (1.5 - i * 0.11));
  }
  curtains.add(bg(0.04, 0.04, ZB - ZF - 1.4), '#8a8f9a', -W + 0.13, 2.76, 0);
  G.left.add(curtains.mesh());

  // 복도 쪽 창문과 복도. 복도는 교실 앞뒤로 조금 더 이어진다.
  const hall = new Part();
  const mid = (WIN.y0 + WIN.y1) / 2;
  const tall = WIN.y1 - WIN.y0;
  for (const [a, b] of WIN.spans) {
    const c = (a + b) / 2, len = b - a;
    hall.add(bg(0.1, 0.07, len + 0.14), '#fbfaf5', W, WIN.y1 + 0.035, c);
    hall.add(bg(0.1, 0.07, len + 0.14), '#fbfaf5', W, WIN.y0 - 0.035, c);
    hall.add(bg(0.1, tall, 0.07), '#fbfaf5', W, mid, a - 0.035);
    hall.add(bg(0.1, tall, 0.07), '#fbfaf5', W, mid, b + 0.035);
    for (const k of [0.25, 0.5, 0.75]) hall.add(bg(0.05, tall, 0.05), '#fbfaf5', W + (k === 0.5 ? 0 : 0.03), mid, a + len * k);
    hall.add(bg(0.2, 0.04, len + 0.1), '#fbfaf5', W - 0.08, WIN.y0 - 0.08, c);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(len, tall), new THREE.MeshBasicMaterial({ color: '#e6f6ff', transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }));
    glass.position.set(W + 0.02, mid, c);
    glass.rotation.y = -Math.PI / 2;
    G.right.add(glass);
  }
  const HZ0 = ZF - 5, HZ1 = ZB + 5, HX = W + CW;
  const hallFloor = new THREE.Mesh(new THREE.PlaneGeometry(CW, HZ1 - HZ0), lam('#d9d3c6'));
  hallFloor.rotation.x = -Math.PI / 2;
  hallFloor.position.set(W + CW / 2, 0, (HZ0 + HZ1) / 2);
  G.right.add(hallFloor);
  const hallWall = (y0, y1, material) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(HZ1 - HZ0, y1 - y0), material);
    m.position.set(HX, (y0 + y1) / 2, (HZ0 + HZ1) / 2);
    m.rotation.y = -Math.PI / 2;
    G.right.add(m);
  };
  hallWall(0, 0.9, lam('#c9d3dc'));
  hallWall(0.9, H, wallMat);
  for (const z of [-8.4, -4.2, 0, 4.2, 8.4]) { // 복도 바깥 창
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(3, 1.4), new THREE.MeshBasicMaterial({ map: skyTex }));
    pane.position.set(HX - 0.02, 1.95, z);
    pane.rotation.y = -Math.PI / 2;
    G.right.add(pane);
    hall.add(bg(0.08, 0.08, 3.16), '#fbfaf5', HX - 0.04, 2.69, z);
    hall.add(bg(0.08, 0.08, 3.16), '#fbfaf5', HX - 0.04, 1.21, z);
    hall.add(bg(0.06, 1.4, 0.06), '#fbfaf5', HX - 0.04, 1.95, z);
    hall.add(bg(0.08, 1.56, 0.08), '#fbfaf5', HX - 0.04, 1.95, z - 1.54);
    hall.add(bg(0.08, 1.56, 0.08), '#fbfaf5', HX - 0.04, 1.95, z + 1.54);
  }
  // 복도 신발장
  hall.add(bg(0.36, 0.95, 9), '#dcc9a4', HX - 0.2, 0.475, 0);
  for (let i = 0; i <= 18; i++) hall.add(bg(0.02, 0.95, 0.02), '#a8946c', HX - 0.39, 0.475, -4.5 + i * 0.5);
  for (const y of [0.32, 0.64]) hall.add(bg(0.02, 0.02, 9), '#a8946c', HX - 0.39, y, 0);
  G.right.add(hall.mesh());
  const hallCeil = new THREE.Mesh(new THREE.PlaneGeometry(CW, HZ1 - HZ0), lam('#fbf8f1'));
  hallCeil.rotation.x = Math.PI / 2;
  hallCeil.position.set(W + CW / 2, H, (HZ0 + HZ1) / 2);
  corridorTop.add(hallCeil);

  // 문(오른쪽 벽 앞뒤)
  const doorMat = lam('#b98a5a');
  for (const z of [-5.4, 5.4]) {
    G.right.add(box(0.06, 2.1, 1.0, doorMat, W - 0.03, 1.05, z));
    G.right.add(box(0.07, 0.5, 0.4, new THREE.MeshBasicMaterial({ color: '#d7ecf7' }), W - 0.03, 1.55, z));
    G.right.add(box(0.1, 0.04, 0.04, lam('#6d7278'), W - 0.08, 1.0, z + 0.36));
  }

  // 칠판
  const boardTex = new THREE.CanvasTexture(boardCanvas);
  boardTex.colorSpace = THREE.SRGBColorSpace;
  boardTex.anisotropy = 8;
  const BW = 5.6;
  const BH = BW * (BOARD.H / BOARD.W);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(BW, BH), new THREE.MeshBasicMaterial({ map: boardTex }));
  board.position.set(0, 1.75, ZF + 0.06);
  board.name = 'board';
  G.front.add(board);
  const wood = lam('#8a6238');
  G.front.add(box(BW + 0.16, 0.08, 0.08, wood, 0, 1.75 + BH / 2 + 0.04, ZF + 0.05));
  G.front.add(box(BW + 0.16, 0.08, 0.08, wood, 0, 1.75 - BH / 2 - 0.04, ZF + 0.05));
  G.front.add(box(0.08, BH + 0.16, 0.08, wood, -BW / 2 - 0.04, 1.75, ZF + 0.05));
  G.front.add(box(0.08, BH + 0.16, 0.08, wood, BW / 2 + 0.04, 1.75, ZF + 0.05));
  G.front.add(box(BW, 0.03, 0.12, wood, 0, 1.75 - BH / 2 - 0.09, ZF + 0.1));
  G.front.add(box(0.14, 0.03, 0.03, lam('#f7f5ee'), -0.6, 1.75 - BH / 2 - 0.06, ZF + 0.12));
  G.front.add(box(0.22, 0.06, 0.08, lam('#5a6f8a'), 1.4, 1.75 - BH / 2 - 0.045, ZF + 0.11));

  // 칠판 위 액자: 급훈(없으면 교실 이름). 방장이 누르면 고치는 창이 열린다.
  const mottoCanvas = document.createElement('canvas');
  mottoCanvas.width = 768;
  mottoCanvas.height = 144;
  const mottoTex = new THREE.CanvasTexture(mottoCanvas);
  mottoTex.colorSpace = THREE.SRGBColorSpace;
  const motto = new THREE.Mesh(new THREE.PlaneGeometry(1.92, 0.36), new THREE.MeshBasicMaterial({ map: mottoTex }));
  motto.position.set(1.95, 3.08, ZF + 0.03);
  motto.name = 'motto';
  G.front.add(motto);
  function setRoomName(name) {
    const ctx = mottoCanvas.getContext('2d');
    ctx.fillStyle = '#8a6238';
    ctx.fillRect(0, 0, 768, 144);
    ctx.fillStyle = '#fffdf5';
    ctx.fillRect(12, 12, 744, 120);
    ctx.fillStyle = '#22302b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let size = 76;
    do { ctx.font = `${size}px Gaegu, "Malgun Gothic", sans-serif`; size -= 4; } while (ctx.measureText(name).width > 700 && size > 24);
    ctx.fillText(name, 384, 76);
    mottoTex.needsUpdate = true;
  }

  // 태극기 액자(칠판 위 가운데). 비율은 가로 3, 세로 2이고 원의 지름은 세로의 절반이다.
  const flagTex = canvasTexture(600, 400, (ctx, w, h) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2, R = h / 4;
    const tilt = Math.atan2(h, w); // 왼쪽 위에서 오른쪽 아래로 가는 대각선의 기울기
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(tilt);
    ctx.fillStyle = '#cd2e3a'; ctx.beginPath(); ctx.arc(0, 0, R, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#0047a0'; ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI); ctx.fill();
    ctx.fillStyle = '#cd2e3a'; ctx.beginPath(); ctx.arc(-R / 2, 0, R / 2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0047a0'; ctx.beginPath(); ctx.arc(R / 2, 0, R / 2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    // 네 괘. 1은 이어진 줄, 0은 가운데가 끊어진 줄이다.
    const trigram = (angle, bars) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      ctx.fillStyle = '#000000';
      bars.forEach((solid, i) => {
        const x = R * 1.5 + i * (R / 6 + R / 12);
        if (solid) ctx.fillRect(x, -R / 2, R / 6, R);
        else {
          const half = (R - R / 12) / 2;
          ctx.fillRect(x, -R / 2, R / 6, half);
          ctx.fillRect(x, R / 2 - half, R / 6, half);
        }
      });
      ctx.restore();
    };
    trigram(tilt + Math.PI, [1, 1, 1]); // 건: 왼쪽 위
    trigram(tilt, [0, 0, 0]);           // 곤: 오른쪽 아래
    trigram(-tilt, [0, 1, 0]);          // 감: 오른쪽 위
    trigram(Math.PI - tilt, [1, 0, 1]); // 리: 왼쪽 아래
  });
  G.front.add(box(0.65, 0.46, 0.03, wood, 0, 3.13, ZF + 0.02));
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.57, 0.38), new THREE.MeshBasicMaterial({ map: flagTex }));
  flag.position.set(0, 3.13, ZF + 0.04);
  G.front.add(flag);

  // 시계: 실제 시각을 가리킨다
  const clockCanvas = document.createElement('canvas');
  clockCanvas.width = clockCanvas.height = 128;
  const clockTex = new THREE.CanvasTexture(clockCanvas);
  clockTex.colorSpace = THREE.SRGBColorSpace;
  const clock = new THREE.Mesh(new THREE.CircleGeometry(0.24, 32), new THREE.MeshBasicMaterial({ map: clockTex }));
  clock.position.set(4.2, 2.75, ZF + 0.03);
  G.front.add(clock);
  let clockMinute = -1;
  function updateClock() {
    const now = new Date();
    if (now.getMinutes() === clockMinute) return;
    clockMinute = now.getMinutes();
    const ctx = clockCanvas.getContext('2d');
    ctx.fillStyle = '#22302b';
    ctx.beginPath(); ctx.arc(64, 64, 64, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fffdf5';
    ctx.beginPath(); ctx.arc(64, 64, 56, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#22302b';
    ctx.lineCap = 'round';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.lineWidth = i % 3 ? 2 : 5;
      ctx.beginPath();
      ctx.moveTo(64 + Math.sin(a) * 46, 64 - Math.cos(a) * 46);
      ctx.lineTo(64 + Math.sin(a) * 52, 64 - Math.cos(a) * 52);
      ctx.stroke();
    }
    const hand = (a, len, width) => {
      ctx.lineWidth = width;
      ctx.beginPath(); ctx.moveTo(64, 64); ctx.lineTo(64 + Math.sin(a) * len, 64 - Math.cos(a) * len); ctx.stroke();
    };
    hand(((now.getHours() % 12) + now.getMinutes() / 60) / 12 * Math.PI * 2, 28, 7);
    hand(now.getMinutes() / 60 * Math.PI * 2, 42, 5);
    clockTex.needsUpdate = true;
  }

  // TV 화면은 캔버스 그림이고, 영상 자체는 화면 구석의 재생 창에서 나온다.
  const tvCanvas = document.createElement('canvas');
  tvCanvas.width = 640;
  tvCanvas.height = 360;
  const tvTex = new THREE.CanvasTexture(tvCanvas);
  tvTex.colorSpace = THREE.SRGBColorSpace;
  tvTex.anisotropy = 4;
  // 앞벽의 창가 쪽 벽면 한가운데에 큰 TV를 건다. 화면 가운데 높이는 칠판과 같다.
  const tvGroup = new THREE.Group();
  tvGroup.position.set(-4.45, 1.75, ZF + 0.02);
  G.front.add(tvGroup);
  tvGroup.add(new Part()
    .add(bg(2.56, 1.5, 0.08), '#1c1f22', 0, 0, 0.05)
    .add(bg(0.6, 0.05, 0.06), '#2a2e33', 0, -0.775, 0.05)
    .add(bg(0.04, 0.014, 0.01), '#d8433b', 1.18, -0.715, 0.092)
    .mesh());
  const tvScreen = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.35), new THREE.MeshBasicMaterial({ map: tvTex }));
  tvScreen.position.set(0, 0.02, 0.095);
  tvScreen.name = 'tv';
  tvGroup.add(tvScreen);
  /** tv: null(꺼짐) | { k: 'yt' } | { k: 'photo' }, img: 화면에 깔 그림(없으면 null) */
  function drawTv(tv, img) {
    const ctx = tvCanvas.getContext('2d');
    ctx.fillStyle = '#12161a';
    ctx.fillRect(0, 0, 640, 360);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    if (!tv) {
      ctx.fillStyle = '#4a555e';
      ctx.font = '44px ' + FONT;
      ctx.fillText('교실 TV', 320, 180);
    } else if (tv.k === 'photo') {
      if (img) {
        const w = (360 * img.width) / img.height;
        ctx.drawImage(img, 320 - w / 2, 0, w, 360);
      }
    } else {
      if (img) { // 유튜브 미리보기 그림은 4:3이라 위아래 검은 띠를 잘라 낸다
        const sh = (img.width * 9) / 16;
        ctx.drawImage(img, 0, (img.height - sh) / 2, img.width, sh, 0, 0, 640, 360);
      } else {
        ctx.fillStyle = '#1f2f4f';
        ctx.fillRect(0, 0, 640, 360);
      }
      ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
      ctx.fillRect(0, 292, 640, 68);
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.moveTo(250, 309); ctx.lineTo(250, 343); ctx.lineTo(278, 326); ctx.fill();
      ctx.textAlign = 'left';
      ctx.font = '700 30px "Malgun Gothic", sans-serif';
      ctx.fillText('재생 중', 292, 327);
    }
    tvTex.needsUpdate = true;
  }
  drawTv(null, null);

  // 교탁
  scene.add(box(0.9, 1.0, 0.5, lam('#a87b4c'), 0, 0.5, -5.2));
  scene.add(box(1.0, 0.05, 0.6, lam('#8a6238'), 0, 1.02, -5.2));

  // 뒤쪽 사물함과 게시판
  const lockerMat = lam('#dcc9a4');
  G.back.add(box(W * 2 - 0.4, 1.1, 0.5, lockerMat, 0, 0.55, ZB - 0.27));
  for (let i = 0; i <= 14; i++) G.back.add(box(0.02, 1.1, 0.02, lam('#a8946c'), -5.8 + i * (11.6 / 14), 0.55, ZB - 0.53));
  G.back.add(box(W * 2 - 0.4, 0.02, 0.02, lam('#a8946c'), 0, 0.55, ZB - 0.53));
  G.back.add(box(5.2, 1.3, 0.05, lam('#b98a5a'), 0, 2.1, ZB - 0.04));
  G.back.add(box(5.36, 0.08, 0.07, wood, 0, 2.79, ZB - 0.05));
  G.back.add(box(5.36, 0.08, 0.07, wood, 0, 1.41, ZB - 0.05));
  // 게시판에는 찍은 사진이 붙는다. 사진 12장을 캔버스 한 장에 그려 넣는다.
  const PB = { w: 2080, h: 520 };
  const photoCanvas = document.createElement('canvas');
  photoCanvas.width = PB.w;
  photoCanvas.height = PB.h;
  const photoTex = new THREE.CanvasTexture(photoCanvas);
  photoTex.colorSpace = THREE.SRGBColorSpace;
  photoTex.anisotropy = 8;
  const photoBoard = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 1.3), new THREE.MeshBasicMaterial({ map: photoTex }));
  photoBoard.position.set(0, 2.1, ZB - 0.07);
  photoBoard.rotation.y = Math.PI;
  photoBoard.name = 'photos';
  G.back.add(photoBoard);
  /** items: [{ id, by, img }] 오래된 것부터. img가 아직 없으면 빈 종이로 그린다. */
  function drawPhotos(items) {
    const ctx = photoCanvas.getContext('2d');
    ctx.fillStyle = '#b98a5a';
    ctx.fillRect(0, 0, PB.w, PB.h);
    for (let i = 0; i < 600; i++) { // 코르크 무늬
      ctx.fillStyle = i % 2 ? 'rgba(90, 60, 30, 0.16)' : 'rgba(255, 235, 200, 0.14)';
      ctx.fillRect((i * 733) % PB.w, (i * 311) % PB.h, 6, 3);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (!items.length) {
      ctx.fillStyle = '#fffdf5';
      ctx.fillRect(PB.w / 2 - 400, PB.h / 2 - 80, 800, 160);
      ctx.fillStyle = '#22302b';
      ctx.font = '56px ' + FONT;
      ctx.fillText('사진을 찍으면 여기에 붙어요', PB.w / 2, PB.h / 2 + 4);
    }
    items.slice(0, LIMITS.MAX_PHOTOS).forEach((it, i) => {
      ctx.save();
      ctx.translate((i % 6 + 0.5) * (PB.w / 6), (Math.floor(i / 6) + 0.5) * (PB.h / 2));
      ctx.rotate((((it.id * 7) % 9) - 4) * 0.008);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
      ctx.fillRect(-145, -113, 300, 237);
      ctx.fillStyle = '#fffdf5';
      ctx.fillRect(-150, -118, 300, 237);
      ctx.fillStyle = '#d9d0bf';
      ctx.fillRect(-140, -108, 280, 187);
      if (it.img) ctx.drawImage(it.img, -140, -108, 280, 187);
      ctx.fillStyle = '#22302b';
      ctx.font = '30px ' + FONT;
      ctx.fillText(it.by, 0, 100, 270);
      ctx.fillStyle = '#a23b3b'; // 압정
      ctx.beginPath(); ctx.arc(0, -113, 9, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    });
    photoTex.needsUpdate = true;
  }
  drawPhotos([]);
  const signTex = (text, w, h, size) => canvasTexture(w, h, (ctx) => {
    ctx.fillStyle = '#fffdf5';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#8a6238';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    ctx.fillStyle = '#22302b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = size + 'px ' + FONT;
    ctx.fillText(text, w / 2, h / 2 + 3);
  });
  const photoSign = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.3), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
  photoSign.position.set(0, 3.04, ZB - 0.03);
  photoSign.rotation.y = Math.PI;
  G.back.add(photoSign);

  // 소원 나무: 뒤쪽 창가 구석의 화분. 쪽지는 색만 다른 종이 40장을 한 번에 그린다.
  const TREE = { x: -5.0, z: 5.5 };
  const treeGroup = new THREE.Group();
  treeGroup.position.set(TREE.x, 0, TREE.z);
  scene.add(treeGroup);
  const cyl = (r0, r1, h, seg = 10) => new THREE.CylinderGeometry(r0, r1, h, seg);
  const leaf = (r) => new THREE.SphereGeometry(r, 8, 6);
  const treePart = new Part()
    .add(cyl(0.32, 0.23, 0.42, 12), '#b5651d', 0, 0.21, 0)
    .add(cyl(0.34, 0.34, 0.05, 12), '#9c5518', 0, 0.42, 0)
    .add(cyl(0.29, 0.29, 0.02, 12), '#4a3222', 0, 0.45, 0)
    .add(cyl(0.055, 0.09, 1.2, 8), '#7a5a3a', 0, 1.05, 0)
    .add(cyl(0.03, 0.045, 0.6, 6), '#7a5a3a', 0.2, 1.55, 0.05, { rz: -0.75 })
    .add(cyl(0.03, 0.045, 0.6, 6), '#7a5a3a', -0.19, 1.6, -0.06, { rz: 0.7 })
    .add(cyl(0.025, 0.04, 0.5, 6), '#7a5a3a', 0.02, 1.6, 0.18, { rx: 0.8 })
    .add(leaf(0.5), '#3f8a5c', 0, 2.2, 0)
    .add(leaf(0.4), '#4f9d69', 0.42, 1.95, 0.1)
    .add(leaf(0.4), '#357a50', -0.4, 2.0, -0.08)
    .add(leaf(0.36), '#4f9d69', 0.05, 1.95, 0.4)
    .add(leaf(0.34), '#3f8a5c', -0.05, 2.0, -0.38)
    .add(leaf(0.3), '#5aa874', 0.2, 2.5, 0.05);
  const treeMesh = treePart.mesh();
  treeMesh.name = 'tree';
  treeGroup.add(treeMesh);
  const treeSign = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.17), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
  treeSign.position.set(0.18, 0.24, 0.3);
  treeSign.rotation.y = 0.55;
  treeSign.name = 'tree';
  treeGroup.add(treeSign);
  // 종이와 끈을 한 모양으로 합친다. 원점이 매다는 자리다.
  const tagPart = new Part()
    .add(bg(0.008, 0.14, 0.008), '#ffffff', 0, -0.07, 0)
    .add(bg(0.16, 0.25, 0.01), '#ffffff', 0, -0.265, 0);
  const tagGeo = tagPart.mesh().geometry;
  tagGeo.deleteAttribute('color');
  const tags = new THREE.InstancedMesh(tagGeo, lam('#ffffff'), LIMITS.MAX_WISHES);
  tags.name = 'tree';
  tags.count = 0;
  treeGroup.add(tags);
  const TM = new THREE.Matrix4();
  const TQ = new THREE.Quaternion();
  const TE = new THREE.Euler();
  const tagColor = new THREE.Color();
  for (let i = 0; i < LIMITS.MAX_WISHES; i++) {
    // 황금각으로 돌려 가며 나무 둘레에 고르게 건다
    const a = i * 2.39996;
    // 잎 덩어리 아래로 종이가 내려오게, 잎의 아랫면 높이에 건다
    const r = 0.3 + ((i * 7) % 10) * 0.045;
    TQ.setFromEuler(TE.set(0, a, ((i * 5) % 7 - 3) * 0.03));
    tags.setMatrixAt(i, TM.compose(new THREE.Vector3(Math.sin(a) * r, 1.62 + ((i * 13) % 9) * 0.028, Math.cos(a) * r), TQ, new THREE.Vector3(1, 1, 1)));
  }
  /** colors: 매달린 쪽지의 종이 색 목록 */
  function setTags(colors) {
    tags.count = Math.min(colors.length, LIMITS.MAX_WISHES);
    for (let i = 0; i < tags.count; i++) tags.setColorAt(i, tagColor.set(colors[i]));
    if (tags.instanceColor) tags.instanceColor.needsUpdate = true;
    tags.computeBoundingSphere();
  }
  // 글꼴이 늦게 도착해도 팻말 글씨가 제대로 보이게 다시 그린다
  function drawSigns() {
    photoSign.material.map = signTex('우리 반 사진', 600, 120, 76);
    treeSign.material.map = signTex('소원 나무', 352, 136, 72);
    photoSign.material.needsUpdate = treeSign.material.needsUpdate = true;
  }
  drawSigns();

  // 책상과 의자 30개. 같은 모양을 한 번에 그리려고 InstancedMesh를 쓴다.
  const cols = [-4.0, -2.4, -0.8, 0.8, 2.4, 4.0];
  const rows = [-2.6, -1.1, 0.4, 1.9, 3.4];
  const seats = [];
  const colliders = [];
  const inst = (geo, material, count) => {
    const m = new THREE.InstancedMesh(geo, material, count);
    scene.add(m);
    return m;
  };
  const deskTop = inst(new THREE.BoxGeometry(0.62, 0.04, 0.44), lam('#ead3a4'), SEAT_COUNT);
  const deskBin = inst(new THREE.BoxGeometry(0.56, 0.1, 0.38), lam('#c9ccd1'), SEAT_COUNT);
  const deskLeg = inst(new THREE.BoxGeometry(0.035, 0.64, 0.035), lam('#6d7278'), SEAT_COUNT * 4);
  const chairSeat = inst(new THREE.BoxGeometry(0.38, 0.04, 0.38), lam('#d9b57a'), SEAT_COUNT);
  const chairBack = inst(new THREE.BoxGeometry(0.38, 0.3, 0.035), lam('#d9b57a'), SEAT_COUNT);
  const chairLeg = inst(new THREE.BoxGeometry(0.03, 0.82, 0.03), lam('#6d7278'), SEAT_COUNT * 2);
  const chairLegFront = inst(new THREE.BoxGeometry(0.03, 0.42, 0.03), lam('#6d7278'), SEAT_COUNT * 2);
  chairSeat.name = 'chair';
  chairBack.name = 'chair';
  const M = new THREE.Matrix4();
  const put = (mesh, i, x, y, z) => mesh.setMatrixAt(i, M.makeTranslation(x, y, z));
  let n = 0;
  for (const z of rows) for (const x of cols) {
    put(deskTop, n, x, 0.7, z);
    put(deskBin, n, x, 0.63, z);
    [[-0.27, -0.18], [0.27, -0.18], [-0.27, 0.18], [0.27, 0.18]].forEach(([dx, dz], k) => put(deskLeg, n * 4 + k, x + dx, 0.32, z + dz));
    const cz = z + 0.5;
    put(chairSeat, n, x, 0.42, cz);
    put(chairBack, n, x, 0.67, cz + 0.18);
    put(chairLeg, n * 2, x - 0.17, 0.41, cz + 0.18);
    put(chairLeg, n * 2 + 1, x + 0.17, 0.41, cz + 0.18);
    put(chairLegFront, n * 2, x - 0.17, 0.21, cz - 0.17);
    put(chairLegFront, n * 2 + 1, x + 0.17, 0.21, cz - 0.17);
    seats.push({ x, z: cz });
    colliders.push({ x0: x - 0.31, x1: x + 0.31, z0: z - 0.22, z1: z + 0.22 });
    n++;
  }
  colliders.push({ x0: -0.5, x1: 0.5, z0: -5.5, z1: -4.9 }); // 교탁
  colliders.push({ x0: TREE.x - 0.3, x1: TREE.x + 0.3, z0: TREE.z - 0.3, z1: TREE.z + 0.3 }); // 소원 나무 화분

  return {
    seats,
    colliders,
    pickables: [board, chairSeat, chairBack, photoBoard, tvScreen, treeMesh, treeSign, tags, motto],
    drawPhotos,
    drawTv,
    setTags,
    drawSigns,
    boardTex,
    setRoomName,
    updateClock,
    updateWalls,
  };
}
