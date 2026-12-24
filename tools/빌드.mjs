/* 화면 빌드 (2026-11-12 속도) - 원본 한 장(D:/BeaverKnock/비버노크_프로토타입.html)에서 배포본을 만든다.
   ⚠ 원본은 그대로 한 장이다. 고치는 곳도 검사가 보는 곳도 원본이다. 배포 직전에 이것을 돌린다:
       node tools/빌드.mjs
   하는 일
   1) 주석 · 공백을 걷어 낸다(이름은 그대로 - onclick="..." 이 전역 이름을 부른다).
   2) 큰 스크립트를 /app/bk.<지문>.js 로 떼어 낸다. 파일 이름에 내용 지문이 들어가 1년 캐시(immutable)를 걸 수 있고,
      바깥 스크립트라 크롬이 해석 결과(코드 캐시)를 저장해 두 번째 방문부터는 해석을 건너뛴다.
      자리는 원래 인라인 스크립트가 있던 곳(body 끝) 그대로 - 실행 순서가 바뀌지 않는다.
   3) CSS 는 첫 화면을 막지 않게 그대로 인라인으로 두되 줄인다.
   4) 원본 사본을 저장소 원본/ 에 남긴다 - 원본은 저장소 밖이라, 이것이 주석까지 든 화면 코드의 이력(백업)이다. 웹에는 안 올라간다(.vercelignore).
   5) 오류 위치를 원본 줄로 되짚을 지도(소스맵)는 저장소 밖 ../빌드지도/ 에 둔다 - 웹에 두면 내부 주석이 그대로 드러난다.
   리뷰 11-12: 예전 지문 파일은 '지금 운영 중인 것'(커밋된 HEAD 의 index.html 이 부르는 것)을 지킨다 - 배포 전에 빌드를 여러 번 돌려도 안 지운다. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import * as esbuild from 'esbuild';

const 여기 = path.dirname(fileURLToPath(import.meta.url));
export const 저장소 = path.resolve(여기, '..');
export const 원본경로 = path.resolve(저장소, '..', '비버노크_프로토타입.html');

/* 원본의 BK_변경 = [ ... ]; 를 값으로 - 글자 · 숫자 · 배열 · 객체만 든 목록이다 */
export function 변경목록(html) {
  const m = /const BK_변경 = (\[[\s\S]*?\n\]);/.exec(html);
  if (!m) throw new Error('원본에서 BK_변경 을 찾지 못했습니다');
  const v = new Function('return ' + m[1])();
  return v.map(b => ({ v: String(b.v), 날: String(b.날), 줄: (b.줄 || []).map(String) }));
}
/* 첫 화면을 미리 그린다 (2026-12-24 속도) - 느린 휴대폰에서 화면 코드(압축 500KB)를 다 받고 풀 때까지 6초 넘게 뼈대만 보였다.
   화면 코드를 가짜 문서 위에서 한 번 돌려 '#/' 의 HTML(휴대폰 · PC)을 얻는다. 손으로 베낀 사본이 아니라 같은 코드의 결과라 어긋나지 않고,
   그래도 다르면 화면이 뜬 뒤 render() 가 알아서 새로 그린다(첫그림같나). 로그인 안 한 손님의 첫 화면에만 쓴다 */
export function 첫그림(코드) {
  const 빈 = () => {}; let 가짜;
  가짜 = new Proxy(function () {}, { get: (o, k) => k === Symbol.toPrimitive ? () => '' : k === Symbol.iterator ? function* () {} : k === 'length' ? 0 : k === 'then' ? undefined : 가짜, set: () => true, apply: () => 가짜, construct: () => 가짜, has: () => true });
  const 저장 = { getItem: () => null, setItem: 빈, removeItem: 빈 };
  const 창 = { document: 가짜, localStorage: 저장, sessionStorage: 저장, console: { log: 빈, warn: 빈, error: 빈, info: 빈 }, navigator: { userAgent: '', onLine: true, language: 'ko' }, history: 가짜,
    location: { hash: '', hostname: 'beaverknock.co.kr', host: 'beaverknock.co.kr', origin: 'https://beaverknock.co.kr', protocol: 'https:', pathname: '/', search: '', href: 'https://beaverknock.co.kr/', replace: 빈 },
    setTimeout: () => 0, setInterval: () => 0, clearTimeout: 빈, clearInterval: 빈, requestAnimationFrame: () => 0, addEventListener: 빈, removeEventListener: 빈,
    fetch: () => new Promise(빈), matchMedia: () => ({ matches: false, addEventListener: 빈, addListener: 빈 }), performance: { now: () => 0 }, crypto: globalThis.crypto,
    URL, URLSearchParams, TextEncoder, TextDecoder, AbortController, Blob, Intl, atob, btoa, structuredClone, MutationObserver: 가짜, IntersectionObserver: 가짜, ResizeObserver: 가짜, getComputedStyle: () => 가짜 };
  창.window = 창.self = 창.globalThis = 창;
  vm.runInNewContext(코드 + `\n;render = bootDone = opsAuto = 첫누름잇기 = () => {}; S.user = null; S.agent = null; S.route = '#/'; S.device = 'mo'; window.__mo = V['#/'](); S.device = 'pc'; window.__pc = V['#/']();`, 창, { timeout: 20000 });
  const 손질 = h => { if (!/찾아다니지 마세요/.test(h) || /undefined|NaN|\[object/.test(h)) throw new Error('첫 화면 미리 그리기가 이상합니다'); return h.replace('scr fade', 'scr').replace(/<!--[\s\S]*?-->/g, m => m); };
  return { mo: 손질(창.__mo), pc: 손질(창.__pc) };
}
/* 화면 코드가 오기 전에 도는 작은 조각 - 첫 화면을 넣고, 그 사이 누른 것을 적어 둔다.
   로그인했거나(대시보드로 보낼 수 있다) 다른 주소 · 소셜 로그인 · 본인확인에서 돌아오는 길이면 아무것도 안 한다(예전처럼 뼈대) */
const 첫조각 = `(function(){try{
var L=location,s=null;try{s=localStorage.getItem('bk.session')}catch(e){}
if(s&&s!=='null'){var l=document.createElement('link');l.rel='preconnect';l.crossOrigin='';l.href=/^test\\.|-git-test-/.test(L.hostname)?'https://omrudsdxlqidknnqyvzz.supabase.co':'https://gmbtsucasfwqskfvugzo.supabase.co';document.head.appendChild(l);return}
if(!/^(#\\/?)?$/.test(L.hash)||/[?&](code|state|error|identity|imp_|tx|transaction)/i.test(L.search))return;
var mo=matchMedia('(max-width: 767px)').matches,a=document.getElementById('app'),b=document.getElementById('boot');
document.body.className=mo?'mo':'pc';a.innerHTML=document.getElementById(mo?'pre-mo':'pre-pc').innerHTML;a.setAttribute('data-pre','');b.style.display='none';
var p=window.__첫={act:'',v:'',끄기:function(){document.removeEventListener('click',f,true)}};
function f(e){var g=e.target.closest&&e.target.closest('[data-go],[data-act]');if(!g)return;e.preventDefault();e.stopPropagation();
if(g.dataset.act){p.act=g.dataset.act;p.v=g.dataset.v||''}else{p.act='';if(g.dataset.go!=='#/'){L.hash=g.dataset.go;b.style.display='flex'}}}
document.addEventListener('click',f,true);
}catch(e){}})()`;
export async function 빌드(html) {
  const 파일 = {};
  let 끝 = html;
  /* CSS */
  const 스타일 = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)];
  for (const m of 스타일) {
    const r = await esbuild.transform(m[1], { loader: 'css', minify: true, charset: 'utf8', legalComments: 'none' });
    끝 = 끝.replace(m[0], () => `<style>${r.code.trim()}</style>`);
  }
  /* 스크립트 - 속성 없는 인라인 스크립트 가운데 가장 큰 것(본 앱) */
  const 스크립트 = [...끝.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  if (!스크립트.length) throw new Error('본 스크립트를 찾지 못했습니다');
  const 본 = 스크립트.reduce((a, b) => (b[1].length > a[1].length ? b : a));
  /* 변경 목록은 맨 앞 하나만 싣고 나머지는 따로 (2026-12-24) */
  const 목록 = 변경목록(html), 지난 = JSON.stringify(목록.slice(1)), 지난이름 = `app/ver.${crypto.createHash('sha256').update(지난).digest('hex').slice(0, 10)}.json`;
  파일[지난이름] = 지난;
  let 본문 = 본[1].replace(/const BK_변경 = \[[\s\S]*?\n\];/, () => `const BK_변경 = ${JSON.stringify(목록.slice(0, 1))};`);
  if (!본문.includes("const BK_변경파일 = '';")) throw new Error('BK_변경파일 자리를 찾지 못했습니다');
  본문 = 본문.replace("const BK_변경파일 = '';", () => `const BK_변경파일 = '/${지난이름}';`);
  const 원목록줄 = /const BK_변경 = \[[\s\S]*?\n\];/.exec(본[1])[0].split('\n').length - 1;
  본문 = 본문.replace(/(const BK_변경 = .*)/, (_, a) => a + '\n'.repeat(원목록줄));   /* 뺀 만큼 빈 줄 - 오류 줄 번호(소스맵)가 원본과 맞게 */
  const r = await esbuild.transform(본문, { loader: 'js', minifyWhitespace: true, minifySyntax: true, minifyIdentifiers: true, charset: 'utf8', legalComments: 'none', target: 'esnext', sourcemap: 'external', sourcefile: '비버노크_프로토타입.js' });
  const 지문 = crypto.createHash('sha256').update(r.code).digest('hex').slice(0, 10);
  const 이름 = `app/bk.${지문}.js`;
  파일[이름] = r.code;
  const 첫 = 첫그림(r.code);
  끝 = 끝.replace(본[0], () => `<template id="pre-mo">${첫.mo}</template><template id="pre-pc">${첫.pc}</template><script>${첫조각}</script>\n<script src="/${이름}"></script>`);
  /* 화면 코드 미리 받기 (2026-11-23 첫 화면 속도) - 스크립트는 본문 맨 끝이라 HTML(압축 68KB)을 다 받은 뒤에야 받기 시작했다.
     머리 맨 앞(글자 설정 바로 뒤 - 머리 안 CSS 290KB 보다 먼저)에 preload 를 두면 HTML 을 받는 동안 함께 받는다(휴대폰 느린 망에서 첫 화면이 그만큼 빨라진다) */
  if (!끝.includes(`rel="preload" href="/${이름}"`)) 끝 = 끝.replace('<meta charset="utf-8">', m => `${m}\n<link rel="preload" href="/${이름}" as="script" fetchpriority="low">`);
  return { html: 끝, 파일, 이름, 지도: r.map };
}

/* 직접 돌리면 index.html · app/ · 원본/ 을 쓴다. 예전 지문 파일은 지금 운영 중인 것 하나만 남긴다(배포 순간에 옛 화면을 연 사람이 받을 수 있게). */
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const 원본 = fs.readFileSync(원본경로, 'utf8');
  const { html, 파일, 이름, 지도 } = await 빌드(원본);
  const 앱 = path.join(저장소, 'app');
  fs.mkdirSync(앱, { recursive: true });
  const 부르는것 = t => (/<script src="\/(app\/bk\.[0-9a-f]+\.js)"><\/script>/.exec(t || '') || [])[1];
  let 운영중 = null;
  try { 운영중 = 부르는것(execFileSync('git', ['show', 'HEAD:index.html'], { cwd: 저장소, encoding: 'utf8', maxBuffer: 64 << 20 })); } catch { /* 첫 커밋 전 */ }
  for (const [p, c] of Object.entries(파일)) fs.writeFileSync(path.join(저장소, p), c);
  fs.writeFileSync(path.join(저장소, 'index.html'), html);
  fs.mkdirSync(path.join(저장소, '원본'), { recursive: true });
  fs.writeFileSync(path.join(저장소, '원본', '비버노크_프로토타입.html'), 원본);
  const 지도곳 = path.resolve(저장소, '..', '빌드지도');
  fs.mkdirSync(지도곳, { recursive: true });
  fs.writeFileSync(path.join(지도곳, path.basename(이름) + '.map'), 지도);
  for (const f of fs.readdirSync(앱)) { const p = `app/${f}`; if (!파일[p] && p !== 운영중) fs.unlinkSync(path.join(앱, f)); }
  /* 변경 목록을 서버에도 (2026-12-03 Slack 어제 요약) - 원본의 BK_변경 최근 40개를 api/_changes.js 로. 서버는 화면 코드를 읽지 못한다 */
  fs.writeFileSync(path.join(저장소, 'api', '_changes.js'), '/* tools/빌드.mjs 가 원본의 BK_변경 에서 만든다 - 손으로 고치지 않는다 */\nexport default ' + JSON.stringify(변경목록(원본).slice(0, 40), null, 1) + ';\n');
  const kb = n => (Buffer.byteLength(n) / 1024).toFixed(0) + 'KB';
  console.log(`빌드 - index.html ${kb(html)} · ${이름} ${kb(파일[이름])} (원본 ${kb(원본)})`);
}
