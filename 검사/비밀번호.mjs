/* 비밀번호 재설정 메일 (2026-12-30) - api/_pwreset.js 를 가짜 서버로 돌려 본다. 실제 메일은 나가지 않는다 */
import * as 길 from './길.mjs';
let ran = 0, fail = 0;
const ok = (c, m) => { ran++; if (!c) fail++; console.log(`  ${c ? 'OK' : 'X '}  ${m}`); };
Object.assign(process.env, { BK_URL: 'https://x.supabase.co', BK_SECRET_KEY: 'k', BK_PUBLIC_KEY: 'p', RESEND_API_KEY: 'r' });
delete process.env.ALERT_SITE; delete process.env.VERCEL_ENV;
const 손님 = 'aaaaaaaa-0000-4000-8000-000000000001', 열쇠 = 'h'.repeat(56);
let 계정 = null, 앞기록 = [], 기록안됨 = false, 메일거절 = false, 검증 = 200, 바꾸기 = [200, {}], 불린 = [];
globalThis.fetch = async (u, o = {}) => { u = String(u); const m = o.method || 'GET', b = o.body ? JSON.parse(o.body) : null; 불린.push({ u, m, b, h: o.headers || {} });
  const R = (x, s = 200) => new Response(JSON.stringify(x), { status: s });
  if (/admin\/users\?/.test(u)) return R({ users: [{ id: 'x', email: 'some-me@x.com' }, ...(계정 ? [{ ...계정, email: 'Me@x.com' }] : [])] });
  if (/generate_link/.test(u)) return R({ ...계정, hashed_token: 열쇠 });
  if (/bk_ops_log/.test(u) && m === 'GET') return 기록안됨 ? R({}, 500) : R(앞기록);
  if (/api\.resend\.com/.test(u)) return 메일거절 ? R({ m: 'no' }, 422) : R({ id: 1 });
  if (/auth\/v1\/verify/.test(u)) return 검증 === 200 ? R({ access_token: 'AT', user: { id: 손님 } }) : R({}, 검증);
  if (/auth\/v1\/user$/.test(u)) return R(바꾸기[1], 바꾸기[0]);
  return R([], 201); };
const { 재설정요청, 재설정저장, 재설정주소, 가입방법 } = await import(길.api('_pwreset.js'));
const { default: my } = await import(길.api('my.js'));
const 응답 = () => { const r = { code: 0, setHeader() { return r; }, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; } }; return r; };
let ip = 0; const req = (body, h = {}) => ({ method: 'POST', body, headers: { 'x-forwarded-for': '10.0.0.' + (++ip), ...h } });
const 요청 = async (email, h) => { 불린 = []; const r = 응답(); await 재설정요청(req({}, h), r, { email }, 0); return r; };
const 메일 = () => 불린.filter(x => /resend/.test(x.u)).map(x => x.b);

/* ── 메일 받기 ── */
const 없음 = await 요청('no@x.com'), 없음메일 = 메일().length;
계정 = { id: 손님, app_metadata: { provider: 'email', providers: ['email'] } };
const 있음 = await 요청('Me@X.com', { host: 'evil.com', 'x-forwarded-host': 'evil.com' });
ok(없음.code === 200 && 없음메일 === 0 && JSON.stringify(없음.body) === JSON.stringify(있음.body), '가입된 주소든 아니든 답이 같다 - 없는 주소에는 메일이 가지 않는다');
ok(메일().length === 1 && 메일()[0].to[0] === 'me@x.com' && 메일()[0].html.includes(`https://beaverknock.co.kr/#/new-pw/${열쇠}`), '메일 링크는 운영 주소 · 열쇠는 # 뒤');
ok(!JSON.stringify(메일()).includes('evil.com'), '요청 머리의 주소는 메일에 쓰지 않는다');
ok(재설정주소({ VERCEL_ENV: 'preview', VERCEL_BRANCH_URL: 't.vercel.app' }) === 'https://t.vercel.app' && 재설정주소({ VERCEL_ENV: 'production', VERCEL_BRANCH_URL: 't.vercel.app' }) === 'https://beaverknock.co.kr', '시험 주소에서는 시험 주소로, 운영은 언제나 운영 주소로');
ok(!불린.some(x => /bk_ops_log/.test(x.u) && x.m === 'POST' && JSON.stringify(x.b).includes(열쇠)) && !JSON.stringify(불린.filter(x => /bk_ops_log/.test(x.u))).includes('me@x.com'), '기록에 열쇠도 메일 주소도 남기지 않는다');
앞기록 = [{}, {}, {}]; await 요청('me@x.com'); ok(!메일().length && !불린.some(x => /generate_link/.test(x.u)), '한 계정에 한 시간 세 통까지 - 넘으면 새 열쇠도 만들지 않아 앞 링크가 살아 있다'); 앞기록 = [];
기록안됨 = true; await 요청('me@x.com'); ok(!메일().length, '몇 통 보냈는지 못 세면 보내지 않는다'); 기록안됨 = false;
메일거절 = true; const 거절 = await 요청('me@x.com');
ok(거절.code === 200 && !불린.some(x => /bk_sys/.test(x.u) && JSON.stringify(x.b).includes(열쇠)), '메일 발송이 실패해도 답은 같고, 링크를 담아 두지 않는다'); 메일거절 = false;
계정 = { id: 손님, app_metadata: { provider: 'kakao', providers: ['kakao'] } }; await 요청('me@x.com');
ok(메일().length === 1 && 메일()[0].html.includes('카카오') && !불린.some(x => /generate_link/.test(x.u)), '카카오로 가입한 분에게는 로그인 방법만 알려 드린다');
ok(가입방법({ app_metadata: { providers: ['email'] }, user_metadata: { naver_id: '1' } }).소셜[0] === '네이버' && 가입방법({ app_metadata: { providers: ['kakao', 'email'] } }).비밀번호, '네이버 계정은 소셜로 · 이메일이 함께 이어진 계정은 비밀번호로');
ok((await 요청('아님')).code === 400 && !불린.length, '주소 모양이 아니면 서버에 묻지 않는다');

/* ── 새 비밀번호 저장 ── */
const 저장 = async (token, password) => { 불린 = []; const r = 응답(); await 재설정저장(req({}), r, { token, password }); return r; };
ok((await 저장(열쇠, '1234567')).code === 400 && !불린.length && (await 저장(열쇠, '가'.repeat(25))).code === 400 && !불린.length, '짧거나 너무 긴 비밀번호는 링크를 쓰기 전에 돌려보낸다');
ok((await 저장('짧은표', '12345678')).body.dead && !불린.length, '열쇠 모양이 아니면 묻지 않는다');
let r = await 저장(열쇠, 'new-pass-1');
const 바꿈 = 불린.find(x => /\/user$/.test(x.u));
ok(r.code === 200 && 바꿈.m === 'PUT' && 바꿈.h.Authorization === 'Bearer AT' && !JSON.stringify(r.body).includes('AT'), '링크 주인의 권한으로 바꾸고, 로그인 열쇠는 화면에 주지 않는다');
ok(불린.some(x => /logout\?scope=global/.test(x.u)), '바꾸면 모든 기기에서 로그아웃');
바꾸기 = [422, { error_code: 'same_password' }]; ok((await 저장(열쇠, 'new-pass-1')).code === 200, '쓰던 비밀번호와 같으면 된 것으로');
바꾸기 = [422, { error_code: 'weak_password' }]; r = await 저장(열쇠, 'password'); ok(r.code === 400 && r.body.dead && !불린.some(x => /scope=global/.test(x.u)), '쉬운 비밀번호로 거절되면 그렇다고 말한다'); 바꾸기 = [200, {}];
검증 = 403; r = await 저장(열쇠, 'new-pass-1'); ok(r.code === 410 && r.body.dead && !불린.some(x => /\/user$/.test(x.u)), '이미 쓴 링크 · 지난 링크로는 바꾸지 못한다'); 검증 = 200;

/* ── 이어지는 자리 ── */
const js = 길.js();
ok(js.includes("if(h==='#/reset-pw' && S.lastRoute !== h && S.lastRoute !== null){ S.resetSent = '';"), '비밀번호 찾기를 다시 열면 입력칸부터');
ok(/띄울\.find\(x => !본\.includes/.test(js), '기간이 겹친 공지는 아직 안 본 것을 고른다');
r = 응답(); await my(req({ what: 'pw-reset-set', token: 'x', password: '12345678' }), r);
ok(r.code === 400 && js.includes("history.replaceState(null, '', location.pathname + '#/new-pw')") && js.includes("location.hash.replace(/^#\\/new-pw\\/.*/, '#/new-pw')"), '로그인 없이 닿고, 열쇠는 주소와 오류 기록에서 지운다');
console.log(`${ran - fail} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
