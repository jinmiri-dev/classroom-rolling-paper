import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LIMITS, BOARD, LOOK, ROOM, cleanText, cleanLook, cleanFace, cleanNote, cleanState,
  makeRoomCode, isRoomCode, kstDay, cleanWish, cleanPhoto, youtubeId,
} from '../public/js/shared.js';

test('cleanText: 공백을 줄이고 글자 수를 자른다', () => {
  assert.equal(cleanText('  안녕   하세요 \n', 20), '안녕 하세요');
  assert.equal(cleanText('가나다라마바사', 3), '가나다');
  assert.equal(cleanText(123, 5), '');
  assert.equal(cleanText('‮뒤집기\u0000', 10), '뒤집기');
});

test('cleanText: 이모지처럼 두 칸짜리 글자를 반으로 자르지 않는다', () => {
  assert.equal(cleanText('😀😀😀', 2), '😀😀');
});

test('cleanLook: 범위를 벗어난 값은 0으로 바꾼다', () => {
  const look = cleanLook({ skin: 99, hair: 2, top: -1, face: 'x', customFace: true, extra: 1 });
  assert.equal(look.skin, 0);
  assert.equal(look.hair, 2);
  assert.equal(look.top, 0);
  assert.equal(look.face, 0);
  assert.equal(look.customFace, true);
  assert.equal('extra' in look, false);
  assert.deepEqual(Object.keys(cleanLook(null)).sort(), [...Object.keys(LOOK), 'customFace'].sort());
});

test('cleanFace: 좌표가 0~255 정수인 획만 받는다', () => {
  assert.deepEqual(cleanFace([{ c: 1, w: 6, p: [10, 20, 30, 40] }]), [{ c: 1, w: 6, p: [10, 20, 30, 40] }]);
  assert.equal(cleanFace([{ c: 0, w: 4, p: [10, 300] }]), null);
  assert.equal(cleanFace([{ c: 0, w: 4, p: [10.5, 20] }]), null);
  assert.equal(cleanFace([{ c: 0, w: 4, p: [10] }]), null);
  assert.equal(cleanFace('x'), null);
  const tooMany = [{ c: 0, w: 4, p: new Array((LIMITS.FACE_POINTS + 1) * 2).fill(5) }];
  assert.equal(cleanFace(tooMany), null);
});

test('cleanNote: 글 쪽지', () => {
  const n = cleanNote({ k: 't', x: 100, y: 50, s: 2, c: 1, text: '  졸업 축하해  ', sign: true, hack: 1 });
  assert.deepEqual(n, { k: 't', x: 100, y: 50, s: 2, c: 1, text: '졸업 축하해', sign: true });
  assert.equal(cleanNote({ k: 't', x: 100, y: 50, text: '   ' }), null);
  assert.equal(cleanNote({ k: 't', x: BOARD.W + 1, y: 50, text: '가' }), null);
  assert.equal(cleanNote({ k: 't', x: 1, y: 1, text: '가'.repeat(100) }).text.length, LIMITS.NOTE_TEXT);
});

test('cleanNote: 손그림과 알 수 없는 종류', () => {
  const d = cleanNote({ k: 'd', strokes: [{ c: 9, w: 999, p: [0, 0, 2048, 768] }] });
  assert.deepEqual(d, { k: 'd', strokes: [{ c: 0, w: 4, p: [0, 0, 2048, 768] }] });
  assert.equal(cleanNote({ k: 'd', strokes: [] }), null);
  assert.equal(cleanNote({ k: 'img', url: 'http://x' }), null);
  assert.equal(cleanNote(null), null);
});

test('cleanState: 교실 밖 좌표를 안으로 맞추고 이상한 값은 버린다', () => {
  const s = cleanState({ x: 99, z: -99, ry: 1, vx: 100, vz: 0, run: 1, a: 'fly', seat: 30 });
  assert.equal(s.x, ROOM.X);
  assert.equal(s.z, ROOM.Z_MIN);
  assert.equal(s.vx, 8);
  assert.equal(s.run, false);
  assert.equal(s.a, '');
  assert.equal(s.seat, -1);
  assert.equal(cleanState({ x: NaN, z: 0, ry: 0, vx: 0, vz: 0 }), null);
  assert.equal(cleanState({ x: '1', z: 0, ry: 0, vx: 0, vz: 0 }), null);
  assert.equal(cleanState({ x: 1, z: 2, ry: 0, vx: 0, vz: 0, a: 'read', seat: 3 }).seat, 3);
});

test('방 코드: 6자, 헷갈리는 글자 없음', () => {
  for (let i = 0; i < 200; i++) {
    const code = makeRoomCode();
    assert.equal(isRoomCode(code), true, code);
  }
  assert.equal(makeRoomCode(new Uint8Array([0, 1, 2, 3, 4, 5])), 'ABCDEF');
  assert.equal(isRoomCode('ABC10O'), false);
  assert.equal(isRoomCode('abcdef'), false);
  assert.equal(isRoomCode('ABCDEFG'), false);
  assert.equal(isRoomCode(null), false);
});

test('kstDay: 한국 시간으로 날짜가 바뀐다', () => {
  assert.equal(kstDay(Date.UTC(2026, 11, 4, 14, 59)), '2026-12-04');
  assert.equal(kstDay(Date.UTC(2026, 11, 4, 15, 0)), '2026-12-05');
});

test('cleanWish: 30자로 자르고 색 번호를 맞춘다', () => {
  assert.deepEqual(cleanWish({ text: '  한국대 합격  ', c: 2, sign: true }), { text: '한국대 합격', c: 2, sign: true });
  assert.equal(cleanWish({ text: '가'.repeat(50) }).text.length, LIMITS.WISH_TEXT);
  assert.equal(cleanWish({ text: '소원', c: 99 }).c, 0);
  assert.equal(cleanWish({ text: '   ' }), null);
  assert.equal(cleanWish('소원'), null);
});

test('cleanPhoto: JPEG data URL만 받는다', () => {
  const body = '/9j/' + 'A'.repeat(200);
  assert.equal(cleanPhoto('data:image/jpeg;base64,' + body), body);
  assert.equal(cleanPhoto('data:image/png;base64,' + body), null);
  assert.equal(cleanPhoto('data:image/jpeg;base64,AAAA' + 'A'.repeat(200)), null);
  assert.equal(cleanPhoto('data:image/jpeg;base64,/9j/<script>' + 'A'.repeat(200)), null);
  assert.equal(cleanPhoto('data:image/jpeg;base64,/9j/' + 'A'.repeat(LIMITS.PHOTO_CHARS)), null);
  assert.equal(cleanPhoto(null), null);
});

test('youtubeId: 여러 모양의 유튜브 주소에서 영상 번호를 꺼낸다', () => {
  const id = 'dQw4w9WgXcQ';
  for (const url of [
    'https://www.youtube.com/watch?v=' + id,
    'https://youtu.be/' + id + '?si=abc',
    'youtube.com/shorts/' + id,
    'https://m.youtube.com/watch?feature=share&v=' + id + '&t=30',
    'https://music.youtube.com/watch?v=' + id,
    'https://www.youtube.com/embed/' + id,
    'https://www.youtube.com/live/' + id,
  ]) assert.equal(youtubeId(url), id, url);
  for (const bad of ['', 'https://example.com/watch?v=' + id, 'https://youtube.com.evil.io/watch?v=' + id,
    'https://www.youtube.com/watch?v=short', 'javascript:alert(1)', 42]) assert.equal(youtubeId(bad), '', String(bad));
});

test('cleanState: 춤 동작 네 가지를 받고 없는 동작은 버린다', async () => {
  const { cleanState, DANCES } = await import('../public/js/shared.js');
  assert.equal(DANCES.length, 4);
  for (const a of DANCES) assert.equal(cleanState({ x: 0, z: 0, ry: 0, vx: 0, vz: 0, run: false, a, seat: -1 }).a, a);
  assert.equal(cleanState({ x: 0, z: 0, ry: 0, vx: 0, vz: 0, run: false, a: 'dance9', seat: -1 }).a, '');
});

test('cleanFace: 획 수가 한도를 넘으면 받지 않고, 가장 큰 얼굴도 접속별 저장 한도(16,384바이트)에 들어간다', async () => {
  const { serialize } = await import('node:v8');
  const dots = (n) => Array.from({ length: n }, () => ({ c: 3, w: 24, p: [255, 255] }));
  assert.ok(Number.isInteger(LIMITS.FACE_STROKES) && LIMITS.FACE_STROKES > 0);
  assert.ok(cleanFace(dots(LIMITS.FACE_STROKES)));
  assert.equal(cleanFace(dots(LIMITS.FACE_STROKES + 1)), null);
  // 점을 한도까지 찍고, 남은 점은 마지막 획에 몰아 넣은 가장 무거운 경우
  const worst = dots(LIMITS.FACE_STROKES - 1);
  const rest = LIMITS.FACE_POINTS - worst.length;
  worst.push({ c: 3, w: 24, p: Array.from({ length: rest * 2 }, () => 255) });
  const face = cleanFace(worst);
  assert.ok(face);
  // Cloudflare는 접속마다 붙여 두는 값을 V8 직렬화 형식으로 16,384바이트까지 받는다. worker.js의 me와 같은 모양으로 잰다.
  const me = {
    cid: 'abcd1234', au: 'a'.repeat(64), host: true, name: '가'.repeat(LIMITS.NAME),
    look: { ...cleanLook({}), customFace: true }, face,
    x: 5.19, z: 5.59, ry: Math.PI, vx: -1.23, vz: 1.23, run: true, a: 'dance4', seat: 29, say: '가'.repeat(80),
  };
  // 실제 서버(workerd)가 잰 크기는 여기서 잰 것보다 약 1.3배 컸다(13,704 → 17,855). 그만큼 여유를 둔다.
  assert.ok(serialize(me).length * 1.35 < 16384, `첨부 크기 ${serialize(me).length}`);
});
