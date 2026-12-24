/* 2026-12-24 코드리뷰에서 고친 것 - 다시 깨지지 않게 실제로 돌려 본다 */
import * as 길 from './길.mjs';
let ran = 0, fail = 0;
const ok = (c, m) => { ran++; console.log((c ? '  OK  ' : '  X   ') + m); if(!c) fail++; };
const js = 길.js();
const 자르기 = (a, b) => { const i = js.indexOf(a), j = js.indexOf(b, i); if(i < 0 || j < 0) throw new Error('못 찾음: ' + a); return js.slice(i, j); };
process.env.BK_URL = 'https://db.example'; process.env.BK_SECRET_KEY = 'x'.repeat(40); process.env.RESEND_API_KEY = '';
const 답 = (b, s = 200) => new Response(b === null ? null : JSON.stringify(b), { status: s });
const 응 = () => ({ code: 0, body: null, setHeader(){}, status(c){ this.code = c; return this; }, json(b){ this.body = b; return this; } });

/* ── 계약서 충돌 - 자동저장은 끝까지 지문을 보낸다 ── */
{
  const 보낸 = [], CT = { id: 'c1', doc: { form: 'home-lease' }, dh: 'old', dirty: true, rev: 1 }; let 충돌 = true;
  const ctSave = new Function('CT', 'ctPost', 'render', 'toast', 'ctListPut', 'location', 'ct뒷자리지움', 'history', 'S', 자르기('async function ctSave(silent){', '/* ── 문서 그리기') + 'return ctSave;')(
    CT, async b => { 보낸.push(b.dh); return b.dh && 충돌 ? { ok: false, j: { conflict: true } } : { ok: true, j: { id: 'c1', dh: 'new' } }; }, () => {}, () => {}, () => {}, { hash: '' }, () => false, {}, {});
  await ctSave(); await ctSave(true); await ctSave(true);
  ok(보낸.join() === 'old,old,old' && CT.dirty, '손으로 저장하다 충돌한 뒤 자동저장이 돌아도 지문을 보내 동료의 글을 덮지 않는다');
  await ctSave();
  ok(보낸[3] === undefined && CT.dh === 'new' && !CT.dirty, '임시저장을 한 번 더 누르면 그때만 덮는다');
  충돌 = true; await ctSave();
  ok(보낸[4] === 'new', '한 번 덮은 뒤에는 다시 지문을 본다');
  CT.doc = { form: 'home-lease' }; await ctSave();
  ok(보낸[5] === 'new', '다른 계약서를 열면 앞 계약서의 덮어쓰기 확인이 따라오지 않는다');
}

/* ── 오피스텔 85㎡ - 단위 · 쉼표 · 평을 함께 적어도 ── */
{
  const 보수 = new Function('comma', 자르기('const EX_주택매매 =', '/* ══════════ 확인·설명서 hwp 원본 틀') + 'return ex보수;')(String);
  const 율 = a => 보수({ form: 'explain-home', house: '오피스텔', deal: '매매ㆍ교환', ex: { price: 5e8 }, property: { bldArea: a } }).상한;
  ok([101.5, '101.5', '101.5㎡', '약 101.5 ㎡', '1,010㎡'].every(a => 율(a) === 4500000), '85㎡ 초과는 어떻게 적어도 0.9%');
  ok([84.9, '84.9㎡', '85㎡', '85.0㎡(25.7평)', '', undefined].every(a => 율(a) === 2500000), '85㎡ 이하 · 빈 칸은 0.5%');
}

/* ── 운영 - 손댈 것 ── */
{
  const OPS = { sent: { a: 1 } }, 안보낸 = new Function('OPS', 자르기('const 안보낸조건 =', 'function opsSummary') + 'return 안보낸조건;')(OPS);
  const 앞 = new Date(Date.now() + 864e5).toISOString(), 지남 = new Date(Date.now() - 864e5).toISOString();
  ok(!안보낸({ id: 'a', status: 'active', expires_at: 앞 }) && 안보낸({ id: 'b', status: 'active', expires_at: 앞 }) && !안보낸({ id: 'c', status: 'closed', expires_at: 앞 }) && !안보낸({ id: 'd', status: 'active', expires_at: 지남 }), '보낸 것 · 종료 · 만료된 조건은 손댈 것이 아니다');
  ok(!/filter\(r ?=> ?!OPS\.sent/.test(js) && (js.match(/filter\(안보낸조건\)/g) || []).length === 4, '배지 · 브리핑 · 요약 · 목록이 같은 셈을 쓴다');
  const RP = { rows: [{ report_status: 'ok' }, {}], lrows: [{ reports: [{ done: true }] }, { reports: [{ done: true }, { done: false }] }] };
  ok(new Function('RP', 자르기('const 미확인신고 =', 'const RP_ROLE') + 'return 미확인신고();')(RP) === 2, '미확인 신고 = 제안 신고 + 매물 신고, 처리한 것은 빼고');
  const 홈 = 자르기('function opsHomePanel(){', '\nfunction memberPanel');
  ok(/RP\.lrows && !RP\.lbad \? 미확인신고\(\) : null/.test(홈) && /'답 안 한 문의'/.test(홈) && /옴\(IQ\)/.test(홈) && /if\(!IQ\.rows\)\s+iqFetch\(\)/.test(js), '첫 화면은 매물 신고 · 답 안 한 문의까지 세고, 못 받았으면 없다고 하지 않는다');
}

/* ── 제안 - 읽음과 겹친 연결 · 회수 권한 ── */
{
  const { default: 제안 } = await import(길.api('proposal.js'));
  const 번호 = '11111111-2222-4333-8444-555555555555', 직 = '99999999-2222-4333-8444-555555555555'; let 상태 = 'sent', perm = {}, 쓴 = [];
  globalThis.fetch = async (u, o = {}) => { u = decodeURIComponent(String(u)); const m = o.method || 'GET';
    if (u.includes('/auth/v1/user')) return 답({ id: 직, email: 'a@example.com' });
    if (u.includes('bk_proposal')) { if (m === 'PATCH') { 쓴.push(u); return 답([{ id: 번호 }]); } return 답([{ id: 번호, demand_id: 'd1', agent_id: 'a1', status: 상태 }]); }
    if (u.includes('bk_agent')) return /user_id=eq/.test(u) ? 답([]) : 답([{ id: 'a1', status: 'approved', role: 'agent', settings: { staff: [{ i: '0123456789', uid: 직, email: 'a@example.com', name: '직원', role: 'staff', perm }] } }]);
    if (u.includes('bk_demand')) return 답([{ id: 'd1', dongs: [], slots: 5, slots_left: 4, returned: 0 }]);
    return 답([]); };
  const 부르기 = async (method, body) => { const r = 응(); 쓴 = []; await 제안({ method, headers: { authorization: 'Bearer ' + 'y'.repeat(40) }, socket: { remoteAddress: '10.1.1.1' }, query: {}, body }, r); return r; };
  let r = await 부르기('PATCH', { id: 번호, status: 'rejected' });
  ok(r.code === 200 && /status=in\.\(sent,read\)/.test(쓴[0] || ''), `보냄을 읽은 사이 읽음이 돼도 손님의 답을 받는다 (${r.code})`);
  상태 = 'read'; r = await 부르기('PATCH', { id: 번호, status: 'rejected' });
  ok(r.code === 200 && /status=eq\.read/.test(쓴[0] || ''), '읽음에서는 그대로 읽음일 때만 - 회수 · 만료는 여전히 막는다');
  상태 = 'sent'; perm = { propose: false }; r = await 부르기('PATCH', { status: 'withdrawn', id: 번호 });
  ok(r.code === 403 && r.body.need === 'perm' && !쓴.length, `제안 권한이 꺼진 직원은 회수하지 못한다 (${r.code} ${JSON.stringify(r.body)})`);
  perm = {}; r = await 부르기('PATCH', { status: 'withdrawn', id: 번호 });
  ok(r.code === 200 && 쓴.length === 1, `권한이 있는 직원은 사무소 제안을 회수한다 (${r.code})`);
}

/* ── 못 지운 파일 - 끝까지 읽고 덜 실패한 것부터 ── */
{
  const { 남은파일치우기 } = await import(길.api('_forms.js'));
  const 줄 = Array.from({ length: 520 }, (_, i) => ({ id: String(i).padStart(4, '0'), detail: { bucket: i < 30 ? 'bad' : 'bk-files', paths: ['p' + i], ...(i < 30 ? { tries: 2 } : {}) } }));
  const 고침 = [], 순서 = [], 알림 = [];
  globalThis.fetch = async (u, o = {}) => { u = String(u); const m = o.method || 'GET';
    if (m === 'GET') { const 뒤 = (/id=gt\.(\d+)/.exec(u) || [])[1] || ''; return 답(줄.filter(x => x.id > 뒤).slice(0, 500)); }
    if (m === 'DELETE') { 순서.push(u.includes('/bad')); return u.includes('/bad') ? 답({}, 500) : 답([{}]); }
    if (m === 'PATCH') { 고침.push(JSON.parse(o.body)); return 답(null, 204); }
    알림.push(JSON.parse(o.body)); return 답(null, 201); };
  const n = await 남은파일치우기();
  ok(n === 490 && 고침.filter(x => x.done).length === 490, `앞의 30건이 막혀도 뒤의 490건을 지운다 (${n})`);
  ok(순서.indexOf(true) === 490 && 고침.filter(x => x.detail && x.detail.tries === 3 && x.detail.paths).length === 30, '여러 번 실패한 것은 뒤로 미루고 경로와 횟수를 남긴다');
  ok(알림.length === 30 && 알림.every(x => x.kind === 'server-error'), '세 번째 실패는 아침 점검에 나오게 남긴다');
}
{
  const S = await import(길.api('_sys.js')); const 지움 = [];
  await S.임시백업(async (u, o = {}) => { if ((o.method || 'GET') === 'DELETE') 지움.push(String(u)); return 답([]); });
  ok(지움.some(u => /kind=neq\.inquiry/.test(u) && /or=\(kind\.neq\.file-left,done\.is\.true\)/.test(u)), '30일 정리는 아직 못 지운 파일의 경로를 남긴다');
}

/* ── 자격 접수 - 같은 번호는 메일을 다시 보내지 않는다 · 한 시간 열 번까지 ── */
{
  process.env.RESEND_API_KEY = 'k'; process.env.ALERT_TO = 'ops@example.com'; process.env.ALERT_FROM = 'BK <a@example.com>';
  const { default: 가입 } = await import(길.api('agent.js')); let me = { id: 'a1', user_id: 'u-9', role: 'agent', status: 'new' }, 메일 = 0;
  globalThis.fetch = async (u, o = {}) => { u = String(u);
    if (u.includes('/auth/v1/user')) return 답({ id: 'u-9', email: 'a@b.c' });
    if (u.includes('resend')) { 메일++; return 답({ id: 'm' }); }
    if (u.includes('bk_agent')) { if (o.method === 'PATCH') { me = { ...me, ...JSON.parse(o.body) }; return 답(null, 204); } return 답([me]); }
    return 답([]); };
  const 접수 = async no => { const r = 응(); await 가입({ method: 'POST', headers: { authorization: 'Bearer ' + 'y'.repeat(40) }, socket: { remoteAddress: '10.2.2.2' }, body: { elapsed: 9000, website: '', what: 'verify', reg_no: no } }, r); return r.code; };
  await 접수('41450-2019-99999'); const 첫 = 메일; await 접수('41450-2019-99999');
  ok(첫 === 1 && 메일 === 1, `같은 번호를 다시 접수하면 메일은 한 번 (${첫} → ${메일})`);
  const 코드 = []; for (let i = 0; i < 9; i++) 코드.push(await 접수('41450-2019-9998' + i));
  ok(메일 === 3 && 코드.slice(0, 8).every(c => c === 200) && 코드[8] === 429, `번호를 바꿔도 하루 세 통 · 한 시간 열 번까지 (메일 ${메일}, 끝 ${코드[8]})`);
}
console.log(`${ran - fail} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
