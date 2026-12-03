/* 오래 쓰지 않은 계정 정리 (2026-12-01) - 1년 미이용 손님 계정에 메일로 알리고 30일 뒤 지운다.
   잘못 지우면 되돌릴 수 없다 - 누가 빠지는지, 못 읽으면 멈추는지를 본다 */
import fs from 'node:fs';
import * as 길 from './길.mjs';
let ran = 0, fail = 0;
const ok = (c, m) => { ran++; if (!c) fail++; console.log(`  ${c ? 'OK' : 'X '}  ${m}`); };
process.env.BK_URL = 'https://x.supabase.co'; process.env.BK_SECRET_KEY = 'k'; process.env.RESEND_API_KEY = 'rk'; process.env.KAKAO_ADMIN_KEY = 'kk';
const id = n => `${String(n).padStart(8, '0')}-0000-0000-0000-000000000000`;
process.env.BK_OPS_USERS = id(90) + ',boss@x.com'; process.env.BK_OPS_SUBS = id(91);
const 날 = 864e5, 지금 = Date.parse('2028-03-01T00:00:00Z');
const 전 = d => new Date(지금 - d * 날).toISOString();
const D = await import('../api/_dormant.js');

/* 계정들 - 번호마다 사정이 다르다 */
const 기본 = () => [
  { id: id(1), email: 'a1@x.com', created_at: 전(900), last_sign_in_at: 전(400), app_metadata: { provider: 'email' } },                                  /* 안내 대상 */
  { id: id(2), email: 'a2@x.com', created_at: 전(900), last_sign_in_at: 전(371), app_metadata: {} },                                                     /* 1년은 넘었지만 여유 7일 안 - 아직 */
  { id: id(3), email: 'a3@x.com', created_at: 전(900), last_sign_in_at: 전(500), app_metadata: { bk_seen: 전(10) } },                                    /* 로그인해 둔 채 쓰는 분 */
  { id: id(4), email: 'a4@x.com', created_at: 전(900), last_sign_in_at: 전(500), app_metadata: { provider: 'kakao', bk_dormant_notice: 전(31) } },       /* 안내 31일 - 지운다 */
  { id: id(5), email: 'a5@x.com', created_at: 전(900), last_sign_in_at: 전(500), app_metadata: { bk_dormant_notice: 전(29) } },                          /* 안내 29일 - 기다린다 */
  { id: id(6), email: 'a6@x.com', created_at: 전(1500), last_sign_in_at: 전(450), app_metadata: { bk_dormant_notice: 전(800) } },                        /* 예전 안내 뒤에 다시 썼다 - 새로 안내 */
  { id: id(7), email: 'agent@x.com', created_at: 전(900), last_sign_in_at: 전(500), app_metadata: {} },                                                  /* 사무소 대표 */
  { id: id(8), email: 'staff@x.com', created_at: 전(900), last_sign_in_at: 전(500), app_metadata: {} },                                                  /* 직원(uid) */
  { id: id(9), email: 'Staff2@x.com', created_at: 전(900), last_sign_in_at: 전(500), app_metadata: {} },                                                 /* 직원(메일로만 등록) */
  { id: id(90), email: 'ops@x.com', created_at: 전(900), last_sign_in_at: 전(500), app_metadata: { bk_dormant_notice: 전(40) } },                        /* 운영자(id) */
  { id: id(92), email: 'boss@x.com', created_at: 전(900), last_sign_in_at: 전(500), app_metadata: {} },                                                  /* 운영자(메일) */
  { id: id(91), email: 'sub@x.com', created_at: 전(900), last_sign_in_at: 전(500), app_metadata: {} },                                                   /* 부운영자 */
  { id: id(10), email: 'a10@x.com', created_at: 전(900), last_sign_in_at: 전(500), app_metadata: { bk_dormant_notice: 전(40) } },                        /* 조건이 살아 있다 */
  { id: id(11), email: null, created_at: 전(900), last_sign_in_at: null, app_metadata: { provider: 'kakao' } },                                          /* 메일 없음 */
  { id: id(12), email: 'a12@x.com', created_at: 전(10), last_sign_in_at: null, app_metadata: {} },                                                       /* 막 가입 */
  { id: id(13), email: 'a13@x.com', created_at: 전(900), last_sign_in_at: 전(500), app_metadata: { bk_dormant_notice: 전(35) } },                        /* 지우기 직전에 다시 읽으니 오늘 다녀갔다 */
  { id: id(14), email: 'a14@x.com', 미확인: true, created_at: 전(900), last_sign_in_at: null, app_metadata: { provider: 'email' } },               /* 메일 확인을 안 마친 가입 */
].map(u => u.email && !u.미확인 ? { email_confirmed_at: 전(899), ...u } : u);   /* 메일 확인을 마친 계정이 기본 */
let 계정, 불린, 막힘, 메일막힘, 보낸;
const 가짜 = async (u, o = {}) => { u = String(u); const m = o.method || 'GET'; 불린.push({ u, m, b: o.body });
  if (막힘 && u.includes(막힘)) return new Response('x', { status: 500 });
  if (/auth\/v1\/admin\/users\?/.test(u)) return new Response(JSON.stringify({ users: /page=1&/.test(u) ? 계정 : [] }));
  if (/auth\/v1\/admin\/users\//.test(u) && m === 'GET') { const 누구 = 계정.find(x => x.id === u.split('/').pop()); if (!누구) return new Response('{}', { status: 404 });
    return new Response(JSON.stringify(누구.id === id(13) ? { ...누구, last_sign_in_at: 전(0.1) } : { ...누구, identities: 누구.id === id(4) ? [{ provider: 'kakao', provider_id: '12345' }] : [] })); }
  if (/auth\/v1\/admin\/users\//.test(u)) return new Response('{}');
  if (/bk_agent\?/.test(u)) return new Response(JSON.stringify([{ user_id: id(7), staff: [{ uid: id(8), email: 'staff@x.com' }, { email: 'staff2@x.com' }] }, { user_id: null, staff: null }]));
  if (/bk_demand\?select=user_id/.test(u)) return new Response(JSON.stringify([{ user_id: id(10) }]));
  if (/kapi\.kakao\.com/.test(u)) return new Response('{}');
  return new Response('[]', { status: 201 }); };
globalThis.fetch = async (u, o = {}) => { u = String(u);
  if (/api\.resend\.com/.test(u)) { if (메일막힘) return new Response('no', { status: 500 }); 보낸 = JSON.parse(o.body); return new Response(JSON.stringify({ data: [] })); }
  return 가짜(u, o); };
const 돌리기 = async () => { 불린 = []; 보낸 = null; return D.휴면정리({ headers: { host: 'beaverknock.co.kr' } }, 지금, 가짜); };
const 지운계정 = () => 불린.filter(x => x.m === 'DELETE' && /auth\/v1\/admin\/users\//.test(x.u)).map(x => x.u.split('/').pop());
const 표시한 = 키 => 불린.filter(x => x.m === 'PUT' && new RegExp(키).test(x.b || '')).map(x => x.u.split('/').pop());

계정 = 기본(); 막힘 = ''; 메일막힘 = false;
let r = await 돌리기();
ok(r.ok && r.삭제 === 1 && 지운계정().join() === id(4), '안내한 지 30일이 지나고 그 뒤로 이용이 없는 손님 계정만 지운다');
ok(['bk_demand', 'bk_consent'].every(t => 불린.some(x => x.m === 'DELETE' && x.u.includes(t + '?user_id=eq.' + id(4)))) && 불린.some(x => x.m === 'DELETE' && /bk_sys_event\?kind=eq\.inquiry/.test(x.u) && x.u.includes(id(4))),
  '지울 때는 회원 탈퇴와 같이 - 조건 · 동의 · 1:1 문의를 지운다');
{ const i계정 = 불린.findIndex(x => x.m === 'DELETE' && /auth\/v1\/admin\/users\//.test(x.u)), i카 = 불린.findIndex(x => /kapi\.kakao\.com\/v1\/user\/unlink/.test(x.u));
  ok(i카 > i계정 && /target_id=12345/.test(불린[i카].b), '카카오로 가입한 계정은 지운 뒤 카카오 연결도 끊는다'); }
ok(Array.isArray(보낸) && 보낸.map(x => x.to[0]).sort().join() === 'a1@x.com,a6@x.com', '안내 메일 - 1년 넘게 이용이 없고 아직 안내하지 않은(또는 안내 뒤 다시 썼던) 손님에게만');
ok(r.안내 === 2 && 표시한('bk_dormant_notice').sort().join() === [id(1), id(6)].join(), '안내 메일이 나간 계정에만 안내 표시를 남긴다');
{ const b = JSON.parse(불린.find(x => x.m === 'PUT' && x.u.endsWith(id(1)) && /bk_dormant_notice/.test(x.b)).b);
  ok(Object.keys(b.app_metadata).join() === 'bk_dormant_notice' && b.app_metadata.bk_dormant_notice === new Date(지금).toISOString(), '표시는 더할 값만 보낸다 - 읽어 둔 옛 값으로 다른 표시를 덮지 않는다(Supabase 가 키 단위로 합친다)');
  const i시도 = 불린.findIndex(x => x.m === 'PUT' && x.u.endsWith(id(1)) && /bk_dormant_try/.test(x.b)), i메일 = 불린.findIndex(x => /api\.resend\.com/.test(x.u));
  ok(i시도 >= 0 && 표시한('bk_dormant_try').sort().join() === [id(1), id(6)].join(), '메일 앞에 보내려던 표시를 남긴다(받는 사람에게만)'); }
ok(/30일 뒤/.test(보낸[0].subject) && /#\/login/.test(JSON.stringify(보낸[0])) && JSON.stringify(보낸[0]).includes('2028-03-31') && /한 번만 로그인/.test(JSON.stringify(보낸[0])), '안내 메일 - 정리 예정일(30일 뒤)과 로그인 단추, 로그인하면 유지된다는 말');
{ const 건드림 = [...지운계정(), ...표시한('bk_')], 메일 = (보낸 || []).map(x => x.to[0]).join();
  ok(![7, 8, 9].some(n => 건드림.includes(id(n))) && !/agent@|staff@|Staff2@/i.test(메일), '파트너 - 사무소 대표 · 직원(메일로만 등록된 직원도)은 건드리지 않는다');
  ok(![90, 91, 92].some(n => 건드림.includes(id(n))) && !/ops@|boss@|sub@/.test(메일), '운영자(id · 메일) · 부운영자는 건드리지 않는다 - 안내 표시가 있어도');
  ok(!건드림.includes(id(10)) && !/a10@/.test(메일), '조건이 살아 있는 계정은 쓰는 중으로 본다');
  ok(!건드림.includes(id(2)) && !건드림.includes(id(3)) && !건드림.includes(id(12)) && !/a2@|a3@|a12@/.test(메일), '1년이 막 지난 계정(여유 7일) · 다녀간 표시가 있는 계정 · 새 계정은 그대로');
  ok(!건드림.includes(id(5)), '안내한 지 30일이 안 된 계정은 기다린다');
  ok(!건드림.includes(id(11)) && r.메일없음 === 2, '메일 주소가 없는 계정은 알릴 길이 없어 지우지 않는다(건수만)');
  ok(!건드림.includes(id(14)) && !/a14@/.test(메일), '메일 확인을 마치지 않은 주소에는 안내하지 않는다(남의 주소일 수 있다) - 지우지도 않는다');
  ok(!지운계정().includes(id(13)) && 불린.some(x => x.m === 'GET' && x.u.endsWith('/admin/users/' + id(13))) && !불린.some(x => x.m === 'DELETE' && x.u.includes(id(13))), '지우기 직전에 다시 읽어 그 사이 다녀갔으면 지우지 않는다(자료도 그대로)'); }
ok(불린.some(x => /bk_sys_event/.test(x.u) && x.m === 'POST' && /"why":"dormant"/.test(x.b || '') && !(x.b || '').includes(id(4))), '지운 기록 - 사유만 남기고 누구인지는 남기지 않는다');
ok(불린.some(x => /bk_sys_event/.test(x.u) && x.m === 'POST' && /안내 2\/2통 · 정리 1건/.test(x.b || '')), '아침 실행 기록에 안내 · 정리 건수가 남는다');

/* 못 읽으면 아무것도 하지 않는다 */
for (const [무엇, 값] of [['auth/v1/admin/users?', 'users'], ['bk_agent?', 'agents'], ['bk_demand?select=user_id', 'demands']]) {
  계정 = 기본(); 막힘 = 무엇; r = await 돌리기();
  ok(r.skipped === 값 && !불린.some(x => x.m === 'DELETE' || x.m === 'PUT') && !보낸, `${값} 을 못 읽으면 지우지도 알리지도 않는다`);
}
막힘 = '';
/* 메일이 안 나가면 표시도 안 남긴다 - 표시만 남으면 안내 없이 지우게 된다 */
계정 = 기본(); 메일막힘 = true; r = await 돌리기(); 메일막힘 = false;
ok(r.안내 === 0 && !표시한('bk_dormant_notice').length, '안내 메일이 나가지 않았으면 안내 표시를 남기지 않는다');
ok(표시한('bk_dormant_try').length === 2, '그래도 보내려던 표시는 남는다 - 다음 날 같은 메일을 또 보내지 않는다');
/* 보내려던 표시가 7일 안이면 건너뛰고, 7일이 지나면 다시 해 본다 */
계정 = [{ id: id(20), email: 'b20@x.com', email_confirmed_at: 전(900), created_at: 전(900), last_sign_in_at: 전(500), app_metadata: { bk_dormant_try: 전(2) } },
  { id: id(21), email: 'b21@x.com', email_confirmed_at: 전(900), created_at: 전(900), last_sign_in_at: 전(500), app_metadata: { bk_dormant_try: 전(8) } }];
r = await 돌리기();
ok((보낸 || []).map(x => x.to[0]).join() === 'b21@x.com', '보내려던 표시가 7일 안이면 건너뛰고, 7일이 지났으면 다시 보낸다');
/* 보내려던 표시를 못 남기면 그 계정에는 메일을 보내지 않는다 */
{ 계정 = 기본(); 불린 = []; 보낸 = null;
  const 막는 = async (u, o = {}) => (o.method === 'PUT' && /a1@|00000001/.test(String(u)) ? new Response('x', { status: 422 }) : 가짜(u, o));
  const x = await D.휴면정리({ headers: { host: 'beaverknock.co.kr' } }, 지금, 막는);
  ok(x.표시못함 === 1 && !(보낸 || []).some(m => m.to[0] === 'a1@x.com') && (보낸 || []).some(m => m.to[0] === 'a6@x.com'), '보내려던 표시를 못 남긴 계정에는 메일을 보내지 않는다(다른 계정은 그대로)'); }
/* 지울 계정이 너무 많으면 멈춘다 */
계정 = Array.from({ length: 51 }, (_, i) => ({ id: id(100 + i), email: `m${i}@x.com`, created_at: 전(900), last_sign_in_at: 전(500), app_metadata: { bk_dormant_notice: 전(40) } }));
r = await 돌리기();
ok(r.멈춤 === 51 && r.삭제 === 0 && !지운계정().length && 불린.some(x => /bk_sys_event/.test(x.u) && /멈춤/.test(x.b || '')), '지울 계정이 50건을 넘으면 하나도 지우지 않고 경고를 남긴다');
계정 = 계정.slice(0, 30); r = await 돌리기();
ok(r.삭제 === 20 && 지운계정().length === 20, '한 번에 20건까지만 지운다');
계정 = Array.from({ length: 30 }, (_, i) => ({ id: id(200 + i), email: `n${i}@x.com`, email_confirmed_at: 전(900), created_at: 전(900), last_sign_in_at: 전(500), app_metadata: {} }));
r = await 돌리기();
ok(r.안내 === 20 && 보낸.length === 20, '하루 안내도 20통까지 - 지우는 수와 같아 30일 뒤 정리가 멈추지 않는다');
/* 아침 실행 시간을 넘기지 않게 */
계정 = 기본(); 불린 = []; r = await D.휴면정리({ headers: {} }, 지금, 가짜, Date.now() - 1);
ok(r.skipped === 'time' && !불린.length, '마감이 지났으면 아무것도 읽지 않고 멈춘다');
{ const S = await import('../api/_sys.js'); let 불림 = 0; const x = await S.조건만료안내({ headers: {} }, 지금, async () => { 불림++; return new Response('[]'); }, Date.now() - 1);
  ok(x.skipped === 'time' && 불림 === 0, '조건 만료 안내도 마감이 지났으면 멈춘다'); }
/* 아무도 없으면 조용히 */
계정 = [{ id: id(1), email: 'a@x.com', created_at: 전(100), last_sign_in_at: 전(5), app_metadata: {} }]; r = await 돌리기();
ok(r.ok && r.안내 === 0 && r.삭제 === 0 && 불린.length === 1, '대상이 없으면 계정 목록만 읽고 끝낸다(기록도 남기지 않는다)');

/* 다녀간 표시 */
{ const u = { id: id(1), app_metadata: { provider: 'kakao', providers: ['kakao'] } };
  불린 = []; let x = await D.다녀감(u, 지금, 가짜);
  const b = 불린[0] && JSON.parse(불린[0].b);
  ok(x === true && 불린.length === 1 && 불린[0].m === 'PUT' && b.app_metadata.bk_seen === new Date(지금).toISOString() && Object.keys(b.app_metadata).join() === 'bk_seen', '다녀간 표시 - 표시가 없으면 남긴다(그 값만 보낸다)');
  불린 = []; x = await D.다녀감(u, Date.parse('2026-12-05T00:00:00Z'), 가짜);
  ok(x === false && !불린.length && D.다녀감부터 === Date.parse('2026-12-07T15:00:00Z'), '다녀간 표시 - 처리방침 적용일(12월 8일) 전에는 남기지 않는다');
  불린 = []; x = await D.다녀감({ id: id(1), app_metadata: { bk_seen: 전(6) } }, 지금, 가짜);
  ok(x === false && !불린.length, '다녀간 표시 - 7일 안에 남겼으면 다시 쓰지 않는다');
  불린 = []; x = await D.다녀감({ id: id(1), app_metadata: { bk_seen: 전(8) } }, 지금, 가짜);
  ok(x === true && 불린.length === 1, '다녀간 표시 - 7일이 지나면 새로 남긴다');
  막힘 = 'admin/users/'; x = await D.다녀감(u, 지금, 가짜); 막힘 = '';
  ok(x === false && (await D.다녀감(null, 지금, 가짜)) === false && (await D.다녀감({ id: 'x' }, 지금, 가짜)) === false, '다녀간 표시 - 못 남겨도 · 이상한 값이어도 던지지 않는다'); }
ok(D.마지막이용({ created_at: 전(900), last_sign_in_at: 전(500), app_metadata: { bk_seen: 전(3) } }) === 지금 - 3 * 날 && D.마지막이용({ created_at: 전(900) }) === 지금 - 900 * 날 && D.마지막이용({}) === 0, '마지막 이용 = 마지막 로그인 · 가입일 · 다녀간 표시 중 가장 늦은 것');

/* 붙은 자리 */
const 읽 = f => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
const 피 = 읽('../api/feed.js'), 내 = 읽('../api/my.js'), 사 = 읽('../api/agent-status.js'), 방침 = 읽('../privacy.html'), js = 길.js();
{ const i알림 = 피.indexOf('await reportDueCron(req, 담기);'), i만료 = 피.indexOf('조건만료안내(req, Date.now(), fetch, 마감)'), i정리 = 피.indexOf('휴면정리(req, Date.now(), fetch, 마감)');
  ok(i알림 > 0 && i알림 < i만료 && i만료 < i정리 && 피.includes('return res.status(담기.code).json(담기.body);') && 피.includes('const 마감 = 시작 + 50e3;')
    && /if \(secret && sameSecret\(req\.headers\.authorization, `Bearer \$\{secret\}`\)\) \{\s+const 마감/.test(피), '아침 실행 - 계약 일정 알림을 먼저, 얹은 작업은 열쇠가 맞을 때만 50초 안에서'); }
ok(js.includes('<div class="chips one" role="radiogroup" aria-label="${esc(m.고르기말'), '탈퇴 사유 단추 - 화살표 키로 옮겨 다니는 칩 묶음');
ok(/쿠키\(res, j\.refresh_token\);\s+\/\*[^\n]*\*\/\s+if \(j\.user\) await \(await import\('\.\/_dormant\.js'\)\)\.다녀감\(j\.user\)\.catch/.test(내), '로그인 열쇠를 새로 받을 때 다녀간 표시를 남긴다');
ok(사.includes("import { 계정지우기 } from './_dormant.js'") && !사.includes('async function 계정지우기'), '사무소 탈퇴 처리와 같은 지우기를 쓴다(한 곳에만 있다)');
ok(방침.includes('오래 쓰지 않은 계정') && /1년 넘게<\/b> 이용/.test(방침) && /<b>30일<\/b> 안에 로그인/.test(방침) && 방침.includes('마지막 로그인 · 이용 시각') && 방침.includes('오래 쓰지 않은 계정 정리)'), '처리방침 - 기간(1년 · 30일) · 빠지는 계정 · 받는 항목 · 개정 표시');
ok(js.includes("id:'2026-12-01-privacy2'") && js.includes('1년 넘게 이용이 없는 손님 계정은') && js.includes("d.why === 'dormant'"), '화면 - 공지사항에 알리고, 운영 화면 탈퇴 줄에 자동 정리라고 보인다');
console.log(`${ran - fail} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
