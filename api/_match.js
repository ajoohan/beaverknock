/* ── 맞춤매물 (2026-11-12 파트너 기획 C1-2) ──
   손님이 걸어 둔 조건과 중개사가 '노출'한 물건(bk_listing vis=open · status=active)을 100점 만점으로 견준다.
   거래 방식 · 유형이 다르면 아예 견주지 않는다. 80점 이상만 손님에게 보인다.
     지역 30 · 예산 30 · 면적·방 20 · 입주 20
   손님에게 나가는 값은 공개 칸뿐이다 - 호수 · 의뢰인 메모 · 중개사 개인 연락처는 싣지 않는다.
   함수 상한(12개) 때문에 api/my.js 가 이 파일을 불러 쓴다(밑줄 = 주소 없음). */
import { sbHeaders, sbUrl, emailOf } from './_auth.js';
import { notify, won } from './_notify.js';
import { 사진들, 사진주소 } from './_pics.js';
import { 거리 } from './_geo.js';
import { overLimit } from './_auth.js';
import { alimtalk } from './_kakao.js';
import { 동만, norm, isWide, 지역맞음 } from './_addr.js';

/* 손님이 고른 곳(2026-11-14 구글 지도 · 파트너 기획 C1-2 '동 · 반경 · 역 · 단지') - 반경은 고른 거리, 역 1km, 단지 300m */
const 곳반경 = { radius: [300, 3000, 1000], station: [300, 2000, 1000], complex: [100, 1000, 300] };
export function 고른곳들(v) {
  return (Array.isArray(v) ? v : []).map(p => { if (!p || !곳반경[p.t]) return null; const lat = +p.lat, lng = +p.lng;
    if (!(lat > 33 && lat < 39 && lng > 124 && lng < 132)) return null; const [lo, hi, 기본] = 곳반경[p.t];
    return { t: p.t, name: String(p.name || '').replace(/[<>"'`]/g, '').trim().slice(0, 40), lat: +lat.toFixed(6), lng: +lng.toFixed(6), r: Math.max(lo, Math.min(hi, Math.round(+p.r) || 기본)),
      area: String(p.area || '').replace(/[^가-힣0-9 ]/g, '').trim().slice(0, 20) }; })
    .filter(Boolean).slice(0, 5);
}
export const 곳안 = (곳, L) => +L.lat && +L.lng && 곳.some(p => 거리(p, { lat: +L.lat, lng: +L.lng }) <= p.r);

export const 일치기준 = 80;
const HAREA = [['~33㎡', 0, 33], ['33~66㎡', 33, 66], ['66~99㎡', 66, 99], ['99~132㎡', 99, 132], ['132㎡~', 132, 1e9]];
const 집아님 = k => k !== 'home';
const 동이름 = norm;
const 구간 = (값, 한도) => !(+한도 > 0) ? 1 : +값 <= +한도 ? 1 : +값 <= 한도 * 1.1 ? 2 / 3 : +값 <= 한도 * 1.2 ? 1 / 3 : 0;

export function 일치율(d, L) {
  if (!d || !L || d.kind !== L.kind) return null;
  if (L.deal === '연세' || L.deal === '단기임대') return null;   /* 차임 단위가 달라 월세 예산과 견주지 않는다(2026-11-17) */
  if (!집아님(d.kind) && d.deal && L.deal && d.deal !== L.deal) return null;
  /* 상가 · 사무실 · 창고 조건은 보증금 · 월세(임대)로만 받는다 - 매매 물건은 견주지 않는다 */
  if (집아님(d.kind) && L.deal === '매매') return null;
  /* 지역 30 - 동이 같으면 만점. 조건에 동이 없으면(서울·경기 어디든) 만점 */
  /* '하남 어디든' · '강남구' · '서울 전체' 처럼 넓게 고른 곳은 시 · 구로 견준다 - 이름만 맞춰 보아 맞춤매물이 하나도 안 떴다 (2026-12-23) */
  const 동들 = (d.dongs || []).filter(x => 동이름(x)), 곳 = 고른곳들(d.places);
  const 지역 = (!동들.length && !곳.length) || 동들.some(x => 지역맞음(x, L)) || 곳안(곳, L) ? 30 : 0;
  /* 예산 30 - 보증금(매매가)과 월세(관리비 포함)를 각각 보고 낮은 쪽. 10% 넘으면 20점, 20% 넘으면 10점 */
  const 월 = (+L.rent || 0) + (d.fee_included !== false ? (+L.fee || 0) : 0);
  const 예산 = Math.round(30 * Math.min(구간(L.dep, d.dep), +d.rent > 0 ? 구간(월, d.rent) : (+L.rent > 0 && !집아님(d.kind) && d.deal === '전세' ? 0 : 1)));
  /* 면적·방 20 */
  let 면적방 = 20;
  if (집아님(d.kind)) {
    const a = +L.area || 0, lo = +d.area_min || 0, hi = +d.area_max || 0;
    if (a && (lo || hi)) 면적방 = (!lo || a >= lo) && (!hi || a <= hi) ? 20 : (!lo || a >= lo * 0.9) && (!hi || a <= hi * 1.1) ? 10 : 0;
  } else {
    const n = parseInt(d.rooms, 10), 방 = !(n > 0) || d.rooms === '무관' ? 10 : /~/.test(String(d.rooms)) ? ((+L.rooms || 0) >= 1 && (+L.rooms || 0) <= 2 ? 10 : (+L.rooms === 3 ? 5 : 0)) : (+L.rooms || 0) >= n ? 10 : (+L.rooms || 0) === n - 1 ? 5 : 0;
    const A = d.area_bands || [], b = HAREA.find(x => +L.area >= x[1] && +L.area < x[2]);
    const 면 = !A.length || !(+L.area > 0) ? 10 : b && A.includes(b[0]) ? 10 : A.some(t => { const i = HAREA.findIndex(x => x[0] === t), j = HAREA.indexOf(b); return i >= 0 && j >= 0 && Math.abs(i - j) === 1; }) ? 5 : 0;
    면적방 = 방 + 면;
  }
  /* 입주 20 - 물건이 즉시·협의면 만점. 날짜가 박힌 물건은 손님이 시기를 적었을 때만 조금 깎는다(글로 적힌 시기라 날짜를 견주지 못한다) */
  const 언제 = String(d.open_when || d.when_text || '').trim(), 물건입주 = String(L.move_in || '');
  const 입주 = !언제 || /즉시|협의/.test(물건입주) || !물건입주 ? 20 : 14;
  return { 점: 지역 + 예산 + 면적방 + 입주, 지역, 예산, 면적방, 입주 };
}

/* 매물 글 속 번호 가림 (2026-11-25 보안점검) - 휴대전화 · 일반전화 · 주민등록번호 꼴. 금액(쉼표)은 건드리지 않는다 */
export const 글가림 = t => t == null ? t : String(t)
  .replace(/\d{6}\s*[-–]\s*[1-8]\d{6}/g, '******-*******')
  .replace(/0\d{1,2}[\s.-]?\d{3,4}[\s.-]?\d{4}/g, m => { const d = m.replace(/\D/g, ''); return `${d.startsWith('02') ? '02' : d.slice(0, 3)}-****-${d.slice(-4)}`; });
/* 손님에게 보이는 물건 값 - 여기 없는 칸은 나가지 않는다 */
export function 공개(L, 사무소) {
  return {
    id: L.id, kind: L.kind, name: L.name, dong: L.dong, deal: L.deal, dep: L.dep, rent: L.rent, fee: L.fee,
    fee_basis: L.fee_basis, fee_type: L.fee_type, fee_items: L.fee_items, area: L.area, area_sup: L.area_sup, rooms: L.rooms, baths: L.baths,
    band: L.band, floor_no: L.kind === 'home' ? null : L.floor_no, bdong: L.hide_unit === false ? 동만(L.bdong) : null, htype: L.htype,
    dir: L.dir, dir_base: L.dir_base, move_in: L.move_in, musts: L.musts || [], one_line: 글가림(L.one_line), note: 글가림(L.note), approved: L.approved,
    /* 0043 (2026-11-17) - 명시사항: 총 층수 · 주차 대수 · 관리비 항목, 시설 */
    floors: +L.floors || 0, parking: L.parking || '', fee_rows: Array.isArray(L.fee_rows) ? L.fee_rows : [], facs: Array.isArray(L.facs) ? L.facs : [],
    photos: 사진들(L.pics).length, pic0: 사진들(L.pics)[0] || '', opened_at: L.opened_at, changed: Array.isArray(L.price_log) && L.price_log.length ? L.price_log[L.price_log.length - 1] : null,
    office: (사무소 && 사무소.office) || '공인중개사사무소',
    /* 지도용 대략 위치(소수 셋째 자리 - 100m 안팎). 정확한 동 · 호는 연결 뒤에 */
    ...(+L.lat && +L.lng ? { lat: +(+L.lat).toFixed(3), lng: +(+L.lng).toFixed(3) } : {}),
  };
}
const 내조건 = async user => {
  const q = new URLSearchParams({ select: '*', user_id: 'eq.' + user.id, order: 'created_at.desc', limit: '20' });
  const r = await fetch(sbUrl('bk_demand', q.toString()), { headers: sbHeaders() });
  if (!r.ok) return null;
  return (await r.json()).filter(d => (!d.status || d.status === 'active') && !(d.expires_at && Date.parse(d.expires_at) < Date.now()));
};
const 노출물건 = async (kinds, ds = []) => {
  /* 모든 조건에 동이 있으면 그 동의 물건만 읽는다(동이 없는 조건이 하나라도 있으면 종류로만) */
  const 동들 = ds.every(d => (d.dongs || []).map(동이름).filter(Boolean).length && !(d.dongs || []).some(isWide) && !고른곳들(d.places).length) ? [...new Set(ds.flatMap(d => (d.dongs || []).map(동이름).filter(Boolean)))] : [];
  const q = new URLSearchParams({ select: '*', vis: 'eq.open', status: 'eq.active', kind: `in.(${kinds.join(',')})`, order: 'opened_at.desc', limit: '1000',
    ...(동들.length ? { dong: `in.(${동들.map(v => '"' + v.replace(/["\\]/g, '') + '"').join(',')})` } : {}) });
  const r = await fetch(sbUrl('bk_listing', q.toString()), { headers: sbHeaders() });
  if (!r.ok) { const t = await r.text(); return /does not exist|PGRST204|42703|vis/i.test(t) ? { need: '0039' } : null; }
  return { rows: await r.json() };
};

/* 내 조건마다 80점 이상인 노출 물건 */
export async function matched(res, user) {
  try {
    const ds = await 내조건(user);
    if (!ds) return res.status(502).json({ error: '조건을 불러오지 못했습니다' });
    if (!ds.length) return res.status(200).json({ ok: true, groups: [] });
    const x = await 노출물건([...new Set(ds.map(d => d.kind))], ds);
    if (!x) return res.status(502).json({ error: '매물을 불러오지 못했습니다' });
    if (x.need) return res.status(200).json({ ok: true, groups: ds.map(d => ({ demand_id: d.id, rows: [] })), need: x.need });
    const 사무소 = {};
    const ids = [...new Set(x.rows.map(L => L.agent_id))];
    if (ids.length) {
      const ar = await fetch(sbUrl('bk_agent', `select=id,office,status&id=in.(${ids.join(',')})`), { headers: sbHeaders() });
      if (ar.ok) for (const a of await ar.json()) if (a.status === 'approved') 사무소[a.id] = a;
    }
    const groups = ds.map(d => ({ demand_id: d.id,
      rows: x.rows.filter(L => 사무소[L.agent_id]).map(L => ({ L, s: 일치율(d, L) })).filter(v => v.s && v.s.점 >= 일치기준)
        .sort((a, b) => b.s.점 - a.s.점).slice(0, 40).map(v => ({ ...공개(v.L, 사무소[v.L.agent_id]), score: v.s })) }));
    /* 대표 사진 한 장씩만 서명 주소로 바꾼다. 경로(pic0)는 내보내지 않는다 */
    const 길 = [...new Set(groups.flatMap(g => g.rows.map(r => r.pic0)).filter(Boolean))], 주소 = await 사진주소(길).catch(() => []);
    for (const g of groups) for (const r of g.rows) { r.pic = r.pic0 ? 주소[길.indexOf(r.pic0)] || '' : ''; delete r.pic0; }
    return res.status(200).json({ ok: true, groups, at: new Date().toISOString() });
  } catch (e) { return res.status(502).json({ error: 'DB에 닿지 못했습니다' }); }
}
/* 직접 매물찾기 (2026-11-24 파트너 · 대표님) - 조건 없이 노출 중인 물건 전체(가입한 손님만). 공개 칸 · 대략 위치만, 최근 공개순 300개 */
const 종류들 = ['home', 'shop', 'office', 'storage'];
export async function browse(res, user, b, 중개사 = false) {
  if (overLimit('browse:' + user.id, 60, 600e3)) return res.status(429).json({ error: '잠시 뒤 다시 열어 주세요' });
  /* 2026-11-26 파트너 '매물이 적으면 손님 화면에서는 숨기고 중개사(공동중개)만' - 손님은 BK_BROWSE_OPEN=1 일 때만 */
  if (!중개사 && process.env.BK_BROWSE_OPEN !== '1') return res.status(200).json({ ok: true, rows: [], closed: true });
  try {
    const kinds = 종류들.includes(b.kind) ? [b.kind] : 종류들;
    const x = await 노출물건(kinds, []);
    if (!x) return res.status(502).json({ error: '매물을 불러오지 못했습니다' });
    if (x.need) return res.status(200).json({ ok: true, rows: [], need: x.need });
    const 사무소 = {}, ids = [...new Set(x.rows.map(L => L.agent_id))];
    if (ids.length) {
      const ar = await fetch(sbUrl('bk_agent', `select=id,office,status${중개사 ? ',phone,addr' : ''}&id=in.(${ids.join(',')})`), { headers: sbHeaders() });
      if (ar.ok) { let 줄 = await ar.json(); if (중개사) { try { const { 응답풀기 } = await import('./_crypto.js'); 줄 = 응답풀기(줄); } catch {} }
        for (const a of 줄) if (a.status === 'approved') 사무소[a.id] = a; }
    }
    /* 중개사가 볼 때는 공동중개 연락용으로 사무소 전화 · 주소를 더한다(손님에게는 안 간다) */
    const rows = x.rows.filter(L => 사무소[L.agent_id]).slice(0, 300).map(L => ({ ...공개(L, 사무소[L.agent_id]), ...(중개사 ? { officePhone: 사무소[L.agent_id].phone || '', officeAddr: 사무소[L.agent_id].addr || '' } : {}) }));
    const 길 = [...new Set(rows.map(r => r.pic0).filter(Boolean))], 주소 = await 사진주소(길).catch(() => []);
    for (const r of rows) { r.pic = r.pic0 ? 주소[길.indexOf(r.pic0)] || '' : ''; delete r.pic0; }
    return res.status(200).json({ ok: true, rows });
  } catch (e) { return res.status(502).json({ error: 'DB에 닿지 못했습니다' }); }
}
/* 노출 중인 물건 하나의 사진 모두 (로그인한 손님) */
export async function matchPics(res, b) {
  const id = String(b.listing_id || '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return res.status(400).json({ error: '어느 매물인지 알 수 없습니다' });
  try {
    const r = await fetch(sbUrl('bk_listing', `select=pics&id=eq.${id}&vis=eq.open&status=eq.active&limit=1`), { headers: sbHeaders() });
    const L = r.ok ? (await r.json())[0] : null;
    if (!L) return res.status(404).json({ error: '지금은 볼 수 없는 매물입니다' });
    return res.status(200).json({ ok: true, urls: (await 사진주소(사진들(L.pics))).filter(Boolean) });
  } catch (e) { return res.status(502).json({ error: '사진을 불러오지 못했습니다' }); }
}

/* 이 매물 신고 (2026-11-14 약관 제10조의2 · 제11조) - 거래 완료 · 사실과 다름 · 기타. 로그인한 손님만, 한 시간에 10번.
   신고는 물건 줄(reports)에 쌓고 운영 신고함이 읽는다. 같은 분이 같은 매물을 다시 신고하면 앞 것을 바꾼다 */
export const 매물신고종류 = ['거래 완료된 매물', '사실과 다른 정보', '연락이 안 됨', '기타'];
export async function matchReport(res, user, b) {
  const id = String(b.listing_id || '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return res.status(400).json({ error: '어느 매물인지 알 수 없습니다' });
  const type = 매물신고종류.includes(b.type) ? b.type : null;
  if (!type) return res.status(400).json({ error: '신고 까닭을 골라 주세요' });
  if (overLimit('lreport:' + user.id, 10, 3600e3)) return res.status(429).json({ error: '신고가 많습니다 - 잠시 뒤 다시 해 주세요' });
  const detail = String(b.detail || '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, 300);
  try {
    /* 두 분이 거의 같이 신고해도 한 건이 지워지지 않게 - 읽은 때의 report_at 이 그대로일 때만 쓰고, 아니면 다시 읽어 쓴다(2026-11-16 코드리뷰) */
    for (let 번 = 0; 번 < 4; 번++) {
      const r = await fetch(sbUrl('bk_listing', `select=id,reports,report_at&id=eq.${id}&vis=eq.open&status=eq.active&limit=1`), { headers: sbHeaders() });
      if (!r.ok) { const t = await r.text(); return /report|42703|PGRST204/.test(t) ? res.status(503).json({ error: '신고 기능을 준비 중입니다', need: '0042' }) : res.status(502).json({ error: '매물을 불러오지 못했습니다' }); }
      const L = (await r.json())[0];
      if (!L) return res.status(404).json({ error: '지금은 볼 수 없는 매물입니다 - 이미 공개가 끝났을 수 있습니다' });
      const at = new Date().toISOString();
      const 앞 = (Array.isArray(L.reports) ? L.reports : []).filter(x => x && x.uid !== user.id);
      const reports = [...앞, { at, type, detail, uid: user.id, done: false }].slice(-30);   /* 멈춤 표시가 있는 매물은 비공개라 여기 오지 않는다 */
      const 그대로 = L.report_at ? `report_at=eq.${encodeURIComponent(L.report_at)}` : 'report_at=is.null';
      const w = await fetch(sbUrl('bk_listing', `id=eq.${id}&${그대로}`), { method: 'PATCH', headers: { ...sbHeaders(), Prefer: 'return=representation' }, body: JSON.stringify({ reports, report_at: at }) });
      if (!w.ok) return res.status(502).json({ error: '신고를 남기지 못했습니다' });
      if (((await w.json().catch(() => [])) || []).length) return res.status(200).json({ ok: true });
    }
    return res.status(409).json({ error: '신고가 몰렸습니다 - 잠시 뒤 다시 해 주세요' });
  } catch (e) { return res.status(502).json({ error: 'DB에 닿지 못했습니다' }); }
}

/* ── 가격 변동 알림톡 (2026-11-17 대표님) ── 맞춤매물에서 '보고 싶어요'를 누른 손님에게 그 매물의 금액이 바뀌면 알림톡 한 통.
   · 템플릿 SOLAPI_TPL_PRICE 가 있어야 나간다(카카오 심사 · 할일.md '가격 변동 알림톡 템플릿'). 없으면 조용히 건너뛴다
   · 손님이 제안 상세에서 끌 수 있다(price_alert) · 같은 제안에는 6시간 안에 한 번만(고쳤다 되돌리는 경우에 연달아 가지 않게)
   · 연락처 · 소재지 · 사무소 이름은 담지 않는다 - 매물 이름(맞춤매물에 이미 보이는 단지 · 건물명)과 금액만
   · 0044 칸(listing_id · price_alert)이 없으면 건너뛴다 */
const 알림받는상태 = ['sent', 'read', 'accepted'];
const 가격글 = (deal, dep, rent) => deal === '매매' ? `매매가 ${won(dep)}` : deal === '전세' ? `전세 ${won(dep)}` : `보증금 ${won(dep)}${+rent ? ` / ${deal === '연세' ? '연' : '월'} ${won(rent)}` : ''}`;
export async function 가격바뀜알림(L, 전) {
  const tpl = process.env.SOLAPI_TPL_PRICE;
  if (!tpl || !L || !L.id) return { skipped: 'no template' };
  try {
    const r = await fetch(sbUrl('bk_proposal', `select=id,demand_id,price_alert_at&listing_id=eq.${L.id}&price_alert=eq.true&status=in.(${알림받는상태.join(',')})&limit=50`), { headers: sbHeaders() });
    if (!r.ok) return { skipped: 'no column' };
    const 줄 = ((await r.json().catch(() => [])) || []).filter(p => !p.price_alert_at || Date.now() - Date.parse(p.price_alert_at) > 6 * 3600e3);
    if (!줄.length) return { sent: 0 };
    const ids = [...new Set(줄.map(p => p.demand_id).filter(Boolean))];
    const dr = await fetch(sbUrl('bk_demand', `select=id,name,phone&id=in.(${ids.join(',')})`), { headers: sbHeaders() });
    if (!dr.ok) return { skipped: 'no demand' };
    const 손님 = Object.fromEntries(((await dr.json().catch(() => [])) || []).map(d => [d.id, d]));
    const 보냄 = [];
    await Promise.all(줄.map(async p => { const d = 손님[p.demand_id]; if (!d || !d.phone) return;
      const x = await alimtalk({ to: d.phone, template: tpl, vars: { 이름: d.name || '고객', 매물: L.name || '관심 매물', 이전: 가격글(L.deal, 전.dep, 전.rent), 변경: 가격글(L.deal, L.dep, L.rent) } });
      if (x && x.ok) 보냄.push(p.id); }));
    if (보냄.length) await fetch(sbUrl('bk_proposal', `id=in.(${보냄.join(',')})`), { method: 'PATCH', headers: { ...sbHeaders(), Prefer: 'return=minimal' }, body: JSON.stringify({ price_alert_at: new Date().toISOString() }) }).catch(() => {});
    return { sent: 보냄.length };
  } catch (e) { return { skipped: 'error' }; }
}
/* 손님이 제안 상세에서 가격 알림을 끄고 켠다 - 내 조건에 온 제안만 */
export async function matchAlert(res, user, b) {
  const id = String(b.proposal_id || '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return res.status(400).json({ error: '어느 제안인지 알 수 없습니다' });
  try {
    const pr = await fetch(sbUrl('bk_proposal', `select=id,demand_id&id=eq.${id}&limit=1`), { headers: sbHeaders() });
    const p = pr.ok ? (await pr.json())[0] : null;
    if (!p) return res.status(404).json({ error: '없는 제안입니다' });
    const dr = await fetch(sbUrl('bk_demand', `select=id&id=eq.${p.demand_id}&user_id=eq.${user.id}&limit=1`), { headers: sbHeaders() });
    if (!dr.ok || !(await dr.json())[0]) return res.status(403).json({ error: '내 조건에 온 제안이 아닙니다' });
    const on = b.on !== false;
    const w = await fetch(sbUrl('bk_proposal', `id=eq.${id}`), { method: 'PATCH', headers: { ...sbHeaders(), Prefer: 'return=minimal' }, body: JSON.stringify({ price_alert: on }) });
    if (!w.ok) return res.status(503).json({ error: '가격 알림 설정을 준비 중입니다 - 곧 열립니다', need: '0044' });
    return res.status(200).json({ ok: true, on });
  } catch (e) { return res.status(502).json({ error: 'DB에 닿지 못했습니다' }); }
}

/* '이 집 보고 싶어요' - 그 물건으로 제안 한 건을 만들어 손님을 지금의 연결 화면(연락처 제공 동의)으로 잇는다.
   자리(조건당 5곳)는 쓰지 않는다 - 손님이 먼저 고른 것이다. 중개사에게는 메일로 알린다(손님 이름 · 연락처는 연결 뒤에) */
export async function matchWant(req, res, user, b) {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const did = String(b.demand_id || ''), lid = String(b.listing_id || '');
  if (!UUID.test(did) || !UUID.test(lid)) return res.status(400).json({ error: '어느 매물인지 알 수 없습니다' });
  try {
    const dr = await fetch(sbUrl('bk_demand', `select=*&id=eq.${did}&user_id=eq.${user.id}&limit=1`), { headers: sbHeaders() });
    const d = dr.ok ? (await dr.json())[0] : null;
    if (!d) return res.status(404).json({ error: '내 조건이 아닙니다' });
    const lr = await fetch(sbUrl('bk_listing', `select=*&id=eq.${lid}&vis=eq.open&status=eq.active&limit=1`), { headers: sbHeaders() });
    const L = lr.ok ? (await lr.json())[0] : null;
    if (!L) return res.status(404).json({ error: '지금은 볼 수 없는 매물입니다 - 노출이 끝났을 수 있습니다' });
    const s = 일치율(d, L);
    /* 직접 매물찾기(direct)에서 고른 것은 손님이 먼저 고른 매물 - 점수 기준은 보지 않고 거래 방식 · 종류만 맞으면 (2026-11-24) */
    if (!s) return res.status(400).json({ error: b.direct ? '걸어 두신 조건과 거래 방식 · 종류가 다른 매물입니다 - 이 매물에 맞는 조건을 먼저 걸어 주세요' : '조건과 맞지 않는 매물입니다' });
    if (!b.direct && s.점 < 일치기준) return res.status(400).json({ error: '조건과 맞지 않는 매물입니다' });
    const ar = await fetch(sbUrl('bk_agent', `select=status,user_id,staff:settings->staff&id=eq.${L.agent_id}&limit=1`), { headers: sbHeaders() });
    const 사 = ar.ok ? (await ar.json())[0] : null;
    if (!사 || 사.status !== 'approved') return res.status(404).json({ error: '지금은 볼 수 없는 매물입니다' });
    const addr = String(L.road || [L.dong, L.name].filter(Boolean).join(' ')).replace(/[<>"'`]/g, '').slice(0, 200);
    const 있던 = await fetch(sbUrl('bk_proposal', `select=id,status&demand_id=eq.${did}&agent_id=eq.${L.agent_id}&addr=eq.${encodeURIComponent(addr)}&limit=1`), { headers: sbHeaders() });
    const 전 = 있던.ok ? (await 있던.json())[0] : null;
    /* 중개사가 거둔 제안은 되살리지 않는다 - 중개사의 뜻이다 */
    if (전 && 전.status === 'withdrawn') return res.status(409).json({ error: '중개사가 이 매물의 제안을 거둬들였습니다 - 다른 매물을 봐 주세요', status: 'withdrawn' });
    if (전 && 전.status !== 'expired') return res.status(200).json({ ok: true, id: 전.id, again: true });
    const row = { demand_id: did, agent_id: L.agent_id, agent_user: L.agent_user, addr, bname: L.name,
      dep: L.dep, rent: L.rent, fee: L.fee, fee_type: L.fee_type, fee_items: L.fee_items, fee_basis: L.fee_basis, note: L.note,
      area_sup: L.area_sup, area: L.area, rooms: L.rooms != null ? String(L.rooms) : null, baths: L.kind === 'home' && L.baths != null ? String(L.baths) : '',
      dir: L.dir, dir_base: L.dir_base, floor_no: L.kind === 'home' ? null : L.floor_no, band: L.band, bdong: L.hide_unit === false ? 동만(L.bdong) : null, htype: L.htype,
      duplex: L.duplex === true, move_in: L.move_in, approved: L.approved, photos: L.photos || 0,
      status: 'sent', msg: b.direct ? `직접 매물찾기에서 손님이 ‘보고 싶어요’를 눌렀습니다 (조건 일치율 ${s.점}점)` : `맞춤매물에서 손님이 ‘보고 싶어요’를 눌렀습니다 (일치율 ${s.점}점)` };
    /* 매물을 올린 직원이 명단에서 빠졌으면 대표에게 보낸다 - 그만둔 분에게 손님 소식이 가지 않게 (2026-12-23) */
    const 받는이 = !사.user_id || L.agent_user === 사.user_id || (Array.isArray(사.staff) && 사.staff.some(x => x && x.uid === L.agent_user)) ? L.agent_user : 사.user_id;
    const 알리기 = () => emailOf(받는이).then(to => to && notify(req, { to, subject: `‘${L.name}’을 보고 싶다는 손님이 있습니다`,
      rows: [['물건', L.name], ['가격', `보증금 ${won(L.dep)}${L.rent ? ` / 월 ${won(L.rent)}` : ''}`], ['일치율', `${s.점}점`]],
      link: '/#/partner/proposals', cta: '내 제안에서 보기', note: '손님이 연결을 누르면 이름과 연락처가 전달됩니다.' })).catch(() => {});
    if (전) {
      /* 7일 동안 열리지 않아 만료된 제안 - 지금 매물 값으로 다시 보낸 제안으로 되살린다(옛 금액이 남지 않게 · 2026-11-18 리뷰) */
      const 살림 = await fetch(sbUrl('bk_proposal', `id=eq.${전.id}&status=eq.expired`), { method: 'PATCH', headers: { ...sbHeaders(), Prefer: 'return=minimal' },
        body: JSON.stringify({ ...row, listing_id: lid, created_at: new Date().toISOString() }) }).catch(() => null);
      if (!살림 || !살림.ok) return res.status(502).json({ error: '요청을 남기지 못했습니다' });
      await 알리기();   /* 응답한 뒤에는 서버가 멈출 수 있다 - 메일을 보내고 답한다 (2026-12-23) */
      return res.status(200).json({ ok: true, id: 전.id, again: true });
    }
    const 올리기 = body => fetch(sbUrl('bk_proposal'), { method: 'POST', headers: { ...sbHeaders(), Prefer: 'return=representation' }, body: JSON.stringify(body) });
    /* 어느 매물인지(listing_id)를 남겨 가격이 바뀌면 알림톡을 보낸다 - 0044 를 넣기 전이면 이 칸만 빼고 다시 올린다 */
    let ir = await 올리기({ ...row, listing_id: lid });
    if (!ir.ok) { const t0 = await ir.clone().text().catch(() => ''); if (/listing_id|PGRST204|does not exist/i.test(t0)) ir = await 올리기(row); }
    if (!ir.ok) { console.error('[match-want]', ir.status, (await ir.text()).slice(0, 200)); return res.status(502).json({ error: '요청을 남기지 못했습니다' }); }
    const saved = (await ir.json())[0] || {};
    await 알리기();
    return res.status(201).json({ ok: true, id: saved.id });
  } catch (e) { return res.status(502).json({ error: 'DB에 닿지 못했습니다' }); }
}
