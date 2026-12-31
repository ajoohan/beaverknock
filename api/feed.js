/* 중개사 화면 — 나에게 맞는 손님 조건.
 *
 * 승인된 파트너만 본다. 승인 전에는 아무것도 보이지 않는다 -
 * 손님 조건은 이름과 연락처가 붙은 자료이고, 아무나 열어볼 것이 아니다.
 *
 * 연락처는 여기서 절대 내보내지 않는다. 손님이 '연결' 을 누르기 전까지
 * 중개사는 지역·조건·메모까지만 본다.
 */

import crypto from 'node:crypto';
import { userFrom, sbHeaders, sbUrl, overLimit, ipOf, sameSecret } from './_auth.js';
import { dbWhy } from './_dberr.js';
import { 공유찾기, contractRoute, listingScan, reportDueCron, draftRead, draftNote, guideRead, icsFeed, 달력표, 알림설정, 특약문구들, 특약문구고침, 문자틀들, 문자기록들, 문자고침, 단지들, 단지고침 } from './_contract.js';
import { 파기할계약, 계약파기, 파기년, 년더하기, 한국오늘 } from './_contract.js';
import { logOps } from './_opslog.js';
import { 날씨 } from './_weather.js';
import { 서식들, 서식확인, 서식올리기, 서식주소, 서식지우기, 서식최대, 파일버킷, 버킷올리기, 버킷주소, 버킷지우기 } from './_forms.js';
import { 외부들, 외부하나, 외부최대, 외부경로, 공유코드꼴, 공유합치기 } from './_ext.js';
import { 가격바뀜알림, 일치율, 일치기준, 공개 as 매물공개 } from './_match.js';
import { 사진들, 사진주소 } from './_pics.js';
import { listingPics, listingPicAdd, listingPicSet } from './_pics.js';
import { 직원이력, 이력한줄, 보조원잠금, 자격증크기, 자격증경로, 자격증형식 } from './_staff.js';
import { 직원들, 직원고침, 직원사무소, 직원들어옴, 직원역할, 다른사무소직원 } from './_staff.js';
import { notify, mailWithFile } from './_notify.js';
import { roomAgent, invitePeek } from './_room.js';
import { 지도켜짐, 화면지도, 물건좌표잠깐, 내물건좌표 } from './_geo.js';
import { 건축물대장, 포털오류 } from './_bld.js';
import { norm, siOf, isWide } from './_addr.js';

const KIND_KO = { home: '주거', shop: '상가', office: '오피스', storage: '창고' };

/* '미사역 상권' 과 '미사역' 을 같은 곳으로 본다 */
/* norm · siOf · isWide 는 api/_addr.js - 맞춤매물도 같은 기준을 쓴다 */

/* ── 소유자가 볼 수 있는 수요 ──
   소유자와 시행사는 목록을 훑지 못한다. 올려둔 물건에 실제로 맞는 수요만 본다.

   중개사는 여러 물건을 다루니 목록을 보는 것이 일이지만, 소유자는 가진 물건이
   정해져 있다. 목록을 열어주면 맞지 않는 곳까지 일단 다 뿌리게 되고 -
   그러면 손님의 다섯 자리가 홍보로 차서, 정작 맞는 곳이 못 들어온다.
   이 서비스가 파는 것이 그 다섯 자리라서, 여기서 새면 파는 물건이 상한다.

   화면에서 감추는 것으로는 부족하다. 목록도 제안도 서버에서 막는다.

   맞는다는 것은 넷이 모두 맞는다는 뜻이다 - 지역 · 유형 · 거래방식 · 예산.
   손님이 적은 예산은 상한이므로, 물건 값이 그 안에 들어와야 한다. */
const normDeal = x => String(x || '').trim();

/* 손님이 고른 곳이 어느 시·군에 속하는지.
   지금 동 단위로 고를 수 있는 곳은 하남시뿐이라 표가 짧다. 서울은 구,
   경기는 시가 이미 시군구 단위여서 따로 옮길 것이 없다. */


/* '하남 어디든' · '서울 전체' 처럼 넓게 적은 것 */


/* 두 지역이 같은 곳을 가리키는가.

   넓게 잡은 쪽이 있으면 시·군으로 견준다 - '하남시' 를 맡은 중개사에게
   '미사1동' 손님이 가야 하고, '하남 어디든' 손님에게 미사1동 물건이 가야 한다.
   어느 쪽이 넓은지는 미리 정해져 있지 않다. 활동 지역은 시·군이 넓은 쪽이고,
   손님이 '어디든' 을 고르면 손님 쪽이 넓은 쪽이다 - 그래서 양쪽 다 본다.

   둘 다 콕 집었으면 이름이 같아야 한다. '미사1동' 을 적은 손님에게 덕풍2동
   물건이 가면 안 된다 - 같은 하남시라도 그 손님이 고른 곳이 아니다. */


function regionHit(mine, theirs) {
  const one = norm(mine);
  if (!one) return false;
  const myWide = isWide(mine), mySi = siOf(one);
  return (theirs || []).some(x => {
    const d = norm(x);
    if (!d) return false;
    if (d === one || d.includes(one) || one.includes(d)) return true;
    if (!myWide && !isWide(x)) return false;
    const si = siOf(d);
    return !!mySi && !!si && mySi === si;
  });
}

/* 손님이 안 적은 값으로는 막지 않는다 - 안 적은 것은 '아무거나' 라는 뜻이지
   '0원까지' 라는 뜻이 아니다. 없는 조건을 만들어 막으면 정상 거래가 사라진다. */
const withinCap = (mine, cap) => !(cap > 0) || !(mine > 0) || mine <= cap;

export function listingFits(L, d) {
  if (!L || !d) return false;
  if (L.kind !== d.kind) return false;
  if (!regionHit(L.dong, d.dongs)) return false;
  /* 거래방식은 주거에만 있다. 상가·오피스·창고는 이 칸이 비어 있다. */
  const a = normDeal(L.deal), b = normDeal(d.deal);
  if (a && b && a !== b) return false;
  if (!withinCap(L.dep, d.dep)) return false;
  if (!withinCap(L.rent, d.rent)) return false;
  return true;
}

/* 어느 물건 하나라도 맞으면 보여준다 - 그 물건으로 제안하면 되기 때문이다 */
export const anyFits = (list, d) => (list || []).some(L => listingFits(L, d));

/* 목록을 훑을 수 있는 사람인가. 중개사만이다. */
export const canBrowse = agent => (agent && agent.role) === 'agent';

export async function myListings(agentId) {
  const q = new URLSearchParams({
    select: 'id,kind,dong,deal,dep,rent,name,status',
    agent_id: 'eq.' + agentId, status: 'eq.active', limit: '200',
  });
  const r = await fetch(sbUrl('bk_listing', q.toString()), { headers: sbHeaders() });
  if (!r.ok) {
    const t = await r.text();
    /* 표가 아직 없으면 물건이 없는 것과 같다 - 없는 것으로 보고 막는다 */
    if (/does not exist|PGRST205/i.test(t)) return [];
    return null;
  }
  return await r.json();
}

/* 파트너 화면이 '내 정보' 로 보여줄 것. 자기 것이라 가리지 않는다 -
   가리면 잘못 적은 번호를 본인이 찾아낼 방법이 없다. */
export const meAgent = a => a && {
  id: a.id, office: a.office || null, role: a.role || null,
  owner_type: a.owner_type || null, status: a.status || null,
  name: a.name || null, phone: a.phone || null,
  reg_no: a.reg_no || null, addr: a.addr || null,
  created_at: a.created_at || null,
  /* 직원으로 든 계정 (2026-11-06) - 역할 · 이름. 화면이 메뉴 · 단추를 고르고, 서버도 따로 막는다 */
  ...(a.staff ? { staff: { role: a.staff.role, name: a.staff.name || null, perm: a.staff.perm || {} } } : {}),
};

const 사무소열 = 'id,role,status,office,name,phone,reg_no,addr,owner_type,created_at,'
  + 'scope_regions,scope_kinds,scope_excluded,scope_set,notify_paused';
export async function approvedAgent(user) {
  const q = new URLSearchParams({ select: 사무소열, user_id: 'eq.' + user.id, limit: '1' });
  const r = await fetch(sbUrl('bk_agent', q.toString()), { headers: sbHeaders() });
  if (!r.ok) return { error: await r.text() };
  const rows = await r.json();
  if (!rows.length) {
    /* 직원 계정 (2026-11-06) - 내 사무소가 없으면 직원으로 든 사무소로 일한다(계약서 · 제안 · 물건을 대표와 같이 본다) */
    let 직;
    try { 직 = await 직원사무소(user, 사무소열); } catch (e) { return { error: String((e && e.message) || 'staff') }; }
    if (!직) return { none: true };
    if (직.첫로그인) await 설정고침(직.agent, s => ({ patch: { staff: 직원들어옴(s.staff, 직.agent.staff.i, user.id) } })).catch(() => {});
    const a = 직.agent;
    return a.status === 'approved' ? { agent: a } : { pending: a.status || 'new', agent: a };
  }
  const a = rows[0];
  return a.status === 'approved' ? { agent: a } : { pending: a.status || 'new', agent: a };
}

/* ── 매물 소개 한 장 (2026-11-26 한실장님 결정 - 7일 링크) ──
   매물장부의 물건 하나를 받은 사람만 보는 링크로. 표 = L1.물건.기한.링크번호.서명 - 검색에 나오지 않고(주소의 # 뒤), 7일 뒤 닫힌다.
   링크번호는 bk_agent.settings.lshare[물건] - 하나 올리면 그 물건의 나간 링크가 모두 끊긴다.
   노출 기준(표시 · 광고 명시사항 열 가지)을 다 채운 물건만 - 일부만 적힌 광고가 나가지 않게. 호는 나가지 않고 동은 '동 · 호 숨기기'를 따른다.
   의뢰인 · 특이사항 같은 장부 칸은 손님에게 가는 칸(_match.js 공개)에 없다 */
const 소개열쇠 = () => crypto.createHash('sha256').update('bk-lshare|' + String(process.env.BK_SECRET_KEY || ''), 'utf8').digest();
const 소개서명 = (id, until, n) => crypto.createHmac('sha256', 소개열쇠()).update(`${id}.${until}.${n}`).digest('base64url');
export const 소개기한 = 7 * 864e5;
export function 소개표(id, n = 0, 지금 = Date.now()) { const until = 지금 + 소개기한; return `L1.${id}.${until}.${n}.${소개서명(id, until, n)}`; }
export function 소개표읽기(tok, 지금 = Date.now()) {
  const m = /^L1\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(\d{13})\.(\d{1,6})\.([A-Za-z0-9_-]{43})$/i.exec(String(tok || ''));
  if (!m || +m[2] < 지금 || +m[2] > 지금 + 소개기한 + 60e3) return null;
  return sameSecret(m[4], 소개서명(m[1], m[2], m[3])) ? { id: m[1], until: +m[2], n: +m[3] } : null;
}
const 소개번호 = (settings, id) => { const n = +(((settings || {}).lshare || {})[id]); return Number.isInteger(n) && n > 0 ? n : 0; };
const 물건번호꼴 = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function 내물건하나(agent, id) {
  const r = await fetch(sbUrl('bk_listing', `select=*&id=eq.${id}&agent_id=eq.${agent.id}&limit=1`), { headers: sbHeaders() });
  if (!r.ok) return { error: true };
  return { L: (await r.json())[0] || null };
}
async function shareMake(res, agent, b) {
  const id = String(b.id || '');
  if (!물건번호꼴.test(id)) return res.status(400).json({ error: '어느 물건인지 알 수 없습니다' });
  if (overLimit('lshare:' + agent.id, 60, 3600e3)) return res.status(429).json({ error: '잠시 뒤 다시 만들어 주세요' });
  /* 소개 링크는 손님에게 매물을 알리는 일이다 - 노출과 같은 권한을 본다 (2026-11-26 코드리뷰). 중개보조원은 표시 · 광고를 할 수 없다(공인중개사법 제18조의2) */
  { const 직 = agent.staff, 끈 = (직 && 직.perm) || {};
    if (직 && (보조원잠금('listing_open') && 직.role === 'assistant' || 끈.listing_open === false))
      return res.status(403).json({ error: 직.role === 'assistant' ? '중개보조원은 매물 소개 링크를 만들 수 없습니다(공인중개사법 제18조의2)' : '대표님이 매물 노출을 꺼 두셨습니다', need: 'perm' }); }
  try {
    const x = await 내물건하나(agent, id);
    if (x.error) return res.status(502).json({ error: '물건을 불러오지 못했습니다' });
    if (!x.L) return res.status(404).json({ error: '내 장부에 없는 물건입니다' });
    if (x.L.status && x.L.status !== 'active') return res.status(409).json({ error: '거래가 끝났거나 보관 · 휴지통에 있는 물건은 소개 링크를 만들지 않습니다' });
    const 빠짐 = 노출기준(x.L).빠짐;
    if (빠짐.length) return res.status(409).json({ error: `명시사항을 먼저 채워 주세요 - ${빠짐.slice(0, 3).join(' · ')}${빠짐.length > 3 ? ` 외 ${빠짐.length - 3}가지` : ''}`, miss: 빠짐 });
    const s = await 설정읽기(agent);
    if (s.error) return res.status(502).json({ error: '설정을 불러오지 못했습니다' });
    const tok = 소개표(id, 소개번호(s.settings, id));
    return res.status(200).json({ ok: true, token: tok, until: +tok.split('.')[2] });
  } catch (e) { return res.status(502).json({ error: 'DB에 닿지 못했습니다' }); }
}
/* 링크 끊기 - 그 물건의 링크번호를 하나 올린다 */
async function shareCut(res, agent, b) {
  const id = String(b.id || '');
  if (!물건번호꼴.test(id)) return res.status(400).json({ error: '어느 물건인지 알 수 없습니다' });
  const x = await 내물건하나(agent, id).catch(() => ({ error: true }));
  if (x.error) return res.status(502).json({ error: '물건을 불러오지 못했습니다' });
  if (!x.L) return res.status(404).json({ error: '내 장부에 없는 물건입니다' });
  /* 끊은 날도 적어 둔다(lshareAt). 600건이 넘으면 끊은 지 8일이 지난 것만 버린다 - 그 물건의 옛 링크는 7일 기한으로 이미 닫혔다.
     날을 모르는 것 · 8일이 안 된 것은 버리지 않는다(버리면 번호가 0 으로 돌아가 끊었던 링크가 되살아난다 · 2026-11-26 코드리뷰) */
  const 오늘 = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10), 옛날 = new Date(Date.now() + 9 * 3600e3 - 8 * 864e5).toISOString().slice(0, 10);
  const z = await 설정고침(agent, s => { const m = { ...(s.lshare && typeof s.lshare === 'object' ? s.lshare : {}) }, 날 = { ...(s.lshareAt && typeof s.lshareAt === 'object' ? s.lshareAt : {}) };
    m[id] = 소개번호(s, id) + 1; 날[id] = 오늘;
    if (Object.keys(m).length > 600) for (const k of Object.keys(m)) { if (k !== id && 날[k] && 날[k] < 옛날) { delete m[k]; delete 날[k]; } }
    for (const k of Object.keys(날)) if (!(k in m)) delete 날[k];
    return { patch: { lshare: m, lshareAt: 날 } }; });
  if (!z.y) return 설정실패(res, z, '소개 링크');
  return res.status(200).json({ ok: true });
}
/* 공개 읽기 - 로그인 없이 표만으로. IP 마다 10분에 60번. 거래가 끝났거나 내려간 물건, 승인이 풀린 사무소의 링크는 닫힌다 */
export async function shareRead(req, res) {
  if (overLimit('lshare-r:' + ipOf(req), 60, 600e3)) return res.status(429).json({ error: '잠시 뒤 다시 열어 주세요' });
  const t = 소개표읽기(req.query && req.query.share);
  if (!t) return res.status(404).json({ error: '링크가 맞지 않거나 기한(7일)이 지났습니다 - 중개사무소에 다시 받아 주세요' });
  try {
    const lr = await fetch(sbUrl('bk_listing', `select=*&id=eq.${t.id}&limit=1`), { headers: sbHeaders() });
    const L = lr.ok ? (await lr.json())[0] : null;
    if (!L || (L.status && L.status !== 'active')) return res.status(404).json({ error: '거래가 끝났거나 내려간 매물입니다 - 중개사무소에 물어봐 주세요' });
    const ar = await fetch(sbUrl('bk_agent', `select=id,status,role,office,name,phone,addr,reg_no,settings&id=eq.${L.agent_id}&limit=1`), { headers: sbHeaders() });
    let a = ar.ok ? (await ar.json())[0] : null;
    if (a) { try { const { 응답풀기 } = await import('./_crypto.js'); a = 응답풀기([a])[0]; } catch {} }
    if (!a || a.status !== 'approved') return res.status(404).json({ error: '지금은 볼 수 없는 매물입니다' });
    if (소개번호(a.settings, t.id) !== t.n) return res.status(404).json({ error: '중개사무소가 이 링크를 끊었습니다 - 새 링크를 받아 주세요' });
    if (노출기준(L).빠짐.length) return res.status(404).json({ error: '지금은 볼 수 없는 매물입니다 - 중개사무소에 물어봐 주세요' });
    const row = 매물공개(L, a); delete row.pic0; delete row.lat; delete row.lng; delete row.changed; delete row.opened_at;
    const pics = (await 사진주소(사진들(L.pics)).catch(() => [])).filter(Boolean);
    const kc = String((a.settings || {}).kakaoCh || '').trim();
    return res.status(200).json({ ok: true, until: t.until, listing: row, pics,
      office: { name: a.office || '공인중개사사무소', rep: a.name || '', phone: a.phone || '', addr: a.addr || '', reg_no: a.reg_no || '',
        ...(/^https:\/\/pf\.kakao\.com\/_[A-Za-z0-9]{3,40}(\/chat)?$/.test(kc) ? { kakaoCh: kc } : {}) } });
  } catch (e) { return res.status(502).json({ error: '매물을 불러오지 못했습니다' }); }
}

/* 알림 설정 (2026-10-30 대표님 '카카오 알림설정') - bk_agent.settings.alert.
   settings 칸이 아직 없으면(0032 전) 기본값(모두 켬)을 보여 주고 저장은 막는다. 다른 설정 키는 건드리지 않고 alert 만 바꾼다 */
async function 설정읽기(agent) {
  const r = await fetch(sbUrl('bk_agent', `select=settings&id=eq.${agent.id}`), { headers: sbHeaders() });
  if (!r.ok) { const t = await r.text().catch(() => ''); return /settings/.test(t) ? { need: '0032', settings: {} } : { error: true }; }
  const s = ((await r.json().catch(() => []))[0] || {}).settings;
  return { settings: s && typeof s === 'object' && !Array.isArray(s) ? s : {} };
}
/* settings 고치기 (2026-11-05 리뷰) - settings 를 통째로 읽고 덮으므로, 다른 기기에서 같은 때 고치면 한쪽이 사라졌다.
   읽은 판(settings.rev)이 그대로일 때만 쓰고(rev 를 하나 올린다), 그 사이 바뀌었으면 다시 읽어 다시 고친다 - 3번까지.
   고침(settings) 은 { patch } 또는 { error, code } 를 돌려준다. 돌려주는 값: { x, y } 또는 { need } · { error } · { busy } · { failed } */
export async function 설정고침(agent, 고침) {
  for (let i = 0; i < 3; i++) {
    const x = await 설정읽기(agent);
    if (x.need) return { need: x.need };
    if (x.error) return { error: true };
    const y = 고침(x.settings);
    if (!y || y.error) return { x, y };
    const rev = Number.isInteger(x.settings.rev) && x.settings.rev > 0 ? x.settings.rev : 0;
    const 조건 = rev ? `settings->>rev=eq.${rev}` : 'or=(settings->>rev.is.null,settings->>rev.eq.0)';
    const r = await fetch(sbUrl('bk_agent', `id=eq.${agent.id}&${조건}&select=id`), {
      method: 'PATCH', headers: { ...sbHeaders(), Prefer: 'return=representation' },
      body: JSON.stringify({ settings: { ...x.settings, ...y.patch, rev: rev + 1 } }),
    });
    if (!r.ok) return { failed: true };
    if ((await r.json().catch(() => [])).length) return { x, y };
  }
  return { busy: true };
}
/* 설정고침 의 실패를 답으로 - 이름은 '알림 설정' · '문자 틀' 처럼 */
const 설정실패 = (res, z, 이름) => z.need ? res.status(503).json({ error: `${이름} 저장을 준비 중입니다 (0032 마이그레이션 필요)`, need: '0032' })
  : z.error ? res.status(502).json({ error: `${이름} - 불러오지 못했습니다` })
  : z.busy ? res.status(409).json({ error: '다른 기기에서 같은 때 고쳐 저장하지 못했습니다 - 다시 눌러 주세요' })
  : res.status(502).json({ error: '저장하지 못했습니다' });
/* 직원이 못 하는 일 - 서버가 막는다(화면은 고쳐 쓸 수 있다) */
export const 대표만 = w => /^staff/.test(String(w || '')) || ['office-addr', 'scope-save', 'contract-del', 'ics-reset', 'purge-due', 'purge'].includes(w);   /* contract-del = 영구 삭제(2026-11-10) · purge = 파기 관리(2026-11-30) */
/* 계약서 PDF 를 메일로 (2026-11-08) - 화면이 만든 PDF(base64)를 받아 Resend 로 붙여 보낸다. 서버에 남기지 않는다.
   받는 사람 5명까지 · 사무소마다 한 시간에 20통 · 파일 3MB 까지(본문 4.5MB 한도 안). 회신은 중개사 메일로 */
const 메일모양 = /^[^\s@<>,;:"'()\[\]\\]+@[^\s@<>,;:"'()\[\]\\]+\.[a-z]{2,}$/i;
async function contractMail(req, res, agent, user, b) {
  if (!process.env.RESEND_API_KEY) return res.status(503).json({ error: '메일 보내기는 준비 중입니다' });
  const 받는 = [...new Set((Array.isArray(b.to) ? b.to : []).map(x => String(x || '').trim().toLowerCase()).filter(Boolean))];
  if (!받는.length) return res.status(400).json({ error: '받는 메일 주소를 적어 주세요' });
  if (받는.length > 5) return res.status(400).json({ error: '한 번에 5명까지 보낼 수 있습니다' });
  const 틀린 = 받는.find(x => x.length > 120 || !메일모양.test(x));
  if (틀린) return res.status(400).json({ error: `메일 주소를 확인해 주세요 - ${틀린.slice(0, 60)}` });
  const pdf = String(b.pdf || '');
  if (!pdf || pdf.length > 4.2e6 || !/^[A-Za-z0-9+/]+=*$/.test(pdf)) return res.status(400).json({ error: '파일이 비었거나 너무 큽니다(3MB 까지)' });
  if (Buffer.from(pdf.slice(0, 12), 'base64').toString('latin1').slice(0, 5) !== '%PDF-') return res.status(400).json({ error: 'PDF 파일이 아닙니다' });
  /* 한도는 세기만 하고, 나갔거나 나갔을 수 있을 때만 늘린다 - 메일 서버가 거절한 것까지 세면 한 통도 안 갔는데 한도가 준다 (2026-11-10 리뷰) */
  if (overLimit('ctmail:' + agent.id, 20, 60 * 60e3, false)) return res.status(429).json({ error: '메일은 한 시간에 20통까지 보낼 수 있습니다 - 잠시 뒤 보내 주세요' });
  const 이름 = (String(b.name || '').replace(/[\u0000-\u001f\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120).replace(/\.pdf$/i, '') || '계약서') + '.pdf';
  const 제목 = 이름.replace(/\.pdf$/i, '').split('_')[0];
  const 사무소 = String(agent.office || '').trim() || '중개사무소';
  const 한마디 = String(b.msg || '').replace(/\r/g, '').trim().slice(0, 500);
  const 회신 = user && user.email && 메일모양.test(user.email) ? user.email : undefined;
  const r = await mailWithFile(req, { to: 받는, subject: `${사무소} - ${제목}`, replyTo: 회신,
    rows: [['보낸 곳', 사무소], ['서류', 제목], ...(한마디 ? [['전하는 말', 한마디]] : [])],
    note: `${사무소}에서 비버노크로 보낸 메일입니다. 서류는 첨부한 PDF(${이름})에 있습니다.` + (회신 ? ' 이 메일에 답장하면 사무소로 갑니다.' : ''),
    file: { name: 이름, b64: pdf } });
  if (r.ok || r.unsure) overLimit('ctmail:' + agent.id, 20, 60 * 60e3);
  if (!r.ok) return res.status(r.unsure ? 504 : 502).json({ error: r.error });
  return res.status(200).json({ ok: true, sent: 받는.length });
}
/* 요청 → 권한 (2026-11-10 직원 기능별 권한) */
export const 권한키 = w => { w = String(w || '');
  if (w === 'contract-seal') return 'ct_seal';
  if (w === 'contract-mail') return 'ct_mail';
  if (['contracts', 'contract', 'contract-fpics', 'forms', 'form-url', 'form-fq', 'phrases', 'sms', 'complex', 'alert-settings', 'ics-link', 'contract-ext', 'contract-ext-url'].includes(w)) return 'ct_view';
  if (/^(contract|form-)/.test(w) || ['phrases-save', 'sms-save', 'complex-save', 'alert-settings-save', 'end-style-save', 'kakao-ch-save'].includes(w)) return 'ct_edit';
  if (w === 'listing-memo' || w === 'listing-memo-save') return 'listing_memo';
  if (/^listing-/.test(w)) return 'listing';
  if (/^room/.test(w)) return 'room';
  return ''; };
export const 계약기능 = w => /^(contract|form)/.test(String(w || '')) || ['forms', 'phrases', 'phrases-save', 'sms', 'sms-save',
  'complex', 'complex-save', 'alert-settings', 'alert-settings-save', 'end-style-save', 'kakao-ch-save', 'ics-link', 'ics-reset'].includes(w);
const 가린번호 = p => { const n = String(p || '').replace(/\D/g, ''); return n.length >= 10 ? `${n.slice(0, 3)}-****-${n.slice(-4)}` : ''; };
async function readAlert(res, agent) {
  const x = await 설정읽기(agent);
  if (x.error) return res.status(502).json({ error: '알림 설정을 불러오지 못했습니다' });
  return res.status(200).json({ ok: true, alert: 알림설정(x.settings.alert), need: x.need || '',
    phone: 가린번호(agent.phone), kakaoReady: !!process.env.SOLAPI_TPL_SCHEDULE, end: x.settings.ctEnd === 'same' ? 'same' : 'prev', kakaoCh: 카톡채널(x.settings.kakaoCh) });
}
/* 손님 상담 카카오톡 채널 (2026-11-24 대표님 '채팅은 카카오채널을 활용해서 고객과 소통') - settings.kakaoCh. 사무소 대표만 바꾼다 */
export const 카톡채널 = u => { u = String(u || '').trim(); return /^https:\/\/pf\.kakao\.com\/_[A-Za-z0-9]{3,40}(\/chat)?$/.test(u) ? u : ''; };
/* ── 진행 기록 (2026-11-26 파트너 '1:1 제안은 수락하면 진행 · 매물매칭은 안내한 것 따로 · 진행 상황을 기록') ──
   settings.prog = { 'd:조건' | 'p:제안' | 'm:물건:조건' → { st, at, log:[{ at, st, note }] } }. 메모는 손님 이름이 들 수 있어 _crypto 표칸이 잠근다 */
export const 진행단계 = ['수락', '제안 보냄', '매칭됨', '안내함', '연결됨', '상담 · 방문', '계약', '성사', '불발'];
const 진행열쇠 = /^(d:[0-9a-f-]{36}|p:[0-9a-f-]{36}|m:[0-9a-f-]{36}:[0-9a-f-]{36})$/i;
async function readProg(res, agent) {
  const x = await 설정읽기(agent);
  if (x.error) return res.status(502).json({ error: '진행 기록을 불러오지 못했습니다' });
  return res.status(200).json({ ok: true, prog: x.settings.prog && typeof x.settings.prog === 'object' ? x.settings.prog : {}, need: x.need || '' });
}
async function saveProg(res, agent, b) {
  const key = String(b.key || '');
  if (!진행열쇠.test(key)) return res.status(400).json({ error: '어느 건인지 알 수 없습니다' });
  const st = String(b.st || ''), note = String(b.note || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 300);
  if (!b.del && !진행단계.includes(st)) return res.status(400).json({ error: '진행 단계가 맞지 않습니다' });
  if (/\d{6}\s*[-–]?\s*[1-8]\d{6}/.test(note)) return res.status(400).json({ error: '주민등록번호는 적지 않습니다' });
  const 지금 = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
  let 새 = null;
  const z = await 설정고침(agent, s => {
    const p = { ...(s.prog && typeof s.prog === 'object' ? s.prog : {}) };
    if (b.del) delete p[key];
    else { const 전 = p[key] || {}; 새 = p[key] = { st, at: 지금.slice(0, 10), log: [...(Array.isArray(전.log) ? 전.log : []), { at: 지금, st, ...(note ? { note } : {}) }].slice(-20) }; }
    const 키들 = Object.keys(p); if (키들.length > 400) for (const k of 키들.sort((a, c) => String((p[a] || {}).at).localeCompare(String((p[c] || {}).at))).slice(0, 키들.length - 400)) delete p[k];
    return { patch: { prog: p } };
  });
  if (!z.y) return 설정실패(res, z, '진행 기록');
  return res.status(200).json({ ok: true, key, item: 새 });
}
/* 매물매칭 - 내가 공개한 물건과 80점 이상 맞는 손님 조건(이름 · 연락처 없이 조건 요약만) */
async function readMatching(res, agent) {
  try {
    const lr = await fetch(sbUrl('bk_listing', `select=*&agent_id=eq.${agent.id}&vis=eq.open&status=eq.active&limit=200`), { headers: sbHeaders() });
    if (!lr.ok) return res.status(200).json({ ok: true, rows: [] });
    const 물건들 = await lr.json();
    if (!물건들.length) return res.status(200).json({ ok: true, rows: [], none: 'listing' });
    const kinds = [...new Set(물건들.map(L => L.kind).filter(Boolean))];
    const dr = await fetch(sbUrl('bk_demand', `select=*&kind=in.(${kinds.join(',')})&order=created_at.desc&limit=1000`), { headers: sbHeaders() });
    if (!dr.ok) return res.status(502).json({ error: '손님 조건을 불러오지 못했습니다' });   /* 조용히 빈 목록으로 보이지 않게(11-26 점검) */
    const 조건들 = (await dr.json()).filter(d => (!d.status || d.status === 'active') && !(d.expires_at && Date.parse(d.expires_at) < Date.now()));
    const rows = [];
    for (const L of 물건들) for (const d of 조건들) { if (d.kind !== L.kind) continue; const s = 일치율(d, L);
      if (s && s.점 >= 일치기준) rows.push({ listing: { id: L.id, name: L.name || '', dong: L.dong || '', deal: L.deal || '', dep: +L.dep || 0, rent: +L.rent || 0 },
        demand: { id: d.id, kind: d.kind, deal: d.deal || '', dongs: (d.dongs || []).join(' · '), dep: +d.dep || 0, rent: +d.rent || 0, at: String(d.created_at || '').slice(0, 10) }, score: s.점 }); }
    rows.sort((a, c) => c.score - a.score);
    return res.status(200).json({ ok: true, rows: rows.slice(0, 200) });
  } catch (e) { return res.status(502).json({ error: '매칭을 불러오지 못했습니다' }); }
}
async function saveKakaoCh(res, agent, b) {
  if (agent.staff) return res.status(403).json({ error: '카카오톡 채널 주소는 사무소 대표만 바꿉니다' });
  const u = String(b.url || '').trim(), kakaoCh = 카톡채널(u);
  if (u && !kakaoCh) return res.status(400).json({ error: '카카오톡 채널 주소는 https://pf.kakao.com/_ 로 시작합니다' });
  const z = await 설정고침(agent, () => ({ patch: { kakaoCh } }));
  if (!z.y) return 설정실패(res, z, '카카오톡 채널');
  return res.status(200).json({ ok: true, kakaoCh });
}
/* 임대차 종료일 표기(파트너 리뷰 '사무소 설정') - 시작 전날(prev) · 시작과 같은 날(same). settings.ctEnd */
async function saveEndStyle(res, agent, b) {
  const ctEnd = b.end === 'same' ? 'same' : 'prev';
  const z = await 설정고침(agent, () => ({ patch: { ctEnd } }));
  if (!z.y) return 설정실패(res, z, '설정');
  return res.status(200).json({ ok: true, end: ctEnd });
}
async function saveAlert(res, agent, b) {
  const alert = 알림설정(b.alert);
  const 저장 = alert.duty.insTo || alert.duty.eduAt ? alert : { ...alert, duty: undefined };
  const z = await 설정고침(agent, s => ({ patch: { alert: agent.staff ? { ...저장, duty: (s.alert || {}).duty } : 저장 } }));   /* 직원은 사무소 의무 기한을 바꾸지 못한다(2026-11-23 코드리뷰) */
  if (!z.y) return 설정실패(res, z, '알림 설정');
  return res.status(200).json({ ok: true, alert });
}

/* 내 특약 문구함 (2026-10-30 대표님) - bk_agent.settings.phrases. 계약서 도구라 공인중개사만.
   넣기·고치기·지우기는 하나씩 받아 서버가 지금 목록에 반영한다 - 목록을 통째로 덮으면 다른 기기에서 넣은 것이 사라진다 */
async function readPhrases(res, agent) {
  if (agent.role !== 'agent') return res.status(403).json({ error: '공인중개사만 쓸 수 있습니다' });
  const x = await 설정읽기(agent);
  if (x.error) return res.status(502).json({ error: '내 특약을 불러오지 못했습니다' });
  return res.status(200).json({ ok: true, phrases: 특약문구들(x.settings.phrases), need: x.need || '' });
}
async function savePhrases(res, agent, b) {
  if (agent.role !== 'agent') return res.status(403).json({ error: '공인중개사만 쓸 수 있습니다' });
  const z = await 설정고침(agent, s => { const y = 특약문구고침(s.phrases, b); return y.error ? { ...y, now: 특약문구들(s.phrases) } : { ...y, patch: { phrases: y.list } }; });
  if (!z.y) return 설정실패(res, z, '내 특약');
  if (z.y.error) return res.status(z.y.code || 400).json({ error: z.y.error, phrases: z.y.now });
  return res.status(200).json({ ok: true, phrases: z.y.list, id: z.y.id || '' });
}

/* 계약체결 문자 (2026-11-05 파트너 리뷰) - 문자 틀과 보낸 기록. 계약서 도구라 공인중개사만 */
async function readSms(res, agent) {
  if (agent.role !== 'agent') return res.status(403).json({ error: '공인중개사만 쓸 수 있습니다' });
  const x = await 설정읽기(agent);
  if (x.error) return res.status(502).json({ error: '문자 틀을 불러오지 못했습니다' });
  return res.status(200).json({ ok: true, tpls: 문자틀들(x.settings.smsTpl), log: 문자기록들(x.settings.smsLog), need: x.need || '' });
}
async function saveSms(res, agent, b) {
  if (agent.role !== 'agent') return res.status(403).json({ error: '공인중개사만 쓸 수 있습니다' });
  const z = await 설정고침(agent, s => { const y = 문자고침(s, b);
    return y.error ? { ...y, tpls: 문자틀들(s.smsTpl), log: 문자기록들(s.smsLog) } : { ...y, patch: { smsTpl: y.tpls, smsLog: y.log } }; });
  if (!z.y) return 설정실패(res, z, '문자 틀');
  if (z.y.error) return res.status(z.y.code || 400).json({ error: z.y.error, tpls: z.y.tpls, log: z.y.log });
  return res.status(200).json({ ok: true, tpls: z.y.tpls, log: z.y.log });
}

/* 자주 쓰는 단지 (2026-11-05 파트너 리뷰) - 확인·설명서 단지 값. 공인중개사만 */
async function readComplex(res, agent) {
  if (agent.role !== 'agent') return res.status(403).json({ error: '공인중개사만 쓸 수 있습니다' });
  const x = await 설정읽기(agent);
  if (x.error) return res.status(502).json({ error: '단지를 불러오지 못했습니다' });
  return res.status(200).json({ ok: true, list: 단지들(x.settings.complexes), need: x.need || '' });
}
async function saveComplex(res, agent, b) {
  if (agent.role !== 'agent') return res.status(403).json({ error: '공인중개사만 쓸 수 있습니다' });
  const z = await 설정고침(agent, s => { const y = 단지고침(s.complexes, b); return y.error ? { ...y, now: 단지들(s.complexes) } : { ...y, patch: { complexes: y.list } }; });
  if (!z.y) return 설정실패(res, z, '단지');
  if (z.y.error) return res.status(z.y.code || 400).json({ error: z.y.error, list: z.y.now });
  return res.status(200).json({ ok: true, list: z.y.list });
}

/* 현장 체크리스트 - 우리 사무소 추가 항목 (2026-11-12 파트너 기획 D5-2) - settings.fieldq [{ i, q, o:[선택지] }].
   확인·설명서에는 들어가지 않고 체크리스트 출력물에만. 20개까지, 질문 40자 · 선택지 2~6개 · 12자 */
export function 현장항목들(x) {
  const out = [], 본 = new Set();
  for (const v of Array.isArray(x) ? x : []) {
    if (!v || !/^[a-z0-9]{6,12}$/.test(String(v.i)) || 본.has(v.i)) continue;
    const q = String(v.q || '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, 40);
    const o = [...new Set((Array.isArray(v.o) ? v.o : []).map(s => String(s || '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, 12)).filter(Boolean))].slice(0, 6);
    if (!q || o.length < 2) continue;
    본.add(v.i); out.push({ i: v.i, q, o });
    if (out.length >= 20) break;
  }
  return out;
}
async function readFieldQ(res, agent) {
  if (agent.role !== 'agent') return res.status(403).json({ error: '공인중개사만 쓸 수 있습니다' });
  const x = await 설정읽기(agent);
  if (x.error) return res.status(502).json({ error: '추가 항목을 불러오지 못했습니다' });
  return res.status(200).json({ ok: true, list: 현장항목들(x.settings.fieldq), need: x.need || '' });
}
async function saveFieldQ(res, agent, b) {
  if (agent.role !== 'agent') return res.status(403).json({ error: '공인중개사만 쓸 수 있습니다' });
  const z = await 설정고침(agent, s => { const L = 현장항목들(s.fieldq);
    if (b.op === 'del') { const 뒤 = L.filter(v => v.i !== String(b.i || '')); return { list: 뒤, patch: { fieldq: 뒤 } }; }
    const 새 = 현장항목들([{ i: crypto.randomBytes(4).toString('hex'), q: b.q, o: b.o }])[0];
    if (!새) return { error: '질문과 선택지 두 개 이상을 적어 주세요', code: 400, now: L };
    if (L.length >= 20) return { error: '추가 항목은 20개까지 둡니다', code: 400, now: L };
    return { list: [...L, 새], patch: { fieldq: [...L, 새] } }; });
  if (!z.y) return 설정실패(res, z, '추가 항목');
  if (z.y.error) return res.status(z.y.code || 400).json({ error: z.y.error, list: z.y.now });
  return res.status(200).json({ ok: true, list: z.y.list });
}

/* 우리 사무소 서식 (2026-11-06) - 파일은 저장소 bk-forms, 목록은 settings.forms. 공인중개사만 */
async function readForms(res, agent) {
  if (agent.role !== 'agent') return res.status(403).json({ error: '공인중개사만 쓸 수 있습니다' });
  const x = await 설정읽기(agent);
  if (x.error) return res.status(502).json({ error: '서식을 불러오지 못했습니다' });
  return res.status(200).json({ ok: true, list: 서식들(x.settings.forms), need: x.need || '' });
}
async function upForm(res, agent, b) {
  if (agent.role !== 'agent') return res.status(403).json({ error: '공인중개사만 쓸 수 있습니다' });
  const c = 서식확인(b);
  if (c.error) return res.status(400).json({ error: c.error });
  const 지금 = await 설정읽기(agent);
  if (지금.error) return res.status(502).json({ error: '서식을 불러오지 못했습니다' });
  if (서식들(지금.settings.forms).length >= 서식최대) return res.status(400).json({ error: `서식은 ${서식최대}개까지 둡니다 - 안 쓰는 서식을 지운 뒤 올려 주세요` });
  const u = await 서식올리기(agent.id, c.ext, c.buf);
  if (u.need) return res.status(503).json({ error: '서식 올리기를 준비 중입니다 - 곧 열립니다', need: 'forms' });
  if (!u.id) return res.status(502).json({ error: u.error || '파일을 올리지 못했습니다' });
  const at = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 19);
  const 새 = { id: u.id, name: c.name, ext: c.ext, size: c.buf.length, at };
  const z = await 설정고침(agent, s => { const L = 서식들(s.forms);
    return L.length >= 서식최대 ? { error: `서식은 ${서식최대}개까지 둡니다`, code: 400 } : { list: [새, ...L], patch: { forms: [새, ...L] } }; });
  if (!z.y || z.y.error) { await 서식지우기(agent.id, 새).catch(() => {}); return z.y && z.y.error ? res.status(400).json({ error: z.y.error }) : 설정실패(res, z, '서식'); }
  return res.status(200).json({ ok: true, list: z.y.list });
}
async function formUrl(res, agent, b) {
  if (agent.role !== 'agent') return res.status(403).json({ error: '공인중개사만 쓸 수 있습니다' });
  const x = await 설정읽기(agent);
  if (x.error) return res.status(502).json({ error: '서식을 불러오지 못했습니다 - 잠시 뒤 다시 눌러 주세요' });
  const f = 서식들(x.settings.forms).find(v => v.id === String(b.id || ''));
  if (!f) return res.status(404).json({ error: '지워졌거나 없는 서식입니다' });
  const u = await 서식주소(agent.id, f);
  if (!u.url) return res.status(u.need ? 503 : 502).json({ error: u.need ? '서식 올리기를 준비 중입니다' : u.error, need: u.need || '' });
  return res.status(200).json({ ok: true, url: u.url });
}
async function delForm(res, agent, b) {
  if (agent.role !== 'agent') return res.status(403).json({ error: '공인중개사만 쓸 수 있습니다' });
  let 지운 = null;
  const z = await 설정고침(agent, s => { const L = 서식들(s.forms); 지운 = L.find(v => v.id === String(b.id || '')) || null;
    return { list: L.filter(v => v !== 지운), patch: { forms: L.filter(v => v !== 지운) } }; });
  if (!z.y) return 설정실패(res, z, '서식');
  const 지운수 = 지운 ? await 서식지우기(agent.id, 지운).catch(() => 0) : 0;
  return res.status(200).json({ ok: true, list: z.y.list, removed: 지운수 });
}

/* 직원 명단 - 대표만 (2026-11-06). 초대하면 그 메일로 안내를 보낸다 */
async function readStaff(res, agent) {
  const x = await 설정읽기(agent);
  if (x.error) return res.status(502).json({ error: '직원 명단을 불러오지 못했습니다' });
  return res.status(200).json({ ok: true, list: 직원들(x.settings.staff), log: 직원이력(x.settings.staff_log).reverse(), ...(x.need ? { need: x.need } : {}) });
}
/* 직원 자격증 (2026-11-12) - 직원은 자기 것만 올리고 보며, 대표는 명단의 누구 것이든 본다. 확인 표시는 staff-save op:'cert-ok'(대표만) */
async function certMe(res, agent) {
  if (!agent.staff) return res.status(400).json({ error: '직원 계정에서만 씁니다' });
  const x = await 설정읽기(agent); if (x.error) return res.status(502).json({ error: '불러오지 못했습니다' });
  const s = 직원들(x.settings.staff).find(v => v.i === agent.staff.i) || {};
  return res.status(200).json({ ok: true, cert: s.cert || null, certOk: s.certOk || '' });
}
async function certUp(res, agent, b) {
  if (!agent.staff) return res.status(400).json({ error: '직원 계정에서만 씁니다' });
  if (overLimit('cert:' + agent.id + ':' + agent.staff.i, 10, 36e5)) return res.status(429).json({ error: '잠시 뒤 다시 올려 주세요' });
  let buf; try { buf = Buffer.from(String(b.data || '').replace(/^data:[^,]*,/, ''), 'base64'); } catch { buf = null; }
  const ext = 자격증형식(buf);
  if (!ext) return res.status(400).json({ error: 'JPG · PNG · PDF 파일만 올릴 수 있습니다' });
  if (buf.length > 자격증크기) return res.status(413).json({ error: '파일이 2MB 를 넘습니다 - 사진으로 다시 찍어 올려 주세요' });
  const u = await 버킷올리기(파일버킷, 자격증경로(agent.id, agent.staff.i, ext), ext, buf, fetch, true);
  if (!u.ok) return res.status(u.need ? 503 : 502).json({ error: u.need ? '파일 저장소를 준비 중입니다' : u.error, need: u.need });
  const at = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 19);
  const z = await 설정고침(agent, s => { const L = 직원들(s.staff);
    if (!L.some(v => v.i === agent.staff.i)) return { error: '명단에서 빠진 계정입니다', code: 403 };
    const 뒤 = L.map(v => v.i === agent.staff.i ? (({ certOk, ...y }) => ({ ...y, cert: { ext, at } }))(v) : v);
    const 이력 = 직원이력(s.staff_log); 이력.push({ at, who: agent.staff.name || agent.staff.email, what: '자격증 올림' });
    return { list: 뒤, patch: { staff: 뒤, staff_log: 이력.slice(-50) } }; });
  if (!z.y) return 설정실패(res, z, '자격증');
  if (z.y.error) return res.status(z.y.code || 400).json({ error: z.y.error });
  /* 저장이 끝난 뒤에만 다른 확장자의 옛 파일을 지운다 - 중간에 실패해도 기록과 파일이 어긋나지 않게 */
  await 버킷지우기(파일버킷, ['jpg', 'png', 'pdf'].filter(e => e !== ext).map(e => 자격증경로(agent.id, agent.staff.i, e))).catch(() => 0);
  return res.status(200).json({ ok: true, cert: { ext, at }, certOk: '' });
}
async function certUrl(res, agent, b) {
  const i = agent.staff ? agent.staff.i : String(b.i || '');
  if (!agent.staff && agent.role !== 'agent') return res.status(403).json({ error: '볼 수 없습니다' });
  const x = await 설정읽기(agent); if (x.error) return res.status(502).json({ error: '불러오지 못했습니다' });
  const s = 직원들(x.settings.staff).find(v => v.i === i);
  if (!s || !s.cert) return res.status(404).json({ error: '올린 자격증이 없습니다' });
  const u = await 버킷주소(파일버킷, 자격증경로(agent.id, i, s.cert.ext), `자격증.${s.cert.ext}`, s.cert.ext);
  if (!u.url) return res.status(u.need ? 503 : 502).json({ error: u.error || '파일 저장소를 준비 중입니다' });
  return res.status(200).json({ ok: true, url: u.url });
}
async function saveStaff(req, res, agent, user, b) {
  if (agent.role !== 'agent') return res.status(403).json({ error: '공인중개사 사무소만 직원을 둘 수 있습니다' });
  if (b.op === 'add') {
    /* 초대 메일이 아무 주소로나 쏟아지지 않게 - 사무소당 하루 30통 */
    if (overLimit('staff:' + agent.id, 30, 864e5)) return res.status(429).json({ error: '오늘은 더 초대할 수 없습니다 - 내일 다시 해 주세요' });
    if (await 다른사무소직원(b.email, agent.id).catch(() => false)) return res.status(409).json({ error: '다른 사무소 직원으로 이미 초대된 메일입니다 - 그 사무소에서 먼저 빼야 합니다' });
  }
  const z = await 설정고침(agent, s => { const 앞 = 직원들(s.staff), y = 직원고침(s.staff, b, user && user.email);
    if (y.error) return { ...y, now: 앞 };
    const 줄 = 이력한줄(앞, y, b), 이력 = 직원이력(s.staff_log);
    if (줄) 이력.push({ at: new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 19), ...줄 });
    return { ...y, log: 이력, patch: { staff: y.list, ...(줄 ? { staff_log: 이력.slice(-50) } : {}) } }; });
  if (!z.y) return 설정실패(res, z, '직원 명단');
  if (z.y.error) return res.status(z.y.code || 400).json({ error: z.y.error, list: z.y.now });
  /* 명단에서 뺀 직원의 자격증 파일은 바로 지운다(처리방침 - 명단에서 빠지면 파기) */
  if (b.op === 'del' && /^[0-9a-f]{10}$/.test(String(b.i || ''))) await 버킷지우기(파일버킷, ['jpg', 'png', 'pdf'].map(e => 자격증경로(agent.id, String(b.i), e))).catch(() => 0);
  let mailed = false;
  if (b.op === 'add' && z.y.added) {
    const 새 = z.y.added;
    const m = await notify(req, { to: 새.email, subject: `${agent.office || '중개사무소'}에서 비버노크로 초대했습니다`,
      rows: [['사무소', agent.office || '-'], ['역할', 직원역할[새.role]], ['로그인할 메일', 새.email]],
      link: '/#/partner/home', cta: '비버노크에 로그인',
      note: '이 메일 주소로 로그인(구글 · 카카오 · 메일)하면 사무소 화면이 열립니다. 모르는 사무소라면 이 메일은 지우셔도 됩니다.' });
    mailed = !!(m && m.ok);
  }
  return res.status(200).json({ ok: true, list: z.y.list, mailed, log: 직원이력(z.y.log).reverse() });
}

async function saveOfficeAddr(res, agent, b) {
  const addr = String(b.addr || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!/\d/.test(addr)) return res.status(400).json({ error: '도로명 찾기로 주소를 골라 주세요' });
  const r = await fetch(sbUrl('bk_agent', 'id=eq.' + agent.id), {
    method: 'PATCH', headers: { ...sbHeaders(), Prefer: 'return=minimal' }, body: JSON.stringify({ addr }),
  });
  if (!r.ok) return res.status(502).json({ error: '저장하지 못했습니다' });
  return res.status(200).json({ ok: true, addr });
}

/* ── 다른 사무소가 쓴 계약서 (2026-11-10 파트너 기획 · api/_ext.js) - settings.ext, 파일은 bk-files 버킷 ── */
const 외부준비중 = res => res.status(503).json({ error: '다른 사무소 계약서 올리기를 준비 중입니다 - 곧 열립니다', need: 'files' });
async function readExt(res, agent) {
  const x = await 설정읽기(agent);
  if (x.error) return res.status(502).json({ error: '목록을 불러오지 못했습니다' });
  let list = 외부들(x.settings.ext);
  /* 공유 코드로 이어진 계약은 상대 계약의 날짜 · 금액을 따라간다 - 바뀌었으면 저장해 일정 · 알림에도 반영하고, 확인하지 않은 변경은 chg 로 */
  const 코드들 = list.filter(e => e.link).map(e => e.link);
  if (코드들.length) {
    const 맵 = await 공유찾기(코드들).catch(() => null);
    if (맵) { const m = 공유합치기(list, 맵);
      if (m.changed) await 설정고침(agent, s => { const L = 공유합치기(외부들(s.ext), 맵).stored; return { list: L, patch: { ext: L } }; }).catch(() => {});
      list = m.view; }
  }
  return res.status(200).json({ ok: true, list, need: x.need || '' });
}
/* 상대가 바꾼 날짜 · 금액을 확인했다고 표시 - 그때의 값이 내 기준이 된다(주황이 꺼진다) */
async function ackExt(res, agent, b) {
  const id = String(b.id || '');
  const x = await 설정읽기(agent);
  if (x.error) return res.status(502).json({ error: '목록을 불러오지 못했습니다' });
  const e = 외부들(x.settings.ext).find(v => v.id === id);
  if (!e || !e.link) return res.status(404).json({ error: '공유 중인 계약서가 아닙니다' });
  const 맵 = await 공유찾기([e.link]);
  const s = 맵 && 맵[e.link];
  if (!s) return res.status(404).json({ error: '상대 사무소가 공유를 끝냈습니다' });
  const z = await 설정고침(agent, set => { const L = 외부들(set.ext).map(v => { if (v.id !== id) return v; const { chg, ...남 } = v; void chg;
    return { ...남, price: s.price, cd: s.cd, md: s.md, bd: s.bd, ack: { price: s.price, cd: s.cd, md: s.md, bd: s.bd } }; });
    return { list: L, patch: { ext: L } }; });
  if (!z.y) return 설정실패(res, z, '계약서');
  return res.status(200).json({ ok: true, list: 공유합치기(z.y.list, 맵).view });
}
async function saveExt(res, agent, b) {
  const 입력 = b.item && typeof b.item === 'object' ? b.item : {};
  /* 상대 사무소 공유 코드를 넣었으면 그 계약의 날짜 · 금액을 받아 온다(2026-11-17) */
  const 링크 = String(입력.link || '').toUpperCase().replace(/[\s-]/g, '');
  let 공유값 = null;
  if (링크) { if (!공유코드꼴.test(링크)) return res.status(400).json({ error: '공유 코드는 영문 · 숫자 8자리입니다' });
    const 맵 = await 공유찾기([링크]); if (!맵) return res.status(502).json({ error: '코드를 확인하지 못했습니다 - 잠시 뒤 다시 해 주세요' });
    공유값 = 맵[링크]; if (!공유값) return res.status(404).json({ error: '코드를 찾지 못했습니다 - 상대 사무소가 공유를 껐거나 코드가 다릅니다' });
    if (공유값.agent_id === agent.id) return res.status(400).json({ error: '우리 사무소 계약서의 코드입니다' }); }
  const id = /^[0-9a-f]{12}$/.test(String(입력.id || '')) ? String(입력.id) : crypto.randomBytes(6).toString('hex');
  let 새파일 = null;
  if (b.data) {
    if (overLimit('extup:' + agent.id, 30, 600e3)) return res.status(429).json({ error: '잠시 뒤 다시 올려 주세요' });
    const c = 서식확인(b);
    if (c.error) return res.status(400).json({ error: c.error });
    const f = { id: crypto.randomBytes(6).toString('hex'), ext: c.ext, size: c.buf.length, name: c.name };
    const u = await 버킷올리기(파일버킷, 외부경로(agent.id, f), c.ext, c.buf);
    if (u.need) return 외부준비중(res);
    if (!u.ok) return res.status(502).json({ error: u.error || '파일을 올리지 못했습니다' });
    새파일 = f;
  }
  const at = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 19);
  let 옛파일 = null;
  const z = await 설정고침(agent, s => {
    const L = 외부들(s.ext), 옛 = L.find(e => e.id === id);
    if (!옛 && L.length >= 외부최대) return { error: `다른 사무소 계약서는 ${외부최대}건까지 둡니다 - 끝난 건을 지운 뒤 올려 주세요`, code: 400 };
    const v = 외부하나({ ...입력, id, file: 새파일 || (옛 && 옛.file) || null, at: (옛 && 옛.at) || at });
    if (!v) return { error: '소재지(이름)를 적어 주세요', code: 400 };
    if (옛) { const 바뀜 = new Set(옛.chg || []); for (const k of ['cd', 'md', 'bd']) if (옛[k] && v[k] && 옛[k] !== v[k]) 바뀜.add(k); if (바뀜.size) v.chg = [...바뀜]; else delete v.chg; }
    else delete v.chg;
    if (공유값) { Object.assign(v, { link: 링크, price: 공유값.price, cd: 공유값.cd, md: 공유값.md, bd: 공유값.bd, ack: { price: 공유값.price, cd: 공유값.cd, md: 공유값.md, bd: 공유값.bd } }); delete v.chg; }
    else if (옛 && 옛.link) { v.link = 옛.link; v.ack = 옛.ack || {}; }
    옛파일 = 새파일 && 옛 && 옛.file ? 옛.file : null;
    const 목록 = 옛 ? L.map(e => e.id === id ? v : e) : [v, ...L];
    return { list: 목록, item: v, patch: { ext: 목록 } };
  });
  if (!z.y || z.y.error) {
    if (새파일) await 버킷지우기(파일버킷, [외부경로(agent.id, 새파일)]).catch(() => {});
    return z.y && z.y.error ? res.status(z.y.code || 400).json({ error: z.y.error }) : 설정실패(res, z, '계약서');
  }
  if (옛파일) await 버킷지우기(파일버킷, [외부경로(agent.id, 옛파일)]).catch(() => {});
  return res.status(200).json({ ok: true, list: z.y.list, item: z.y.item });
}
async function delExt(res, agent, b) {
  let 지운 = null;
  const z = await 설정고침(agent, s => { const L = 외부들(s.ext); 지운 = L.find(e => e.id === String(b.id || '')) || null;
    return { list: L.filter(e => e !== 지운), patch: { ext: L.filter(e => e !== 지운) } }; });
  if (!z.y) return 설정실패(res, z, '계약서');
  if (지운 && 지운.file) await 버킷지우기(파일버킷, [외부경로(agent.id, 지운.file)]).catch(() => {});
  return res.status(200).json({ ok: true, list: z.y.list });
}
async function extUrl(res, agent, b) {
  const x = await 설정읽기(agent);
  if (x.error) return res.status(502).json({ error: '목록을 불러오지 못했습니다 - 잠시 뒤 다시 눌러 주세요' });
  const e = 외부들(x.settings.ext).find(v => v.id === String(b.id || ''));
  if (!e || !e.file) return res.status(404).json({ error: '지워졌거나 파일이 없는 계약서입니다' });
  const u = await 버킷주소(파일버킷, 외부경로(agent.id, e.file), `${e.file.name}.${e.file.ext}`, e.file.ext);
  if (!u.url) return u.need ? 외부준비중(res) : res.status(502).json({ error: u.error });
  return res.status(200).json({ ok: true, url: u.url, ext: e.file.ext });
}
/* ── 일정 달력 구독 주소 (2026-11-10 · api/_contract.js icsFeed) - 사무소 하나에 주소 하나. 바꾸기는 대표만 ── */
const 달력주소 = (req, agentId, n) => `${String((req.headers && req.headers['x-forwarded-proto']) || 'https').split(',')[0]}://${(req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || 'beaverknock.co.kr'}/api/feed?ics=${달력표(agentId, n)}`;
async function icsLink(req, res, agent, 바꾸기) {
  if (!바꾸기) {
    const x = await 설정읽기(agent);
    if (x.error) return res.status(502).json({ error: '구독 주소를 만들지 못했습니다' });
    const n = Number.isInteger(x.settings.icsN) ? x.settings.icsN : 0;
    return res.status(200).json({ ok: true, url: 달력주소(req, agent.id, n) });
  }
  const z = await 설정고침(agent, s => { const n = (Number.isInteger(s.icsN) ? s.icsN : 0) + 1; return { n, patch: { icsN: n } }; });
  if (!z.y) return 설정실패(res, z, '구독 주소');
  return res.status(200).json({ ok: true, url: 달력주소(req, agent.id, z.y.n) });
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  /* 매일 아침 신고 기한 알림(Vercel 예약 실행). CRON_SECRET 으로만 열린다 - api/_contract.js */
  if (req.method === 'GET' && req.query && req.query.cron === 'report-due') {
    if (!process.env.BK_URL || !process.env.BK_SECRET_KEY) return res.status(503).json({ error: '서버에 환경변수가 설정되지 않았습니다' });
    /* 계약 일정 알림을 먼저 돌린다(12-03 코드리뷰) - 뒤에 얹은 두 작업이 함수 시간(60초)을 다 쓰면 핵심 알림이 통째로 빠졌다.
       응답은 담아 두었다가 끝에 보낸다. 얹은 작업은 시작부터 50초까지만 하고 멈춘다 */
    const 시작 = Date.now(), 담기 = { code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, setHeader() { return this; } };
    await reportDueCron(req, 담기);
    { const secret = process.env.CRON_SECRET;
      if (secret && sameSecret(req.headers.authorization, `Bearer ${secret}`)) {
        const 마감 = 시작 + 50e3;
        /* 조건 만료 7일 전 안내 (2026-12-01) - 같은 아침 실행에 얹는다(예약 실행 수를 늘리지 않게) */
        await (await import('./_sys.js')).조건만료안내(req, Date.now(), fetch, 마감).catch(() => {});
        /* 오래 쓰지 않은 손님 계정 정리 (2026-12-01) - 1년 미이용 → 메일 안내 → 30일 뒤 삭제. api/_dormant.js */
        await (await import('./_dormant.js')).휴면정리(req, Date.now(), fetch, 마감).catch(() => {});
      } }
    return res.status(담기.code).json(담기.body);
  }
  /* 아침 자동 점검 (2026-11-22) - Vercel 예약 실행. CRON_SECRET 으로만. 결과는 시스템 기록 · 운영 메일 */
  if (req.method === 'GET' && req.query && req.query.cron === 'health') {
    const secret = process.env.CRON_SECRET;
    if (!secret || !sameSecret(req.headers.authorization, `Bearer ${secret}`)) return res.status(401).json({ error: '예약 실행만 부를 수 있습니다' });
    const S = await import('./_sys.js');
    const 사이트 = String(process.env.ALERT_SITE || 'https://beaverknock.co.kr').replace(/\/+$/, '');
    const r = await S.점검(사이트);
    await S.기록('health', { level: r.급함 ? 'error' : 'info', msg: r.급함 ? `점검 이상 ${r.결과.filter(x => x.급).map(x => x.이름).join(' · ')}` : '점검 정상', detail: { 결과: r.결과, 셈: r.셈, 많은오류: r.많은오류 } });
    /* 아침 점검 메일은 보내지 않는다 (2026-12-06 한실장님 '메일로 아침 점검 보고 보낼 필요 없어 · 슬랙으로만') - 결과는 시스템 기록과 Slack 어제 요약(확인할 것)에만 */
    /* 아침 보고를 Slack 에 (2026-12-03 · 12-07 한실장님 '매일 오전 9시 프로젝트 매니저가') - 열쇠(SLACK_BOT_TOKEN, AI.프로젝트 매니저 봇)가 있을 때만, 하루 한 번. api/_slackday.js */
    await (await import('./_slackday.js')).슬랙요약(r).catch(() => {});
    return res.status(200).json({ ok: true, 급함: r.급함 });
  }
  /* 임시 백업 (2026-11-23) - 매일 새벽 3시(한국). CRON_SECRET 으로만. api/_sys.js 임시백업 */
  if (req.method === 'GET' && req.query && req.query.cron === 'backup') {
    const secret = process.env.CRON_SECRET;
    if (!secret || !sameSecret(req.headers.authorization, `Bearer ${secret}`)) return res.status(401).json({ error: '예약 실행만 부를 수 있습니다' });
    const r = await (await import('./_sys.js')).임시백업();
    return res.status(200).json({ ok: !r.빠짐.length, 날: r.날, 표: r.표, 빠짐: r.빠짐, 지움: r.지움 });
  }
  /* 화면 오류 받기 (2026-11-22) - 로그인 없이도(손님 화면 오류도). IP 마다 10분에 30번 · 글 길이 제한 · 전화번호 · 메일은 가림 */
  if (req.method === 'POST' && req.query && req.query.err) {
    if (!process.env.BK_URL || !process.env.BK_SECRET_KEY) return res.status(204).end();
    if (overLimit('cerr:' + String((req.headers && (req.headers['x-forwarded-for'] || '')) || '').split(',')[0].trim(), 30, 600e3)) return res.status(204).end();
    let e = req.body; if (typeof e === 'string') { try { e = JSON.parse(e); } catch { e = {}; } }
    e = e && typeof e === 'object' ? e : {};
    const S = await import('./_sys.js');
    if (await S.오늘오류많음()) return res.status(204).end();
    /* 글 칸은 모두 번호 · 메일을 가린다. 주소는 # 뒤(링크 표)를 자른다(2026-11-23 코드리뷰) */
    const 글 = (v, n) => S.글가림(String(v ?? '').replace(/[\u0000-\u001f]/g, ' ')).slice(0, n);
    const 표뺌 = v => String(v || '').replace(/[?#].*$/, '');
    await S.기록('client-error', { level: 'error', msg: 글(e.msg, 200),
      detail: { src: 글(표뺌(e.src).replace(/^https?:\/\/[^/]+/, ''), 120), line: +e.line || 0, col: +e.col || 0, route: 글(String(e.route || '').replace(/\/(G1|D2|R\d|[A-Za-z0-9_-]{20,})\..*$/, '/…'), 60), v: 글(e.v, 20), ua: 글(req.headers && req.headers['user-agent'], 160), stack: 글(String(e.stack || '').replace(/https?:\/\/[^\s)]*#[^\s)]*/g, m => 표뺌(m)), 500) } });
    return res.status(204).end();
  }
  /* 확정 전 초안 보기(로그인 없이 서명된 표로) - api/_contract.js draftRead */
  if (req.method === 'GET' && req.query && req.query.draft) {
    if (!process.env.BK_URL || !process.env.BK_SECRET_KEY) return res.status(503).json({ error: '서버에 환경변수가 설정되지 않았습니다' });
    return draftRead(req, res);
  }
  /* 매물 소개 한 장(로그인 없이 서명된 표로 · 2026-11-26) */
  if (req.method === 'GET' && req.query && req.query.share) {
    if (!process.env.BK_URL || !process.env.BK_SECRET_KEY) return res.status(503).json({ error: '서버에 환경변수가 설정되지 않았습니다' });
    return shareRead(req, res);
  }
  /* 계약 뒤 손님 안내(로그인 없이 서명된 표로 · 2026-11-22) - api/_contract.js guideRead */
  if (req.method === 'GET' && req.query && req.query.guide) {
    if (!process.env.BK_URL || !process.env.BK_SECRET_KEY) return res.status(503).json({ error: '서버에 환경변수가 설정되지 않았습니다' });
    return guideRead(req, res);
  }
  /* 대화방 초대 미리 보기(로그인 전에도 링크만으로) - api/_room.js invitePeek */
  if (req.method === 'GET' && req.query && req.query.invite) {
    if (!process.env.BK_URL || !process.env.BK_SECRET_KEY) return res.status(503).json({ error: '서버에 환경변수가 설정되지 않았습니다' });
    if (overLimit('invite:' + String((req.headers && (req.headers['x-forwarded-for'] || '')) || '').split(',')[0].trim(), 60, 600e3)) return res.status(429).json({ error: '잠시 뒤 다시 열어 주세요' });
    return invitePeek(res, req.query.invite);
  }
  /* 구글 지도 화면 열쇠 (2026-11-14) - 사이트 주소로 묶인 공개 열쇠라 로그인 없이 준다. 없으면 빈 값(화면이 '준비 중') */
  if (req.method === 'GET' && req.query && req.query.maps) {
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.status(200).json({ ok: true, ...화면지도(), geo: 지도켜짐() });
  }
  /* 일정 달력 구독(휴대폰 · 구글 달력이 몇 시간마다 읽는다) - 사무소마다 서명한 주소로만. api/_contract.js icsFeed */
  if (req.method === 'GET' && req.query && req.query.ics) {
    if (!process.env.BK_URL || !process.env.BK_SECRET_KEY) return res.status(503).json({ error: '서버에 환경변수가 설정되지 않았습니다' });
    if (overLimit('ics:' + String((req.headers && (req.headers['x-forwarded-for'] || '')) || '').split(',')[0].trim(), 120, 600e3)) return res.status(429).json({ error: '잠시 뒤 다시 읽어 주세요' });
    return icsFeed(req, res);
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST 만 받습니다' });
  /* 초안에 의견 남기기 - 로그인 없이 서명된 표로(api/_contract.js draftNote) */
  if (req.query && req.query.draft) {
    if (!process.env.BK_URL || !process.env.BK_SECRET_KEY) return res.status(503).json({ error: '서버에 환경변수가 설정되지 않았습니다' });
    let nb = req.body; if (typeof nb === 'string') { try { nb = JSON.parse(nb); } catch { nb = {}; } }
    return draftNote(req, res, nb || {});
  }
  if (!process.env.BK_URL || !process.env.BK_SECRET_KEY) {
    return res.status(503).json({ error: '서버에 환경변수가 설정되지 않았습니다' });
  }

  const user = await userFrom(req);
  if (!user) return res.status(401).json({ error: '로그인이 필요합니다' });

  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } }
  b = b || {};

  /* 대시보드 머리의 날씨 (2026-10-30) - 로그인한 누구나(운영자 화면도). 사무소 주소의 시·군·구 기준 - api/_weather.js */
  if (b.what === 'weather') return res.status(200).json({ ok: true, ...(await 날씨(b.addr)) });

  const chk = await approvedAgent(user);
  if (chk.error) {
    if (/user_id/.test(chk.error)) return res.status(503).json({ error: '아직 준비 중입니다 (0009 마이그레이션 필요)' });
    return res.status(502).json({ error: '자격을 확인하지 못했습니다' });
  }
  /* 가입은 했지만 자격(공인중개사 등록번호 등)을 아직 확인하지 않은 분도 목록은 본다.
     다만 **요약만** 본다 - 아래 maskDemand 가 가린다. 전에는 403 으로 아예 막아서,
     가입해도 무엇이 있는지 볼 수 없으니 인증할 이유가 생기지 않았다. */
  if (chk.none)    return res.status(403).json({ error: '파트너 가입 후 이용하실 수 있습니다', need: 'join' });

  /* 직원 권한 (2026-11-06) - 직원 관리 · 사무소 주소 · 활동 지역은 대표만. 중개보조원은 계약서 기능을 쓰지 않는다 */
  const 직원 = chk.agent && chk.agent.staff;
  if (직원 && 대표만(b.what)) return res.status(403).json({ error: '대표만 할 수 있습니다' });
  if (직원 && 직원.role === 'assistant' && 계약기능(b.what)) return res.status(403).json({ error: '중개보조원은 계약서 기능을 쓸 수 없습니다' });
  /* 기능별 권한 (2026-11-10) - 대표가 끈 기능. 계약서 보기를 끄면 계약서 일은 모두 막힌다 */
  const 권 = 직원 && 권한키(b.what), 끔 = (직원 && 직원.perm) || {};
  if (권 && (끔[권] === false || (권.startsWith('ct_') && 끔.ct_view === false))) return res.status(403).json({ error: '대표님이 이 기능을 꺼 두셨습니다', need: 'perm' });
  /* 계약진행 대화방 (2026-11-06 · api/_room.js) - 보조원도 대화는 한다(초대 · 내보내기는 _room.js 가 막는다) */
  if (['rooms', 'room', 'room-send', 'room-file', 'room-file-url', 'room-invite', 'room-cut'].includes(b.what)) {
    if (chk.agent.role !== 'agent') return res.status(403).json({ error: '공인중개사 사무소만 쓸 수 있습니다' });
    return roomAgent(req, res, chk.agent, user, b);
  }
  /* 계약서 보관(2026-11-08) - 중개사 본인의 Google 드라이브 · Dropbox 로 올릴 때 쓰는 공개 앱 번호. 비밀값이 아니다(브라우저 로그인 창에 그대로 보인다).
     비어 있으면 화면이 그 단추를 '준비 중' 으로 잠근다 */
  if (b.what === 'cloud-cfg') return res.status(200).json({ ok: true,
    google: String(process.env.GOOGLE_DRIVE_CLIENT_ID || '').trim(), dropbox: String(process.env.DROPBOX_APP_KEY || '').trim(),
    mail: !!process.env.RESEND_API_KEY });
  /* 계약서 메일로 보내기 - 이름이 contract 로 시작해 중개보조원은 위에서 막힌다 */
  if (b.what === 'contract-mail') return contractMail(req, res, chk.agent, user, b);
  if (b.what === 'cert-me')    return certMe(res, chk.agent);
  if (b.what === 'cert-up')    return certUp(res, chk.agent, b);
  if (b.what === 'cert-url')   return certUrl(res, chk.agent, b);
  if (b.what === 'staff')      return readStaff(res, chk.agent);
  if (b.what === 'staff-save') return saveStaff(req, res, chk.agent, user, b);

  /* 내가 보낸 제안 목록. 지금까지 이 목록은 그 브라우저 메모리에만 있어서
     새로고침하면 자기가 보낸 것이 사라졌다.
     함수 상한(12개) 때문에 수요 목록과 한 지붕 아래 둔다. */
  if (b.what === 'mine') return readMine(req, res, chk.agent);
  /* 바로 찾기 서버 검색 (2026-11-13 파트너 기획 B3) - 화면이 불러온 목록(최근 200건) 밖의 계약서 · 물건 · 보낸 제안도 찾는다.
     주소 · 이름(건물명) 칸만 - 사람 이름 · 연락처는 암호화돼 서버에서 찾을 수 없다(화면이 불러온 것 안에서 찾는다).
     중개보조원 · 계약서 보기가 꺼진 직원에게는 계약서를 주지 않는다 */
  if (b.what === 'search') {
    const 직 = chk.agent.staff, 계약됨 = chk.agent.role === 'agent' && !(직 && (직.role === 'assistant' || (직.perm || {}).ct_view === false));
    return 바로찾기서버(res, chk.agent, b, 계약됨);
  }

  /* 사무소 주소 (2026-10-30 대표님 - 계약서의 사무소 소재지로 자동으로). 마이페이지에서 도로명 찾기로 고른다.
     가입 때 명부에서 온 값은 동 이름 하나라 계약서에 쓸 수 없다 */
  if (b.what === 'office-addr') return saveOfficeAddr(res, chk.agent, b);

  /* 계약 일정 알림 설정 - 받는 곳 · 항목 · 법무사 예약 시점 */
  if (b.what === 'alert-settings')      return readAlert(res, chk.agent);
  if (b.what === 'alert-settings-save') return saveAlert(res, chk.agent, b);
  /* 사무소 메모 (2026-11-10 파트너 기획 대시보드 'memo') - settings.memo, 2000자. 대표 · 직원 모두 보고 고친다(같은 사무소) */
  if (b.what === 'memo') { const x = await 설정읽기(chk.agent); if (x.error) return res.status(502).json({ error: '메모를 불러오지 못했습니다' });
    return res.status(200).json({ ok: true, memo: String(x.settings.memo || ''), at: String(x.settings.memoAt || ''), need: x.need || '' }); }
  if (b.what === 'memo-save') { const memo = String(b.memo || '').slice(0, 2000), at = new Date().toISOString();
    const z = await 설정고침(chk.agent, () => ({ patch: { memo, memoAt: at } })); if (!z.y) return 설정실패(res, z, '메모');
    return res.status(200).json({ ok: true, at }); }
  /* 알림창 읽음 (2026-11-13 파트너 기획 B2 '알림창 서버 저장') - 전에는 그 기기에만 기억해 PC 에서 읽은 알림이 휴대폰에서 다시 새것으로 떴다.
     사람마다(대표 · 직원) settings.nseen[로그인 id] 에 알림 id 를 300개까지. 보낸 것과 합친다(다른 기기에서 읽은 것을 지우지 않게) */
  if (b.what === 'noti-seen') { const x = await 설정읽기(chk.agent); if (x.error) return res.status(502).json({ error: '알림 기록을 불러오지 못했습니다' });
    const m = x.settings.nseen && typeof x.settings.nseen === 'object' ? x.settings.nseen : {};
    return res.status(200).json({ ok: true, ids: Array.isArray(m[user.id]) ? m[user.id] : [], need: x.need || '' }); }
  if (b.what === 'noti-seen-save') {
    if (overLimit('nseen:' + user.id, 30, 60e3)) return res.status(429).json({ error: '잠시 뒤 다시 시도해 주세요' });
    const 새 = (Array.isArray(b.ids) ? b.ids : []).map(v => String(v).slice(0, 160)).filter(Boolean).slice(-300);
    if (!새.length) return res.status(200).json({ ok: true });
    const z = await 설정고침(chk.agent, s => { const m = s.nseen && typeof s.nseen === 'object' && !Array.isArray(s.nseen) ? s.nseen : {};
      const 합 = [...new Set([...(Array.isArray(m[user.id]) ? m[user.id] : []), ...새])].slice(-300);
      return { patch: { nseen: { ...m, [user.id]: 합 } } }; });
    if (!z.y) return 설정실패(res, z, '알림 기록');
    return res.status(200).json({ ok: true }); }
  if (b.what === 'end-style-save')      return saveEndStyle(res, chk.agent, b);
  if (b.what === 'kakao-ch-save')       return saveKakaoCh(res, chk.agent, b);
  if (b.what === 'prog')                return readProg(res, chk.agent);
  if (b.what === 'prog-save')           return saveProg(res, chk.agent, b);
  if (b.what === 'matching')            return readMatching(res, chk.agent);

  /* 내 특약 문구함 - 자주 쓰는 특약을 매매·임대차·갱신계약·기타로 */
  if (b.what === 'phrases')      return readPhrases(res, chk.agent);
  if (b.what === 'phrases-save') return savePhrases(res, chk.agent, b);
  if (b.what === 'sms')          return readSms(res, chk.agent);
  if (b.what === 'sms-save')     return saveSms(res, chk.agent, b);
  if (b.what === 'complex')      return readComplex(res, chk.agent);
  if (b.what === 'complex-save') return saveComplex(res, chk.agent, b);
  if (b.what === 'form-fq')      return readFieldQ(res, chk.agent);
  if (b.what === 'form-fq-save') return saveFieldQ(res, chk.agent, b);
  if (b.what === 'forms')        return readForms(res, chk.agent);
  if (b.what === 'form-up')      return upForm(res, chk.agent, b);
  if (b.what === 'form-url')     return formUrl(res, chk.agent, b);
  if (b.what === 'form-del')     return delForm(res, chk.agent, b);

  /* 계약서 (2026-10-29). 승인 전 중개사도 쓴다 - 자격 확인은 수요 전문을 여는 문이지
     양식·인쇄 도구의 문이 아니다. 갈래는 api/_contract.js 가 맡는다. */
  /* 다른 사무소 계약서 · 달력 구독 (2026-11-10) - 공인중개사 사무소만. 직원 권한은 위에서 걸렀다 */
  if (/^contract-ext/.test(b.what || '') || b.what === 'ics-link' || b.what === 'ics-reset') {
    if (chk.agent.role !== 'agent') return res.status(403).json({ error: '공인중개사만 쓸 수 있습니다' });
    if (b.what === 'contract-ext')      return readExt(res, chk.agent);
    if (b.what === 'contract-ext-save') return saveExt(res, chk.agent, b);
    if (b.what === 'contract-ext-ack')  return ackExt(res, chk.agent, b);
    if (b.what === 'contract-ext-del')  return delExt(res, chk.agent, b);
    if (b.what === 'contract-ext-url')  return extUrl(res, chk.agent, b);
    if (b.what === 'ics-link')          return icsLink(req, res, chk.agent, false);
    if (b.what === 'ics-reset')         return icsLink(req, res, chk.agent, true);
    return res.status(400).json({ error: '알 수 없는 요청입니다' });
  }
  /* 파기 관리 (2026-11-30 한실장 결정) - 보관 기간이 지난 계약 · 의뢰를 대표가 확인하고 [모두 파기]. 저절로는 지우지 않는다 */
  if (b.what === 'purge-due') return purgeDue(res, chk.agent);
  if (b.what === 'purge')     return purgeRun(req, res, chk.agent, user, b);
  if (await contractRoute(req, res, chk.agent, user, b)) return;
  /* 매물 등록 - 건축물대장 사진 · 스캔본 판독(_contract.js listingScan). 직원은 위에서 'listing' 권한으로 걸렀다 */
  if (b.what === 'listing-scan') return listingScan(req, res, user, b);
  /* 매물 등록 - 주소(법정동코드 · 지번)로 건축물대장 불러오기 (2026-11-17 파트너 C1 시안 '건축물대장 자동 입력').
     계약서의 contract-bld 와 같은 공공 조회(_bld.js) - 소유자 같은 개인정보는 오지 않는다. 키는 사이트 전체가 같이 써서 계약서와 같은 한도 */
  if (b.what === 'listing-bld') {
    if (overLimit('bld:a:' + chk.agent.id, 200, 864e5) || overLimit('bld:ip:' + ipOf(req), 400, 864e5)) return res.status(429).json({ ok: false, error: '오늘 건축물대장 조회를 많이 하셨습니다 - 내일 다시 해 주세요' });
    try { const o = await 건축물대장(b); return res.status(200).json(o.error ? { ok: false, error: o.error } : { ok: true, scan: o.scan, kinds: o.kinds }); }
    catch (e) { return res.status(200).json({ ok: false, error: e instanceof 포털오류 ? e.message : '건축물대장을 불러오지 못했습니다' }); }
  }

  /* 올려둔 물건. 지금까지 이 목록도 그 브라우저에만 있어서 창을 닫으면
     사라졌다. 함수 상한(12개) 때문에 여기 함께 둔다. */
  if (b.what === 'listing-share')     return shareMake(res, chk.agent, b);
  if (b.what === 'listing-share-cut') return shareCut(res, chk.agent, b);
  if (b.what === 'listings')    return readListings(req, res, chk.agent, b.all === true);
  if (b.what === 'listing-add') return addListing(req, res, chk.agent, user, b);
  if (b.what === 'listing-del') return delListing(req, res, chk.agent, b);
  /* 매물지도 - 좌표 없는 내 물건을 10개씩 채운다(지도를 열 때). 구글 사용량이 겹치지 않게 시간당 30번까지 */
  if (b.what === 'listing-geo') { if (overLimit('lgeo:' + chk.agent.id, 30, 36e5)) return res.status(429).json({ error: '잠시 뒤 다시 열어 주세요' }); const z = await 내물건좌표(chk.agent.id); return res.status(z.ok ? 200 : z.need ? 503 : 502).json(z.ok ? z : { error: z.need ? '아직 준비 중입니다 (0042 마이그레이션 필요)' : '좌표를 찾지 못했습니다', need: z.need }); }
  if (b.what === 'listing-set')   return setListing(res, chk.agent, b);
  if (b.what === 'listing-state') return setListingState(res, chk.agent, b);
  if (b.what === 'listing-pics')    return listingPics(res, chk.agent, b);
  if (b.what === 'listing-pic-add') return listingPicAdd(res, chk.agent, b);
  if (b.what === 'listing-pic-set') return listingPicSet(res, chk.agent, b);
  if (b.what === 'listing-memo')      return readListingMemos(res, chk.agent);
  if (b.what === 'listing-memo-save') return saveListingMemo(res, chk.agent, b);

  /* 활동 조건을 저장한다.
     지금까지 이 화면은 "저장됐습니다" 라고 말하고 아무 데도 넣지 않았다.
     브라우저 메모리에만 있어서 새로고침하면 하남시로 돌아갔고, 서울에서
     활동하겠다고 정해둔 분이 다음 날 들어오면 하남 손님만 보였다. */
  if (b.what === 'scope-save') return saveScope(res, chk.agent, b);
  if (b.what === 'scope')      return res.status(200).json({ ok: true, scope: scopeOf(chk.agent) });
  /* 소유자·시행사는 목록을 훑지 못한다. 올려둔 물건에 맞는 것만 본다.
     화면에서 감추는 것으로는 부족해 여기서 막는다 - 화면은 고쳐 쓸 수 있다. */
  if (!canBrowse(chk.agent)) return readFitting(res, chk.agent, !!chk.pending);

  /* 거르는 값은 저장된 것을 쓴다. 브라우저가 보내는 것을 그대로 믿으면,
     새 조건이 들어왔을 때 '이것이 누구에게 맞는가' 를 서버가 알 수 없다 -
     알림을 보낼 방법이 아예 없어진다. */
  const sc = scopeOf(chk.agent);
  /* 빈 배열은 '가리지 않는다' 가 아니라 '아무것도 안 받겠다' 는 뜻이다.
     지역은 그렇게 막아뒀는데 유형만 반대로 열려 있었다. */
  const kinds = sc.kinds.filter(k => KIND_KO[k]);
  if (!kinds.length) {
    return res.status(200).json({ ok: true, agent: meAgent(chk.agent),
      scope: sc, hidden: { region: 0, slot: 0, kind: 1 }, at: new Date().toISOString(), rows: [] });
  }
  const regions = sc.set ? sc.regions.map(norm).filter(Boolean) : [];

  try {
    const q = new URLSearchParams({
      select: 'id,created_at,kind,dongs,deal,dep,rent,biz,area_min,area_max,htype,rooms,musts,must_free,'
            + 'floor_avoid,household,elevator,loan_plan,open_when,shop_floor_free,facilities_free,'
            + 'area_bands,bath_want,floor_bands,dir_want,age_band,'
            + 'key_ok,sign_need,park_need,shop_note,spec,memo,slots,slots_left,edited_at,places',
      order: 'created_at.desc', limit: '200',
    });
    q.set('kind', `in.(${kinds.join(',')})`);
    /* 손님이 멈추거나 끝낸 조건, 기한(30일)이 지난 조건은 보이지 않는다 - 전에는 거르지 않았다 (2026-11-03) */
    q.set('status', 'eq.active'); q.set('expires_at', 'gt.' + new Date().toISOString());
    const r = await getDemands(q);
    if (!r.ok) return res.status(502).json({ error: '조건을 불러오지 못했습니다' });
    let rows = await r.json();

    /* 지역은 배열이라 DB 에서 거르기 번거롭다 - 여기서 맞춰본다.
       고른 지역이 없으면 아무것도 보여주지 않는다. 활동 지역을 정하는 것이 먼저다. */
    /* 알림과 같은 규칙으로 거른다. 여기만 따로 두면 목록에는 보이는데 알림은
       안 오는 일이 생기고, 그때는 어느 쪽이 맞는지 알 수 없게 된다.
       예전에는 이름이 겹치는지만 봐서, 활동 지역을 '하남시' 로 둔 분에게
       미사1동 손님이 한 건도 보이지 않았다 - 기본값이 하남시였다. */
    const hidden = { region: 0, slot: 0 };
    /* 내가 간단 제안을 보내 둔 조건은 자리가 다 차도 남긴다 (2026-11-26 코드리뷰) - 손님이 '자세히 보고 싶어요'를 눌렀는데
       목록에서 빠져 정식 제안으로 올리지 못하던 것. 올릴 때는 자리를 또 쓰지 않는다(api/proposal.js) */
    const 간단보냄 = await 내간단제안(chk.agent.id);
    rows = rows.filter(d => {
      if (!(d.slots_left > 0) && !간단보냄.has(d.id)) { hidden.slot++; return false; }
      if (!regions.length) { hidden.region++; return false; }
      const hit = regions.some(rg => regionHit(rg, d.dongs));
      if (!hit) hidden.region++;
      return hit;
    });

    /* 내가 이미 보낸 조건은 표시해 준다 */
    const mine = rows.length ? await myProposalTimes(chk.agent.id, 가장오래된(rows)) : new Map();
    const 어려움 = await 내어려움(chk.agent.id, rows.map(d => d.id));

    return res.status(200).json({
      ok: true,
      agent: meAgent(chk.agent),
      scope: sc,
      hidden,
      at: new Date().toISOString(),
      locked: !!chk.pending,
      need: chk.pending ? 'verify' : '',
      rows: rows.map(d => {
        const base = chk.pending ? maskDemand(d) : d;
        return { ...base, kind_ko: KIND_KO[d.kind] || '주거', mine: mine.has(d.id), mine_at: mine.get(d.id) || null, my_hard: 어려움.get(d.id) || '' };
      }),
    });
  } catch (e) {
    console.error('[feed]', e && e.message);
    return res.status(502).json({ error: 'DB에 닿지 못했습니다' });
  }
}

/* 새 칸을 select 에 적었는데 0022 가 아직 안 돌았으면 목록이 통째로 502 가 된다 -
   물건 저장과 달리 조회는 조용히 물러설 자리가 없다. 한 번 더, 새 칸만 빼고 묻는다.
   이때는 손님이 건 밴드 조건이 안 실려 오므로 중개사 화면에서 그 줄만 비어 보인다. */
const BAND_COLS = 'area_bands,bath_want,floor_bands,dir_want,age_band,';
export async function getDemands(q) {
  let r = await fetch(sbUrl('bk_demand', q.toString()), { headers: sbHeaders() });
  if (r.ok) return r;
  const t = await r.clone().text().catch(() => '');
  if (!/does not exist|PGRST204|42703/i.test(t)) return r;
  /* 고친 시각(0030)이 아직 없으면 그 칸만 빼고 다시 묻는다 - '조건 고침' 표시만 안 뜬다 */
  const sel = String(q.get('select') || '');
  let 새sel = sel;
  if (/places/.test(t)) 새sel = sel.replace(',places', '');   /* 0042 전 - 고른 곳(역 · 단지 · 반경)만 안 실린다 */
  else if (/edited_at/.test(t)) 새sel = sel.replace(',edited_at', '');
  else if (/area_bands|bath_want|floor_bands|dir_want|age_band/.test(t)) 새sel = sel.replace(BAND_COLS, '');
  if (새sel === sel) return r;
  const q2 = new URLSearchParams(q);
  q2.set('select', 새sel);
  return getDemands(q2);           /* 둘 다 없으면 한 번 더 - 칸이 줄어드니 끝이 있다 */
}

/* 내가 보낸 제안 - 조건 번호 → 마지막으로 보낸 시각.
   조건 id 를 전부 URL 에 싣지 않는다 - 200개면 7KB 가 넘어 414 로 잘린다.
   내가 보낸 것만 받아와서 여기서 맞춰본다. 시각은 '보낸 뒤에 손님이 고쳤나' 를 가리는 데 쓴다
   (2026-10-15 리뷰 - 고친 조건을 보고 제안한 중개사에게 '다시 확인' 을 띄우지 않게). */
/* 최근 1000건만 읽으면 제안을 많이 보낸 중개사의 예전 제안이 '안 보낸 것' 이 됐다(2026-10-15 리뷰).
   since(목록에 실린 조건 중 가장 오래된 것의 등록 시각)보다 앞선 제안은 그 조건들에 대한 것일 수 없으니
   거기서 자르고, 남은 것은 쪽으로 나눠 끝까지 읽는다(한 쪽 1000건, 최대 10쪽). */
const PROP_PAGE = 1000, PROP_PAGES = 10;
/* 내가 '구하기 어려워요'라고 답한 조건과 그 이유 (0047). 칸이 없거나 못 읽으면 빈 것 - 목록은 그대로 나간다.
   다른 중개사의 답은 여기서 버린다 */
async function 내간단제안(agentId) {
  const m = new Set();
  try {
    const r = await fetch(sbUrl('bk_proposal', `select=demand_id&agent_id=eq.${agentId}&addr=eq.${encodeURIComponent('간단 제안')}&status=in.(sent,read)&limit=200`), { headers: sbHeaders() });
    if (r.ok) for (const x of await r.json()) if (x.demand_id) m.add(x.demand_id);
  } catch (e) {}
  return m;
}
async function 내어려움(agentId, ids) {
  const m = new Map();
  if (!ids.length) return m;
  try {
    const r = await fetch(sbUrl('bk_demand', `select=id,hard&id=in.(${ids.slice(0, 200).join(',')})`), { headers: sbHeaders() });
    if (!r.ok) return m;
    for (const d of await r.json()) { const x = d.hard && d.hard[agentId]; if (x && x.why) m.set(d.id, String(x.why)); }
  } catch (e) {}
  return m;
}
export async function myProposalTimes(agentId, since = null) {
  const mine = new Map();
  for (let 쪽 = 0; 쪽 < PROP_PAGES; 쪽++) {
    const pq = new URLSearchParams({
      select: 'demand_id,created_at', agent_id: 'eq.' + agentId,
      order: 'created_at.desc', limit: String(PROP_PAGE), offset: String(쪽 * PROP_PAGE),
    });
    if (since) pq.set('created_at', 'gte.' + since);
    const pr = await fetch(sbUrl('bk_proposal', pq.toString()), { headers: sbHeaders() });
    if (!pr.ok) break;
    const a = await pr.json();
    /* 최신순이라 처음 본 것이 마지막 제안이다 */
    for (const p of a) if (!mine.has(p.demand_id)) mine.set(p.demand_id, p.created_at || null);
    if (a.length < PROP_PAGE) break;
  }
  return mine;
}
/* 목록에 실린 조건 중 가장 오래된 등록 시각 */
const 가장오래된 = rows => rows.reduce((m, d) => (d.created_at && (!m || d.created_at < m) ? d.created_at : m), null);

/* ── 자격을 확인하기 전에 보이는 것 ──
   조건 전문에는 손님이 적은 사정과 메모가 들어 있어서 자격 없이 볼 것이 아니다.
   그렇다고 빈 화면만 보여주면 '여기 손님이 있다' 는 것조차 알 수 없어 인증할
   이유가 안 생긴다 - 있다는 것까지만 보여준다.
   ※ 가리는 일은 반드시 서버가 한다. 화면에서 감추면 감춘 것이 아니다. */
const SUMMARY_COLS = ['id','created_at','kind','dongs','deal','dep','rent',
                      'htype','rooms','slots_left','open_when','area_bands','edited_at','places'];
function maskDemand(d) {
  const o = { locked: true };
  for (const k of SUMMARY_COLS) if (d[k] !== undefined) o[k] = d[k];
  /* 고른 곳(2026-11-16 코드리뷰) - 좌표는 빼고, 반경 중심의 이름은 시 · 구로 바꾼다.
     반경 중심이 손님 집일 수 있어서, 열람 전에는 정확한 자리가 나가면 안 된다. 역 · 단지는 공개된 장소라 이름을 둔다 */
  if (Array.isArray(d.places)) o.places = d.places.map(p => p && ({ t: p.t, r: p.r, area: p.area || '',
    name: p.t === 'radius' ? `${p.area || '고른 곳'} 부근` : p.name })).filter(Boolean);
  return o;
}

/* 이 조건이 이 활동 조건에 드는가.
   목록을 거를 때 쓰는 규칙과 같은 것을 쓴다 - 목록에는 보이는데 알림은 안 오거나
   그 반대이면, 어느 쪽이 맞는지 알 수 없게 된다. */
export function scopeHits(sc, d) {
  if (!sc || !d) return false;
  if (!sc.set || !sc.regions.length) return false;      /* 정하기 전에는 아무것도 안 간다 */
  if (!sc.kinds.includes(d.kind)) return false;
  return sc.regions.some(rg => regionHit(rg, d.dongs));
}

/* ── 활동 조건 ──
   0017 전이면 칸이 없다. 그때는 예전처럼 기본값으로 돈다 - 마이그레이션을
   안 돌렸다고 목록이 안 보이면, 고장 난 것으로 읽힌다. */
const SCOPE_KINDS = ['home', 'shop', 'office', 'storage'];

export function scopeOf(a) {
  const has = a && a.scope_kinds !== undefined;
  return {
    regions: (a && a.scope_regions) || [],
    kinds:   has ? ((a.scope_kinds || []).filter(k => SCOPE_KINDS.includes(k))) : SCOPE_KINDS,
    excluded: (a && a.scope_excluded) || [],
    set:     has ? !!a.scope_set : false,
    paused:  !!(a && a.notify_paused),
    stored:  !!has,
  };
}

const cleanList = (v, max) => (Array.isArray(v) ? v : [])
  .map(x => String(x || '').trim()).filter(Boolean).slice(0, max);

async function saveScope(res, agent, b) {
  /* 지역을 안 보냈으면(알림 탭에서 지역을 정하기 전에 저장) 지역과 '정함' 표시는 건드리지 않는다(2026-12-10 코드리뷰) */
  const 지역도 = Array.isArray(b.regions);
  const patch = {
    ...(지역도 ? { scope_regions: cleanList(b.regions, 60), scope_set: true } : {}),
    /* 유형 · 제외도 보낸 것만 바꾼다 - 알림 탭은 알림 켜고 끄기만 보낸다(12-10 코드리뷰). 안 보낸 칸을 빈 값으로 덮으면 유형이 전부 풀려 손님이 0건이 된다 */
    ...(Array.isArray(b.kinds) ? { scope_kinds: cleanList(b.kinds, 8).filter(k => SCOPE_KINDS.includes(k)) } : {}),
    ...(Array.isArray(b.excluded) ? { scope_excluded: cleanList(b.excluded, 20) } : {}),
    notify_paused:  b.paused === true,
    scope_at:       new Date().toISOString(),
  };
  try {
    const r = await fetch(sbUrl('bk_agent', 'id=eq.' + agent.id), {
      method: 'PATCH',
      headers: { ...sbHeaders(), Prefer: 'return=representation' },
      body: JSON.stringify(patch),
    });
    if (!r.ok) {
      const t = await r.text();
      if (/scope_regions|scope_kinds|scope_set|notify_paused|scope_at|PGRST204/i.test(t)) {
        return res.status(503).json({ error: '아직 준비 중입니다 (0017 마이그레이션 필요)', need: 'sql' });
      }
      return res.status(500).json({ error: '활동 조건을 저장하지 못했습니다' });
    }
    /* 몇 건이 실제로 바뀌었는지 본다 - minimal 로 두면 한 건도 안 바뀌어도 200 이 온다 */
    const got = (await r.json().catch(() => []))[0];
    if (!got) return res.status(404).json({ error: '저장할 곳을 찾지 못했습니다' });
    return res.status(200).json({ ok: true, scope: scopeOf(got) });
  } catch (e) {
    return res.status(502).json({ error: 'DB에 닿지 못했습니다' });
  }
}

/* ── 소유자: 내 물건에 맞는 수요만 ──
   활동 지역·유형을 따로 설정하지 않는다. 올려둔 물건이 곧 조건이다. */
async function readFitting(res, agent, pending) {
  try {
    const list = await myListings(agent.id);
    if (list === null) return res.status(502).json({ error: '올려두신 물건을 확인하지 못했습니다' });
    if (!list.length) {
      return res.status(200).json({
        ok: true, agent: meAgent(agent),
        scope: scopeOf(agent),
        byListing: true, listings: 0, hidden: { region: 0, slot: 0, fit: 0 },
        at: new Date().toISOString(), rows: [],
        note: '물건을 올리시면 그 물건에 맞는 손님만 보여드립니다.',
      });
    }

    const kinds = [...new Set(list.map(L => L.kind).filter(k => KIND_KO[k]))];
    /* 빈 배열을 그대로 넣으면 kind=in.() 이 되어 PostgREST 가 문법 오류를 낸다.
       물건은 있는데 유형을 하나도 못 읽는 상황이라, 맞는 것이 없다고 답하는 편이
       '조건을 불러오지 못했습니다' 보다 사실에 가깝다. */
    if (!kinds.length) {
      return res.status(200).json({
        ok: true, agent: meAgent(agent),
        scope: scopeOf(agent),
        byListing: true, listings: list.length, hidden: { region: 0, slot: 0, fit: 0 },
        at: new Date().toISOString(), rows: [],
        note: '올려두신 물건의 유형을 읽지 못했습니다 - 물건을 다시 등록해 주세요.',
      });
    }
    const q = new URLSearchParams({
      select: 'id,created_at,kind,dongs,deal,dep,rent,biz,area_min,area_max,htype,rooms,musts,must_free,'
            + 'floor_avoid,household,elevator,loan_plan,open_when,shop_floor_free,facilities_free,'
            + 'area_bands,bath_want,floor_bands,dir_want,age_band,'
            + 'key_ok,sign_need,park_need,shop_note,spec,memo,slots,slots_left,edited_at,places',
      order: 'created_at.desc', limit: '200',
    });
    q.set('kind', `in.(${kinds.join(',')})`);
    /* 손님이 멈추거나 끝낸 조건, 기한(30일)이 지난 조건은 보이지 않는다 - 전에는 거르지 않았다 (2026-11-03) */
    q.set('status', 'eq.active'); q.set('expires_at', 'gt.' + new Date().toISOString());
    const r = await getDemands(q);
    if (!r.ok) return res.status(502).json({ error: '조건을 불러오지 못했습니다' });

    const hidden = { region: 0, slot: 0, fit: 0 };
    const rows = [];
    for (const d of await r.json()) {
      if (!(d.slots_left > 0)) { hidden.slot++; continue; }
      const fit = list.filter(L => listingFits(L, d));
      if (!fit.length) { hidden.fit++; continue; }
      /* 어느 물건으로 제안할 수 있는지 함께 보낸다 - 고르는 수고를 덜어준다 */
      rows.push({ ...d, fitIds: fit.map(L => L.id), fitNames: fit.map(L => L.name) });
    }

    const mine = rows.length ? await myProposalTimes(agent.id, 가장오래된(rows)) : new Map();
    const 어려움 = await 내어려움(agent.id, rows.map(d => d.id));

    return res.status(200).json({
      ok: true, agent: meAgent(agent),
      scope: scopeOf(agent),
      byListing: true, listings: list.length, hidden, at: new Date().toISOString(),
      /* 승인 전이면 요약만 - 전에는 이 함수 안에 없는 chk 를 읽어 ReferenceError → 늘 502 였다 (2026-11-03 리뷰) */
      locked: pending,
      need: pending ? 'verify' : '',
      rows: rows.map(d => {
        const base = pending ? maskDemand(d) : d;
        return { ...base, kind_ko: KIND_KO[d.kind] || '주거', mine: mine.has(d.id), mine_at: mine.get(d.id) || null, my_hard: 어려움.get(d.id) || '' };
      }),
    });
  } catch (e) {
    console.error('[feed:fit]', e && e.message);
    return res.status(502).json({ error: 'DB에 닿지 못했습니다' });
  }
}

/* ── 내가 보낸 제안 ── */
const P_STATUS_KO = {
  sent: '보냄', read: '열람', accepted: '연결', rejected: '관심 없음',
  reported: '신고', withdrawn: '회수', expired: '미열람 만료',
};

async function 바로찾기서버(res, agent, b, 계약됨) {
  const q = String(b.q || '').replace(/[,()*%\\:"'.[\]{}]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (q.length < 2) return res.status(200).json({ ok: true, contracts: [], listings: [], proposals: [] });
  const 걸 = encodeURIComponent(`*${q}*`);
  const 묻기 = (표, 열, 거름) => fetch(sbUrl(표, `select=${열}&agent_id=eq.${agent.id}&${거름}&order=created_at.desc&limit=8`), { headers: sbHeaders() })
    .then(r => (r.ok ? r.json() : [])).catch(() => []);
  const [contracts, listings, proposals] = await Promise.all([
    계약됨 ? 묻기('bk_contract', 'id,title,status,form,updated_at', `title=ilike.${걸}`) : [],
    묻기('bk_listing', 'id,name,dong,road,deal,status', `or=(name.ilike.${걸},dong.ilike.${걸},road.ilike.${걸})&status=neq.closed`),
    묻기('bk_proposal', 'id,bname,addr,status,created_at', `or=(bname.ilike.${걸},addr.ilike.${걸})`),
  ]);
  return res.status(200).json({ ok: true, contracts, listings, proposals });
}
async function readMine(req, res, agent) {
  try {
    const 열 = 'id,created_at,status,addr,bname,dep,rent,fee,demand_id,connected_at,report_type,read_at,msg';
    const 묻기 = s => fetch(sbUrl('bk_proposal', new URLSearchParams({ select: s, agent_id: 'eq.' + agent.id, order: 'created_at.desc', limit: '200' }).toString()), { headers: sbHeaders() });
    /* ask_at(0047) - 간단 제안에 손님이 '자세히 보고 싶어요'를 누른 때. 칸이 아직 없으면 빼고 묻는다 */
    let r = await 묻기(열 + ',contact_pref,ask_at,addr_manual');
    if (!r.ok) { const t = await r.clone().text().catch(() => ''); if (/addr_manual|42703/.test(t)) r = await 묻기(열 + ',contact_pref,ask_at'); }
    if (!r.ok) { const t = await r.clone().text().catch(() => ''); if (/ask_at|42703/.test(t)) r = await 묻기(열 + ',contact_pref'); }
    if (!r.ok) { const t = await r.clone().text().catch(() => ''); if (/contact_pref|42703/.test(t)) r = await 묻기(열); }
    if (!r.ok) {
      const t = await r.text();
      if (/does not exist|PGRST205/i.test(t)) {
        return res.status(200).json({ ok: true, rows: [], at: new Date().toISOString() });
      }
      return res.status(502).json({ error: '보낸 제안을 불러오지 못했습니다' });
    }
    const rows = await r.json();
    if (!rows.length) return res.status(200).json({ ok: true, rows: [], at: new Date().toISOString() });

    /* 어느 조건에 보낸 것인지 붙여준다.
       손님 이름과 연락처는 '연결' 된 건에만 싣는다 - 손님이 연결을 누른 그
       순간에만 오간다는 약속이 여기서도 지켜져야 한다. */
    const dIds = [...new Set(rows.map(x => x.demand_id).filter(Boolean))];
    const dm = {};
    if (dIds.length) {
      const dr = await fetch(sbUrl('bk_demand',
        `select=id,dongs,kind,deal,dep,rent,name,phone&id=in.(${dIds.join(',')})`), { headers: sbHeaders() });
      if (dr.ok) for (const d of await dr.json()) dm[d.id] = d;
    }

    return res.status(200).json({
      ok: true, at: new Date().toISOString(),
      rows: rows.map(x => {
        const d = dm[x.demand_id] || {};
        const connected = x.status === 'accepted';
        return {
          id: x.id, status: x.status, status_ko: P_STATUS_KO[x.status] || x.status,
          created_at: x.created_at, connected_at: x.connected_at || null,
          bname: x.bname, addr: x.addr, dep: x.dep, rent: x.rent, fee: x.fee,
          addr_manual: x.addr_manual === true,   /* 직접 적은 주소 (0049) */
          /* 간단 제안(한마디만) · 손님이 자세히 보고 싶다고 누른 때 (2026-11-26) */
          quick: x.addr === '간단 제안', ask_at: x.ask_at || null, demand_id: x.demand_id,
          ...(x.addr === '간단 제안' ? { msg: String(x.msg || '').slice(0, 300) } : {}),
          /* 맞춤매물 '보고 싶어요' 로 생긴 제안인가 · 그때 일치율 (2026-11-13 대시보드 '매칭된 물건') - 글 전체는 보내지 않는다 */
          ...(m => m ? { via: 'want', score: +m[1] } : {})(/^맞춤매물에서 손님이 ‘보고 싶어요’를 눌렀습니다 \(일치율 (\d+)점\)/.exec(String(x.msg || ''))),
          ...(m => m ? { via: 'find', score: +m[1] } : {})(/^직접 매물찾기에서 손님이 ‘보고 싶어요’를 눌렀습니다 \(조건 일치율 (\d+)점\)/.exec(String(x.msg || ''))),
          dongs: (d.dongs || []).join(' · '),
          kind: d.kind || null, deal: d.deal || null,
          want: d.dep != null ? { dep: d.dep, rent: d.rent } : null,
          report_type: x.status === 'reported' ? (x.report_type || null) : null,
          cust:   connected ? (d.name || null)  : null,
          cphone: connected ? (d.phone || null) : null,
          cpref:  connected ? (x.contact_pref || null) : null,   /* 손님이 고른 연락 방법 (2026-11-11) */
        };
      }),
    });
  } catch (e) {
    console.error('[feed:mine]', e && e.message);
    return res.status(502).json({ error: 'DB에 닿지 못했습니다' });
  }
}

/* ── 올려둔 물건 ── */
const KINDS = ['home', 'shop', 'office', 'storage'];
const LUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const txt = (v, max = 200) => { const x = String(v ?? '').trim(); return x ? x.slice(0, max) : null; };
const int0 = v => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : null; };
const num0 = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
/* 관리비 항목표 (0043) - 공용 · 사용료(전기 · 수도 · 가스 · 난방) · 인터넷 · TV · 기타. 금액이나 실비 표시가 있는 줄만.
   확인설명서 포함 비목 체크 (2026-12-08 한실장 결정) - 칸을 늘리지 않고 같은 fee_rows 끝에 { k:'inc', v:[비목] } 한 줄로 담는다. 아는 비목만 · 양식 순서대로 */
export const 관리비포함비목 = ['전기료', '수도료', '가스사용료', '난방비', '인터넷 사용료', 'TV 수신료', '그 밖의 비목'];
export const 관리비키 = ['common', 'util', 'net', 'etc'];
export const 관리비줄 = v => { const 본 = new Set(), 포함 = (Array.isArray(v) ? v : []).find(x => x && x.k === 'inc' && Array.isArray(x.v)), 비목 = 포함 ? 관리비포함비목.filter(n => 포함.v.includes(n)) : [];
  const 금액 = (Array.isArray(v) ? v : []).filter(x => x && 관리비키.includes(x.k) && !본.has(x.k) && 본.add(x.k))
    .map(x => ({ k: x.k, amt: Math.max(0, Math.min(1e9, Math.round(+x.amt) || 0)), real: x.real === true })).filter(x => x.amt > 0 || x.real);
  return 비목.length ? [...금액, { k: 'inc', v: 비목 }] : 금액; };
const 시설들 = v => (Array.isArray(v) ? v : []).map(x => String(x ?? '').trim().slice(0, 20)).filter(Boolean).slice(0, 60);
const 새칸빼기 = o => { if (!o || !('fee_rows' in o || 'facs' in o || 'parking' in o)) return null; const { fee_rows, facs, parking, ...남 } = o; return 남; };
const arr = (v, max = 20) => Array.isArray(v)
  ? v.map(x => String(x ?? '').trim()).filter(Boolean).slice(0, max) : null;

/* 표가 아직 없을 때는 빈 목록으로 돌려준다 - 화면이 예시로 버틴다 */
const noTable = t => /does not exist|PGRST205|bk_listing/i.test(t);

async function readListings(req, res, agent, 모두 = false) {
  try {
    /* 자료 내려받기(all) - 거래가 끝난 물건도, 200건 상한 없이(1,000건씩 5,000건까지). 대표만 (12-01 코드리뷰) */
    if (모두) {
      if (agent.staff) return res.status(403).json({ error: '자료 한꺼번에 내려받기는 사무소 대표만 할 수 있습니다' });
      const 다 = []; let more = false;
      for (let off = 0; off < 5000; off += 1000) {
        const r = await fetch(sbUrl('bk_listing', new URLSearchParams({ select: '*', agent_id: 'eq.' + agent.id, order: 'created_at.asc,id.asc', limit: '1000', offset: String(off) }).toString()), { headers: sbHeaders() });
        if (!r.ok) { const t = await r.text(); if (noTable(t)) break; return res.status(502).json({ error: '물건을 불러오지 못했습니다' }); }
        const 줄 = await r.json(); 다.push(...줄); if (줄.length < 1000) break; if (off === 4000) more = true;
      }
      const 달전 = Date.now() - 30 * 864e5;
      return res.status(200).json({ ok: true, ...(more ? { more: true } : {}), rows: 다.filter(x => x.status !== 'trash' || !x.closed_at || Date.parse(x.closed_at) > 달전).map(({ reports, ...x }) => x) });
    }
    const q = new URLSearchParams({
      select: '*', agent_id: 'eq.' + agent.id, status: 'neq.closed',
      order: 'created_at.desc', limit: '200',
    });
    const r = await fetch(sbUrl('bk_listing', q.toString()), { headers: sbHeaders() });
    if (!r.ok) {
      const t = await r.text();
      if (noTable(t)) return res.status(200).json({ ok: true, rows: [], note: '0015 마이그레이션 필요' });
      return res.status(502).json({ error: '물건을 불러오지 못했습니다' });
    }
    /* 휴지통은 30일 (0039) - 지난 것은 목록에서 빼기만 한다(행은 남는다: 보낸 제안이 참조한다) */
    const 한달전 = Date.now() - 30 * 864e5;
    /* 매물 신고(2026-11-14)는 누가 했는지 빼고 '처리 안 된 신고 수'만 - 사무소에 손님 계정이 가지 않게 */
    const rows = (await r.json()).filter(x => x.status !== 'trash' || !x.closed_at || Date.parse(x.closed_at) > 한달전)
      .map(({ reports, ...x }) => ({ ...x, report_open: (Array.isArray(reports) ? reports : []).filter(v => v && !v.done && !v.stop).length, ops_stop: 운영멈춤(reports) }));
    return res.status(200).json({ ok: true, rows, at: new Date().toISOString() });
  } catch (e) {
    return res.status(502).json({ error: 'DB에 닿지 못했습니다' });
  }
}

/* ── 매물장부 · 매물등록 (2026-11-12 파트너 기획 C1, 0039) ──
   노출 기준 열 가지 - 다 채워야 손님과 다른 중개사에게 노출(vis=open)할 수 있다. 화면(물건기준)과 같은 목록이다.
   소유자 확인은 중개사가 등기부와 대조하고 직접 체크한다(시스템이 검증하지 않는다) */
/* 노출(손님 · 다른 중개사에게 보이기) 기준 - 중개대상물 표시 · 광고 명시사항(총 층수 · 사용승인일 · 방 · 욕실 수 · 주차 대수 · 관리비)과
   파트너 C1 시안(2026-11-17 '모든 항목을 채워야 등록, 장부는 덜 채워도 보관'). 장부 저장은 이것을 보지 않는다.
   주차 대수 · 관리비 세부는 0043 칸이 있을 때만 묻는다(SQL 전에 노출이 통째로 막히지 않게). 화면 물건기준 과 같아야 한다 */
export const 관리비직접 = '임대인이 직접부과';
/* 2026-11-18 파트너 - 매물 구분(계약서 구분) · 동 · 호(공동주택) · 공급면적 · 주차 가능 여부와 대수 · 상세 설명도 필수. 화면 호필요 · 동필요 · 주차됨 과 같다 */
const 호필요 = t => ['아파트', '주상복합', '연립주택', '다세대주택', '도시형생활주택', '오피스텔', '빌라·연립'].includes(t);
const 동필요 = t => ['아파트', '주상복합'].includes(t);
export const 주차됨 = p => { p = String(p || ''); return /불가|없음/.test(p) || /총\s*[\d,]+\s*대/.test(p) || (!/세대당|^가능/.test(p) && /\d\s*대/.test(p)); };
export function 노출기준(m) {
  const 주거 = m.kind === 'home', 글 = v => !!String(v ?? '').trim(), 새칸 = 'fee_rows' in m;
  const 원룸 = /원룸/.test(String(m.htype || '')), 줄 = (Array.isArray(m.fee_rows) ? m.fee_rows : []).filter(x => x && x.k !== 'inc');   /* 포함 비목 체크는 항목별 금액을 대신하지 않는다 */
  /* 토지 (2026-11-30 파트너 '토지 전용 양식') - 건물 항목 대신 토지면적 · 지목 · 용도지역. 0048 칸이 있을 때만. 화면 물건기준 과 같다 */
  if (m.htype === '토지' && 'land_cat' in m) {
    const 땅 = [['종류', KINDS.includes(m.kind)], ['매물 구분', true], ['거래유형', 글(m.deal)], ['소재지', 글(m.dong)], ['금액', +m.dep > 0],
      ['토지면적', +m.land_area > 0 || +m.area > 0], ['지목', 글(m.land_cat)], ['용도지역', 글(m.zoning)], ['입주 가능일', 글(m.move_in)],
      ['상세 설명', 글(m.note)], ['소유자 확인', m.owner_ok === true]];
    return { 다: 땅.length, 찬: 땅.filter(x => x[1]).length, 빠짐: 땅.filter(x => !x[1]).map(x => x[0]) };
  }
  const 목록 = [
    ['종류', KINDS.includes(m.kind)], ['매물 구분', 글(m.htype)], ['거래유형', 글(m.deal)], ['소재지', 글(m.dong)],
    ...(호필요(m.htype) ? [['동 · 호', 글(m.ho) && (!동필요(m.htype) || 글(m.bdong))]] : []),
    ['금액', +m.dep > 0], ['면적', +m.area > 0], [주거 ? '공급면적' : '계약면적', +m.area_sup > 0],
    /* 아파트는 토지면적 · 대지면적(대지권)도 필수 (2026-12-07 파트너 '아파트 토지면적, 대지면적 꼭 채워야 함'). 0048 칸이 있을 때만. 화면 물건기준 과 같다 */
    ...(m.htype === '아파트' && 'land_cat' in m ? [['토지면적', +m.land_area > 0], ['대지면적', +m.site_area > 0]] : []),
    ['층', 주거 ? 글(m.band) || 글(m.floor_no) : 글(m.floor_no)], ['총 층수', +m.floors > 0], ['방향', !주거 || (글(m.dir) && 글(m.dir_base))],
    ...(주거 ? [['방 · 욕실 수', (원룸 || +m.rooms > 0) && +m.baths > 0]] : []),
    ['사용승인일', 글(m.approved)], ['입주 가능일', 글(m.move_in)],
    ...(새칸 ? [['주차 가능 여부 · 대수', 주차됨(m.parking)]] : []),
    ['관리비 기준', 글(m.fee_basis)], ['관리비 부과 방식', 글(m.fee_type)],
    /* 정액관리비 월 10만원 이상은 항목을 나눠 표시한다(표시 · 광고 명시사항 세부기준) */
    /* 임대차는 확인설명서에 관리비를 적는다 - 항목도 필수(2026-11-18 파트너 정정). 매매는 정액 10만원 이상일 때만 */
    ...(새칸 && (m.deal && m.deal !== '매매' || +m.fee >= 100000 && m.fee_type === 관리비직접) ? [['관리비 세부 항목', 줄.length > 0 || !(+m.fee > 0) && 글(m.fee_items)]] : []),
    ['상세 설명', 글(m.note)],
    ['소유자 확인', m.owner_ok === true],
  ];
  return { 다: 목록.length, 찬: 목록.filter(x => x[1]).length, 빠짐: 목록.filter(x => !x[1]).map(x => x[0]) };
}
const 칸없음 = t => /does not exist|PGRST204|Could not find the '[a-z_]+' column|23514|violates check constraint/i.test(t);
const 물건고침칸 = {
  name: v => txt(v, 80), dong: v => txt(v, 60), deal: v => txt(v, 20), dep: int0, rent: int0, fee: int0,
  area: num0, areaSup: ['area_sup', num0], py: num0, rooms: int0, baths: int0, band: v => txt(v, 20), floors: int0,
  bdong: v => txt(v, 20), ho: v => txt(v, 20), htype: v => txt(v, 30), floorNo: ['floor_no', v => txt(v, 10)], duplex: v => v === true,
  musts: arr, mustsFree: ['musts_free', v => txt(v, 120)], dir: v => txt(v, 10), dirBase: ['dir_base', v => txt(v, 20)],
  feeBasis: ['fee_basis', v => txt(v, 20)], feeType: ['fee_type', v => txt(v, 40)], feeItems: ['fee_items', v => txt(v, 200)],
  note: v => txt(v, 1000), approved: v => txt(v, 40), moveIn: ['move_in', v => txt(v, 40)],
  road: v => txt(v, 160), admCd: ['adm_cd', v => { const x = String(v ?? '').replace(/\D/g, ''); return x.length === 10 ? x : null; }],
  hideUnit: ['hide_unit', v => v !== false], oneLine: ['one_line', v => txt(v, 40)], ownerOk: ['owner_ok', v => v === true],
  /* 0043 (2026-11-17) */
  feeRows: ['fee_rows', v => 관리비줄(v)], facs: v => 시설들(v), parking: v => txt(v, 40),
  /* 0048 (2026-11-30 파트너) - 지목 · 용도지역 · 토지면적 · 대지면적(대지권) · 연면적 */
  landCat: ['land_cat', v => txt(v, 20)], zoning: v => txt(v, 40),
  landArea: ['land_area', num0], siteArea: ['site_area', num0], grossArea: ['gross_area', num0],
};
/* 0048 을 아직 안 넣었으면 그 칸만 빼고 다시 넣는다(새칸빼기 와 같은 물러서기) - 빼고 넣었다는 것은 degraded 로 알린다 */
const 땅칸 = ['land_cat', 'zoning', 'land_area', 'site_area', 'gross_area'];
const 땅칸없음 = t => /land_cat|zoning|land_area|site_area|gross_area/.test(t) && /does not exist|PGRST204|Could not find the '[a-z_]+' column/i.test(t);
/* 운영자가 신고를 보고 공개를 멈춘 물건(2026-11-16 코드리뷰 - 약관 '확인 뒤 공개 중단').
   reports 안의 { stop: true } 표시가 남아 있으면 중개사가 다시 노출할 수 없다. 운영 신고함에서 '멈춤 풀기' 로만 푼다 */
const 운영멈춤 = reports => (Array.isArray(reports) ? reports : []).some(v => v && v.stop && !v.lifted);
async function 내물건(agent, id) {
  const r = await fetch(sbUrl('bk_listing', `select=*&id=eq.${id}&agent_id=eq.${agent.id}&limit=1`), { headers: sbHeaders() });
  if (!r.ok) return { error: true };
  return { row: (await r.json())[0] || null };
}
async function setListing(res, agent, b) {
  const id = String(b.id || ''), L = b.listing && typeof b.listing === 'object' ? b.listing : {};
  if (!LUUID.test(id)) return res.status(400).json({ error: '어느 물건인지 알 수 없습니다' });
  try {
    const 지금 = await 내물건(agent, id);
    if (지금.error) return res.status(502).json({ error: '물건을 불러오지 못했습니다' });
    const cur = 지금.row;
    if (!cur || cur.status === 'closed') return res.status(404).json({ error: '내 물건이 아니거나 이미 지운 물건입니다' });
    const p = {};
    for (const [k, f] of Object.entries(물건고침칸)) { if (!(k in L)) continue; const [col, fn] = Array.isArray(f) ? f : [k, f]; p[col] = fn(L[k]); }
    /* select=* 로 읽은 행에 land_cat 이 없으면 0048 전이다 - 그 칸은 빼고 저장하고, 뺐다고 알린다(값이 있을 때만) */
    let 땅뺌 = false;
    if (!('land_cat' in cur)) for (const k of 땅칸) if (k in p) { if (p[k]) 땅뺌 = true; delete p[k]; }
    if ('name' in p && !p.name) return res.status(400).json({ error: '물건 이름을 적어주세요' });
    if (cur.kind !== 'home' && 'baths' in p) p.baths = 0;
    if (b.vis === 'open' || b.vis === 'private') p.vis = b.vis;
    /* 소유자 확인을 켜려면 비공개 메모에 등기부상 소유자 이름이 있어야 한다(2026-11-17 파트너 · 대표님). 설정을 못 읽으면 막지 않는다 */
    if (p.owner_ok === true) { const x = await 설정읽기(agent); const 메 = x && !x.error && x.settings ? 물건메모들(x.settings.lmemo)[id] : null;
      if (x && !x.error && x.settings && !(메 && 메.owner)) return res.status(400).json({ error: '등기부상 소유자 이름을 먼저 적어 주세요 - 물건의 비공개 메모에 적고 저장한 뒤 체크합니다', need: 'owner_name' }); }
    /* 직원 권한 (2026-11-12 A3) - 노출 켜고 끄기 · 노출 중 금액 */
    const 직 = agent.staff, 끈 = (직 && 직.perm) || {};
    if (직 && 'vis' in p && p.vis !== cur.vis && (보조원잠금('listing_open') && 직.role === 'assistant' || 끈.listing_open === false))
      return res.status(403).json({ error: 직.role === 'assistant' ? '중개보조원은 매물을 노출할 수 없습니다(공인중개사법 제18조의2)' : '대표님이 매물 노출을 꺼 두셨습니다', need: 'perm' });
    if (직 && cur.vis === 'open' && 끈.listing_price === false && (('dep' in p && +p.dep !== +cur.dep) || ('rent' in p && +p.rent !== +cur.rent)))
      return res.status(403).json({ error: '대표님이 노출 중 매물의 금액 수정을 꺼 두셨습니다', need: 'perm' });
    const 뒤 = { ...cur, ...p };
    if (뒤.vis === 'open') {
      if ((cur.status || 'active') !== 'active') return res.status(400).json({ error: '목록에 있는 물건만 노출할 수 있습니다' });
      if (cur.vis !== 'open' && 운영멈춤(cur.reports)) return res.status(403).json({ error: '신고 확인으로 공개가 멈춘 매물입니다 - 다시 노출하려면 고객센터로 문의해 주세요', need: 'ops_stop' });
      const 기준 = 노출기준(뒤), 전빠짐 = cur.vis === 'open' ? 노출기준(cur).빠짐 : [];
      기준.빠짐 = 기준.빠짐.filter(k => !전빠짐.includes(k));
      if (기준.빠짐.length) return res.status(400).json({ error: `노출하려면 ${기준.빠짐.join(' · ')} 항목을 채워 주세요`, miss: 기준.빠짐 });
      if (cur.vis !== 'open') p.opened_at = new Date().toISOString();
    }
    /* 금액 변경 이력 - 노출 중인 물건의 보증금(매매가) · 월세가 바뀌면 남긴다 */
    if (cur.vis === 'open' && (('dep' in p && +p.dep !== +cur.dep) || ('rent' in p && +p.rent !== +cur.rent))) {
      const 이력 = Array.isArray(cur.price_log) ? cur.price_log.slice(-19) : [];
      이력.push({ at: new Date().toISOString(), dep: [+cur.dep || 0, +뒤.dep || 0], rent: [+cur.rent || 0, +뒤.rent || 0] });
      p.price_log = 이력;
    }
    const 내보낼행 = ({ reports, ...x }) => ({ ...x, report_open: (Array.isArray(reports) ? reports : []).filter(v => v && !v.done && !v.stop).length, ops_stop: 운영멈춤(reports) });
    if (!Object.keys(p).length) return res.status(200).json({ ok: true, row: 내보낼행(cur) });
    p.updated_at = new Date().toISOString();
    const r = await fetch(sbUrl('bk_listing', `id=eq.${id}&agent_id=eq.${agent.id}`), {
      method: 'PATCH', headers: { ...sbHeaders(), Prefer: 'return=representation' }, body: JSON.stringify(p) });
    let r2 = r;
    if (!r.ok && 새칸빼기(p)) { const t0 = await r.clone().text();
      if (/fee_rows|facs|parking/.test(t0) && 칸없음(t0)) r2 = await fetch(sbUrl('bk_listing', `id=eq.${id}&agent_id=eq.${agent.id}`), {
        method: 'PATCH', headers: { ...sbHeaders(), Prefer: 'return=representation' }, body: JSON.stringify(새칸빼기(p)) }); }
    if (!r2.ok) { const t = await r2.text();
      if (칸없음(t)) return res.status(503).json({ error: '아직 준비 중입니다 (0039 마이그레이션 필요)', need: '0039' });
      const w = dbWhy(t); console.error('[feed:listing-set]', r2.status, w.code || '-', t.slice(0, 200));
      return res.status(502).json({ error: w.msg || '물건을 저장하지 못했습니다' }); }
    const 뒤행 = (await r2.json())[0] || null;
    /* 노출 중인 매물의 금액이 바뀌면 '보고 싶어요'를 누른 손님에게 알림톡(2026-11-17) - 응답을 늦추지 않게 4초까지만 기다린다 */
    if (뒤행 && cur.vis === 'open' && 뒤행.vis === 'open' && (+뒤행.dep !== +cur.dep || +뒤행.rent !== +cur.rent))
      await Promise.race([가격바뀜알림(뒤행, cur).catch(() => {}), new Promise(r => setTimeout(r, 4000))]);
    /* 주소를 바꿨으면 좌표도 다시(2026-11-14 매물지도) */
    if (뒤행 && ('road' in p || 'dong' in p) && 지도켜짐()) { const v = await 물건좌표잠깐(뒤행); Object.assign(뒤행, v || { lat: null, lng: null }); }
    return res.status(200).json({ ok: true, row: 뒤행 && 내보낼행(뒤행), degraded: 땅뺌 ? { dropped: ['지목 · 용도지역 · 토지 · 대지 · 연면적'] } : null });
  } catch (e) { return res.status(502).json({ error: 'DB에 닿지 못했습니다' }); }
}
/* 목록(active) · 거래완료(done) · 보관함(arch) · 휴지통(trash, 30일). 목록 밖으로 나가면 노출도 함께 끝난다 */
async function setListingState(res, agent, b) {
  const id = String(b.id || ''), to = String(b.to || '');
  if (!LUUID.test(id)) return res.status(400).json({ error: '어느 물건인지 알 수 없습니다' });
  if (!['active', 'done', 'arch', 'trash'].includes(to)) return res.status(400).json({ error: '알 수 없는 상태입니다' });
  try {
    const now = new Date().toISOString();
    const p = to === 'active' ? { status: to, closed_at: null, closed_why: null, updated_at: now }
      : { status: to, vis: 'private', closed_at: now, closed_why: txt(b.why, 60), updated_at: now };
    const r = await fetch(sbUrl('bk_listing', `id=eq.${id}&agent_id=eq.${agent.id}&status=neq.closed`), {
      method: 'PATCH', headers: { ...sbHeaders(), Prefer: 'return=representation' }, body: JSON.stringify(p) });
    if (!r.ok) { const t = await r.text();
      if (칸없음(t)) return res.status(503).json({ error: '아직 준비 중입니다 (0039 마이그레이션 필요)', need: '0039' });
      return res.status(502).json({ error: '상태를 바꾸지 못했습니다' }); }
    const row = (await r.json().catch(() => []))[0];
    if (!row) return res.status(404).json({ error: '내 물건이 아니거나 이미 지운 물건입니다' });
    return res.status(200).json({ ok: true, row });
  } catch (e) { return res.status(502).json({ error: 'DB에 닿지 못했습니다' }); }
}

async function addListing(req, res, agent, user, b) {
  const L = b.listing || {};
  const kind = KINDS.includes(L.kind) ? L.kind : null;
  const name = txt(L.name, 80);
  if (!kind) return res.status(400).json({ error: '어떤 물건인지 알 수 없습니다' });
  if (!name) return res.status(400).json({ error: '물건 이름을 적어주세요' });

  const row = {
    agent_id: agent.id, agent_user: user.id,
    /* biz(업종)·fac(설비)는 싣지 않는다. 물건 등록 화면에서 업종·설비 칩을
       걷어낸 뒤로 화면이 늘 빈 값을 보냈고, 표에는 늘 빈 칸만 쌓였다.
       0027 에서 칸 자체를 지웠다 - 여기서 보내면 등록이 통째로 막힌다. */
    kind, name, dong: txt(L.dong, 60), deal: txt(L.deal, 20),
    dep: int0(L.dep), rent: int0(L.rent), fee: int0(L.fee),
    /* 면적은 ㎡ 로 담는다. py 는 대조와 옛 행이 아직 쓰므로 함께 남긴다 */
    area: num0(L.area), area_sup: num0(L.areaSup), py: num0(L.py),
    /* 화장실은 주거에만 받는다 - 화면이 이미 안 보여주지만, 조건 번호만 알고
       바로 찔러 넣는 길이 있으므로 여기서도 막는다(중개사 회신 2026-09-20). */
    rooms: int0(L.rooms), baths: kind === 'home' ? int0(L.baths) : 0,
    band: txt(L.band, 20), floors: int0(L.floors),
    /* 아파트 동·호 (2026-09-21). 동은 손님에게 보이고 호는 보내지 않는다 -
       특정 세대를 지목하는 값이라 연결 전에 나갈 이유가 없다.
       내보내지 않는 일은 제안을 만드는 api/proposal.js 가 맡는다. */
    bdong: txt(L.bdong, 20), ho: txt(L.ho, 20),
    htype: txt(L.htype, 30),
    floor_no: txt(L.floorNo, 10), duplex: L.duplex === true,
    musts: arr(L.musts),
    /* fac_free(설비 자유기입)도 싣지 않는다 - biz·fac 과 같은 처지로, 물건 쪽은
       칩을 걷은 뒤로 늘 빈 문자열이었다. 0028 에서 칸을 지웠다.
       ⚠ 손님 조건의 facilities_free 는 **다른 값이다** - 그건 그대로 쓴다. */
    musts_free: txt(L.mustsFree, 120),
    /* 중개대상물 표시·광고 명시사항 - 방향은 기준까지, 관리비는 산정 기준과 포함 비목까지 */
    dir: txt(L.dir, 10), dir_base: txt(L.dirBase, 20),
    fee_basis: txt(L.feeBasis, 20), fee_type: txt(L.feeType, 40), fee_items: txt(L.feeItems, 200),
    note: txt(L.note, 1000),
    /* 손님의 연식 조건(age_band)을 판단하려면 이 값이 물건에 있어야 한다.
       여태 칸도 없고 묻지도 않아서 그 조건은 한 번도 판단된 적이 없다(0026). */
    approved: txt(L.approved, 40),
    move_in: txt(L.moveIn, 40), photos: int0(L.photos) || 0,
    /* 0043 (2026-11-17 파트너 C1) - 관리비 항목표 · 시설 · 주차 대수 */
    fee_rows: 관리비줄(L.feeRows), facs: 시설들(L.facs), parking: txt(L.parking, 40),
    /* 0048 (2026-11-30 파트너) - 지목 · 용도지역 · 토지면적 · 대지면적(대지권) · 연면적 */
    land_cat: txt(L.landCat, 20), zoning: txt(L.zoning, 40), land_area: num0(L.landArea), site_area: num0(L.siteArea), gross_area: num0(L.grossArea),
    /* 도로명 주소 (2026-11-14) - 화면이 주소 검색으로 고른 값. 전에는 싣지 않아 지도에 놓을 수 없었다 */
    ...(txt(L.road, 160) ? { road: txt(L.road, 160) } : {}),
    ...(/^\d{10}$/.test(String(L.admCd || '').replace(/\D/g, '')) ? { adm_cd: String(L.admCd).replace(/\D/g, '') } : {}),
  };

  try {
    const put = body => fetch(sbUrl('bk_listing'), {
      method: 'POST', headers: { ...sbHeaders(), Prefer: 'return=representation' },
      body: JSON.stringify(body),
    });
    let r = await put(row);
    let dropped = null;          /* 물러섰으면 무엇을 빼고 넣었는지 적어둔다 */
    /* 0048 을 아직 안 넣었으면 그 칸만 빼고 다시 - 적은 값이 있었으면 degraded 로 알린다 */
    if (!r.ok) { const t2 = await r.clone().text();
      if (땅칸없음(t2)) { const 값있음 = 땅칸.some(k => row[k]); for (const k of 땅칸) delete row[k]; r = await put(row);
        if (값있음) dropped = ['지목 · 용도지역 · 토지 · 대지 · 연면적']; } }
    /* 0043 을 아직 안 넣었으면 새 칸만 빼고 다시 - 아래 옛 물러서기와 따로 둔다 */
    if (!r.ok) { const t1 = await r.clone().text();
      if (/fee_rows|facs|parking/.test(t1) && /does not exist|PGRST204|Could not find the '[a-z_]+' column/i.test(t1)) r = await put(새칸빼기(row)); }
    /* 코드가 먼저 올라가고 마이그레이션이 아직 안 돌았을 수 있다. 그때 새 칸 때문에
       등록 자체가 막히면 안 된다 - 새 칸만 빼고 한 번 더 넣는다. 면적이 평으로만
       남지만, 물건을 못 올리는 것보다는 낫다.
       ⚠ 다만 **조용히 물러서지는 않는다.** 예전에는 그냥 성공이라고 답해서,
       반쪽만 저장됐는데도 등록한 사람은 다 된 줄 알았다 - 그러면 무엇이 안 들어갔는지
       아무도 모른 채로 넘어간다. 무엇을 뺐는지 함께 돌려준다. */
    if (!r.ok) {
      const t0 = await r.text();
      /* '그 칸이 없다' 는 두 가지 말로 온다.
           PGRST204 : Could not find the 'area' column of ... in the schema cache
           42703    : column "area" of relation ... does not exist
         전에는 뒤의 것과 코드 이름만 보고 있었다 - 앞의 형태로 오면 못 알아채고
         등록 자체를 실패로 돌려보냈다. demand.js 는 둘 다 보고 있었는데
         여기만 빠져 있었다. */
      const noColumn = /does not exist|PGRST204/i.test(t0)
                    || /Could not find the '[a-z_]+' column/i.test(t0);
      /* fac_free 는 목록에서 뺐다 - 더 이상 싣지 않으므로 그 이름으로 걸려 올 일이
         없다. 남겨두면 '언젠가 다시 실을 것' 처럼 읽힌다. */
      if (noColumn
          && /area|duplex|floor_no|musts_free|dir|fee_basis|fee_type|fee_items|note|bdong|ho|htype|approved/.test(t0)) {
        const { area, area_sup, floor_no, duplex, musts_free,
                dir, dir_base, fee_basis, fee_type, fee_items, note,
                bdong, ho, htype, approved, ...old } = row;
        dropped = ['면적', '정확한 층', '복층', '갖춰진 조건', '방향', '관리비 기준',
                   '매물 특징', '동·호', '주택 유형', '사용승인일'];
        console.error('[feed:listing-add] 새 칸을 빼고 저장했다 - 마이그레이션 확인 필요',
                      t0.slice(0, 160));
        r = await put(old);
      } else {
        if (noTable(t0)) return res.status(503).json({ error: '아직 준비 중입니다 (0015 마이그레이션 필요)' });
        /* 왜 거절당했는지 코드로 가려 사람 말로 돌려준다 - 중개사님이 화면만 보고
           무엇을 고쳐야 할지 알 수 있어야 한다. 칸 이름이 든 원문은 로그에만 남긴다. */
        const w0 = dbWhy(t0);
        console.error('[feed:listing-add]', r.status, w0.code || '-', t0.slice(0, 200));
        return res.status(502).json({ error: w0.msg || '물건을 저장하지 못했습니다', code: w0.code });
      }
    }
    if (!r.ok) {
      const t = await r.text();
      if (noTable(t)) return res.status(503).json({ error: '아직 준비 중입니다 (0015 마이그레이션 필요)' });
      const w = dbWhy(t);
      console.error('[feed:listing-add]', r.status, w.code || '-', t.slice(0, 200));
      return res.status(502).json({ error: w.msg || '물건을 저장하지 못했습니다', code: w.code });
    }
    const 새행 = (await r.json())[0] || null;
    /* 좌표 - 매물지도에 놓는다(열쇠 · 0042 가 없으면 넘어간다). 저장은 이미 끝났으니 실패해도 그대로 */
    if (새행 && 지도켜짐()) { const v = await 물건좌표잠깐(새행); if (v) Object.assign(새행, v); }
    return res.status(201).json({
      ok: true, row: 새행,
      /* 화면이 이것을 보고 '다 저장되지 않았다' 고 말한다 */
      degraded: dropped ? { dropped } : null,
    });
  } catch (e) {
    return res.status(502).json({ error: 'DB에 닿지 못했습니다' });
  }
}

/* 내 물건 비공개 메모 (2026-11-11 파트너 기획 '매물장부 - 의뢰인 비공개 칸') - 사무소 설정 settings.lmemo { 물건id: {...} }.
   물건 표(bk_listing)에 두지 않는다 - 물건 값은 제안 · 수요 대조로 손님 쪽에 흘러가는 길이 여럿이라, 메모는 아예 다른 곳에 둔다.
   현관 비밀번호 같은 것은 받지 않는다(화면이 그렇게 안내한다). 사무소 직원 중 '내 물건' 권한이 있는 사람만 본다 */
const 메모최대 = 300;
const 메모글 = (v, n) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, n);
export function 물건메모(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return null;
  const 값 = { owner: 메모글(m.owner, 40), who: 메모글(m.who, 30), phone: 메모글(m.phone, 20).replace(/[^0-9-]/g, ''), nego: Math.max(0, Math.min(1e13, Math.round(+String(m.nego ?? '').replace(/[^0-9]/g, '')) || 0)), note: 메모글(m.note, 500) };
  if (!값.owner && !값.who && !값.phone && !값.nego && !값.note) return null;
  return { ...값, at: String(m.at || '').slice(0, 19) };
}
export function 물건메모들(x) {
  const out = {};
  if (!x || typeof x !== 'object' || Array.isArray(x)) return out;
  for (const [k, v] of Object.entries(x).slice(0, 메모최대)) { const m = LUUID.test(k) && 물건메모(v); if (m) out[k] = m; }
  return out;
}
async function readListingMemos(res, agent) {
  const x = await 설정읽기(agent);
  if (x.error) return res.status(502).json({ error: '메모를 불러오지 못했습니다' });
  return res.status(200).json({ ok: true, memos: 물건메모들(x.settings.lmemo), need: x.need || '' });
}
async function saveListingMemo(res, agent, b) {
  const id = String(b.id || '');
  if (!LUUID.test(id)) return res.status(400).json({ error: '어느 물건인지 알 수 없습니다' });
  const 새 = 물건메모({ ...(b.memo || {}), at: new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 19) });
  const z = await 설정고침(agent, s => { const L = 물건메모들(s.lmemo);
    if (새) { if (!L[id] && Object.keys(L).length >= 메모최대) return { error: `메모는 물건 ${메모최대}개까지 둡니다`, code: 400 }; L[id] = 새; } else delete L[id];
    return { memos: L, patch: { lmemo: L } }; });
  if (!z.y || z.y.error) return z.y && z.y.error ? res.status(400).json({ error: z.y.error }) : 설정실패(res, z, '메모');
  return res.status(200).json({ ok: true, memo: 새 });
}
/* ── 파기 관리 · 의뢰 (2026-11-30 한실장 결정 '모두 파기') ──
   계약 없이 의뢰만 한 손님 = 매물장부의 의뢰인 비공개 정보(lmemo - 소유자 · 의뢰인 · 연락처 · 메모)와 물건 사진.
   의뢰를 받은 날(접수일 = 물건을 장부에 올린 날 created_at)부터 3년 (2026-12-08 한실장 결정, 12-07 파트너 Q2).
   거래완료(done) = 의뢰가 계약으로 이어진 건 - 계약과 같이 5년, 거래완료 처리한 날(closed_at)부터.
   목록에 있는(active) 물건은 아직 의뢰 중이라 세지 않는다. 지울 것(메모 · 사진)이 없으면 띄우지 않는다.
   물건 줄은 이미 보낸 제안이 가리키므로 닫힌 채로 남긴다 - 줄에는 개인정보가 없다(의뢰인 정보는 lmemo 에만 둔다) */
const 한국날짜 = v => { const t = Date.parse(String(v || '')); return Number.isFinite(t) ? new Date(t + 9 * 3600e3).toISOString().slice(0, 10) : ''; };
const 물건사진경로 = L => (Array.isArray(L && L.pics) ? L.pics : []).filter(p => typeof p === 'string' && /^listing\//.test(p));
export function 의뢰파기묶음(rows, memos, 오늘 = 한국오늘()) {
  const out = [], M = memos && typeof memos === 'object' ? memos : {};
  for (const L of rows || []) {
    if (!L || !LUUID.test(String(L.id)) || !['done', 'arch', 'trash', 'closed'].includes(L.status)) continue;
    const 메모 = !!M[L.id], 사진 = 물건사진경로(L).length;
    if (!메모 && !사진) continue;
    const 완료 = L.status === 'done', 끝 = 한국날짜(완료 ? (L.closed_at || L.updated_at) : (L.created_at || L.closed_at || L.updated_at));
    if (!끝) continue;
    const 기한 = 년더하기(끝, 완료 ? 파기년.계약 : 파기년.의뢰);
    if (!(오늘 > 기한)) continue;
    out.push({ kind: 'listing', id: L.id, title: L.name || '', done: L.status === 'done', 끝, 기한, memo: 메모, pics: 사진 });
  }
  return out.sort((a, b) => (a.기한 > b.기한) - (a.기한 < b.기한));
}
async function 의뢰목록(agent) {
  /* 한 번에 1,000줄까지만 온다(DB 설정) - 끝까지 넘겨 읽는다. 기한이 지난 의뢰가 빠졌다 (2026-12-23) */
  const rows = [];
  for (let 처음 = 0; 처음 < 20000; 처음 += 1000) {
    const r = await fetch(sbUrl('bk_listing', `select=id,name,status,created_at,closed_at,updated_at,pics&agent_id=eq.${agent.id}&status=neq.active&order=id&limit=1000&offset=${처음}`), { headers: sbHeaders() });
    if (!r.ok) { const t = await r.text().catch(() => ''); return 칸없음(t) || noTable(t) ? { rows: [], need: '0039' } : { error: true }; }
    const 줄 = await r.json().catch(() => null);
    if (!Array.isArray(줄)) return { error: true };
    rows.push(...줄);
    if (줄.length < 1000) break;
  }
  return { rows };
}
/* 올린 외부 계약서(공동중개 · 전자계약, settings.ext)도 다른 계약서와 같게 (2026-12-30 한실장 결정) - 잔금일부터 5년, 비었으면 계약일 → 올린 날.
   at 은 이미 한국 시각으로 적혀 있어(saveExt) 앞 열 자가 그대로 날짜다 */
export function 외부파기묶음(목록, 오늘 = 한국오늘()) {
  const out = [];
  for (const e of 외부들(목록)) {
    const 올린날 = /^\d{4}-\d{2}-\d{2}T/.test(e.at) ? e.at.slice(0, 10) : '', 끝 = e.bd || e.cd || 올린날;
    if (!끝) continue;
    const 기한 = 년더하기(끝, 파기년.계약);
    if (!(오늘 > 기한)) continue;
    out.push({ kind: 'ext', id: e.id, title: e.title, 끝, 기한, 기준: e.bd ? '잔금일' : e.cd ? '계약일' : '올린 날', ec: !!e.ec, file: !!e.file });
  }
  return out.sort((a, b) => (a.기한 > b.기한) - (a.기한 < b.기한));
}
async function purgeDue(res, agent) {
  const 오늘 = 한국오늘();
  const [계, 물, 설] = await Promise.all([agent.role === 'agent' ? 파기할계약(agent, 오늘) : { rows: [] }, 의뢰목록(agent), 설정읽기(agent)]);
  if (계.error && !계.need) return res.status(계.code || 502).json({ error: 계.error });
  if (물.error || 설.error) return res.status(502).json({ error: '파기할 자료를 불러오지 못했습니다' });
  const rows = [...(계.rows || []), ...(agent.role === 'agent' ? 외부파기묶음(설.settings.ext, 오늘) : []), ...의뢰파기묶음(물.rows, 물건메모들(설.settings.lmemo), 오늘)];
  return res.status(200).json({ ok: true, rows, years: 파기년, ...(계.need || 물.need ? { need: 계.need || 물.need } : {}) });
}
async function purgeRun(req, res, agent, user, b) {
  if (agent.staff) return res.status(403).json({ error: '파기는 대표만 할 수 있습니다' });
  if (overLimit('purge:' + agent.id, 60, 60 * 60e3)) return res.status(429).json({ error: '잠시 뒤 다시 눌러 주세요' });
  const 오늘 = 한국오늘(), id = String(b.id || '');
  if (b.kind === 'contract') {
    if (agent.role !== 'agent') return res.status(403).json({ error: '공인중개사만 쓸 수 있습니다' });
    const z = await 계약파기(agent, id, 오늘);
    if (z.error) return res.status(z.code || 502).json({ error: z.error, ...(z.need ? { need: z.need } : {}) });
    await logOps(req, user, { action: 'purge-contract', count: z.n, detail: `계약서 ${z.n}장(확정본 ${z.sealed}) · 파일 ${z.files}` });
    return res.status(200).json({ ok: true, n: z.n });
  }
  if (b.kind === 'ext') {
    if (agent.role !== 'agent') return res.status(403).json({ error: '공인중개사만 쓸 수 있습니다' });
    const x = await 설정읽기(agent);
    if (x.error) return res.status(502).json({ error: '파기할 자료를 불러오지 못했습니다' });
    if (!외부파기묶음(x.settings.ext, 오늘).some(v => v.id === id)) return res.status(409).json({ error: '아직 보관 기간이 지나지 않았거나 이미 파기한 계약서입니다 - 화면을 새로 고쳐 주세요' });
    const e = 외부들(x.settings.ext).find(v => v.id === id);
    /* 파일부터 - 목록을 먼저 지우면 못 지운 파일이 주인 없이 남는다 */
    if (e.file && await 버킷지우기(파일버킷, [외부경로(agent.id, e.file)]).catch(() => null) === null) return res.status(502).json({ error: '파일을 지우지 못했습니다 - 다시 눌러 주세요' });
    const z = await 설정고침(agent, s => { const L = 외부들(s.ext).filter(v => v.id !== id); return { list: L, patch: { ext: L } }; });
    if (!z.y) return 설정실패(res, z, '계약서');
    await logOps(req, user, { action: 'purge-ext', count: 1, detail: `외부 계약서 1 · 파일 ${e.file ? 1 : 0}` });
    return res.status(200).json({ ok: true, n: 1 });
  }
  if (b.kind !== 'listing') return res.status(400).json({ error: '알 수 없는 요청입니다' });
  if (!LUUID.test(id)) return res.status(400).json({ error: '어느 물건인지 알 수 없습니다' });
  /* 서버가 기간을 다시 센다 */
  const [물, 설] = await Promise.all([의뢰목록(agent), 설정읽기(agent)]);
  if (물.error || 설.error) return res.status(502).json({ error: '파기할 자료를 불러오지 못했습니다' });
  const 그것 = 의뢰파기묶음(물.rows, 물건메모들(설.settings.lmemo), 오늘).find(v => v.id === id);
  if (!그것) return res.status(409).json({ error: '아직 보관 기간이 지나지 않았거나 이미 파기한 의뢰입니다 - 화면을 새로 고쳐 주세요' });
  const 행 = 물.rows.find(L => L.id === id), 경로 = 물건사진경로(행);
  /* 의뢰인 정보(lmemo)부터 지운다 - 개인정보가 든 곳 */
  if (그것.memo) {
    const z = await 설정고침(agent, s => { const L = 물건메모들(s.lmemo); delete L[id]; return { patch: { lmemo: L } }; });
    if (!z.y) return 설정실패(res, z, '의뢰인 정보');
  }
  /* 사진 파일을 먼저 지운다 - 경로(pics)를 비운 뒤에 실패하면 파일이 주인 없이 남는다 (2026-12-23) */
  if (경로.length && await 버킷지우기(파일버킷, 경로).catch(() => null) === null) return res.status(502).json({ error: '사진을 지우지 못했습니다 - 다시 눌러 주세요' });
  const r = await fetch(sbUrl('bk_listing', `id=eq.${id}&agent_id=eq.${agent.id}`), {
    method: 'PATCH', headers: { ...sbHeaders(), Prefer: 'return=minimal' },
    body: JSON.stringify({ status: 'closed', vis: 'private', pics: [], photos: 0, closed_why: '파기' }) }).catch(() => null);
  if (!r || !r.ok) return res.status(502).json({ error: '의뢰인 정보는 지웠지만 마무리하지 못했습니다 - 다시 눌러 주세요' });
  await logOps(req, user, { action: 'purge-listing', count: 1, detail: `의뢰인 정보 ${그것.memo ? 1 : 0} · 사진 ${경로.length}` });
  return res.status(200).json({ ok: true, n: 1 });
}
async function delListing(req, res, agent, b) {
  const id = String(b.id || '');
  if (!LUUID.test(id)) return res.status(400).json({ error: '어느 물건인지 알 수 없습니다' });
  try {
    /* 내 물건만 내린다. 지우지 않고 닫는다 - 이미 보낸 제안에서 참조가 남는다. */
    const r = await fetch(sbUrl('bk_listing', `id=eq.${id}&agent_id=eq.${agent.id}`), {
      method: 'PATCH', headers: { ...sbHeaders(), Prefer: 'return=representation' },
      /* 내린 날을 남긴다 - 의뢰 파기 기한(3년)을 이 날부터 센다(12-03 코드리뷰: 전에는 마지막으로 고친 날부터 셌다) */
      body: JSON.stringify({ status: 'closed', closed_at: new Date().toISOString() }),
    });
    if (!r.ok) {
      const t = await r.text();
      if (noTable(t)) return res.status(503).json({ error: '아직 준비 중입니다 (0015 마이그레이션 필요)' });
      return res.status(502).json({ error: '물건을 내리지 못했습니다' });
    }
    if (!(await r.json().catch(() => [])).length) {
      return res.status(404).json({ error: '내 물건이 아니거나 이미 내려간 물건입니다' });
    }
    return res.status(200).json({ ok: true });
  } catch (e) {
    return res.status(502).json({ error: 'DB에 닿지 못했습니다' });
  }
}
