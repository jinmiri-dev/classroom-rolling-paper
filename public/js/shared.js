// 브라우저와 서버가 함께 쓰는 규칙. 서버는 이 파일의 함수로 받은 값을 모두 다시 검사한다.

export const LIMITS = {
  NAME: 12,
  ROOM_NAME: 20,
  MOTTO: 20, // 칠판 위 액자에 적는 급훈
  SAY: 40,
  NOTE_TEXT: 60,
  MAX_PLAYERS: 40,
  MAX_NOTES: 300,
  NOTE_POINTS: 1500,
  FACE_POINTS: 800,
  FACE_STROKES: 250, // 점만 찍어도 획 하나다. 획이 너무 많으면 접속마다 붙여 두는 값(16,384바이트 한도)을 넘는다.
  WISH_TEXT: 30,
  MAX_WISHES: 40,
  WISHES_EACH: 3, // 한 사람이 소원 나무에 매달 수 있는 수
  MAX_PHOTOS: 12,
  PHOTOS_EACH: 3, // 한 사람이 게시판에 붙여 둘 수 있는 사진 수
  PHOTO_CHARS: 120000, // 사진 한 장(data URL)의 최대 글자 수. 약 90KB
};

// 게시판에 붙는 사진 크기(픽셀)
export const PHOTO = { W: 480, H: 320 };
// 소원 쪽지 종이 색
export const WISH_COLORS = ['#fffdf5', '#ffe27a', '#ffb3ba', '#a5d8ff', '#bfe8a8'];

export const BOARD = { W: 2048, H: 768 };
export const SEAT_COUNT = 30;

export const CHALK = ['#f7f5ee', '#ffe27a', '#ffa8b0', '#a5d8ff', '#bfe8a8'];
export const NOTE_SIZES = [40, 56, 80];

export const SKIN = ['#ffe3cc', '#f8cfa9', '#e6b088', '#c48a5c', '#96623f', '#6b432b'];
export const HAIR_COLORS = ['#231f1c', '#4a3222', '#8a5a2b', '#c9a15a', '#e8d9b0', '#7b2d26', '#3b4a6b', '#d98aa0'];
export const TOP_COLORS = ['#1f2f4f', '#2f6b4f', '#8c2f39', '#6b6f7a', '#e0a030', '#3f7fb5', '#f4f1ea', '#2a2623'];
export const BOTTOM_COLORS = ['#1f2f4f', '#3a3d45', '#8a8f9a', '#7a5a3a', '#2f6b4f', '#8c2f39'];
// 넥타이, 리본, 머리 장식, 실내화 앞코에 쓰는 포인트 색
export const ACCENT_COLORS = ['#a23b3b', '#1f2f4f', '#2f6b4f', '#e0a030', '#d98aa0', '#3f7fb5'];
export const HAIR_NAMES = ['짧은 머리', '가르마', '일자 앞머리', '단발', '긴 생머리', '포니테일', '양갈래', '똥머리', '곱슬머리', '까까머리'];
export const TOP_NAMES = ['하복 셔츠', '동복 재킷', '니트 조끼', '가디건', '후드티', '체육복', '생활복'];
export const NECK_NAMES = ['넥타이', '리본', '없음'];
export const BOTTOM_NAMES = ['긴 바지', '반바지', '치마', '긴 치마', '체육복 바지'];
export const SHOE_NAMES = ['흰 운동화', '검은 구두', '실내화'];
export const GLASSES_NAMES = ['없음', '동그란 안경', '네모 안경'];
export const HAT_NAMES = ['없음', '머리띠', '리본 핀', '야구 모자', '비니'];
export const FACE_NAMES = ['웃는 얼굴', '차분한 얼굴', '윙크', '깜짝'];
export const FACE_INK = ['#2a211d', '#7a4a2a', '#d8433b', '#2f5fb5', '#ff9aa2'];

// 꾸미기 항목마다 고를 수 있는 가짓수
export const LOOK = {
  skin: SKIN.length,
  face: FACE_NAMES.length,
  glasses: GLASSES_NAMES.length,
  hair: HAIR_NAMES.length,
  hairColor: HAIR_COLORS.length,
  hat: HAT_NAMES.length,
  top: TOP_NAMES.length,
  topColor: TOP_COLORS.length,
  neck: NECK_NAMES.length,
  bottom: BOTTOM_NAMES.length,
  bottomColor: BOTTOM_COLORS.length,
  shoes: SHOE_NAMES.length,
  accent: ACCENT_COLORS.length,
};

// 빈 문자열은 서 있는 기본 상태
// 춤은 네 가지다. 춤추기를 누를 때마다 다음 춤으로 넘어간다.
export const DANCES = ['dance', 'dance2', 'dance3', 'dance4'];
export const ACTS = ['', 'read', 'hand', 'wave', 'clap', ...DANCES, 'sleep', 'crouch'];

// 걸어 다닐 수 있는 범위(미터)
export const ROOM = { X: 5.7, Z_MIN: -6.4, Z_MAX: 6.1 };

const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const intOr = (v, lo, hi, d) => (isInt(v, lo, hi) ? v : d);

/** 제어 문자와 방향 전환 문자를 지우고, 공백을 하나로 줄이고, 글자 수를 자른다. */
export function cleanText(v, max) {
  if (typeof v !== 'string') return '';
  const s = v
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(s).slice(0, max).join('').trim();
}

export function cleanLook(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const k of Object.keys(LOOK)) out[k] = intOr(r[k], 0, LOOK[k] - 1, 0);
  out.customFace = r.customFace === true;
  return out;
}

/** 손그림 획 목록을 검사한다. 하나라도 규칙에 어긋나면 null. */
export function cleanStrokes(raw, { maxPoints, maxX, maxY, colors, maxWidth, maxStrokes = Infinity }) {
  if (!Array.isArray(raw) || raw.length > maxStrokes) return null;
  const out = [];
  let total = 0;
  for (const s of raw) {
    if (!s || !Array.isArray(s.p) || s.p.length < 2 || s.p.length % 2 !== 0) return null;
    total += s.p.length / 2;
    if (total > maxPoints) return null;
    for (let i = 0; i < s.p.length; i += 2) {
      if (!isInt(s.p[i], 0, maxX) || !isInt(s.p[i + 1], 0, maxY)) return null;
    }
    out.push({ c: intOr(s.c, 0, colors - 1, 0), w: intOr(s.w, 1, maxWidth, 4), p: s.p.slice() });
  }
  return out.length ? out : null;
}

export function cleanFace(raw) {
  return cleanStrokes(raw, {
    maxPoints: LIMITS.FACE_POINTS, maxX: 255, maxY: 255, colors: FACE_INK.length, maxWidth: 24, maxStrokes: LIMITS.FACE_STROKES,
  });
}

/** 칠판에 남기는 글(k: 't')이나 그림(k: 'd')을 검사한다. */
export function cleanNote(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.k === 't') {
    const text = cleanText(raw.text, LIMITS.NOTE_TEXT);
    if (!text || !isInt(raw.x, 0, BOARD.W) || !isInt(raw.y, 0, BOARD.H)) return null;
    return {
      k: 't',
      x: raw.x,
      y: raw.y,
      s: intOr(raw.s, 0, NOTE_SIZES.length - 1, 1),
      c: intOr(raw.c, 0, CHALK.length - 1, 0),
      text,
      sign: raw.sign === true,
    };
  }
  if (raw.k === 'd') {
    const strokes = cleanStrokes(raw.strokes, {
      maxPoints: LIMITS.NOTE_POINTS, maxX: BOARD.W, maxY: BOARD.H, colors: CHALK.length, maxWidth: 40,
    });
    return strokes ? { k: 'd', strokes } : null;
  }
  return null;
}

/** 소원 나무에 매다는 쪽지 */
export function cleanWish(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const text = cleanText(raw.text, LIMITS.WISH_TEXT);
  if (!text) return null;
  return { text, c: intOr(raw.c, 0, WISH_COLORS.length - 1, 0), sign: raw.sign === true };
}

/** 사진은 JPEG data URL만 받는다. 검사를 통과하면 base64 본문만 돌려준다. */
export function cleanPhoto(raw) {
  const head = 'data:image/jpeg;base64,';
  if (typeof raw !== 'string' || raw.length > LIMITS.PHOTO_CHARS || !raw.startsWith(head)) return null;
  const b64 = raw.slice(head.length);
  // JPEG 파일의 첫 세 바이트(FF D8 FF)는 base64로 '/9j/'가 된다
  if (b64.length < 100 || !b64.startsWith('/9j/') || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return null;
  return b64;
}

/** 유튜브 주소에서 영상 번호(11자)를 꺼낸다. 유튜브 주소가 아니면 빈 문자열. */
export function youtubeId(raw) {
  if (typeof raw !== 'string' || raw.length > 300) return '';
  const s = raw.trim();
  let u;
  try { u = new URL(/^https?:[/][/]/i.test(s) ? s : 'https://' + s); } catch { return ''; }
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)[.]/, '');
  const path = u.pathname.split('/').filter(Boolean);
  let id = '';
  if (host === 'youtu.be') id = path[0] || '';
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (path[0] === 'watch') id = u.searchParams.get('v') || '';
    else if (['shorts', 'embed', 'live'].includes(path[0])) id = path[1] || '';
  }
  return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : '';
}

/** 움직임 상태를 검사하고 교실 범위 안으로 맞춘다. */
export function cleanState(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const nums = [raw.x, raw.z, raw.ry, raw.vx, raw.vz];
  if (!nums.every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const r2 = (v) => Math.round(v * 100) / 100;
  return {
    x: r2(clamp(raw.x, -ROOM.X, ROOM.X)),
    z: r2(clamp(raw.z, ROOM.Z_MIN, ROOM.Z_MAX)),
    ry: r2(clamp(raw.ry, -10, 10)),
    vx: r2(clamp(raw.vx, -8, 8)),
    vz: r2(clamp(raw.vz, -8, 8)),
    run: raw.run === true,
    a: ACTS.includes(raw.a) ? raw.a : '',
    seat: intOr(raw.seat, -1, SEAT_COUNT - 1, -1),
  };
}

// 헷갈리는 글자(0, O, 1, I)를 뺀 32자
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function makeRoomCode(bytes = crypto.getRandomValues(new Uint8Array(6))) {
  return Array.from(bytes, (b) => CODE_ALPHABET[b % 32]).join('');
}

export const isRoomCode = (s) => typeof s === 'string' && /^[A-HJ-NP-Z2-9]{6}$/.test(s);

/** 한국 시간 기준 날짜(YYYY-MM-DD) */
export function kstDay(ms) {
  return new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 10);
}
