// node_modules에서 화면에 필요한 파일만 public/vendor로 복사한다.
// 번들러 없이 브라우저가 바로 읽게 하려는 것이다. three나 글꼴 버전을 올린 뒤 다시 실행한다.
import { cpSync, mkdirSync, readdirSync, rmSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'vendor');
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'gaegu', 'files'), { recursive: true });

const three = join(root, 'node_modules', 'three');
for (const f of ['three.module.min.js', 'three.core.min.js']) {
  copyFileSync(join(three, 'build', f), join(out, f));
}
// 여러 도형을 한 덩어리로 합치는 도구(캐릭터 그리는 횟수를 줄이는 데 쓴다)
copyFileSync(join(three, 'examples', 'jsm', 'utils', 'BufferGeometryUtils.js'), join(out, 'BufferGeometryUtils.js'));
copyFileSync(join(three, 'LICENSE'), join(out, 'three.LICENSE.txt'));

const gaegu = join(root, 'node_modules', '@fontsource', 'gaegu');
copyFileSync(join(gaegu, '400.css'), join(out, 'gaegu', '400.css'));
copyFileSync(join(gaegu, 'LICENSE'), join(out, 'gaegu', 'LICENSE.txt'));
let n = 0;
for (const f of readdirSync(join(gaegu, 'files'))) {
  if (f.endsWith('-400-normal.woff2')) {
    cpSync(join(gaegu, 'files', f), join(out, 'gaegu', 'files', f));
    n++;
  }
}
console.log(`vendor 복사 완료: three 2개, Gaegu 글꼴 ${n}개`);
