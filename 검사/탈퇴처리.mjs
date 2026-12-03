/* 사무소 탈퇴 처리 (2026-12-01) - 운영 화면 '지우기'가 딸린 파일을 치우고, 켰을 때만 로그인 계정까지 지운다.
   1:1 문의는 30일 정리에서 빠지고, 자료 내려받기는 대표만 · 상한 없이 */
import fs from 'node:fs';
import * as 길 from './길.mjs';
let ran = 0, fail = 0;
const ok = (c, m) => { ran++; if (!c) fail++; console.log(`  ${c ? 'OK' : 'X '}  ${m}`); };
process.env.BK_URL = 'https://x.supabase.co'; process.env.BK_SECRET_KEY = 'k'; process.env.BK_OPS_PASS = 'p'; process.env.KAKAO_ADMIN_KEY = 'kk';
const 운영 = 'aaaaaaaa-0000-0000-0000-000000000001', 부 = 'bbbbbbbb-0000-0000-0000-000000000002';
process.env.BK_OPS_USERS = 운영; process.env.BK_OPS_SUBS = 부;
const 사무소 = '11111111-1111-1111-1111-111111111111', 계약 = '22222222-2222-2222-2222-222222222222', 손님 = 'cccccccc-0000-0000-0000-000000000003';
let 불린 = [], 사무소계정 = 손님, 손님모드 = false;
globalThis.fetch = async (u, o = {}) => { u = String(u); const m = o.method || 'GET'; 불린.push({ u, m, b: o.body });
  if (/auth\/v1\/user$/.test(u)) { const tok = String((o.headers || {}).Authorization || ''); return new Response(JSON.stringify(/t3$/.test(tok) ? { id: 손님, email: 'guest@x.com', app_metadata: { provider: 'kakao' } } : { id: /t2$/.test(tok) ? 부 : 운영, email: 'boss@x.com' })); }
  if (/auth\/v1\/admin\/users\//.test(u) && m === 'GET') { const id = u.split('/').pop(); return new Response(JSON.stringify({ id, email: id === 운영 ? 'boss@x.com' : 'office@x.com', identities: [{ provider: 'kakao', provider_id: '987654321' }] })); }
  if (/auth\/v1\/admin\/users\//.test(u)) return new Response('{}');
  if (/kapi\.kakao\.com/.test(u)) return new Response('{"id":987654321}');
  if (/object\/list\/bk-files/.test(u)) { const p = JSON.parse(o.body).prefix; return new Response(JSON.stringify(/^ext\//.test(p) ? [{ name: 'e1.pdf', id: 'x' }] : /^staffcert\//.test(p) ? [{ name: '0.jpg', id: 'y' }, { name: '폴더' }] : [])); }
  if (/object\/list\/bk-forms/.test(u)) return new Response(JSON.stringify([{ name: 'f1.hwp', id: 'z' }]));
  if (/storage\/v1\/object\//.test(u) && m === 'DELETE') return new Response(JSON.stringify(JSON.parse(o.body).prefixes.map(n => ({ name: n }))));
  if (/bk_contract_msg\?/.test(u)) return new Response(JSON.stringify([{ contract_id: 계약, file: { id: 'm1abc', ext: 'pdf' } }, { contract_id: 계약, file: { gone: true } }, { contract_id: 계약, file: { id: '../x', ext: 'pdf' } }]));
  if (/bk_contract\?select=agent_id/.test(u)) return new Response(JSON.stringify([{ agent_id: 사무소 }, { agent_id: 사무소 }]));
  if (/bk_contract\?/.test(u)) return new Response(JSON.stringify([{ id: 계약, agent_id: 사무소, fpics: [{ i: 'abcdefgh12', at: '2026-11-01' }] }]));
  if (/bk_listing\?select=agent_id/.test(u)) return new Response(JSON.stringify([{ agent_id: 사무소 }]));
  if (/bk_listing\?/.test(u)) return new Response(JSON.stringify([{ pics: ['listing/a/1.jpg', 'https://밖/x.jpg'] }]));
  if (/bk_proposal\?/.test(u)) return new Response(JSON.stringify([{ agent_id: 사무소 }, { agent_id: 사무소 }, { agent_id: 사무소 }]));
  if (/bk_agent\?/.test(u) && m === 'GET' && 손님모드) return new Response('[]');
  if (/bk_agent\?/.test(u) && m === 'GET') return new Response(JSON.stringify([{ id: 사무소, name: '김대표', office: '하남부동산', role: 'agent', status: 'approved', user_id: 사무소계정 }]));
  if (/bk_agent\?/.test(u) && m === 'DELETE') return new Response(JSON.stringify([{ id: 사무소 }]));
  if (/bk_ops_log/.test(u)) return new Response('[]', { status: 201 });
  return new Response('[]'); };
const { default: agentStatus } = await import('../api/agent-status.js');
const 응답 = () => { const r = { code: 0, body: null }; r.status = c => (r.code = c, r); r.json = b => (r.body = b, r); r.setHeader = () => r; return r; };
const 부르기 = async (who, body) => { const res = 응답(); await agentStatus({ method: 'POST', headers: { authorization: 'Bearer ' + 'x'.repeat(30) + who }, body }, res); return res; };
const 지운파일 = () => 불린.filter(x => x.m === 'DELETE' && /storage\/v1\/object\//.test(x.u)).flatMap(x => JSON.parse(x.b).prefixes);

let r = await 부르기('t1', { ids: [사무소], op: 'preview' });
ok(r.code === 200 && r.body.rows[0].contracts === 2 && r.body.rows[0].proposals === 3 && r.body.rows[0].listings === 1 && r.body.rows[0].login === true, '지우기 전 확인 - 제안 · 매물에 더해 계약서 건수와 로그인 계정이 있는지 알려 준다');
ok(!불린.some(x => x.m === 'DELETE'), '확인만으로는 아무것도 지우지 않는다');

불린 = []; r = await 부르기('t1', { ids: [사무소], op: 'delete' });
let 파일 = 지운파일();
ok(r.code === 200 && r.body.count === 1 && !('accounts' in r.body), '지우기 - 줄을 지우고 건수를 돌려준다');
ok(파일.includes(`keep/${사무소}/${계약}.json`) && 파일.includes(`field/${사무소}/${계약}/abcdefgh12.jpg`) && 파일.includes(`room/${계약}/m1abc.pdf`) && 파일.includes('listing/a/1.jpg'), '딸린 파일 - 확정본 보관본 · 현장 사진 · 대화방 파일 · 매물 사진을 치운다');
ok(파일.includes(`ext/${사무소}/e1.pdf`) && 파일.includes(`staffcert/${사무소}/0.jpg`) && 파일.includes(`${사무소}/f1.hwp`), '딸린 파일 - 다른 사무소 계약서 · 직원 자격증 · 사무소 서식도 치운다');
ok(!파일.some(p => /\.\.|밖|폴더/.test(p)), '이상한 경로 · 바깥 주소 · 이미 지운 파일은 건드리지 않는다');
ok(!불린.some(x => /auth\/v1\/admin\/users/.test(x.u)) && !불린.some(x => /kapi\.kakao/.test(x.u)) && !불린.some(x => x.m === 'DELETE' && /bk_demand|bk_consent|bk_sys_event/.test(x.u)), '탈퇴 처리를 켜지 않으면 로그인 계정 · 손님 자료는 건드리지 않는다');
{ const 순서 = 불린.map((x, i) => [x, i]); const 줄 = 순서.find(([x]) => x.m === 'DELETE' && /bk_agent\?/.test(x.u))[1], 모음 = 순서.find(([x]) => /bk_contract\?select=id/.test(x.u))[1], 치움 = 순서.find(([x]) => x.m === 'DELETE' && /storage/.test(x.u))[1];
  ok(모음 < 줄 && 줄 < 치움, '순서 - 파일 목록을 먼저 모으고, 줄을 지운 뒤에 파일을 치운다(줄을 못 지우면 파일도 그대로)'); }
ok(불린.some(x => /bk_ops_log/.test(x.u) && /agent-delete/.test(x.b) && /계약서 2/.test(x.b)), '무엇을 지웠는지 열람 기록에 남긴다');

불린 = []; r = await 부르기('t1', { ids: [사무소], op: 'delete', withdraw: true });
ok(r.code === 200 && r.body.accounts.join() === 'gone', '탈퇴 처리 - 로그인 계정까지 지우고 결과를 돌려준다');
ok(불린.some(x => x.m === 'DELETE' && x.u.endsWith('/auth/v1/admin/users/' + 손님)) && ['bk_demand', 'bk_consent'].every(t => 불린.some(x => x.m === 'DELETE' && x.u.includes(t + '?user_id=eq.' + 손님)))
  && 불린.some(x => x.m === 'DELETE' && /bk_sys_event\?kind=eq\.inquiry/.test(x.u) && x.u.includes(손님)), '그 계정의 조건 · 동의 · 1:1 문의와 로그인 계정을 지운다');
{ const i계정 = 불린.findIndex(x => x.m === 'DELETE' && /auth\/v1\/admin\/users/.test(x.u)), i카 = 불린.findIndex(x => /kapi\.kakao\.com\/v1\/user\/unlink/.test(x.u));
  ok(i카 > i계정 && /target_id=987654321/.test(불린[i카].b), '카카오 연결은 계정을 지운 뒤에 끊는다'); }
ok(불린.some(x => /bk_ops_log/.test(x.u) && /agent-withdraw/.test(x.b)), '탈퇴 처리는 열람 기록에 따로 남는다');

사무소계정 = 운영; 불린 = []; r = await 부르기('t1', { ids: [사무소], op: 'delete', withdraw: true });
ok(r.body.accounts.join() === 'ops' && !불린.some(x => x.m === 'DELETE' && /auth\/v1\/admin\/users/.test(x.u)), '운영자 계정은 탈퇴 처리로도 지우지 않는다');
ok((await 부르기('t2', { ids: [사무소], op: 'delete', withdraw: true })).code === 403, '부운영자는 탈퇴 처리를 할 수 없다');

/* 손님 탈퇴(api/my.js) - 로그인 확인이 돌려주는 값에는 카카오 번호가 없다. 계정 원본을 따로 읽어 끊어야 한다 */
{ const { default: my } = await import('../api/my.js');
  const 내부르기 = async body => { const res = 응답(); await my({ method: 'POST', headers: { authorization: 'Bearer ' + 'x'.repeat(30) + 't3' }, body }, res); return res; };
  손님모드 = true; 불린 = []; r = await 내부르기({ what: 'withdraw', confirm: true });
  const i읽 = 불린.findIndex(x => x.m === 'GET' && x.u.endsWith('/auth/v1/admin/users/' + 손님)), i지 = 불린.findIndex(x => x.m === 'DELETE' && x.u.endsWith('/auth/v1/admin/users/' + 손님)), i카 = 불린.findIndex(x => /kapi\.kakao\.com\/v1\/user\/unlink/.test(x.u));
  ok(r.code === 200 && r.body.ok && i읽 >= 0 && i읽 < i지 && i지 < i카 && /target_id=987654321/.test(불린[i카].b), '손님 탈퇴 - 지우기 전에 계정 원본에서 카카오 번호를 읽고, 계정을 지운 뒤 카카오 연결을 끊는다');
  ok(['bk_demand', 'bk_consent', 'bk_sys_event'].every(t => 불린.some(x => x.m === 'DELETE' && x.u.includes(t) && x.u.includes(손님))), '손님 탈퇴 - 조건 · 동의 · 1:1 문의를 지운다');
  불린 = []; r = await 내부르기({ what: 'withdraw', confirm: true, why: 'few' });
  { const 줄 = 불린.find(x => x.m === 'POST' && /bk_sys_event/.test(x.u) && /withdraw/.test(x.b || ''));
    ok(r.code === 200 && 줄 && /"why":"few"/.test(줄.b) && !줄.b.includes(손님), '손님 탈퇴 - 고른 사유를 남기고, 누구인지는 함께 남기지 않는다'); }
  불린 = []; r = await 내부르기({ what: 'withdraw', confirm: true, why: '<b>아무 글</b>' });
  ok(r.code === 200 && !불린.some(x => /bk_sys_event/.test(x.u) && /why/.test(x.b || '')), '손님 탈퇴 - 정해진 사유가 아니면 남기지 않는다');
  process.env.BK_OPS_USERS = 운영 + ',' + 손님; 불린 = []; r = await 내부르기({ what: 'withdraw', confirm: true });
  ok(r.code === 409 && !불린.some(x => x.m === 'DELETE'), '운영자 계정은 마이페이지 탈퇴로 지워지지 않는다');
  process.env.BK_OPS_USERS = 운영;
  손님모드 = false; 불린 = []; r = await 내부르기({ what: 'withdraw', confirm: true });
  ok(r.code === 409 && !불린.some(x => x.m === 'DELETE'), '파트너 계정은 이 길로 지워지지 않는다(409) - 아무것도 지우지 않는다'); }

const 읽 = f => fs.readFileSync(new URL('../api/' + f, import.meta.url), 'utf8');
const 시 = 읽('_sys.js'), 계 = 읽('_contract.js'), 피 = 읽('feed.js'), 내 = 읽('my.js');
ok(시.includes('&kind=neq.inquiry`') && 시.includes('180 * 864e5).toISOString()}&kind=eq.inquiry`'), '시스템 기록 30일 정리에서 1:1 문의는 빼고, 문의는 180일 뒤에 지운다');
ok(/b\.all === true\) \{\s*if \(agent\.staff\) return res\.status\(403\)/.test(계) && 계.includes('&limit=1000&offset=${off}'), '계약서 자료 내려받기 - 대표만 · 1,000건씩 끝까지');
ok(/if \(모두\) \{\s*if \(agent\.staff\) return res\.status\(403\)/.test(피) && !/모두\) \{[\s\S]{0,700}neq\.closed/.test(피), '매물장부 자료 내려받기 - 대표만 · 거래가 끝난 물건도');
ok(내.indexOf("/auth/v1/admin/users/${encodeURIComponent(user.id)}") < 내.indexOf('kapi.kakao.com/v1/user/unlink') && 내.includes("카카오 === 'fail' || 카카오 === 'nokey' ? 'warn'"), '손님 탈퇴 - 계정을 지운 뒤 카카오 연결을 끊고, 못 끊으면 경고로 남긴다');
/* 조건 만료 7일 전 안내 · 공지사항 (2026-12-01) */
{ const S = await import('../api/_sys.js'); const 지금 = Date.parse('2026-12-01T00:00:00Z'); let 물음 = '', 보낸 = null;
  const 가짜 = async (u, o = {}) => { u = String(u); if (/bk_demand\?/.test(u)) { 물음 = decodeURIComponent(u); return new Response(JSON.stringify([
      { id: 'd1', user_id: 손님, dongs: ['하남시 미사동', '하남시 망월동'], expires_at: '2026-12-07T12:00:00Z' }, { id: 'd2', user_id: 손님, dongs: [], expires_at: '2026-12-07T20:00:00Z' }, { id: 'd3', user_id: 'x', dongs: [], expires_at: '2026-12-07T20:00:00Z' }])); }
    return new Response('[]'); };
  const 원래 = globalThis.fetch; process.env.RESEND_API_KEY = 'rk';
  globalThis.fetch = async (u, o = {}) => { u = String(u); if (/api\.resend\.com/.test(u)) { 보낸 = JSON.parse(o.body); return new Response(JSON.stringify({ data: [{ id: 'm1' }] })); }
    if (/auth\/v1\/admin\/users\//.test(u)) return new Response(JSON.stringify({ id: 손님, email: 'guest@x.com' })); return 원래(u, o); };
  const x = await S.조건만료안내({ headers: { host: 'beaverknock.co.kr' } }, 지금, 가짜);
  globalThis.fetch = 원래;
  ok(물음.includes('status=eq.active') && 물음.includes('expires_at=gte.2026-12-07T00:00:00.000Z') && 물음.includes('expires_at=lt.2026-12-08T00:00:00.000Z') && 물음.includes('user_id=not.is.null'), '조건 만료 안내 - 6일 뒤부터 7일 뒤 사이에 끝나는, 살아 있는 조건만 고른다(조건마다 한 번)');
  ok(x.sent === 1 && Array.isArray(보낸) && 보낸.length === 1 && JSON.stringify(보낸[0]).includes('guest@x.com') && /7일 뒤/.test(보낸[0].subject) && /#\/my/.test(JSON.stringify(보낸[0])), '한 사람에게는 조건이 여럿이어도 한 통 - 내 조건으로 가는 연장 단추');
  ok(/if \(secret && sameSecret\(req\.headers\.authorization, `Bearer \$\{secret\}`\)\) \{\s+const 마감 = 시작 \+ 50e3;[\s\S]{0,200}조건만료안내\(req, Date\.now\(\), fetch, 마감\)/.test(피), '아침 예약 실행에서만, 열쇠가 맞을 때만 부른다'); }
const js = 길.js();
ok(js.includes("V['#/notice']") && js.includes("'#/faq', '#/notice', '#/partner'") && js.includes('data-go="#/notice"') && js.includes("!세션있음()) return;") && js.includes("n.id + '|' + S.user.id"), '공지사항 - 동의 전에도 열리고, 바닥글에서 가며, 로그인한 계정마다 한 번만 띄운다');
ok(내.includes('name: 이름 })') && 시.includes('export async function 문의넣기(user, { topic, text, role, office, name })') && !시.includes('user.user_metadata'), '1:1 문의 - 보낸 분 이름은 계정 원본 · 사무소에서 읽어 넘긴다(로그인 확인 값에는 이름이 없다)');
ok(/for \(let off = 0; off < 20000; off \+= 1000\)/.test(fs.readFileSync(new URL('../api/agent-status.js', import.meta.url), 'utf8')), '사무소 탈퇴 처리 - 딸린 파일 목록을 1,000줄씩 끝까지 읽는다');
ok(js.includes("op:'delete', withdraw: !!m.wd") && js.includes('data-act="ag-del-wd"') && js.includes("what:'contracts', all:true") && js.includes("what:'listings', all:true"), '화면 - 탈퇴 처리 체크 · 자료 내려받기는 모두 받는 요청을 쓴다');
ok(js.includes("...(S.agent && S.agent.staff ? [] : [['data','자료 내려받기']])") && js.includes("인사 === 'wd' ? '탈퇴를 마쳤습니다"), '화면 - 자료 내려받기 탭은 대표만 · 탈퇴 뒤 인사말');
console.log(`${ran - fail} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
