/* 시험 환경 (2026-12-05) - 시험 주소에서만 시험 DB 를 쓰고, 운영 주소는 언제나 운영 DB 를 쓴다 */
import * as 길 from './길.mjs';

let ran = 0, fail = 0;
const ok = (c, m) => { ran++; console.log((c ? '  OK  ' : '  X   ') + m); if(!c) fail++; };
const js = 길.js();
const 시작 = js.indexOf('const BK_시험'), 끝 = js.indexOf("if(BK_시험 && typeof document");
ok(시작 > 0 && 끝 > 시작, '원본에 시험 주소 구분 묶음이 있다');
const 몸 = js.slice(시작, js.indexOf('\n', 끝) + 1);
const 운영 = 'https://gmbtsucasfwqskfvugzo.supabase.co';

function 열기(host, 시험URL = '', 시험KEY = ''){
  let 붙음 = null;
  const document = { body: { appendChild: el => { 붙음 = el; } }, getElementById: () => null,
    createElement: () => ({ style: {} }), addEventListener: () => {} };
  const 코드 = 몸.replace(/const SB_TEST_URL = '[^']*';/, `const SB_TEST_URL = '${시험URL}';`).replace(/const SB_TEST_KEY = '[^']*';/, `const SB_TEST_KEY = '${시험KEY}';`);
  const r = new Function('location', 'document', 코드 + '; return { BK_시험, SB_URL, SB_KEY, LIVE_OAUTH };')({ hostname: host }, document);
  return { ...r, 띠: 붙음 };
}

for (const h of ['beaverknock.co.kr', 'www.beaverknock.co.kr', 'beaverknock-git-ai-2611301426-86449-team.vercel.app', 'test.beaverknock.co.kr.evil.com']) {
  const r = 열기(h, 'https://test.supabase.co', 'sb_publishable_test');
  ok(!r.BK_시험 && r.SB_URL === 운영 && /^sb_publishable__KgU/.test(r.SB_KEY) && !r.띠 && r.LIVE_OAUTH.length === 3, `${h} → 운영 DB · 소셜 로그인 그대로 · 띠 없음`);
}
for (const h of ['test.beaverknock.co.kr', 'beaverknock-git-test-plustonic.vercel.app']) {
  const r = 열기(h, 'https://test.supabase.co', 'sb_publishable_test');
  ok(r.BK_시험 && r.SB_URL === 'https://test.supabase.co' && r.SB_KEY === 'sb_publishable_test', `${h} → 시험 DB`);
  ok(r.띠 && /운영과 따로/.test(r.띠.textContent) && r.LIVE_OAUTH.length === 0, `${h} → 시험 띠 · 메일 로그인만`);
  const 빈 = 열기(h);
  ok(빈.SB_URL === 운영 && 빈.띠 && /저장하지 마세요/.test(빈.띠.textContent), `${h} 인데 시험 값이 비면 → 저장하지 말라는 띠`);
}
ok(!/SB_TEST_KEY = 'sb_secret/.test(js), '시험 열쇠 자리에 비밀 열쇠(sb_secret)를 넣지 않았다');
/* 2026-12-10 시험 Supabase(beaverknock-test) 연결 */
ok(/const SB_TEST_URL = 'https:\/\/omrudsdxlqidknnqyvzz\.supabase\.co';/.test(js) && /const SB_TEST_KEY = 'sb_publishable_[A-Za-z0-9_-]+';/.test(js), '시험 Supabase 주소 · 공개 열쇠가 들어 있다(공개 열쇠만)');
{ const v = (await import('node:fs')).readFileSync(new URL('../vercel.json', import.meta.url), 'utf8');
  /* 12-17: 운영 주소에는 시험 Supabase 를 열지 않는다 - 시험 주소(test. · -git-test-)에만 연다 */
  const vj = JSON.parse(v), csp = h => (h.headers.find(x => x.key === 'Content-Security-Policy') || {}).value || '';
  const 시험규칙 = vj.headers.find(h => (h.has || []).some(c => c.type === 'host' && /git-test/.test(c.value)));
  const 운영규칙 = vj.headers.find(h => (h.missing || []).some(c => c.type === 'host' && /git-test/.test(c.value)));
  ok(시험규칙 && /connect-src[^;]*https:\/\/omrudsdxlqidknnqyvzz\.supabase\.co/.test(csp(시험규칙)), '시험 주소의 보안 설정(CSP)은 시험 Supabase 주소로 연결을 허용한다');
  ok(운영규칙 && /connect-src[^;]*https:\/\/gmbtsucasfwqskfvugzo\.supabase\.co/.test(csp(운영규칙)) && !/omrudsdxlqidknnqyvzz/.test(csp(운영규칙)), '운영 보안 설정(CSP)에는 시험 Supabase 주소가 없다');
  ok(vj.headers.filter(h => h.headers.some(x => x.key === 'Content-Security-Policy')).length === 2, 'CSP 는 시험 · 운영 두 규칙에만 있다(겹치지 않게)'); }
{ const r = 열기('beaverknock-git-test-beaver-knock.vercel.app', 'https://omrudsdxlqidknnqyvzz.supabase.co', 'sb_publishable_x');
  ok(r.BK_시험 && r.SB_URL === 'https://omrudsdxlqidknnqyvzz.supabase.co', '실제 시험 미리보기 주소(…-git-test-beaver-knock.vercel.app) → 시험 DB'); }

console.log(`${ran - fail} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
