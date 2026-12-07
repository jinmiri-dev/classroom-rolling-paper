import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const read = (p) => readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('보안 헤더: 화면 안에 직접 쓴 스크립트는 모두 CSP에 해시로 등록돼 있다', () => {
  const headers = read('_headers');
  const csp = headers.split('\n').find((l) => l.trim().startsWith('Content-Security-Policy:')) || '';
  assert.ok(csp.includes("script-src 'self'"), 'script-src가 없다');
  assert.ok(!/script-src[^;]*'unsafe-inline'/.test(csp), "script-src에 'unsafe-inline'을 쓰면 안 된다");
  let found = 0;
  for (const page of ['index.html', 'stats.html']) {
    for (const m of read(page).matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
      const hash = createHash('sha256').update(m[1], 'utf8').digest('base64');
      assert.ok(csp.includes(`'sha256-${hash}'`), `${page}의 인라인 스크립트 해시가 _headers에 없다: sha256-${hash}`);
      found++;
    }
  }
  assert.equal(found, 2);
});

test('보안 헤더: 틀 안에 넣기 금지, 형식 추측 금지, https 고정이 들어 있다', () => {
  const headers = read('_headers');
  assert.match(headers, /^\/\*$/m);
  assert.match(headers, /X-Frame-Options: DENY/);
  assert.match(headers, /X-Content-Type-Options: nosniff/);
  assert.match(headers, /Strict-Transport-Security: max-age=\d+/);
  assert.match(headers, /frame-ancestors 'none'/);
  assert.match(headers, /Referrer-Policy: /);
});
