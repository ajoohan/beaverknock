/* 제안 — 중개사가 보내고, 손님이 읽고 답한다.
 *
 * 지금까지 '제안 보내기' 는 그 브라우저 메모리에만 남았다. 화면에는
 * "손님에게 즉시 전달됩니다" 라고 떴지만 아무 데도 가지 않았다.
 *
 * POST  중개사가 보낸다   - 승인된 파트너 · 슬롯이 남은 조건만
 * PATCH 손님이 상태를 바꾼다 - 자기 조건에 온 제안만
 */

import { userFrom, sbHeaders, sbUrl, emailOf } from './_auth.js';
import { won } from './_notify.js';
import { approvedAgent, anyFits, canBrowse, myListings } from './feed.js';
import { notify } from './_notify.js';
import { alimtalk } from './_kakao.js';
import { 동만 } from './_addr.js';

const str = (v, max = 200) => { const s = String(v ?? '').trim(); return s ? s.slice(0, max) : null; };
const int = v => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : null; };
const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
/* 아파트 동만 받는다. 이 칸은 연결 전 손님에게 보인다 - 호수가 섞이면 안 된다
   (12-17 시험: '101동 1203호' 를 적자 손님에게 '101동 1203호동' 으로 보였다).
   '동' 글자 앞까지, 첫 띄어쓰기·붙임표 앞까지만 남기고, 호로 끝나면 버린다. */
export { 동만 } from './_addr.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MINE = ['read', 'accepted', 'rejected', 'reported'];   /* 손님이 바꿀 수 있는 상태 */
/* 연락 방법 - 고른 것만 받는다. 둘 다 비면 빈 글 */
export const 연락수단 = ['전화', '문자', '상관없음'], 연락때 = ['아무때나', '오전', '오후', '저녁'];
export function 연락방법(x) {
  const o = x && typeof x === 'object' ? x : {};
  const 수단 = 연락수단.includes(o.how) ? o.how : '', 때 = 연락때.includes(o.when) ? o.when : '';
  if (!수단 && !때) return '';
  return [수단 === '상관없음' ? '전화 · 문자 상관없음' : 수단 ? `${수단} 먼저` : '', 때 && 때 !== '아무때나' ? `${때}에 편함` : 때].filter(Boolean).join(' · ');
}
const ROLE_KO = { agent: '공인중개사', owner: '소유자', developer: '시행사' };
/* ── 간단 제안 · 구하기 어려워요 (2026-11-26 한실장님 결정) ──
   간단 제안: 매물 정보 없이 한마디만. 다섯 자리 중 하나를 쓴다. 가격 · 위치를 일부만 적은 광고가 되지 않게 글만 받는다.
     따로 칸을 두지 않고 소재지 자리에 표식을 넣는다 - 같은 조건에 한 번만(0009 의 한 번 색인이 그대로 막는다).
     손님이 '자세히 보고 싶어요'를 누르면 ask_at(0047). 중개사가 정식 제안을 보내면 그 줄을 고쳐 쓴다(자리를 또 쓰지 않는다).
   구하기 어려워요: bk_demand.hard(0047) = { 중개사: { why, at } }. 손님에게는 건수와 이유만 나간다 - 누가 답했는지는 나가지 않는다 */
export const 간단주소 = '간단 제안';
export const 어려운이유 = ['예산', '지역', '면적', '입주 시기', '그 밖에'];
const 연락처글 = /01[016789][\s.\-]?\d{3,4}[\s.\-]?\d{4}|0\d{1,2}[\s.\-]\d{3,4}[\s.\-]\d{4}|https?:\/\/|open\.kakao/i;
export function 어려움요약(hard) {
  const o = hard && typeof hard === 'object' && !Array.isArray(hard) ? hard : {}, why = {};
  let n = 0;
  for (const v of Object.values(o)) { if (!v || !어려운이유.includes(v.why)) continue; n++; why[v.why] = (why[v.why] || 0) + 1; }
  return n ? { n, why } : null;
}
async function hardReply(res, agent, b) {
  const id = str(b.demand_id, 40), why = str(b.why, 20);
  if (!id || !UUID.test(id)) return res.status(400).json({ error: '어느 조건인지 알 수 없습니다' });
  if (!b.undo && !어려운이유.includes(why)) return res.status(400).json({ error: '이유를 골라 주세요' });
  try {
    /* 읽은 답 묶음이 그대로일 때만 쓴다 - 두 중개사가 같은 때 답하면 한쪽이 사라졌다(2026-11-26 코드리뷰). 그 사이 바뀌었으면 다시 읽어 세 번까지 */
    for (let i = 0; i < 3; i++) {
      const r = await fetch(sbUrl('bk_demand', `select=id,hard,status,expires_at&id=eq.${id}&limit=1`), { headers: sbHeaders() });
      if (!r.ok) { const t = await r.text().catch(() => '');
        if (/hard|42703|PGRST204/.test(t)) return res.status(503).json({ error: '아직 준비 중입니다 (0047 마이그레이션 필요)' });
        return res.status(502).json({ error: '조건을 확인하지 못했습니다' }); }
      const d = (await r.json())[0];
      if (!d) return res.status(404).json({ error: '없는 조건입니다' });
      if ((d.status && d.status !== 'active') || (d.expires_at && Date.parse(d.expires_at) < Date.now())) return res.status(409).json({ error: '지금은 답을 받지 않는 조건입니다' });
      const 전 = d.hard && typeof d.hard === 'object' && !Array.isArray(d.hard) ? d.hard : {}, 새 = { ...전 };
      if (b.undo) delete 새[agent.id]; else 새[agent.id] = { why, at: new Date().toISOString() };
      const w = await fetch(sbUrl('bk_demand', `id=eq.${id}&hard=eq.${encodeURIComponent(JSON.stringify(전))}&select=id`), { method: 'PATCH', headers: { ...sbHeaders(), Prefer: 'return=representation' }, body: JSON.stringify({ hard: 새 }) });
      if (!w.ok) return res.status(502).json({ error: '답을 저장하지 못했습니다' });
      if ((await w.json().catch(() => [])).length) return res.status(200).json({ ok: true, hard: b.undo ? '' : why });
    }
    /* 세 번 다 어긋났다 - 견주기가 듣지 않는 것일 수 있으니 답을 버리지 않고 그대로 한 번 쓴다 */
    { const r = await fetch(sbUrl('bk_demand', `select=id,hard&id=eq.${id}&limit=1`), { headers: sbHeaders() });
      const d = r.ok ? (await r.json())[0] : null;
      if (!d) return res.status(502).json({ error: '답을 저장하지 못했습니다' });
      const 새 = { ...(d.hard && typeof d.hard === 'object' && !Array.isArray(d.hard) ? d.hard : {}) };
      if (b.undo) delete 새[agent.id]; else 새[agent.id] = { why, at: new Date().toISOString() };
      const w = await fetch(sbUrl('bk_demand', `id=eq.${id}`), { method: 'PATCH', headers: { ...sbHeaders(), Prefer: 'return=minimal' }, body: JSON.stringify({ hard: 새 }) });
      if (!w.ok) return res.status(502).json({ error: '답을 저장하지 못했습니다' });
      return res.status(200).json({ ok: true, hard: b.undo ? '' : why }); }
  } catch (e) { console.error('[proposal:hard]', e && e.message); return res.status(502).json({ error: 'DB에 닿지 못했습니다' }); }
}
/* 손님이 간단 제안에 '자세히 보고 싶어요' - 연락처는 넘어가지 않는다. 중개사에게 메일로 알린다 */
async function askDetail(req, res, user, b) {
  const id = str(b.id, 40);
  if (!id || !UUID.test(id)) return res.status(400).json({ error: '어느 제안인지 알 수 없습니다' });
  try {
    const pr = await fetch(sbUrl('bk_proposal', `select=id,demand_id,status,agent_id,addr&id=eq.${id}&limit=1`), { headers: sbHeaders() });
    if (!pr.ok) return res.status(502).json({ error: '제안을 확인하지 못했습니다' });
    const p = (await pr.json())[0];
    if (!p) return res.status(404).json({ error: '없는 제안입니다' });
    const dr = await fetch(sbUrl('bk_demand', `select=id,user_id,dongs&id=eq.${p.demand_id}&limit=1`), { headers: sbHeaders() });
    const d = dr.ok ? (await dr.json())[0] : null;
    if (!d || d.user_id !== user.id) return res.status(404).json({ error: '없는 제안입니다' });
    if (p.addr !== 간단주소) return res.status(409).json({ error: '간단 제안에만 요청하실 수 있습니다' });
    if (!['sent', 'read'].includes(p.status)) return res.status(409).json({ error: '지금은 요청할 수 없는 제안입니다' });
    const 지금 = new Date().toISOString();
    const w = await fetch(sbUrl('bk_proposal', `id=eq.${id}`), { method: 'PATCH', headers: { ...sbHeaders(), Prefer: 'return=minimal' },
      body: JSON.stringify({ ask_at: 지금, status: 'read', read_at: 지금 }) });
    if (!w.ok) { const t = await w.text().catch(() => '');
      if (/ask_at|42703|PGRST204/.test(t)) return res.status(503).json({ error: '아직 준비 중입니다 (0047 마이그레이션 필요)' });
      return res.status(502).json({ error: '요청을 저장하지 못했습니다' }); }
    const ar = await fetch(sbUrl('bk_agent', `select=id,email&id=eq.${p.agent_id}&limit=1`), { headers: sbHeaders() }).catch(() => null);
    const a = ar && ar.ok ? (await ar.json())[0] : null;
    if (a && a.email) await notify(req, { to: a.email, subject: '손님이 자세한 제안을 요청했습니다',
      rows: [['지역', (d.dongs || []).join(' · ') || '서울·경기'], ['요청', '간단 제안을 보고 ‘자세히 보고 싶어요’를 눌렀습니다']],
      link: '/#/partner/proposals', cta: '정식 제안 보내기',
      note: '보낸 제안에서 그 건을 열어 매물 정보를 채워 보내 주세요. 자리는 그대로 쓰고, 손님 연락처는 손님이 연결을 누른 뒤에 열립니다.' }).catch(() => {});
    return res.status(200).json({ ok: true, ask_at: 지금 });
  } catch (e) { console.error('[proposal:ask]', e && e.message); return res.status(502).json({ error: 'DB에 닿지 못했습니다' }); }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!process.env.BK_URL || !process.env.BK_SECRET_KEY) {
    return res.status(503).json({ error: '서버에 환경변수가 설정되지 않았습니다' });
  }
  const user = await userFrom(req);
  if (!user) return res.status(401).json({ error: '로그인이 필요합니다' });

  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } }
  b = b || {};

  /* 회수는 보낸 사람이 하는 일이다 - 손님 경로와 문이 다르다 */
  if (req.method === 'PATCH' && b.status === 'withdrawn') return withdraw(req, res, user, b);
  if (req.method === 'PATCH' && b.ask === true) return askDetail(req, res, user, b);
  if (req.method === 'PATCH') return patch(req, res, user, b);
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST 또는 PATCH 만 받습니다' });

  /* ── 중개사가 보낸다 ── */
  const chk = await approvedAgent(user);
  if (chk.error)   return res.status(502).json({ error: '자격을 확인하지 못했습니다' });
  if (chk.none)    return res.status(403).json({ error: '파트너 가입 후 이용하실 수 있습니다', need: 'join' });
  if (chk.pending) return res.status(403).json({ error: '가입 확인이 끝나야 제안을 보내실 수 있습니다', need: 'approval' });
  /* 직원 기능별 권한 (2026-11-10) - 대표가 '제안 보내기' 를 끈 직원 */
  if (chk.agent && chk.agent.staff && chk.agent.staff.perm && chk.agent.staff.perm.propose === false) return res.status(403).json({ error: '대표님이 제안 보내기를 꺼 두셨습니다', need: 'perm' });

  if (b.hard === true) return hardReply(res, chk.agent, b);
  const demandId = str(b.demand_id, 40);
  if (!demandId || !UUID.test(demandId)) return res.status(400).json({ error: '어느 조건인지 알 수 없습니다' });
  const 간단 = b.quick === true;
  /* 소재지는 손님 화면에 그대로 찍힌다 - 꺾쇠·따옴표는 받지 않는다(심층 방어, 화면도 거른다 · 2026-11-03 보안점검) */
  const addr = 간단 ? 간단주소 : (str(b.addr, 200) || '').replace(/[<>"'`]/g, '');
  if (!addr) return res.status(400).json({ error: '소재지가 없습니다' });
  if (!간단 && addr === 간단주소) return res.status(400).json({ error: '소재지를 적어 주세요' });
  if (간단) {
    const 글 = str(b.msg, 300) || '';
    if (글.length < 10) return res.status(400).json({ error: '한마디를 열 글자 이상 적어 주세요' });
    if (연락처글.test(글)) return res.status(400).json({ error: '연락처 · 링크는 적지 않습니다 - 손님이 연결을 누르면 전달됩니다' });
  }

  try {
    /* 슬롯이 남았는지 본다. 조건 하나에 다섯 곳까지가 이 서비스의 약속이다.
       이름·휴대폰은 손님에게 알림톡을 보내는 데만 쓴다(응답에 싣지 않는다). */
    const dq = new URLSearchParams({
      select: 'id,slots_left,user_id,kind,dongs,deal,dep,rent,name,phone,status,expires_at', id: 'eq.' + demandId, limit: '1' });
    const dr = await fetch(sbUrl('bk_demand', dq.toString()), { headers: sbHeaders() });
    if (!dr.ok) return res.status(502).json({ error: '조건을 확인하지 못했습니다' });
    const d = (await dr.json())[0];
    if (!d) return res.status(404).json({ error: '없는 조건입니다' });
    /* 자리가 남았는지는 아래에서 본다 - 간단 제안을 정식 제안으로 올릴 때는 자리가 0 이어도 된다 */
    /* 손님이 멈추거나 끝낸 조건, 기한이 지난 조건에는 보내지 않는다 (2026-11-03) */
    if ((d.status && d.status !== 'active') || (d.expires_at && Date.parse(d.expires_at) < Date.now())) {
      return res.status(409).json({ error: '지금은 제안을 받지 않는 조건입니다' });
    }

    /* 간단 제안을 먼저 보낸 조건에 정식 제안을 보낸다 - 그 줄을 고쳐 쓴다. 자리를 또 쓰지 않고, 횟수에도 한 번으로 센다 */
    let 올릴줄 = null;
    if (!간단) {
      const qr = await fetch(sbUrl('bk_proposal', `select=id,status&demand_id=eq.${demandId}&agent_id=eq.${chk.agent.id}&addr=eq.${encodeURIComponent(간단주소)}&status=in.(sent,read)&limit=1`), { headers: sbHeaders() });
      if (qr.ok) 올릴줄 = (await qr.json())[0] || null;
    }
    if (!올릴줄 && !(d.slots_left > 0)) return res.status(409).json({ error: '이 조건은 제안이 마감됐습니다' });

    /* ── 보내기 횟수 (2026-11-03 보안점검) ──
       회수하면 자리가 돌아오고 주소만 조금 바꾸면 같은 조건에 또 보낼 수 있어, 보내기·회수를 되풀이하면
       손님 휴대폰에 알림톡이 쏟아졌다. 같은 조건에는 회수 여부와 상관없이 두 번까지, 한 시간에 스무 건까지 */
    {
      const 셈 = async extra => {
        const q = new URLSearchParams({ select: 'id', agent_id: 'eq.' + chk.agent.id, limit: '30', ...extra });
        const r = await fetch(sbUrl('bk_proposal', q.toString()), { headers: sbHeaders() });
        return r.ok ? (await r.json()).length : 0;
      };
      if (!올릴줄 && await 셈({ demand_id: 'eq.' + demandId }) >= 2) {
        return res.status(429).json({ error: '같은 조건에는 두 번까지만 보내실 수 있습니다' });
      }
      if (await 셈({ created_at: 'gte.' + new Date(Date.now() - 3600e3).toISOString() }) >= 20) {
        return res.status(429).json({ error: '한 시간에 스무 건까지 보내실 수 있습니다 - 잠시 뒤 다시 보내 주세요' });
      }
    }

    /* 소유자·시행사는 올려둔 물건에 맞는 조건에만 보낼 수 있다.
       목록을 막아둔 것과 같은 규칙을 여기서 한 번 더 본다 - 목록을 안 거치고
       조건 번호만 알아내 바로 찔러 넣는 길이 있기 때문이다.
       막는 곳이 화면 하나뿐이면 막은 것이 아니다. */
    if (!canBrowse(chk.agent)) {
      const list = await myListings(chk.agent.id);
      if (list === null) return res.status(502).json({ error: '올려두신 물건을 확인하지 못했습니다' });
      if (!list.length) {
        return res.status(403).json({ error: '물건을 먼저 올려주세요 - 올리신 물건에 맞는 손님에게만 보낼 수 있습니다', need: 'listing' });
      }
      if (!anyFits(list, d)) {
        return res.status(403).json({ error: '올려두신 물건과 맞지 않는 조건입니다 - 지역·유형·거래방식·예산이 모두 맞아야 보낼 수 있습니다', need: 'fit' });
      }
    }

    /* 자리를 먼저 잡고 넣는다.
       읽은 값 그대로일 때만 줄이도록 걸어(compare-and-swap) 두 사람이 동시에
       마지막 자리를 가져가는 것을 막는다 - 그냥 읽고 빼면 둘 다 성공해서
       '조건 1건당 5곳' 약속이 깨진다. 넣다 실패하면 자리를 돌려준다. */
    const take = async () => {
      let cur = d.slots_left;
      for (let i = 0; i < 4; i++) {
        if (!(cur > 0)) return { full: true };
        const rr = await fetch(sbUrl('bk_demand', `id=eq.${demandId}&slots_left=eq.${cur}`), {
          method: 'PATCH', headers: { ...sbHeaders(), Prefer: 'return=representation' },
          body: JSON.stringify({ slots_left: cur - 1 }),
        });
        if (!rr.ok) return { error: await rr.text() };
        const got = await rr.json().catch(() => []);
        if (got.length) return { left: cur - 1 };
        /* 그 사이 누가 가져갔다 - 다시 읽고 한 번 더 */
        const again = await fetch(sbUrl('bk_demand', `select=slots_left&id=eq.${demandId}&limit=1`), { headers: sbHeaders() });
        if (!again.ok) return { error: await again.text() };
        cur = ((await again.json())[0] || {}).slots_left;
      }
      return { busy: true };
    };
    const seat = 올릴줄 ? { left: d.slots_left, 그대로: true } : await take();
    if (seat.full)  return res.status(409).json({ error: '이 조건은 제안이 마감됐습니다' });
    if (seat.busy)  return res.status(409).json({ error: '다른 분이 먼저 보내는 중입니다 - 잠시 후 다시 시도해 주세요' });
    if (seat.error) { console.error('[proposal] 슬롯 확보 실패', String(seat.error).slice(0, 200));
      return res.status(502).json({ error: '제안을 보내지 못했습니다' }); }

    /* 자리를 잡았으니, 넣다 실패하면 반드시 돌려준다 */
    const giveBack = async () => {
      if (seat.그대로) return;
      await fetch(sbUrl('bk_demand', `id=eq.${demandId}&slots_left=eq.${seat.left}`), {
        method: 'PATCH', headers: { ...sbHeaders(), Prefer: 'return=minimal' },
        body: JSON.stringify({ slots_left: seat.left + 1 }),
      }).catch(e => console.error('[proposal] 슬롯 반납 실패', e && e.message));
    };

    const row = {
      demand_id: demandId, agent_id: chk.agent.id, agent_user: user.id,
      addr, bname: str(b.bname, 80),
      dep: int(b.dep), rent: int(b.rent), fee: int(b.fee),
      fee_type: str(b.fee_type, 40), fee_items: str(b.fee_items, 200),
      fee_basis: str(b.fee_basis, 20), note: str(b.note, 1000),
      area_sup: num(b.area_sup), area: num(b.area),
      /* 조건이 주거일 때만 화장실을 받는다 (중개사 회신 2026-09-20) */
      rooms: str(b.rooms, 10), baths: d.kind === 'home' ? str(b.baths, 10) : '',
      dir: str(b.dir, 10), dir_base: str(b.dir_base, 20),
      floor_mode: str(b.floor_mode, 20), floor_no: str(b.floor_no, 10), band: str(b.band, 10),
      /* 동은 손님에게 보인다. **호는 받지 않는다** - 화면이 안 보내더라도
         여기서 한 번 더 막는다. 담을 칸도 만들지 않았다(0025). */
      bdong: 동만(b.bdong), htype: str(b.htype, 30),
      duplex: b.duplex === true,
      move_in: str(b.move_in, 40), park: str(b.park, 40), approved: str(b.approved, 20),
      photos: 0,   /* 제안에는 사진 파일이 붙지 않는다 - 화면이 보낸 장수를 믿지 않는다 (2026-12-23) */
      msg: str(b.msg, 간단 ? 300 : 500),
    };
    if (간단) for (const k of ['bname', 'dep', 'rent', 'fee', 'fee_type', 'fee_items', 'fee_basis', 'note', 'area_sup', 'area', 'rooms', 'baths', 'dir', 'dir_base', 'floor_mode', 'floor_no', 'band', 'bdong', 'htype', 'move_in', 'park', 'approved']) row[k] = null;
    if (간단) row.duplex = false;
    /* 주소 검색 없이 손으로 적은 소재지 (0049) - 그런 제안에만 싣는다. 칸이 아직 없으면 아래에서 빼고 다시 넣는다 */
    if (!간단 && b.addr_manual === true) row.addr_manual = true;

    const put = body => 올릴줄
      ? fetch(sbUrl('bk_proposal', `id=eq.${올릴줄.id}&addr=eq.${encodeURIComponent(간단주소)}`), {
          method: 'PATCH', headers: { ...sbHeaders(), Prefer: 'return=representation' },
          body: JSON.stringify({ ...body, status: 'sent', read_at: null, created_at: new Date().toISOString() }) })
      : fetch(sbUrl('bk_proposal'), {
      method: 'POST', headers: { ...sbHeaders(), Prefer: 'return=representation' },
      body: JSON.stringify(body),
    });
    let ir = await put(row);
    if (!ir.ok && row.addr_manual) {
      const t0 = await ir.clone().text().catch(() => '');
      if (/addr_manual|PGRST204|42703/.test(t0)) { delete row.addr_manual; ir = await put(row); }
    }
    /* 코드가 먼저 올라가고 0020 이 아직 안 돌았을 수 있다. 복층 한 칸 때문에
       제안이 통째로 막히면 안 된다 - 그 칸만 빼고 한 번 더 넣는다. */
    if (!ir.ok) {
      const t0 = await ir.clone().text();
      if (/does not exist|PGRST204/i.test(t0) && /duplex|dir_base|fee_basis|note/.test(t0)) {
        const { duplex, dir_base, fee_basis, note, ...old } = row;
        ir = await put(old);
      }
    }
    if (!ir.ok) {
      const t = await ir.text();
      await giveBack();
      if (/duplicate key|23505/i.test(t)) {
        if (간단) return res.status(409).json({ error: '이 조건에는 이미 간단 제안을 보내셨습니다' });
        return res.status(409).json({ error: '이미 제안하신 물건입니다 - 같은 주소는 한 번만 보낼 수 있습니다' });
      }
      if (/relation .* does not exist|PGRST205/i.test(t)) {
        return res.status(503).json({ error: '아직 준비 중입니다 (0009 마이그레이션 필요)' });
      }
      console.error('[proposal] 저장 실패', ir.status, t.slice(0, 200));
      return res.status(502).json({ error: '제안을 저장하지 못했습니다' });
    }
    const saved = (await ir.json())[0] || {};
    if (올릴줄 && !saved.id) return res.status(409).json({ error: '간단 제안이 그 사이 바뀌었습니다 - 새로 고친 뒤 다시 보내 주세요' });

    const where = (d.dongs || []).join(' · ') || '서울·경기';
    const price = 간단 ? '간단 제안(한마디)' : `보증금 ${won(row.dep)}${row.rent ? ` / 월 ${won(row.rent)}` : ''}`;

    /* 메일 둘을 나란히 보낸다.
       줄줄이 기다리면 제안을 보낸 중개사가 그만큼 더 서 있는다.
       손님 주소를 찾는 일도 운영자 메일과 겹쳐서 돌린다. */
    const toP = emailOf(d.user_id);

    /* 손님에게 알리는 쪽이 핵심이다.
       걸어두고 잊는 서비스다. 제안이 와도 다시 들어와 보지 않으면 모르고,
       모르는 사이에 자리가 차고 조건이 만료된다.
       메일에는 소재지도 사무소 이름도 담지 않는다 - 그건 로그인해서 볼 것이고,
       손님이 알 것은 '누가' 가 아니라 '어떤 자격의 사람인가' 까지다. */
    await Promise.all([
      notify(req, {
        subject: `새 제안 · ${where}`,
        rows: [
          ['사무소', chk.agent.office || '-'],
          ['물건', 간단 ? '간단 제안' : row.bname || row.addr],
          ['가격', price],
          ['남은 슬롯', String(seat.left)],
        ],
        link: '/#/ops/live',
      }),
      toP.then(to => to && notify(req, {
        to,
        subject: `${where}에 새 제안이 도착했습니다`,
        rows: [
          ['지역', where],
          ['보낸 곳', ROLE_KO[chk.agent.role] || '공인중개사'],
          ['가격', price],
          ['남은 자리', `${seat.left}곳`],
        ],
        link: '/#/inbox',
        cta: '제안 보러 가기',
        note: '사진과 자세한 내용은 비버노크에서 확인하실 수 있습니다. 연락처는 연결을 누르시기 전까지 어느 쪽에도 넘어가지 않습니다.',
      })),
      /* 카톡으로도 (2026-10-17). 메일과 같은 것만 담는다 - 사무소 이름·소재지·연락처는 없다.
         변수 이름은 솔라피에 심사 넣은 템플릿의 #{…} 과 글자까지 같아야 한다(할일.md '알림톡 템플릿') */
      alimtalk({
        to: d.phone,
        template: process.env.SOLAPI_TPL_PROPOSAL,
        vars: {
          이름: d.name || '고객',
          지역: where,
          보낸곳: ROLE_KO[chk.agent.role] || '공인중개사',
          가격: price,
          남은자리: String(seat.left),
        },
      }),
    ]);

    return res.status(201).json({ ok: true, id: saved.id, slots_left: seat.left, quick: 간단, upgraded: !!올릴줄 });
  } catch (e) {
    console.error('[proposal]', e && e.message);
    return res.status(502).json({ error: 'DB에 닿지 못했습니다' });
  }
}

/* ── 손님이 상태를 바꾼다 ── */
async function patch(req, res, user, b) {
  const id = str(b.id, 40);
  const status = str(b.status, 20);
  if (!id || !UUID.test(id)) return res.status(400).json({ error: '어느 제안인지 알 수 없습니다' });
  if (!MINE.includes(status)) return res.status(400).json({ error: '바꿀 수 없는 상태입니다' });

  try {
    /* 내 조건에 온 제안이 맞는지 본다 - 남의 제안을 건드리지 못하게 한다 */
    const pq = new URLSearchParams({
      select: '*', id: 'eq.' + id, limit: '1',
    });
    const pr = await fetch(sbUrl('bk_proposal', pq.toString()), { headers: sbHeaders() });
    if (!pr.ok) {
      const t = await pr.text();
      if (/connected_at/.test(t)) return res.status(503).json({ error: '아직 준비 중입니다 (0010 마이그레이션 필요)' });
      return res.status(502).json({ error: '제안을 확인하지 못했습니다' });
    }
    const p = (await pr.json())[0];
    if (!p) return res.status(404).json({ error: '없는 제안입니다' });

    const dq = new URLSearchParams({
      select: 'id,name,phone,dongs,slots,slots_left,returned',
      id: 'eq.' + p.demand_id, user_id: 'eq.' + user.id, limit: '1',
    });
    const dr = await fetch(sbUrl('bk_demand', dq.toString()), { headers: sbHeaders() });
    if (!dr.ok) return res.status(502).json({ error: '조건을 확인하지 못했습니다' });
    const d = (await dr.json())[0];
    if (!d) return res.status(403).json({ error: '내 조건에 온 제안이 아닙니다' });

    /* 한 번 읽은 것을 다시 '안 읽음' 으로 돌리지 않는다 */
    if (status === 'read' && p.status !== 'sent') return res.status(200).json({ ok: true, status: p.status });

    const body = { status };
    if (status === 'read') body.read_at = new Date().toISOString();

    /* 연결은 실번호가 오가는 순간이다.
       손님에게는 중개사 연락처를 응답으로 돌려주고, 중개사에게는 손님 연락처를
       메일로 보낸다. 언제 동의하고 연결했는지는 connected_at 에 남긴다 -
       개인정보 제공은 시점이 곧 근거다. */
    const first = status === 'accepted' && !p.connected_at;
    if (first) body.connected_at = new Date().toISOString();
    /* 연락 방법 (2026-11-11 파트너 기획 '손님이 안내 받을 방법 고르기') - 전화 · 문자 · 상관없음 + 편한 때. 연결할 때만 */
    const 연락 = status === 'accepted' ? 연락방법(b.pref) : '';
    if (first && 연락) body.contact_pref = 연락;

    /* 신고면 무엇이 문제였는지 함께 남긴다. 사유 없는 신고는 운영자가
       확인할 수가 없다 - 화면에서도 유형을 고르기 전에는 못 누르게 해뒀다. */
    if (status === 'reported') {
      body.reported_at   = new Date().toISOString();
      body.report_type   = str(b.report_type, 80);
      body.report_detail = str(b.report_detail, 1000);
    }

    /* 중개사가 회수한 제안에는 손님이 답할 수 없다 - 연결하면 회수한 쪽에 번호가 가고, 거절하면 자리가 두 번 돌아갔다 (2026-11-03) */
    if (p.status === 'withdrawn') return res.status(409).json({ error: '중개사가 회수한 제안입니다' });
    /* 7일 동안 열지 않아 만료된 제안 - 자리가 이미 돌아갔다 (2026-11-11) */
    if (p.status === 'expired') return res.status(409).json({ error: '받은 지 7일이 지나 만료된 제안입니다' });
    /* 연결은 아직 답하지 않은 제안(sent · read)에서만 - 이미 연결한 것을 다시 누르면 그대로 둔다.
       전에는 '관심 없음' · 신고한 제안도 주소만 알면 다시 연결돼, 자리를 돌려받은 뒤 그 중개사에게 번호가 갔다 (2026-12-23) */
    if (status === 'accepted' && !['sent', 'read', 'accepted'].includes(p.status)) {
      return res.status(409).json({ error: p.status === 'reported' ? '신고한 제안이라 연결할 수 없습니다'
        : p.status === 'rejected' ? '관심 없음으로 표시한 제안이라 연결할 수 없습니다' : '연결할 수 없는 제안입니다' });
    }

    /* 슬롯을 돌려줄 자리인지만 먼저 정해둔다. 실제로 돌려주는 것은
       저장이 끝난 뒤다 - 저장이 실패했는데 자리만 돌아가 있으면 안 된다. */
    const backable = (status === 'rejected' || status === 'reported')
      && p.status !== 'rejected' && p.status !== 'reported'
      && !p.listing_id;   /* '보고 싶어요' 로 만든 제안은 자리를 쓰지 않았다 - 돌려줄 것도 없다 (2026-12-23) */
    let refund = null;

    let agent = null;
    if (status === 'accepted') {
      const aq = new URLSearchParams({
        select: 'id,role,status,name,phone,email,office,reg_no,addr', id: 'eq.' + p.agent_id, limit: '1',
      });
      const ar = await fetch(sbUrl('bk_agent', aq.toString()), { headers: sbHeaders() });
      if (!ar.ok) return res.status(502).json({ error: '연결할 곳을 확인하지 못했습니다' });
      agent = (await ar.json())[0];
      if (!agent) return res.status(404).json({ error: '연결할 곳을 찾지 못했습니다' });
      /* 승인이 취소된 사무소에는 손님 이름 · 번호를 넘기지 않는다 (2026-12-23) */
      if (agent.status !== 'approved') return res.status(409).json({ error: '지금은 연결할 수 없는 사무소입니다' });
    }

    /* 읽었을 때의 상태 그대로일 때만 바꾼다 - 회수 · 만료와 겹치면 자리가 두 번 돌아가거나 회수한 쪽에 번호가 갔다 (2026-12-23) */
    /* '보냄' 을 읽었으면 그 사이 '읽음' 이 된 것은 받는다 - 여는 순간 연결을 누르면 읽음 저장과 겹쳤다 (2026-12-24 코드리뷰) */
    const 이것 = `id=eq.${id}&status=${p.status === 'sent' ? 'in.(sent,read)' : 'eq.' + encodeURIComponent(p.status)}`;
    let ur = await fetch(sbUrl('bk_proposal', 이것), {
      method: 'PATCH', headers: { ...sbHeaders(), Prefer: 'return=representation' }, body: JSON.stringify(body),
    });
    /* contact_pref 칸(0037)이 아직 없으면 빼고 다시 쓴다 - 연결은 막지 않고, 연락 방법은 메일로만 간다 */
    if (!ur.ok && body.contact_pref) { const t = await ur.clone().text().catch(() => '');
      if (/contact_pref|42703|PGRST204/.test(t)) { const { contact_pref, ...rest } = body;
        ur = await fetch(sbUrl('bk_proposal', 이것), { method: 'PATCH', headers: { ...sbHeaders(), Prefer: 'return=representation' }, body: JSON.stringify(rest) }); } }
    if (!ur.ok) {
      const t = await ur.text().catch(() => '');
      if (/report_|reported_at|bk_proposal_status_check/.test(t)) {
        return res.status(503).json({ error: '아직 준비 중입니다 (0013 마이그레이션 필요)' });
      }
      console.error('[proposal:patch]', ur.status, t.slice(0, 160));
      return res.status(502).json({ error: '상태를 바꾸지 못했습니다' });
    }
    if (!(await ur.json().catch(() => [])).length) return res.status(409).json({ error: '그 사이 제안 상태가 바뀌었습니다 - 새로 고친 뒤 다시 눌러 주세요' });

    /* 거절·신고는 슬롯을 돌려준다.
       조건당 2회까지다 - 무제한이면 마음에 안 드는 제안을 계속 물리면서
       중개사만 끝없이 불러들이게 된다. 신고도 손님 잘못으로 버린 자리가
       아니니 같은 규칙으로 돌려주되, 상한은 같다. */
    if (backable) refund = await giveSlotBack(d);

    if (status === 'reported') {
      /* 표에만 남기면 아무도 안 본다. 운영자에게 바로 보낸다. */
      await notify(req, {
        subject: `제안 신고 · ${(d.dongs || []).join(' · ') || '서울·경기'}`,
        rows: [
          ['유형', body.report_type || '-'],
          ['내용', body.report_detail || '-'],
          ['물건', p.bname || p.addr || '-'],
          ['슬롯 반환', refund && refund.ok ? `했음 (${refund.returned}/2)` : '안 함'],
        ],
        link: '/#/ops/live',
      });
    }

    if (status !== 'accepted') {
      return res.status(200).json({ ok: true, status,
        returned: refund ? refund.returned : null,
        slots_left: refund ? refund.slots_left : null,
        refunded: refund ? !!refund.ok : false });
    }

    /* 중개사에게 손님 연락처를 보낸다.
       메일에 실번호를 담는 유일한 자리다. 손님이 방금 이 사람에게 주겠다고
       고른 번호이고, 이걸 가리면 연결이 연결이 아니게 된다.
       두 번 눌러도 메일은 한 번만 나간다. */
    if (first) {
      const where = (d.dongs || []).join(' · ') || '서울·경기';
      await notify(req, {
        to: agent.email || undefined,
        subject: `손님이 연결을 눌렀습니다 · ${where}`,
        rows: [
          ['손님', d.name || '-'],
          ['연락처', d.phone || '-'],
          ...(연락 ? [['연락 방법', 연락]] : []),
          ['물건', p.bname || p.addr || '-'],
          ['지역', where],
          /* 메일 주소를 안 남긴 파트너면 이 메일은 운영자에게 간다.
             누구에게 넘겨야 하는지가 메일 안에 있어야 한다. */
          ['받는 곳', agent.office || agent.name || '-'],
        ],
        link: '/#/partner',
        cta: '파트너 화면 열기',
        note: '손님이 연락처 제공에 동의하고 연결을 눌렀습니다. 이 번호는 이 제안 상담에만 사용해 주세요. '
            + '비버노크는 상담과 계약에 관여하지 않습니다.',
      });
    }

    return res.status(200).json({
      ok: true, status,
      contact: {
        role: ROLE_KO[agent.role] || '공인중개사',
        office: agent.office || null,
        name: agent.name || null,
        phone: agent.phone || null,
        reg_no: agent.reg_no || null,
        addr: agent.addr || null,
      },
    });
  } catch (e) {
    console.error('[proposal:patch]', e && e.message);
    return res.status(502).json({ error: 'DB에 닿지 못했습니다' });
  }
}

/* 슬롯 하나를 조건에 돌려놓는다.
   읽은 값 그대로일 때만 쓰도록 걸어(compare-and-swap) 두 제안을 연달아
   거절해도 반환이 한 번으로 뭉개지거나 두 번 세지지 않게 한다. */
async function giveSlotBack(d) {
  const MAX = 2;
  let cur = { returned: d.returned || 0, slots_left: d.slots_left, slots: d.slots };
  for (let i = 0; i < 4; i++) {
    if (cur.returned >= MAX) return { ok: false, why: 'max', returned: cur.returned, slots_left: cur.slots_left };
    /* 준 적 없는 자리를 돌려줄 수는 없다 */
    if (!(cur.slots_left < cur.slots)) return { ok: false, why: 'full', returned: cur.returned, slots_left: cur.slots_left };

    const q = `id=eq.${d.id}&returned=eq.${cur.returned}&slots_left=eq.${cur.slots_left}`;
    const r = await fetch(sbUrl('bk_demand', q), {
      method: 'PATCH', headers: { ...sbHeaders(), Prefer: 'return=representation' },
      body: JSON.stringify({ returned: cur.returned + 1, slots_left: cur.slots_left + 1 }),
    });
    if (!r.ok) {
      const t = await r.text().catch(() => '');
      /* 칸이 아직 없으면 거절 자체는 살린다 - 슬롯만 못 돌려준다 */
      if (/returned/.test(t)) return { ok: false, why: 'no column' };
      console.error('[proposal] 슬롯 반환 실패', r.status, t.slice(0, 160));
      return { ok: false, why: 'error' };
    }
    const got = await r.json().catch(() => []);
    if (got.length) return { ok: true, returned: cur.returned + 1, slots_left: cur.slots_left + 1 };

    /* 그 사이 값이 움직였다 - 다시 읽고 한 번 더 */
    const again = await fetch(sbUrl('bk_demand', `select=slots,slots_left,returned&id=eq.${d.id}&limit=1`), { headers: sbHeaders() });
    if (!again.ok) return { ok: false, why: 'error' };
    const row = (await again.json())[0];
    if (!row) return { ok: false, why: 'error' };
    cur = { returned: row.returned || 0, slots_left: row.slots_left, slots: row.slots };
  }
  return { ok: false, why: 'busy' };
}

/* ── 중개사가 제안을 회수한다 ──
   화면에는 "회수했습니다 · 슬롯이 반환됐습니다" 라고 떴지만 아무 일도
   일어나지 않았다. 손님 제안함에는 그대로 남아 있었고 자리도 물려 있었다. */
async function withdraw(req, res, user, b) {
  const id = str(b.id, 40);
  if (!id || !UUID.test(id)) return res.status(400).json({ error: '어느 제안인지 알 수 없습니다' });

  try {
    const pq = new URLSearchParams({
      select: '*', id: 'eq.' + id, limit: '1',
    });
    const pr = await fetch(sbUrl('bk_proposal', pq.toString()), { headers: sbHeaders() });
    if (!pr.ok) return res.status(502).json({ error: '제안을 확인하지 못했습니다' });
    const p = (await pr.json())[0];
    if (!p) return res.status(404).json({ error: '없는 제안입니다' });
    /* 사무소로 본다 - 대표가 직원이 보낸 제안을 거두지 못하고, 그만둔 직원은 거둘 수 있었다 (2026-12-23) */
    const 나 = await approvedAgent(user);
    if (나.error) return res.status(502).json({ error: '제안을 확인하지 못했습니다' });
    if (!나.agent || p.agent_id !== 나.agent.id) return res.status(403).json({ error: '내가 보낸 제안이 아닙니다' });
    if (나.agent.staff && 나.agent.staff.perm && 나.agent.staff.perm.propose === false) return res.status(403).json({ error: '대표님이 제안 보내기를 꺼 두셨습니다', need: 'perm' });

    if (p.status === 'withdrawn') return res.status(200).json({ ok: true, status: 'withdrawn' });
    /* 손님이 거절·신고한 제안은 회수로 덮지 못한다 - 신고 기록이 지워지고 자리가 두 번 돌아갔다 (2026-11-03) */
    if (p.status === 'rejected' || p.status === 'reported') {
      return res.status(409).json({ error: '손님이 이미 답한 제안이라 회수할 수 없습니다' });
    }
    /* 손님이 이미 연결을 눌렀으면 못 되돌린다 - 연락처가 이미 오갔다 */
    if (p.status === 'accepted') {
      return res.status(409).json({ error: '손님이 이미 연결하셨습니다 - 회수할 수 없습니다' });
    }
    /* 회수는 손님이 열기 전에만 (2026-11-11) - 화면은 처음부터 그렇게 안내했는데 서버는 연 뒤에도 받아 줘서, 손님이 보던 제안이 사라질 수 있었다 */
    if (p.status === 'read') return res.status(409).json({ error: '손님이 이미 열어 본 제안이라 회수할 수 없습니다', status: 'read' });
    if (p.status === 'expired') return res.status(409).json({ error: '7일 동안 열리지 않아 이미 만료된 제안입니다 - 자리는 돌아갔습니다', status: 'expired' });

    /* 아직 '보냄' 일 때만 바꾼다 - 확인과 저장 사이에 손님이 열면 회수하지 않는다 */
    const ur = await fetch(sbUrl('bk_proposal', `id=eq.${id}&status=eq.sent`), {
      method: 'PATCH', headers: { ...sbHeaders(), Prefer: 'return=representation' },
      body: JSON.stringify({ status: 'withdrawn' }),
    });
    if (!ur.ok) return res.status(502).json({ error: '회수하지 못했습니다' });
    if (!(await ur.json().catch(() => [])).length) return res.status(409).json({ error: '방금 손님이 열어 본 제안이라 회수할 수 없습니다', status: 'read' });

    /* 자리를 돌려준다. 손님이 물린 것이 아니라 보낸 쪽이 거두는 것이므로
       손님 몫의 반환 상한(2회)은 건드리지 않는다. */
    let left = null;
    const dr = p.listing_id ? { ok: false } : await fetch(sbUrl('bk_demand', `select=id,slots,slots_left&id=eq.${p.demand_id}&limit=1`), { headers: sbHeaders() });
    if (dr.ok) {
      const d = (await dr.json())[0];
      if (d) {
        for (let i = 0; i < 4; i++) {
          if (!(d.slots_left < d.slots)) { left = d.slots_left; break; }
          const rr = await fetch(sbUrl('bk_demand', `id=eq.${d.id}&slots_left=eq.${d.slots_left}`), {
            method: 'PATCH', headers: { ...sbHeaders(), Prefer: 'return=representation' },
            body: JSON.stringify({ slots_left: d.slots_left + 1 }),
          });
          if (!rr.ok) break;
          if ((await rr.json().catch(() => [])).length) { left = d.slots_left + 1; break; }
          const again = await fetch(sbUrl('bk_demand', `select=slots,slots_left&id=eq.${d.id}&limit=1`), { headers: sbHeaders() });
          if (!again.ok) break;
          const row = (await again.json())[0]; if (!row) break;
          d.slots_left = row.slots_left; d.slots = row.slots;
        }
      }
    }

    return res.status(200).json({ ok: true, status: 'withdrawn', slots_left: left });
  } catch (e) {
    console.error('[proposal:withdraw]', e && e.message);
    return res.status(502).json({ error: 'DB에 닿지 못했습니다' });
  }
}

/* ════════ 7일 미열람 만료 (2026-11-11) ════════
   화면은 처음부터 '손님이 7일간 열람하지 않으면 만료 · 슬롯 반환 · 점수 불이익 없음' 이라고 안내했는데 서버에 그 처리가 없어,
   안 열린 제안이 자리(조건당 5곳)를 계속 차지하고 보낸 쪽 열람률만 깎였다. 매일 아침 예약 실행(_contract.js)이 부른다.
   '보냄' 인 채 7일이 지난 것만 - 저장할 때도 status=sent 를 다시 걸어, 그 사이 손님이 열었으면 건드리지 않는다.
   expired 상태는 0038 뒤에 받는다 - 그 전이면 아무것도 바꾸지 않고 need 로 알린다 */
export const 만료일수 = 7;
export async function 미열람만료(지금 = Date.now(), fetchFn = fetch) {
  const 전 = new Date(지금 - 만료일수 * 864e5).toISOString();
  const r = await fetchFn(sbUrl('bk_proposal', `select=*&status=eq.sent&created_at=lt.${encodeURIComponent(전)}&order=created_at&limit=300`), { headers: sbHeaders() });
  if (!r.ok) return { 만료: 0, error: true };
  let 만료 = 0;
  const 시작 = Date.now();
  for (const p of await r.json()) {
    /* 25초까지만 - 밀린 건이 많아도 뒤따르는 아침 알림 발송 시간을 잡아먹지 않는다. 남은 것은 다음 날 */
    if (Date.now() - 시작 > 25e3) return { 만료, 남음: true };
    const u = await fetchFn(sbUrl('bk_proposal', `id=eq.${p.id}&status=eq.sent`), {
      method: 'PATCH', headers: { ...sbHeaders(), Prefer: 'return=representation' }, body: JSON.stringify({ status: 'expired' }) });
    if (!u.ok) { const t = await u.text().catch(() => ''); if (/bk_proposal_status_check|23514/.test(t)) return { 만료, need: '0038' }; continue; }
    if (!(await u.json().catch(() => [])).length) continue;
    만료++;
    if (!p.listing_id) await 자리반환(p.demand_id, fetchFn).catch(() => null);
  }
  return { 만료 };
}
/* 자리 하나를 돌려준다(보낸 쪽 사정 - 손님 몫의 반환 상한은 건드리지 않는다). 돌아간 뒤 남은 자리 수, 못 돌렸으면 null */
export async function 자리반환(demandId, fetchFn = fetch) {
  const dr = await fetchFn(sbUrl('bk_demand', `select=id,slots,slots_left&id=eq.${demandId}&limit=1`), { headers: sbHeaders() });
  if (!dr.ok) return null;
  const d = (await dr.json())[0];
  if (!d) return null;
  for (let i = 0; i < 4; i++) {
    if (!(d.slots_left < d.slots)) return d.slots_left;
    const rr = await fetchFn(sbUrl('bk_demand', `id=eq.${d.id}&slots_left=eq.${d.slots_left}`), {
      method: 'PATCH', headers: { ...sbHeaders(), Prefer: 'return=representation' }, body: JSON.stringify({ slots_left: d.slots_left + 1 }) });
    if (!rr.ok) return null;
    if ((await rr.json().catch(() => [])).length) return d.slots_left + 1;
    const again = await fetchFn(sbUrl('bk_demand', `select=slots,slots_left&id=eq.${d.id}&limit=1`), { headers: sbHeaders() });
    if (!again.ok) return null;
    const row = (await again.json())[0]; if (!row) return null;
    d.slots_left = row.slots_left; d.slots = row.slots;
  }
  return null;
}
