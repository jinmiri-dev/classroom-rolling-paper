// 캐릭터 조립 검사. 화면 없이, 고를 수 있는 꾸미기 값을 하나씩 다 넣어 보고 도형이 깨지지 않는지 본다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOOK, ACTS } from '../public/js/shared.js';

// 그림판 흉내: 무엇을 불러도 아무 일도 하지 않는다.
const ctx = new Proxy({}, {
  get: (t, k) => (k === 'measureText' ? () => ({ width: 10 }) : k in t ? t[k] : () => {}),
  set: (t, k, v) => { t[k] = v; return true; },
});
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };

const { Avatar } = await import('../public/js/avatar.js');

const base = () => Object.fromEntries(Object.keys(LOOK).map((k) => [k, 0]));

function check(avatar, label) {
  let meshes = 0;
  avatar.root.traverse((o) => {
    if (!o.isMesh) return;
    meshes++;
    assert.ok(o.geometry, `${label}: 도형이 비었다`);
    const pos = o.geometry.attributes.position;
    assert.ok(pos && pos.count > 0, `${label}: 꼭짓점이 없다`);
    for (let i = 0; i < pos.array.length; i++) {
      if (!Number.isFinite(pos.array[i])) assert.fail(`${label}: 좌표에 숫자가 아닌 값이 있다`);
    }
  });
  assert.ok(meshes >= 5, `${label}: 조각이 너무 적다(${meshes})`);
}

test('꾸미기 값을 하나씩 바꿔도 캐릭터가 조립된다', () => {
  for (const [key, count] of Object.entries(LOOK)) {
    for (let v = 0; v < count; v++) {
      const look = { ...base(), [key]: v };
      check(new Avatar({ look, name: '시험' }), `${key}=${v}`);
    }
  }
});

test('윗옷, 목 장식, 아래옷, 머리 모양과 머리 장식을 섞어도 조립된다', () => {
  for (let top = 0; top < LOOK.top; top++) {
    for (let neck = 0; neck < LOOK.neck; neck++) {
      for (let bottom = 0; bottom < LOOK.bottom; bottom++) {
        check(new Avatar({ look: { ...base(), top, neck, bottom }, name: '시험' }), `top=${top} neck=${neck} bottom=${bottom}`);
      }
    }
  }
  for (let hair = 0; hair < LOOK.hair; hair++) {
    for (let hat = 0; hat < LOOK.hat; hat++) {
      check(new Avatar({ look: { ...base(), hair, hat, glasses: 1 }, name: '시험' }), `hair=${hair} hat=${hat}`);
    }
  }
});

test('꾸미기를 바꾸면 다시 조립되고, 동작마다 관절 값이 숫자로 남는다', () => {
  const a = new Avatar({ look: base(), name: '시험', host: true });
  a.setLook({ ...base(), hair: 4, top: 5, bottom: 3 }, null);
  check(a, '다시 조립');
  for (const act of ACTS) {
    for (const s of [{ speed: 0, seated: false }, { speed: 3, run: true, seated: false }, { speed: 0, seated: true }, { speed: 0, y: 0.5, seated: false }]) {
      for (let i = 0; i < 30; i++) a.update(1 / 30, { speed: 0, run: false, y: 0, ...s, act });
      for (const [k, v] of Object.entries(a.j)) assert.ok(Number.isFinite(v), `${act || '기본'}: ${k}`);
    }
  }
});
