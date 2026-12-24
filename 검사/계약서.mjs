/* 중개사 계약서 (2026-10-29).
   ── 왜 있나 ──
   ① 주민등록번호는 어디에도 저장되면 안 된다. 화면이 칸을 안 만들어도, 특약 글 속에 적거나
      바로 찔러 넣는 길이 있다 - 서버가 모양을 보고 거절해야 한다.
   ② 확정본은 고치지도 지우지도 못한다. 서버는 '작성 중' 인 것만 고치고, 지문은 서버가 DB 의 doc 으로 낸다.
   ③ 문서는 조항을 빼면 번호가 당겨진다. 다른 조항을 가리키는 말이 엉뚱한 번호를 가리키면 안 된다.
   ④ 금액은 숫자와 한글이 같은 말을 해야 한다. 잔금은 보증금에서 계약금·중도금을 뺀 값이다. */
import fs from 'node:fs';
import * as 길 from './길.mjs';

let ran = 0, fail = 0;
const ok = (c, m) => { ran++; console.log((c ? '  OK  ' : '  X   ') + m); if(!c) fail++; };

const C = await import(길.api('_contract.js'));
const html = 길.html(), js = 길.js(), css = 길.css();

/* ── ① 저장 전 확인 ── */
{
  const 문서 = (o = {}) => ({ schema: 'bk-contract/1', form: 'home-lease', property: { road: '경기도 하남시 미사강변대로 220' }, specials: [], ...o });
  ok(C.docCheck('home-lease', 문서()) === null, '바른 계약서는 통과한다');
  ok(/양식/.test(C.docCheck('car-lease', 문서({ form: 'car-lease' })) || ''), '모르는 양식은 거절한다');
  ok(/형식/.test(C.docCheck('home-lease', 문서({ schema: 'bk-contract/0' })) || ''), '스키마 판이 다르면 거절한다(새로고침 안내)');
  ok(/맞지 않/.test(C.docCheck('home-lease', 문서({ form: 'shop-lease' })) || ''), 'form 과 doc.form 이 다르면 거절한다');
  ok(/주민등록번호/.test(C.docCheck('home-lease', 문서({ parties: { lessor: { name: '홍길동 900101-1234567' } } })) || ''), '주민번호(하이픈)를 거절한다');
  ok(/주민등록번호/.test(C.docCheck('home-lease', 문서({ specials: ['임차인 9001011234567 은 …'] })) || ''), '특약 글 속의 주민번호(붙여 쓴 것)도 거절한다');
  ok(/주민등록번호/.test(C.docCheck('home-lease', 문서({ x: { y: ['외국인 900101 - 5234567'] } })) || ''), '깊은 곳·공백 섞인 외국인등록번호도 거절한다');
  ok(C.docCheck('home-lease', 문서({ parties: { lessor: { phone: '010-1234-5678' } }, deal: { deposit: 150000000 } })) === null,
     '전화번호·금액은 주민번호로 잘못 잡지 않는다');
  ok(C.docCheck('home-lease', 문서({ specials: ['생년월일 900101 확인'] })) === null, '생년월일 6자리만은 막지 않는다');
  /* 2026-10-29 리뷰: 다른 구분자·전각 숫자·숫자 값·키로 넣으면 빠져나갔다 */
  const 막힘 = o => /주민등록번호/.test(C.docCheck('home-lease', 문서(o)) || '');
  ok(막힘({ specials: ['900101.1234567'] }) && 막힘({ specials: ['900101-1 234567'] }) && 막힘({ specials: ['９００１０１－１２３４５６７'] })
     && 막힘({ specials: ['900101—2345678'] }) && 막힘({ n: 9001011234567 }) && 막힘({ x: { '9001011234567': 1 } }),
     '점·공백 쪼개기·전각 숫자·em dash·숫자 값·키로 넣은 주민번호도 거절한다');
  ok(C.docCheck('home-lease', 문서({ specials: ['연락처 010-1234-5678, 010-9876-5432', '보증금 1,500,000 / 2,000,000 원', '2026-10-29 14:30 잔금',
       '임대인 연락처 010-1234-5678, 25일까지', '010-2345-6789\n12. 잔금은', '01012345678 / 25'] })) === null
     && C.docCheck('home-lease', 문서({ specials: ['9913011234567'] })) === null,
     '전화번호 둘 · 금액 나열 · 날짜시각 · 13월 같은 말 안 되는 생년월일은 잡지 않는다');
  ok(/너무 깁/.test(C.docCheck('home-lease', 문서({ specials: ['가'.repeat(30000)] })) || ''), '64KB 를 넘으면 거절한다');
  ok(C.지문({ a: 1, b: { c: [1, 2], d: '가' } }) === C.지문({ b: { d: '가', c: [1, 2] }, a: 1 }) && /^[0-9a-f]{64}$/.test(C.지문({})),
     '지문은 키 순서와 상관없이 같다 (SHA-256)');
}

/* ── ② 서버 갈래를 실제로 돌린다 (DB 는 가로챈다) ── */
{
  const 응답 = () => { const r = { code: 0, body: null }; r.status = c => (r.code = c, r); r.json = b => (r.body = b, r); return r; };
  let 불린 = [];
  let 답 = () => new Response('[]', { status: 200 });
  globalThis.fetch = async (u, o = {}) => { 불린.push({ u: String(u), m: o.method || 'GET', b: o.body }); return 답(u, o); };
  process.env.BK_URL = 'https://x.supabase.co'; process.env.BK_SECRET_KEY = 'k';
  const agent = { id: '11111111-1111-1111-1111-111111111111', role: 'agent' };
  const user = { id: '22222222-2222-2222-2222-222222222222' };
  const doc = { schema: 'bk-contract/1', form: 'home-lease', property: { road: '하남시' }, specials: [] };
  const 돌려 = async (b, a = agent) => { const res = 응답(); 불린 = []; const 처리 = await C.contractRoute({}, res, a, user, b); return { 처리, res }; };

  ok((await 돌려({ what: 'mine' })).처리 === false, "계약서가 아닌 요청은 건드리지 않고 넘긴다");
  ok((await 돌려({ what: 'contracts' }, { ...agent, role: 'owner' })).res.code === 403, '소유자·시행사는 쓸 수 없다(403)');
  ok((await 돌려({ what: 'contracts' }, { ...agent, status: 'new' })).res.code === 200, '승인 전 중개사도 쓴다');

  답 = () => new Response(JSON.stringify([{ id: '33333333-3333-3333-3333-333333333333', updated_at: 't' }]), { status: 201 });
  let { res } = await 돌려({ what: 'contract-save', form: 'home-lease', doc });
  ok(res.code === 200 && 불린[0].m === 'POST' && JSON.parse(불린[0].b).agent_id === agent.id && JSON.parse(불린[0].b).agent_user === user.id,
     '새 계약서는 내 agent_id 로 넣는다');
  ({ res } = await 돌려({ what: 'contract-save', form: 'home-lease', doc: { ...doc, specials: ['900101-1234567'] } }));
  ok(res.code === 400 && 불린.length === 0, '주민번호가 있으면 DB 에 닿기 전에 거절한다');

  ({ res } = await 돌려({ what: 'contract-save', id: '33333333-3333-3333-3333-333333333333', form: 'home-lease', doc }));
  ok(불린[0].m === 'PATCH' && /agent_id=eq\.1111/.test(불린[0].u) && /status=eq\.draft/.test(불린[0].u), '고칠 때는 내 것·작성 중인 것만 고친다');
  답 = () => new Response('[]', { status: 200 });
  ({ res } = await 돌려({ what: 'contract-save', id: '33333333-3333-3333-3333-333333333333', form: 'home-lease', doc }));
  ok(res.code === 409, '확정본(0행)이면 409 - 새 판을 만들라고 한다');

  /* 두 곳에서 고칠 때 (2026-12-23) - 화면이 본 내용과 DB 내용이 다르면 덮지 않는다 */
  답 = (u, o) => (o.method || 'GET') === 'GET' ? new Response(JSON.stringify([{ doc, updated_at: 't0' }]), { status: 200 }) : new Response(JSON.stringify([{ id: '33333333-3333-3333-3333-333333333333', updated_at: 't', doc }]), { status: 200 });
  ({ res } = await 돌려({ what: 'contract-save', id: '33333333-3333-3333-3333-333333333333', form: 'home-lease', doc, dh: '0'.repeat(24) }));
  ok(res.code === 409 && res.body.conflict === true && !불린.some(x => x.m === 'PATCH'), '다른 곳에서 먼저 고쳤으면 409 conflict - 덮지 않는다');
  ({ res } = await 돌려({ what: 'contract-save', id: '33333333-3333-3333-3333-333333333333', form: 'home-lease', doc }));
  const 지문값 = res.body.dh;
  ({ res } = await 돌려({ what: 'contract-save', id: '33333333-3333-3333-3333-333333333333', form: 'home-lease', doc, dh: 지문값 }));
  ok(/^[0-9a-f]{24}$/.test(지문값 || '') && res.code === 200, '내가 본 그대로면 저장된다 - 저장 답에 새 지문이 온다');

  /* 확정: DB 에 있는 doc 으로 지문을 낸다 - 화면이 보낸 값은 쓰지 않는다 */
  const db도c = { ...doc, property: { road: 'DB 에 저장된 주소' }, deal: { deposit: 100000000, down: 10000000, balanceDate: '2026-12-01' }, contractDate: '2026-11-06' };
  /* 필수 항목이 비면 서버도 확정하지 않는다 (2026-11-06) - DB 에 닿기 전(읽기만 하고 잠그지 않는다) */
  답 = (u, o) => (o.method || 'GET') === 'GET'
    ? new Response(JSON.stringify([{ id: 'x', status: 'draft', doc: { ...doc, deal: { deposit: 100000000 } } }]), { status: 200 })
    : new Response(JSON.stringify([{ sealed_at: 'now' }]), { status: 200 });
  ({ res } = await 돌려({ what: 'contract-seal', id: '33333333-3333-3333-3333-333333333333' }));
  ok(res.code === 400 && /계약금 · 잔금 지급일 · 계약일/.test(res.body.error) && 불린.every(x => x.m === 'GET'),
     '필수 항목(계약금·잔금일·계약일 등)이 비면 서버가 확정을 거절한다 - 잠그지 않는다');
  ok(/소재지/.test(C.확정필수('explain-home', {})) && C.확정필수('explain-home', { property: { road: 'a' } }) === null && C.확정필수('sale', { property: { road: 'a' }, deal: { price: 1, down: 1, balanceDate: 'x' }, contractDate: 'y' }) === null
     && /보증금/.test(C.확정필수('home-lease', {})) && /대금/.test(C.확정필수('sale', {})),
     '확정필수 - 확인·설명서는 소재지만 · 임대차는 보증금, 매매는 대금');
  ok(js.includes(".split(/[,·]+/).map(s => s.replace(/\\s/g, ''))") &&js.includes('const ct한국날 = ') && js.includes('ct날차(오늘, ct목록잔금(r)) <= 30') && js.includes('CT.officeDoc !== doc') && js.includes('if(!CT.list) ctLoadList(true).then'),
     '코드리뷰 11-06 - 소유자 이름 띄어쓰기 무시 · 이번 달 날인은 한국 날짜 · 잔금 카드는 바뀐 잔금일 · 기본값 표시는 화면 상태 · 확정 창에서 목록 받아 오기');
  답 = (u, o) => (o.method || 'GET') === 'GET'
    ? new Response(JSON.stringify([{ id: 'x', status: 'draft', doc: db도c }]), { status: 200 })
    : new Response(JSON.stringify([{ sealed_at: 'now' }]), { status: 200 });
  ({ res } = await 돌려({ what: 'contract-seal', id: '33333333-3333-3333-3333-333333333333', sha256: 'f'.repeat(64), doc }));
  const 보낸 = JSON.parse(불린[1].b);
  ok(res.code === 200 && 보낸.status === 'sealed' && 보낸.sha256 === C.지문(db도c) && res.body.sha256 === C.지문(db도c),
     '확정은 DB 의 doc 으로 서버가 지문을 낸다 (화면이 보낸 지문·doc 은 무시)');
  ok(/status=eq\.draft/.test(불린[1].u), '확정도 작성 중인 것만 바꾼다');
  /* 읽은 뒤 다른 창의 저장이 끼어들면 지문과 잠기는 doc 이 어긋난다 - 읽은 updated_at 그대로일 때만 잠근다 */
  답 = (u, o) => (o.method || 'GET') === 'GET'
    ? new Response(JSON.stringify([{ id: 'x', status: 'draft', doc: db도c, updated_at: '2026-10-29T03:00:00.123456+00:00' }]), { status: 200 })
    : new Response('[]', { status: 200 });
  ({ res } = await 돌려({ what: 'contract-seal', id: '33333333-3333-3333-3333-333333333333' }));
  ok(불린[1].u.includes('updated_at=eq.2026-10-29T03%3A00%3A00.123456%2B00%3A00') && res.code === 409 && /다시 열어/.test(res.body.error),
     '확정은 읽었을 때의 updated_at 이 그대로일 때만 잠근다(+ 는 %2B 로) - 그 사이 저장됐으면 409');

  /* 연결된 제안은 내 제안일 때만 잇는다 */
  const 제안 = '44444444-4444-4444-4444-444444444444';
  답 = u => /bk_proposal/.test(u) ? new Response('[]', { status: 200 }) : new Response(JSON.stringify([{ id: 'n', updated_at: 't' }]), { status: 201 });
  ({ res } = await 돌려({ what: 'contract-save', form: 'home-lease', doc, proposal_id: 제안 }));
  ok(/bk_proposal\?.*agent_id=eq\.1111/.test(불린[0].u) && JSON.parse(불린[1].b).proposal_id === null, '남의 제안 번호면 잇지 않는다(null)');
  답 = u => /bk_proposal/.test(u) ? new Response(JSON.stringify([{ id: 제안 }]), { status: 200 }) : new Response(JSON.stringify([{ id: 'n', updated_at: 't' }]), { status: 201 });
  ({ res } = await 돌려({ what: 'contract-save', form: 'home-lease', doc, proposal_id: 제안 }));
  ok(JSON.parse(불린[1].b).proposal_id === 제안, '내 제안이면 잇는다');
  답 = () => new Response(JSON.stringify([{ id: 'x', status: 'sealed', doc: db도c }]), { status: 200 });
  ok((await 돌려({ what: 'contract-seal', id: '33333333-3333-3333-3333-333333333333' })).res.code === 409, '이미 확정본이면 다시 확정하지 않는다');

  답 = () => new Response('[]', { status: 200 });
  ({ res } = await 돌려({ what: 'contract-del', id: '33333333-3333-3333-3333-333333333333' }));
  ok(불린.length === 1 && 불린[0].m === 'GET' && res.code === 404, '지우기 - 없는 계약서면 404(지우기 요청을 보내지 않는다)');
  { const 지움 = 행 => (u, o) => new Response(JSON.stringify((o.method || 'GET') === 'DELETE' ? [{ id: 'x' }] : [행]), { status: 200 });
    답 = 지움({ status: 'sealed', track: {} });
    ({ res } = await 돌려({ what: 'contract-del', id: '33333333-3333-3333-3333-333333333333' }));
    ok(res.code === 409 && !불린.some(x => x.m === 'DELETE'), '목록에 있는 확정본은 바로 지우지 않는다 - 휴지통에 넣은 뒤에만(409)');
    답 = 지움({ status: 'sealed', track: { trash: '2026-11-19' } });
    ({ res } = await 돌려({ what: 'contract-del', id: '33333333-3333-3333-3333-333333333333' }));
    ok(res.code === 200 && 불린[1].m === 'DELETE' && 불린[1].u.includes('status=eq.sealed&track->>trash=not.is.null&track->room=is.null'), '휴지통의 확정본은 대표가 영구 삭제한다(2026-11-19 대표님 결정)');
    답 = 지움({ status: 'sealed', track: { trash: '2026-11-19', room: { n: 1 } } });
    ({ res } = await 돌려({ what: 'contract-del', id: '33333333-3333-3333-3333-333333333333' }));
    ok(res.code === 409 && !불린.some(x => x.m === 'DELETE'), '손님 대화방이 있는 확정본은 지우지 않는다');
    답 = 지움({ status: 'draft', track: {} });
    ({ res } = await 돌려({ what: 'contract-del', id: '33333333-3333-3333-3333-333333333333' }));
    ok(res.code === 200 && 불린[1].u.includes('status=eq.draft&track->room=is.null'), '작성 중 계약서는 그대로 지운다');
    답 = (u, o) => (o.method || 'GET') === 'DELETE' ? new Response('{"message":"날인본은 지울 수 없습니다"}', { status: 400 }) : new Response(JSON.stringify([{ status: 'sealed', track: { trash: '2026-11-19' } }]), { status: 200 });
    ({ res } = await 돌려({ what: 'contract-del', id: '33333333-3333-3333-3333-333333333333' }));
    ok(res.code === 409, 'DB 잠금(0045)을 넣기 전이면 확정본 지우기는 준비 중(409)');
    ok((await 돌려({ what: 'contract-del', id: '33333333-3333-3333-3333-333333333333' }, { ...agent, staff: true })).res.code === 403, '직원은 영구 삭제를 못 한다'); }

  답 = () => new Response(JSON.stringify([{ id: 'old', form: 'home-lease', title: 't', doc: db도c, proposal_id: null }]), { status: 200 });
  ({ res } = await 돌려({ what: 'contract-revise', id: '33333333-3333-3333-3333-333333333333' }));
  ok(JSON.parse(불린[1].b).prev_id === 'old' && JSON.parse(불린[1].b).doc.property.road === 'DB 에 저장된 주소', '새 판은 앞 판을 그대로 베끼고 prev_id 로 잇는다');

  답 = () => new Response('{"code":"PGRST205","message":"Could not find the table bk_contract"}', { status: 404 });
  ({ res } = await 돌려({ what: 'contracts' }));
  ok(res.code === 503 && res.body.need === '0031', '표가 아직 없으면 503 · 0031 마이그레이션 필요를 알린다');
  ok((await 돌려({ what: 'contract', id: 'abc' })).res.code === 400, '번호 모양이 아니면 DB 에 묻지 않는다');
}

/* ── feed.js 에 붙은 자리 ── */
{
  const feed = fs.readFileSync(new URL('../api/feed.js', import.meta.url), 'utf8');
  const i계약 = feed.indexOf('contractRoute(req, res, chk.agent, user, b)'), i가입 = feed.indexOf("if (chk.none)"), i훑기 = feed.indexOf('if (!canBrowse(chk.agent))');
  ok(i계약 > i가입 && i계약 < i훑기, '계약서 갈래는 가입 확인 뒤, 목록 거르기 앞에 있다 - 승인 전 중개사도 닿는다');
}

/* ── 마이그레이션 ── */
{
  const sql = fs.readFileSync(new URL('../../beaverknock-app/supabase/migrations/0031_contract.sql', import.meta.url), 'utf8');
  ok(/enable row level security/.test(sql) && !/create policy/i.test(sql), '표는 RLS 를 켜고 정책을 두지 않는다 - 서버만 닿는다');
  ok(/before update or delete on public\.bk_contract/.test(sql) && /old\.status = 'sealed'/.test(sql), '확정본은 DB 트리거가 고침·지움을 막는다');
  ok(/old\.status = 'sealed'\s+and exists \(select 1 from public\.bk_agent a where a\.id = old\.agent_id\)/.test(sql),
     '중개사 계정이 지워지는 연쇄 삭제는 막지 않는다 - 막으면 탈퇴·파기 자체가 실패한다');
  ok(!/rrn|jumin|주민등록번호\s+text/i.test(sql), '주민번호 칸이 없다');
}

/* ── ③④ 화면 문서 ── */
const 시작 = js.indexOf('/* ══════════ 계약서 (2026-10-29)'), 끝 = js.indexOf('/* ── 화면: 목록 ── */');
const 몸 = js.slice(시작, 끝);
/* 확인·설명서 모듈 - 표(EX_SPEC)와 그리기. 작성 화면 함수(exChips 아래)는 빼고 꺼낸다 */
const 확시작 = js.indexOf('/* ══════════ 중개대상물 확인·설명서 [Ⅰ]~[Ⅳ]'), 확끝 = js.indexOf('/* ── 작성 화면 ── 같은 표에서 칸을 만든다 */');
const 확몸 = js.slice(확시작, 확끝);
const 신시작 = js.indexOf('/* ══════════ 거래신고 도우미'), 신끝 = js.indexOf('/* 계약서 입력 - 글자마다');
const 신몸 = js.slice(신시작, 신끝);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const 보수몸 = js.slice(js.indexOf('const EX_주택매매 ='), js.indexOf('/* ══════════ 확인·설명서 hwp 원본 틀')) + js.slice(js.indexOf('const EX_부가율 ='), js.indexOf('function ex보수채움(')) + js.slice(js.indexOf('function ex보수값('), js.indexOf('/* 한 자리의 지금 값(글) */'));
const 모듈 = new Function('S', 'esc', 'apiFetch', '세션있음', 'render', 'toast',
  `${확몸.includes('function ex보수값(') ? '' : 'const comma = v => String(v ?? "").replace(/[^0-9]/g, "").replace(/\\B(?=(\\d{3})+(?!\\d))/g, ",");' + 보수몸}\n${몸}\n${확몸}\n${신몸}\nreturn { rpItems, rp기한, rp대상, rpHTML, RP_직접, 한글금액, 금액글, ctNewDoc, ctDocHTML, ctBalance, CT_HOME_CLAUSES, CT_SPECIALS, CT_FORMS, exNewDoc, exDocHTML, EX_SPEC, EX_FORMS, exFormFor,
  CT, ctSave, ctLoadList, ctOpen, exSwitch, exKeys, exLost, ctTitle, ct신고, ct군, ctClauseSet, ctSpecialSet, CT_CATS, ct필수, CT_PV_WHY, ct다물건새것, ct다물건합, ctFieldRows,
  ct일정목록, ct알림설정, ct영업일째, ct영업일전, CT_공휴일, CT_특약묶음, ct특약묶음, ct묶음문구, ct문구이름,
  ct기본특약, ct갱신특약, ct종료일, ct부가, CT_기본특약, CT_HOME_SALE_SPECIALS, CT_보완특약, ct특약넣기, CT_계약일조항, ct글날, ct이름외, ct지분, ct앞자리, ct생일글, ct뒷자리적기, ct뒷자리지움, ct뒷자리빼고 };`);
const S = { route: '#/x', agent: { office: '비버공인중개사사무소', name: '한상혁', reg_no: '41450-2024-00001', addr: '하남시 미사대로 550', phone: '031-000-0000' } };
const M = 모듈(S, esc, () => {}, () => false, () => {}, () => {});

/* ── 저장·열기·목록 - 서버 답을 흉내 내 실제로 돌린다 (2026-10-29 리뷰) ── */
{
  let api = () => Promise.reject(new Error('x'));
  globalThis.location = { hash: '' }; globalThis.history = { replaceState() {} };
  const M2 = 모듈(S, esc, (...a) => api(...a), () => true, () => {}, () => {});
  const C2 = M2.CT, 답 = (o, s = 200) => Promise.resolve(new Response(JSON.stringify(o), { status: s }));
  const id = '33333333-3333-3333-3333-333333333333';
  C2.doc = M2.ctNewDoc('home-lease'); C2.id = id; C2.row = { id, status: 'draft' }; C2.rev = 5; C2.dirty = true; C2.list = [];
  api = () => { C2.rev++; return 답({ ok: true, id, updated_at: 't2' }); };   /* 답이 오기 전에 한 글자 더 쳤다 */
  ok(await M2.ctSave(true) === false && C2.dirty === true, '저장하는 사이 고친 게 있으면 "저장됨" 으로 바꾸지 않는다 (확정도 멈춘다)');
  api = () => 답({ ok: true, id, updated_at: 't3' });
  ok(await M2.ctSave(true) === true && C2.dirty === false && C2.list.length === 1 && C2.list[0].id === id && C2.list[0].status === 'draft',
     '고친 게 없으면 저장됨 · 목록을 비우지 않고 바로 반영한다 (같은 제안으로 초안이 또 생기지 않게)');

  C2.list = null; C2.loading = false; C2.failAt = 0;
  api = () => 답({ error: '잠시 문제' }, 502);
  await M2.ctLoadList();
  ok(C2.list === null && C2.err === '잠시 문제', '목록 불러오기가 실패하면 빈 목록(0건)으로 두지 않는다');
  let 불림 = 0; api = () => { 불림++; return 답({ ok: true, rows: [{ id: 'a' }] }); };
  await M2.ctLoadList();
  ok(불림 === 0, '실패 뒤 30초는 그릴 때마다 다시 묻지 않는다');
  await M2.ctLoadList(true);
  ok(불림 === 1 && C2.list.length === 1 && C2.err === '', '다시 불러오기는 바로 묻고, 되면 오류를 지운다');

  location.hash = '#/partner/contract/B'; C2.id = null; C2.doc = null;
  api = () => 답({ ok: true, row: { id: 'A', doc: { form: 'home-lease' } } });
  M2.ctOpen('A'); await new Promise(r => setTimeout(r, 20));
  ok(C2.id === null && C2.doc === null, 'A 를 연 뒤 B 로 옮겼으면 늦게 온 A 답으로 화면을 덮지 않는다');
}

/* 확인·설명서 서식 바꾸기 - 새 서식에 없는 칸은 지운다 */
{
  const d = M.exNewDoc(null, 'explain-biz');
  d.house = '공업용'; d.deal = '그 밖의 경우'; d.ex.guard = '있음'; d.ex.mgr = '자체관리'; d.ex.price = 500000000;
  M.exSwitch(d, 'explain-land');
  ok(d.form === 'explain-land' && !('guard' in d.ex) && !('mgr' in d.ex) && d.house === '' && d.deal === '' && d.ex.price === 500000000,
     '비주거용 → 토지: 토지 서식에 없는 칸(경비실·관리주체)·머리 선택지는 지우고 금액은 둔다');
  ok(Object.keys(M.EX_FORMS).every(f => M.exKeys(f).has('ex.price')) && M.exKeys('explain-home').has('ex.feeTotal') && !M.exKeys('explain-biz').has('ex.feeTotal'),
     '거래예정금액은 네 서식 모두 쓴다(바꿔도 남는다) · 관리비(feeTotal)는 주거용에만 있다');
  const e = M.exNewDoc(null, 'explain-home'); e.deal = '임대';
  M.exSwitch(e, 'explain-biz');
  ok(e.deal === '임대', '새 서식에도 있는 선택지는 그대로 둔다');
}
{
  /* 계약서는 '일천만원정' 처럼 '일' 을 붙여 적는다 - 앞에 글자를 덧붙여 금액을 바꾸지 못하게 */
  ok(M.한글금액(150000000) === '일억오천만' && M.한글금액(1000) === '일천' && M.한글금액(10000) === '일만' && M.한글금액(0) === '',
     '한글 금액: 일억오천만 · 일천 · 일만 ("일" 을 붙인다) · 0 은 빈칸');
  ok(M.한글금액(102030405) === '일억이백삼만사백오' && M.한글금액(1200000000000) === '일조이천억',
     '한글 금액: 사이에 0 이 있어도 · 조 단위도');
  ok(M.금액글(5000000) === '금 오백만원정(₩5,000,000)', '금액 표기는 "금 …원정(₩…)"');
  ok(M.ctBalance({ deposit: 300000000, down: 30000000, mid: 100000000 }) === 170000000 && M.ctBalance({ deposit: 1, down: 5 }) === 0,
     '잔금 = 보증금 - 계약금 - 중도금 (음수면 0)');

  const d = M.ctNewDoc('home-lease');
  ok(d.schema === 'bk-contract/1' && d.broker.office === '비버공인중개사사무소' && d.broker.regNo === '41450-2024-00001',
     '새 계약서는 스키마 판이 붙고 중개사무소 칸이 가입 정보로 채워진다');
  /* 특약은 글이라 '상환계좌' 같은 말이 들어간다(기본 특약, 2026-11-05) - 칸 이름만 본다 */
  ok(!/rrn|jumin|idno|account|계좌/i.test(JSON.stringify({ ...d, specials: [] })), '새 계약서 데이터에 주민번호·계좌 칸이 없다');
  ok(['road','jibun','admCd','bun','ji','mount'].every(k => k in d.property), '소재지는 법정동코드·본번·부번·산까지 담을 자리가 있다');

  d.deal = { type: 'monthly', deposit: 10000000, down: 1000000, mid: 0, rent: 500000, rentDay: '25' };
  /* 당사자 칸을 채워 둔다 - 비어 있으면 다른 값이 주민번호 칸에 새어 들어가도 똑같이 빈칸으로 보인다 */
  d.parties = { lessor: { name: '김임대', phone: '010-1111-2222', addr: '서울 강남구' }, lessee: { name: '이임차', phone: '010-3333-4444', addr: '하남시' } };
  const h = M.ctDocHTML(d);
  ok(/제3조\(입주 전 수리\)/.test(h) && /제4조\(임차주택의 사용·관리·수선\)/.test(h), '고른 조항은 3조부터 번호가 붙는다(1·2조는 표)');
  ok(/임차인이 2기의 차임액에 이르도록 차임을 연체하거나 제4조 제1항/.test(h), '"{{조:use}}" 는 그 조항의 지금 번호로 바뀐다');
  d.clauses[0].on = false;
  const h2 = M.ctDocHTML(d);
  ok(/제3조\(임차주택의 사용·관리·수선\)/.test(h2) && /연체하거나 제3조 제1항/.test(h2) && !/입주 전 수리/.test(h2),
     '조항을 빼면 번호가 당겨지고, 가리키는 번호도 같이 바뀐다');
  ok(/금 구백만원정\(₩9,000,000\)/.test(h2) && /금 오십만원정\(₩500,000\)/.test(h2) && /매월 25일/.test(h2), '잔금·월세가 숫자와 한글로 함께 나온다');
  ok((h2.match(/주민등록번호<\/th><td><span class="ct-blank" style="min-width:140px"><\/span><\/td>/g) || []).length === 2
     && /김임대/.test(h2) && /010-3333-4444/.test(h2),
     '임대인·임차인 주민등록번호 칸은 늘 빈칸으로 인쇄된다(다른 칸을 채워도)');
  ok(/입금계좌: <span class="ct-blank"/.test(h2), '입금계좌도 빈칸으로 인쇄된다');
  d.specials = ['<script>alert(1)</script>'];
  ok(!/<script>/.test(M.ctDocHTML(d)) && /&lt;script&gt;/.test(M.ctDocHTML(d)), '특약 글은 이스케이프된다');
  d.deal.type = 'jeonse';
  ok(!/차임\(월세\)/.test(M.ctDocHTML(d)), '전세면 월세 줄이 없다');
  ok(M.CT_HOME_CLAUSES.length >= 10 && M.CT_SPECIALS.length >= 10, '기본 조항 열 개 이상 · 특약 모음 열 개 이상');
  ok(!/\d{6}\s*-\s*[1-8]\d{6}/.test(JSON.stringify(M.CT_SPECIALS) + JSON.stringify(M.CT_HOME_CLAUSES)), '기본 문구에 주민번호 모양이 없다');
}

/* ── 상가건물 임대차 · 부동산 매매 (2026-10-29 두 번째 묶음) ── */
{
  ok(C.CT_FORMS.join() === Object.keys(M.CT_FORMS).join(), '서버가 받는 양식과 화면의 양식이 같다 (주택임대차·상가건물 임대차·매매)');
  ok(C.docCheck('sale', { schema: 'bk-contract/1', form: 'sale', property: {}, specials: [] }) === null
     && C.docCheck('shop-lease', { schema: 'bk-contract/1', form: 'shop-lease', property: {}, specials: [] }) === null, '서버가 두 양식을 받는다');

  /* 다른 조항을 가리키는 말이 실제 있는 조항으로 이어지는가 - 셋 다 */
  for (const [k, F] of Object.entries(M.CT_FORMS)) {
    if (F.explain) continue;                 /* 법정 서식 - 조항이 없다(아래 따로 본다) */
    const ids = new Set(F.clauses.map(c => c.id));
    const 가리킴 = F.clauses.flatMap(c => [...c.text.matchAll(/\{\{조:([a-z]+)\}\}/g)].map(m => m[1]));
    ok(가리킴.every(id => ids.has(id)) && new Set(F.clauses.map(c => c.id)).size === F.clauses.length,
       `${F.ko}: 조항 번호 가리킴이 모두 있는 조항이다 · 조항 이름이 겹치지 않는다`);
    /* 처음 셋은 열 개 이상, 2026-10-30 에 넣은 양식은 세 개 이상(자주 쓰는 특약은 내 문구함으로 채운다) */
    const 최소 = ['home-lease', 'shop-lease', 'sale'].includes(k) ? 10 : 3;
    ok(!/\d{6}\s*-\s*[1-8]\d{6}/.test(JSON.stringify(F.specials) + JSON.stringify(F.clauses)) && F.specials.length >= 최소, `${F.ko}: 특약 모음 ${최소}개 이상 · 주민번호 모양 없음`);
  }

  const 가게 = M.ctNewDoc('shop-lease');
  ok(가게.deal.type === 'monthly' && 가게.deal.vat === '별도' && 'use' in 가게.property && 가게.parties.lessor && 가게.parties.lessee,
     '상가: 늘 월세 · 부가세 별도가 기본 · 용도(업종) 칸 · 임대인/임차인');
  가게.deal = { ...가게.deal, deposit: 30000000, down: 3000000, rent: 2000000, rentDay: '5' };
  가게.property.use = '일반음식점';
  const g = M.ctDocHTML(가게);
  ok(/상 가 건 물 임 대 차 계 약 서/.test(g) && /3기의 차임액/.test(g) && /전체 임대차기간이 10년/.test(g) && /100분의 5/.test(g),
     '상가: 3기 연체 해지 · 10년 갱신 · 5% 증액 상한');
  ok(/권리금 회수기회 보호/.test(g) && /금 이백만원정\(₩2,000,000\)\(부가가치세 별도\)/.test(g) && /용도\(업종\)<\/th><td colspan="5">일반음식점/.test(g),
     '상가: 권리금 조항 · 차임 부가세 표시 · 업종 줄');
  ok(!/선순위 확정일자/.test(g) && /상가건물 임대차보호법 제10조 계약갱신요구권/.test(g), '상가: 선순위 확정일자 줄은 없고, 갱신 근거는 상가건물 임대차보호법');

  const 매 = M.ctNewDoc('sale', { deal: { price: 900000000 }, lessee: { name: '박매수', phone: '010-5555-6666' } });
  ok(매.deal.price === 900000000 && !('kind' in 매) && 매.parties.seller && 매.parties.buyer.name === '박매수',
     '매매: 매매대금 칸 · 계약 종류 없음 · 비버노크 손님은 매수인 자리로');
  매.deal = { ...매.deal, down: 90000000, mid: 300000000, midDate: '2026-11-20', balanceDate: '2026-12-30' };
  const m = M.ctDocHTML(매);
  ok(/부 동 산 매 매 계 약 서/.test(m) && /매도인과 매수인은 아래 표시 부동산에 관하여 다음과 같이 매매계약을 맺는다/.test(m), '매매: 제목·머리말');
  ok(/금 오억일천만원정\(₩510,000,000\)/.test(m) && /제2조\(소유권 이전 등\)[^<]*<\/b>[^<]*2026년 12월 30일에 인도한다/.test(m),
     '매매: 잔금 = 매매대금 - 계약금 - 중도금 · 인도일을 비우면 잔금일');
  ok(/계약금을 손해배상의 기준으로 본다/.test(m) && /계약 체결일부터 30일 안에 부동산 거래신고/.test(m) && /대지권<\/th>/.test(m),
     '매매: 계약금 손해배상 기준 · 거래신고 30일 조항 · 대지권 줄');
  ok(!/임차할 부분/.test(m) && !/보증금/.test(m) && (m.match(/주민등록번호<\/th><td><span class="ct-blank" style="min-width:140px"><\/span><\/td>/g) || []).length === 2
     && /<th rowspan="2" class="w">매도인<\/th>/.test(m) && /<th rowspan="2" class="w">매수인<\/th>/.test(m),
     '매매: 임차·보증금 말이 없고, 매도인·매수인 서명 칸 · 주민번호는 둘 다 빈칸');
  {
    const 식 = (js.match(/const form = (r\.deal[^;]*);/) || [])[1];
    const 고름 = 식 && new Function('r', 'return ' + 식);
    ok(고름 && 고름({ kind:'home', deal:'매매' }) === 'sale' && 고름({ kind:'shop', deal:'매매' }) === 'sale' && 고름({ kind:'land', deal:'매매' }) === 'sale'
       && 고름({ kind:'home', deal:'월세' }) === 'home-lease' && 고름({ kind:'shop', deal:'월세' }) === 'shop-lease' && 고름({ deal:'전세' }) === 'home-lease',
       '제안에서 열면 손님 조건으로 양식을 고른다 (매매는 유형과 상관없이 매매, 주거 임대 → 주택, 그 밖 임대 → 상가)');
  }
}

/* ── 중개대상물 확인·설명서[Ⅰ] 주거용 (별지 제20호서식, 2024. 7. 2. 개정) ── */
{
  ok(확시작 > 0 && 확끝 > 확시작, '확인·설명서 모듈을 찾았다');
  /* 서식의 번호 항목 ①~⑮ 가 빠짐없이, 차례대로 있다 */
  const 머리 = M.EX_SPEC.filter(s => s.h).map(s => s.h);
  const 번호 = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮'.split('');
  const 붙은 = 머리.map(h => h[0]).filter(c => 번호.includes(c));
  ok(붙은.join('') === 번호.join(''), `서식의 항목 ①~⑮ 가 빠짐없이 차례대로 있다 (${붙은.join('')})`);
  ok(M.EX_SPEC.filter(s => s.g).map(s => s.g).join('|') === 'Ⅰ. 개업공인중개사 기본 확인사항|Ⅱ. 개업공인중개사 세부 확인사항|Ⅲ. 중개보수 등에 관한 사항',
     '큰 묶음 Ⅰ·Ⅱ·Ⅲ 이름이 서식과 같다');
  const 값들 = JSON.stringify(M.EX_SPEC);
  ok(['등기권리증','확정일자 부여현황','전입세대확인서','국세납세증명서','지방세납세증명서'].every(x => 값들.includes(`"${x}"`)), '근거자료 선택지(등기권리증 … 지방세납세증명서)');
  ok(['임대인 자료 제출','열람 동의','임차인 권리 설명','확인(확인서류 첨부)','미확인(열람ㆍ교부 신청방법 설명)','장기일반민간임대주택','계약갱신 요구권 행사 여부'].every(x => 값들.includes(x)),
     '④ 임대차 확인사항 - 확정일자·체납정보·전입세대·민간임대·갱신요구권');
  ok(['단독경보형감지기','지역난방','사용연한','확인불가','프로판가스','중개보조원 신분고지 여부'].every(x => 값들.includes(x)), '⑪ 시설물 · ⑭ 현장안내의 서식 칸');
  ok(['전기료','수도료','가스사용료','난방비','인터넷 사용료','TV 수신료'].every(x => 값들.includes(`"${x}"`)) && 값들.includes('관리규약에 따라 부과'), '⑥ 관리비 비목·부과방식');

  const 계 = M.ctNewDoc('sale', { deal: { price: 700000000 } });
  계.property = { ...계.property, road: '서울 송파구 올림픽로 300', admCd: '1171010100', landCat: '대', bldArea: '84.97' };
  계.parties.seller = { name: '김매도', phone: '010-1', addr: '서울' };
  const e = M.exNewDoc({ ...계, __id: 'c-1' });
  ok(e.form === 'explain-home' && e.deal === '매매ㆍ교환' && e.ex.price === 700000000 && e.property.admCd === '1171010100' && e.parties.a.name === '김매도' && e.contractId === 'c-1',
     '계약서에서 만들면 거래 형태·거래예정금액·소재지(법정동코드)·당사자를 옮기고 어느 계약서에서 왔는지 남긴다');
  const 임 = M.exNewDoc({ ...M.ctNewDoc('home-lease'), deal: { type: 'monthly', deposit: 20000000, rent: 700000, fee: 120000 } });
  ok(임.deal === '임대' && 임.ex.price === 20000000 && 임.ex.feeTotal === 120000, '임대차 계약서에서 만들면 임대 · 거래예정금액은 보증금 · 관리비를 옮긴다');
  ok(M.ctNewDoc('explain-home').form === 'explain-home' && !('clauses' in M.ctNewDoc('explain-home')), '양식 표에서 확인·설명서를 고르면 확인·설명서로 만든다');

  e.house = '공동주택'; e.ex.docs = ['등기사항증명서', '그 밖의 자료']; e.ex.docsEtc = '관리비 고지서';
  e.ex.violation = '적법'; e.ex.nimby = '있음'; e.ex.nimbyWhat = '변전소 600m'; e.ex.fee = 3000000; e.ex.cost = 50000;
  e.parties.a.birth = '1970-01-01';
  const h = M.ctDocHTML(e);
  ok(/별지 제20호서식\] &lt;개정 2026\. 8\. 11\.&gt;/.test(h) && /중개대상물 확인ㆍ설명서\[Ⅰ\] \(주거용 건축물\)/.test(h), '머리에 서식 근거와 개정일이 찍힌다');
  ok(/\[√\]공동주택/.test(h) && /\[&nbsp;&nbsp;\]단독주택/.test(h) && /\[√\]매매ㆍ교환/.test(h), '고른 것은 [√], 안 고른 것은 [ ]');
  ok(/\[√\]그 밖의 자료 \(관리비 고지서\)/.test(h) && /\[√\]있음 \(종류 및 위치: 변전소 600m\)/.test(h), '고른 선택지 뒤 글칸이 붙는다 (그 밖의 자료 · 종류 및 위치)');
  ok(/3,050,000 원/.test(h), '⑮ 계 = 중개보수 + 실비');
  ok((h.match(/<th>생년월일<\/th>/g) || []).length === 2 && !/주민등록번호/.test(h) && /1970-01-01/.test(h), '당사자 칸은 서식대로 생년월일 - 주민등록번호 칸이 없다');
  ok((h.match(/개업<br>공인중개사/g) || []).length === 2 && /손해배상책임 보장 증명서류/.test(h), '개업공인중개사 서명란 둘(공동중개) · 수령 확인 문구');
  ok((h.match(/\(서명 또는 날인\)/g) || []).length >= 6, '④ 설명 확인 서명 넷 + 거래당사자 둘');
  ok(C.docCheck('explain-home', { schema: 'bk-contract/1', form: 'explain-home', property: {}, parties: { a: { birth: '700101' } } }) === null,
     '서버가 확인·설명서를 받는다 · 생년월일 6자리는 막지 않는다');
  ok(/case 'ct-explain':[\s\S]{0,200}계약서를 먼저 저장해 주세요/.test(js), '계약서에서 확인·설명서로 갈 때 저장 안 한 고침이 있으면 먼저 저장하게 한다');

  /* 2026. 8. 11. 개정 - 신탁원부 · 신탁등기 · 공동담보 · 공동관리비 · 사용량 확인 비목 · 갱신요구권이 ② 로 */
  const 권리 = M.EX_SPEC.find(s => s.h === '② 권리관계'), 임대 = M.EX_SPEC.find(s => s.h === '④ 임대차 확인사항');
  ok(값들.includes('"신탁원부"') && 값들.includes('"공부(公簿)상 지목"'), '[Ⅰ] 2026. 8. 11.: 근거자료에 신탁원부 · "공부(公簿)상 지목"');
  ok(권리.rows.map(r => r.l).join('|').includes('신탁등기 여부|공동담보 여부|계약갱신 요구권 행사 여부')
     && JSON.stringify(권리).includes('서류 확인(첨부)') && !JSON.stringify(임대).includes('계약갱신'),
     '[Ⅰ] 2026. 8. 11.: ② 에 신탁등기·공동담보·계약갱신요구권(서류 확인) - ④ 에서는 빠졌다');
  ok(값들.includes('공동관리비 금액: 총') && 값들.includes('사용량 또는 비용 확인가능 비목:'), '[Ⅰ] 2026. 8. 11.: ⑥ 공동관리비 · 사용량 확인 비목');

  /* [Ⅱ] [Ⅲ] [Ⅳ] - 번호가 빠짐없이 차례대로 · 서식마다 다른 칸 */
  const 끝번호 = { 'explain-biz': '⑪', 'explain-land': '⑨', 'explain-etc': '⑧' };
  for (const [k, n] of Object.entries(끝번호)) {
    const E = M.EX_FORMS[k], 머 = E.spec.filter(s => s.h).map(s => s.h[0]).filter(c => 번호.includes(c));
    ok(머.join('') === 번호.slice(0, 번호.indexOf(n) + 1).join(''), `${E.h1}: 항목 ①~${n} 차례대로 (${머.join('')})`);
    ok(E.spec.filter(s => s.g).length === 3 && /별지 제20호의[234]서식\] <개정 20(21\. 12\. 31|20\. 10\. 27)\.>/.test(E.law), `${E.h1}: Ⅰ·Ⅱ·Ⅲ 묶음 · 서식 번호와 개정일`);
  }
  const 비 = JSON.stringify(M.EX_FORMS['explain-biz'].spec), 토 = JSON.stringify(M.EX_FORMS['explain-land'].spec), 입 = JSON.stringify(M.EX_FORMS['explain-etc'].spec);
  ok(비.includes('소방 · 소화전') && 비.includes('소방 · 비상벨') && !비.includes('단독경보형') && !비.includes('지역난방') && 비.includes('⑩ 벽면 및 바닥면') && !비.includes('도배'),
     '[Ⅱ] 비주거용: 소방은 소화전·비상벨 · 지역난방 없음 · 벽면 및 바닥면(도배 없음)');
  ok(비.includes('해당사항 없음') && 비.includes('확인(확인서류 첨부)') && !비.includes('교육시설') && !비.includes('신탁원부'), '[Ⅱ] 민간임대 해당사항 없음 · 갱신요구권 · 교육시설 없음 · 신탁원부 없음');
  ok(!토.includes('건축물 ·') && 토.includes('비선호시설') && 토.includes('1천분의 9 이내에서 중개의뢰인과 개업공인중개사가 서로 협의하여 결정하며,') && 토.includes('※ 재산세는 6월 1일'),
     '[Ⅲ] 토지: 건축물 칸 없음 · 비선호시설 · 중개보수 1천분의 9 안내 · 재산세 안내');
  ok(입.includes('"입목","광업재단","공장재단"') && 입.includes('③ 재단목록 또는 입목의 생육상태') && 입.includes('④ 그 밖의 참고사항') && 입.includes('결정하며 부가가치세'),
     '[Ⅳ] 입목·재단: 대상물 종별 · 재단목록/생육상태 · 그 밖의 참고사항 · 안내문(쉼표 없음, 원문대로)');
  ok(M.EX_FORMS['explain-biz'].kinds.map(k => k[2].join('/')).join(' | ') === '업무용/상업용/공업용 | 매매ㆍ교환/임대/그 밖의 경우',
     '[Ⅱ] 머리 선택지: 업무용·상업용·공업용 / 매매ㆍ교환·임대·그 밖의 경우');

  /* 계약서에서 만들면 알맞은 서식으로 */
  ok(M.exFormFor({ form: 'shop-lease' }) === 'explain-biz' && M.exFormFor({ form: 'home-lease' }) === 'explain-home'
     && M.exFormFor({ form: 'sale', property: { bldUse: '아파트' } }) === 'explain-home' && M.exFormFor({ form: 'sale', property: { bldUse: '제1종 근린생활시설' } }) === 'explain-biz'
     && M.exFormFor({ form: 'sale', property: { landCat: '전', landArea: '300' } }) === 'explain-land',
     '계약서에서: 상가 → 비주거용 · 주택 → 주거용 · 매매는 건물 용도로 · 건물 없으면 토지');
  const 상 = M.ctDocHTML(M.exNewDoc({ ...M.ctNewDoc('shop-lease'), __id: 'x' }));
  ok(/중개대상물 확인ㆍ설명서\[Ⅱ\] \(비주거용 건축물\)/.test(상) && /\[√\]상업용/.test(상) && /\[√\]임대/.test(상) && !/주택 유형/.test(상), '상가 계약서에서 만든 비주거용 - 상업용·임대에 표시');
  ok(/case 'ex-form': if\(CT\.doc && EX_FORMS\[v\] && !\(CT\.row && CT\.row\.status === 'sealed'\)\)/.test(js), '서식 바꾸기는 확정본에서 막는다');
}

/* ── 거래신고 도우미 (2단계) - 별지 제1호서식(2026. 2. 6.) · 별지 제5호의2서식(2023. 12. 29.) ── */
{
  ok(신시작 > 0 && 신끝 > 신시작, '신고 도우미 모듈을 찾았다');
  const 매 = M.ctNewDoc('sale', { deal: { price: 900000000 } });
  Object.assign(매.property, { road: '서울 송파구 올림픽로 300', jibun: '서울 송파구 잠실동 40', bdNm: '잠실엘스', admCd: '1171010100', bldUse: '아파트', bldArea: '84.97' });
  매.deal = { ...매.deal, down: 90000000, mid: 300000000, midDate: '2026-11-20', balanceDate: '2026-12-30' };
  매.parties.seller = { name: '김매도', phone: '010-1111-2222', addr: '서울' }; 매.contractDate = '2026-10-29';
  const 줄 = M.rpItems(매);
  const 섹 = [...new Set(줄.map(r => r[0]))];
  ok(섹.join('|') === '① 매도인|② 매수인|개업공인중개사|④ 거래대상 종류|⑥ 소재지/지목/면적|⑧ 물건별 거래가격|⑨ 총 실제 거래가격|⑪ 계약의 조건 및 참고사항',
     '매매: 거래신고서 번호 순서대로 묶인다');
  const 값 = l => (줄.find(r => r[1] === l) || [])[2];
  ok(값('잔금') === '510,000,000원' && 값('합계') === '900,000,000원' && 값('계약 체결일') === '2026-10-29' && 값('잔금 지급일') === '2026-12-30',
     '매매: 합계·잔금(자동 계산)·계약 체결일·잔금 지급일');
  ok(값('소재지') === '서울 송파구 잠실동 40 잠실엘스' && 값('종류') === '토지 및 건축물 (아파트)' && 값('법정동코드') === '1171010100',
     '매매: 소재지는 지번+건물명 · 종류는 건물 용도로 · 법정동코드도 보여 준다');
  ok(줄.filter(r => /주민등록번호/.test(r[1])).every(r => r[2] === '' && r[3] === M.RP_직접) && 줄.filter(r => /주민등록번호/.test(r[1])).length === 2,
     '주민등록번호 칸은 값 없이 "신고 화면에서 직접 입력" 으로만');

  const 기 = M.rp기한({ contractDate: '2026-10-29' });
  ok(기.날 === '2026-11-28' && M.rp기한({}).날 === '', '신고 기한 = 계약일 + 30일 · 계약일이 없으면 계산하지 않는다');

  const 임 = M.ctNewDoc('home-lease');
  Object.assign(임.property, { road: '경기도 하남시 미사강변대로 220', bdNm: '미사강변푸르지오', part: '1203동 8층 802호', partArea: '59.92', bldUse: '공동주택(아파트)' });
  임.deal = { ...임.deal, type: 'monthly', deposit: 50000000, rent: 1200000 };
  임.period = { handover: '2026-12-01', to: '2028-11-30' }; 임.contractDate = '2026-10-29';
  const 임줄 = M.rpItems(임), 임값 = l => (임줄.find(r => r[1] === l) || [])[2];
  ok([...new Set(임줄.map(r => r[0]))].slice(0, 6).join('|') === '① 임대인|② 임차인|③ 임대 목적물 현황|④ 소재지(주소)|⑤ 임대 면적|⑥ 신규 계약',
     '임대차: 주택임대차계약신고서 번호 순서');
  ok(임값('종류') === '아파트' && 임값('동·층·호') === '1203동 8층 802호' && 임값('계약 기간') === '2026-12-01 ~ 2028-11-30' && 임값('월 차임') === '1,200,000원',
     '임대차: 종류(건물 용도에서) · 동층호 · 계약 기간 · 월 차임');
  임.kind = 'right';
  const 갱 = M.rpItems(임);
  ok(갱.some(r => r[0] === '⑦ 갱신 계약' && r[1] === '보증금') && (갱.find(r => r[1] === '행사 여부') || [])[2] === '행사'
     && 갱.some(r => /종전 임대료/.test(r[1]) && r[2] === ''), '임대차 갱신: ⑦ 갱신 계약 · ⑧ 갱신요구권 행사 · 종전 임대료는 직접');
  ok(/신고 대상일 가능성이 높습니다/.test(M.rp대상(임)) && /아닐 수 있습니다/.test(M.rp대상({ form: 'home-lease', deal: { type: 'jeonse', deposit: 50000000 } })),
     '임대차 신고 대상: 보증금 6천만 원 또는 월세 30만 원 초과면 "가능성 높음", 아니면 "아닐 수 있음"');
  /* 경계 - 월세만 크면 보증금 기준이 틀려도 같은 답이 나온다. 하나씩 따로 본다 */
  ok(/가능성이 높습니다/.test(M.rp대상({ form: 'home-lease', deal: { type: 'jeonse', deposit: 70000000 } }))
     && /아닐 수 있습니다/.test(M.rp대상({ form: 'home-lease', deal: { type: 'monthly', deposit: 60000000, rent: 300000 } }))
     && /가능성이 높습니다/.test(M.rp대상({ form: 'home-lease', deal: { type: 'monthly', deposit: 10000000, rent: 300001 } })),
     '경계: 전세 7천만 원은 대상 · 6천만 원·30만 원 딱 맞으면 아닐 수 있음 · 월세 30만 1원은 대상');
  const h = M.rpHTML(매);
  ok(/부동산거래계약신고서\(별지 제1호서식\)/.test(h) && /href="https:\/\/rtms\.molit\.go\.kr"/.test(h) && /data-act="rp-copy" data-v="510,000,000원"/.test(h),
     '도우미 화면: 서식 이름 · 부동산거래관리시스템 열기 · 칸마다 복사');
  ok(js.includes('const 신고면 = false;') && M.ct신고({ form: 'shop-lease' }) === false && M.ct신고({ form: 'lease', sub: '상가' }) === false
     && M.ct신고({ form: 'lease', sub: '아파트' }) && M.ct신고({ form: 'sale', sub: '토지' }) && M.ct신고({ form: 'home-lease' }),
     '신고 대상 판정은 매매·주택 임대차만 · 도우미 화면 들어가는 길은 뺐다(2026-11-19 파트너)');
}

/* ── 신고 마침 · 신고 기한 알림 (2026-10-29) ── */
{
  const 응답 = () => { const r = { code: 0, body: null }; r.status = c => (r.code = c, r); r.json = b => (r.body = b, r); return r; };
  let 불린 = [], 답 = () => new Response('[]', { status: 200 });
  globalThis.fetch = async (u, o = {}) => { 불린.push({ u: String(u), m: o.method || 'GET', b: o.body }); return 답(u, o); };
  process.env.BK_URL = 'https://x.supabase.co'; process.env.BK_SECRET_KEY = 'k';
  const agent = { id: '11111111-1111-1111-1111-111111111111', role: 'agent' }, user = { id: 'u' };

  답 = () => new Response(JSON.stringify([{ id: 'x' }]), { status: 200 });
  let res = 응답(); 불린 = [];
  await C.contractRoute({}, res, agent, user, { what: 'contract-reported', id: '33333333-3333-3333-3333-333333333333' });
  const 본 = JSON.parse(불린[0].b);
  ok(불린[0].m === 'PATCH' && /status=eq\.sealed/.test(불린[0].u) && /form=in\.\(sale,presale,union,home-lease,lease\)/.test(불린[0].u) && Object.keys(본).join() === 'reported_at' && 본.reported_at,
     '신고 마침은 내 확정본 · 매매(분양권·입주권 포함)·주택임대차에만 · reported_at 한 칸만 바꾼다');
  res = 응답(); 불린 = [];
  await C.contractRoute({}, res, agent, user, { what: 'contract-reported', id: '33333333-3333-3333-3333-333333333333', on: false });
  ok(JSON.parse(불린[0].b).reported_at === null, '표시 취소는 reported_at 을 비운다');
  답 = () => new Response('[]', { status: 200 }); res = 응답();
  await C.contractRoute({}, res, agent, user, { what: 'contract-reported', id: '33333333-3333-3333-3333-333333333333' });
  ok(res.code === 409, '작성 중·상가·확인·설명서면 409 (0행)');

  /* 기한 = 계약일 다음 날부터 30일째, 한국 날짜로 */
  ok(C.신고남은날('2026-10-29', '2026-10-29').기한 === '2026-11-28' && C.신고남은날('2026-10-29', '2026-11-21').남음 === 7
     && C.신고남은날('2026-10-29', '2026-11-28').남음 === 0 && C.신고남은날('', '2026-10-29') === null, '신고 기한 = 계약일 + 30일 · 남은 날 계산');
  ok(C.한국오늘(Date.parse('2026-10-29T16:00:00Z')) === '2026-10-30' && C.한국오늘(Date.parse('2026-10-29T14:59:00Z')) === '2026-10-29',
     '오늘은 한국 날짜 - UTC 15시가 넘으면 다음 날');

  /* 예약 실행 - 비밀값 없으면 거절 */
  delete process.env.CRON_SECRET; res = 응답(); 불린 = [];
  await C.reportDueCron({ headers: { authorization: 'Bearer x' } }, res);
  ok(res.code === 401 && 불린.length === 0, 'CRON_SECRET 이 없으면 돌지 않는다');
  process.env.CRON_SECRET = 'cron-secret'; res = 응답(); 불린 = [];
  await C.reportDueCron({ headers: { authorization: 'Bearer 틀림' } }, res);
  ok(res.code === 401 && 불린.length === 0, '비밀값이 틀리면 돌지 않는다');

  /* 매일 아침 계약 일정 알림 (2026-10-30 - 신고 기한만 보내던 것을 일정 전체로) */
  const 오늘 = C.한국오늘(), 며칠전 = n => C.날더하기(오늘, -n), 며칠뒤 = n => C.날더하기(오늘, n);
  const 행 = [
    { id: 'a', agent_id: 'A1', agent_user: 'u1', form: 'sale', title: '잠실 아파트', status: 'sealed', reported_at: null, cd: 며칠전(23) },        // 신고 7일 전
    { id: 'b', agent_id: 'A1', agent_user: 'u1', form: 'home-lease', title: '미사 802호', status: 'sealed', reported_at: null, cd: 며칠전(30) },   // 신고 당일
    { id: 'c', agent_id: 'A2', agent_user: 'u2', form: 'sale', title: '알릴 날 아님', status: 'sealed', reported_at: null, cd: 며칠전(20) },       // 10일 전 - 안 보냄
    { id: 'd', agent_id: 'A3', agent_user: 'u3', form: 'sale', title: '계약일 없음', status: 'sealed', reported_at: null },
    { id: 'e', agent_id: 'A1', agent_user: 'u1', form: 'lease', sub: '아파트', title: '잔금 사흘 전', status: 'draft', cd: 며칠전(40), bd: 며칠뒤(3) },
    { id: 'f', agent_id: 'A1', agent_user: 'u1', form: 'sale', title: '새 판으로 바뀐 앞 판', status: 'sealed', reported_at: null, cd: 며칠전(23) },
    { id: 'g', agent_id: 'A1', agent_user: 'u1', form: 'sale', title: '확정한 새 판(신고 마침)', status: 'sealed', reported_at: '2026-10-01', prev_id: 'f', cd: 며칠전(23) },
    { id: 'h', agent_id: 'A4', agent_user: 'u4', form: 'sale', title: '신고 마침', status: 'sealed', reported_at: '2026-10-01', cd: 며칠전(30) },
  ];
  const 중개사들 = { A1: { id: 'A1', user_id: 'u1', name: '한상혁', phone: '010-1234-5678', alert: null }, A2: { id: 'A2', user_id: 'u2', name: '둘', phone: '' },
    A3: { id: 'A3', user_id: 'u3', name: '셋', phone: '' }, A4: { id: 'A4', user_id: 'u4', name: '넷', phone: '010-9999-0000' } };
  let 메일 = null, 카톡 = [];
  process.env.RESEND_API_KEY = 'test';
  Object.assign(process.env, { SOLAPI_API_KEY: 'k', SOLAPI_API_SECRET: 's', SOLAPI_PFID: 'KA01PF', SOLAPI_FROM: '01024153437', SOLAPI_TPL_SCHEDULE: 'KA01TP-SCHEDULE' });
  const 중개사답 = u => { const ids = (decodeURIComponent(u).match(/id=in\.\(([^)]*)\)/) || [, ''])[1].split(',');
    return new Response(JSON.stringify(ids.map(i => 중개사들[i]).filter(Boolean)), { status: 200 }); };
  답 = (u, o) => /bk_contract/.test(u) ? new Response(JSON.stringify(행), { status: 200 })
    : /bk_agent/.test(u) ? 중개사답(u)
    : /admin\/users\/u1/.test(u) ? new Response(JSON.stringify({ email: 'agent1@example.com' }), { status: 200 })
    : /resend\.com\/emails\/batch/.test(u) ? (메일 = JSON.parse(o.body), new Response('{}', { status: 200 }))
    : /api\.solapi\.com/.test(u) ? (카톡.push(JSON.parse(o.body).message), new Response('{}', { status: 200 }))
    : new Response('{}', { status: 404 });
  res = 응답(); 불린 = [];
  await C.reportDueCron({ headers: { authorization: 'Bearer cron-secret', host: 'beaverknock.co.kr' } }, res);
  const 주소 = decodeURIComponent(불린[0].u);
  ok(/form=not\.like\.explain\*/.test(주소) && 주소.includes(`created_at=gte.${C.날더하기(오늘, -1200)}`) && /,track&/.test(주소) && /order=id/.test(주소)
     && /cd:doc->>contractDate/.test(주소) && /bd:doc->deal->>balanceDate/.test(주소),
     '확인·설명서를 뺀 1200일 안의 계약서를 읽는다(2년 임대차 만기 알림까지) - 일정 계산에 쓰는 날짜만 doc 에서 꺼낸다');
  ok(res.code === 200 && 메일 && 메일.length === 1 && 메일[0].to[0] === 'agent1@example.com' && /오늘 챙기실 계약 일정이 3건/.test(메일[0].subject)
     && 메일[0].html.includes('잠실 아파트') && 메일[0].html.includes('미사 802호') && 메일[0].html.includes('잔금 사흘 전')
     && !메일[0].html.includes('알릴 날 아님') && !메일[0].html.includes('새 판으로 바뀐 앞 판') && !메일[0].html.includes('확정한 새 판(신고 마침)'),
     '메일은 중개사별 하루 한 통 - 신고 기한(확정본·신고 전) · 잔금 3일 전(작성 중도) · 새 판으로 바뀐 앞 판은 뺀다');
  ok(메일[0].html.includes('잔금안내(이체한도·준비서류) 전입니다') && /알림 설정/.test(메일[0].text), '잔금 알림에 잔금안내 여부 · 메일에 알림 설정 안내');
  ok(불린.filter(x => /bk_agent/.test(x.u) && !/ext:settings->ext|settings->alert->duty/.test(decodeURIComponent(x.u))).every(x => /select=id,name,phone,user_id,alert:settings->alert&/.test(decodeURIComponent(x.u))),
     '중개사는 알림 설정만 꺼내 읽는다 - settings 통째(내 특약 문구 최대 200개)를 날마다 끌어오지 않는다');
  ok(카톡.length === 3 && 카톡.every(m => m.to === '01012345678' && m.kakaoOptions.templateId === 'KA01TP-SCHEDULE')
     && 카톡.some(m => m.kakaoOptions.variables['#{일정}'] === '실거래신고 기한 7일 전' && m.kakaoOptions.variables['#{물건}'] === '잠실 아파트')
     && 카톡.some(m => m.kakaoOptions.variables['#{일정}'] === '임대차 신고 기한 당일')
     && 카톡.some(m => m.kakaoOptions.variables['#{일정}'] === '잔금 3일 전' && m.kakaoOptions.variables['#{확인}'] === '잔금안내(이체한도·준비서류) 전입니다')
     && 카톡.every(m => ['#{이름}', '#{일정}', '#{날짜}', '#{물건}', '#{확인}'].every(k => String(m.kakaoOptions.variables[k] || '').length))
     && res.body.카톡 === 3, '카카오 알림톡은 일정 하나에 한 통 - 템플릿 변수 다섯(이름·일정·날짜·물건·확인)을 다 채운다');

  /* 설정 - 카카오 끄기 · 잔금 항목 끄기 */
  중개사들.A1.alert = { kakao: false, off: ['balance'] };
  메일 = null; 카톡 = []; res = 응답(); 불린 = [];
  await C.reportDueCron({ headers: { authorization: 'Bearer cron-secret', host: 'beaverknock.co.kr' } }, res);
  ok(카톡.length === 0 && 메일 && 메일.length === 1 && !메일[0].html.includes('잔금 사흘 전') && /2건/.test(메일[0].subject), '설정대로 - 카카오톡을 끄면 안 보내고, 끈 항목(잔금)은 메일에서도 뺀다');
  중개사들.A1.alert = null;
  delete process.env.SOLAPI_TPL_SCHEDULE; 카톡 = []; res = 응답();
  await C.reportDueCron({ headers: { authorization: 'Bearer cron-secret', host: 'beaverknock.co.kr' } }, res);
  ok(카톡.length === 0 && res.body.보냄 === 1, '심사 통과한 템플릿(SOLAPI_TPL_SCHEDULE)이 없으면 카카오톡은 건너뛰고 메일만');

  /* 0032 전 - track·settings 칸이 없으면 빼고 다시 읽는다 */
  let 첫번 = true;
  답 = (u, o) => /bk_contract/.test(u) ? (첫번 && /track/.test(u) ? (첫번 = false, new Response('{"code":"42703","message":"column bk_contract.track does not exist"}', { status: 400 })) : new Response(JSON.stringify(행), { status: 200 }))
    : /bk_agent/.test(u) ? (/settings/.test(u) ? new Response('{"code":"42703","message":"column bk_agent.settings does not exist"}', { status: 400 }) : 중개사답(u))
    : /admin\/users\/u1/.test(u) ? new Response(JSON.stringify({ email: 'agent1@example.com' }), { status: 200 })
    : /resend\.com\/emails\/batch/.test(u) ? (메일 = JSON.parse(o.body), new Response('{}', { status: 200 }))
    : new Response('{}', { status: 404 });
  메일 = null; res = 응답(); 불린 = [];
  await C.reportDueCron({ headers: { authorization: 'Bearer cron-secret', host: 'beaverknock.co.kr' } }, res);
  ok(res.code === 200 && 메일 && /3건/.test(메일[0].subject) && 불린.filter(x => /bk_contract\?/.test(x.u)).length === 2, '0032 전이어도 돈다 - track·settings 없이(설정은 모두 켬)');

  /* 1000건 넘게 걸리면 쪽으로 나눠 다 읽고, 알릴 중개사가 100명을 넘으면 100통씩 나눠 보낸다 */
  const 많은 = Array.from({ length: 1000 }, (_, i) => ({ id: 'm' + i, agent_id: 'A' + i, agent_user: 'u' + i, form: 'sale', status: 'sealed', title: 't' + i, cd: 며칠전(23) }));
  const 덤 = 많은.slice(0, 5).map(x => ({ ...x, id: x.id + 'b', agent_id: x.agent_id + 'b', agent_user: x.agent_user + 'b' }));
  const 묶음 = [];
  답 = (u, o) => /bk_contract/.test(u) ? new Response(JSON.stringify(/offset=0(&|$)/.test(u) ? 많은 : 덤), { status: 200 })
    : /bk_agent/.test(u) ? new Response(JSON.stringify((decodeURIComponent(u).match(/id=in\.\(([^)]*)\)/) || [, ''])[1].split(',').map(id => ({ id, user_id: 'u' + id.slice(1), name: 'n', phone: '' }))), { status: 200 })
    : /admin\/users\//.test(u) ? new Response(JSON.stringify({ email: 'a@example.com' }), { status: 200 })
    : /resend\.com\/emails\/batch/.test(u) ? (묶음.push(JSON.parse(o.body).length), new Response('{}', { status: 200 }))
    : new Response('{}', { status: 404 });
  process.env.CRON_SECRET = 'cron-secret'; process.env.RESEND_API_KEY = 'test';
  res = 응답(); 불린 = [];
  await C.reportDueCron({ headers: { authorization: 'Bearer cron-secret', host: 'beaverknock.co.kr' } }, res);
  ok(불린.filter(x => /bk_contract\?/.test(x.u) && x.m === 'GET' && !/track->>trash/.test(decodeURIComponent(x.u))).length === 2 && 불린.some(x => /bk_contract/.test(x.u) && x.m === 'GET' && /status=eq\.draft&track->>trash=lt\./.test(decodeURIComponent(x.u))) && res.body.대상 === 1005 && 불린.filter(x => /bk_agent/.test(x.u) && !/ext:settings->ext|settings->alert->duty/.test(decodeURIComponent(x.u))).length === 11, '1000건이 차면 다음 쪽을 더 읽는다 · 중개사는 100명씩 묻는다 · 휴지통 30일 지난 작성 중 계약서는 지운다');
  ok(묶음.length === 11 && 묶음.slice(0, 10).every(n => n === 100) && 묶음[10] === 5 && res.body.보냄 === 1005, '100통씩 나눠 보내 1005통 모두 보낸다');
  delete process.env.CRON_SECRET; delete process.env.RESEND_API_KEY;
  for (const k of ['SOLAPI_API_KEY', 'SOLAPI_API_SECRET', 'SOLAPI_PFID', 'SOLAPI_FROM', 'SOLAPI_TPL_SCHEDULE']) delete process.env[k];

  const 설정 = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  ok((설정.crons || []).some(c => c.path === '/api/feed?cron=report-due' && c.schedule === '0 0 * * *'), '예약 실행: 매일 UTC 0시(한국 9시) /api/feed?cron=report-due');
  const feed = fs.readFileSync(new URL('../api/feed.js', import.meta.url), 'utf8');
  ok(feed.indexOf("req.query.cron === 'report-due'") < feed.indexOf("if (req.method !== 'POST')"), '예약 실행 갈래는 POST 문 앞에 있다(GET 으로 온다)');
  ok(/case 'ct-reported':/.test(js) && /신고 안 한 확정본/.test(js) && /badge b-warn">신고 전/.test(js), '화면: 신고 마침 단추 · 목록 배지(신고 전/마침) · 대시보드 할 일');
}

/* ── 약관 · 처리방침 ── */
{
  const 약관 = fs.readFileSync(new URL('../terms.html', import.meta.url), 'utf8');
  const 방침 = fs.readFileSync(new URL('../privacy.html', import.meta.url), 'utf8');
  ok(/계약서 양식과 작성 · 인쇄 도구<\/b>는 작성을 돕기 위한 참고 자료/.test(약관) && /11월 5일 적용/.test(약관),
     '약관: 양식·도구만 제공하고 내용·신고 책임은 작성자 - 7일 전 게시(11/5 적용)');
  ok(/중개사 계약서 작성 도구<\/dt>/.test(방침) && /주민등록번호 뒷자리와 계좌번호는 저장하지 않습니다/.test(방침) && /생년월일\(주민등록번호 앞 여섯 자리\)/.test(방침) && /서버로 보내지 않으며/.test(방침) && /파트너 계정이 지워질 때 함께 파기/.test(방침) && /잔금일부터 5년<\/b>/.test(방침) && /의뢰 접수일\(매물장부에 올린 날\)부터 3년<\/b>/.test(방침) && /최대 8일<\/b>/.test(방침) && 방침.includes('2026년 12월 29일 적용') && /대화방에 올린 사진과 파일은 [^<]*<b>1년<\/b>이 지나면 먼저/.test(방침),
     '처리방침: 받는 것 · 받지 않는 것(주민번호·계좌) · 보관 기간을 적었다');
}

/* ── 양쪽에서 적기 · 필수 항목 · 임시저장 (2026-11-06 대표님) ── */
{
  ok(/id="ctPv">\$\{ct책상HTML\(doc\)\}/.test(js) && /box\.innerHTML = typeof html === 'string' \? html : ct보기HTML\(CT\.doc\);/.test(js) && /CT편집칸 = !ctSealed\(\) && CT\.mode !== 'extra';\s*try\{ return ct보기HTML\(doc\); \} finally \{ CT편집칸 = false; \}/.test(js),
     '바로 적는 칸은 PC 책상 미리보기에서만 - 인쇄 · 확정본 · 부속 서류는 종이 그대로');
  ok(/if\(pv\.contains\(document\.activeElement\)\)\{ CT\.pvStale = true; return; \}/.test(js),
     '오른쪽 서류에서 적는 중에는 미리보기를 다시 그리지 않는다(커서 지킴)');
  ok(/ctSet\(CT\.doc, path, 글\); const L = 왼\('ct:' \+ path\); if\(L\) L\.value = 글;/.test(js) && /const L = 왼\('ct\$:' \+ path\); if\(L\) L\.value = n \? comma\(String\(n\)\) : '';/.test(js),
     '오른쪽에서 적은 값은 왼쪽 칸에도 같은 글로 들어간다');
  const 읽기 = new Function(js.slice(js.indexOf('function ct날짜읽기'), js.indexOf('/* 책상 미리보기')) + 'return ct날짜읽기;')();
  ok(읽기('2026년 3월 5일') === '2026-03-05' && 읽기('2026.3.5') === '2026-03-05' && 읽기('20260305') === '2026-03-05'
     && 읽기('') === '' && 읽기('2026년 3') === null && 읽기('2026-02-30') === null, '서류에 적은 날짜 - 여러 모양을 읽고, 덜 적은 것은 그대로 둔다');
  ok(/case 'ct-seal': \{[\s\S]{0,300}if\(빠짐\.length\)\{ CT\.req = true;/.test(js) && /case 'ct-seal-go': \{\s*S\.modal = null;\s*if\(CT\.doc && ct필수빠짐\(\)\.size\)/.test(js),
     '필수 칸이 비면 확정 창을 열지 않고 빠진 칸을 보여 준다 (확정하기 직전에도 다시 본다)');
  ok(/\['deal\.down', '계약금'\]/.test(js) && /\['contractDate', '계약일'\]/.test(js) && /\['broker\.regNo', '중개사무소 등록번호'\]/.test(js) && /data-act="ct-req-go"/.test(js),
     '필수 항목 목록과 빠진 칸으로 가는 안내 단추');
  ok(/'임시저장'/.test(js) && /function ct자동저장\(\)/.test(js) && js.includes('if(!CT.id && !ct소재지있음(CT.doc.property)) return;'),
     '임시저장 단추 + 멈춘 뒤 자동 임시저장(새 계약서는 소재지를 넣은 뒤부터)');
}

/* ── 기존 계약서 복사 · 진행률 · 목록 거르기 (2026-11-06 파트너 기획) ── */
{
  ok(/const CT_복사칸 = \[\['property', [^\]]+\], \['parties', [^\]]+\], \['specials', [^\]]+\], \['deal', [^\]]+\]\];/.test(js) && /const ct복사할 = \(\) => CT\.copyParts \|\| \['property', 'parties', 'specials'\];/.test(js),
     '복사 - 목적물 · 당사자 · 특약은 기본으로 가져오고 금액 · 날짜는 고를 때만');
  ok(/const d = ctNewDoc\(원\.form, null, \{ cat: 원\.cat, sub: 원\.sub, use: 원\.use, ec: 원\.ec, priv: 원\.priv, deal: 원\.deal && 원\.deal\.type \}\);/.test(js) && /CT\.dirty = true; CT\.mode = 'edit'; ctGo\('#\/partner\/contract\/new'\);\s*toast\(`지난 계약서에서/.test(js),
     '복사는 같은 양식의 새 계약서(사무소 칸 · 조항은 지금 값) - 원래 계약서는 그대로');
  ok(/종류\('copy', '기존 계약서 복사'/.test(js) && /data-act="\$\{갱신고르기 === 'copy' \? 'ct-copy'/.test(js) && /data-act="ct-copy-this"/.test(js),
     '복사 시작 - 계약서 작성의 ‘기존 계약서 복사’ · 작성 화면의 ‘복사해서 새로’');
  ok(/function ct진행HTML\(\)/.test(js) && /\$\{ct진행HTML\(\)\}\$\{ct필수안내HTML\(\)\}/.test(js) && /칸\.classList\.add\('ct-just'\)/.test(js),
     '진행률(필수 항목 n / m) · 왼쪽에서 고친 칸은 서류에서 잠깐 노랗게');
  ok(/function ct요약HTML\(전체\)/.test(js) && /CT\.qs === 'unrep' \? r\.status === 'sealed' && ct신고\(r\) && !r\.reported_at/.test(js) && /CT\.qp === 'next'\) return d >= 오늘 && d <= ct날더하기\(오늘, 30\)/.test(js),
     '목록 - 요약 카드 · 신고 전 · 종류 · 기간(고친 날 · 계약일 · 잔금일) 거르기');
}

/* ── 서식 자료실 · 입력 도우미 · 사무소 기본값 · 토지거래허가 흐름 (2026-11-06 파트너 기획) ── */
{
  ok(/\['#\/partner\/contracts\/forms', '서식 자료실', 'doc', 'ctf'\]/.test(js) && /function ct빈서식HTML\(kind, key\)/.test(js) && /case 'ctf-print': \{ const \[k, key\] = String\(v\)\.split\('\|'\); if\(k === 'ex' && !exh준비됐나\(\{ form: key \}\)\) return true; return ctPrint\(ct빈서식HTML\(k, key\)\); \}/.test(js),
     '서식 자료실 - 계약서 · 확인·설명서 · 기타 서식 빈 양식을 인쇄 · PDF');
  ok(/CT\.mode = 앞\.mode; CT\.extraTab = 앞\.tab; CT\.extraRc = 앞\.rc; CT\.track = 앞\.track;/.test(js), '빈 부속 서류를 그린 뒤 지금 계약서의 탭 · 부속 값은 그대로 돌려놓는다');
  ok(/function ct입력값\(doc\)/.test(js) && /data-act="ct-hb-open"/.test(js) && /https:\/\/irts\.molit\.go\.kr/.test(js) && /case 'ctk-ec':/.test(js),
     '한방 · 전자계약 입력 도우미 - 입력 순서대로 칸마다 복사 · 전자계약 표시');
  ok(/const EX_사무소칸 = \['ex\.taxType', 'ex\.trust', 'ex\.jointMortgage', 'ex\.smallRange', 'ex\.smallAmt'/.test(js) && /djSend\(\{ op:'put', name: EX_사무소이름, road: '', v: 값 \}\)/.test(js) && /DJ\.list\.filter\(d => d\.name !== EX_사무소이름\)/.test(js),
     '확인·설명서 사무소 기본값 - 단지 목록의 한 줄로 저장, 단지 목록에는 안 보인다 · 새 확인·설명서 빈칸에 저절로');
  ok(/const ex색안내 = /.test(js) && /CT\.filled2 && CT\.filled2\.has\(path\) \? ' dj' : ''/.test(js), '확인·설명서 칸 색 - 서류에서(남색) · 단지 · 기본값에서(보라)');
  ok(/const CT_허가단계 = \[\['permitPaid', '약정금 입금'\], \['permitAgreed', '약정'\], \['permitApplied', '허가 신청'\], \['permitOk', '허가 승인'\]\];/.test(js)
     && /if\(신청 && !t\.permitOk\) out\.push\(\{ k: 'permitExpect'/.test(js),
     '토지거래허가 흐름 - 약정금 입금 → 약정 → 허가 신청 → 허가 승인 · 승인되면 승인 예정일 알림은 멈춘다');
  ok(JSON.stringify(C.trackCheck({ permitPaid: '2026-11-01', permitAgreed: '2026-11-02', permitOk: '2026-11-20', ec: true, hb: true })) === JSON.stringify({ permitPaid: '2026-11-01', permitAgreed: '2026-11-02', permitOk: '2026-11-20', hb: true, ec: true })
     && C.trackCheck({ permitOk: '11월' }) === null, '서버도 허가 단계 날짜 · 전자계약 표시를 받는다(날짜 모양만)');
}

/* ── 중개보수 상한 · 확정 전 점검 더 (2026-11-06 파트너 기획) ── */
{
  const 몸 = js.slice(js.indexOf('const EX_주택매매'), js.indexOf('/* ── 사무소 기본값 (2026-11-06'));
  const 보수 = new Function('comma', 몸 + 'return ex보수;')(s => String(s).replace(/\B(?=(\d{3})+(?!\d))/g, ','));
  const 상 = d => 보수(d).상한;
  ok(상({ form:'explain-home', deal:'매매ㆍ교환', ex:{ price: 650000000 } }) === 2600000 && 상({ form:'explain-home', deal:'매매ㆍ교환', ex:{ price: 1.6e8 } }) === 800000
     && 상({ form:'explain-home', deal:'매매ㆍ교환', ex:{ price: 3e7 } }) === 180000 && 상({ form:'explain-home', deal:'매매ㆍ교환', ex:{ price: 1e9 } }) === 5000000,
     '주택 매매 상한 - 6.5억 0.4% · 1.6억 0.5%(한도 80만) · 3천 0.6% · 10억 0.5%');
  ok(상({ form:'explain-home', deal:'임대', ex:{ price: 5e8 } }) === 1500000 && 상({ form:'explain-home', deal:'임대', ex:{ price: 1e7, rentM: 200000 } }) === 120000
     && 상({ form:'explain-home', deal:'임대', ex:{ price: 2e7, rentM: 500000 } }) === 280000,
     '주택 임대 상한 - 5억 0.3% · 월세 환산(5천 미만이면 ×70, 아니면 ×100)');
  ok(상({ form:'explain-home', house:'주거용 오피스텔', deal:'임대', ex:{ price: 2e8 } }) === 800000 && 상({ form:'explain-biz', deal:'매매ㆍ교환', ex:{ price: 1e9 } }) === 9000000,
     '오피스텔 임대 0.4% · 주택 외 0.9% 이내');
  ok(/const 없음 = 소유\.filter\(n => !이름들\.includes\(n\)\);/.test(js) && /CT\.list\.some\(r => r\.ci === CT\.id\)/.test(js) && /ci:doc->>contractId/.test(fs.readFileSync(new URL('../api/_contract.js', import.meta.url), 'utf8')),
     '확정 전 점검 - 등기부 소유자 대조 · 확인·설명서를 만들었는가(목록의 contractId)');
  ok(/const ct금액넘침 = D =>/.test(js), '계약금 + 중도금이 대금보다 크면 잔금 칸 아래 빨갛게');
}

/* ── 레이아웃 그대로 더한 것 (2026-11-06) ── */
{
  ok(js.includes('<div class="ct-rw"><button type="button" class="ct-row"') && js.includes("단('ct-copy', id, '복사'") && js.includes("${갱신고르기 ? '' : ct행단추(r)}") && css.includes('.ct-rw:hover .ct-rcopy,.ct-rcopy:focus-visible{opacity:1;pointer-events:auto}'),
     '목록 줄마다 복사 - 줄 모양은 그대로, 올리거나 Tab 하면 오른쪽 끝에');
  ok(js.includes('function ct구획(doc, 앞)') && (js.match(/\$\{ct구획\(doc, \[/g) || []).length === 5, '카드 제목 옆 단계 표시(완료 · n칸 남음) - 목적물 · 금액 · 기간 · 당사자 · 사무소');
  ok(js.includes('const ct담당고르기 = ') && /staff:doc->broker->>staff/.test(fs.readFileSync(new URL('../api/_contract.js', import.meta.url), 'utf8')), '담당 거르기 - 계약서의 소속공인중개사 이름');
  ok(js.includes("case 'ctk-pi':") && JSON.stringify(C.trackCheck({ piAt: '2026-11-06' })) === '{"piAt":"2026-11-06"}', '개인정보 동의서 받음 - 날짜로 기록 · 목록에 표시');
}

/* ── 초안 의견 · track 판 번호 (2026-11-06) ── */
{
  const 응답 = () => { const r = { code: 0, body: null }; r.status = c => (r.code = c, r); r.json = b => (r.body = b, r); return r; };
  let 불린 = [], 지금 = { track: null, status: 'draft' };
  globalThis.fetch = async (u, o = {}) => { 불린.push({ u: String(u), m: o.method || 'GET', b: o.body });
    return (o.method || 'GET') === 'GET' ? new Response(JSON.stringify([지금])) : new Response('[{"id":"x"}]'); };
  process.env.BK_URL = 'https://x.supabase.co'; process.env.BK_SECRET_KEY = 'k';
  const id = '33333333-3333-3333-3333-333333333333', tok = C.초안표(id, 0);
  const 보내 = async (b, t = tok, ip = '9.9.9.' + Math.floor(Math.random() * 200)) => { const res = 응답(); 불린 = []; await C.draftNote({ query: { draft: t }, headers: { 'x-forwarded-for': ip } }, res, b); return res; };
  let res = await 보내({ who: '매수인', name: '김비버', text: '잔금일을 바꿔 주세요' });
  let 패 = 불린.find(x => x.m === 'PATCH'), 몸 = 패 && JSON.parse(패.b).track;
  ok(res.code === 200 && 몸 && 몸.notes.length === 1 && 몸.notes[0].who === '매수인' && 몸.notes[0].text === '잔금일을 바꿔 주세요' && 몸.tv === 1 && !/agent_id/.test(패.u),
     '초안 의견 - 표가 맞으면 로그인 없이 track 에 쌓인다(판 번호 1)');
  ok((await 보내({ who: '아무개', text: 'x' })).code === 400 && (await 보내({ who: '매수인', text: '' })).code === 400 && (await 보내({ who: '매수인', text: '900101-1234567' })).code === 400,
     '보내는 분 고르기 · 빈 의견 · 주민번호는 거절');
  지금 = { track: { shareN: 2, tv: 5 }, status: 'draft' };
  res = await 보내({ who: '매수인', text: '확인' });
  ok(res.code === 404 && !불린.some(x => x.m === 'PATCH'), '끊긴 링크(링크 번호가 다름)로는 의견을 못 남긴다');
  지금 = { track: { tv: 5 }, status: 'sealed' };
  res = await 보내({ who: '매수인', text: '확인' });
  ok(res.code === 409 && !불린.some(x => x.m === 'PATCH'), '확정본에는 의견을 못 남긴다');
  /* 중개사 일정 저장은 의견을 덮지 않는다 · 읽은 판 그대로일 때만 */
  지금 = { track: { tv: 3, notes: [{ i: 'abcdef0123', at: '2026-11-06T10:00', who: '매도인', name: '', text: '확인했습니다' }] } };
  const agent = { id: '11111111-1111-1111-1111-111111111111', role: 'agent' };
  res = 응답(); 불린 = [];
  await C.contractRoute({}, res, agent, { id: 'u' }, { what: 'contract-track', id, track: { guideAt: '2026-12-10', notes: [], tv: 99 } });
  패 = 불린.find(x => x.m === 'PATCH'); 몸 = JSON.parse(패.b).track;
  ok(res.code === 200 && 몸.notes.length === 1 && 몸.tv === 4 && /track-%3E%3Etv=eq\.3|track->>tv=eq\.3/.test(패.u), '중개사 저장은 서버의 의견을 그대로 두고 판 번호 3 → 4');
  res = 응답(); 불린 = [];
  await C.contractRoute({}, res, agent, { id: 'u' }, { what: 'contract-note', id, op: 'read-all' });
  ok(JSON.parse(불린.find(x => x.m === 'PATCH').b).track.notes[0].read === true, '모두 읽음');
  res = 응답(); 불린 = [];
  await C.contractRoute({}, res, agent, { id: 'u' }, { what: 'contract-note', id, op: 'del', i: 'abcdef0123' });
  ok(!JSON.parse(불린.find(x => x.m === 'PATCH').b).track.notes, '의견 지우기');
  ok(js.includes('function dr의견칸(R)') && js.includes("case 'ct-note-read':") && js.includes('ct안읽은의견(r.track)'), '화면 - 초안 의견 칸 · 받은 의견 · 목록 · 대시보드 표시');
}

/* ── 화면 붙은 자리 ── */
{
  ok(/@media print\{[\s\S]*@page\{size:A4/.test(html) && /html\.printing-ct body > \*:not\(#ctPrint\)\{display:none!important\}/.test(html),
     '인쇄는 A4 · 문서만 찍는다(앱은 감춘다)');
  ok(/\$\{계약막힘\(\)\?'':`<a data-go="#\/partner\/contracts"/.test(js), '위 메뉴의 계약서 탭은 소유자·시행사 · 중개보조원에게 없다');
  ok(/\.\.\.\(계약막힘\(\)\?\[\]:\[\['#\/partner\/contracts','계약서','ct'\]\]\)/.test(js), '휴대폰 아래 탭도 중개사에게만 - 다섯 칸을 넘지 않는다');
  ok(/p\.status==='selected' && !계약막힘\(\) \? `<button class="btn pri sm" data-act="ct-from"/.test(js), '연결된 제안에만 "계약서 만들기" 가 있다');
  ok(/ADDR\.for === 'ct-addr' && CT\.doc[\s\S]{0,200}admCd: a\.admCd/.test(js), '주소 검색으로 고르면 법정동코드까지 담는다');
  ok(/if\(k\.startsWith\('ct'\) && ctInput\(el, k\)\) return;/.test(js), '계약서 칸은 글자마다 다시 그리지 않는다');
  ok(/저장하지 않은 고침이 있습니다/.test(js) && /addEventListener\('beforeunload'/.test(js), '저장하지 않고 떠나면 묻는다(화면 이동·창 닫기)');
  ok(/const 스스로 = CT\.건너뜀 === h; CT\.건너뜀 = null;\s*if\(!스스로 && S\.lastRoute && S\.lastRoute\.startsWith\('#\/partner\/contract\/'\) && h !== S\.lastRoute/.test(js)
     && /CT\.doc = exNewDoc\(원\);[\s\S]{0,400}CT\.dirty = true; CT\.mode = 원\.src \? 'edit' : 'scan'; ctGo\('#\/partner\/contract\/new'\)/.test(js),
     '다른 계약서로 옮겨 가도 묻는다 - 화면이 새 문서를 들고 가는 길(ctGo)만 묻지 않는다');
  ok(/function ctDirty\(\)\{ CT\.dirty = true; CT\.rev = \(CT\.rev \|\| 0\) \+ 1;/.test(js) && /CT\.dirty = true; CT\.rev = \(CT\.rev \|\| 0\) \+ 1;\n  \}/.test(js),
     '고칠 때마다 판 번호가 오른다(글자·주소 검색 모두)');
  ok(/h==='#\/partner\/proposals' && S\.agent && !계약막힘\(\)\) ctLoadList\(\)/.test(js) && /if\(!CT\.list\) await ctLoadList\(true\);/.test(js),
     '제안 화면에서도 계약서 목록을 받고, 모르면 받아 본 뒤에 만든다');
  /* 2026-10-29 대표님: Lounge 계약서처럼 - 왼쪽 입력 판 | 오른쪽 책상 위 A4, 칸은 값 길이만큼, 빽빽하게 */
  ok(/if\(!isMo\(\)\)\{\s*const 신고면[\s\S]{0,200}const 판 = CT\.mode === 'scan' && !잠김 && ct배치\(\) !== 'info' \? ctScanHTML\(\) : CT\.mode === 'plan' && !F\.explain \? ctPlanHTML\(doc\) : CT\.mode === 'extra' && !F\.explain \? ctExtraHTML\(doc\) : 신고면 \? ctReportSide\(doc\) : \(잠김 \? '' : ctScanBanner\(\)\) \+ \(F\.explain \? exEditor\(doc\) \+[\s\S]{0,260}: ctFormHTML\(doc\)\);/.test(js)
     && /return ctDeskShell\(doc, 판, 신고면\);/.test(js) && /\$\{ctFormHTML\(doc\)\}/.test(js),
     'PC 는 입력 판 | 미리보기 한 화면(계약서·확인·설명서·신고 도우미 모두), 휴대폰은 같은 입력 구획을 카드로 쌓는다');
  /* 2026-11-05 - 부속 서류 탭에서는 고른 서류(영수증·정산서·인계 확인서)를, 그 밖에는 계약서를 그린다(ct보기HTML) */
  ok(/<div class="ctx-desk" id="ctDesk"><div class="ct-sheet" id="ctPv">\$\{ct책상HTML\(doc\)\}<\/div><\/div>/.test(js)
     && /function ct보기HTML\(doc\)\{[\s\S]{0,120}if\(CT\.mode !== 'extra' \|\| F\.explain\) return ctDocHTML\(doc\);/.test(js)
     && /function ctDirty\(\)\{ CT\.dirty = true; CT\.rev = \(CT\.rev \|\| 0\) \+ 1; ctPvRefresh\(\);/.test(js),
     '미리보기는 늘 떠 있고, 칸을 고칠 때마다(잠깐 멈추면) 다시 그린다');
  ok(/\.ctx-body\{[^}]*grid-template-columns:minmax\(378px,450px\) minmax\(0,1fr\)/.test(css) && /\.ctx-scroll\{[^}]*overflow-y:auto/.test(css)
     && /\.ctx-side \.ct-grid\{grid-template-columns:repeat\(12,minmax\(0,1fr\)\)/.test(css) && /const w = opt\.w \|\| \(opt\.wide \? 12 : money \|\| opt\.type === 'date' \? 4 : 6\);/.test(js),
     '입력 판은 고정 폭·안에서만 내려가고, 칸은 12칸 격자에서 값 길이만큼(금액·날짜 4칸, 주소 12칸)');
  ok(/\.ctx-side \.inp\{min-height:32px;height:32px/.test(css) && /\.ctx-side \.ct-sec\{padding:10px 0;gap:6px;/.test(css), '빽빽하게 - 칸 키 32px · 구획 위아래 10px');
  ok(/\.ctx-side \.ct-grid > :is\(\.w12,\.wide,\.ex-pick,\.ex-enote,p\)\{grid-column:1\/-1\}/.test(css) && /class="ct-f wide w12"><span class="lab">내용<\/span><textarea/.test(js),
     '긴 글 칸(확인·설명서 내용)은 판 폭을 다 쓴다 - 6칸으로 좁아지지 않게');
  ok(/\.btn\.tool\{background:var\(--white\);border-color:var\(--n300\);color:var\(--n900\)\}/.test(css) && /\.btn\[disabled\]\{[^}]*color:var\(--n500\)!important/.test(css),
     '단추 가독성 - 도구 단추는 흰 면·진한 글자(주 동작 보라와 갈림), 막힌 단추 글자는 n500(4.5:1)');
  /* 창이 낮으면 바깥이 스크롤돼 미리보기 머리(인쇄 단추 줄)가 위로 잘렸다 - 창 높이에 딱 맞추고 배지 줄은 머리 줄 안으로 */
  ok(/body:not\(\.mo\) \.ctx-scr \.ptop\{display:none\}/.test(css) && /body:not\(\.mo\) \.ctx-scr\{height:100vh;height:100dvh;overflow:hidden\}/.test(css)
     && /\.ctx\{[^}]*height:100dvh;/.test(css) && !/\.ctx\{[^}]*min-height:560px/.test(css) && !/margin-top:-28px/.test(css) && js.includes('<span class="ctx-badge">${agentBadge()}${S.user ? userMenu({ admin: true }) : \'\'}</span>'),
     'PC 계약서 화면은 창 높이에 딱 맞는다(최소 높이·음수 여백 없음) - 바깥 스크롤로 미리보기 머리가 잘리지 않는다');
  /* 미리보기 - 상자 한 겹(바깥 흰 카드 없음), 도구 줄 단추가 줄 높이 안에(40px 단추가 46px 줄에서 잘려 보였다) */
  ok(/\.ctx-scr \.ctx-view\{gap:6px;background:transparent;border:0;border-radius:0;box-shadow:none;overflow:visible\}/.test(css)
     && /\.ctx-vh\{display:flex;align-items:center;gap:10px;flex-wrap:nowrap;min-height:30px;padding:0 2px\}/.test(css) && /\.ctx-vh \.btn\.sm\{min-height:30px;/.test(css)
     && /\.ctx-vn\{[^}]*text-overflow:ellipsis\}/.test(css) && /\.ctx-desk \.ct-sheet\{margin:0 auto;padding:36px 50px;/.test(css),
     '미리보기는 책상 위 종이 한 장 · 도구 줄은 한 줄(설명이 먼저 줄어든다) · 화면용 종이 여백을 줄였다');
  /* 고른 칩에 마우스를 올리면 글자가 사라졌다 - hover 규칙이 .chip.on 을 이겨 옅은 바탕 + 흰 글자 */
  ok(/\.chip\.on:not\(:disabled\):hover\{background:var\(--ind700\);border-color:var\(--ind700\);color:#fff\}/.test(css)
     && css.indexOf('.chip.on:not(:disabled):hover') > css.indexOf('.chip:not(:disabled):hover'), '고른 칩은 마우스를 올려도 진한 보라 + 흰 글자 (뒤에 적어 이긴다)');
  /* 입력 판은 옆으로 밀리지 않는다 - 신고 도우미의 띄어쓰기 없는 긴 특약이 판을 1000px 넘게 밀었다 */
  ok(/\.ctx-scroll\{[^}]*overflow-y:auto;overflow-x:hidden;/.test(css) && /\.rp-row\{display:grid;grid-template-columns:minmax\(120px,190px\) minmax\(0,1fr\) auto;/.test(css)
     && /#app \.rp-v\{overflow-wrap:anywhere;min-width:0\}/.test(css) && /\.ctx-side \.ct-grid > \*, \.ctx-side \.ex-row > \*\{min-width:0;max-width:100%\}/.test(css),
     '입력 판 가로 스크롤 막음 · 신고 도우미 값은 어디서든 접힌다 · 칸은 판 폭을 넘지 않는다');
  /* 리뷰 3차 - 미리보기가 인쇄본과 갈라졌다(줄간격·본문 폭) */
  ok(/:where\(#app\) :where\(p,li,dd,blockquote\):where\(:not\(\[class\]\)\):where\(:not\(:is\(\.ctdoc,\.exdoc\) \*\)\)\{line-height:1\.65\}/.test(css),
     '문단 기본 줄간격은 클래스 없는 문단에만 · 계약서·확인·설명서 문서 안은 빼서 인쇄(1.6)와 같다');
  {
    /* 화면 종이 본문 폭 = 794 - 좌우 여백 × 2, 인쇄 본문 폭 = (210 - 13×2)mm */
    const 좌우 = +(css.match(/\.ctx-desk \.ct-sheet\{margin:0 auto;padding:\d+px (\d+)px;/) || [])[1];
    const 인쇄 = (210 - 2 * +(css.match(/@page\{size:A4;margin:\d+mm (\d+)mm\}/) || [])[1]) * 96 / 25.4;
    ok(좌우 && Math.abs((794 - 2 * 좌우) - 인쇄) <= 8, `화면 종이 본문 폭(${794 - 2 * 좌우}px)이 인쇄 본문 폭(${Math.round(인쇄)}px)과 8px 안 - 줄바꿈이 같다`);
  }
  ok(!/#app \.rp-v\{[^}]*break-all/.test(css), '신고 도우미 값은 어절 안을 끊지 않는다(넘칠 때만 끊는다)');
  /* 2026-10-29 리뷰 2차 */
  ok(/CT\.dirty = false; CT\.doc = null; CT\.id = null; CT\.row = null;/.test(js), '나가기를 고르면 버린 고침을 메모리에서도 버린다 - 다시 열면 서버 판');
  ok(/case 'ct-kind': if\(CT\.doc && !ctSealed\(\)\)/.test(js) && /case 'ct-vat': if\(CT\.doc && !ctSealed\(\)\)/.test(js) && /case 'ct-deal': if\(CT\.doc && !ctSealed\(\)\)/.test(js)
     && /'ct-kind', false, 잠김\)/.test(js) && /data-v="\$\{esc\(v\)\}" \$\{off\?'disabled':''\}/.test(js),
     '확정본은 칩(계약 종류·전월세·부가세)으로도 못 바꾼다 - 처리기도 막고 칩도 꺼 둔다');
  ok(/const 판 = CT\.rev \|\| 0;\s*CT\.saving = true; render\(\);/.test(js) && /if\(\(CT\.rev \|\| 0\) !== 판\)\{ const id = CT\.id; CT\.id = null; ctOpen\(id\);/.test(js),
     '확정하는 사이 적은 것이 있으면 확정 뒤 확정본을 다시 불러와 화면·인쇄를 확정본과 맞춘다');
  ok(/r\.proposal_id === v && r\.status === 'draft' && !\(CT_FORMS\[r\.form\] \|\| \{\}\)\.explain/.test(js), "제안의 '계약서 만들기' 는 확인·설명서 초안을 열지 않는다");
  ok(/F\.explain \? exEditor\(doc\) \+ \(잠김\|\|!CT\.id \? '' : `<button class="tapx" data-act="ct-trash-cur"/.test(js), 'PC 에서도 확인·설명서를 휴지통으로 옮길 수 있다');
  ok(/const 자리 = CT\.스크롤키 === 키 && CT\.스크롤문서 === doc \?/.test(js) && !/const 키 = \(CT\.id \|\| 'new'\)/.test(js), '스크롤 자리는 문서에 붙는다 - 처음 저장·확정해도 맨 위로 튀지 않는다');
  ok(/if\(새것 && \(location\.hash \|\| ''\)\.startsWith\('#\/partner\/contract\/'\)\) history\.replaceState/.test(js), '저장 중에 화면을 떠났으면 계약서 화면으로 끌고 오지 않는다');
  ok(/if\(n\)\{ 확인창\(`서식을 바꾸면 \$\{n\}칸의 값이 지워집니다`/.test(js) && /\.then\(바꿈 => \{ if\(바꿈 && CT\.doc/.test(js) && /서식을 바꾸면 새 서식에 없는 칸의 값은 지워집니다/.test(js),
     '서식 바꾸기 - 지워질 값이 있으면 사이트의 묻는 창으로 먼저 묻고(2026-10-30, 브라우저 기본 창 대신), 안내 문구도 동작과 같다');
  {
    const d = M.exNewDoc(null, 'explain-home'); d.property.bldUse = '아파트'; d.property.bldArea = '84'; d.ex.guard = '있음';
    const 잃음 = M.exLost(d, 'explain-land'); M.exSwitch(d, 'explain-land');
    ok(잃음 >= 2 && d.property.bldUse === '' && d.property.bldArea === '' && 'landCat' in d.property, '토지 서식으로 바꾸면 건물 칸도 지우고(지문에 안 남게), 지울 개수를 먼저 센다');
  }
  ok(/data-act="ct-reload">다시 불러오기/.test(js) && /case 'ct-reload': ctLoadList\(true\)/.test(js), '목록을 못 불러오면 "다시 불러오기" 가 있다');
  ok(/const 열람 = 진짜\.filter\(열람됨\)/.test(js) && /const viewed = P\.filter\(열람됨\)/.test(js) && /const 열람됨 = p => \['viewed','selected','rejected'\]/.test(js),
     '대시보드와 성과 화면이 같은 셈으로 열람을 센다(관심 없음도 연 것)');
  /* 메뉴가 여섯 칸이 되면서 1024px 에서 '로그아웃' 이 밖으로 밀렸고, 한 줄로만 묶자 800px 에서 줄 전체가 넘쳤다 */
  ok(/\.nav \.items a\{white-space:nowrap\}/.test(css) && /@media \(max-width:1279px\)\{ \.nav \.items a\{padding:8px 9px\} \.nav-office\{display:none\} \}/.test(css)
     && /@media \(max-width:1179px\)\{ \.nav \.items\{min-width:0;flex:1 1 auto;overflow-x:auto/.test(css),
     '좁은 데스크톱: 메뉴 글자는 안 접고, 1279px 이하는 칸을 줄이고 사무소 이름을 감추고, 1179px 이하는 메뉴 줄을 옆으로 민다');
  ok(/켜짐 = 줄 && 줄\.querySelector\('a\.on'\)[\s\S]{0,200}줄\.scrollLeft \+=/.test(js), '메뉴 줄이 밀려도 켜진 탭이 보이게 맞춘다');
  ok(/body\.mo \.ct-mb1,body\.mo \.ct-mb2\{display:flex;gap:8px\}/.test(css) && /body\.mo \.ct-long\{display:none\}/.test(css) && /body\.mo \.ct-more-p \.ct-long\{display:inline\}/.test(css)
     && js.includes('<details class="ct-more"><summary class="btn sec sm">더보기</summary>') && /const 더 = \[[\s\S]{0,900}data-act="ct-plan"[\s\S]{0,900}data-act="ct-explain"/.test(js),
     '휴대폰 계약서 위 단추는 늘 쓰는 것 한 줄 + 저장·확정 한 줄, 나머지는 더보기 (2026-11-22 - 네 줄로 쌓이지 않게)');
  ok(/body\.mo \.ct-subnav\{flex-wrap:nowrap;overflow-x:auto/.test(css) && js.includes("for(const 줄 of app.querySelectorAll('.opsNav, .ct-subnav'))"), '휴대폰 계약서 메뉴는 한 줄로 밀어 보고 고른 칸이 보이게 맞춘다');
}

/* ── 계약서 종류 (2026-10-30 대표님 '계약서 종류 전체 목록') ── */
{
  /* 2026-11-24 국토교통부 전자계약 분류로 (파트너) */
  ok(M.CT_CATS.map(c => `${c.grp}:${c.k}`).join() === '부동산계약서:realty,부동산계약서:multi,표준계약서:std,표준계약서:shop,표준계약서:private,그 밖의 계약서:presale,그 밖의 계약서:union,그 밖의 계약서:sublease',
     '종류 - 부동산계약서 · 표준계약서 · 그 밖의 계약서 세 묶음(권리양도양수 · 상가권리금은 뺐다)');
  ok(M.CT_CATS[0].uses.join() === 'home,biz,land,etc' && M.CT_CATS[0].deals.join() === '매매,전세,월세', '부동산 - 용도 넷 + 거래유형 매매 · 전세 · 월세(연세는 뺐다)');
  ok(M.CT_CATS[5].subs.map(M.CT_CATS[5].name).join() === '분양권(아파트),분양권,분양권(오피스텔),분양권(주상복합),분양권(상가)' && !M.CT_CATS[5].deals,
     '분양권 - 세부 종류 다섯(거래유형 없음)');
  ok(M.CT_CATS[7].uses.join() === 'home,biz' && M.CT_CATS[7].deals.join() === '전세,월세', '전대차 - 주거용 · 비주거용 + 전세 · 월세');
  /* 전자계약 양식 - 용도별 제목 · 조항 · 부동산의 표시 */
  const 주거매매 = M.ctNewDoc('sale', null, { cat: 'realty', use: 'home' }), 토지매매e = M.ctNewDoc('sale', null, { cat: 'realty', use: 'land' });
  const 비주거임대 = M.ctNewDoc('lease', null, { cat: 'realty', use: 'biz', deal: 'monthly' }), 주거임대 = M.ctNewDoc('lease', null, { cat: 'realty', use: 'home', sub: '아파트', deal: 'jeonse' });
  const 재단임대 = M.ctNewDoc('lease', null, { cat: 'realty', use: 'etc', deal: 'monthly' }), 비주거전대 = M.ctNewDoc('sublease', null, { cat: 'sublease', use: 'biz', deal: 'monthly' });
  ok(M.ctTitle(주거매매) === '부동산(주거용) 매매 계약서' && M.ctTitle(비주거임대) === '부동산(비주거용) 임대차 계약서' && M.ctTitle(비주거전대) === '부동산(비주거용) 전대차 계약서'
     && M.ctTitle(재단임대) === '부동산(입목·광업재단·공장재단) 임대차 계약서', '전자계약 제목 - 부동산(용도) 매매 · 임대차 · 전대차 계약서');
  ok(주거매매.sub === '주택' && 비주거임대.sub === '건물' && 주거임대.sub === '아파트' && M.ct신고(주거임대) && !M.ct신고(비주거임대) && M.ct군(비주거임대) === 'shop',
     '세부 종류를 안 고르면 용도의 기본값 - 신고 · 주택/상가 판단은 그대로');
  ok(주거매매.clauses.map(c => c.title).join() === '제한물권 등의 소멸,지방세 등,계약의 해제,채무불이행과 손해배상,중개보수,중개보수 외,중개대상물확인·설명서 교부 등',
     '매매 - 전자계약 제3~9조');
  const 임h = M.ctDocHTML(비주거임대), 주h = M.ctDocHTML(주거임대), 매h = M.ctDocHTML(주거매매), 토h = M.ctDocHTML(토지매매e), 재h = M.ctDocHTML(재단임대), 전h = M.ctDocHTML(비주거전대);
  ok(/3기의 차임액에 달하거나 제3조를 위반하였을 때/.test(임h) && /2기의 차임액에 달하거나 제3조를 위반하였을 때/.test(주h), '임대 해지 - 비주거 3기 · 주거 2기, 제3조를 가리킨다');
  ok(/<b>제1조\(목적\)<\/b> 위 부동산의 매매에 대하여 매도인과 매수인은 합의에 의하여/.test(매h) && /<b>제2조\(소유권 이전 등\)<\/b> 매도인은 매매대금의 잔금 수령과 동시에/.test(매h)
     && /<b>제9조\(중개대상물확인·설명서 교부 등\)<\/b>/.test(매h) && /<b>제2조\(존속기간\)<\/b>/.test(주h), '제1조(목적) · 제2조 · 제9조까지 전자계약 순서');
  ok(/전세 <span class="ct-box">✔<\/span> &nbsp; 월세 <span class="ct-box"><\/span>/.test(주h) && !/신규 계약/.test(주h) && !/미납 국세/.test(주h), '임대 - 전세 · 월세 표시, 신규 계약 줄과 미납 국세 표는 없다(전자계약 양식)');
  ok(/대지권/.test(매h) && /<th class="w">건물<\/th>/.test(매h) && !/<th class="w">건물<\/th>/.test(토h) && !/대지권/.test(토h) && !/임대할부분/.test(재h) && /임대할부분/.test(임h),
     '부동산의 표시 - 주거 매매는 대지권 · 건물, 토지는 토지만, 입목재단 임대는 임대할부분 없음');
  ok(/\(업종\)을 위한 용도로 사용한다/.test(전h) && /3기의 차임액/.test(전h) && /2\. 원 임대차계약의 내용 및 임대인의 동의/.test(전h) && /3\. 계약내용/.test(전h) && /<b>제11조\(중개대상물확인·설명서 교부 등\)<\/b>/.test(전h),
     '전대차 비주거 - 업종 문구 · 3기 · 원 임대차 · 제11조까지');
  ok(/공인전자문서센터/.test(매h) && /공인전자문서센터/.test(M.ctDocHTML(M.ctNewDoc('sale', null, { cat: 'realty', sub: '아파트' }))) === false, '맺음말 - 전자계약 문구는 전자계약 양식에만');
  /* 분양권 · 조합원입주권 - 전자계약 칸 · 조항(새 계약서만 ec) */
  const 분e = M.ctNewDoc('presale', null, { cat: 'presale', ec: 1 }), 입e = M.ctNewDoc('union', null, { cat: 'union', ec: 1 }), 분옛 = M.ctNewDoc('presale', null, { cat: 'presale' });
  ok(M.ctTitle(분e) === '분양권 매매계약서' && M.ctTitle(입e) === '조합원입주권 매매계약서', '분양권 · 입주권 제목');
  ok(분e.ec === 1 && !분옛.ec && 분e.clauses.length === 9 && 입e.clauses.length === 10 && 분옛.clauses.length !== 9, '전자계약 분양권 제3~11조 · 입주권 제3~12조 - 예전 계약서는 그대로');
  분e.deal = { ...분e.deal, orgPrice: 500000000, premium: 30000000, opt: 5000000, price: 130000000, down: 13000000 };
  const 분h = M.ctDocHTML(분e);
  ok(/1\. 분양 목적물의 표시/.test(분h) && /2\. 분양대금 및 납부내역/.test(분h) && /3\. 계약내용/.test(분h) && /총 매매대금<\/th><td>금 오억삼천오백만원정/.test(분h)
     && /\(분양금액 \+ 프리미엄 \+ 선택품목\)/.test(분h) && /정산지급금/.test(분h) && /승계 융자금/.test(분h) && /<b>제2조\(권리의 이전\)<\/b>/.test(분h) && /<b>제11조\(준용\)<\/b>/.test(분h)
     && /다만, 당사자 일방의 귀책사유로 인한 경우에는 제6조에 따른다/.test(분h), '분양권 - 목적물 · 분양대금 표, 총 매매대금 셈, 정산지급금, 승계 융자금, 제6조를 가리킨다');
  입e.deal = { ...입e.deal, price: 900000000, down: 90000000, keepLoan: 200000000, keepExtra: 100000000 };
  const 입h = M.ctDocHTML(입e);
  ok(M.ctBalance(입e.deal) === 510000000 && /승계 융자금<\/th><td>금 이억원정.*\(이주비/.test(입h) && /승계 분담금/.test(입h) && /2\. 종전 토지 및 분양금액 등의 내역/.test(입h)
     && /<b>제2조\(조합원 지위의 승계 및 소유권이전\)<\/b>/.test(입h) && /제8조에 따른다/.test(입h) && /쌍방은 아래 표시 조합원입주권에 관하여/.test(입h),
     '입주권 - 승계 융자금 · 분담금은 잔금에서 빼고, 종전 토지 표 · 제2조 · 제8조를 가리킨다');
  /* 표준계약서 원문 - 새 계약서만(ec), 짜임(계약의 종류 · 미납 국세 표)은 그대로 */
  const 주표 = M.ctNewDoc('home-lease', null, { cat: 'std', ec: 1, deal: 'monthly' }), 상표 = M.ctNewDoc('shop-lease', null, { cat: 'shop', ec: 1 });
  주표.deal.deposit = 10000000; 주표.parties.lessor.name = '김임대';
  const 주표h = M.ctDocHTML(주표), 상표h = M.ctDocHTML(상표);
  ok(M.ctTitle(주표) === '주택임대차표준계약서' && 주표.clauses.length === 11 && 상표.clauses.length === 10 && /주 택 임 대 차 표 준 계 약 서/.test(주표h), '표준계약서 제목 · 주택 제3~13조 · 상가 제3~12조');
  ok(/<span class="ct-box">✔<\/span> 보증금 있는 월세/.test(주표h) && /임대인\(김임대\)과 임차인\(/.test(주표h) && /<b>제1조\(보증금과 차임 및 관리비\)<\/b>/.test(주표h) && /<b>제2조\(임대차기간\)<\/b> 임대인은 임차주택을/.test(주표h)
     && /제4조 제1항을 위반한 경우/.test(주표h) && /<b>제11조\(분쟁의 해결\)<\/b>/.test(주표h) && /<b>제13조\(중개대상물확인·설명서 교부\)<\/b>/.test(주표h) && /미납 국세/.test(주표h) && /신규 계약/.test(주표h),
     '주택 표준 - 월세 구분 · 당사자 이름 머리말 · 제1 · 2조 원문 · 제4조 제1항을 가리킨다 · 미납 국세 표와 계약의 종류는 그대로');
  ok(/3기의 차임액에 달하도록/.test(상표h) && /<b>제3조\(임차목적\)<\/b>/.test(상표h) && /<b>제12조\(중개대상물 확인·설명서 교부\)<\/b>/.test(상표h) && /임차 상가건물을 임대차 목적대로/.test(상표h), '상가 표준 - 제3조 임차목적 · 3기 · 제12조');
  /* 표준임대차계약서(민간임대) - 양식 열쇠는 home-lease(priv), 법정 서식 그대로 */
  const 민 = M.ctNewDoc('home-lease', null, { cat: 'private', ec: 1, priv: 1, deal: 'monthly' });
  민.pv = { htype: '아파트', kind: '장기일반 10년', build: '매입', areaOwn: '59.9', areaCommon: '20.1', guar: '미가입(법정사유)', guarWhy: M.CT_PV_WHY[1], over100: '아니오' };
  const 민h = M.ctDocHTML(민);
  ok(민.form === 'home-lease' && 민.priv === 1 && M.ctTitle(민) === '표준임대차계약서' && 민.clauses.length === 15 && M.ct신고(민), '민간임대 - 주택임대차 갈래(신고 대상) · 제3~17조');
  ok(/별지 제24호서식/.test(민h) && /1\. 계약 당사자/.test(민h) && /임대사업자 등록번호/.test(민h) && /아파트\[<span class="ct-box">✔<\/span>\]/.test(민h) && /합계/.test(민h) && /80 ㎡/.test(민h)
     && /장기일반\[✔\]/.test(민h) && /매입\[✔\]/.test(민h) && /<span class="ct-box">✔<\/span> 임대보증금이 우선변제금 이하/.test(민h) && /<b>제17조\(특약\)<\/b>/.test(민h) && /5\. 개인정보의 제3자 제공 동의서/.test(민h),
     '민간임대 - 별지 서식 순서 · 체크 칸 · 면적 합계 · 미가입 사유 · 제17조 · 개인정보 제3자 제공 동의서');
  ok(M.CT_CATS.some(c => c.k === 'private' && c.form === 'home-lease' && c.priv), '분류 - 표준계약서 묶음에 민간임대');
  /* 다물건 매매 - 표지(총액 · 서명) + 물건별 상세 쪽, 양식 열쇠는 sale */
  const 다 = M.ctNewDoc('sale', null, { cat: 'multi', use: 'home', multi: 1 });
  ok(다.multi === 1 && 다.items.length === 2 && M.ctTitle(다) === '다물건 매매 계약서' && 다.clauses.length === 7, '다물건 - 물건 둘로 시작 · 제목 · 매매 조항');
  다.items[0] = { ...다.items[0], price: 300000000, down: 30000000, mid: 100000000 };
  다.items[1] = { ...다.items[1], use: 'land', price: 200000000, down: 20000000, mid: 0, property: { ...다.items[1].property, show: '경기도 하남시 덕풍동 1-2', landCat: '대' } };
  다.items.push({ ...M.ct다물건새것('biz'), price: 100000000, down: 10000000 });
  M.ct다물건합(다);
  ok(다.deal.price === 600000000 && 다.deal.down === 60000000 && 다.deal.mid === 100000000 && M.ctBalance(다.deal) === 440000000, '다물건 - 총액은 물건별 금액의 합 · 총 잔금');
  const 다h = M.ctDocHTML(다);
  ok(/■ 다물건 부동산의 표시/.test(다h) && /\(외 2 물건\)/.test(다h) && /총 매매대금<\/th><td colspan="3">금 육억원정/.test(다h) && (다h.match(/class="ct-sign"/g) || []).length === 1
     && (다h.match(/<section class="ct-page">/g) || []).length === 3 && /\(다물건\) 부동산\(토지\) 매매 계약서/.test(다h) && /물건번호<\/th><td>2<\/td><th class="w">전체 물건 개수<\/th><td>3<\/td>/.test(다h)
     && /경기도 하남시 덕풍동 1-2/.test(다h) && /계약일자 : /.test(다h) && /\(다물건\) 부동산\(비주거용\) 매매 계약서/.test(다h),
     '다물건 - 표지에 총액 · 서명은 한 번, 물건마다 상세 쪽(제목 · 물건번호 / 전체 개수 · 계약일자로 끝)');
  /* 다물건 부속서류 (11-24 점검) - 영수증 · 정산서 · 위임장 · 동의서의 부동산 표시는 물건마다 */
  { const i = js.indexOf('const ct부동산글 = doc =>'), j = js.indexOf('/* 영수인·지급인', i);
    const 글 = new Function('ct물건', `${js.slice(i, j)}
return ct부동산글;`)((d, k) => ({ property: k === 0 ? (d.property || {}) : (d.items[k].property || {}) }));
    const 부 = { multi: 1, property: { road: '경기도 하남시 미사대로 1' }, items: [{}, { property: { show: '경기도 하남시 덕풍동 1-2' } }, { property: {} }] };
    ok(글(부) === '1. 경기도 하남시 미사대로 1 / 2. 경기도 하남시 덕풍동 1-2 / 3. 소재지 미입력' && 글({ property: { road: '서울 1' } }) === '서울 1',
      '다물건 부속서류 - 부동산 표시를 물건마다 1. … / 2. … 로'); }
  /* 입목 · 광업재단 · 공장재단 매매 - 신고 알림 · 도우미 끔 (11-24 파트너) */
  ok(!M.ct신고({ form: 'sale', use: 'etc' }) && M.ct신고({ form: 'sale', use: 'land' }) && M.ct신고({ form: 'sale' })
     && !M.ct일정목록({ form: 'sale', use: 'etc', cd: '2026-12-01', bd: '2027-01-10' }).some(e => e.k === 'report')
     && M.ct일정목록({ form: 'sale', use: 'land', cd: '2026-12-01', bd: '2027-01-10' }).some(e => e.k === 'report'),
    '입목 · 광업재단 · 공장재단 매매는 실거래신고 알림 · 도우미를 끈다');
  /* 쪽 나눔 (11-26 파트너) - 특약이 있으면 인적사항 다음 쪽에 특약(맨 위 물건 상자), 당사자가 많으면 특약 다음에 인적사항, 특약이 없으면 예전 순서 */
  { const 쪽 = M.ctNewDoc('sale', null, { cat: 'realty', use: 'home' }); 쪽.specials = ['가', '나']; 쪽.parties.seller = { name: '김매도' };
    const h1 = M.ctDocHTML(쪽), 별 = h1.indexOf('<section class="ct-page ct-cont">');
    const 많 = M.ctNewDoc('sale', null, { cat: 'realty', use: 'home' }); 많.specials = ['가']; 많.parties.seller = { name: '김', co: [{ name: '둘' }, { name: '셋' }] }; 많.parties.buyer = { name: '이', co: [{ name: '넷' }] };
    const h2 = M.ctDocHTML(많), 별2 = h2.indexOf('<section class="ct-page ct-cont">');
    const 없 = M.ctNewDoc('sale', null, { cat: 'realty', use: 'home' }); 없.specials = [];
    ok(별 > 0 && h1.indexOf('<table class="ct-sign">') < 별 && h1.indexOf('<h2>[특약사항]</h2>') > 별 && /class="ct-contbox"[\s\S]*김매도/.test(h1.slice(별)) && h1.includes('<thead><tr><td><table class="ct-contbox">')
       && 별2 > 0 && h2.indexOf('<table class="ct-sign">') > 별2 && !M.ctDocHTML(없).includes('ct-cont'),
      '쪽 나눔 - 인적사항 다음 쪽에 특약(쪽마다 물건 상자) · 당사자가 많으면 특약 다음에 인적사항 · 특약이 없으면 예전 순서'); }
  ok(js.includes('data-act="ctp-blank"') && js.includes('function ct빈계약서HTML(p){') && js.includes('function ct빈부속HTML(){') && js.includes("['rc:mid', '영수증 · 중도금', 'sale'], ['rc:bal', '영수증 · 잔금', 'sale'], ['rc:ret', '영수증 · 보증금반환금', 'home-lease']")
     && js.includes("case 'ctw-extra':") && js.includes('data-act="fu-bond-print">출력</button>'),
    '빈 양식(11-26 파트너) - 고르기 화면에서 빈 계약서 인쇄 · PDF, 부속서류 빈 양식에 쓰기 · 인쇄, 공제증서 출력');
  /* 2026-12-07 파트너 - '빈 양식에 쓰기'로 들어가면 아무것도 써지지 않음 · 그 화면의 공제증서 출력이 어색함 */
  ok(js.includes('CT.빈쓰기 = CT.doc; CT.빈값 = {};') && js.includes('return ct빈쓰기중(doc) ? ct빈값입힘(html, ct빈탭키()) : html;') && js.includes("el.setAttribute('contenteditable', 'plaintext-only')")
     && js.includes("closest('.ctdoc [data-ctf][contenteditable]')") && js.includes('<div class="ct-sheet-wrap"><div class="ct-sheet">${ct책상HTML(doc)}</div></div>')
     && js.includes("if((CT.빈 || ct빈쓰기중(CT.doc)) && k !== 'ret') return k;") && js.includes("...(+D.mid || 빈 ? [['mid',") && !js.includes('위 ‘입력’ 탭에서 적으면'),
    '빈 양식에 쓰기(12-07 파트너) - 서류의 밑줄 칸을 눌러 바로 적는다(PC · 휴대폰) · 적은 글은 메모리에만 · 중도금 영수증은 고른 그대로');
  ok(js.includes(`\${빈 ? '' : '<button type="button" class="btn tool sm" data-act="fu-bond-print" title="서식 자료실에 올려 둔 공제증서 앞 · 뒤를 출력합니다">공제증서 출력</button>'}`),
    '빈 양식 화면에서는 공제증서 출력 단추를 뺀다(12-07 파트너) - 계약 건의 부속 서류에는 그대로');
  /* 2026-12-07 파트너 - 공동중개 · 전자계약 계약서를 올리면 목록에, 올린 뒤 정산서 같은 빈 양식에 반영 */
  ok(js.includes("case 'ext-extra': { const e = (CT.ext || []).find(x => x.id === v); if(e) ct외부부속(e); return true; }") && js.includes('function ct외부부속(e){') && js.includes('data-act="ext-chip" data-v="ec|${v}"')
     && js.includes('...(E.ec ? { ec: true } : {}),') && js.includes("<small class=\"ct-tag\">${e.ec ? '전자계약' : '공동중개'}</small>") && js.includes('const ct빈잔금모름 = doc =>')
     && js.includes("CT.빈쓰기 = d; CT.빈값 = {}; CT.빈출처 = String(e.title || '');") && js.includes('data-act="ext-extra"'),
    '계약서 올리기(12-07 파트너) - 구분(공동중개 · 전자계약) · 계약현황 표시 · 올린 계약서의 ‘부속서류 쓰기’는 소재지 · 금액 · 날짜만 넣고 계약금을 모르면 잔금을 셈하지 않는다');
  /* 전자계약 매매 - 융자금 줄, 승계 금액은 잔금에서 뺀다 */
  const 융 = M.ctNewDoc('sale', null, { cat: 'realty', use: 'home' }); 융.deal = { ...융.deal, price: 500000000, down: 50000000, keepLoan: 100000000, keepDep: 50000000 };
  ok(/<th class="w">융자금<\/th>/.test(M.ctDocHTML(융)) && M.ctBalance(융.deal) === 300000000, '전자계약 매매 - 융자금 · 임대보증금 승계 줄, 잔금에서 뺀다');
  /* 별지 - 주택임대차표준계약서 별지 · 국가 원본 틀 확인·설명서 별지 · 다물건 물건별 확인·설명서 · 토지는 건물 칸 없음 */
  const 별주 = M.ctNewDoc('home-lease', null, { cat: 'std', ec: 1 }); 별주.annex = '별지로'; 별주.annexText = '101동 1203호 외 창고 1실'; 별주.property.landCat = '대';
  const 별h = M.ctDocHTML(별주);
  ok(/class="ctdoc ct-annex/.test(별h) && /주택임대차표준계약서<\/p>/.test(별h) && /\[ 내 용 \]/.test(별h) && /101동 1203호 외 창고 1실/.test(별h) && !/ct-annex/.test(M.ctDocHTML({ ...별주, annex: '' })),
     '주택임대차표준계약서 별지 - 별지로 고르면 뒤에 한 쪽(소재지 · 토지 · 건물 · 임차할부분 · [내용])');
  ok(/data-act="ct-explain-item"/.test(js) && /case 'ct-explain': case 'ct-explain-item':/.test(js) && M.exFormFor({ form: 'sale', use: 'land' }) === 'explain-land' && M.exFormFor({ form: 'lease', use: 'etc' }) === 'explain-etc' && M.exFormFor({ form: 'sale', use: 'biz' }) === 'explain-biz',
     '다물건 - 물건마다 확인·설명서(그 물건의 용도로 서식을 고른다)');
  ok(/exAnnexOn\(doc\) \? `<div class="ctdoc exdoc exh-ax/.test(js), '국가 원본 틀 확인·설명서에도 별지 쪽');
  ok(/이 양식은 비버노크가 국토교통부 부동산거래 전자계약 양식을 따라 만든 작성 도구입니다\./.test(M.ctDocHTML(M.ctNewDoc('sale', null, { cat: 'realty', use: 'land' }))), '전자계약 양식은 근거 문장도 전자계약으로');
  /* 11-24 코드리뷰 - 민간임대 중도금 차수 · 법인 · 공동명의 · 대리인 · 공동중개, 다물건 필수 · 신고 안내 · 확인·설명서 금액 · 목록 열 */
  const 민2 = M.ctNewDoc('home-lease', null, { cat: 'private', ec: 1, priv: 1, deal: 'monthly' });
  민2.deal = { ...민2.deal, deposit: 100000000, down: 10000000, mid: 30000000, mid2: 20000000 };
  민2.parties.lessor = { type: 'corp', name: '주식회사 비버', rep: '김대표', corpNo: '1101111234567', addr: '서울', phone: '02', co: [{ name: '이공동', addr: '', phone: '' }], proxy: { name: '박대리', rel: '직원', addr: '', phone: '' } };
  민2.coBrokers = [{ office: '공동공인중개사', rep: '최', regNo: '9', addr: '', phone: '' }];
  const 민2h = M.ctDocHTML(민2);
  ok(/1차 중도금/.test(민2h) && /2차 중도금/.test(민2h) && /금 이천만원정/.test(민2h) && /주식회사 비버/.test(민2h) && /1101111234567/.test(민2h) && /임대사업자 2/.test(민2h) && /박대리/.test(민2h) && /공동공인중개사/.test(민2h),
     '민간임대 - 2차 중도금 줄 · 법인 · 공동명의 · 대리인 · 공동중개까지 찍는다');
  const 다2 = M.ctNewDoc('sale', null, { cat: 'multi', use: 'home', multi: 1 });
  ok(M.ct필수(다2).some(([p]) => p === 'items.1.property.show') && M.ct필수(다2).some(([p]) => p === 'items.0.price'), '다물건 - 물건마다 소재지 · 매매대금이 있어야 확정');
  ok(/다물건 계약입니다 - 거래신고는 물건마다/.test(js) && /const 물 = CT\.doc\.multi \? ct물건\(CT\.doc, a === 'ct-explain-item' \? \+v \|\| 0 : 0\) : null;/.test(js), '다물건 - 신고 도우미 안내 · 그냥 확인·설명서 탭도 물건 1 금액으로');
  ok(/use:doc->>use,ec:doc->ec,priv:doc->priv,multi:doc->multi/.test(fs.readFileSync(new URL('../api/_contract.js', import.meta.url), 'utf8')) && /\(m\.multi && o\.money\)/.test(js), '목록에 양식 갈래 열 · 다물건은 계약현황 고치기에서 금액을 막는다');
  ok(/'__custom', '직접입력'/.test(js) && /data-in="ctp-custom"/.test(js), '세부 종류는 직접입력도 된다');

  /* 문서 이름이 고른 것을 따라간다 */
  const 아파트전세 = M.ctNewDoc('lease', null, { cat: 'realty', sub: '아파트', deal: 'jeonse' });
  const 토지매매 = M.ctNewDoc('sale', null, { cat: 'realty', sub: '토지' });
  ok(M.ctTitle(아파트전세) === '부동산(아파트) 전세계약서' && M.ctTitle(토지매매) === '부동산(토지) 매매계약서'
     && M.ctTitle(M.ctNewDoc('presale', null, { cat: 'presale', sub: '' })) === '분양권 매매계약서'
     && M.ctTitle(M.ctNewDoc('sublease', null, { cat: 'sublease', sub: '상가' })) === '부동산전대차(상가) 계약서'
     && M.ctTitle(M.ctNewDoc('home-lease')) === '주택임대차계약서', '문서 이름 - 부동산(아파트) 전세계약서 · 부동산(토지) 매매계약서 · 분양권 매매계약서 …');
  아파트전세.deal.type = 'yearly';
  ok(M.ctTitle(아파트전세) === '부동산(아파트) 연세계약서', '거래유형을 바꾸면 이름도 바뀐다(연세)');
  ok(M.ctTitle({ form: 'lease', sub: '오피스텔', dt: 'monthly' }) === '부동산(오피스텔) 월세계약서', '목록 행(doc 없이 sub·dt 만)으로도 이름을 짓는다');

  /* 세부 종류로 법을 가른다 */
  ok(M.ct군({ form: 'lease', sub: '아파트' }) === 'home' && M.ct군({ form: 'lease', sub: '사무실' }) === 'shop' && M.ct군({ form: 'lease', sub: '토지' }) === 'gen'
     && M.ct군({ form: 'lease', sub: '상가주택' }) === 'shop', '주거 → 주택임대차보호법 · 상가·사무실 → 상가건물 임대차보호법 · 토지 → 민법');
  ok(아파트전세.clauses.some(c => c.id === 'renew' && /주택임대차보호법/.test(c.text))
     && M.ctNewDoc('lease', null, { cat: 'realty', sub: '사무실', deal: 'monthly' }).clauses.some(c => /상가건물 임대차보호법/.test(c.text))
     && !M.ctNewDoc('lease', null, { cat: 'realty', sub: '토지', deal: 'jeonse' }).clauses.some(c => c.id === 'renew'), '조항도 세부 종류에 맞춘다(토지는 갱신요구권 조항 없음)');

  /* 새 양식 일곱이 다 그려진다 - 빈 문서 · 값 넣은 문서 */
  for (const [form, cat, sub] of [['lease','realty','아파트'],['lease','realty','토지'],['sublease','sublease','주택'],['presale','presale','아파트'],['union','union',''],['rights','rights',''],['premium','premium','']]) {
    const d = M.ctNewDoc(form, null, { cat, sub, deal: form === 'lease' ? 'monthly' : undefined });
    let h = ''; try { h = M.ctDocHTML(d); } catch (e) { h = 'ERR ' + e.message; }
    ok(!h.startsWith('ERR') && h.includes('[특약사항]') && h.includes('개업<br>공인중개사') && !/undefined|NaN/.test(h),
       `${M.ctTitle(d)}: 빈 문서가 그려진다 (undefined·NaN 없음)`);
  }
  {
    const d = M.ctNewDoc('presale', null, { cat: 'presale', sub: '아파트' });
    Object.assign(d.deal, { orgPrice: 500000000, paid: 100000000, premium: 30000000, price: 130000000, down: 13000000 });
    d.property.bdNm = '미사 푸르지오'; d.property.part = '101동 1203호';
    const h = M.ctDocHTML(d);
    ok(h.includes('분양권(아파트) 매매계약서') && h.includes('[분양권의 표시]') && h.includes('미사 푸르지오') && h.includes('프리미엄') && h.includes('금 삼천만원정')
       && h.includes('제2조(권리의무의 승계)') && !h.includes('승계할 중도금 대출'), '분양권 - 표시 칸 · 금액 줄(넣은 것만) · 제2조 권리의무 승계');
  }
  {
    const d = M.ctNewDoc('sublease', null, { cat: 'sublease', sub: '주택', deal: 'monthly' });
    d.orig.lessor = '김임대'; d.orig.to = '2027-12-31';
    const h = M.ctDocHTML(d);
    ok(h.includes('[원 임대차계약의 표시]') && h.includes('김임대') && h.includes('전대인과 전차인은') && h.includes('제2조(전대차기간)') && h.includes('전차인에게 인도') && !h.includes('신규 계약'),
       '전대차 - 원 임대차 표 · 전대인/전차인 · 계약 종류 칸 없음');
  }
  {
    const d = M.ctNewDoc('lease', null, { cat: 'realty', sub: '아파트', deal: 'yearly' });
    Object.assign(d.deal, { rent: 12000000, rentDay: '매년 3월 1일', rentWhen: '후불' });
    const h = M.ctDocHTML(d);
    ok(h.includes('차임(연세)') && h.includes('매년 3월 1일에 1년분을 한꺼번에 지급한다(후불)'), '연세 - 1년분 한꺼번에 · 선불/후불');
    const m = M.ctNewDoc('home-lease'); m.deal.type = 'monthly'; m.deal.rent = 500000; m.deal.rentDay = '25'; m.deal.rentWhen = '후불';
    ok(M.ctDocHTML(m).includes('매월 25일에 지급한다(후불)'), '월세 - 선불/후불을 고른 대로 적는다');
  }
  ok(/case 'ct-rentwhen'/.test(js) && /chipsHTML\(\['선불','후불'\]/.test(js), '월세·연세는 차임 지급을 선불/후불로 고른다');

  /* 조항은 빈칸이 있는 것만 고친다 */
  ok(js.includes('const ct빈칸조항 = t =>') && js.includes('고침 ? `<textarea class="inp"') && js.includes('<p class="ct-cltext">'), '조항 문구는 보여만 주고, 빈칸 (     ) 이 있는 조항만 고친다');

  /* 임대인 주소는 비워 둔다 · 사무소 주소는 가입 때 받은 것으로 */
  ok(js.includes("if(F.explain) 넣기(`parties.${갑}.addr`, 소유[0].addr);"), '서류를 읽어도 임대인·매도인 주소는 채우지 않는다(직접 적는다) - 확인·설명서는 그대로');
  ok(M.ctNewDoc('home-lease').broker.addr === '하남시 미사대로 550', '사무소 주소가 있으면 계약서에 자동으로 들어간다');
  S.agent.addr = '경기도 하남시 덕풍동';
  ok(M.ctNewDoc('home-lease').broker.addr === '', '명부의 동 이름 하나는 주소로 쓰지 않는다');
  S.agent.addr = '하남시 미사대로 550';
  ok(js.includes("addr: f['j-addr']||''") && js.includes('padding:11px 14px;background:var(--n50);border-radius:var(--r-sm);display:flex;align-items:center;gap:10px'), '자격 확인 단계에서 사무소 주소를 도로명으로 받는다');
  ok(/function accAddrHTML\(a\)/.test(js) && /what:'office-addr'/.test(js), '마이페이지에서 사무소 주소를 등록·변경한다');
  ok(js.includes('function ctAddrIn(path, label') && js.includes('ctAddrIn(`parties.${k}.addr`') && js.includes("ctAddrIn('broker.addr'")
     && /startsWith\('ct-a:'\) && CT\.doc/.test(js), '당사자·사무소 주소는 도로명 찾기로 고른다');

  /* 서류 발급 단계 - 2026-10-30 브라우저로 열어 확인한 주소. 세움터는 발급 화면, 토지이음은 열람 화면으로 바로 간다.
     인터넷등기소는 메뉴가 스크립트로만 열려 바로 가는 주소가 없다 - 첫 화면 + 메뉴 이름 */
  ok(js.includes("'세움터', '건축물대장 발급', 'https://www.eais.go.kr/moct/bci/aaa02/BCIAAA02L01'")
     && js.includes("'인터넷등기소', '부동산 열람·발급', 'https://www.iros.go.kr'")
     && js.includes("'토지이음', '토지이용계획 열람', 'https://www.eum.go.kr/web/ar/lu/luLandDet.jsp'")
     && /\['bldx', '건축물대장 전유부'/.test(js) && !/토지이음에서 발급/.test(js),
     '서류마다 받는 곳으로 바로(세움터 발급 · 토지이음 열람 화면) · 인터넷등기소는 메뉴 이름까지 · 건축물대장은 표제부·전유부 둘');

  /* 목록 찾기 */
  ok(/data-in="ctq"/.test(js) && /function ctFilter\(rows\)/.test(js) && /data-act="ctq-st"/.test(js), '계약서 목록을 소재지·이름·종류·날짜로 찾는다 · 작성 중/확정본으로 거른다');
}

/* ── 갱신계약 - 원래 계약서는 그대로 (2026-10-30) ── */
{
  ok(/async function ctRenew\(id\)/.test(js) && /CT\.prevId = id/.test(js) && /prev_id: !CT\.id && CT\.prevId \? CT\.prevId : undefined/.test(js),
     '갱신계약은 지난 계약서를 불러와 새 계약서로 연다 - 저장하면 새 행(앞 계약서와 prev_id 로만 잇는다)');
  const 응답 = () => { const r = { code: 0, body: null }; r.status = c => (r.code = c, r); r.json = b => (r.body = b, r); return r; };
  let 불린 = [], 답 = () => new Response('[]', { status: 200 });
  globalThis.fetch = async (u, o = {}) => { 불린.push({ u: String(u), m: o.method || 'GET', b: o.body }); return 답(u, o); };
  const agent = { id: '11111111-1111-1111-1111-111111111111', role: 'agent' }, user = { id: 'u' };
  const 판 = M.ctNewDoc('lease', null, { cat: 'realty', sub: '아파트', deal: 'jeonse' });
  답 = (u, o) => (o.method || 'GET') === 'GET' ? new Response('[{"id":"22222222-2222-2222-2222-222222222222"}]', { status: 200 }) : new Response('[{"id":"n","updated_at":"t"}]', { status: 200 });
  let res = 응답(); 불린 = [];
  await C.contractRoute({}, res, agent, user, { what: 'contract-save', form: 'lease', doc: 판, prev_id: '22222222-2222-2222-2222-222222222222' });
  const 넣음 = 불린.find(x => x.m === 'POST');
  ok(res.code === 200 && 넣음 && JSON.parse(넣음.b).prev_id === '22222222-2222-2222-2222-222222222222' && !불린.some(x => x.m === 'PATCH'),
     '갱신계약 저장 - 새 행으로 넣고 앞 계약서는 고치지 않는다');
  답 = (u, o) => (o.method || 'GET') === 'GET' ? new Response('[]', { status: 200 }) : new Response('[{"id":"n","updated_at":"t"}]', { status: 200 });
  res = 응답(); 불린 = [];
  await C.contractRoute({}, res, agent, user, { what: 'contract-save', form: 'lease', doc: 판, prev_id: '22222222-2222-2222-2222-222222222222' });
  ok(!('prev_id' in JSON.parse(불린.find(x => x.m === 'POST').b)), '남의 계약서 번호를 앞 계약서로 적어 와도 잇지 않는다');
  ok(/cat:doc->>cat,sub:doc->>sub,dt:doc->deal->>type,parties:doc->parties,renew:doc->renewOf/.test(fs.readFileSync(new URL('../api/_contract.js', import.meta.url), 'utf8')),
     '목록에 세부 종류·거래유형·당사자 이름이 함께 온다 - 찾기와 문서 이름에 쓴다');
}

/* ── 사무소 주소 저장 · 서류 판독 넷 ── */
{
  const feed = fs.readFileSync(new URL('../api/feed.js', import.meta.url), 'utf8');
  ok(/if \(b\.what === 'office-addr'\) return saveOfficeAddr\(res, chk\.agent, b\);/.test(feed) && /if \(!\/\\d\/\.test\(addr\)\) return res\.status\(400\)/.test(feed)
     && /sbUrl\('bk_agent', 'id=eq\.' \+ agent\.id\)/.test(feed), '사무소 주소는 내 파트너 행에만 · 숫자 없는 주소(동 이름만)는 받지 않는다');
  const SC = await import(길.api('_scan.js'));
  ok(SC.SCAN_MAX_FILES === 4 && SC.SCAN_KINDS.bldx === '건축물대장(전유부)' && SC.SCAN_KINDS.bld === '건축물대장(표제부)', '판독은 서류 넷까지 - 건축물대장 표제부·전유부를 따로 받는다');
}

/* ── 계약 일정·알림 (2026-10-30 대표님 '카카오 알림설정') ── */
{
  /* 영업일 - 관공서 공휴일·대체공휴일(노동절·제헌절 2026~) */
  ok(C.영업일째('2026-11-04', 15) === '2026-11-24' && C.영업일째('2026-12-21', 15) === '2027-01-12' && C.영업일째('2026-11-07', 1) === '2026-11-09',
     '토지거래허가 승인 예정일 = 신청일 포함 15영업일째(성탄절·신정 건너뜀 · 토요일 신청이면 월요일이 첫날)');
  ok(C.영업일전('2026-12-18', 10) === '2026-12-04' && C.영업일전('2026-12-18', 7) === '2026-12-09' && C.영업일전('2027-02-15', 7) === '2027-02-02',
     '법무사 예약 = 잔금일 7~10영업일 전(잔금일은 세지 않음 · 설 연휴·대체공휴일 건너뜀)');
  ok(!C.영업일인가('2027-05-03') && !C.영업일인가('2027-07-19') && !C.영업일인가('2027-12-27') && !C.영업일인가('2026-05-01')
     && C.영업일인가('2026-09-28') && C.영업일인가('2028-10-06'),
     '대체공휴일 - 노동절·제헌절·성탄절이 토요일이면 다음 월요일 · 추석이 토요일과만 겹치면(2026) 대체 없음');
  ok(C.날차(C.한국오늘(), C.공휴일끝) > 90, `공휴일 표가 석 달 넘게 남아 있다(${C.공휴일끝}까지) - 모자라면 다음 해 월력요항으로 서버·화면 두 곳을 고친다`);
  ok([...C.공휴일].join() === [...M.CT_공휴일].join(), '공휴일 표 - 서버와 화면이 같다');

  /* 설정 - 받는 곳·끈 항목·법무사 예약 시점 */
  const 기본 = C.알림설정();
  ok(기본.kakao && 기본.mail && !기본.off.length && 기본.lawyer.join() === '7,10', '기본 - 카카오톡·메일 모두 · 모든 항목 · 법무사 7~10영업일 전');
  ok(C.알림설정({ lawyer: [12, 5] }).lawyer.join() === '5,12' && C.알림설정({ lawyer: [0, 30] }).lawyer.join() === '7,10'
     && C.알림설정({ off: ['balance', '없는것', 'balance'], kakao: false }).off.join() === 'balance' && C.알림설정({ kakao: false }).kakao === false,
     '설정 다듬기 - 순서가 거꾸로면 바로잡고, 1~20 밖이면 기본값 · 모르는 항목은 버린다');
  ok(JSON.stringify(C.알림설정({ lawyer: [3, 9], off: ['mid'], mail: false })) === JSON.stringify(M.ct알림설정({ lawyer: [3, 9], off: ['mid'], mail: false })),
     '설정 다듬기 - 서버와 화면이 같다');

  /* 일정·체크(track) 받기 */
  ok(C.trackCheck({ permitDue: '2026-11-10', guideAt: '2026-12-01', permit: true, off: false, 뭐: 'x' }) !== null
     && JSON.stringify(C.trackCheck({ permitDue: '2026-11-10', guideAt: '2026-12-01', permit: true, off: false, 뭐: 'x' })) === '{"permitDue":"2026-11-10","guideAt":"2026-12-01","permit":true}'
     && C.trackCheck({ balanceDate: '12/18' }) === null && C.trackCheck([]) === null && C.trackCheck(null) === null,
     'track - 날짜 칸은 ISO 날짜만, 켬/끔은 true 만 담고 모르는 칸은 버린다');

  /* 일정 목록 - 서버와 화면이 같은 답 */
  const 표본 = [
    { form: 'sale', sub: '아파트', status: 'sealed', reported_at: null, cd: '2026-11-02', mid: '50000000', md: '2026-11-20', bd: '2026-12-18',
      track: { permit: true, permitDue: '2026-11-10', permitApplied: '2026-11-04', balanceDate: '2026-12-21', guideAt: '2026-12-10' } },
    { form: 'lease', sub: '오피스텔', status: 'draft', cd: '2026-11-05', mid: 0, md: '2026-11-20', bd: '2026-12-01', track: {} },
    { form: 'lease', sub: '상가', status: 'sealed', cd: '2026-11-05', bd: '2026-12-01' },
    { form: 'union', status: 'sealed', reported_at: '2026-11-30', cd: '2026-11-02', bd: '2027-02-15', track: { off: true } },
  ];
  for (const 설정 of [C.알림설정(), C.알림설정({ lawyer: [5, 12] })])
    ok(JSON.stringify(표본.map(c => C.일정목록(c, 설정))) === JSON.stringify(표본.map(c => M.ct일정목록(c, 설정))), `일정 목록 - 서버와 화면이 같다(법무사 ${설정.lawyer.join('~')})`);
  const 매매 = C.일정목록(표본[0]);
  const 찾 = k => 매매.find(e => e.k === k) || {};
  ok(찾('balance').날 === '2026-12-21' && 찾('balance').바뀜 && /잔금안내 마침/.test(찾('balance').메모)
     && 찾('lawyer').날 === C.영업일전('2026-12-21', 10) && 찾('lawyer').끝 === C.영업일전('2026-12-21', 7)
     && 찾('permitExpect').날 === '2026-11-24' && /2026-11-04 신청함/.test(찾('permitDue').메모)
     && 찾('report').날 === '2026-12-02' && 찾('report').이름 === '실거래신고 기한' && 매매.map(e => e.날).join() === [...매매.map(e => e.날)].sort().join(),
     '매매 일정 - 바뀐 잔금일을 따르고(법무사 예약도 거기서), 승인 예정일·신고 기한(계약일+30)을 날짜 순으로');
  const 오피스텔 = C.일정목록(표본[1]);
  ok(!오피스텔.some(e => e.k === 'mid') && !오피스텔.some(e => e.k === 'lawyer') && 오피스텔.find(e => e.k === 'report').이름 === '임대차 신고 기한'
     && !C.일정목록(표본[2]).some(e => e.k === 'report'), '임대차 - 중도금이 0이면 중도금 일정 없음 · 법무사 예약 없음 · 주거만 임대차 신고 기한');

  /* 오늘 알릴 것 */
  const 오늘것 = (c, 날, 설정 = C.알림설정()) => C.오늘알림(c, 설정, 날).map(e => `${e.k}:${e.남음}`).join();
  ok(오늘것(표본[0], '2026-12-04') === '' && 오늘것(표본[0], C.영업일전('2026-12-21', 10)) === 'lawyer:0' && 오늘것(표본[0], '2026-12-14') === 'balance:7'
     && 오늘것(표본[0], '2026-11-07') === 'permitDue:3' && 오늘것(표본[0], '2026-11-24') === 'permitExpect:0' && 오늘것(표본[0], '2026-11-01') === 'contract:1',
     '알릴 날 - 계약일 전날·당일, 잔금 7·3일 전·당일, 허가 약정일 3일 전·당일, 승인 예정일 당일, 법무사 예약 시작일');
  ok(오늘것(표본[0], '2026-11-25') === 'report:7' && 오늘것({ ...표본[0], status: 'draft' }, '2026-11-25') === '' && 오늘것({ ...표본[0], reported_at: '2026-11-20' }, '2026-11-25') === '',
     '신고 기한 알림은 확정본·신고 전일 때만');
  ok(오늘것(표본[3], '2027-02-15') === '' && 오늘것(표본[0], '2026-12-14', C.알림설정({ off: ['balance'] })) === '', '이 계약 알림을 끄거나 그 항목을 끄면 보내지 않는다');
  ok(C.알림제목({ k: 'balance', 이름: '잔금', 남음: 3 }) === '잔금 3일 전' && C.알림제목({ k: 'contract', 이름: '계약일', 남음: 1 }) === '계약일 전날'
     && C.알림제목({ k: 'mid', 이름: '중도금', 남음: 0 }) === '중도금 당일' && C.알림제목({ k: 'lawyer', 남음: 0 }) === '법무사 예약할 때입니다'
     && C.날짜글('2026-12-18') === '2026. 12. 18.(금)', '알림 제목 · 날짜 글');

  /* 일정·체크 저장 - 확정본도, 내 계약서만, track 한 칸만 */
  const 응답 = () => { const r = { code: 0, body: null }; r.status = c => (r.code = c, r); r.json = b => (r.body = b, r); return r; };
  let 불린 = [], 답 = () => new Response('[{"id":"x"}]', { status: 200 });
  globalThis.fetch = async (u, o = {}) => { 불린.push({ u: String(u), m: o.method || 'GET', b: o.body }); return 답(u, o); };
  process.env.BK_URL = 'https://x.supabase.co'; process.env.BK_SECRET_KEY = 'k';
  const agent = { id: '11111111-1111-1111-1111-111111111111', role: 'agent' }, user = { id: 'u' };
  let res = 응답();
  await C.contractRoute({}, res, agent, user, { what: 'contract-track', id: '33333333-3333-3333-3333-333333333333', track: { guideAt: '2026-12-10', 뭐: 1 } });
  { const 패 = 불린.find(x => x.m === 'PATCH');
  ok(res.code === 200 && 패 && /agent_id=eq\.11111111/.test(패.u) && !/status=eq/.test(패.u) && /select=id/.test(패.u)
     && JSON.stringify(JSON.parse(패.b)) === '{"track":{"guideAt":"2026-12-10","tv":1}}', '일정·체크 저장 - 내 계약서의 track 한 칸만(확정본도 된다)'); }
  /* 링크 번호는 끊기만 올린다 - 오래된 track 저장(shareN 없음·0)이 끊은 링크를 되살리지 않는다(2026-11-05 리뷰) */
  { const 앞답 = 답; 답 = (u, o) => (o && o.method === 'PATCH') ? new Response('[{"id":"x"}]', { status: 200 }) : new Response('[{"track":{"shareN":3,"off":true}}]', { status: 200 });
    res = 응답(); 불린 = [];
    await C.contractRoute({}, res, agent, user, { what: 'contract-track', id: '33333333-3333-3333-3333-333333333333', track: { state: 'doing', shareN: 0 } });
    ok(res.code === 200 && JSON.parse(불린.find(x => x.m === 'PATCH').b).track.shareN === 3 && JSON.parse(불린.find(x => x.m === 'PATCH').b).track.state === 'doing', '일반 track 저장은 서버의 링크 번호를 지킨다');
    res = 응답(); 불린 = [];
    await C.contractRoute({}, res, agent, user, { what: 'contract-share-cut', id: '33333333-3333-3333-3333-333333333333' });
    ok(res.code === 200 && res.body.track.shareN === 4 && res.body.track.off === true, '끊기는 서버가 지금 번호를 읽어 하나 올린다(다른 칸은 그대로)');
    /* 읽은 뒤 끊기가 번호를 올렸으면(조건에 안 맞아 0줄) 다시 읽어 다시 쓴다 */
    let 번 = 3, 막 = 1; 답 = (u, o) => { if (o && o.method === 'PATCH') { if (막-- > 0) { 번 = 4; return new Response('[]', { status: 200 }); } return new Response('[{"id":"x"}]', { status: 200 }); }
      return new Response(JSON.stringify([{ track: { shareN: 번 } }]), { status: 200 }); };
    res = 응답(); 불린 = [];
    await C.contractRoute({}, res, agent, user, { what: 'contract-track', id: '33333333-3333-3333-3333-333333333333', track: { state: 'done' } });
    const 패들 = 불린.filter(x => x.m === 'PATCH');
    ok(res.code === 200 && 패들.length === 2 && /track->>shareN=eq\.3/.test(decodeURIComponent(패들[0].u)) && /track->>shareN=eq\.4/.test(decodeURIComponent(패들[1].u)) && JSON.parse(패들[1].b).track.shareN === 4,
       '링크 번호가 읽은 뒤 바뀌면 다시 읽어 새 번호로 쓴다 - 끊은 링크를 되살리지 않는다');
    답 = 앞답; }
  res = 응답(); 불린 = [];
  await C.contractRoute({}, res, agent, user, { what: 'contract-track', id: '33333333-3333-3333-3333-333333333333', track: { balanceDate: '내일' } });
  ok(res.code === 400 && 불린.length === 0, '날짜 모양이 틀리면 DB 에 묻지 않는다');
  답 = () => new Response('[]', { status: 200 }); res = 응답();
  await C.contractRoute({}, res, agent, user, { what: 'contract-track', id: '33333333-3333-3333-3333-333333333333', track: {} });
  ok(res.code === 404, '남의 계약서면 404');
  답 = () => new Response('{"code":"PGRST204","message":"Could not find the \'track\' column of \'bk_contract\' in the schema cache"}', { status: 400 }); res = 응답();
  await C.contractRoute({}, res, agent, user, { what: 'contract-track', id: '33333333-3333-3333-3333-333333333333', track: {} });
  ok(res.code === 503 && res.body.need === '0032', 'track 칸이 아직 없으면 503 · 0032 마이그레이션 필요');
  /* 목록 - track 칸이 없으면 빼고 다시 읽는다(계약서 화면이 0032 전에도 멀쩡해야 한다) */
  let 번 = 0;
  답 = u => (++번 === 1 && /track/.test(u)) ? new Response('{"code":"42703","message":"column bk_contract.track does not exist"}', { status: 400 }) : new Response('[]', { status: 200 });
  res = 응답(); 불린 = [];
  await C.contractRoute({}, res, agent, user, { what: 'contracts' });
  ok(res.code === 200 && res.body.need32 === true && 불린.length === 2 && /,track&/.test(decodeURIComponent(불린[0].u)) && !/track/.test(decodeURIComponent(불린[1].u)),
     '목록 - 0032 전이면 track 없이 다시 읽고 need32 를 알린다(계약서 기능은 그대로)');

  /* 알림 설정 저장 · 화면 */
  const feed = fs.readFileSync(new URL('../api/feed.js', import.meta.url), 'utf8');
  ok(/if \(b\.what === 'alert-settings'\)\s+return readAlert\(res, chk\.agent\);/.test(feed) && /설정고침\(agent, s => \(\{ patch: \{ alert: agent\.staff \? \{ \.\.\.저장, duty: \(s\.alert \|\| \{\}\)\.duty \} : 저장 \} \}\)\)/.test(feed) && /settings: \{ \.\.\.x\.settings, \.\.\.y\.patch, rev: rev \+ 1 \}/.test(feed)
     && /need: '0032'/.test(feed) && /kakaoReady: !!process\.env\.SOLAPI_TPL_SCHEDULE/.test(feed),
     '알림 설정 - 내 파트너 행의 settings.alert 만 바꾼다(다른 설정은 그대로) · 0032 전이면 저장 막고 알린다 · 카카오 템플릿이 켜졌는지 알린다');
  ok(/function ctPlanHTML\(doc\)/.test(js) && /data-act="ct-plan">일정·체크/.test(js) && /case 'ctk-guide':/.test(js) && /case 'ctk-permit':/.test(js) && /case 'ctk-off':/.test(js)
     && /k\.startsWith\('ctk:'\)/.test(js) && /what:'contract-track'/.test(js), '화면: 일정·체크 탭 - 잔금안내·토지거래허가·알림 켜고 끄기, 날짜 칸은 바로 저장');
  ok(/function ctAlertHTML\(늘펼침\)/.test(js) && /\$\{ctAlertHTML\(true\)\}/.test(js) && /data-in="cta-a"/.test(js) && /what:'alert-settings-save'/.test(js)
     && /function ctUpcomingHTML\(rows, 날수 = 14, 최대 = 8\)/.test(js) && /const 일정 = 칸 \? '' : ctUpcomingHTML\(전체\);/.test(js) && /ctUpcomingHTML\(전체, 60, 40\)/.test(js),
     '화면: 계약서 › 일정·알림 - 알림 설정(받는 곳·항목·법무사 예약 시점)은 늘 펼침, 60일 일정 · 목록 옆은 2주 안 일정');
  ok((js.match(/CT\.id = null; CT\.row = null; CT\.track = \{\};/g) || []).length >= 6, '새 계약서를 열 때마다 앞 계약서의 일정·체크를 비운다 - 다른 계약서에 섞여 저장되지 않게');

  /* 0032 마이그레이션 */
  const sql = fs.readFileSync(new URL('../../beaverknock-app/supabase/migrations/0032_contract_track.sql', import.meta.url), 'utf8');
  ok(/add column if not exists track jsonb not null default '\{\}'::jsonb/.test(sql) && /add column if not exists settings jsonb not null default '\{\}'::jsonb/.test(sql)
     && /\(to_jsonb\(new\) - 'reported_at' - 'updated_at' - 'track'\) = \(to_jsonb\(old\) - 'reported_at' - 'updated_at' - 'track'\)/.test(sql)
     && /raise exception '날인본은 고칠 수 없습니다/.test(sql), '0032 - track·settings 칸 · 확정본도 track 은 바꾸고 나머지는 여전히 막는다');
  delete process.env.BK_URL; delete process.env.BK_SECRET_KEY;
}

/* ── 내 특약 문구함 (2026-10-30 대표님 - 자주 쓰는 특약을 매매·임대차·갱신계약 등으로 나눠 저장해 두고 불러 쓴다) ── */
{
  ok(JSON.stringify(C.특약묶음) === JSON.stringify(M.CT_특약묶음) && Object.keys(C.특약묶음).join() === 'sale,lease,renew,etc',
     '묶음(매매·임대차·갱신계약·기타) - 서버와 화면이 같다');
  const 아파트전세 = M.ctNewDoc('lease', null, { cat: 'realty', sub: '아파트', deal: 'jeonse' });
  ok(M.ct특약묶음(아파트전세) === 'lease' && M.ct특약묶음({ ...아파트전세, kind: 'agree' }) === 'renew' && M.ct특약묶음({ ...아파트전세, kind: 'right' }) === 'renew'
     && M.ct특약묶음({ ...M.ctNewDoc('sublease'), renewOf: { id: 'x' } }) === 'renew' && M.ct특약묶음(M.ctNewDoc('sublease')) === 'lease'
     && M.ct특약묶음(M.ctNewDoc('home-lease')) === 'lease' && M.ct특약묶음(M.ctNewDoc('sale')) === 'sale' && M.ct특약묶음(M.ctNewDoc('presale')) === 'sale'
     && M.ct특약묶음(M.ctNewDoc('union')) === 'sale' && M.ct특약묶음(M.ctNewDoc('rights')) === 'etc' && M.ct특약묶음(M.ctNewDoc('premium')) === 'etc',
     '이 계약서에 맞는 묶음 - 지난 계약서에서 불러왔거나 재계약·갱신요구권이면 갱신계약 · 임대차·전대차 · 매매·분양권·입주권 · 나머지는 기타');
  ok(M.ct묶음문구([{ id: '1', g: 'lease', tag: '' }, { id: '2', g: 'lease', tag: '아파트' }, { id: '3', g: 'sale', tag: '아파트' }], 'lease', '아파트').map(p => p.id).join() === '2,1'
     && M.ct문구이름('가'.repeat(30)) === '가'.repeat(26) + '…' && M.ct문구이름(' 짧은  문구 ') === '짧은 문구',
     '한 묶음의 문구 - 같은 세부 종류(아파트)에서 저장한 것을 앞에 · 칩 이름은 앞 26자');

  /* 저장된 목록 다듬기 */
  const 번호 = n => n.toString(16).padStart(12, '0');
  const 다듬 = C.특약문구들([{ id: 'a1b2c3d4e5f6', g: 'lease', t: '  관리비는 임차인이 낸다.  ', tag: '아파트' }, { id: 'a1b2c3d4e5f6', g: 'sale', t: '겹친 번호' },
    { id: 'bad', g: 'sale', t: '번호 모양이 틀림' }, { id: 'ffffffffffff', g: '모름', t: '모르는 묶음' }, { id: 'eeeeeeeeeeee', g: 'sale', t: '   ' }, null, 'x']);
  ok(다듬.length === 2 && 다듬[0].t === '관리비는 임차인이 낸다.' && 다듬[0].tag === '아파트' && 다듬[1].g === 'etc' && C.특약문구들('x').length === 0
     && C.특약문구들(Array.from({ length: 250 }, (_, i) => ({ id: 번호(i), g: 'sale', t: 't' + i }))).length === C.특약문구최대,
     '저장된 목록 다듬기 - 겹친 번호·틀린 번호·빈 글은 버리고 모르는 묶음은 기타 · 최대 200개');

  /* 넣기·고치기·지우기 */
  const y = C.특약문구고침([], { op: 'add', g: 'lease', t: '반려동물을 기르지 않는다.', tag: '아파트' });
  ok(y.list.length === 1 && /^[0-9a-f]{12}$/.test(y.id) && y.list[0].g === 'lease' && y.list[0].tag === '아파트', '넣기 - 번호는 서버가 짓는다 · 저장한 계약서의 세부 종류를 함께');
  ok(C.특약문구고침(y.list, { op: 'add', g: 'lease', t: ' 반려동물을 기르지 않는다. ' }).code === 409
     && C.특약문구고침(y.list, { op: 'add', g: 'renew', t: '반려동물을 기르지 않는다.' }).list.length === 2, '같은 묶음에 같은 문구는 또 넣지 않는다(다른 묶음은 된다)');
  ok(/주민등록번호/.test(C.특약문구고침([], { op: 'add', g: 'sale', t: '매도인 900101-1234567 의 위임을 받아' }).error || '')
     && C.특약문구고침([], { op: 'add', g: 'sale', t: '   ' }).code === 400 && C.특약문구고침([], { op: 'add', g: 'sale', t: '가'.repeat(1001) }).code === 400
     && /200개까지/.test(C.특약문구고침(Array.from({ length: 200 }, (_, i) => ({ id: 번호(i), g: 'sale', t: 't' + i })), { op: 'add', g: 'sale', t: '새것' }).error || ''),
     '주민등록번호가 든 문구 · 빈 문구 · 1000자 넘는 문구는 받지 않는다 · 200개가 차면 더 넣지 않는다');
  ok(C.특약문구고침(y.list, { op: 'set', id: y.id, g: 'renew' }).list[0].g === 'renew' && C.특약문구고침(y.list, { op: 'set', id: y.id, t: '고친 문구' }).list[0].t === '고친 문구'
     && C.특약문구고침(y.list, { op: 'set', id: y.id, g: '모름' }).code === 400 && C.특약문구고침(y.list, { op: 'set', id: y.id, t: ' ' }).code === 400
     && C.특약문구고침(y.list, { op: 'set', id: y.id, t: '임대인 900101-1234567' }).code === 400,
     '고치기 - 묶음·문구만 · 모르는 묶음·빈 문구·주민등록번호는 받지 않는다');
  ok(C.특약문구고침(y.list, { op: 'del', id: y.id }).list.length === 0 && C.특약문구고침(y.list, { op: 'del', id: 'ffffffffffff' }).code === 404
     && C.특약문구고침(y.list, { op: '뭐' }).code === 400, '지우기 · 없는 번호는 404 · 모르는 요청은 400');

  /* feed.js 를 실제로 돌린다 - 내 파트너 행의 settings.phrases 만 바꾸고 알림 설정은 그대로 */
  const F = (await import(길.api('feed.js'))).default;
  const 응답 = () => { const r = { code: 0, body: null }; r.status = c => (r.code = c, r); r.json = b => (r.body = b, r); r.setHeader = () => {}; return r; };
  process.env.BK_URL = 'https://x.supabase.co'; process.env.BK_SECRET_KEY = 'k';
  let 설정 = { alert: { kakao: false, mail: true, off: [], lawyer: [7, 10] }, phrases: [{ id: 'a1b2c3d4e5f6', g: 'lease', t: '관리비는 정액으로 한다.', tag: '' }] };
  let 역할 = 'agent', 불린 = [], 막기 = 0;
  globalThis.fetch = async (u, o = {}) => { u = String(u); const m = o.method || 'GET'; 불린.push({ u, m, b: o.body });
    if (/auth\/v1\/user/.test(u)) return new Response(JSON.stringify({ id: 'u-phr' }), { status: 200 });
    if (/bk_agent/.test(u) && m === 'GET' && /select=settings/.test(u)) return new Response(JSON.stringify([{ settings: 설정 }]), { status: 200 });
    if (/bk_agent/.test(u) && m === 'GET') return new Response(JSON.stringify([{ id: 'A1', role: 역할, status: 'approved' }]), { status: 200 });
    if (/bk_agent/.test(u) && m === 'PATCH') { if (막기 > 0) { 막기--; 설정 = { ...설정, rev: (설정.rev || 0) + 1 }; return new Response('[]', { status: 200 }); } 설정 = JSON.parse(o.body).settings; return new Response(JSON.stringify([{ id: 'A1' }]), { status: 200 }); }
    return new Response('{}', { status: 404 }); };
  const 부름 = async b => { const res = 응답(); 불린 = []; await F({ method: 'POST', headers: { authorization: 'Bearer ' + 'p'.repeat(32) }, body: b, query: {} }, res); return res; };
  let res = await 부름({ what: 'phrases-save', op: 'add', g: 'renew', t: '차임은 5% 안에서 올린다.', tag: '아파트' });
  ok(res.code === 200 && res.body.phrases.length === 2 && 설정.phrases.length === 2 && 설정.alert.kakao === false && /^[0-9a-f]{12}$/.test(res.body.id)
     && 불린.some(x => x.m === 'PATCH' && /bk_agent\?id=eq\.A1&/.test(x.u) && /or=\(settings->>rev\.is\.null,settings->>rev\.eq\.0\)/.test(decodeURIComponent(x.u))), '넣기 - 내 파트너 행의 settings.phrases 에 하나 더 · 알림 설정은 그대로');
  res = await 부름({ what: 'phrases' });
  ok(res.code === 200 && res.body.phrases.length === 2 && res.body.phrases[1].tag === '아파트', '불러오기');
  res = await 부름({ what: 'phrases-save', op: 'add', g: 'sale', t: '매수인 900101-1234567' });
  ok(res.code === 400 && 설정.phrases.length === 2 && !불린.some(x => x.m === 'PATCH') && res.body.phrases.length === 2, '주민등록번호가 든 문구는 서버가 막는다 - 지금 목록을 돌려준다');
  res = await 부름({ what: 'phrases-save', op: 'del', id: 'a1b2c3d4e5f6' });
  ok(res.code === 200 && 설정.phrases.length === 1 && 설정.phrases[0].g === 'renew', '지우기');
  /* 다른 기기가 그 사이 고쳤으면(판 번호가 달라 0줄) 다시 읽어 다시 고친다 - 세 번 다 막히면 409 */
  막기 = 1; res = await 부름({ what: 'phrases-save', op: 'add', g: 'etc', t: '다시 읽어 넣는다.' });
  ok(res.code === 200 && 설정.phrases.some(p => p.t === '다시 읽어 넣는다.') && 불린.filter(x => x.m === 'PATCH').length === 2 && /settings->>rev=eq./.test(decodeURIComponent(불린.filter(x => x.m === 'PATCH')[1].u)), '판 번호가 어긋나면 다시 읽어 다시 고친다');
  막기 = 3; res = await 부름({ what: 'phrases-save', op: 'add', g: 'etc', t: '못 넣는다.' });
  ok(res.code === 409 && !설정.phrases.some(p => p.t === '못 넣는다.'), '세 번 다 어긋나면 409 - 다시 눌러 달라고 한다');
  막기 = 0;
  역할 = 'owner';
  res = await 부름({ what: 'phrases' });
  ok(res.code === 403, '소유자·시행사는 쓰지 않는다 - 계약서 도구라 공인중개사만');
  delete process.env.BK_URL; delete process.env.BK_SECRET_KEY;

  /* 화면 */
  ok(/function ctPhrHTML\(doc\)/.test(js) && /\$\{ctPhrHTML\(doc\)\}/.test(js) && /data-act="phr-pick"/.test(js) && /data-act="phr-save"/.test(js)
     && /data-act="phr-add"/.test(js) && /data-act="phr-del"/.test(js) && /data-act="phr-g"/.test(js) && /k\.startsWith\('phr:'\)/.test(js)
     && /what:'phrases'/.test(js) && /what:'phrases-save'/.test(js), '화면: 특약마다 ‘내 특약으로’(묶음 고르기) · 묶음 탭 칩으로 넣기 · 관리(고치기·옮기기·지우기)');
}

/* ── 문서 글꼴 (2026-10-30 대표님 '계약서 양식의 폰트는 변경이 불가능한가?') ── */
{
  const d = M.ctNewDoc('home-lease'), 옛 = { ...d }; delete 옛.font;
  ok(d.font === 'sans' && /<div class="ctdoc f-sans">/.test(M.ctDocHTML(d)) && /<div class="ctdoc">/.test(M.ctDocHTML(옛)),
     '계약서 글꼴 - 새 계약서는 고딕(Pretendard)으로 시작 (2026-10-30 \'프리텐다드나 본고딕으로\') · font 가 없는 예전 계약서는 명조 그대로');
  const e = M.exNewDoc(d, 'explain-home');
  ok(e.font === 'sans' && /class="ctdoc exdoc f-sans"/.test(M.exDocHTML(e)) && !('font' in M.exNewDoc(옛, 'explain-home')), '계약서에서 만든 확인·설명서는 그 계약서의 글꼴을 따른다');
  ok(/\.ctdoc\.f-sans\{font-family:var\(--font\)\}/.test(css) && /data-act="ct-font"/.test(js) && /case 'ct-font':/.test(js) && /\$\{ct글꼴칸\(doc, 잠김\)\}/.test(js),
     '고딕은 사이트 글꼴(어느 기기에서 찍어도 같다) · 미리보기 위에서 고른다 · 확정본은 못 바꾼다');
}

/* ── 계약서 작성 화면 (2026-10-30 대표님 '완성도 있게 · 단추는 배경색 상자로 더 구분 · 필요하면 모션') ──
   화면 함수를 실제로 돌린다 - 움직임 표시는 누른 직후 한 번만, 다 고른 순간 만들기 줄이 한 번 켜진다 */
{
  const 마법 = js.slice(js.indexOf('const CT_빠른 = ['), js.indexOf('/* 목록 검색 - 소재지'));
  const W = new Function('S', 'esc', 'apiFetch', '세션있음', 'render', 'toast', 'DZ_ICO', 'ct찾기줄', 'ctRowsHTML', 'ctFilter',
    `${몸}\n${확몸}\n${마법}\nreturn { ctWizHTML, CT };`)(S, esc, () => {}, () => false, () => {}, () => {}, { building: 'M0 0', doc: 'M0 0', home: 'M0 0' }, () => '', () => '', r => r);
  W.CT.pick = null; W.CT.wizOk = false;
  let h = W.ctWizHTML([]);
  ok(/class="ctw-c" data-act="ctp-use"/.test(h) && !/data-act="ctp-sub"/.test(h) && !/class="chip/.test(h.split('<div class="ctw">')[1]) && /data-act="ctp-go" disabled>계약서 만들기/.test(h),
     '고르는 단추는 공용 칩이 아닌 .ctw-c(옅은 면 상자) · 용도를 고르기 전에는 세부 종류가 없고 만들기가 잠긴다');
  ok(/<span class="ctw-gl">부동산계약서<\/span>/.test(h) && /<span class="ctw-gl">표준계약서<\/span>/.test(h) && /<span class="ctw-gl">그 밖의 계약서<\/span>/.test(h), '왼쪽 종류는 세 묶음 이름으로 나눈다');
  W.CT.pick.use = 'home'; h = W.ctWizHTML([]);
  ok(/data-act="ctp-sub" data-v="아파트"/.test(h) && !/data-act="ctp-sub" data-v="상가"/.test(h) && /고르지 않아도 됩니다/.test(h), '주거용을 고르면 주거 세부 종류만 - 고르지 않아도 된다');
  W.CT.pick.sub = '아파트'; W.CT.wizFx = { just: 'ctp-sub:아파트', kind: 'sub' };
  h = W.ctWizHTML([]);
  ok(/class="ctw-c on just" data-act="ctp-sub" data-v="아파트"/.test(h) && /class="ctw-n done just"/.test(h) && /<em class="ctw-picked">아파트<\/em>/.test(h),
     '고른 단추가 톡 튀고(just) · 걸음 번호가 체크로 · 고른 값이 제목 옆에');
  h = W.ctWizHTML([]);
  ok(!/ just/.test(h), '움직임 표시는 한 번만 - 다시 그려도 되풀이하지 않는다');
  W.CT.pick.deal = '전세';
  h = W.ctWizHTML([]);
  ok(/class="ctw-foot lit"/.test(h) && /<b>부동산\(주거용\) 임대차 계약서<\/b>/.test(h) && /data-act="ctp-go" >계약서 만들기/.test(h), '다 고른 순간 만들기 줄이 한 번 켜진다(lit)');
  h = W.ctWizHTML([]);
  ok(/class="ctw-foot"/.test(h) && !/ctw-foot lit/.test(h), '이미 켜진 뒤에 다시 그리면 켜짐 움직임이 없다');
  W.CT.pick = { cat: 'union', sub: null, custom: '', deal: null, ex: null }; W.CT.wizOk = false;
  h = W.ctWizHTML([]);
  ok(/고를 것 없이 바로 만듭니다\. 국토교통부 부동산거래 전자계약\(조합원입주권 매매\) 양식을 따라 만든 양식입니다\./.test(h) && /class="ctw-foot lit"/.test(h),
     '고를 것 없는 종류는 근거 한 문장으로 · 바꾸자마자 만들기 줄이 켜진다');
}

/* ── 파트너 중개사 리뷰 (2026-11-05, 01_기획/중개플랫폼_인수인계) ── 기본 특약 · 갱신 특약 · 종료일 · 부가세 · 자필 · 부속 서류 */
{
  const 주택매매 = M.ctNewDoc('sale', null, { cat: 'realty', sub: '아파트' });
  ok(주택매매.specials.length === 9 && /근저당권\(채권최고액 금 \(\s+\)원\)/.test(주택매매.specials[3]) && 주택매매.acct === true && /^매도인 계좌 : _+ \(계약 시 기재\)$/.test(주택매매.specials[8]),
     '주택 매매 새 계약서는 기본 특약 8개(2026-12-08 파트너 보완)로 시작하고 마지막 줄 계좌 칸을 둔다');
  const 주택임대 = M.ctNewDoc('lease', null, { cat: 'realty', sub: '아파트', deal: 'monthly' });
  ok(주택임대.specials.length === 14 && 주택임대.specials.some(t => M.CT_계약일조항.test(t)) && /제6조의2제2항/.test(주택임대.specials[10]) && /^임대인 계좌 : _+/.test(주택임대.specials[13]),
     '주택 임대차 새 계약서는 기본 특약 13개(작성일·체결일 줄, 임대차 신고 안내 포함 - 2026-12-08 파트너 보완) + 임대인 계좌 줄');
  /* 2026-12-08 파트너 '주택(아파트) 중개특약 보완' - 기본 특약 문구 · 선택 특약은 추가특약으로 한 항목씩 · 설명(※) 줄은 넣지 않는다 */
  {
    const 매 = M.CT_기본특약.sale, 임 = M.CT_기본특약.lease;
    ok(매.length === 8 && /시설물 점검표에 따른다\. #첨부: 시설물 점검표$/.test(매[0]) && /수리비 상당액을 잔금일에 잔금과 별도로/.test(매[1]) && /민법 제580조, 제575조 제1항, 제582조/.test(매[2])
       && /말소가 완료될 때까지 책임진다\.$/.test(매[3]) && /임대차 계약 체결을 하지 아니한다/.test(매[4]) && /선수관리비는 매수인이 매도인에게 지급한다\.$/.test(매[5])
       && /^본 특약에 기재되지 않은 사항은 민법 등 관련 법령/.test(매[6]) && /^첨부서류: 중개대상물 확인설명서, 공제증서, 시설물 점검표, 등기사항증명서, 건축물대장, 토지이용계획확인서$/.test(매[7]),
       '주택 매매 기본 특약 8개 - 시설 상태 · 수리 책임 · 하자담보(제575조 제1항) · 근저당 말소 · 새 권리 설정 금지 · 정산 · 기타 · 첨부서류 순서');
    ok(임.length === 13 && /^본 계약은 현 시설 상태에서의 임대차계약이며/.test(임[0]) && /주요 수선\(보일러 본체/.test(임[1]) && /임대인의 동의를 받는다\.$/.test(임[2]) && /3번 조항에 따라/.test(임[3])
       && /보증금 대출 및 보증보험 가입에 협조한다/.test(임[4]) && /대출 상환계좌로 직접 입금하며/.test(임[5]) && /전입신고를 마친 다음 날까지/.test(임[6]) && /만기 2개월 전까지/.test(임[7])
       && /묵시적 갱신 또는 계약갱신요구권 행사로 갱신된 기간 중의 해지는 그러하지 아니하다\.$/.test(임[8]) && M.CT_계약일조항.test(임[9]) && /^주택 임대차계약 신고는/.test(임[10])
       && /^본 특약에 기재되지 않은 사항은 주택임대차보호법 등 관련 법령/.test(임[11]) && /^첨부서류: /.test(임[12]),
       '주택 임대차 기본 특약 13개 - 9번에 갱신된 기간 중 해지 제외 문구, 10~13번은 작성일 · 신고 안내 · 기타 · 첨부서류');
    const 추가전부 = M.CT_HOME_SALE_SPECIALS.concat(M.CT_SPECIALS);
    ok(!/※|○|금 원/.test([...매, ...임, ...추가전부.map(x => x[1])].join('\n')) && ![...매, ...임].some(t => t.length > 1000) && !추가전부.some(x => x[1].length > 1000 || x[0].length > 20 || /\n/.test(x[1])),
       '설명(※) 줄 · ○ 자리표시는 넣지 않는다(빈칸은 괄호) · 추가특약 한 항목은 한 줄, 서버 한도(문구 1000자 · 제목 20자) 안');
    const 추가몸 = js.slice(js.indexOf('const CT_기본과겹침 ='), js.indexOf('/* 기본 제공 추가특약을 내 목록으로'));
    const ct기본추가 = new Function('ct기본특약', 'ctSpecialSet', 추가몸 + ';return ct기본추가;')(M.ct기본특약, M.ctSpecialSet);
    const 매추 = ct기본추가(주택매매).map(x => x[0]), 임추 = ct기본추가(주택임대).map(x => x[0]);
    ok(매추.join() === '가압류·압류 말소,잔금 전 인테리어 공사,두고 가는 물건,임차인 퇴거(미승계),임차인 승계,초과 손해 배상,현장 미확인(매수인),대출 승계,토지거래허가,자금조달계획서,포함되는 시설',
       '주택 매매 추가특약 - 파트너 선택 특약 일곱(임차인은 미승계 · 승계 따로) + 기본 특약과 겹치지 않던 예전 넷');
    ok(임추.slice(0, 8).join() === '신축 첫 입주 하자보수,보증보험 거절 시 해제,선순위 근저당 확인,반려동물 허용,반려동물 금지,실내 흡연 금지,입주 전 수리 약정,현장 미확인(임차인)'
       && !임추.includes('반려동물') && !임추.includes('흡연 금지') && !임추.includes('담보 설정 금지') && 임추.includes('선순위 채권 말소'),
       '주택 임대차 추가특약 - 파트너 선택 특약 여덟(반려동물은 허용 · 금지 따로)이 앞에, 옛 반려동물 · 흡연 금지는 새 문구로 바뀜');
    ok([...매추.slice(0, 7), ...임추.slice(0, 8)].every(n => M.CT_보완특약.has(n)) && M.CT_보완특약.size === 15 && !M.CT_보완특약.has('대출 승계'),
       '새 항목 열다섯은 제목이 그대로 추가특약 이름 - 이미 목록이 있는 사무소에 한 번 더해 줄 것들');
    const 토지매매 = M.ctNewDoc('sale', null, { cat: 'realty', sub: '토지' });
    ok(M.ctSpecialSet(토지매매) === M.CT_FORMS.sale.specials && M.ctSpecialSet(토지매매).length === 10 && M.ctSpecialSet(주택매매) === M.CT_HOME_SALE_SPECIALS,
       '주택이 아닌 매매(토지 등)의 추가특약은 예전 목록 그대로');
    const 끝줄 = M.ctNewDoc('sale', null, { cat: 'realty', sub: '아파트' }); 끝줄.specials.pop(); M.ct특약넣기(끝줄, '새로 넣은 특약');
    ok(끝줄.specials[6] === '새로 넣은 특약' && /^본 특약에 기재되지 않은 사항은/.test(끝줄.specials[7]) && /^첨부서류/.test(끝줄.specials[8]), '새로 넣는 특약은 새 기타 · 첨부서류 줄 앞에 들어간다');
    ok(js.includes("((ct기본추가(CT.doc)[+v] || [])[1] || '')") && !js.includes("((ctSpecialSet(CT.doc)[+v] || [])[1] || '')"), '‘+ 추가N’ 단추는 걸러낸 목록의 번호로 넣는다(다른 문구가 들어가던 것)');
    ok(js.includes("handle('adsp-import', '', null, 열쇠 + '_1208', 새것)") && js.includes("name: CT_보완특약.has(것[i][0]) ? 것[i][0] : `추가${i + 1}`") && js.includes("if(!보완) localStorage.setItem(자동열쇠 + '_1208', '1');"),
       '이미 추가특약 목록이 있는 사무소에는 새 항목만 한 번 더한다 - 같은 제목 · 같은 문구는 건너뜀');
    /* 2026-12-08 파트너 '작성: (사무소 이름) 줄은 어디에도 들어가면 안 된다' - 받은 자료의 작성자 줄 · 사무소 이름이 화면 · 서버 · 변경 목록에 없다.
       이 검사 파일에도 그 이름이 통째로 남지 않게 나눠 적는다 */
    const 작성자 = new RegExp(['e', 'E', '이'].map(앞 => 앞 + '스타' + '필드').join('|') + '|작성\\s*:\\s*\\S*공인중개사사무소');
    const 서버글 = fs.readdirSync(new URL('.', 길.api('x'))).filter(f => f.endsWith('.js')).map(f => fs.readFileSync(new URL(길.api(f)), 'utf8')).join('\n');
    ok(!작성자.test(js) && !작성자.test(html) && !작성자.test(서버글) && !작성자.test(JSON.stringify([M.CT_기본특약, M.CT_HOME_SALE_SPECIALS, M.CT_SPECIALS])) && 서버글.length > 100000,
       '특약 자료의 작성자 줄(작성: ○○공인중개사사무소)과 그 사무소 이름은 화면 · 서버 · 변경 목록 어디에도 없다');
  }
  ok(!주택임대.specials.some(t => /^\d+\./.test(t)), '기본 특약 문구에 번호를 박지 않는다 - 번호는 그릴 때 매긴다');
  const 상가임대 = M.ctNewDoc('shop-lease', null, { cat: 'shop' });
  ok(상가임대.specials.length === 1 && /^임대인 계좌 : _+/.test(상가임대.specials[0]), '상가 기본 특약은 아직 받지 않았다 - 계좌 줄 하나로 시작한다');
  ok(주택매매.broker.hand === true && !/한상혁 <span class="ct-seal">\(서명 및 날인\)/.test(M.ctDocHTML(주택매매)),
     '대표 성명은 자필이 기본 - 값은 두고 인쇄 때 비운다');
  주택매매.broker.hand = false;
  ok(/한상혁 <span class="ct-seal">\(서명 및 날인\)/.test(M.ctDocHTML(주택매매)), '자필을 끄면 이름이 인쇄된다');
  ok(/<p>9\. 매도인 계좌 : _+ \(계약 시 기재\)<\/p>/.test(M.ctDocHTML(주택매매)) && !/class="ct-acct"/.test(M.ctDocHTML(주택매매)) && /class="ct-acct">\* 매도인 계좌 : /.test(M.ctDocHTML({ ...주택매매, specials: 주택매매.specials.slice(0, 8) })), '특약 마지막 줄에 매도인 계좌 칸 - 특약사항 한 항목(번호 붙음), 예전 계약서는 따로 한 줄');

  /* 부가세 - 주택 월세는 '해당 없음'(안 찍힘), 상가는 별도, 고르면 찍힌다 */
  주택임대.deal = { ...주택임대.deal, type: 'monthly', deposit: 10000000, rent: 500000, fee: 100000 };
  let h = M.ctDocHTML(주택임대);
  ok(M.ct부가(주택임대) === '해당 없음' && !/부가가치세 별도\) 은 매월/.test(h), '주택 월세의 부가세는 기본 해당 없음');
  주택임대.deal.vat = '별도'; 주택임대.deal.feeVat = '별도'; h = M.ctDocHTML(주택임대);
  ok(/\(부가가치세 별도\) 은 매월/.test(h) && /\(정액, 매월, 부가가치세 별도\)/.test(h), '고르면 차임·관리비에 부가세 별도가 찍힌다');
  ok(M.ct부가(상가임대) === '별도', '상가 임대차는 부가세 별도가 기본');

  /* 종료일 */
  ok(M.ct종료일('2026-11-05', 2, false) === '2028-11-04' && M.ct종료일('2026-11-05', 2, true) === '2028-11-05'
     && M.ct종료일('2026-11-05', 1, false) === '2027-11-04', '2년·1년 종료일 - 시작 전날 / 같은 날');
  ok(M.ct종료일('2028-02-29', 1, true) === '2029-02-28' && M.ct종료일('2026-03-01', 1, false) === '2027-02-28', '윤일·월초도 맞다');
  ok(M.ct종료일('2028-02-29', 1, false) === '2029-02-28', '대응하는 날이 없으면 그 달 말일 - 하루를 더 빼지 않는다(민법 제160조 제3항)');

  /* 갱신 특약 */
  const 갱 = M.ctNewDoc('lease', null, { cat: 'realty', sub: '아파트' });
  갱.renewOf = { contractDate: '2023-08-28', from: '2023-11-03', to: '2025-11-02', deposit: 500000000, rent: 0 };
  갱.deal.deposit = 525000000;
  const 줄 = M.ct갱신특약(갱);
  ok(/^본 계약은 2023년 8월 28일\(계약기간: 2023년 11월 3일부터 2025년 11월 2일까지\)에 계약된 본 소재지 임대차계약의 갱신계약으로 보증금을 금 오억원에서 금 오억이천오백만원으로 증액하는 계약이며/.test(줄[0]),
     '갱신 특약 1 - 지난 계약일·기간과 보증금 증액을 적는다');
  ok(/증액하는 금 이천오백만원은 이 계약서의 잔금일에 지급한다/.test(줄[1]) && /제6조의2제2항/.test(줄[2]), '갱신 특약 2·3 - 늘어난 만큼을 잔금일에 · 임대차 신고 안내');
  ok(M.ct특약묶음(갱) === 'renew' && !M.ct기본특약(갱).some(t => M.CT_계약일조항.test(t)), '갱신계약 기본 특약에는 작성일·체결일 줄이 없다');
  갱.deal.deposit = 500000000;
  ok(/보증금을 금 오억원 그대로 두는 계약이며/.test(M.ct갱신특약(갱)[0]) && !/증액하는/.test(M.ct갱신특약(갱)[1]), '보증금이 같으면 증액 줄이 없다');
  const 합의만 = M.ctNewDoc('lease', null, { cat: 'realty', sub: '아파트' }); 합의만.kind = 'agree';
  const 합특 = M.ct기본특약(합의만);
  { M.CT.phr = { list: [{ id: 'x1', g: 'lease', t: '주택 기본 항목', tag: '@home', base: true }, { id: 'x2', g: 'lease', t: '상가 기본 항목', tag: '@shop', base: true }] };
    const 주 = M.ct기본특약(M.ctNewDoc('lease', null, { cat: 'realty', sub: '아파트' })), 상 = M.ct기본특약(M.ctNewDoc('lease', null, { cat: 'realty', sub: '상가' }));
    ok(주.includes('주택 기본 항목') && !주.includes('상가 기본 항목') && 상.includes('상가 기본 항목') && !상.includes('주택 기본 항목'), '코드리뷰(11-20) - @home · @shop 기본 특약은 그 종류 계약서에만(거꾸로 들어가지 않는다)');
    M.CT.phr = null; }
  ok(합특.length === 12 && !합특.some(t => /^본 계약은 .*갱신계약으로/.test(t)) && !합특.some(t => M.CT_계약일조항.test(t)), '지난 계약서 없이 합의 재계약만 고르면 임대차 기본 특약(계약일 줄 빼고)');
  ok(M.ct부가({ form: 'lease', sub: '상가', deal: {} }) === '해당 없음' && M.ctNewDoc('lease', null, { cat: 'realty', sub: '상가', deal: 'monthly' }).deal.vat === '별도',
     '예전 상가 임대차 문서는 부가세 문구를 새로 붙이지 않고, 새로 만들 때만 별도를 넣는다');

  /* 화면 - 갱신은 기존 보증금이 계약금, 부속 서류 탭 */
  ok(/down: \+\(원\.deal && 원\.deal\.deposit\) \|\| 0/.test(js), '갱신계약은 기존 보증금으로 계약금을 낸 것으로 연다 - 잔금은 늘어난 만큼');
  ok(/data-act="ct-extra">부속 서류<\/button>/.test(js) && /function ctReceiptDocHTML/.test(js) && /function ctSettleDocHTML/.test(js) && /function ctHandDocHTML/.test(js),
     '부속 서류 탭 - 영수증 · 잔금정산서 · 물품인계 확인서');
  ok(/ct영수칸\(`영수인/.test(js) && /ct영수칸\(`지급인/.test(js), '영수증은 영수인·지급인 모두 성명·주소·연락처·날인 칸');
  ok(/function ct확정점검\(doc\)/.test(js) && /ct확정점검\(CT\.doc\)/.test(js), '확정 창에 확정 전 자동 점검 목록');

  /* 서버 - 부속 서류 값과 기본 특약 표 */
  const t = C.trackCheck({ extra: { fee: '250000', prepaid: 300000.4, ltm: -5, dayOwner: 'a', dirs: { prepaid: '-', x: '+' },
    adds: [{ n: '수도요금', amt: 12000, dir: '-' }, { n: '900101-1234567', amt: 1 }], itemsSet: true, items: [{ n: '카드키', q: '2', s: '' }, { n: '' }], attach: true, evil: 1 } });
  ok(t.extra.fee === 250000 && t.extra.prepaid === 300000 && !('ltm' in t.extra) && t.extra.dayOwner === 'a' && JSON.stringify(t.extra.dirs) === '{"prepaid":"-"}',
     '부속 서류 금액은 양의 정수만, 방향은 아는 항목만');
  ok(t.extra.adds[0].n === '수도요금' && t.extra.adds[1].n === '' && t.extra.items.length === 1 && t.extra.attach === true && !('evil' in t.extra),
     '주민번호 모양 글은 버리고, 빈 품목·모르는 칸은 버린다');
  ok(C.trackCheck({}).extra === undefined, '부속 서류가 없으면 track 에 extra 를 만들지 않는다');
  const 목록 = [{ id: 'aaaaaaaaaaaa', g: 'lease', t: '문구', tag: '' }];
  const 켬 = C.특약문구고침(목록, { op: 'set', id: 'aaaaaaaaaaaa', base: true });
  ok(켬.list[0].base === true && C.특약문구들(켬.list)[0].base === true, '내 특약 - 새 계약서에 기본으로(base) 를 켜고 저장한다');
  ok(!('base' in C.특약문구고침(켬.list, { op: 'set', id: 'aaaaaaaaaaaa', base: false }).list[0]), '끄면 base 가 빠진다');
}

/* ── 계약체결 문자 · 당사자 법인/공동명의 (2026-11-05 파트너 리뷰 2차) ── */
{
  const 문시작 = js.indexOf('/* ── 계약체결 문자 (2026-11-05'), 문끝 = js.indexOf('/* 칸을 고칠 때 - 다시 그리지 않고');
  const comma = s => String(s).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const CSM = new Function('S', 'comma', '한글금액', 'ct글날', `${js.slice(문시작, 문끝).replace(/function csPageHTML\(\)\{[\s\S]*?\n\}\n/, '')}\nreturn { CS, CT_문자기본, cs값, cs문자, cs칸들, cs잔금, cs읽기, cs붙여넣기 };`)(
    { agent: { office: '비버공인중개사사무소' } }, comma, M.한글금액, M.ct글날);
  ok(CSM.CT_문자기본.length === 10 && CSM.CT_문자기본.map(t => t.name).join('|') === '아파트 매매|아파트 전세|아파트 월세|아파트 약정(토허)|상가 매매|잔금 준비물 안내|계약 일정 안내|갱신 의사 확인|종료 확인|상가 임대차',
     '기본 문자 틀 10개 - 파트너 중개사가 쓰던 매매·전세·토허 약정 + 월세·상가 + 잔금 준비물 · 손님 일정 안내 · 갱신 의사 확인 · 종료 확인');
  const 매매틀 = CSM.CT_문자기본[0];
  ok(CSM.cs칸들(매매틀.text).includes('배액') && CSM.cs칸들(매매틀.text).includes('채권최고액'), '【칸 이름】을 입력칸으로 읽는다');
  Object.assign(CSM.CS.vals, { 목적물: '하남시 망월동 101동 1203호', 매매대금: 650000000, 계약금일부: 10000000, 중도금: 200000000, 잔금일: '2026-12-20', 계약서작성일: '2026-11-07' });
  let 글 = CSM.cs문자(매매틀);
  ok(/\*잔금: 385,000,000원 \/ 2026년 12월 20일/.test(글), '잔금 = 매매대금 − 계약금 10% − 중도금 (자동)');
  ok(/매도인은 20,000,000원\(계약금일부의 배액\)/.test(글) && /\n비버공인중개사사무소$/.test(글), '배액 = 계약금 일부 × 2 · 사무소명은 저절로');
  /* 2026-11-27 파트너 - 계약금은 비율 · 금액 · 글로, 날짜 · 금액 칸은 자유 글로 (11-28 코드리뷰로 검사 더함) */
  { const 옛값 = CSM.CS.vals, 옛없음 = CSM.CS.none;
    const 틀 = CSM.CT_문자기본[0], 줄 = (t, re) => (t.match(re) || [''])[0], 바탕 = { 목적물: 'x', 매매대금: 650000000, 계약금일부: 10000000, 중도금: 200000000 };
    const 해 = v => { CSM.CS.vals = { ...바탕, ...v }; CSM.CS.none = {}; return CSM.cs문자(틀); };
    ok(/\*계약금 10%/.test(해({})) && /\*잔금: 385,000,000원/.test(해({})), '계약금 칸을 비우면 10% · 잔금도 10% 로 계산');
    ok(/\*계약금 5%/.test(해({ 계약금: '5' })) && /\*잔금: 417,500,000원/.test(해({ 계약금: '5' })), '계약금 5 → 5% · 잔금도 그 비율로');
    ok(/\*계약금 50,000,000원/.test(해({ 계약금: '50000000' })) && /\*잔금: 400,000,000원/.test(해({ 계약금: '50,000,000원' })), '계약금을 금액으로 적으면 그 금액 · 잔금에서 그 금액을 뺀다');
    ok(줄(해({ 잔금일: '12월 말 · 협의 가능' }), /\*잔금:.*/).endsWith('/ 12월 말 · 협의 가능'), '날짜 칸에 적은 글은 그대로 나간다');
    ok(/\*중도금: 협의 \//.test(해({ 중도금: '협의' })), '금액 칸에 글을 적으면 그대로 · 뒤에 원이 붙지 않는다');
    ok(/\*잔금: 협의 \//.test(해({ 잔금: '협의' })), '잔금 칸에 글을 적으면 자동 계산으로 덮지 않는다(11-28 코드리뷰)');
    CSM.CS.vals = 옛값; CSM.CS.none = 옛없음; }
  ok(/계약서작성일: 2026년 11월 7일/.test(글) && /【계좌】/.test(글), '날짜는 글로, 비운 칸은 【 】 그대로 보인다');
  CSM.CS.none.채권최고액 = true; CSM.CS.none.중도금 = true; 글 = CSM.cs문자(매매틀);
  ok(!/근저당권/.test(글) && !/\*중도금:/.test(글) && /\*잔금: 585,000,000원/.test(글), '해당 없음을 고른 칸은 그 줄을 빼고, 중도금이 없으면 잔금이 다시 계산된다');
  ok(/cs기록\(\)[\s\S]{0,200}!\/계좌\/\.test\(k\)/.test(js) || /!\/계좌\/\.test\(k\) && CS\.vals\[k\]/.test(js), '보낸 기록에는 계좌 칸을 넣지 않는다');
  ok(/\['#\/partner\/contracts\/sms', '계약체결 문자', 'send', 'cms'\]/.test(js) && /sub === 'sms' \? csPageHTML\(\)/.test(js), '계약서 하위 메뉴에 계약체결 문자');
  ok(/function cs계약서\(e\)/.test(js) && /data-act="cs-log-ct"/.test(js), '보낸 기록에서 그 내용으로 새 계약서를 연다');

  /* 서버 - 틀 · 기록 */
  let y = C.문자고침({}, { op: 'tpls', tpls: [{ id: 'apt-sale', name: '아파트 매매 아주 긴 이름입니다요', text: '【목적물】' }, { id: 'BAD ID', name: 'x', text: 'y' }, { id: 'u1', name: '숨김', text: 'a', hidden: true }] });
  ok(y.tpls.length === 2 && y.tpls[0].name.length === 14 && y.tpls[1].hidden === true, '문자 틀 - 번호 모양·이름 14자·숨김만 받는다');
  ok(C.문자고침({}, { op: 'tpls', tpls: [{ id: 'a', name: 'a', text: '900101-1234567' }] }).code === 400, '주민번호가 든 틀은 거절');
  const 때 = new Date('2026-11-05T01:00:00Z');
  y = C.문자고침({}, { op: 'log-add', entry: { tpl: '아파트 매매', vals: { 목적물: 'A동', 계좌: '국민 123-45', 매도인계좌: 'x', 매매대금: 650000000, 메모: '900101-1234567' } } }, 때);
  ok(y.log.length === 1 && !('계좌' in y.log[0].vals) && !('매도인계좌' in y.log[0].vals) && !('메모' in y.log[0].vals) && y.log[0].vals.매매대금 === 650000000 && y.log[0].at === '2026-11-05T10:00:00',
     '보낸 기록 - 계좌·주민번호 글은 버리고, 시각은 한국 시각');
  const y2 = C.문자고침({ smsLog: y.log }, { op: 'log-add', entry: { tpl: '아파트 매매', vals: { 목적물: 'A동', 매매대금: 1 } } }, new Date('2026-11-05T01:05:00Z'));
  const y3 = C.문자고침({ smsLog: y2.log }, { op: 'log-add', entry: { tpl: '아파트 매매', vals: { 목적물: 'B동' } } }, 때);
  ok(y2.log.length === 1 && y2.log[0].vals.매매대금 === 1 && y3.log.length === 2, '같은 틀·목적물을 10분 안에 다시 보내면 그 줄을 고친다');
  const y4 = C.문자고침({ smsLog: y3.log }, { op: 'log-set', id: y3.log[1].id, a: true, b: false });
  ok(y4.log[1].a === true && y4.log[1].b === false && C.문자고침({ smsLog: y4.log }, { op: 'log-del', id: y4.log[1].id }).log.length === 1, '동의 회신 표시 · 지우기');

  /* 당사자 - 법인 · 공동명의 */
  const d = M.ctNewDoc('sale', null, { cat: 'realty', sub: '아파트' });
  d.parties.seller = { name: '김매도', phone: '010-1', addr: '서울', share: '1/2', co: [{ name: '이공동', phone: '010-2', addr: '하남', share: '1/2' }] };
  d.parties.buyer = { type: 'corp', name: '비버주식회사', rep: '박대표', bizNo: '123-45-67890', phone: '02-1', addr: '본점' };
  const h = M.ctDocHTML(d);
  ok(/김매도 <span class="sm">\(지분 1\/2\)<\/span>/.test(h) && /매도인 2<\/th>/.test(h) && /이공동 <span class="sm">\(지분 1\/2\)/.test(h), '공동명의자는 같은 칸을 이어 붙이고 지분을 적는다');
  ok(/사업자등록번호<\/th><td>123-45-67890/.test(h) && /비버주식회사 &nbsp; 대표이사 박대표 <span class="ct-seal">\(법인 인감 날인\)/.test(h) && /본점 소재지/.test(h), '법인은 법인명·대표이사·사업자등록번호·본점 소재지');
  ok(M.ct이름외(d.parties.seller) === '김매도 외 1명' && M.ct지분('1/2') === 0.5 && M.ct지분('50%') === 0.5 && isNaN(M.ct지분('')), '이름 외 n명 · 지분 읽기');
  ok(C.docCheck('sale', d) === null, '법인·공동명의가 든 계약서를 서버가 받는다(사업자등록번호는 주민번호 모양이 아니다)');

  /* 보낸 문자 붙여넣기 → 칸 */
  const 보낸 = CSM.cs문자(CSM.CT_문자기본[1], { 목적물: '미사 105동 802호', 보증금: 500000000, 계약서작성일: '2026-11-10', 입금일: '2026-11-05', 계약금일부: 5000000, 잔금일: '2027-01-15', 계약기간: '2', 채권최고액: 120000000 }, {});
  const 읽음 = CSM.cs읽기(보낸, CSM.CT_문자기본[1]);
  ok(읽음.목적물 === '미사 105동 802호' && 읽음.보증금 === 500000000 && 읽음.잔금일 === '2027-01-15' && 읽음.계약기간 === '2' && 읽음.채권최고액 === 120000000 && 읽음.계약서작성일 === '2026-11-10',
     '보낸 문자를 붙여 넣으면 틀의 칸 자리대로 다시 읽는다(금액·날짜·기간)');
  CSM.CS.sel = 'apt-sale'; CSM.CS.vals = {};
  ok(CSM.cs붙여넣기(보낸) >= 7 && CSM.CS.sel === 'apt-jeonse', '가장 많이 읽히는 틀(전세)로 바꿔 채운다');

  /* 대리인 */
  const dp = M.ctNewDoc('lease', null, { cat: 'realty', sub: '아파트' });
  dp.parties.lessor.name = '김임대'; dp.parties.lessor.proxy = { name: '김대리', rel: '배우자', phone: '010-9', addr: '서울', docs: { letter: true } };
  const hp = M.ctDocHTML(dp);
  ok(/임대인의<br>대리인/.test(hp) && /김대리 <span class="ct-seal">\(서명 또는 날인\)<\/span> <span class="sm">· 위임장·본인 인감증명서 첨부/.test(hp) && /배우자/.test(hp), '대리인 계약이면 본인 칸 아래 대리인 칸(관계·위임장 첨부)');
  ok(/function ctProxyDocHTML/.test(js) && /function ctReturnDocHTML/.test(js) && /\['bal','잔금'\], \.\.\.\(F\.lease \? \[\['ret','보증금반환금'\]\] : \[\]\)/.test(js) && js.includes("(탭 === 'rt' || (탭 === 'rc' && CT.extraRc === 'ret')) && F.lease ? ctReturnDocHTML(doc)"),
     '부속 서류에 위임장 · (임대차면) 영수증 단추에 보증금반환금(11-26 파트너)');
  ok(/대리인 계약 - 아직 체크하지 않은 것: \$\{빠짐\.join\('·'\)\}/.test(js), '확정 전 점검 - 위임장·인감증명서·본인 통화 확인 중 빠진 것');

  /* 임대차 만기 6개월 전 - 화면과 서버가 같은 날을 낸다 */
  const 자료 = { form: 'lease', sub: '아파트', cd: '2026-11-05', bd: '2026-12-01', ex: '2028-11-30', mid: 0, track: {} };
  const 화 = M.ct일정목록(자료).find(e => e.k === 'expiry'), 서 = C.일정목록(자료).find(e => e.k === 'expiry');
  ok(화 && 서 && 화.날 === '2028-05-30' && 서.날 === 화.날 && 화.이름 === '임대차 만기 6개월 전', '임대차 만기 6개월 전 알림 - 화면·서버 같은 날');
  ok(C.달빼기('2027-08-31', 6) === '2027-02-28' && !M.ct일정목록({ ...자료, form: 'sale' }).some(e => e.k === 'expiry'), '말일은 그 달 말일로 · 매매에는 만기 알림이 없다');
  ok(C.오늘알림({ ...자료, status: 'draft' }, C.알림설정(), '2028-05-30').every(e => e.k !== 'expiry')
     && C.오늘알림({ ...자료, status: 'sealed' }, C.알림설정(), '2028-05-30').some(e => e.k === 'expiry'), '만기 알림은 확정본만 보낸다');

  /* 자주 쓰는 단지 */
  let dj = C.단지고침([], { op: 'put', name: '미사강변센트럴자이', road: '경기도 하남시 미사강변대로 220', v: { guard: '있음', feeItems: ['전기료', '수도료'], bad: { x: 1 }, 'ex.evil': 'x', memo: '900101-1234567' } }, 때);
  ok(dj.list.length === 1 && dj.list[0].v.guard === '있음' && dj.list[0].v.feeItems.length === 2 && !('bad' in dj.list[0].v) && !('ex.evil' in dj.list[0].v) && !('memo' in dj.list[0].v),
     '단지 저장 - 글·수·글 목록만, 칸 이름은 영문 낱말, 주민번호 모양은 버린다');
  const dj2 = C.단지고침(dj.list, { op: 'put', name: '미사강변센트럴자이', v: { guard: '없음' } }, 때);
  ok(dj2.list.length === 1 && dj2.list[0].id === dj.list[0].id && dj2.list[0].v.guard === '없음' && C.단지고침(dj2.list, { op: 'del', id: dj.list[0].id }).list.length === 0,
     '같은 이름이면 덮어쓰고, 지우면 빠진다');
  ok(/const EX_단지절 = \/입지조건\|관리에 관한 사항\|비선호시설\|환경조건\//.test(js) && /\$\{exDanjiHTML\(doc\)\}/.test(js), '확인·설명서 작성 화면에 자주 쓰는 단지(⑤ 입지 · ⑥ 관리 · ⑦ 비선호 · ⑬ 환경)');
  ok(/data-act="cs-go"/.test(js) && /<b class="dz-ct">계약체결 문자<\/b>/.test(js), '중개사 대시보드에 계약체결 문자 단추');

  /* 진행 상태 · 한방 입력 · 잔금 완료 확인 */
  const tr = C.trackCheck({ state: 'done', hb: true, evil: 'x' }), tr2 = C.trackCheck({ state: 'weird' });
  ok(tr.state === 'done' && tr.hb === true && !('evil' in tr) && !('state' in tr2), '진행 상태는 준비·진행중·완료·보류·취소만 · 한방 입력 완료 체크');
  const 잔 = { form: 'sale', sub: '아파트', cd: '2026-11-05', bd: '2026-12-20', mid: 0, status: 'sealed', track: {} };
  const s화 = M.ct일정목록(잔).find(e => e.k === 'settle'), s서 = C.일정목록(잔).find(e => e.k === 'settle');
  ok(s화 && s서 && s화.날 === '2026-12-21' && s서.날 === s화.날, '잔금 다음 날 아침 잔금 완료 확인 - 화면·서버 같은 날');
  ok(!C.일정목록({ ...잔, track: { state: 'done' } }).some(e => e.k === 'settle'), '완료로 바꾸면 잔금 완료 확인이 멈춘다');
  ok(/data-act="ctk-state"/.test(js) && /r\.track && CT_진행\[r\.track\.state\]/.test(js), '일정·체크에서 진행 상태를 고르고 목록에 보인다');

  /* 확정 후 수정 · 수정됨 · 단기임대 · 개인정보 동의서 */
  ok(/r\.prev_id \? ' · 확정 후 수정'/.test(js) && /data-act="ct-open-prev">확정 후 수정한 판 · 앞 확정본 보기/.test(js), '확정 후 수정한 판 표시와 앞 확정본으로 가는 단추(판 사슬 = 수정 이력)');
  ok(/CT\.doc\.edited = \{ \.\.\.\(CT\.doc\.edited \|\| \{\}\), \[path\]: 원 \}/.test(js) && /수정됨 · 자동으로 채운 값/.test(js), '자동으로 채운 칸을 고치면 수정됨과 원래 값을 남긴다');
  ok(/\['m6', '6개월'\], \['m3', '3개월'\]/.test(js) && /function ct기간끝/.test(js), '단기임대 - 6개월·3개월 종료일');
  ok(/function ctPrivacyDocHTML/.test(js) && /보유·이용 기간/.test(js) && /동의를 거부할 권리/.test(js), '개인정보 수집·이용 동의서 - 목적·항목·보유 기간·거부권');

  /* 확정 전 초안 링크 */
  const 번 = '11111111-2222-3333-4444-555555555555', 지금 = 1793000000000;
  process.env.BK_SECRET_KEY = process.env.BK_SECRET_KEY || 'test-secret';
  const 표 = C.초안표(번, 3, 지금);
  ok(C.초안표읽기(표, 지금 + 1000).id === 번 && C.초안표읽기(표, 지금 + 1000).n === 3 && C.초안표읽기(표, 지금 + 8 * 864e5) === null, '초안 표는 7일 동안만 열리고 링크 번호를 담는다');
  ok(C.초안표읽기(표.slice(0, -2) + (표.endsWith('AA') ? 'BB' : 'AA'), 지금) === null && C.초안표읽기(표.replace('.3.', '.4.'), 지금) === null, '서명이 틀리거나 링크 번호를 바꾸면 열지 않는다');
  const 가린 = C.초안가림({ parties: { lessor: { name: '김', phone: '010-1234-5678', birth: '1970-01-01', co: [{ phone: '01099998888' }], proxy: { phone: '010-1111-2222' } } }, specials: ['연락은 010-5555-6666 으로'], edited: { a: 1 }, src: { a: 1 } });
  ok(가린.parties.lessor.phone === '010-****-5678' && 가린.parties.lessor.co[0].phone === '010-****-8888' && 가린.parties.lessor.proxy.phone === '010-****-2222' && !가린.src
     && !('birth' in 가린.parties.lessor) && !가린.edited && 가린.specials[0] === '연락은 010-****-6666 으로',
     '초안에서는 전화번호(특약 글 안까지)를 가리고 생년월일 · 자동값 원본을 뺀다');
  ok(C.초안가림({ specials: ['사무실 02-123-4567 · 계좌 123456-78-901234 · 금 300,000,000원 · 2026-11-20'] }).specials[0] === '사무실 ****4567 · 계좌 ****1234 · 금 300,000,000원 · 2026-11-20', '일반전화 · 계좌처럼 긴 숫자도 가리고 금액 · 날짜는 둔다');
  ok(C.trackCheck({ shareN: 2 }).shareN === 2 && !('shareN' in C.trackCheck({ shareN: -1 })), '링크 번호(shareN)는 양의 정수만');
  ok(/중개사무소가 이 링크를 끊었습니다/.test(fs.readFileSync(new URL('../api/_contract.js', import.meta.url), 'utf8')) && /if \(row\.status === 'sealed'\) return res\.status\(200\)\.json\(\{ ok: true, until: t\.until, form: row\.form, status: 'sealed' \}\)/.test(fs.readFileSync(new URL('../api/_contract.js', import.meta.url), 'utf8')),
     '링크를 끊으면 열지 않고, 확정된 계약서는 내용을 내보내지 않는다');
  ok(/확인·설명서는 초안 링크로 보내지 않습니다/.test(fs.readFileSync(new URL('../api/_contract.js', import.meta.url), 'utf8')), '확인·설명서는 초안 링크를 만들지 않는다');
  ok(/V\['#\/draft'\] = tok =>/.test(js) && /h\.startsWith\('#\/draft\/'\)\) html = V\['#\/draft'\]\(parts\[2\]\)/.test(js), '초안 보기 화면은 로그인 없이 #/draft/표 로 연다');

  /* 분양권 · 입주권 거래신고 도우미 */
  const 분 = M.ctNewDoc('presale', null, { cat: 'presale', sub: '아파트' });
  분.deal = { ...분.deal, price: 700000000, orgPrice: 600000000, premium: 100000000, down: 70000000, balanceDate: '2026-12-20' };
  const 분줄 = M.rpItems(분);
  ok(M.ct신고(분) && M.ct신고({ form: 'union' }) && C.신고대상('presale') && C.신고대상('union'), '분양권·입주권 전매도 신고 대상(화면·서버)');
  ok(!C.신고대상('sale', { use: 'etc' }) && C.신고대상('sale', { use: 'land' }) && !C.일정목록({ form: 'sale', use: 'etc', cd: '2026-12-01', bd: '2027-01-10' }).some(e => e.k === 'report'), '서버 - 입목 · 광업재단 · 공장재단 매매는 신고 알림 끔');
  { const 일 = { cd: '2026-12-01', bd: '2027-01-10' }, 있나 = (f, o) => f({ ...일, ...o }).some(e => e.k === 'prep');
    ok(있나(M.ct일정목록, { form: 'sale' }) && !있나(M.ct일정목록, { form: 'presale' }) && !있나(M.ct일정목록, { form: 'union' }) && !있나(M.ct일정목록, { form: 'sale', use: 'etc' })
       && 있나(C.일정목록, { form: 'sale' }) && !있나(C.일정목록, { form: 'presale' }) && !있나(C.일정목록, { form: 'union' }),
      '잔금 준비물 안내 일정 · 알림은 일반 부동산 매매만 - 분양권 · 입주권 · 입목재단은 뺀다(화면 · 서버, 11-24 파트너)'); }
  ok(js.includes('data-act="ctpi-open">잔금 준비서류 이미지</button>') && js.includes("data-act=\"rm-prep-img\"") && /async function ct잔금그림\(o\)/.test(js)
     && /\['매도인 잔금 준비서류', 내것\.seller\], \['매수인 잔금 준비서류', 내것\.buyer\]/.test(js) && js.includes("find(x => x && x.id === 'balance-guide')") && js.includes("navigator.share({ files: [new File([CT잔금그림], '잔금준비서류.png'"),
    '잔금 준비서류 이미지 - 일정·체크 · 대화방 단추, 한 장에 매도인 · 매수인, 바로 보내기(공유) · 저장');
  { const 방 = fs.readFileSync(new URL(길.api('_room.js')), 'utf8'), 피 = fs.readFileSync(new URL(길.api('feed.js')), 'utf8');
    ok(/const RM_대화 = false;/.test(js) && (방.match(/if \(!대화켬\(\)\) return 대화끔답\(res\);/g) || []).length === 2 && /BK_ROOM_CHAT === '1'/.test(방)
       && /kakaoCh: \/\^https/.test(방) && /if \(agent\.staff\) return res\.status\(403\)/.test(피) && /'kakao-ch-save'\)\s+return saveKakaoCh/.test(피)
       && js.includes('카카오톡 채널로 상담</a>') && js.includes("data-act=\"cta-kch\""),
      '사이트 안 대화 끔(11-24 대표님) - 화면 RM_대화 false · 서버는 보내기 410(BK_ROOM_CHAT=1 이면 켬), 손님 화면에 사무소 카카오톡 채널 단추 · 채널 주소는 대표만 저장'); }
  ok((fs.readFileSync(new URL(길.api('_contract.js')), 'utf8').match(/sub:doc->>sub,use:doc->>use/g) || []).length === 2, '서버 - 아침 알림 · 달력 구독 조회에 용도(use)를 같이 읽는다(입목 · 재단 신고 알림 끔)');
  ok(분줄.some(([s, l, v]) => s === '④ 거래대상 종류' && v === '분양권 · 전매') && 분줄.some(([s, l, v]) => l === '분양가격' && /600,000,000/.test(v)) && 분줄.some(([, l, v]) => /프리미엄/.test(l) && /100,000,000/.test(v)),
     '분양권 신고 도우미 - 거래대상 분양권·전매 · 분양가격 · 추가 지불액(프리미엄)');
  const 입 = M.ctNewDoc('union', null, { cat: 'union' }); 입.deal = { ...입.deal, rightValue: 300000000, extra: 50000000, premium: 200000000 };
  ok(M.rpItems(입).some(([, l, v]) => l === '권리가격' && /300,000,000/.test(v)) && M.rpItems(입).some(([, l, v]) => /추가 지불액/.test(l) && /250,000,000/.test(v)), '입주권 신고 도우미 - 권리가격 · 추가 지불액(추가분담금+프리미엄)');
  ok(C.일정목록({ form: 'presale', cd: '2026-11-05', track: {} }).find(e => e.k === 'report').이름 === '실거래신고 기한', '분양권 신고 기한 알림은 실거래신고 기한');
  ok(js.includes("잔금칸(잔금지연, '잔금 지연?'") && js.includes("잔금칸(오늘잔금, '오늘 잔금 - 완료 확인'") && js.includes('오후3시 = 지금시.getUTCHours() >= 15') && js.includes("!['done', 'cancel', 'hold'].includes((r.track || {}).state)"),
     '대시보드 할 일 - 잔금일 15시부터 완료 확인 · 지나면 잔금 지연(완료·취소·보류면 사라짐)');
  ok(js.includes("return 잔 < 오늘 && 잔 >= ct날더하기(오늘, -60) && 시 >= 9 ? 'late' : '';"), '잔금 지연은 잔금일이 60일 안에 지난 것만 - 예전 확정본이 쌓이지 않는다');
  ok(js.includes('const id = CT.id, 그때 = CT.track;') && js.includes('(CT.id === id ? CT.track : 그때) || {}'),
     '일정 저장 대기 중 다른 계약서로 넘어가도 앞 계약서에 빈 track 을 보내지 않는다');
  ok(js.includes('function exStateHTML(doc, s)') && js.includes('${esc(s.h)}${exStateHTML(doc, s)}') && js.includes('입력 필요 ${키.length - 채움}칸'), '확인·설명서 항목마다 입력 필요 칸 수 · 서류에서 채운 칸 수');
}

/* ── 보관함 · 휴지통 (2026-11-10 대표님 결정 1번 - 확정본은 휴지통까지만, 작성 중은 30일 뒤 지움, 영구 삭제는 대표만) ── */
{
  const feed = fs.readFileSync(new URL('../api/feed.js', import.meta.url), 'utf8');
  const t = C.trackCheck({ arch: '2026-11-10', trash: '2026-11-10' });
  ok(t && t.arch === '2026-11-10' && t.trash === '2026-11-10' && C.trackCheck({ trash: '어제' }) === null, 'track 에 보관함 · 휴지통 날짜(arch · trash)가 들어가고, 날짜 모양이 아니면 거절');
  ok(/case 'contract-bin':\s+await bin\(res, agent, b\)/.test(길.read ? '' : fs.readFileSync(new URL('../api/_contract.js', import.meta.url), 'utf8')), '서버 contract-bin - 보관함 · 휴지통으로 옮기고 되돌린다');
  ok(/'contract-del'[^\]]*\]\.includes\(w\)/.test(feed), '영구 삭제(contract-del)는 대표만 - 직원은 막는다');
  ok(js.includes("const ct보관칸 = r =>") && js.includes("data-act=\"ct-bin-tab\"") && js.includes("'ct-purge', id, '영구 삭제'") && js.includes("r.status === 'sealed' ? '영구 삭제는 대표만'") && /r\.track && r\.track\.room \? `<span class="ct-rnote">초대한 손님이 있어 지우지 않습니다/.test(js) && js.includes("ct휴지남은날(r) + '일 뒤 지워짐'") && js.includes('확정본지움 ?'),
     '목록 · 보관함 · 휴지통 칸 - 대화방이 있는 계약서는 영구 삭제 단추가 없고, 직원에게는 남은 날(확정본은 대표만)만 보인다');
  { const 서 = fs.readFileSync(new URL('../api/_contract.js', import.meta.url), 'utf8');
    ok(/'draft'\}&track->room=is\.null`, \{\s*method: 'DELETE'/.test(서) && (서.match(/track->>trash=lt\.\$\{날더하기\(오늘, -30\)\}&track->room=is\.null/g) || []).length === 2,
       '손님 대화방이 열린 작성 중 계약서는 영구 삭제 · 휴지통 30일 자동 삭제에서 빠진다(대화 · 파일이 주인 없이 남지 않게)'); }
  { const sql = fs.readFileSync(new URL('../../beaverknock-app/supabase/migrations/0045_contract_sealed_delete.sql', import.meta.url), 'utf8');
    ok(/old\.status = 'sealed'\s+and coalesce\(old\.track->>'trash', ''\) = ''/.test(sql) && sql.includes("- 'reported_at' - 'updated_at' - 'track'") && /new\.prev_id is null and old\.prev_id is not null\s+and \(to_jsonb\(new\) - 'reported_at' - 'updated_at' - 'track' - 'prev_id'\)/.test(sql), 'DB 잠금 0045 - 확정본은 휴지통에 있을 때만 지워지고, 내용은 여전히 못 고친다(앞 판이 지워져 prev_id 가 비는 것만 통과)'); }
  ok(js.includes("x.status === 'sealed' && ct살아있음(x) && (갱신도 || !ct갱신판인가(x))") && js.includes('const 뒤판 = ct앞판모음(모두, false)'), '목록에서 숨기는 앞 판은 확정 후 수정으로 이어진 것만 - 갱신계약의 원래 계약서는 남는다');
  ok(js.includes("${잠김 ? '이 확정본 휴지통으로' : '이 계약서 휴지통으로'}") && js.includes(".map(r => r.prev_id === 그것 ? { ...r, prev_id: null } : r)"), '확정본을 연 화면에서도 휴지통으로 · 지운 판을 가리키던 앞 판 연결은 화면에서도 끊는다');
  ok(/contracts\\\/new\)\/\.test\(location\.hash \|\| ''\)\) ct뒷자리지움\(\)/.test(js), '계약서 화면을 떠나면 주민번호 뒷자리를 지운다');
  ok(/현장사진값\(\(행\.track \|\| \{\}\)\.fpics\)\.map\(v => 현장경로\(agent\.id, id, v\.i\)\)/.test(fs.readFileSync(new URL('../api/_contract.js', import.meta.url), 'utf8')), '영구 삭제 - 현장 사진 파일도 지운다');
  ok(js.includes("const 계약 = (CT.list || []).filter(ct살아있음);") && js.includes("sub === 'schedule' ? ctSchedulePageHTML(살아)"), '보관함 · 휴지통 계약서는 대시보드 · 일정에서 빠진다');
  ok(js.includes('data-act="ct-trash-cur"') && !js.includes('>이 계약서 지우기<'), '작성 화면의 지우기는 휴지통으로(바로 지우지 않는다)');
}

/* ── 잔금 완료는 등록 물건을 건드리지 않는다 (2026-11-17 파트너 C1 시안 - 노출 종료는 중개사가 직접) ── */
ok(!('물건따라가기' in C) && js.includes('d.listingId = 물.id') && !js.includes('ct물건알림'), '계약서에 물건 번호만 남기고, 잔금 완료로 물건을 자동으로 옮기지 않는다');
/* ── 매물 등록 - 주소로 건축물대장 불러오기 (2026-11-17) ── */
ok(js.includes("what:'listing-bld'") && js.includes('S.form.lbun = a.bun') && js.includes('lbRowHTML()'), '매물 등록 - 고른 주소의 지번으로 건축물대장을 불러온다');

/* ── 계약현황 (2026-11-17 파트너 D14) ── */
{ const x = C.trackCheck({ signDate: '2026-11-03', agreedAmt: '5000000' });
  ok(x && x.signDate === '2026-11-03' && x.agreedAmt === 5000000, '일정 - 계약체결일 · 허가 약정금을 받는다');
  ok(C.trackCheck({ signDate: '11월 3일' }) === null && !('agreedAmt' in C.trackCheck({ agreedAmt: -1 })), '계약체결일은 날짜 모양만, 약정금은 양수만');
  ok(js.includes('data-act-ch="ct-row-st"') && js.includes("case 'ct-stop': return true;") && js.includes('async function ctRowState'), '계약현황 표에서 진행 상태를 바로 바꾼다(줄 열기로 번지지 않게)');
  ok(js.includes("data-act=\"ct-room\"") && js.includes('<th>계약체결일</th>') && js.includes('약정일 · 약정금'), '계약현황 표 - 이름 누르면 대화방 · 계약체결일 · 약정금 칸');
  ok(js.includes("'오늘 잔금'") && js.includes("'잔금 지연'") && js.includes('CT.qall') && js.includes("data-act-ch=\"ctq-form\""), '계약현황 요약 카드 · 보관함도 찾기 · 세부 종류 거르기'); }

/* ── 계약현황 직접 추가 · 빠른 고치기 (2026-11-17 파트너 D14 B ①) ── */
{ ok(C.docCheck('home-lease', { schema: C.CT_SCHEMA, form: 'home-lease', entry: 'manual' }) === null, '직접 추가한 계약서(doc.src)도 그대로 저장된다');
  const 서버 = fs.readFileSync(new URL('../api/_contract.js', import.meta.url), 'utf8');
  ok(서버.includes("entry:doc->>entry") && !서버.includes("src:doc->>src"), '목록에 직접 입력 표시(src)를 같이 준다');
  ok(js.includes("S.modal = { type:'ct-quick'") && js.includes("doc.entry = 'manual'") && js.includes("case 'ct-quick': ctQuickOpen();") && js.includes("case 'ctq-save': ctQuickSave();"), '계약현황 직접 추가 - 작성 중 계약서로 만든다');
  ok(js.includes('data-act="ct-qedit"') && js.includes("if(m.sealed || 전.balanceDate) 넣('balanceDate'") && js.includes("넣('signDate', 날(f.sd))"), '표에서 고치기 - 확정본은 날짜만 일정으로, 계약체결일은 언제나 일정');
  ok(js.includes("r.entry === 'manual' ? '<small class=\"ct-tag\">직접 입력</small>'"), '직접 입력한 줄은 표에 표시'); }

/* ── 계약서 전체화면 보기 (2026-11-17 대표님) ── */
ok(js.includes("case 'ct-full': CT.full = !CT.full;") && js.includes("CT.full ? ' ctx-full' : ''") && js.includes("e.key === 'Escape' && CT.full") && js.includes("알림창(false); CT.full = false;") && css.includes('html:has(.ctx-view.ctx-full){overflow:hidden}'), '계약서 서류 전체화면 - 같은 서류로 바로 고치기 · Esc · 화면 옮기면 닫힘');

/* ── 소재지는 지번 (2026-11-17 파트너) ── */
ok(js.includes('function ct소재지(P, 날인 = false){') && js.split('${ct소재지(P, ct옛날인(doc))}').length === 4 && js.includes('const 글 = ct소재지글(P); return 글 ? esc(글) : P.road ? esc(P.road) : 빈칸(300); }') && !js.includes('비워 두면 찾은 지번이 찍힙니다'), '계약서 · 확인·설명서 소재지는 지번 먼저, 도로명은 괄호 (설명 문구는 뺐다 · 2026-11-19)');

/* ── 공동중개 사무소 (2026-11-17 파트너) ── */
{ ok(C.등록키('41450-2019-00217') === C.등록키('41450-2019-217') && C.등록키(' 가3665-4 ') === '가36654', '공동중개 찾기 - 등록번호 정규화(앞 0 · 옛 번호)');
  ok(C.docCheck('sale', { schema: C.CT_SCHEMA, form: 'sale', coBrokers: [{ office: '미사중앙', regNo: '41450-2019-00217', phone: '031-000-0000' }] }) === null, '공동중개 사무소 등록번호는 주민번호로 잘못 잡히지 않는다');
  const 서버 = fs.readFileSync(new URL('../api/_contract.js', import.meta.url), 'utf8');
  ok(서버.includes("case 'contract-broker':") && 서버.includes("등록번호와 대표자명이 명부와 맞지 않습니다"), '명부 찾기 - 대표자명을 적었으면 맞을 때만');
  ok(js.includes("case 'ct-cobrk-add'") && js.includes("what:'contract-broker'") && js.includes("(doc.coBrokers || []).map((c, i) =>") && js.includes('공동중개 사무소 더하기'), '계약서 공동중개 사무소 - 더하기 · 명부에서 채우기 · 서명란 인쇄'); }

/* ── 법인등록번호 (2026-11-17 대표님) ── */
{ const 문서 = (p) => ({ schema: C.CT_SCHEMA, form: 'sale', parties: p });
  ok(C.docCheck('sale', 문서({ seller: { type: 'corp', name: '주식회사 가', corpNo: '110111-1234567' } })) === null, '법인 당사자의 법인등록번호는 저장된다');
  ok(/주민등록번호/.test(C.docCheck('sale', 문서({ seller: { name: '홍길동', corpNo: '900101-1234567' } })) || ''), '개인 당사자에 같은 칸이 있으면 주민번호로 막는다');
  ok(/주민등록번호/.test(C.docCheck('sale', 문서({ seller: { type: 'corp', corpNo: '110111-1234567', addr: '900101-1234567' } })) || ''), '법인이라도 다른 칸의 주민번호는 막는다');
  ok(C.docCheck('sale', 문서({ seller: { type: 'corp', corpNo: '1101-11' } })) === null && /13자리/.test(C.확정필수('sale', 문서({ seller: { type: 'corp', corpNo: '1101-11' } })) || '') && /13자리/.test(C.docCheck('sale', 문서({ seller: { type: 'corp', corpNo: '11011112345678' } })) || ''), '법인등록번호 - 적는 도중에는 저장되고 확정할 때 13자리를 본다');
  ok(js.includes("ctIn(`parties.${k}.corpNo`, '법인등록번호'") && js.includes("<th>법인등록번호</th><td>${ct칸(b + '.corpNo'") && js.includes('delete x.bizNo; delete x.corpNo;'), '법인등록번호 칸 - 입력 · 인쇄 · 개인으로 바꾸면 지움'); }

ok(js.includes('<button type="button" class="ctx-fullbtn" data-act="ct-full"') && js.split('data-act="ct-full"').length === 4 && css.includes('.ctx-fullbtn{position:absolute;'), '전체화면 단추는 단추 줄과 따로 서류 위에 떠 있다(단추 줄 구조는 그대로 · 정보 입력 왼쪽 칸의 미리보기 하나 더)');
ok(js.includes('function ct기능칸(doc, 잠김, 탭){') && js.includes("${배치 === 'info' ? ct기능칸(doc, 잠김, 탭) : ''}") && js.includes("CT.lay = v === 'form' ? 'form' : 'info'; CT.full = false;") && css.includes('.ctx-body.lay-info .ctx-toolcol{'), '정보 입력 - 왼쪽 기능 칸(전자계약 순서) · 새 계약서는 정보 입력으로 (2026-11-18 파트너 · 대표님)');

/* ── 소재지 따로 고치기 · 공적장부 우선 · 매물등록 메뉴 (2026-11-17 대표님) ── */
ok(js.includes("ct칸('property.show', P.show || P.jibun || P.road || '', 240) + ' ' + ct칸('property.detail'") && js.includes("ctIn('property.show', '소재지 <span class=\"req\" aria-label=\"필수\">*</span>', { w:8 })") && js.includes("ctIn('property.detail', '상세주소', { w:4 })") && js.includes('const ct소재지다름 = P =>') && js.includes("if(ctGet(doc, 'property.jibun') !== s.jibun){ ctSet(doc, 'property.jibun', s.jibun);"), '소재지 - 찍히는 글자는 따로 고치고 찾은 주소는 그대로 · 공적장부 지번이 먼저');
ok(js.includes("V['#/partner/listings/open'] = () => V['#/partner/listings']();") && js.includes("['#/partner/listings/open', '등록 매물', 'list', 'lr',") && js.includes("!L.seed && !!등록상태(L)"), '매물등록 메뉴 - 노출 중 · 노출할 수 있는 매물만(매물장부는 그대로)');

/* ── 화면 검수 (2026-11-17 PC · 휴대폰) ── */
ok(css.includes('.modal .box.ct-qbox{max-width:560px}') && css.includes('.ct-qbox .ct-grid > .w12{grid-column:1/-1}') && css.includes('body.mo .ct-qbox .inp{min-height:44px;font-size:16px}'), '직접 추가 창 - 폭이 모달 기본(440px)에 지지 않고, 휴대폰 입력 칸은 44px · 16px');
ok(js.includes('class="lg-sw" role="tablist"') && js.includes("if(MG.f === 'done') MG.f = '';") && css.includes('.lg-tiles.n3{grid-template-columns:repeat(3,minmax(0,1fr))}'), '매물장부 · 매물등록 오가는 단추(휴대폰 길) · 거르기 물려받지 않음 · 요약 3칸');

/* ── 코드리뷰 9건 (2026-11-17) ── */
{ const 문서 = p => ({ schema: C.CT_SCHEMA, form: 'sale', property: p, deal: { price: 1, down: 1, balanceDate: '2026-12-01' }, contractDate: '2026-11-17' });
  ok(C.확정필수('sale', 문서({ jibun: '망월동 1095' })) === null && /소재지/.test(C.확정필수('sale', 문서({})) || ''), '소재지 필수 - 도로명이 없어도 공적장부 지번이 있으면 채운 것');
  ok(js.includes("if(id && CT.id === id){ CT.id = null; CT.doc = null;") && js.includes('const 소재바뀜 = !m.id || 글(f.road, 200) !== 글(m.road0, 200);'), '표 고치기 - 편집 화면의 옛 사본을 버리고, 소재지는 손댔을 때만');
  ok(js.includes('if(!(+L.dep > 0) || 대조안함(L.deal)) return [];') && js.includes("L.status==='active' && +L.dep > 0"), '금액 없는 장부 물건은 손님과 대조하지 않는다');
  ok(js.includes("...(P.show ? { show: P.show } : {})") && js.includes("p === 'property.road' ? (ctGet(doc, p) || ctGet(doc, 'property.jibun') || ctGet(doc, 'property.show'))"), '확인·설명서가 찍히는 소재지를 물려받고, 화면 필수도 지번을 본다');
  const feed = fs.readFileSync(new URL('../api/feed.js', import.meta.url), 'utf8'), 확인 = fs.readFileSync(new URL('../api/agent-verify.js', import.meta.url), 'utf8');
  ok(feed.includes("overLimit('bld:ip:' + ipOf(req), 400, 864e5)) return res.status(429)") && 확인.includes('const keyOf = regKey;'), '매물 대장 조회 접속지 한도 · 등록번호 정규화 한 벌'); }

/* ── 체결문자 → 계약현황 · 공동중개 줄 · 중도금 n차 · 공적장부 상태 (2026-11-17) ── */
{ const 서버 = fs.readFileSync(new URL('../api/_contract.js', import.meta.url), 'utf8');
  ok(js.includes('async function cs현황줄(e){') && js.includes("doc.entry = 'sms';") && js.includes('CT.doc = cs문서(e);') && js.includes('data-act="cs-log-row"'), '체결문자 보낸 기록 → 계약현황 줄(작성 중 계약서) · 계약서 열기와 같은 문서 만들기를 쓴다');
  /* 2026-12-07 화면 점검 - 빈 양식(부속서류 빈 양식에 쓰기 · 올린 계약서의 부속서류 쓰기)은 저장하지 않는다. 임시저장을 누르면 계약서가 목록에 새로 생겼다 */
  ok(js.includes("if(CT.빈쓰기 && CT.빈쓰기 === CT.doc){ if(!silent) toast('빈 양식은 저장하지 않습니다") && js.includes("if(ct빈쓰기중(CT.doc)){ toast('빈 양식은 저장하지 않습니다")
     && js.includes(": ct빈쓰기중(doc) ? '' : `${배치") && js.includes('빈 양식 · 적은 글은 저장하지 않습니다') && js.includes("잠김 || F.explain || ct빈쓰기중(CT.doc) ? '' : `<button class=\"btn sec sm\" data-act=\"ct-share\">"),
    '빈 양식은 임시저장 · 확정 · 초안 링크 · 확인설명서 만들기를 막고 단추도 뺀다(눌러도 계약서가 새로 생기지 않는다)');
  ok(js.includes("(전체.length || (현황 && !칸 && !갱신탭 && ct외부줄들().length))"), '올린 계약서만 있어도 계약현황 표가 그려진다(우리 계약서 0건일 때 ‘올린 계약이 없습니다’ 가 떴다)');
  ok(js.includes('function ct현황표(rows, 외부 = []){') && js.includes('<tr data-act="ext-edit"') && js.includes('function ct외부줄들(){'), '계약현황 표에 다른 사무소 계약서(공동중개) 줄');
  ok(js.includes('const ct중도더 = d => ct중도2(d) && Array.isArray(d.mids)') && js.includes("case 'ct-mid-add':") && js.split('차 중도금</th><td>${돈(`deal.mids.').length === 4 && 서버.includes('mx:doc->deal->mids'), '중도금 3~5차 - 합계 · 서류 세 양식 · 목록');
  ok(js.includes('function ct장부상태(){') && css.includes('.scan-st{display:grid;'), '공적장부 반영 상태 줄'); }

/* ── 계약서 입력 방식 세 가지 (2026-11-17 대표님) ── */
ok(js.includes("const CT_배치 = [['info', '정보 입력'") && js.includes("case 'ct-lay': ct배치바꿈(v); return true;") && js.includes("배치 !== 'both' ? ' lay-' + 배치 : ''") && js.includes("localStorage.setItem('bk.ctLay', CT.lay)")
  && css.includes('.ctx-body.lay-info .ctx-view{display:none}') && css.includes('.ctx-body.lay-form .ctx-side .ctx-scroll{display:none}') && js.includes('>서식에서 확인</button>'), '계약서 입력 방식 - 정보 입력 · 서식 입력 · 정보 + 서식을 고르고 오간다');

/* ── 코드리뷰 · 화면 점검 (2026-11-17, 26.11.17.17) ── */
ok(js.includes("CT.mode === 'scan') ? 'both' : 고른배치 === 'info' && 탭 === 'x' ? 'extra' : 고른배치;") && js.includes("Math.min(크게 ? 1.7 : 1,") && js.includes("if((CT.lay === 'form' && CT.mode !== 'edit') || CT.mode === 'scan') CT.mode = 'edit';"), '입력 방식 - 확인·설명서는 서식 입력으로 가지 않고, 서식 입력 · 전체화면은 서류를 키운다');
ok(js.includes('doc.deal.down = 0;') && js.includes("if(같은줄){ CS.rowBusy = '';") && js.includes('if(CT.id === id && CT.dirty) return toast(') && !js.includes("&& !n && CT.doc.deal) delete CT.doc.deal.mids;") && js.includes('if(D && D.mids && !(+D.mid && +D.mid2)) delete D.mids;'), '체결문자 줄 중복 · 추정 계약금 없음 · 저장 전 고침 지키기 · 숨은 중도금은 저장할 때 지우기(칸을 잠깐 비운 동안에는 둔다)');

/* ── 3~5차 중도금 일정 · 영수증 (2026-11-17) ── */
{ const 서버 = fs.readFileSync(new URL('../api/_contract.js', import.meta.url), 'utf8');
  ok(서버.includes("이름: `${i + 3}차 중도금`, 날: 날만(x.date)") && js.includes("이름: `${i + 3}차 중도금`, 날: ct날만(x.date)"), '3~5차 중도금 일정 - 서버와 화면이 같은 규칙');
  ok(js.includes('const ct영수더 = (D, k) =>') && js.includes("['down','mid','mid2','mx0','mx1','mx2','bal','ret'].includes(v)"), '영수증 - 3~5차 중도금도 고른다'); }

/* ── 대표님 결정 반영 (2026-11-17, 26.11.17.19) - 계약서 판독 · 날짜 바뀜 주황 · 소유자 이름 ── */
{ const SC2 = await import(길.api('_scan.js')), EX2 = await import(길.api('_ext.js'));
  const 깨끗 = SC2.extClean('설명 {"title":"망월동 1095 미사 101동 302호 900101-1234567","kind":"매매","price":"500,000,000","cd":"2026-11-20","md":"","bd":"2026-13-40x","name":"홍길동"} 끝');
  ok(깨끗 && 깨끗.kind === '매매' && 깨끗.price === 500000000 && 깨끗.cd === '2026-11-20' && 깨끗.bd === '' && !/900101/.test(깨끗.title) && !('name' in 깨끗), '계약서 판독 - 정해진 칸만 받고 주민번호 꼴은 지운다');
  ok(SC2.extClean('읽을 수 없음') === null && /이름[^.]*주민등록번호[^.]*적지 않는다/.test(SC2.EXT_SYSTEM), '계약서 판독 - 못 읽으면 null · 당사자 정보는 적지 않게 시킨다');
  const 서버 = fs.readFileSync(new URL('../api/_contract.js', import.meta.url), 'utf8'), 방침2 = fs.readFileSync(new URL('../privacy.html', import.meta.url), 'utf8');
  ok(서버.includes("b.mode === 'ext' && Date.now() < 계약서판독부터") && 서버.includes("Date.parse('2026-11-23T15:00:00Z')") && 방침2.includes('공동중개 계약서 판독') && 방침2.includes('2026년 11월 24일 적용'), '계약서 판독은 처리방침 개정 7일 뒤(11월 24일)부터');
  const 하나 = EX2.외부하나({ id: 'aaaaaaaaaaaa', title: '가', chg: ['bd', 'x', 'bd'] });
  ok(하나 && 하나.chg.join() === 'bd' && !('chg' in EX2.외부하나({ id: 'aaaaaaaaaaaa', title: '가' })), '공동중개 계약서 - 고친 날짜 칸 표시(chg)는 cd · md · bd 만');
  const feed = fs.readFileSync(new URL('../api/feed.js', import.meta.url), 'utf8');
  ok(feed.includes("if (옛[k] && v[k] && 옛[k] !== v[k]) 바뀜.add(k)") && js.includes("칸날(t.balanceDate || r.bd, 원(잔), !!(t.balanceDate && r.bd && t.balanceDate !== r.bd))") && css.includes('.ct-tbl .chg{color:#B25E00;font-weight:700}'), '계약현황 표 - 바뀐 날짜 주황');
  ok(feed.includes("owner: 메모글(m.owner, 40)") && feed.includes("need: 'owner_name'") && js.includes("칸('owner', '등기부상 소유자 이름'") && 방침2.includes('등기부상 소유자 성명'), '매물 등기부상 소유자 이름 - 비공개 메모(암호화) · 이름이 있어야 소유자 확인'); }

/* ── 가격 변동 알림톡 · 사무소끼리 날짜 금액 공유 (2026-11-17 대표님) ── */
{ const EX3 = await import(길.api('_ext.js'));
  const 지금 = [{ id: 'aaaaaaaaaaaa', title: '가', link: 'K7M2QX9P', price: 100, cd: '2026-11-20', md: '', bd: '2026-12-20', ack: { price: 100, cd: '2026-11-20', md: '', bd: '2026-12-20' } }, { id: 'bbbbbbbbbbbb', title: '나' }];
  const 같음 = EX3.공유합치기(지금, { K7M2QX9P: { price: 100, cd: '2026-11-20', md: '', bd: '2026-12-20' } }), 바뀜 = EX3.공유합치기(지금, { K7M2QX9P: { price: 100, cd: '2026-11-20', md: '', bd: '2027-01-10' } }), 끊김 = EX3.공유합치기(지금, {});
  ok(!같음.changed && !(같음.view[0].chg || []).length && 바뀜.changed && 바뀜.stored[0].bd === '2027-01-10' && 바뀜.view[0].chg.join() === 'bd' && 끊김.view[0].lost === true && !('link' in 바뀜.view[1]), '공유 합치기 - 같으면 그대로, 상대가 바꾸면 값 따라가고 주황(chg), 코드가 끊기면 lost');
  ok(EX3.외부하나({ id: 'aaaaaaaaaaaa', title: '가', link: 'K7M2QX9P' }).link === 'K7M2QX9P' && !('link' in EX3.외부하나({ id: 'aaaaaaaaaaaa', title: '가', link: '<script>' })), '공유 코드는 영문 · 숫자 8자리만 받는다');
  const 서버 = fs.readFileSync(new URL('../api/_contract.js', import.meta.url), 'utf8'), feed3 = fs.readFileSync(new URL('../api/feed.js', import.meta.url), 'utf8'), 매치 = fs.readFileSync(new URL('../api/_match.js', import.meta.url), 'utf8'), 내 = fs.readFileSync(new URL('../api/my.js', import.meta.url), 'utf8');
  ok(C.trackCheck({ xcode: 'K7M2QX9P' }).xcode === 'K7M2QX9P' && !('xcode' in C.trackCheck({ xcode: 'abc' })) && 서버.includes('delete t.xcode;') && 서버.includes('...(지금.xcode ? { xcode: 지금.xcode } : {})'), '공유 코드는 서버만 바꾼다(화면의 일정 저장이 못 바꾸고 지우지도 못한다)');
  ok(서버.includes("title") === true && 서버.includes('share: { price: s.price, cd: s.cd, md: s.md, bd: s.bd }') && !/share: \{[^}]*(title|parties|road|phone)/.test(서버), '공유로 나가는 것은 금액 · 날짜뿐(당사자 · 소재지 · 연락처 없음)');
  ok(매치.includes("process.env.SOLAPI_TPL_PRICE") && 매치.includes('price_alert=eq.true') && 매치.includes('6 * 3600e3') && 매치.includes("price_alert: on") && 내.includes("body.what === 'match-alert'") && feed3.includes('await Promise.race([가격바뀜알림(뒤행, cur)'), '가격 변동 알림톡 - 템플릿이 있을 때만 · 끈 손님 제외 · 6시간에 한 번 · 손님이 끌 수 있다');
  ok(js.includes('data-act="pa-toggle"') && js.includes("what:'match-alert'") && js.includes('data-act="ext-link"') && js.includes('function ct공유카드(){'), '화면 - 손님 가격 알림 끄기 · 공유 코드 만들기 · 코드로 불러오기'); }

/* ── 매물등록 현황 네 상태 (2026-11-18 파트너 C1 시안) ── */
ok(js.includes('function 등록상태(L){') && js.includes("상:'등록실패'") && js.includes("상:'임시저장'") && js.includes("상:'노출종료'") && js.includes("openedAt:x.opened_at||''") && css.includes('.lg-tiles.n5{'), '매물등록 현황 - 등록중·노출 / 임시저장 / 노출종료 / 등록실패');

/* ── 실제 화면 확인에서 찾은 것 (2026-11-18) ── */
ok(js.includes("if((CT.lay === 'form' && CT.mode !== 'edit') || CT.mode === 'scan') CT.mode = 'edit';") && js.includes('<span class="eqb ct-headb">') && !js.includes('<span class="eqb" style="display:flex;gap:8px"><button class="btn sec sm" data-act="ct-quick">') && css.includes('.ext-box .eqb{width:100%}'), '서류 채우기 단계에서도 서식 입력이 먹고 · 계약현황 머리 단추 세 개는 한 묶음 같은 폭');

/* ── 작성 중 계약서에 체결문자 적용 (2026-11-18 파트너) ── */
ok(js.includes('function ct문자적용(e){') && js.includes("data-act=\"ct-sms-pick\"") && js.includes("case 'ct-sms-use':") && js.includes("if(!(+D.down > 0) && +N.down > 0)"), '작성 중인 계약서에 체결문자 적용 - 금액 · 날짜 · 계약금은 비어 있을 때만');
/* 2026-12-08 파트너 '저장한 계약체결 문자를 계약서 작성 때 목록에서 고르는 기능이 안 보임' - 이름을 메뉴와 맞추고, 서식 입력 방식에도 단추, 바로 열어도 목록이 뜨게 */
ok(js.includes('>계약체결 문자 적용</button>') && js.includes("${배치 === 'form' ? ct문자적용단추() : ''}") && js.includes("(S.modal && S.modal.type === 'ct-sms-pick')) render();") && js.includes("${!CS.loaded ? 뼈대('lines', 4)"), '계약체결 문자 적용 - 계약서에 직접 입력 방식에도 단추 · 기록을 다 받은 뒤 목록을 다시 그림');

/* ── 2026-11-18 점검 ── */
{ const v = C.부속값({ fee: 100000, names: { fee: '관리비 정산', rent: '', x: 'y' }, dirs: { fee: '+', rent: '-', bad: '+' } });
  ok(v && v.names && v.names.fee === '관리비 정산' && !('rent' in v.names) && v.dirs.fee === '+' && v.dirs.rent === '-' && !('bad' in v.dirs), '정산서 일할 두 줄의 이름 · 방향이 저장된다'); }
ok(!C.일정목록({ form: 'sale', bd: '2026-12-01', track: { state: 'hold' } }, C.알림설정 ? C.알림설정({}) : undefined).some(e => e.k === 'settle'), '보류 계약에는 잔금 완료 확인을 넣지 않는다');

/* ── 2026-11-19 파트너 계약서 세부 요청 ── */
ok(js.includes('function ct문서탭(doc, 탭){') && js.includes('function ct스캔칸(){') && js.includes("['form', F.explain ? '양식에 직접 입력' : '계약서에 직접 입력']") && !js.includes('<div class="ctx-tabs" role="tablist">'), '작성 화면 - 서류 탭 · 왼쪽 공적장부 올리기 · 계약서에 직접 입력 단추 · 입력 판 위 탭 없음');
ok(js.includes('function ct부동산표(doc){') && js.includes('function ct대금표(doc){') && js.includes('function ct기간표(doc){') && js.includes("'property.landRatioDen'") && js.includes('은 계약시에 지불하고 영수함.'), '정보 입력 - 전자계약 표 · 대지권 종류와 비율 분리');
ok(js.includes('data-in="ctsall:x"') && js.includes("else if(kind === 'ctsall')") && !js.includes('data-v="">+ 빈 특약') && js.includes('>+ 중개사무소 추가</button>') && js.includes('대리인</button>'), '특약 한 칸 · 중개사무소 추가 · 대리인 단추');
ok(js.includes("case 'ct-addr-pop':") && js.includes("if(S.modal.type==='ct-addr-pop')") && !js.includes('‘정보 + 서식’으로 바꿨습니다'), '계약서에 직접 입력 - 소재지 주소 검색 · 화면이 강제로 바뀌지 않음');

ok(js.includes("영수자 ${ct칸('deal.downBy', D.downBy, 70)} (인)") && js.includes("ct입('deal.downBy'") && js.includes('data-act="ct-addr-pop" data-v="${esc(path)}">주소 검색</button>') && js.includes('data-ph="" style="min-width:${ww}px"') && !js.includes('없으면 비워 둡니다</span>'), '직접 입력 - 영수자 · 주소 칸 주소 검색 · 회색 예시글 없음 (2026-11-19 점검)');

ok(js.includes("|| a.jibun || full });") && js.includes("ctSet(doc, 'property.show', s.jibun)") && !js.includes('부가가치세 제외</span>') && js.includes("case 'ct-mid2-add':") && js.includes("매매?'인도일/계약일'") && js.includes('공동명의인</button>') && js.includes('const ct특약번호글 = sp =>'), '소재지 · 상세주소 · 등기부 우선 · 금액 꼴 · 2차 중도금 · 인도일/계약일 · 공동명의인 · 특약 번호 (2026-11-19 파트너)');

/* ── 2026-11-19 파트너 '직접 입력에도 똑같이' · 코드리뷰 ── */
ok(js.includes("도로 = 날인 && P.road && 글 && 글 !== P.road") && js.includes('function ct중도단추(D){') && js.includes("${+D.mid || CT편집칸 ? `<tr><th class=\"w\">") && js.includes('function ct서류특약단추(doc){') && js.includes('function ct서류당사자단추(label, x, k){') && js.includes('data-act="ct-cobrk-add">+ 중개사무소 추가</button>\' : \'\'}'), '계약서에 직접 입력 - 도로명 줄 없음 · 중도금 · 특약 줄 · 공동명의인 · 대리인 · 중개사무소 추가');
ok(js.includes("unit: [P.road, P.show, P.detail].filter(Boolean).join(' ')") && js.includes('data-act="ct-open" data-v="${esc(doc.contractId)}">계약서</button>') && !js.includes("넣기('ex.zone', s.zone)"), '대장 불러오기에 상세주소(동 · 호) · 확인·설명서에서 계약서로 · ③ 토지이용계획은 자동으로 채우지 않는다');
ok(js.includes('name0: 쪽[0].name, bytes0: 쪽[0].bytes') && js.includes('if(!CT.id && !ct소재지있음(CT.doc.property)) return;') && js.includes("문서.property.road || 문서.property.jibun || 문서.property.show") && js.includes("const A = 왼('ctsall:x'); if(A) A.value = ct특약번호글(CT.doc.specials);") && js.includes("+m[1] === i + 1 || !/^\\d/.test(t.slice(m[0].length))"), '코드리뷰 - 사진 더하기 합계 · 직접 적은 소재지 제목/자동저장 · 서류에서 고친 특약 맞춤 · 날짜로 시작하는 특약');

ok(js.includes("if(!n && 왼쪽칸) return ct대장오류();") && js.includes("에 지급하며${CT편집칸 ? ct중도단추(D) : ''}</td></tr>") && js.includes("case 'phr-list':") && js.includes('더 보기 +${남}</button>') && js.includes('async function 줄이기(file, 장수 = 1){') && css.includes('.ct-secst{min-height:28px}'), '작성 화면 다듬기 - 공적장부 안내 한 곳 · 중도금 단추 줄 안 · 내 특약으로 담기 · 더 보기 · 여러 장이면 더 줄임 (2026-11-19 UI 점검)');

ok(js.includes("ctDocHTML({ ...j.doc, __sealedAt: j.sealed ? j.sealed_at || '' : '' })") && js.includes("if(!(+CT.doc.deal.mid > 0)) return toast('중도금(1차) 금액을 먼저 적어 주세요") && js.includes('function 같은지번(글, a){') && js.includes('function ct지울까(있음, 제목, 하기){') && js.includes("aria-label=\"작성 방식\"") && js.includes("return [소재, 상세, 부분].filter(Boolean).join(' ')"), '점검 - 확정본 도로명 줄 · 2차는 1차 뒤 · 같은 지번만 읽은 소재지 유지 · 빼기 전 확인 · 머리 단추는 고른 배치 · 부속 서류 부동산 표시 (2026-11-19 리뷰)');

ok(css.includes('html body.mo table.ec tr{display:grid;grid-template-columns:64px minmax(0,1fr)') && css.includes('html body.mo .inp.ec-in{flex:1 1 90px;min-width:0;width:auto!important;height:44px') && css.includes('body.mo .scan-slot{flex-direction:column') && js.includes('const ct옛날인 = doc =>') && js.includes("+D.mid2 > 0 || (CT편집칸 && D.mid2On)"), '휴대폰 입력 표 · 서류 카드 · 옛 확정본만 도로명 줄 · 2차만 적은 중도금 인쇄 (2026-11-19 UI 점검 · 리뷰)');

ok(!js.includes('나란히 보기</button>') && js.includes("[['info', '칸 입력'], ['form', F.explain ? '양식에 직접 입력' : '계약서에 직접 입력']]") && js.includes("ct배치바꿈('info'); toast('이 칸은 입력 칸에서 적습니다") && css.includes('.ctx-body.lay-extra{grid-template-columns:minmax(0,1fr)'), '작성 방식은 칸 입력 · 계약서에 직접 입력 두 가지 - 나란히 보기 없음 · 부속 서류는 위아래 (2026-11-19 파트너)');

/* ── 확인·설명서 법정 서식 격자 · 별지 · 양식에 직접 입력 (2026-11-19 파트너) ── */
{ const 문서 = M.exNewDoc(null, 'explain-home'); 문서.ex.ownLand = '성명: 홍길동'; 문서.ex.annex = '별지로';
  const h = M.exDocHTML(문서);
  ok(/<th class="ex-gp" rowspan="3">등기부<br>기재사항<\/th><th class="ex-c" colspan="2">소유권에 관한 사항<\/th><th class="ex-c" colspan="2">소유권 외의 권리사항<\/th>/.test(h) && /<th class="ex-gp" rowspan="\d+">토지<\/th><th class="ex-s">소재지<\/th>/.test(h) && /<th class="ex-gp" rowspan="\d+">건축물<\/th><th class="ex-s">전용면적\(㎡\)<\/th>/.test(h), '확인·설명서 - 법정 서식 격자(토지 · 건축물 묶음 · 등기부 기재사항 네 칸)');
  ok(/별지 참조/.test(h) && /중개대상물 확인·설명서 &nbsp; \[<span class="ct-box">✔<\/span>\] 주거용/.test(h) && /<th class="ex-s">소재지<\/th><td colspan="3">/.test(h) && h.indexOf('[ 소유권에 관한 사항 ]</b>') < h.indexOf('[ 소유권 외의 권리사항 ]</b>') && h.indexOf('[ 소유권 외의 권리사항 ]</b>') < h.indexOf('[ 기타사항 ]</b>') && !/작성방법|작성요령/.test(h), '별지 - 확인·설명서 종류 줄 · 목적물 표 → [소유권에 관한 사항] → [소유권 외의 권리사항] → [기타사항] (2026-11-24 파트너 별지양식) · 작성요령 쪽 없음');
  ok(js.includes("const 줄 = o => [o.share ? `지분 ${o.share}` : '', `성명: ${o.name}`, `생년월일: ${o.birth || '     년    월    일'}`, `주소: ${o.addr || ''}`]") && js.includes("data-act=\"${p.t === 'one' ? 'ex1' : 'exm'}\"") && js.includes("['form', F.explain ? '양식에 직접 입력' : '계약서에 직접 입력']"), '등기부 소유자는 지분 / 성명 / 생년월일 / 주소 꼴 · 양식에 직접 입력');
}

/* ── 확정 후 수정 - 목록에는 가장 새 판만 · 몇 번째 판 (2026-11-19 파트너) ── */
ok(js.includes("앞판임 = r => !ct보관칸(r) && 뒤판.has(r.id);") && js.includes("const 전체 = 모두.filter(r => (!현황 || !한줄아님(r)) && (ct보관칸(r) === 칸") && js.includes('{판수(r)}판'), '확정 후 수정 - 계약현황은 가장 새 판만(계약서 목록엔 앞 확정본도, 11-21) · 몇 번째 판인지 표시');

/* ── 계약서 당사자 생년월일 (2026-11-19 대표님) ── 앞 여섯 자리만 · 뒷자리는 늘 빈칸 */
ok(M.ct앞자리('700101') === '700101' && M.ct앞자리('1970-01-01') === '700101' && M.ct앞자리('19700101') === '700101' && M.ct앞자리('70.1.1') === '700101' && M.ct앞자리('701301') === '' && M.ct앞자리('700101-1234567') === '' && M.ct앞자리('') === '', '생년월일 → 주민등록번호 앞 여섯 자리 (뒷자리가 붙으면 버린다)');
ok(M.ct생일글('700101') === '70. 01. 01.' && js.includes("ctIn(`parties.${k}.birth`, '생년월일'") && js.includes("birth: ct생일글(x.birth) })") && js.includes("<tr><th>주민등록번호</th><td>${주민칸(x, b)}</td>"), '계약서 당사자 생년월일 칸 · 주민등록번호 칸 앞자리 · 확인·설명서로 옮김');

/* ── 주민등록번호 뒷자리 (2026-11-19 대표님) ── 화면에서만 · 문서(서버로 가는 것)에는 없다 · 저장하면 지운다 */
{ const 문서 = M.ctNewDoc('sale'); 문서.parties.seller.birth = '700101'; M.CT.doc = 문서;
  M.ct뒷자리적기('parties.seller', '1-234567 890');
  const 찍힘 = M.ctDocHTML(문서), 뺌 = M.ct뒷자리빼고(() => M.ctDocHTML(문서));
  ok(찍힘.includes('700101 - 1234567') && !뺌.includes('1234567') && !JSON.stringify(문서).includes('1234567'), '뒷자리 - 인쇄에는 찍히고, 문서에는 없고, PDF · 메일용 그림에서는 빠진다');
  ok(M.ct뒷자리지움() === true && !M.ctDocHTML(문서).includes('1234567') && M.ct뒷자리지움() === false, '뒷자리 - 저장하면 지운다');
  ok(js.includes("const 뒷지움 = !silent && ct뒷자리지움();") && js.includes("sha256: j.sha256 }; ct뒷자리지움();") && js.includes("html = ct뒷자리빼고(() => ct보기HTML(doc))"), '뒷자리 - 임시저장 · 확정 때 지우고 PDF 저장에는 찍지 않는다');
  M.CT.doc = null; }
/* ── 공제증서 (2026-11-19) ── */
ok(js.includes("const FU_공제 = ['공제증서 앞면', '공제증서 뒷면']") && js.includes('data-fu-label="${n}"') && js.includes("case 'fu-bond-print': fu공제출력(); return true;") && js.includes('${ct공제HTML()}'), '공제증서 - 앞 · 뒤 올리기와 출력 단추');

/* ── 계약서 소재지 직접 고치기 (2026-11-21) ── */
{
  const 시작 = js.indexOf('function 같은지번('), 끝자리 = 시작 >= 0 ? js.indexOf('function addrPick(', 시작) : -1;   /* 다음 함수 앞까지 - 줄인 번들 · 원본 모두 */
  const 몸 = 시작 >= 0 && 끝자리 > 시작 ? js.slice(시작, 끝자리) : '';
  const 같은지번 = 몸 ? new Function(몸 + '; return 같은지번;')() : null;
  const a = { bun: '220', ji: '', jibun: '경기도 하남시 망월동 220' };
  ok(!!같은지번 && 같은지번('망월동 220, 221-3', a) && 같은지번('하남시 망월동 220 101동 1203호', a), '쉼표로 이은 필지 · 동호수를 적은 소재지도 같은 필지로 본다');
  ok(!!같은지번 && !같은지번('망월동 2201', a) && !같은지번('풍산동 220', a), '번지가 이어지거나 동이 다르면 다른 필지');
  ok(js.includes("show: (같은지번(CT.doc.property.show, a) && 소재지더적음(CT.doc.property.show, a) && String(CT.doc.property.show || '').trim()) || a.jibun || full });"), '같은 필지를 다시 검색해도 직접 고친 소재지는 지킨다');
  ok(js.includes('function ct소재지안내(P)') && js.includes('${ct소재지안내(P)}') && js.includes("case 'ct-show-reset':") && js.includes('검색 주소로 되돌리기'), '소재지 칸 아래 안내 · 검색 주소로 되돌리기 단추');
}

/* ── 앞 확정본은 목록에 남긴다 (2026-11-21 대표님) ── */
ok(js.includes("const 전체 = 모두.filter(r => (!현황 || !한줄아님(r)) && (ct보관칸(r) === 칸") && js.includes('ct요약HTML(새판)') && js.includes('ct현황표(ctFilter(새판)'), '계약서 목록엔 앞 확정본도 보이고 계약현황 · 요약 · 표는 새 판만');
ok(js.includes('고친 판 있음') && js.includes('앞 확정본도 목록에 그대로 남아 있습니다'), '앞 확정본에 ‘고친 판 있음’ 표시 · 안내 문구');

/* ── 앞 판 판정 - 화면과 서버가 같은 규칙 (2026-11-21 코드리뷰) ── 실제로 돌려 본다 */
{
  const s = js.indexOf('function ct갱신판인가('), e = js.indexOf('function ct앞판안내(', s);
  const 보관 = r => r && r.track && r.track.trash ? 'trash' : r && r.track && r.track.arch ? 'arch' : '';
  const M = new Function('ct보관칸', 'ct살아있음', js.slice(s, e) + ';return { ct앞판모음, ct일정뺄것 };')(보관, r => !보관(r));
  const 행들 = [
    { id: 'A', status: 'sealed' }, { id: 'B', status: 'draft', prev_id: 'A' },                                    // 고쳐 쓰는 중 - 앞 확정본 A 로 알리고 B 는 뺀다
    { id: 'C', status: 'sealed' }, { id: 'D', status: 'sealed', prev_id: 'C' },                                   // 새 판 확정 - C 를 뺀다
    { id: 'E', status: 'sealed' }, { id: 'F', status: 'sealed', prev_id: 'E', track: { trash: '2026-11-21' } },   // 새 판이 휴지통 - E 는 산다
    { id: 'G', status: 'sealed', track: { trash: '2026-11-21' } }, { id: 'H', status: 'draft', prev_id: 'G' },    // 앞 확정본이 휴지통 - H 로 알린다
    { id: 'I', status: 'sealed' }, { id: 'J', status: 'draft', prev_id: 'I', renew: { id: 'I' } },                // 갱신 초안 - 둘 다 산다
    { id: 'K', status: 'sealed' }, { id: 'L', status: 'sealed', prev_id: 'K', renew: { id: 'K' } },               // 갱신 확정 - 일정에선 K 를 뺀다
    { id: 'N', status: 'sealed' }, { id: 'O', status: 'sealed', prev_id: 'N', track: { arch: '2026-11-21' } },    // 새 판이 보관함 - N 은 산다
  ];
  const 줄 = set => [...set].sort().join(',');
  ok(줄(M.ct일정뺄것(행들)) === 'B,C,K', '일정 · 알림 - 새 판이 확정돼야 앞 확정본을 뺀다 · 고쳐 쓰는 중엔 앞 확정본 일정으로(새 판 초안은 뺌) · 새 판이 휴지통 · 보관함이면 앞 확정본이 산다');
  ok(줄(M.ct앞판모음(행들, false)) === 'C' && 줄(M.ct앞판모음(행들)) === 'C,K', '계약서 목록의 앞 확정본 표시는 확정된 고친 판의 앞 판만(갱신 전 계약 제외)');
  ok(줄(C.일정뺄것(행들.map(r => ({ ...r, renew: r.renew && r.renew.id })))) === 줄(M.ct일정뺄것(행들)), '서버 알림 · 달력 구독(일정뺄것)도 화면과 같은 규칙');
  ok(!/new Set\((계약|rows|x\.rows|계)\.map\((r|c) => (r|c)\.prev_id\)/.test(js + fs.readFileSync(new URL(길.api('_contract.js')), 'utf8')), '앞 판을 prev_id 만 보고 고르는 곳이 남아 있지 않다');
  ok(js.includes('function ct앞판안내(row)') && js.includes("칸 === 'trash' ? '앞 확정본은 휴지통에 있습니다.'") && js.includes('${ct앞판안내(CT.row)}'), '고친 판 안내는 앞 확정본이 지금 있는 곳대로');
  ok(js.includes('ct-tbl-old') && (js.split("if(path === 'property.show') ct소재지안내다시();").length === 3), '표 보기에서 앞 확정본을 뺀 것을 알린다 · 소재지를 고치면 되돌리기 단추가 바로');
}
/* ── 짧게 적은 소재지는 정식 지번으로 (2026-11-21 코드리뷰) ── */
{
  const s = js.indexOf('function 소재지더적음('), e = js.indexOf('function addrPick(', s);
  const 더 = new Function(js.slice(s, e) + ';return 소재지더적음;')();
  const a = { jibun: '경기도 하남시 망월동 220' };
  ok(!더('망월동 220', a) && !더('하남시 망월동 220', a) && 더('하남시 망월동 220 101동 1203호', a) && 더('망월동 220, 221', a),
     '검색한 지번에 없는 말(동 · 호수 · 다른 필지)이 있을 때만 직접 고친 소재지를 지킨다');
}

/* ── 화면마다 맞는 판정을 쓰나 (2026-11-21 코드리뷰 둘째) ── 실제로 돌려 본다 */
{
  const s = js.indexOf('function ct갱신판인가('), e = js.indexOf('function ct앞판안내(', s);
  const 보관 = r => r && r.track && r.track.trash ? 'trash' : r && r.track && r.track.arch ? 'arch' : '';
  const M = new Function('ct보관칸', 'ct살아있음', js.slice(s, e) + ';return { ct일정뺄것, ct고친판인가 };')(보관, r => !보관(r));
  const 행들 = [{ id: 'A', status: 'sealed' }, { id: 'B', status: 'draft', prev_id: 'A' }, { id: 'K', status: 'sealed' }, { id: 'L', status: 'sealed', prev_id: 'K', renew: { id: 'K' } }];
  ok([...M.ct일정뺄것(행들, false)].sort().join(',') === 'B' && [...M.ct일정뺄것(행들)].sort().join(',') === 'B,K', '계약현황은 갱신 전 계약을 남기고, 고치는 중인 계약은 한 줄(앞 확정본)로');
  ok(M.ct고친판인가({ prev_id: 'A' }, {}) && !M.ct고친판인가({ prev_id: 'K', renew: { id: 'K' } }, {}) && !M.ct고친판인가({ prev_id: 'K' }, { renewOf: { id: 'K' } }) && !M.ct고친판인가({}, {}),
     '갱신계약은 ‘확정 후 수정한 판’이 아니다(목록 줄 · 계약서 문서 둘 다 본다)');
  ok(js.includes('ct고친판인가(CT.row, CT.doc) ? `<p class="ct-note noprint">확정 후 수정한 판입니다.') && js.includes('const 판줄 = ct고친판인가(CT.row, CT.doc) ?'), '고친 판 안내 · 판 줄은 고친 판에만');
  ok(js.includes("(CT.list || []).filter(r => r.prev_id === CT.id && ct살아있음(r) && !ct갱신판인가(r))"), '‘고친 새 판이 있습니다’는 살아 있는 고친 판만(갱신계약 · 휴지통 제외)');
  const 몸 = (a, b) => js.slice(js.indexOf(a), js.indexOf(b, js.indexOf(a)));
  ok(/앞판 = ct일정뺄것\(CT\.list \|\| 계약\)/.test(몸('function dz달력(', 'function dz계약현황(')) && /앞판 = ct일정뺄것\(CT\.list \|\| 계약\)/.test(몸('function dz계약현황(', '\n}')) && /앞판 = ct일정뺄것\(/.test(몸('function ctUpcomingHTML(', '\n}')),
     '대시보드 달력 · 계약현황 · 다가오는 일정은 일정 판정(같은 계약 한 줄)');
  ok(/앞판 = ct앞판모음\(CT\.list, false\)/.test(몸('function 성과더HTML(', '\n}')) && js.includes('const 새판 = 전체.filter(r => !한줄아님(r));'), '성과는 갱신 전 계약을 빼지 않는다 · 계약현황 요약 · 표는 한 계약 한 줄');
  ok(js.includes("const t = setTimeout(() => { if(!EXH_DATA && typeof render === 'function') render(); }, EXH_쉼 + 100); if(t && t.unref) t.unref();"), '틀을 못 받았으면 열어 둔 채로도 쉼이 끝나면 다시 받는다');
}

/* ── 사무소 의무 달력 · 손님 안내 링크 · 전세 안전 점검 (2026-11-22) ── */
{
  /* 알림 종류 - 화면과 서버가 같다 */
  const 화면종류 = /const CT_알림종류 = \{([\s\S]*?)\};/.exec(js)[1], 화면날 = /const CT_알림날 = \{([^}]*)\};/.exec(js)[1];
  ok(Object.keys(C.알림종류).every(k => new RegExp('\\b' + k + ':').test(화면종류)) && ['rcpt', 'ins', 'edu'].every(k => k in C.알림종류 && new RegExp('\\b' + k + ': \\[').test(화면날)),
     '알림 종류에 현금영수증 · 공제 만료 · 연수교육 - 화면과 서버가 같은 이름');
  const 설정 = C.알림설정({ duty: { insTo: '2026-12-20', eduAt: '2025-03-10', x: 'y' } });
  ok(설정.duty.insTo === '2026-12-20' && 설정.duty.eduAt === '2025-03-10' && !('x' in 설정.duty) && C.알림설정({ duty: { insTo: '12월', eduAt: 3 } }).duty.insTo === '' && C.알림설정({}).duty.eduAt === '',
     '사무소 의무 기한은 날짜 모양만 받는다');
  const 의무 = C.의무일정(설정);
  ok(의무.length === 2 && 의무.find(e => e.k === 'ins').날 === '2026-12-20' && 의무.find(e => e.k === 'edu').날 === '2027-03-10' && C.의무일정(C.알림설정({})).length === 0,
     '공제 만료일 그대로 · 연수교육 기한은 마지막 이수일 + 2년 · 안 넣으면 일정 없음');
  ok(C.알림날.ins.join() === '30,7,0' && C.알림날.edu.join() === '60,30,7,0', '공제는 30 · 7일 전과 당일, 연수교육은 60 · 30 · 7일 전과 당일');
  /* 현금영수증 - 확정본의 잔금 다음 날, 발행했으면 마침 · 아침 알림에서 빠짐 */
  const 계 = (o = {}) => ({ form: 'home-lease', status: 'sealed', cd: '2026-11-01', bd: '2026-11-30', track: {}, ...o });
  const 영수 = c => C.일정목록(c).find(e => e.k === 'rcpt');
  ok(영수(계()).날 === '2026-12-01' && !영수(계({ status: 'draft' })) && !영수(계({ track: { state: 'cancel' } })) && !영수(계({ form: 'explain-home' })) && 영수(계({ track: { rcpt: '2026-11-30' } })).마침,
     '현금영수증 확인은 확정본의 잔금 다음 날 - 작성 중 · 취소 · 확인·설명서는 없음 · 발행일을 적으면 마침');
  ok(C.오늘알림(계(), C.알림설정(), '2026-12-01').some(e => e.k === 'rcpt') && !C.오늘알림(계({ track: { rcpt: '2026-11-30' } }), C.알림설정(), '2026-12-01').some(e => e.k === 'rcpt'),
     '발행 전이면 잔금 다음 날 아침에 알리고, 발행했으면 알리지 않는다');
  ok(C.trackCheck({ rcpt: '2026-11-30' }).rcpt === '2026-11-30' && C.trackCheck({ rcpt: '어제' }) === null, '일정·체크에 현금영수증 발행일을 남긴다(날짜만)');
  const 원본 = fs.readFileSync(new URL(길.api('_contract.js')), 'utf8'), 피드 = fs.readFileSync(new URL(길.api('feed.js')), 'utf8');
  ok(/settings->alert->duty=not\.is\.null/.test(원본) && /의무일정\(설정\)\.filter\(e => !설정\.off\.includes\(e\.k\)\)/.test(원본) && /for \(const e of 의무일정\(설정\)\) if \(e\.날 >= 부터\)/.test(원본)
     && /alert\.duty\.insTo \|\| alert\.duty\.eduAt \? alert : \{ \.\.\.alert, duty: undefined \}/.test(피드),
     '아침 알림은 기한을 넣은 사무소만 읽는다(계약서가 없어도) · 달력 구독에도 · 비우면 저장에서 뺀다');
  ok(js.includes('...(계약막힘() ? [] : ct의무할일(계약))') && js.includes('data-act-ch="cta-ins"') && js.includes('data-act-ch="cta-edu"') && js.includes("case 'ctk-rcpt':")
     && js.includes('보존 기간(계약서 5년 · 확인·설명서 3년)') && js.includes("e.duty ? 'cta-goto' : 'ct-open'"),
     '화면 - 대시보드 할 일 · 알림 설정의 기한 칸 · 현금영수증 체크 · 보존 기간 안내 · 달력에서 누르면 알림 설정');

  /* 손님 안내 링크 */
  const 지금 = Date.parse('2026-11-22T10:00:00+09:00'), id = '11111111-2222-4333-8444-555555555555';
  const 표 = C.안내표(id, 3, 지금 + 864e5);
  ok(JSON.stringify(C.안내표읽기(표, 지금)) === JSON.stringify({ id, until: 지금 + 864e5, n: 3 }) && C.안내표읽기(표, 지금 + 2 * 864e5) === null
     && C.안내표읽기(표.replace(/.$/, c => c === 'A' ? 'B' : 'A'), 지금) === null && C.안내표읽기(C.초안표(id, 3, 지금), 지금) === null,
     '안내 링크 표 - 서명 · 기한을 본다 · 초안 링크 표로는 열리지 않는다');
  ok(C.안내기한('2026-12-31', 지금) === Date.parse('2026-12-31T23:59:59+09:00') + 60 * 864e5 && C.안내기한('2026-01-01', 지금) === 지금 + 60 * 864e5
     && C.안내기한('2029-01-01', 지금) === 지금 + 365 * 864e5 && C.안내기한('', 지금) === 지금 + 60 * 864e5,
     '안내 링크는 잔금일 60일 뒤까지(지났으면 오늘부터 60일 · 길어도 1년)');
  const 자료 = C.안내자료({ form: 'home-lease', track: { balanceDate: '2026-12-05', shareN: 3 }, doc: { contractDate: '2026-11-01',
    deal: { type: 'jeonse', deposit: 300000000, down: 30000000, mid: 100000000, midDate: '2026-11-15', balanceDate: '2026-11-30' }, period: { from: '2026-12-05', to: '2028-12-04' },
    property: { show: '경기도 하남시 망월동 1100', detail: '101동 1203호' }, parties: { lessor: { name: '홍길동', phone: '010-1234-5678' }, lessee: { name: '김철수' } },
    broker: { office: '비버공인중개사사무소', phone: '031-000-0000', regNo: '41450-2020-00001' }, specials: ['임대인 계좌 국민 123-45-678901'] } });
  const 글 = JSON.stringify(자료);
  ok(자료.bd === '2026-12-05' && 자료.mids.join() === '2026-11-15' && 자료.addr === '경기도 하남시 망월동 1100 101동 1203호' && 자료.office.name === '비버공인중개사사무소' && 자료.deal === 'jeonse'
     && !/홍길동|김철수|010-1234|300000000|123-45|41450/.test(글),
     '안내 자료 - 바뀐 잔금일 · 중도금일 · 소재지 · 사무소만, 당사자 이름 · 연락처 · 금액 · 특약은 나가지 않는다');
  ok(/case 'contract-guide':\s+await guide\(res, agent, b\)/.test(원본) && /row\.status !== 'sealed'\) return res\.status\(409\)/.test(원본)
     && /\(tr\.shareN \|\| 0\) !== t\.n \|\| row\.status !== 'sealed' \|\| tr\.trash/.test(원본) && /req\.query\.guide\) \{[\s\S]{0,200}return guideRead\(req, res\)/.test(피드)
     && /overLimit\('guide:' \+ ipOf\(req\), 60, 600e3\)/.test(원본),
     '안내 링크는 확정본만 만든다 · 끊었거나(링크 번호) 휴지통이면 열리지 않는다 · 로그인 없이 IP 당 10분 60번');
  ok(js.includes("else if(h.startsWith('#/guide/')) html = V['#/cguide'](parts[2]);") && js.includes("${잠김 && CT.id ? ct안내카드(doc) : ''}") && js.includes("ctPost({ what:'contract-share-cut', id }).then")
     && js.includes("fetch('/api/feed?guide=' + encodeURIComponent(tok))"),
     '화면 - 확정본 일정·체크에 안내 링크 카드 · 끊기는 링크 번호 올리기 · #/guide/ 공개 화면');
  /* 손님 안내 화면의 할 일 - 실제로 돌려 본다 */
  {
    const s = js.indexOf('const cg말일 ='), e = js.indexOf("V['#/cguide'] =", s);
    const 날더하기 = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
    const G = new Function('CT_FORMS', 'ct날더하기', 'ct달빼기', 'ct날짜글', js.slice(s, e) + ';return { cg할일, cg자리들, cg말일 };')(
      { 'home-lease': { lease: true }, 'shop-lease': { lease: true }, sale: {}, sublease: { lease: true } }, 날더하기, C.달빼기, d => d);
    const R = { form: 'home-lease', cd: '2026-11-01', bd: '2026-12-05', mids: ['2026-11-15'], from: '2026-12-05', to: '2028-12-04' };
    const 임차 = G.cg할일(R, '임차인'), 매도 = G.cg할일({ form: 'sale', bd: '2026-12-05', mids: [] }, '매도인'), 매수 = G.cg할일({ form: 'sale', bd: '2026-12-05', mids: [] }, '매수인');
    ok(G.cg자리들('home-lease').join() === '임차인,임대인' && G.cg자리들('sale').join() === '매수인,매도인' && G.cg자리들('sublease').join() === '전차인,전대인',
       '내 자리 고르기 - 임대차는 임차인 · 임대인, 매매는 매수인 · 매도인, 전대차는 전차인 · 전대인');
    ok(임차[0].날 === '2026-11-15' && 임차.some(x => x.t === '전입신고 · 확정일자' && x.날 === '2026-12-05') && 임차.some(x => x.t === '임대차 신고 기한' && x.날 === '2026-12-01')
       && 임차.some(x => x.t === '갱신 여부 정하기' && x.날 === '2028-06-04'),
       '임차인 - 중도금 · 잔금일 전입신고 · 확정일자 · 계약일 30일 신고 기한 · 만기 6개월 전 갱신 (날짜순)');
    ok(매도.some(x => x.t === '양도소득세 예정신고 기한' && x.날 === '2027-02-28') && 매수.some(x => x.t === '취득세 · 등기 신청 기한' && x.날 === '2027-02-03') && 매수.some(x => x.t === '전입신고(직접 살 때)' && x.날 === '2026-12-19'),
       '매도인 양도세는 잔금 달 말일부터 2개월 · 매수인 취득세 · 등기는 잔금일부터 60일 · 전입은 14일');
    /* 11-24 손님 쪽 점검 - 상가는 사업자등록 · 신고 기한 없음, 토지 임대는 전입 · 신고 · 갱신 없음, 분양권 매수인은 명의변경, 상가 · 토지 매수인은 전입 없음 */
    const 상임 = G.cg할일({ ...R, form: 'lease', kind: 'shop' }, '임차인'), 토임 = G.cg할일({ ...R, form: 'lease', kind: 'etc' }, '임차인'), 토주 = G.cg할일({ ...R, form: 'lease', kind: 'etc' }, '임대인');
    const 분매 = G.cg할일({ form: 'presale', bd: '2026-12-05', mids: [] }, '매수인'), 토매 = G.cg할일({ form: 'sale', kind: 'etc', bd: '2026-12-05', mids: [] }, '매수인');
    ok(상임.some(x => x.t === '사업자등록 · 확정일자') && !상임.some(x => /전입|임대차 신고|반환보증/.test(x.t)) && 상임.some(x => x.t === '갱신 여부 정하기')
       && !토임.some(x => /전입|사업자등록|임대차 신고|갱신/.test(x.t)) && 토임.some(x => x.t === '잔금 · 입주') && !토주.some(x => /임대차 신고|갱신/.test(x.t))
       && 분매.some(x => x.t === '잔금 · 분양권 명의변경') && !분매.some(x => /등기|전입/.test(x.t)) && !토매.some(x => /전입/.test(x.t)) && 토매.some(x => /취득세/.test(x.t))
       && 임차.some(x => x.t === '전입신고 · 확정일자'),
       '손님 안내 - 상가 · 토지 임대 · 분양권 · 토지 매매는 그 종류에 맞는 할 일만 (예전 계약서는 그대로)');
    const 안 = k => C.안내자료({ form: k.form, track: {}, doc: { ...k.doc, property: { show: '하남시 1' } } });
    ok(안({ form: 'lease', doc: { use: 'biz', ec: 1 } }).kind === 'shop' && 안({ form: 'shop-lease', doc: {} }).kind === 'shop' && 안({ form: 'lease', doc: { sub: '아파트' } }).kind === 'home'
       && 안({ form: 'sale', doc: { use: 'land', ec: 1 } }).kind === 'etc' && 안({ form: 'sale', doc: {} }).kind === ''
       && 안({ form: 'sale', doc: { multi: 1, items: [{}, {}, {}] } }).addr === '하남시 1 외 2건',
       '안내 자료 - 할 일 갈래(주거 · 상가 · 그 밖 · 모름)와 다물건 소재지 외 n건');
  }

  /* 전세 안전 점검 */
  const 가림 = C.초안가림({ safe: { price: 1, rights: [] }, parties: {}, specials: [] });
  ok(!('safe' in 가림), '초안 링크 · 대화방 계약서 보기에는 전세 안전 점검 칸이 나가지 않는다');
  { const 등 = C.초안가림({ parties: {}, specials: [], ex: { ownLand: '홍길동 1970', ownBld: 'x', etcLand: 'y', etcBld: 'z', fee: 1 } });
    ok(!('ownLand' in 등.ex) && !('ownBld' in 등.ex) && !('etcLand' in 등.ex) && !('etcBld' in 등.ex) && 등.ex.fee === 1, '손님 화면 · 초안 링크에는 등기부 소유자 · 권리 칸이 나가지 않는다(2026-11-25 보안점검)'); }
  {
    const s = js.indexOf('const CT_선순위 ='), e = js.indexOf('function ct안전다시(', s);
    const won = n => String(Math.round(+n || 0)), esc = v => String(v ?? '');
    const A = new Function('won', 'esc', js.slice(s, e) + ';return { ct안전값, ct안전요약 };')(won, esc);
    const 문 = (safe, deposit = 300000000) => ({ deal: { deposit }, safe });
    const v1 = A.ct안전값(문({ price: 500000000, rights: [{ k: '근저당권설정', a: 120000000 }, { k: '가압류', a: 50000000 }, { k: '전세권설정', a: 10000000 }] }));
    ok(v1.읽은합 === 130000000 && v1.비율 === 86 && v1.단계 === 'hi' && v1.압류.length === 1 && !v1.신탁,
       '비율 = (근저당 · 전세권 등 선순위 + 보증금) ÷ 시세 - 가압류는 합에 넣지 않고 따로 경고');
    const v2 = A.ct안전값(문({ price: 500000000, prior: 50000000, rights: [{ k: '근저당권설정', a: 120000000 }] }));
    ok(v2.선순위 === 50000000 && v2.비율 === 70 && v2.단계 === 'mid' && A.ct안전값(문({ price: 0 })).비율 === null && A.ct안전값(문({ price: 9e8 }, 0)).비율 === null
       && A.ct안전값(문({ price: 1e9, trust: true })).신탁 && A.ct안전값(문({ price: 1e9 })).단계 === 'lo',
       '선순위를 직접 넣으면 그 값 · 시세나 보증금이 없으면 계산 안 함 · 신탁 표시');
    const 요약 = A.ct안전요약(v1);
    ok(요약.includes('86%') && 요약.includes('가압류 기록이 있습니다') && 요약.includes('안전을 보장하지 않습니다') && !/안전합니다/.test(js.slice(s, e)),
       '요약은 신호만 - 안전하다고 단정하지 않는다');
  }
  ok(js.includes("${F.lease && !맞춤 && doc.form !== 'premium' ? ct안전HTML(doc) : ''}") && js.includes("if(!F.explain && F.lease && 있음('reg')){") && js.includes("(r.holder ? '개인' : '')")
     && js.includes("if(path.startsWith('safe.') || path === 'deal.deposit') ct안전다시();"),
     '임대차 입력 화면에 점검 칸 · 등기부를 읽으면 권리를 남긴다(개인 권리자는 이름 대신 개인) · 금액을 고치면 바로 다시 계산');
}

/* ── 2026-11-23 전수점검에서 찾은 것 - 조각 검사가 못 잡던 '정의 안 된 이름' ── */
{
  const 계획 = js.slice(js.indexOf('function ctPlanHTML(doc){'), js.indexOf('function ctTrackSet(patch){'));
  ok(계획.length > 1000 && !/[^w가-힣.]F.explain/.test(계획) && 계획.includes('!(CT_FORMS[doc.form] || {}).explain ? ct공유카드()'), '일정·체크는 F 없이 그린다(11-17 부터 저장된 계약서의 일정·체크가 멈췄다)');
  const 가입 = js.indexOf('V["#/partner/join"] = () => {'), 가입끝 = js.indexOf('</div>`;};', 가입);
  ok(가입 > 0 && js.indexOf('function sendVerify(){') > 가입끝 && js.indexOf("V['#/partner/verify'] = () =>") > 가입끝, '자격 확인 화면 · sendVerify 는 가입 화면 함수 밖에 있다(안에 있으면 확인 요청 단추가 멈춘다)');
}

console.log(`${ran - fail} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
