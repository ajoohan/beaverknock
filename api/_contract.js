/* 중개사 계약서 (2026-10-29).
 *
 * 중개사가 양식을 골라 고치고 기본 정보를 채워 **인쇄**한다. 만나서 수기·날인하는 것이 지금
 * 현실이라 전자서명은 하지 않는다. 날인받은 판은 '확정본' 으로 확정해 잠근다 - 나중에 거래신고를
 * 그 판에서 출발시키려는 것이다(01_기획/계약서_거래신고_방향.md).
 *
 * 파트너 API(feed.js) 안에서 부른다. 함수 상한(12개) 때문에 새 경로를 만들지 않는다.
 * api/ 안에서 _ 로 시작하므로 라우트가 되지 않는다.
 *
 * 원칙 셋.
 *  ① 회사는 양식·작성 도구만 준다. 내용과 신고 책임은 작성한 중개사에게 있다(약관 제N조).
 *  ② 주민등록번호·계좌번호는 담지 않는다. 그 칸은 인쇄할 때 빈칸으로 나가 손으로 적는다.
 *     화면이 안 보내도 바로 찔러 넣는 길이 있으므로 여기서 한 번 더 막는다.
 *  ③ 확정본은 고치지도 지우지도 않는다. 고치려면 새 판을 만든다(DB 트리거도 막는다, 0031).
 *
 * 내부 표준은 스키마 버전이 붙은 JSON 하나다(bk-contract/1). 소재지는 주소 검색 결과
 * (법정동코드·본번·부번·산)를 그대로 담는다 - 나중에 어디로 보내더라도 보낼 때 바꿀 것이 없게.
 */
import crypto from 'node:crypto';
import { sbHeaders, sbUrl, emailOf, sameSecret, overLimit, ipOf } from './_auth.js';
import { notifyMany } from './_notify.js';
import { logOps } from './_opslog.js';
import { alimtalk } from './_kakao.js';
import { 건축물대장, 포털오류 } from './_bld.js';
import { 공휴일더하기 } from './_open.js';
import { findByKey, regKey } from './_brokers.js';

/* 주택임대차 · 상가건물 임대차 · 부동산 매매 · 중개대상물 확인·설명서(주거용) (화면의 CT_FORMS 와 같은 이름) */
/* 2026-10-30 계약서 종류 - 부동산 임대차(전세·월세·연세) · 전대차 · 분양권 · 조합원입주권 · 권리양도양수 · 상가 권리금 */
export const CT_FORMS = ['home-lease', 'shop-lease', 'sale', 'lease', 'sublease', 'presale', 'union', 'rights', 'premium',
  'explain-home', 'explain-biz', 'explain-land', 'explain-etc'];
export const CT_SCHEMA = 'bk-contract/1';
const CT_MAX = 64 * 1024;                     /* 계약서 한 장 - 조항·특약을 넉넉히 적어도 이 안이다 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/* 목록에서 찾고(당사자 이름) 문서 이름을 짓는 데(세부 종류·거래유형) 쓰는 값은 doc 에서 꺼내 같이 준다 - doc 통째로는 무겁다 */
const LIST_COLS = 'id,created_at,updated_at,form,title,status,sealed_at,sha256,prev_id,proposal_id,reported_at,'
  + 'cat:doc->>cat,sub:doc->>sub,dt:doc->deal->>type,parties:doc->parties,renew:doc->renewOf,ci:doc->>contractId,staff:doc->broker->>staff,'
  /* 계약현황 표 · 실적 (2026-11-10 파트너 기획) - 대금 · 계약금 · 형태(신규/갱신) · 중개보수(확인·설명서) */
  + 'price:doc->deal->>price,deposit:doc->deal->>deposit,down:doc->deal->>down,kind:doc->>kind,fee:doc->ex->>fee,'
  /* 계약현황 '직접 추가'로 만든 줄 (2026-11-17 파트너 D14 B) */
  + 'entry:doc->>entry,'
  /* 전자계약 양식 (2026-11-24) - 목록에서도 종류 이름(부동산(주거용) · 민간임대 · 다물건)을 맞게. ec · priv · multi 는 숫자 그대로(->) */
  + 'use:doc->>use,ec:doc->ec,priv:doc->priv,multi:doc->multi';
/* 신고가 있는 양식 - 매매(거래신고) · 주택임대차(임대차 신고). 상가 임대차·확인·설명서는 신고가 없다 */
export const CT_REPORT_FORMS = ['sale', 'presale', 'union', 'home-lease', 'lease'];
/* 매매 쪽 신고 - 분양권·입주권 전매도 거래신고 대상(부동산 거래신고법 제3조, 2026-11-05) */
const 매매신고 = f => f === 'sale' || f === 'presale' || f === 'union';
/* 부동산 임대차('lease')는 주거 세부 종류일 때만 임대차 신고 대상이다 - 화면의 ct신고 와 같은 규칙 */
const 주거종류 = ['아파트','주상복합','연립주택','다세대주택','다가구주택','다중주택','도시형생활주택','주택','오피스텔','원룸'];
export const 신고대상 = (form, doc) => {
  if (doc && doc.use === 'etc') return false;   /* 입목 · 광업재단 · 공장재단 - 신고 알림 끔 (2026-11-24 파트너) */
  if (form !== 'lease') return CT_REPORT_FORMS.includes(form);
  const s = String((doc && doc.sub) || '').trim();
  return 주거종류.includes(s) || (/주택|아파트|빌라|원룸|오피스텔|주상복합/.test(s) && !/상가/.test(s));
};

const noTable = t => /does not exist|PGRST205|bk_contract/i.test(t);
const 준비중 = res => res.status(503).json({ error: '계약서 기능을 준비 중입니다 (0031 마이그레이션 필요)', need: '0031' });

/* 주민등록번호(외국인등록번호 포함) 모양 - 앞 6자리 생년월일 + 성별 숫자 1~8 + 6자리.
   앞 6자리는 붙어 있어야 하고, 6자리와 7자리 사이에만 구분자(하이픈·대시·점·밑줄·빗금, 앞뒤 공백 허용)를 둔다.
   뒤 7자리 안에는 한 칸 띄어쓰기만 허용한다('900101-1 234567'). 전각 숫자는 NFKC 로 바꿔 본다.
   아무 구분자나 허용하면 '010-1234-5678, 25일' 처럼 전화번호 뒤 숫자가 이어져 잘못 잡혔다(2026-10-29 리뷰).
   그 뒤 생년월일·성별 자리가 말이 되는지 본다. 생년월일 6자리만 적은 것은 잡지 않는다. */
const 열세자리 = /(?<!\d)\d{6}\s*[-‐‑‒–—―.·_/]?\s*[1-8](?: ?\d){6}(?!\d)/gu;
function 주민모양(s) {
  const t = String(s).normalize('NFKC');
  for (const m of t.matchAll(열세자리)) {
    const d = m[0].replace(/\D/g, '');
    const 월 = +d.slice(2, 4), 일 = +d.slice(4, 6), 성 = +d[6];
    if (월 >= 1 && 월 <= 12 && 일 >= 1 && 일 <= 31 && 성 >= 1 && 성 <= 8) return true;
  }
  return false;
}

/* 값 전부를 훑는다 - 어느 칸에 적었든(특약 글 안이든, 숫자로든, 키로든) 잡는다 */
export function 주민번호있나(v) {
  if (typeof v === 'string') return 주민모양(v);
  if (typeof v === 'number' || typeof v === 'bigint') return 주민모양(String(v));
  if (Array.isArray(v)) return v.some(주민번호있나);
  if (v && typeof v === 'object') return Object.keys(v).some(주민모양) || Object.values(v).some(주민번호있나);
  return false;
}

/* 지문을 낼 때 키 순서가 달라 지문이 달라지면 안 된다 - 키를 정렬해 적는다 */
export function 정렬JSON(v) {
  if (Array.isArray(v)) return '[' + v.map(정렬JSON).join(',') + ']';
  if (v && typeof v === 'object') {
    return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + 정렬JSON(v[k])).join(',') + '}';
  }
  return JSON.stringify(v ?? null);
}
export const 지문 = doc => crypto.createHash('sha256').update(정렬JSON(doc)).digest('hex');

/* 받은 doc 을 확인한다. 고쳐 주지 않고 틀리면 돌려보낸다 - 무엇이 저장됐는지 중개사가 알아야 한다. */
export function docCheck(form, doc) {
  if (!CT_FORMS.includes(form)) return '어떤 양식인지 알 수 없습니다';
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return '계약서 내용이 비어 있습니다';
  if (doc.schema !== CT_SCHEMA) return '계약서 형식이 맞지 않습니다 - 화면을 새로고침해 주세요';
  if (doc.form !== form) return '양식과 내용이 맞지 않습니다';
  if (Buffer.byteLength(JSON.stringify(doc), 'utf8') > CT_MAX) return '계약서가 너무 깁니다 - 특약을 줄여 주세요';
  /* 법인등록번호 (2026-11-17 대표님 '법인 등록번호는 칸을 두는 것으로') - 주민번호와 모양이 같아 법인 당사자의 그 칸만 빼고 본다.
     13자리 숫자만 받는다. 개인 당사자에 이 칸이 있으면 빼지 않으므로 주민번호 검사에 그대로 걸린다 */
  const 법인칸 = 법인번호들(doc);
  if (법인칸.some(v => v && (/[^0-9\- ]/.test(String(v)) || String(v).replace(/[^0-9]/g, '').length > 13))) return '법인등록번호는 숫자 13자리로 적어 주세요';
  if (주민번호있나(법인칸.length ? 법인번호빼기(doc) : doc)) return '주민등록번호는 적지 않습니다 - 인쇄한 뒤 손으로 적어 주세요';
  return null;
}

/* 법인 당사자(type corp)의 법인등록번호 칸 */
const 법인당사자 = doc => Object.entries((doc && doc.parties) || {}).filter(([, x]) => x && typeof x === 'object' && x.type === 'corp' && 'corpNo' in x);
export const 법인번호들 = doc => 법인당사자(doc).map(([, x]) => x.corpNo);
function 법인번호빼기(doc) {
  const parties = { ...doc.parties };
  for (const [k, x] of 법인당사자(doc)) { const { corpNo, ...나머지 } = x; void corpNo; parties[k] = 나머지; }
  return { ...doc, parties };
}

/* 실거래가 (2026-11-23) - api/_rt.js. 포털 키는 사이트 전체가 같이 쓴다 - 한 계정 하루 100번 · 한 곳(IP) 200번 */
async function rt(req, res, agent, b) {
  if (overLimit('rt:a:' + agent.id, 100, 864e5) || overLimit('rt:ip:' + ipOf(req), 200, 864e5))
    return res.status(429).json({ ok: false, error: '오늘 실거래가 조회를 많이 하셨습니다 - 내일 다시 해 주세요' });
  const { 실거래가, 전월세지번, 실거래오류 } = await import('./_rt.js');
  const { 공시가격 } = await import('./_bld.js');
  /* 전월세 · 공시가격은 곁들인다 (2026-12-24) - 못 받아도 매매 실거래가는 그대로 준다 */
  const 곁 = Promise.all([전월세지번(b).catch(e => ({ rows: [], error: e instanceof 실거래오류 ? e.message : '전월세를 불러오지 못했습니다' })), 공시가격(b).catch(() => ({ error: '공시가격을 불러오지 못했습니다' }))]);
  try {
    const o = await 실거래가(b), [lease, gong] = await 곁;
    return res.status(200).json(o.error ? { ok: false, ...o } : { ok: true, ...o, lease, gong });
  } catch (e) {
    return res.status(200).json({ ok: false, error: e instanceof 실거래오류 ? e.message : '실거래가를 불러오지 못했습니다', ...(e && e.cause === 'need' ? { need: 'apply' } : {}) });
  }
}
/* 주소로 건축물대장 (2026-11-06) - api/_bld.js */
async function 대장(req, res, agent, b) {
  /* 공공데이터 키는 사이트 전체가 같이 쓴다 - 한 계정 하루 200번 · 한 곳(IP) 400번 */
  if (overLimit('bld:a:' + agent.id, 200, 864e5) || overLimit('bld:ip:' + ipOf(req), 400, 864e5))
    return res.status(429).json({ ok: false, error: '오늘 건축물대장 조회를 많이 하셨습니다 - 내일 다시 하거나 건축물대장을 올려 주세요' });
  try {
    const o = await 건축물대장(b);
    if (o.error) return res.status(200).json({ ok: false, error: o.error });
    return res.status(200).json({ ok: true, scan: o.scan, kinds: o.kinds });
  } catch (e) {
    return res.status(200).json({ ok: false, error: e instanceof 포털오류 ? e.message : '건축물대장을 불러오지 못했습니다' });
  }
}

/* ── 사무소끼리 날짜 · 금액 공유 (2026-11-17 대표님 '날짜 금액만 공유') ──
   계약을 만든 사무소가 공유 코드(8자리)를 만들어 상대 사무소에 알려 주면, 상대는 자기 '다른 사무소 계약서'에 그 코드를 넣어
   이 계약의 계약일 · 중도금일 · 잔금일 · 보증금(대금)만 따라 본다. 당사자 · 소재지 · 연락처 · 특약은 어디에도 실리지 않는다.
   코드는 track.xcode 에 두고(서버만 쓴다), 끄면 지워져 상대 연결이 끊긴다 */
export const XCODE = /^[A-HJKMNP-Z2-9]{8}$/;
const 코드글자 = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const 새공유코드 = () => Array.from({ length: 8 }, () => 코드글자[crypto.randomInt(코드글자.length)]).join('');
/* 코드들 → { 코드: { price, cd, md, bd, agent_id } } . 못 읽으면 null(끊긴 것으로 오해하지 않게) */
/* 사무소 설정의 다른 사무소 계약 목록 - 공유 코드로 이어진 것은 상대 계약의 지금 날짜 · 금액으로(알림 · 달력용, 저장은 목록 화면이 한다) */
async function 외부최신(ext) {
  const { 외부들, 공유합치기 } = await import('./_ext.js');
  const L = 외부들(ext), 코드 = L.filter(e => e.link).map(e => e.link);
  if (!코드.length) return L;
  const 맵 = await 공유찾기(코드).catch(() => null);
  return 맵 ? 공유합치기(L, 맵).stored : L;
}
export async function 공유찾기(codes) {
  const 목록 = [...new Set((codes || []).filter(c => XCODE.test(String(c))))].slice(0, 100);
  if (!목록.length) return {};
  const { r, rows } = await 읽기(`select=id,agent_id,xc:track->>xcode,price:doc->deal->>price,deposit:doc->deal->>deposit${일정열}{track}&track->>xcode=in.(${목록.join(',')})&limit=100`);
  if (!r.ok) return null;
  const 날 = v => 날꼴.test(String(v || '')) ? String(v) : '', 맵 = {};
  for (const x of rows) { const t = x.track || {}; if (!XCODE.test(String(x.xc || '')) || t.trash) continue;
    맵[x.xc] = { price: Math.max(0, Math.round(+x.price || +x.deposit || 0)), cd: 날(x.cd), md: 날(t.midDate || x.md), bd: 날(t.balanceDate || x.bd), agent_id: x.agent_id }; }
  return 맵;
}
async function 공유코드(res, agent, b) {
  const id = String(b.id || '');
  if (!UUID.test(id)) return res.status(400).json({ error: '어느 계약서인지 알 수 없습니다' });
  const 켜기 = b.on !== false;
  let 코드 = '';
  const z = await 링크번호지켜쓰기(id, agent, (n, 지금) => { const t = { ...지금 };
    if (켜기) { 코드 = 지금.xcode || 새공유코드(); t.xcode = 코드; } else { delete t.xcode; 코드 = ''; }
    return t; });
  if (z.res) return z.res(res, '공유 코드를 바꾸지 못했습니다');
  return res.status(200).json({ ok: true, code: 코드, track: z.track });
}
async function 공유보기(res, agent, b) {
  if (overLimit('xpeek:' + agent.id, 30, 3600e3)) return res.status(429).json({ error: '코드를 많이 넣으셨습니다 - 잠시 뒤 다시 해 주세요' });
  const code = String(b.code || '').toUpperCase().replace(/[\s-]/g, '');
  if (!XCODE.test(code)) return res.status(400).json({ error: '공유 코드는 영문 · 숫자 8자리입니다' });
  const 맵 = await 공유찾기([code]);
  if (!맵) return res.status(502).json({ error: '코드를 확인하지 못했습니다 - 잠시 뒤 다시 해 주세요' });
  const s = 맵[code];
  if (!s) return res.status(404).json({ error: '코드를 찾지 못했습니다 - 상대 사무소가 공유를 껐거나 코드가 다릅니다' });
  if (s.agent_id === agent.id) return res.status(400).json({ error: '우리 사무소 계약서의 코드입니다 - 상대 사무소에서 받은 코드를 넣어 주세요' });
  return res.status(200).json({ ok: true, code, share: { price: s.price, cd: s.cd, md: s.md, bd: s.bd } });
}

/* 공동중개 사무소 찾기 (2026-11-17 파트너 '상대 중개사의 대표자명 · 등록번호를 넣으면 정보를 끌어온다') -
   전국 명부(api/_brokers.js · 국토교통부)에서 등록번호로 찾는다. 대표자명을 함께 적었으면 맞을 때만 알려 준다(엉뚱한 사무소를 적지 않게).
   명부에는 전화가 없다 - 전화는 손으로 */
export const 등록키 = regKey;
async function 중개사찾기(req, res, agent, b) {
  if (overLimit('brk:a:' + agent.id, 100, 864e5)) return res.status(429).json({ ok: false, error: '오늘 사무소 찾기를 많이 하셨습니다 - 직접 적어 주세요' });
  const 번호 = String(b.regNo || '').trim().slice(0, 30);
  if (!번호 || 번호.replace(/[^0-9]/g, '').length < 3) return res.status(200).json({ ok: false, error: '등록번호를 적어 주세요' });
  const x = findByKey(등록키(번호));
  if (!x) return res.status(200).json({ ok: false, error: '명부에서 찾지 못했습니다 - 등록번호를 확인하거나 직접 적어 주세요' });
  const 이름 = String(b.rep || '').replace(/\s+/g, '');
  if (이름 && String(x.rep || '').replace(/\s+/g, '') !== 이름) return res.status(200).json({ ok: false, error: '등록번호와 대표자명이 명부와 맞지 않습니다 - 다시 확인해 주세요' });
  return res.status(200).json({ ok: true, office: x.office || '', rep: x.rep || '', addr: x.addr || '', regNo: x.reg_no || 번호, state: x.state });
}

/* 확정본 저장 전 필수 항목 (2026-11-06 대표님) - 화면(ct필수)이 먼저 막고, 서버는 핵심 다섯 가지를 다시 본다.
   확인·설명서는 계약서가 아니라 보지 않는다 */
export function 확정필수(form, doc) {
  /* 확인·설명서는 소재지만 본다 */
  const 소재 = String((doc && doc.property && (doc.property.road || doc.property.jibun || doc.property.show)) || '').trim();
  if (String(form || '').startsWith('explain')) return 소재 ? null : '필수 항목이 비어 있어 확정할 수 없습니다 - 소재지';
  if (법인번호들(doc).some(v => v && String(v).replace(/[^0-9]/g, '').length !== 13)) return '법인등록번호는 숫자 13자리로 적어 주세요';
  const d = (doc && doc.deal) || {}, 빈 = [];
  if (!소재) 빈.push('소재지');
  if (!(+(d.price != null ? d.price : d.deposit) > 0)) 빈.push(임대차양식.includes(form) ? '보증금' : '대금');
  if (!(+d.down > 0)) 빈.push('계약금');
  if (!d.balanceDate) 빈.push('잔금 지급일');
  if (!(doc && doc.contractDate)) 빈.push('계약일');
  return 빈.length ? `필수 항목이 비어 있어 확정할 수 없습니다 - ${빈.join(' · ')}` : null;
}

const titleOf = (b, doc) => String(b.title || (doc.property && (doc.property.road || doc.property.jibun || doc.property.show)) || '').trim().slice(0, 80);

async function db(path, q, init = {}) {
  const r = await fetch(sbUrl(path, q), { ...init, headers: { ...sbHeaders(), ...(init.headers || {}) } });
  const t = r.ok ? null : await r.text();
  return { r, t, rows: r.ok ? await r.json().catch(() => []) : [] };
}

/* 돌려주는 값: 처리했으면 true. feed.js 는 false 면 다음 갈래로 넘어간다. */
export async function contractRoute(req, res, agent, user, b) {
  if (!String(b.what || '').startsWith('contract')) return false;
  /* 공인중개사만. 소유자·시행사는 계약서를 쓰는 사람이 아니다. 승인 전이어도 쓴다(대표님 10/29). */
  if (agent.role !== 'agent') { res.status(403).json({ error: '공인중개사만 쓸 수 있습니다' }); return true; }
  try {
    switch (b.what) {
      case 'contracts':        await list(res, agent, b); break;
      case 'contract':         await one(res, agent, b); break;
      case 'contract-save':    await save(res, agent, user, b); break;
      case 'contract-seal':    await seal(res, agent, b); break;
      case 'contract-revise':  await revise(res, agent, user, b); break;
      case 'contract-del':     await del(res, agent, b); break;
      case 'contract-bin':     await bin(res, agent, b); break;
      case 'contract-state':   await state(res, agent, b); break;
      case 'contract-bld':     await 대장(req, res, agent, b); break;
      case 'contract-broker':  await 중개사찾기(req, res, agent, b); break;
      case 'contract-xshare':  await 공유코드(res, agent, b); break;
      case 'contract-xpeek':   await 공유보기(res, agent, b); break;
      case 'contract-reported': await reported(res, agent, b); break;
      case 'contract-track':   await track(res, agent, b); break;
      case 'contract-note':    await note(res, agent, b); break;
      case 'contract-scan':    await scan(req, res, b, user); break;
      case 'contract-fpics':   await fieldPics(res, agent, b); break;
      case 'contract-fpic-add': await fieldPicAdd(res, agent, b); break;
      case 'contract-fpic-del': await fieldPicDel(res, agent, b); break;
      case 'contract-share':   await share(res, agent, b); break;
      case 'contract-share-cut': await shareCut(res, agent, b); break;
      case 'contract-guide':   await guide(res, agent, b); break;
      case 'contract-keep':    await keep(res, agent, b); break;
      case 'contract-rt':      await rt(req, res, agent, b); break;
      case 'contract-keep-get': await keepGet(res, agent, b); break;
      default: res.status(400).json({ error: '알 수 없는 요청입니다' });
    }
  } catch (e) {
    await (await import('./_sys.js')).기록('server-error', { level: 'error', msg: `계약서 ${String(b && b.what || '').slice(0, 30)} - ${String(e && e.message || e).slice(0, 160)}`, detail: { what: String(b && b.what || '').slice(0, 30), stack: (await import('./_sys.js')).글가림(String(e && e.stack || '').split('\n').slice(0, 4).join(' | ')).slice(0, 400) } }).catch(() => {});
    res.status(502).json({ error: 'DB에 닿지 못했습니다' });
  }
  return true;
}

async function list(res, agent, b) {
  /* 자료 내려받기(all) - 화면 목록은 최근 200건이지만 내려받기는 모두(1,000건씩 5,000건까지). 대표만 (12-01 코드리뷰) */
  if (b && b.all === true) {
    if (agent.staff) return res.status(403).json({ error: '자료 한꺼번에 내려받기는 사무소 대표만 할 수 있습니다' });
    const 모두 = []; let more = false;
    for (let off = 0; off < 5000; off += 1000) {
      const x = await 읽기(`select=${LIST_COLS}${일정열}{track}&agent_id=eq.${agent.id}&order=created_at.asc,id.asc&limit=1000&offset=${off}`);
      if (!x.r.ok) return noTable(x.t) ? 준비중(res) : res.status(502).json({ error: '계약서 목록을 불러오지 못했습니다' });
      모두.push(...x.rows); if (x.rows.length < 1000) break; if (off === 4000) more = true;
    }
    return res.status(200).json({ ok: true, rows: 모두, ...(more ? { more: true } : {}) });
  }
  const { r, t, rows, no32 } = await 읽기(`select=${LIST_COLS}${일정열}{track}&agent_id=eq.${agent.id}&order=updated_at.desc&limit=200`);
  if (!r.ok) return noTable(t) ? 준비중(res) : res.status(502).json({ error: '계약서 목록을 불러오지 못했습니다' });
  return res.status(200).json({ ok: true, rows, ...(no32 ? { need32: true } : {}) });
}

async function one(res, agent, b) {
  const id = String(b.id || '');
  if (!UUID.test(id)) return res.status(400).json({ error: '어느 계약서인지 알 수 없습니다' });
  const { r, t, rows, no32 } = await 읽기(`select=${LIST_COLS},doc{track}&id=eq.${id}&agent_id=eq.${agent.id}&limit=1`);
  if (!r.ok) return noTable(t) ? 준비중(res) : res.status(502).json({ error: '계약서를 불러오지 못했습니다' });
  if (!rows.length) return res.status(404).json({ error: '내 계약서가 아니거나 지워진 계약서입니다' });
  return res.status(200).json({ ok: true, row: rows[0], dh: 내용지문(rows[0].doc), ...(no32 ? { need32: true } : {}) });
}

/* 저장된 내용의 지문 - 두 사람(또는 PC 와 휴대폰)이 같은 초안을 열어 두고 차례로 저장하면 앞사람이 고친 것이 말없이 사라졌다 (2026-12-23).
   updated_at 은 일정 체크만 해도 바뀌어 쓰지 않는다. DB 에서 읽은 내용으로만 만들어 양쪽이 같다 */
const 가지런히 = v => Array.isArray(v) ? v.map(가지런히) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, 가지런히(v[k])])) : v;
export const 내용지문 = doc => crypto.createHash('sha256').update(JSON.stringify(가지런히(doc ?? null)), 'utf8').digest('hex').slice(0, 24);

async function save(res, agent, user, b) {
  const form = String(b.form || '');
  const doc = b.doc;
  const why = docCheck(form, doc);
  if (why) return res.status(400).json({ error: why });
  const body = { form, schema: CT_SCHEMA, title: titleOf(b, doc), doc };

  if (b.id) {
    const id = String(b.id);
    if (!UUID.test(id)) return res.status(400).json({ error: '어느 계약서인지 알 수 없습니다' });
    /* 화면이 마지막으로 본 지문(dh)을 보냈으면, 그 뒤로 내용이 바뀌지 않았을 때만 저장한다. 안 보낸 옛 화면은 전처럼 받는다 */
    let 그대로 = '';
    if (/^[0-9a-f]{24}$/.test(String(b.dh || ''))) {
      const 앞 = await db('bk_contract', `select=doc,updated_at&id=eq.${id}&agent_id=eq.${agent.id}&status=eq.draft&limit=1`);
      if (!앞.r.ok) return noTable(앞.t) ? 준비중(res) : res.status(502).json({ error: '저장하지 못했습니다' });
      if (앞.rows.length) {
        if (내용지문(앞.rows[0].doc) !== b.dh) return res.status(409).json({ error: '다른 곳에서 이 계약서를 먼저 고쳤습니다', conflict: true });
        if (앞.rows[0].updated_at) 그대로 = `&updated_at=eq.${encodeURIComponent(앞.rows[0].updated_at)}`;
      }
    }
    /* 작성 중인 내 계약서만 고친다. 확정본이면 0행이 나온다 */
    const { r, t, rows } = await db('bk_contract', `id=eq.${id}&agent_id=eq.${agent.id}&status=eq.draft${그대로}`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(body),
    });
    if (!r.ok) return noTable(t) ? 준비중(res) : res.status(502).json({ error: '저장하지 못했습니다' });
    if (!rows.length) return res.status(409).json({ error: 그대로 ? '방금 이 계약서가 바뀌었습니다 - 한 번 더 저장해 주세요' : '확정본이거나 지워진 계약서라 고칠 수 없습니다 - 새 판을 만드세요' });
    return res.status(200).json({ ok: true, id, updated_at: rows[0].updated_at, dh: 내용지문(rows[0].doc) });
  }

  /* 갱신계약 - 앞 계약서는 내 것일 때만 잇는다. 앞 계약서는 건드리지 않는다(새 행) */
  let prev = null;
  if (UUID.test(String(b.prev_id || ''))) {
    const p = await db('bk_contract', `select=id&id=eq.${b.prev_id}&agent_id=eq.${agent.id}&limit=1`);
    if (p.r.ok && p.rows.length) prev = b.prev_id;
  }
  /* 연결된 제안은 내 제안일 때만 잇는다 - 남의 제안 번호를 적어 와도 그 손님과 엮이지 않게 */
  let proposal = null;
  if (UUID.test(String(b.proposal_id || ''))) {
    const p = await db('bk_proposal', `select=id&id=eq.${b.proposal_id}&agent_id=eq.${agent.id}&limit=1`);
    if (p.r.ok && p.rows.length) proposal = b.proposal_id;
  }
  const { r, t, rows } = await db('bk_contract', '', {
    method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ ...body, agent_id: agent.id, agent_user: user.id, proposal_id: proposal, ...(prev ? { prev_id: prev } : {}) }),
  });
  if (!r.ok) return noTable(t) ? 준비중(res) : res.status(502).json({ error: '저장하지 못했습니다' });
  return res.status(200).json({ ok: true, id: rows[0] && rows[0].id, updated_at: rows[0] && rows[0].updated_at, ...(rows[0] && rows[0].doc ? { dh: 내용지문(rows[0].doc) } : {}) });
}

/* 확정본으로 저장 - 지금 저장된 doc 의 지문을 서버가 내고 잠근다.
   화면이 보낸 지문을 믿지 않는다. 저장되지 않은 고침이 있으면 화면이 먼저 저장한다. */
async function seal(res, agent, b) {
  const id = String(b.id || '');
  if (!UUID.test(id)) return res.status(400).json({ error: '어느 계약서인지 알 수 없습니다' });
  const got = await db('bk_contract', `select=id,status,doc,updated_at&id=eq.${id}&agent_id=eq.${agent.id}&limit=1`);
  if (!got.r.ok) return noTable(got.t) ? 준비중(res) : res.status(502).json({ error: '계약서를 불러오지 못했습니다' });
  const row = got.rows[0];
  if (!row) return res.status(404).json({ error: '내 계약서가 아니거나 지워진 계약서입니다' });
  if (row.status === 'sealed') return res.status(409).json({ error: '이미 확정본입니다' });
  const why = docCheck(row.doc && row.doc.form, row.doc) || 확정필수(row.doc && row.doc.form, row.doc);
  if (why) return res.status(400).json({ error: why });

  /* 읽은 뒤 다른 창에서 저장이 들어오면 지문과 잠기는 doc 이 어긋난다 -
     읽었을 때의 updated_at 그대로일 때만 잠근다(저장하면 트리거가 updated_at 을 바꾼다) */
  const sha256 = 지문(row.doc);
  const { r, rows } = await db('bk_contract',
    `id=eq.${id}&agent_id=eq.${agent.id}&status=eq.draft&updated_at=eq.${encodeURIComponent(row.updated_at || '')}`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ status: 'sealed', sealed_at: new Date().toISOString(), sha256 }),
  });
  if (!r.ok) return res.status(502).json({ error: '확정본으로 저장하지 못했습니다' });
  if (!rows.length) return res.status(409).json({ error: '그 사이 다른 곳에서 고쳐졌거나 확정·삭제됐습니다 - 다시 열어 확인해 주세요' });
  return res.status(200).json({ ok: true, sealed_at: rows[0].sealed_at, sha256 });
}

/* 확정본을 고쳐야 하면 그 판을 그대로 두고 새 판(작성 중)을 만든다 */
/* ── 확정 전 초안 공유 (2026-11-05 파트너 리뷰) ── 보기 전용 링크. 표 = 계약서 번호 · 기한(7일) · 서명.
   서명 열쇠는 서버 비밀값에서 나온다(BK_SECRET_KEY 가 바뀌면 나간 링크가 모두 죽는다). 전화번호는 가려서 보인다.
   확정본은 공유하지 않는다 - 초안을 미리 보여 주는 길이다 */
const 초안열쇠 = () => crypto.createHash('sha256').update('bk-draft|' + String(process.env.BK_SECRET_KEY || ''), 'utf8').digest();
/* 표 = D2.번호.기한.링크번호.서명 - 링크번호(track.shareN)를 올리면 그 계약서의 나간 링크만 끊긴다(2026-11-05 리뷰) */
const 초안서명 = (id, until, n) => crypto.createHmac('sha256', 초안열쇠()).update(`${id}.${until}.${n}`).digest('base64url');
export function 초안표(id, n = 0, 지금 = Date.now()) { const until = 지금 + 7 * 864e5; return `D2.${id}.${until}.${n}.${초안서명(id, until, n)}`; }
export function 초안표읽기(tok, 지금 = Date.now()) {
  const m = /^D2\.([0-9a-f-]{36})\.(\d{13})\.(\d{1,6})\.([A-Za-z0-9_-]{43})$/.exec(String(tok || ''));
  if (!m || !UUID.test(m[1]) || +m[2] < 지금) return null;
  return sameSecret(m[4], 초안서명(m[1], m[2], m[3])) ? { id: m[1], until: +m[2], n: +m[3] } : null;
}
const 번호가림 = v => { const d = String(v || '').replace(/[^0-9]/g, ''); return d.length >= 7 ? `${d.slice(0, 3)}-****-${d.slice(-4)}` : (v ? '****' : ''); };
/* 글 안의 휴대전화 번호도 가린다(특약에 적은 연락처 등) */
/* 휴대전화 · 일반전화 · 계좌처럼 보이는 긴 숫자(숫자 9자리 이상, 사이에 - 나 빈칸)는 끝 4자리만 남긴다. 금액(쉼표)은 건드리지 않는다 */
const 글번호가림 = s => String(s)
  .replace(/01[016789][\s.-]?\d{3,4}[\s.-]?\d{4}/g, m => 번호가림(m))
  .replace(/\d[\d -]{7,}\d/g, m => { const d = m.replace(/\D/g, ''); return d.length >= 9 && /[\s-]|^\d{9,}$/.test(m) ? `****${d.slice(-4)}` : m; });
export function 초안가림(doc) {
  const d = JSON.parse(JSON.stringify(doc || {}));
  const 가림 = p => { if (!p || typeof p !== 'object') return; if ('phone' in p) p.phone = 번호가림(p.phone);
    delete p.birth; (p.co || []).forEach(가림); if (p.proxy) 가림(p.proxy); };
  Object.values(d.parties || {}).forEach(가림);
  if (Array.isArray(d.specials)) d.specials = d.specials.map(t => 글번호가림(t));
  delete d.src; delete d.edited; delete d.safe;   /* 전세 안전 점검(2026-11-22)은 중개사만 */
  /* 등기부 소유자 · 권리 칸(이름 · 생년월일 · 주소가 든다)은 손님 화면 · 초안 링크로 내보내지 않는다 (2026-11-25 보안점검) */
  if (d.ex && typeof d.ex === 'object') { for (const k of ['ownLand', 'ownBld', 'etcLand', 'etcBld']) delete d.ex[k]; }
  return d;
}
async function share(res, agent, b) {
  const id = String(b.id || '');
  if (!UUID.test(id)) return res.status(400).json({ error: '어느 계약서인지 알 수 없습니다' });
  const got = await 읽기(`select=id,status,form{track}&id=eq.${id}&agent_id=eq.${agent.id}&limit=1`);
  if (!got.r.ok) return noTable(got.t) ? 준비중(res) : res.status(502).json({ error: '계약서를 불러오지 못했습니다' });
  if (!got.rows.length) return res.status(404).json({ error: '내 계약서가 아니거나 지워진 계약서입니다' });
  if (got.rows[0].status === 'sealed') return res.status(409).json({ error: '확정본은 인쇄해서 드리세요 - 초안 공유는 작성 중인 계약서만 됩니다' });
  /* 확인·설명서는 당사자 생년월일·권리관계가 많이 든다 - 링크로 내보내지 않는다(2026-11-05 리뷰) */
  if (String(got.rows[0].form || '').startsWith('explain')) return res.status(409).json({ error: '확인·설명서는 초안 링크로 보내지 않습니다 - 만나서 설명하고 교부해 주세요' });
  const n = (trackCheck((got.rows[0] || {}).track || {}) || {}).shareN || 0;
  const tok = 초안표(id, n);
  return res.status(200).json({ ok: true, token: tok, until: +tok.split('.')[2] });
}
/* ── 계약 뒤 손님 안내 (2026-11-22) ── 확정본만. 표 = G1.번호.기한.링크번호.서명. 링크 번호는 초안 링크와 같은 track.shareN - 끊기도 contract-share-cut.
   기한은 잔금일 60일 뒤(이미 지났으면 오늘부터 60일), 길어도 오늘부터 1년. 당사자 이름 · 연락처 · 금액은 내보내지 않는다 */
const 안내열쇠 = () => crypto.createHash('sha256').update('bk-guide|' + String(process.env.BK_SECRET_KEY || ''), 'utf8').digest();
const 안내서명 = (id, until, n) => crypto.createHmac('sha256', 안내열쇠()).update(`${id}.${until}.${n}`).digest('base64url');
export function 안내표(id, n, until) { return `G1.${id}.${until}.${n}.${안내서명(id, until, n)}`; }
export function 안내표읽기(tok, 지금 = Date.now()) {
  const m = /^G1\.([0-9a-f-]{36})\.(\d{13})\.(\d{1,6})\.([A-Za-z0-9_-]{43})$/.exec(String(tok || ''));
  if (!m || !UUID.test(m[1]) || +m[2] < 지금) return null;
  return sameSecret(m[4], 안내서명(m[1], m[2], m[3])) ? { id: m[1], until: +m[2], n: +m[3] } : null;
}
export function 안내기한(bd, 지금 = Date.now()) {
  const 잔 = Date.parse(String(bd || '') + 'T23:59:59+09:00');
  return Math.min((isNaN(잔) ? 지금 : Math.max(잔, 지금)) + 60 * 864e5, 지금 + 365 * 864e5);
}
const 안내잔금 = (doc, t) => 날만((t || {}).balanceDate) || 날만(((doc || {}).deal || {}).balanceDate);
export function 안내자료(row) {
  const d = row.doc || {}, D = d.deal || {}, P = d.property || {}, B = d.broker || {}, t = trackCheck(row.track || {}) || {};
  const mids = +D.mid > 0 ? [날만(t.midDate) || 날만(D.midDate), +D.mid2 > 0 ? 날만(D.mid2Date) : '', ...(+D.mid2 > 0 && Array.isArray(D.mids) ? D.mids.map(x => x && +x.amt > 0 ? 날만(x.date) : '') : [])].filter(Boolean).slice(0, 5) : [];
  /* 할 일 갈래 (11-24 손님 쪽 점검) - home 주거 · shop 상가 · etc 토지 · 입목재단 등 · '' 모름(예전 계약서). 전입신고 · 임대차 신고는 주거만 */
  const sub = String(d.sub || '').trim(), use = ['home', 'biz', 'land', 'etc'].includes(d.use) ? d.use : '';
  const kind = row.form === 'home-lease' ? 'home' : row.form === 'shop-lease' ? 'shop' : use === 'home' ? 'home' : use === 'biz' ? 'shop' : use ? 'etc'
    : 신고대상('lease', { sub }) ? 'home' : /상가|점포|사무|공장|창고|건물|센터/.test(sub) ? 'shop' : /^(토지|대지|임야|전|답|과수원|잡종지)$/.test(sub) ? 'etc' : '';
  const 몇 = d.multi && Array.isArray(d.items) ? d.items.length : 0;
  return { form: row.form, deal: ['jeonse', 'monthly', 'yearly'].includes(D.type) ? D.type : '', kind, use, sub: sub.slice(0, 20),
    ec: d.ec === 1 ? 1 : 0, priv: d.priv ? 1 : 0, multi: 몇 > 1 ? 1 : 0,
    addr: ([P.show || P.road || '', P.detail || ''].map(v => String(v).trim()).filter(Boolean).join(' ') + (몇 > 1 ? ` 외 ${몇 - 1}건` : '')).slice(0, 200),
    cd: 날만(d.contractDate), bd: 안내잔금(d, t), mids, from: 날만((d.period || {}).from), to: 날만((d.period || {}).to),
    office: { name: String(B.office || '').slice(0, 60), phone: String(B.phone || '').slice(0, 30) } };
}
async function guide(res, agent, b) {
  const id = String(b.id || '');
  if (!UUID.test(id)) return res.status(400).json({ error: '어느 계약서인지 알 수 없습니다' });
  const got = await 읽기(`select=id,status,form,doc{track}&id=eq.${id}&agent_id=eq.${agent.id}&limit=1`);
  if (!got.r.ok) return noTable(got.t) ? 준비중(res) : res.status(502).json({ error: '계약서를 불러오지 못했습니다' });
  if (!got.rows.length) return res.status(404).json({ error: '내 계약서가 아니거나 지워진 계약서입니다' });
  const row = got.rows[0];
  if (String(row.form || '').startsWith('explain')) return res.status(409).json({ error: '확인·설명서는 안내 링크로 보내지 않습니다' });
  if (row.status !== 'sealed') return res.status(409).json({ error: '확정본으로 저장한 뒤 보낼 수 있습니다' });
  const n = (trackCheck(row.track || {}) || {}).shareN || 0, until = 안내기한(안내잔금(row.doc, row.track));
  return res.status(200).json({ ok: true, token: 안내표(id, n, until), until });
}
/* ── 확정본 보관본 (2026-11-22) ── 확정하면 화면이 그 모습(인쇄 모양 HTML)을 보내고, 서버가 DB 의 확정 내용 · 지문과 함께 bk-files 의 keep/사무소/계약서.json 에 한 부 둔다.
   한 번만 쓴다(덮지 않는다). 중개사가 영구 삭제하면 함께 지운다(del). SQL 0046 전이면 저장소가 json 을 받지 않아 need 를 알린다 */
const 보관경로 = (사무소, 계약) => `keep/${사무소}/${계약}.json`;
const 보관저장소 = p => `${process.env.BK_URL}/storage/v1/${p}`;
const 보관열쇠 = () => ({ apikey: process.env.BK_SECRET_KEY, Authorization: 'Bearer ' + process.env.BK_SECRET_KEY });
async function keep(res, agent, b) {
  const id = String(b.id || '');
  /* 스크립트 · on 속성 · javascript: 주소는 걷어 낸다 - 인쇄 모양만 남긴다(2026-11-23 코드리뷰). 보는 쪽도 CSP 로 막는다 */
  const html = String(b.html || '').replace(/<script[\s\S]*?<\/script\s*>/gi, '').replace(/<\/?script[^>]*>/gi, '').replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '').replace(/(href|src|action)\s*=\s*(["']?)\s*javascript:/gi, '$1=$2#');
  if (!UUID.test(id)) return res.status(400).json({ error: '어느 계약서인지 알 수 없습니다' });
  if (!html || Buffer.byteLength(html, 'utf8') > 2.5 * 1024 * 1024) return res.status(400).json({ error: '보관할 내용이 비었거나 너무 큽니다' });
  const got = await 읽기(`select=id,status,form,title,sealed_at,sha256,doc{track}&id=eq.${id}&agent_id=eq.${agent.id}&limit=1`);
  if (!got.r.ok) return res.status(502).json({ error: '계약서를 불러오지 못했습니다' });
  const row = got.rows[0];
  if (!row) return res.status(404).json({ error: '내 계약서가 아니거나 지워진 계약서입니다' });
  if (row.status !== 'sealed') return res.status(409).json({ error: '확정본만 보관합니다' });
  if ((trackCheck(row.track || {}) || {}).keep) return res.status(200).json({ ok: true, already: true });
  const 속 = JSON.stringify({ v: 1, id, form: row.form, title: row.title || '', sealed_at: row.sealed_at, sha256: row.sha256 || '', at: new Date().toISOString(), doc: row.doc, html });
  /* 당사자 · 소유자가 든 내용이라 통째로 잠근다(2026-11-23 코드리뷰). 열쇠가 없으면(개발) 그대로 */
  const { 잠그기: 잠금, 암호켜짐: 켜짐 } = await import('./_crypto.js');
  const 몸 = 켜짐() ? JSON.stringify({ v: 2, id, enc: 잠금(속) }) : 속;
  const r = await fetch(보관저장소(`object/bk-files/${보관경로(agent.id, id)}`), { method: 'POST', headers: { ...보관열쇠(), 'Content-Type': 'application/json', 'x-upsert': 'false' }, body: 몸 }).catch(() => null);
  if (!r) return res.status(502).json({ error: '보관하지 못했습니다' });
  if (!r.ok) { const t = await r.text().catch(() => ''); if (!/already exists|Duplicate|409/i.test(t)) return res.status(/mime|not supported|bucket/i.test(t) ? 409 : 502).json(/mime|not supported|bucket/i.test(t) ? { error: '보관 저장소를 준비 중입니다', need: '0046' } : { error: '보관하지 못했습니다' }); }
  const 오늘 = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const z = await 링크번호지켜쓰기(id, agent, (n, 지금) => ({ ...지금, keep: 오늘 }));
  return res.status(200).json({ ok: true, keep: 오늘, ...(z.track ? { track: z.track } : {}) });
}
async function keepGet(res, agent, b) {
  const id = String(b.id || '');
  if (!UUID.test(id)) return res.status(400).json({ error: '어느 계약서인지 알 수 없습니다' });
  const r = await fetch(보관저장소(`object/authenticated/bk-files/${보관경로(agent.id, id)}`), { headers: 보관열쇠() }).catch(() => null);
  if (!r || !r.ok) return res.status(404).json({ error: '보관본이 없습니다' });
  let j = await r.json().catch(() => null);
  if (j && j.enc) { try { const { 풀기: 풂 } = await import('./_crypto.js'); j = JSON.parse(풂(j.enc)); } catch { j = null; } }
  if (!j || j.id !== id) return res.status(404).json({ error: '보관본을 읽지 못했습니다' });
  return res.status(200).json({ ok: true, title: j.title, sealed_at: j.sealed_at, sha256: j.sha256, at: j.at, html: j.html });
}
/* 공개 읽기 - 로그인 없이 표만으로. IP 마다 10분에 60번 */
export async function guideRead(req, res) {
  if (overLimit('guide:' + ipOf(req), 60, 600e3)) return res.status(429).json({ error: '잠시 뒤 다시 열어 주세요' });
  const t = 안내표읽기(req.query && req.query.guide);
  if (!t) return res.status(404).json({ error: '링크가 맞지 않거나 기한이 지났습니다 - 중개사무소에 다시 받아 주세요' });
  const got = await 읽기(`select=id,agent_id,form,status,doc{track}&id=eq.${t.id}&limit=1`);
  if (!got.r.ok || !got.rows.length) return res.status(404).json({ error: '계약서를 찾지 못했습니다 - 지워졌을 수 있습니다' });
  const row = got.rows[0], tr = trackCheck(row.track || {}) || {};
  if ((tr.shareN || 0) !== t.n || row.status !== 'sealed' || tr.trash || String(row.form || '').startsWith('explain'))
    return res.status(404).json({ error: '중개사무소가 이 링크를 끊었습니다 - 새 링크를 받아 주세요' });
  await 열람남김(t, 'g', row.track);
  /* 손님 상담 카카오톡 채널 (2026-11-24 대표님) - 사무소 설정에 있으면 '카카오톡 채널로 상담' 단추 */
  const 자료 = 안내자료(row);
  try { const a = await db('bk_agent', `select=kc:settings->>kakaoCh&id=eq.${row.agent_id}&limit=1`);
    const kc = String(((a.rows || [])[0] || {}).kc || '').trim();
    if (/^https:\/\/pf\.kakao\.com\/_[A-Za-z0-9]{3,40}(\/chat)?$/.test(kc)) 자료.office.kakaoCh = kc; } catch {}
  return res.status(200).json({ ok: true, until: t.until, ...자료 });
}
/* 링크 열람 남기기 (2026-11-22) - 마지막으로 연 때(한국 시각, 분까지) · 횟수. 한 시간 안에 다시 연 것은 쓰지 않는다(새로고침마다 쓰지 않게). 실패해도 보기는 그대로 */
async function 열람남김(t, k, track) {
  try {
    const 지금시 = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 16), 전 = ((trackCheck(track || {}) || {}).seen || {})[k];
    if (전 && Date.parse(지금시 + ':00Z') - Date.parse(전 + ':00Z') < 3600e3) return;
    await 링크번호지켜쓰기(t.id, null, (n, 지금) => n !== t.n ? { 거절: '끊긴 링크', code: 404 } : { ...지금, seen: { ...(지금.seen || {}), [k]: 지금시, [k + 'n']: ((지금.seen || {})[k + 'n'] || 0) + 1 } });
  } catch { /* 넘어간다 */ }
}
/* 나간 초안 링크 끊기 - 서버가 지금 링크 번호를 읽어 하나 올린다. 성공해야 화면이 '끊었습니다' 라고 한다 */
async function shareCut(res, agent, b) {
  const id = String(b.id || '');
  if (!UUID.test(id)) return res.status(400).json({ error: '어느 계약서인지 알 수 없습니다' });
  const z = await 링크번호지켜쓰기(id, agent, (n, 지금) => ({ ...지금, shareN: n + 1 }));
  if (z.res) return z.res(res, '링크를 끊지 못했습니다');
  return res.status(200).json({ ok: true, track: z.track });
}
/* 공개 읽기 - 로그인 없이 표만으로. IP 마다 10분에 60번 */
export async function draftRead(req, res) {
  if (overLimit('draft:' + ipOf(req), 60, 600e3)) return res.status(429).json({ error: '잠시 뒤 다시 열어 주세요' });
  const t = 초안표읽기(req.query && req.query.draft);
  if (!t) return res.status(404).json({ error: '링크가 맞지 않거나 기한(7일)이 지났습니다 - 중개사무소에 다시 받아 주세요' });
  const got = await 읽기(`select=id,form,title,status,updated_at,doc{track}&id=eq.${t.id}&limit=1`);
  if (!got.r.ok || !got.rows.length) return res.status(404).json({ error: '계약서를 찾지 못했습니다 - 지워졌을 수 있습니다' });
  const row = got.rows[0];
  const 지금번호 = (trackCheck(row.track || {}) || {}).shareN || 0;
  /* 휴지통에 넣은 계약서는 링크도 닫는다 (2026-12-23) */
  if ((row.track || {}).trash) return res.status(404).json({ error: '계약서를 찾지 못했습니다 - 지워졌을 수 있습니다' });
  if (지금번호 !== t.n || String(row.form || '').startsWith('explain')) return res.status(404).json({ error: '중개사무소가 이 링크를 끊었습니다 - 새 링크를 받아 주세요' });
  await 열람남김(t, 'd', row.track);
  /* 확정됐으면 내용은 내보내지 않는다 - 최종본은 중개사무소가 인쇄해서 준다 */
  if (row.status === 'sealed') return res.status(200).json({ ok: true, until: t.until, form: row.form, status: 'sealed' });
  return res.status(200).json({ ok: true, until: t.until, form: row.form, status: row.status, updated_at: row.updated_at, doc: 초안가림(row.doc) });
}

/* 초안 의견 남기기 (2026-11-06 · 파트너 기획 [111]) - 초안 링크를 받은 손님 · 공동중개 사무소가 로그인 없이.
   표(서명 · 기한 · 링크 번호)가 맞고 작성 중일 때만. IP 마다 10분에 10번, 한 계약서에 50개까지. 서로의 의견은 보여 주지 않는다 */
export async function draftNote(req, res, b) {
  if (overLimit('draftnote:' + ipOf(req), 10, 600e3)) return res.status(429).json({ error: '잠시 뒤 다시 보내 주세요' });
  const t = 초안표읽기(req.query && req.query.draft);
  if (!t) return res.status(404).json({ error: '링크가 맞지 않거나 기한(7일)이 지났습니다 - 중개사무소에 다시 받아 주세요' });
  const who = String(b.who || ''), text = String(b.text || '').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim().slice(0, 500), name = String(b.name || '').trim().slice(0, 20);
  if (!의견누구.includes(who)) return res.status(400).json({ error: '어느 분이신지 골라 주세요' });
  if (!text) return res.status(400).json({ error: '의견을 적어 주세요' });
  if (주민번호있나(text) || 주민번호있나(name)) return res.status(400).json({ error: '주민등록번호는 적지 말아 주세요' });
  const 새 = { i: crypto.randomBytes(5).toString('hex'), at: new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 19), who, name, text };
  const z = await 링크번호지켜쓰기(t.id, null, (n, 지금, row) => {
    if (n !== t.n) return { 거절: '중개사무소가 이 링크를 끊었습니다 - 새 링크를 받아 주세요', code: 404 };
    if (row && row.status === 'sealed') return { 거절: '이미 확정본으로 저장된 계약서입니다 - 중개사무소에 직접 말씀해 주세요', code: 409 };
    const 있던 = 지금.notes || [];
    if (있던.length >= 의견최대) return { 거절: '의견이 많이 쌓였습니다 - 중개사무소에 직접 말씀해 주세요', code: 409 };
    return { ...지금, notes: [...있던, 새] };
  });
  if (z.res) return z.res(res, '의견을 보내지 못했습니다');
  return res.status(200).json({ ok: true });
}
/* 받은 의견 - 모두 읽음(read-all) · 하나 지우기(del) */
async function note(res, agent, b) {
  const id = String(b.id || '');
  if (!UUID.test(id)) return res.status(400).json({ error: '어느 계약서인지 알 수 없습니다' });
  const op = b.op === 'del' ? 'del' : 'read-all', i = String(b.i || '');
  const z = await 링크번호지켜쓰기(id, agent, (n, 지금) => ({ ...지금,
    notes: (지금.notes || []).filter(x => op !== 'del' || x.i !== i).map(x => op === 'read-all' ? { ...x, read: true } : x) }));
  if (z.res) return z.res(res, '의견을 고치지 못했습니다');
  return res.status(200).json({ ok: true, track: z.track });
}

async function revise(res, agent, user, b) {
  const id = String(b.id || '');
  if (!UUID.test(id)) return res.status(400).json({ error: '어느 계약서인지 알 수 없습니다' });
  const got = await db('bk_contract', `select=id,form,title,doc,proposal_id&id=eq.${id}&agent_id=eq.${agent.id}&limit=1`);
  if (!got.r.ok) return noTable(got.t) ? 준비중(res) : res.status(502).json({ error: '계약서를 불러오지 못했습니다' });
  const old = got.rows[0];
  if (!old) return res.status(404).json({ error: '내 계약서가 아니거나 지워진 계약서입니다' });
  const { r, rows } = await db('bk_contract', '', {
    method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ form: old.form, schema: CT_SCHEMA, title: old.title, doc: old.doc,
      agent_id: agent.id, agent_user: user.id, prev_id: old.id, proposal_id: old.proposal_id }),
  });
  if (!r.ok) return res.status(502).json({ error: '새 판을 만들지 못했습니다' });
  return res.status(200).json({ ok: true, id: rows[0] && rows[0].id });
}

/* '신고 마침' - 확정본에서 바꿀 수 있는 유일한 칸(0031 트리거가 이것만 통과시킨다).
   on:false 면 되돌린다(잘못 눌렀을 때). 이 표시가 있으면 기한 알림이 멈춘다. */
async function reported(res, agent, b) {
  const id = String(b.id || '');
  if (!UUID.test(id)) return res.status(400).json({ error: '어느 계약서인지 알 수 없습니다' });
  const at = b.on === false ? null : new Date().toISOString();
  const { r, t, rows } = await db('bk_contract',
    `id=eq.${id}&agent_id=eq.${agent.id}&status=eq.sealed&form=in.(${CT_REPORT_FORMS.join(',')})`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ reported_at: at }),
    });
  if (!r.ok) return noTable(t) ? 준비중(res) : res.status(502).json({ error: '표시하지 못했습니다' });
  if (!rows.length) return res.status(409).json({ error: '확정본으로 저장한 매매·주택임대차 계약서만 표시할 수 있습니다' });
  return res.status(200).json({ ok: true, reported_at: at });
}

/* 신고 기한 - 계약일 다음 날부터 세어 30일째(초일 불산입). 날짜는 한국 날짜로 센다 */
export const 한국오늘 = (now = Date.now()) => new Date(now + 9 * 3600e3).toISOString().slice(0, 10);
export function 신고남은날(contractDate, 오늘 = 한국오늘()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(contractDate || ''))) return null;
  const 기한 = Date.parse(contractDate + 'T00:00:00Z') + 30 * 864e5;
  return { 기한: new Date(기한).toISOString().slice(0, 10), 남음: Math.round((기한 - Date.parse(오늘 + 'T00:00:00Z')) / 864e5) };
}
/* ── 계약 일정·알림 (2026-10-30 대표님 '카카오 알림설정') ──────────────────────────────
   일정: 토지거래허가 약정일 · 토지거래허가 승인 예정일(신청일 포함 15영업일) · 계약일 · 중도금 · 잔금 ·
         실거래(임대차) 신고 기한(계약일 + 30일) · 법무사 예약(잔금일 7~10영업일 전 - 중개사마다 바꿀 수 있다).
   체크: 잔금안내(이체한도·준비서류) · 토지거래허가 신청 · 신고 마침(reported_at).
   일정·체크는 계약서 본문(doc)이 아니라 track 칸에 둔다 - 확정본이어도 날짜는 바뀌고 체크는 늘어난다
   (0032 트리거가 확정본에서도 track 만은 통과시킨다).
   화면(비버노크_프로토타입.html)에 같은 규칙이 한 벌 더 있다 - 검사(계약서.mjs)가 둘을 맞춰 본다. */

/* 관공서 공휴일 - 「관공서의 공휴일에 관한 규정」, 대체공휴일 포함. 노동절(5/1)·제헌절(7/17)은 2026년부터 들어갔다.
   2028년은 월력요항 발표 전이라 잠정이다(국회의원 선거일 4/12 포함). 해마다 다음 해 월력요항(6월께)과
   임시공휴일 지정 때 고친다 - 남은 기간이 석 달 아래로 줄면 검사가 알린다. */
export const 공휴일 = new Set([
  '2026-01-01', '2026-02-16', '2026-02-17', '2026-02-18', '2026-03-01', '2026-03-02', '2026-05-01', '2026-05-05',
  '2026-05-24', '2026-05-25', '2026-06-03', '2026-06-06', '2026-07-17', '2026-08-15', '2026-08-17', '2026-09-24',
  '2026-09-25', '2026-09-26', '2026-10-03', '2026-10-05', '2026-10-09', '2026-12-25',
  '2027-01-01', '2027-02-06', '2027-02-07', '2027-02-08', '2027-02-09', '2027-03-01', '2027-05-01', '2027-05-03',
  '2027-05-05', '2027-05-13', '2027-06-06', '2027-07-17', '2027-07-19', '2027-08-15', '2027-08-16', '2027-09-14',
  '2027-09-15', '2027-09-16', '2027-10-03', '2027-10-04', '2027-10-09', '2027-10-11', '2027-12-25', '2027-12-27',
  '2028-01-01', '2028-01-26', '2028-01-27', '2028-01-28', '2028-03-01', '2028-04-12', '2028-05-01', '2028-05-02',
  '2028-05-05', '2028-06-06', '2028-07-17', '2028-08-15', '2028-10-02', '2028-10-03', '2028-10-04', '2028-10-05',
  '2028-10-09', '2028-12-25',
]);
export const 공휴일끝 = '2028-12-31';
const 날꼴 = /^\d{4}-\d{2}-\d{2}$/;
const 날만 = v => 날꼴.test(String(v || '')) ? String(v) : '';
export const 날더하기 = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const 날차 = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
export const 영업일인가 = d => { const w = new Date(d + 'T00:00:00Z').getUTCDay(); return w !== 0 && w !== 6 && !공휴일.has(d); };
/* 민원 처리기간처럼 센다 - 첫날을 넣고 토요일·공휴일은 뺀다(민원 처리에 관한 법률 제19조). 신청일이 쉬는 날이면 다음 영업일이 첫날 */
export function 영업일째(시작, n) {
  let d = 시작, k = 0;
  for (let i = 0; i < 400; i++, d = 날더하기(d, 1)) if (영업일인가(d) && ++k === n) return d;
  return '';
}
/* 기준일 n영업일 전 - 기준일 자체는 세지 않는다 */
export function 영업일전(기준, n) {
  let d = 기준, k = 0;
  for (let i = 0; i < 400 && k < n; i++) { d = 날더하기(d, -1); if (영업일인가(d)) k++; }
  return d;
}
export const 날짜글 = d => { const t = new Date(d + 'T00:00:00Z');
  return `${t.getUTCFullYear()}. ${t.getUTCMonth() + 1}. ${t.getUTCDate()}.(${'일월화수목금토'[t.getUTCDay()]})`; };

export const 알림종류 = { permitDue: '토지거래허가 약정일', permitExpect: '토지거래허가 승인 예정일', contract: '계약일', mid: '중도금',
  balance: '잔금', report: '실거래신고 기한', lawyer: '법무사 예약', expiry: '임대차 만기 6개월 전', settle: '잔금 완료 확인', prep: '잔금 준비물 안내',
  rcpt: '현금영수증 발행 확인', ins: '공제 만료', edu: '연수교육 기한', regchk: '잔금 전 등기 확인' };
/* 며칠 전 아침에 알리는가 - 0 은 당일. 법무사 예약은 예약할 때가 시작되는 날(잔금 b영업일 전) 한 번 */
export const 알림날 = { permitDue: [3, 0], permitExpect: [0], contract: [1, 0], mid: [3, 0], balance: [7, 3, 0], report: [7, 3, 1, 0], lawyer: [0], expiry: [0], settle: [0], prep: [0], rcpt: [0], ins: [30, 7, 0], edu: [60, 30, 7, 0], regchk: [0] };
/* 임대차 만기 6개월 전 - 갱신 의사를 물을 때(파트너 리뷰 2026-11-05). 임대차·전대차만, 한 번 */
export const 임대차양식 = ['home-lease', 'shop-lease', 'lease', 'sublease'];
export function 달빼기(d, n) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || '')); if (!m) return '';
  const t = new Date(Date.UTC(+m[1], +m[2] - 1 - n, 1));
  const 끝날 = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(+m[3], 끝날));
  return t.toISOString().slice(0, 10);
}
/* 중개사 알림 설정 - 받는 곳(카카오톡·메일) · 끈 항목 · 법무사 예약 시점(잔금 a~b영업일 전, 기본 7~10) */
export function 알림설정(x) {
  const o = x && typeof x === 'object' ? x : {};
  const 범위 = v => { const n = Math.round(+v); return n >= 1 && n <= 20 ? n : 0; };
  let [a, b] = Array.isArray(o.lawyer) ? [범위(o.lawyer[0]), 범위(o.lawyer[1])] : [7, 10];
  if (!a || !b) [a, b] = [7, 10];
  if (a > b) [a, b] = [b, a];
  /* 잔금 완료 확인 끝 시각(2026-11-10 파트너 기획 '종료 시각은 사무소별') - 16~23시, 기본 19시. 그때까지 완료가 아니면 잔금 지연 */
  const 끝 = Math.round(+o.settleEnd);
  /* 사무소 의무 (2026-11-22) - 공제(보증) 만료일 · 마지막 실무 · 연수교육 이수일. 날짜 모양만 받는다 */
  const 날 = v => 날꼴.test(String(v || '')) ? String(v) : '', du = o.duty && typeof o.duty === 'object' ? o.duty : {};
  return { kakao: o.kakao !== false, mail: o.mail !== false,
    off: [...new Set((Array.isArray(o.off) ? o.off : []).filter(k => Object.hasOwn(알림종류, k)))], lawyer: [a, b], settleEnd: 끝 >= 16 && 끝 <= 23 ? 끝 : 19,
    autoArch: o.autoArch === true,   /* 완료 · 취소 건 3개월 뒤 자동 보관함(2026-11-10 파트너 기획) */
    duty: { insTo: 날(du.insTo), eduAt: 날(du.eduAt) } };
}
/* 사무소 의무 일정 - 공제 만료일 · 연수교육 기한(마지막 이수일 + 2년). 화면 ct의무일정과 같은 규칙 */
export function 의무일정(설정 = 알림설정()) {
  const d = 설정.duty || {}, out = [];
  if (d.insTo) out.push({ k: 'ins', 이름: 알림종류.ins, 날: d.insTo, 메모: '공제(보증)가 끝나면 중개를 할 수 없습니다 - 갱신하고 새 증서를 서식 자료실에 올려 주세요' });
  if (d.eduAt) out.push({ k: 'edu', 이름: 알림종류.edu, 날: 달빼기(d.eduAt, -24), 메모: `마지막 교육 ${d.eduAt} - 2년마다 연수교육을 받아야 합니다. 받으면 이수일을 고쳐 주세요` });
  return out;
}
/* 계약 하나의 일정·체크(track). 날짜 칸은 ISO 날짜만, 나머지는 켜짐/꺼짐만 받는다 - 다른 것은 버린다 */
/* arch · trash (2026-11-10 대표님 결정 1번) - 보관함으로 내린 날 · 휴지통에 넣은 날. 확정본은 휴지통까지만, 작성 중은 휴지통 30일 뒤 지운다 */
/* signDate (2026-11-17 파트너 D14 '계약체결일') - 일반 매매 · 임대차는 계약금 일부가 들어온 날(토지거래허가는 계약일과 같아 따로 적지 않는다) */
/* rcpt (2026-11-22 사무소 의무 달력) - 현금영수증을 발행한 날. regAt (2026-11-23) - 잔금 전 등기를 다시 본 날 · feeAt - 중개보수 받은 날 · askAt - 갱신 의사를 물은 날 */
const TRACK_DATES = ['permitDue', 'permitApplied', 'midDate', 'balanceDate', 'guideAt', 'permitPaid', 'permitAgreed', 'permitOk', 'piAt', 'arch', 'trash', 'signDate', 'rcpt', 'regAt', 'feeAt', 'askAt', 'docOpen'];   /* docOpen - 손님 화면에 계약서 공개한 날(11-24) */
export const 진행상태 = { ready: '준비', doing: '진행중', done: '완료', hold: '보류', cancel: '취소' };
export const 현장사진최대 = 20;
export function 현장사진값(x) {
  const out = [], 본 = new Set();
  for (const v of Array.isArray(x) ? x : []) {
    if (!v || !/^[a-z0-9]{8,20}$/.test(String(v.i)) || 본.has(v.i)) continue;
    본.add(v.i); out.push({ i: v.i, at: String(v.at || '').slice(0, 19), ...(v.k ? { k: String(v.k).replace(/[\u0000-\u001f<>]/g, ' ').slice(0, 30) } : {}) });
    if (out.length >= 현장사진최대) break;
  }
  return out;
}
export function trackCheck(t) {
  if (!t || typeof t !== 'object' || Array.isArray(t)) return null;
  const out = {};
  for (const k of TRACK_DATES) {
    const v = t[k] == null ? '' : String(t[k]);
    if (v && !날꼴.test(v)) return null;
    if (v) out[k] = v;
  }
  if (t.permit === true) out.permit = true;
  /* 허가 약정금 (2026-11-17 파트너 D14 '약정일 · 약정금') - 원, 정수 */
  if (Number.isFinite(+t.agreedAmt) && +t.agreedAmt > 0 && +t.agreedAmt < 1e13) out.agreedAmt = Math.round(+t.agreedAmt);
  if (t.off === true) out.off = true;
  /* 진행 상태(파트너 리뷰 '계약현황') - 준비 · 진행중 · 완료 · 보류 · 취소, 한방 입력 완료(기록용 체크) */
  if (Object.hasOwn(진행상태, t.state)) out.state = t.state;
  /* 초안 링크 번호 - 올리면 그 계약서의 나간 링크가 모두 끊긴다 */
  if (Number.isInteger(t.shareN) && t.shareN > 0 && t.shareN < 1e6) out.shareN = t.shareN;
  if (t.hb === true) out.hb = true;
  /* 상대 사무소와 날짜 · 금액을 나누는 공유 코드(2026-11-17) - 서버만 만들고 지운다(track 저장은 이 칸을 못 바꾼다) */
  if (typeof t.xcode === 'string' && XCODE.test(t.xcode)) out.xcode = t.xcode;
  /* 전자계약으로 진행(파트너 기획 [137] - 금리 우대 대상 관리용 표시) */
  if (t.ec === true) out.ec = true;
  /* 중개보수 (2026-11-23 보수 장부) - 확인·설명서에 없을 때 직접 적은 금액(원) · 잔금 전 등기 다시 본 결과 한 줄 */
  if (Number.isFinite(+t.fee) && +t.fee > 0 && +t.fee < 1e11) out.fee = Math.round(+t.fee);
  if (typeof t.regNote === 'string' && t.regNote.trim() && !주민번호있나(t.regNote)) out.regNote = t.regNote.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 300);
  /* 링크 열람 (2026-11-22) - 초안 링크(d) · 손님 안내 링크(g)를 마지막으로 연 때와 횟수. 서버만 쓴다(화면 저장은 이 칸을 못 바꾼다) */
  if (t.seen && typeof t.seen === 'object') { const s = {};
    for (const k of ['d', 'g']) { if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(t.seen[k] || ''))) s[k] = t.seen[k]; const n = t.seen[k + 'n']; if (Number.isInteger(n) && n > 0 && n < 1e6) s[k + 'n'] = n; }
    if (Object.keys(s).length) out.seen = s; }
  /* 확정본 보관본을 둔 날 (2026-11-22) - 서버만 쓴다 */
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(t.keep || ''))) out.keep = t.keep;
  const x = 부속값(t.extra);
  if (x) out.extra = x;
  /* 판 번호 - track 을 쓸 때마다 하나 올린다. 읽은 판 그대로일 때만 쓴다(중개사 저장 · 초안 의견이 서로 지우지 않게) */
  if (Number.isInteger(t.tv) && t.tv > 0 && t.tv < 1e9) out.tv = t.tv;
  /* 현장 체크리스트 사진 (2026-11-12 파트너 기획 '사무소 보관') - [{ i, at, k? }] 20장. 파일은 bk-files field/사무소/계약서/번호.jpg */
  const 사진 = 현장사진값(t.fpics);
  if (사진.length) out.fpics = 사진;
  /* 초안 의견 (2026-11-06 · 파트너 기획 [111] '의견 남기기') - 초안 링크로 연 손님 · 공동중개 사무소가 남긴다 */
  const 의견 = 의견들(t.notes);
  if (의견.length) out.notes = 의견;
  /* 계약진행 대화방 (2026-11-06 · api/_room.js) - 링크 번호 n 과 자리마다 들어온 손님 계정 */
  const 방 = 방값(t.room);
  if (방) out.room = 방;
  return out;
}
const 방자리 = ['seller', 'buyer', 'lessor', 'lessee', 'sublessor', 'subtenant', 'assignor', 'assignee'];
export function 방값(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const out = { n: Number.isInteger(x.n) && x.n >= 0 && x.n < 1e6 ? x.n : 0 };
  for (const k of 방자리) { const v = x[k];
    if (v && /^[0-9a-f-]{36}$/.test(String(v.uid || ''))) out[k] = { uid: v.uid, at: String(v.at || '').slice(0, 19) }; }
  /* 자리마다 끊은 횟수(c) - 한 손님을 내보내도 다른 당사자의 초대 링크는 살아 있게 (2026-11-07) */
  if (x.c && typeof x.c === 'object' && !Array.isArray(x.c)) { const c = {};
    for (const k of 방자리) if (Number.isInteger(x.c[k]) && x.c[k] > 0 && x.c[k] < 1e6) c[k] = x.c[k];
    if (Object.keys(c).length) out.c = c; }
  /* 대리인 (2026-11-10 파트너 기획 '대화방에 손님 대리인 1명') - 자리마다 한 분(p), 대리인 링크만 끊은 횟수(pc) */
  if (x.p && typeof x.p === 'object' && !Array.isArray(x.p)) { const p = {};
    for (const k of 방자리) { const v = x.p[k]; if (v && /^[0-9a-f-]{36}$/.test(String(v.uid || ''))) p[k] = { uid: v.uid, at: String(v.at || '').slice(0, 19) }; }
    if (Object.keys(p).length) out.p = p; }
  if (x.pc && typeof x.pc === 'object' && !Array.isArray(x.pc)) { const c = {};
    for (const k of 방자리) if (Number.isInteger(x.pc[k]) && x.pc[k] > 0 && x.pc[k] < 1e6) c[k] = x.pc[k];
    if (Object.keys(c).length) out.pc = c; }
  return out;
}
export const 의견누구 = ['매도인', '매수인', '임대인', '임차인', '전대인', '전차인', '양도인', '양수인', '공동중개 사무소', '기타'];
export const 의견최대 = 50;
export function 의견들(x) {
  const out = [];
  for (const n of Array.isArray(x) ? x : []) {
    if (!n || !/^[0-9a-f]{10}$/.test(String(n.i)) || !의견누구.includes(n.who)) continue;
    const text = 부속글(n.text, 500); if (!text) continue;
    out.push({ i: n.i, at: String(n.at || '').slice(0, 19), who: n.who, name: 부속글(n.name, 20), text, ...(n.read === true ? { read: true } : {}) });
    if (out.length >= 의견최대) break;
  }
  return out;
}
/* 부속 서류(2026-11-05 파트너 리뷰) - 잔금정산서 금액 · 추가 항목 · 물품 인계 목록. 확정본이어도 적는다(track 안).
   금액은 0 초과 정수, 글은 짧게 자르고, 주민등록번호 모양이 든 글은 버린다 */
const 부속돈 = v => { const n = Math.round(+v); return Number.isFinite(n) && n > 0 && n < 1e13 ? n : 0; };
const 부속글 = (v, n) => { const s = String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n); return 주민번호있나(s) ? '' : s; };
export function 부속값(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const o = {};
  for (const k of ['fee', 'prepaid', 'ltm']) { const n = 부속돈(x[k]); if (n) o[k] = n; }
  if (x.dayOwner === 'a') o.dayOwner = 'a';
  if (x.dirs && typeof x.dirs === 'object') {
    const d = {};
    for (const k of ['prepaid', 'ltm', 'fee', 'rent']) if (x.dirs[k] === '-' || x.dirs[k] === '+') d[k] = x.dirs[k];
    if (Object.keys(d).length) o.dirs = d;
  }
  /* 일할 두 줄(관리비 · 차임)의 이름 - 화면에서 고친 이름이 저장 뒤 되돌아가지 않게(2026-11-18 점검) */
  if (x.names && typeof x.names === 'object') {
    const n = {};
    for (const k of ['fee', 'rent']) { const v = 부속글(x.names[k], 30); if (v) n[k] = v; }
    if (Object.keys(n).length) o.names = n;
  }
  const adds = (Array.isArray(x.adds) ? x.adds : []).slice(0, 10)
    .map(a => ({ n: 부속글(a && a.n, 30), amt: 부속돈(a && a.amt), dir: a && a.dir === '-' ? '-' : '+' }));
  if (adds.length) o.adds = adds;
  if (x.itemsSet === true) {
    o.itemsSet = true;
    o.items = (Array.isArray(x.items) ? x.items : []).slice(0, 30)
      .map(a => ({ n: 부속글(a && a.n, 30), q: 부속글(a && a.q, 10), s: 부속글(a && a.s, 40) })).filter(a => a.n);
  }
  if (x.attach === true) o.attach = true;
  return Object.keys(o).length ? o : null;
}

/* 계약체결 문자 (2026-11-05 파트너 리뷰) - 사무소 문자 틀(settings.smsTpl)과 보낸 기록(settings.smsLog).
   틀: [{ id, name(14자), text(2000자), hidden }] 20개까지 - 통째로 받는다(한 사람이 고치는 작은 목록).
   기록: [{ id, at, tpl, vals, none, a, b }] 최근 30개 - 계좌 칸과 주민번호 모양 글은 버린다(계좌번호는 어디에도 저장하지 않는다) */
export const 문자틀최대 = 20, 문자기록최대 = 30;
const 문자번호 = /^[a-z0-9-]{1,24}$/;
export function 문자틀들(x) {
  const 본 = new Set(), out = [];
  for (const t of Array.isArray(x) ? x : []) {
    if (!t || typeof t !== 'object' || !문자번호.test(String(t.id)) || 본.has(t.id)) continue;
    const name = String(t.name == null ? '' : t.name).replace(/\s+/g, ' ').trim().slice(0, 14);
    const text = String(t.text == null ? '' : t.text).replace(/\r\n?/g, '\n').trim().slice(0, 2000);
    if (!name || !text || 주민번호있나(text)) continue;
    본.add(t.id);
    out.push({ id: t.id, name, text, ...(t.hidden === true ? { hidden: true } : {}) });
    if (out.length >= 문자틀최대) break;
  }
  return out;
}
const 문자값들 = v => {
  const o = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return o;
  for (const [k0, x] of Object.entries(v).slice(0, 40)) {
    const k = String(k0).slice(0, 20);
    if (!k || /계좌/.test(k)) continue;
    if (typeof x === 'number' && Number.isFinite(x) && x >= 0 && x < 1e13) o[k] = Math.round(x);
    else if (typeof x === 'string') { const s = x.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 200); if (s && !주민번호있나(s)) o[k] = s; }
  }
  return o;
};
export function 문자기록들(x) {
  const out = [];
  for (const e of Array.isArray(x) ? x : []) {
    if (!e || typeof e !== 'object' || !/^[0-9a-f]{12}$/.test(String(e.id))) continue;
    out.push({ id: e.id, at: 날시꼴(e.at) ? e.at : '', tpl: String(e.tpl || '').slice(0, 14), vals: 문자값들(e.vals),
      none: (Array.isArray(e.none) ? e.none : []).map(k => String(k).slice(0, 20)).slice(0, 10), a: e.a === true, b: e.b === true });
    if (out.length >= 문자기록최대) break;
  }
  return out;
}
const 날시꼴 = v => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(String(v || ''));
/* 하나 고치기 - op: tpls(틀 통째) · log-add · log-set(동의 표시) · log-del. 돌려주는 값 { tpls, log } 또는 { error, code } */
export function 문자고침(settings, b, 지금 = new Date()) {
  const s = settings || {}, op = b && b.op;
  let tpls = 문자틀들(s.smsTpl), log = 문자기록들(s.smsLog);
  if (op === 'tpls') {
    if (!Array.isArray(b.tpls)) return { error: '문자 틀이 비어 있습니다', code: 400 };
    if (b.tpls.some(t => t && 주민번호있나(String(t.text || '')))) return { error: '주민등록번호가 든 문자 틀은 저장하지 않습니다', code: 400 };
    tpls = 문자틀들(b.tpls);
  } else if (op === 'log-add') {
    const e = b.entry || {}, vals = 문자값들(e.vals), tpl = String(e.tpl || '').slice(0, 14);
    const none = (Array.isArray(e.none) ? e.none : []).map(k => String(k).slice(0, 20)).slice(0, 10);
    const at = new Date(지금.getTime() + 9 * 3600e3).toISOString().slice(0, 19);
    /* 같은 틀·목적물을 10분 안에 다시 보내면 그 줄을 고친다 */
    const 앞 = log[0];
    if (앞 && 앞.tpl === tpl && (앞.vals.목적물 || '') === (vals.목적물 || '') && Date.parse(at + 'Z') - Date.parse(앞.at + 'Z') < 600e3)
      log = [{ ...앞, at, vals, none }, ...log.slice(1)];
    else log = [{ id: crypto.randomBytes(6).toString('hex'), at, tpl, vals, none, a: false, b: false }, ...log].slice(0, 문자기록최대);
  } else if (op === 'log-set' || op === 'log-del') {
    const id = String(b.id == null ? '' : b.id);
    if (!log.some(e => e.id === id)) return { error: '이미 지운 기록입니다', code: 404 };
    log = op === 'log-del' ? log.filter(e => e.id !== id) : log.map(e => e.id === id ? { ...e, a: b.a === true, b: b.b === true } : e);
  } else return { error: '알 수 없는 요청입니다', code: 400 };
  return { tpls, log };
}

/* 자주 쓰는 단지 (2026-11-05 파트너 리뷰) - 확인·설명서 입지·관리·비선호시설·환경조건 값(settings.complexes).
   [{ id, name(40자), road(120자), at, v:{ 칸: 글 | 수 | 글 목록 } }] 50곳까지. 칸 이름은 영문 낱말만, 글은 200자, 주민번호 모양은 버린다 */
export const 단지최대 = 50;
const 단지값 = v => {
  const o = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return o;
  for (const [k, x] of Object.entries(v).slice(0, 80)) {
    if (!/^[A-Za-z][A-Za-z0-9]{0,30}$/.test(k)) continue;
    if (typeof x === 'number' && Number.isFinite(x) && x >= 0 && x < 1e13) o[k] = x;
    else if (typeof x === 'string') { const s = x.trim().slice(0, 200); if (s && !주민번호있나(s)) o[k] = s; }
    else if (Array.isArray(x)) { const a = x.filter(y => typeof y === 'string').map(y => y.slice(0, 40)).slice(0, 12); if (a.length) o[k] = a; }
  }
  return o;
};
export function 단지들(x) {
  const out = [], 본 = new Set();
  for (const d of Array.isArray(x) ? x : []) {
    if (!d || !/^[0-9a-f]{12}$/.test(String(d.id)) || 본.has(d.id)) continue;
    const name = String(d.name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name) continue;
    본.add(d.id);
    out.push({ id: d.id, name, road: String(d.road || '').replace(/\s+/g, ' ').trim().slice(0, 120), at: String(d.at || '').slice(0, 19), v: 단지값(d.v) });
    if (out.length >= 단지최대) break;
  }
  return out;
}
/* put - 같은 이름이면 덮어쓰고 맨 앞으로 · del */
export function 단지고침(list, b, 지금 = new Date()) {
  let L = 단지들(list);
  if (b && b.op === 'put') {
    const name = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 40), v = 단지값(b.v);
    if (!name) return { error: '단지 이름이 비어 있습니다', code: 400 };
    if (!Object.keys(v).length) return { error: '저장할 칸이 없습니다', code: 400 };
    const 앞 = L.find(d => d.name === name);
    const at = new Date(지금.getTime() + 9 * 3600e3).toISOString().slice(0, 19);
    const 새 = { id: 앞 ? 앞.id : crypto.randomBytes(6).toString('hex'), name, road: String(b.road || '').replace(/\s+/g, ' ').trim().slice(0, 120), at, v };
    L = [새, ...L.filter(d => d.name !== name)].slice(0, 단지최대);
    return { list: L };
  }
  if (b && b.op === 'del') return { list: L.filter(d => d.id !== String(b.id || '')) };
  return { error: '알 수 없는 요청입니다', code: 400 };
}

/* 내 특약 문구함 (2026-10-30 대표님 - 자주 쓰는 특약을 매매·임대차·갱신계약 등으로 나눠 저장해 두고 불러 쓴다) - bk_agent.settings.phrases.
   [{ id, g(묶음), t(문구), tag(저장한 계약서의 세부 종류 - '아파트') }]. 화면의 CT_특약묶음 과 같은 묶음.
   주민등록번호가 든 문구는 받지 않는다 - 저장한 문구는 다른 계약서에 그대로 옮겨 가기 때문이다 */
export const 특약묶음 = { sale: '매매', lease: '임대차', renew: '갱신계약', etc: '기타' };
export const 특약문구최대 = 200, 특약글최대 = 1000;
const 문구번호 = /^[0-9a-f]{12}$/;
const 문구글 = v => String(v == null ? '' : v).replace(/\r\n?/g, '\n').trim();
const 문구종류 = v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, 20);
/* 저장된 목록 다듬기 - 번호·글이 없거나 겹치는 것은 버리고, 모르는 묶음은 '기타' 로 */
export function 특약문구들(x) {
  const 본 = new Set(), out = [];
  for (const p of Array.isArray(x) ? x : []) {
    if (!p || typeof p !== 'object' || !문구번호.test(String(p.id)) || 본.has(p.id)) continue;
    const t = 문구글(p.t).slice(0, 특약글최대);
    if (!t) continue;
    본.add(p.id);
    /* base - 새 계약서를 열면 기본 특약으로 들어가는 문구(2026-11-05 파트너 리뷰) */
    out.push({ id: p.id, g: Object.hasOwn(특약묶음, p.g) ? p.g : 'etc', t, tag: 문구종류(p.tag), ...(문구종류(p.name) ? { name: 문구종류(p.name) } : {}), ...(p.base === true ? { base: true } : {}) });
    if (out.length >= 특약문구최대) break;
  }
  return out;
}
/* 넣기(add) · 고치기(set - 묶음·문구) · 지우기(del) 하나. 목록을 통째로 받아 덮으면 다른 기기에서 넣은 것이 사라진다 - 서버가 지금 목록에 하나씩 반영한다.
   돌려주는 값: { list, id } 또는 { error, code } */
export function 특약문구고침(list, b) {
  const 지금 = 특약문구들(list), op = b && b.op;
  const 글틀림 = t => !t ? '문구가 비어 있습니다' : t.length > 특약글최대 ? `특약 한 개는 ${특약글최대}자까지 저장합니다`
    : 주민번호있나(t) ? '주민등록번호가 든 문구는 저장하지 않습니다 - 다른 계약서에도 그대로 들어갑니다' : '';
  if (op === 'add') {
    const t = 문구글(b.t), g = Object.hasOwn(특약묶음, b.g) ? b.g : 'etc', 틀림 = 글틀림(t);
    if (틀림) return { error: 틀림, code: 400 };
    if (지금.some(p => p.g === g && p.t === t)) return { error: '이미 추가특약사항에 있는 문구입니다', code: 409 };
    if (지금.length >= 특약문구최대) return { error: `추가 특약은 ${특약문구최대}개까지 저장합니다 - 안 쓰는 것을 지워 주세요`, code: 400 };
    const id = crypto.randomBytes(6).toString('hex');
    return { list: [...지금, { id, g, t, tag: 문구종류(b.tag), ...(문구종류(b.name) ? { name: 문구종류(b.name) } : {}) }], id };
  }
  if (op !== 'del' && op !== 'set') return { error: '알 수 없는 요청입니다', code: 400 };
  const 그것 = 지금.find(p => p.id === String(b.id == null ? '' : b.id));
  if (!그것) return { error: '이미 지운 문구입니다', code: 404 };
  if (op === 'del') return { list: 지금.filter(p => p !== 그것) };
  const 새것 = { ...그것 };
  if (b.g != null) {
    if (!Object.hasOwn(특약묶음, b.g)) return { error: '어느 묶음인지 알 수 없습니다', code: 400 };
    새것.g = b.g;
  }
  if (b.t != null) {
    const t = 문구글(b.t), 틀림 = 글틀림(t);
    if (틀림) return { error: 틀림, code: 400 };
    새것.t = t;
  }
  /* 제목(추가1 …) - 비우면 지운다 */
  if (b.name != null) { const n = 문구종류(b.name); if (n) 새것.name = n; else delete 새것.name; }
  if (b.base === true) 새것.base = true;
  else if (b.base === false) delete 새것.base;
  return { list: 지금.map(p => p === 그것 ? 새것 : p), id: 새것.id };
}

/* 계약 하나의 일정. c = { form, sub, status, reported_at, cd(계약일), mid(중도금액), md(중도금일), bd(잔금일), track } */
export function 일정목록(c, 설정 = 알림설정()) {
  const t = c.track && typeof c.track === 'object' ? c.track : {};
  const cd = 날만(c.cd), md = 날만(t.midDate) || 날만(c.md), bd = 날만(t.balanceDate) || 날만(c.bd);
  const 신청 = 날만(t.permitApplied), out = [];
  if (날만(t.permitDue)) out.push({ k: 'permitDue', 날: 날만(t.permitDue), 메모: 신청 ? `${신청} 신청함` : '아직 신청 전입니다' });
  if (신청 && !t.permitOk) out.push({ k: 'permitExpect', 날: 영업일째(신청, 15), 메모: `${신청} 신청 · 신청일 포함 15영업일` });
  if (cd) out.push({ k: 'contract', 날: cd, 메모: '계약서 내용을 마지막으로 확인하세요' });
  if (md && +c.mid > 0) out.push({ k: 'mid', 날: md, 바뀜: !!날만(t.midDate), 메모: '중도금 금액과 입금 계좌를 확인하세요' });
  /* 2차 중도금 (2026-11-10) - 1차가 있을 때만 */
  if (날만(c.md2) && +c.mid > 0 && +c.m2 > 0) out.push({ k: 'mid', 이름: '2차 중도금', 날: 날만(c.md2), 메모: '2차 중도금 금액과 입금 계좌를 확인하세요' });
  /* 3~5차 (2026-11-17) - 2차가 있을 때만 */
  if (+c.mid > 0 && +c.m2 > 0) (Array.isArray(c.mx) ? c.mx : []).slice(0, 3).forEach((x, i) => { if (x && +x.amt > 0 && 날만(x.date)) out.push({ k: 'mid', 이름: `${i + 3}차 중도금`, 날: 날만(x.date), 메모: `${i + 3}차 중도금 금액과 입금 계좌를 확인하세요` }); });
  if (bd) out.push({ k: 'balance', 날: bd, 바뀜: !!날만(t.balanceDate),
    메모: 날만(t.guideAt) ? '잔금안내 마침 · 준비서류를 확인하세요' : '잔금안내(이체한도·준비서류) 전입니다' });
  if (cd && 신고대상(c.form, { sub: c.sub, use: c.use })) out.push({ k: 'report', 이름: 매매신고(c.form) ? '실거래신고 기한' : '임대차 신고 기한',
    날: 날더하기(cd, 30), 마침: !!c.reported_at, 메모: c.reported_at ? '신고 마침' : '부동산거래관리시스템에서 신고하세요' });
  /* 잔금 10일 전 - 매도인 · 매수인께 준비물 안내(2026-11-10 파트너 기획). 매매만, 잔금안내를 마쳤으면 마침 */
  if (bd && c.form === 'sale' && c.use !== 'etc') out.push({ k: 'prep',   /* 일반 부동산 매매만 - 분양권 · 입주권은 뺌(11-24 파트너) */ 날: 날더하기(bd, -10), 마침: !!날만(t.guideAt),
    메모: 날만(t.guideAt) ? '잔금안내 마침' : '매도인 · 매수인께 잔금 준비물을 안내하세요 - 대화방이나 문자로' });
  if (bd && ['sale', 'union'].includes(c.form)) {
    const [a, b] = 설정.lawyer;
    out.push({ k: 'lawyer', 날: 영업일전(bd, b), 끝: 영업일전(bd, a), 메모: `잔금 ${bd} 기준 ${a}~${b}영업일 전에 예약하세요` });
  }
  /* 잔금 다음 날 아침 - 진행 상태를 '완료'로 바꾸지 않았으면 묻는다(파트너 리뷰 '잔금 완료 확인'. 예약 실행이 하루 한 번이라 시간마다는 못 한다) */
  if (bd && t.state !== 'done' && t.state !== 'cancel' && t.state !== 'hold') out.push({ k: 'settle', 날: 날더하기(bd, 1), 메모: '잔금을 마쳤으면 진행 상태를 완료로 바꾸세요 - 안 끝났으면 잔금 지연입니다' });
  /* 잔금 전 등기 확인 (2026-11-23) - 잔금 3일 전 아침. 계약 뒤 근저당 · 가압류 · 소유자가 바뀌지 않았는지 다시 떼어 본다. 확정본만 */
  if (bd && c.status === 'sealed' && t.state !== 'cancel' && t.state !== 'done' && !/^explain/.test(String(c.form || ''))) out.push({ k: 'regchk', 날: 날더하기(bd, -3), 마침: !!날만(t.regAt),
    메모: 날만(t.regAt) ? `${날만(t.regAt)} 다시 봄` : '등기부를 다시 떼어 계약 때와 달라진 권리가 없는지 확인하세요 - 일정·체크에서 올리면 비교해 드립니다' });
  /* 현금영수증 (2026-11-22) - 중개업은 현금영수증 의무 발행 업종. 잔금 다음 날 아침 발행했는지 묻는다. 확정본만 */
  if (bd && c.status === 'sealed' && t.state !== 'cancel' && !/^explain/.test(String(c.form || ''))) out.push({ k: 'rcpt', 날: 날더하기(bd, 1), 마침: !!날만(t.rcpt),
    메모: 날만(t.rcpt) ? `${날만(t.rcpt)} 발행` : '중개보수를 받았으면 현금영수증을 발행하세요 - 발행했으면 일정·체크에서 표시' });
  const ex = 날만(c.ex);
  if (ex && 임대차양식.includes(c.form)) out.push({ k: 'expiry', 날: 달빼기(ex, 6), 메모: `만기 ${ex} - 임대인·임차인의 갱신 의사를 확인하세요` });
  return out.map(e => ({ 이름: 알림종류[e.k], ...e })).sort((x, y) => (x.날 > y.날) - (x.날 < y.날));
}
/* 오늘 아침 알릴 것 - 이 계약 알림을 껐거나 그 항목을 껐으면 빼고, 신고 기한은 확정본에서 신고 전일 때만 */
export function 오늘알림(c, 설정, 오늘) {
  if (c.track && c.track.off) return [];
  return 일정목록(c, 설정)
    .filter(e => !설정.off.includes(e.k) && !(e.k === 'report' && (c.status !== 'sealed' || c.reported_at)) && !((e.k === 'expiry' || e.k === 'settle' || e.k === 'prep') && c.status !== 'sealed') && !(e.k === 'prep' && e.마침) && !(e.k === 'rcpt' && e.마침) && !(e.k === 'regchk' && e.마침))
    .map(e => ({ ...e, 남음: 날차(오늘, e.날) }))
    .filter(e => (알림날[e.k] || []).includes(e.남음));
}
export const 알림제목 = e => e.k === 'lawyer' ? '법무사 예약할 때입니다'
  : `${e.이름} ${e.남음 === 0 ? '당일' : e.남음 === 1 ? '전날' : `${e.남음}일 전`}`;

/* 목록·한 장 읽기 - 일정 계산에 쓰는 날짜를 doc 에서 꺼내 같이 준다. track 칸이 아직 없으면(0032 전) 빼고 다시 읽는다 */
/* 일정 · 알림에서 뺄 계약서 (2026-11-21 코드리뷰) - 화면 ct일정뺄것 과 같은 규칙(검사/계약서.mjs 가 같은 사례로 둘을 돌려 본다).
   ① 고친 판 · 갱신계약이 확정돼 보관함 · 휴지통이 아닌 곳에 있으면 앞 판은 뺀다 - 같은 일정이 두 번 가지 않게.
   ② 고쳐 쓰는 중인 판(작성 중)은 앞 확정본이 살아 있으면 뺀다 - 확정 전까지는 앞 확정본 일정으로 알린다(전에는 새 판 초안만 만들어도 앞 확정본 알림이 끊겼다) */
const 살았나 = c => !(c && c.track && (c.track.arch || c.track.trash));
export const 갱신판인가 = c => { const id = c && c.renew && typeof c.renew === 'object' ? c.renew.id : c && c.renew; return !!id && id === c.prev_id; };
export function 일정뺄것(rows) {
  const L = rows || [], 앞 = new Set(L.filter(c => c && c.prev_id && c.status === 'sealed' && 살았나(c)).map(c => c.prev_id)), 맵 = new Map(L.map(c => [c && c.id, c]));
  for (const c of L) if (c && c.prev_id && c.status !== 'sealed' && !갱신판인가(c)) { const p = 맵.get(c.prev_id); if (p && p.status === 'sealed' && 살았나(p) && !앞.has(p.id)) 앞.add(c.id); }
  return 앞;
}
const 일정열 = ',cd:doc->>contractDate,mid:doc->deal->>mid,md:doc->deal->>midDate,m2:doc->deal->>mid2,md2:doc->deal->>mid2Date,mx:doc->deal->mids,bd:doc->deal->>balanceDate,ex:doc->period->>to';
async function 읽기(q) {
  const x = await db('bk_contract', q.replace('{track}', ',track'));
  if (x.r.ok || !/track/.test(x.t || '')) return x;
  return { ...(await db('bk_contract', q.replace('{track}', ''))), no32: true };
}
const 준비중32 = res => res.status(503).json({ error: '일정·알림 기능을 준비 중입니다 (0032 마이그레이션 필요)', need: '0032' });

/* 보관함 · 휴지통 (2026-11-10) - bin: '' (목록으로 되돌리기) · 'arch'(내리기) · 'trash'(휴지통). track 의 다른 값은 서버에 지금 있는 그대로 둔다 */
async function bin(res, agent, b) {
  const id = String(b.id || ''), 어디 = String(b.bin || '');
  if (!UUID.test(id)) return res.status(400).json({ error: '어느 계약서인지 알 수 없습니다' });
  if (!['', 'arch', 'trash'].includes(어디)) return res.status(400).json({ error: '알 수 없는 요청입니다' });
  const 오늘 = 한국오늘();
  const z = await 링크번호지켜쓰기(id, agent, (n, 지금) => { const t = { ...지금 }; delete t.arch; delete t.trash;
    if (어디) t[어디] = 오늘; if (어디 === 'trash' && 지금.arch) t.arch = 지금.arch; return t; });
  if (z.res) return z.res(res, '옮기지 못했습니다');
  return res.status(200).json({ ok: true, track: z.track });
}

/* 진행 상태만 바꾸기 (2026-11-10 대시보드 '잔금 완료하셨나요? → 완료') - track 의 다른 값은 서버에 있는 그대로 둔다 */
async function state(res, agent, b) {
  const id = String(b.id || ''), s = String(b.state || '');
  if (!UUID.test(id)) return res.status(400).json({ error: '어느 계약서인지 알 수 없습니다' });
  if (s && !Object.hasOwn(진행상태, s)) return res.status(400).json({ error: '알 수 없는 진행 상태입니다' });
  const z = await 링크번호지켜쓰기(id, agent, (n, 지금) => { const t = { ...지금 }; if (s) t.state = s; else delete t.state; return t; });
  if (z.res) return z.res(res, '진행 상태를 바꾸지 못했습니다');
  return res.status(200).json({ ok: true, track: z.track });
}

/* 일정·체크 저장 - 확정본도 된다(트리거가 track 만 통과시킨다). 내 계약서만 */
async function track(res, agent, b) {
  const id = String(b.id || '');
  if (!UUID.test(id)) return res.status(400).json({ error: '어느 계약서인지 알 수 없습니다' });
  const t = trackCheck(b.track);
  if (!t) return res.status(400).json({ error: '날짜 모양이 맞지 않습니다' });
  /* 링크 번호(shareN)는 끊기(contract-share-cut)만 올린다 - 다른 기기의 오래된 track 저장이 0 으로 되돌려
     끊은 링크가 다시 열리면 안 된다(2026-11-05 리뷰). 받은 값은 버리고 지금 값을 지킨다 */
  delete t.shareN;
  /* 초안 의견은 화면이 보낸 것으로 덮지 않는다 - 서버에 지금 있는 것을 그대로 둔다(읽음 · 지우기는 contract-note) */
  delete t.notes; delete t.tv; delete t.room; delete t.fpics; delete t.xcode; delete t.seen; delete t.keep;
  /* 읽은 링크 번호가 그대로일 때만 쓴다 - 그 사이 끊기가 번호를 올렸으면 다시 읽는다(2026-11-05 재검토) */
  const z = await 링크번호지켜쓰기(id, agent, (n, 지금) => ({ ...t, ...(지금.notes ? { notes: 지금.notes } : {}), ...(지금.room ? { room: 지금.room } : {}), ...(지금.fpics ? { fpics: 지금.fpics } : {}), ...(지금.xcode ? { xcode: 지금.xcode } : {}), ...(지금.seen ? { seen: 지금.seen } : {}), ...(지금.keep ? { keep: 지금.keep } : {}),
    ...(b.guideOff !== true && 지금.guideAt && !t.guideAt ? { guideAt: 지금.guideAt } : {}) }));   /* 잔금안내 체크를 끈 것은 guideOff 로 온다 */
  if (z.res) return z.res(res, '일정을 저장하지 못했습니다');
  return res.status(200).json({ ok: true, track: z.track });
}
/* track 을 고쳐 쓴다 - 고침(지금 링크 번호 n) 이 새 track 을 돌려준다. 링크 번호가 읽은 뒤 바뀌었으면 다시 읽어 3번까지.
   돌려주는 값: { track } 또는 { res: (res, 실패말) => 답 } */
export const track고치기 = (...a) => 링크번호지켜쓰기(...a);
async function 링크번호지켜쓰기(id, agent, 고침) {
  /* agent 가 null 이면 초안 의견(로그인 없는 쪽) - 계약서 번호만으로 찾는다 */
  const 내것 = agent ? `&agent_id=eq.${agent.id}` : '';
  for (let i = 0; i < 3; i++) {
    const got = await db('bk_contract', `select=track${agent ? '' : ',status'}&id=eq.${id}${내것}&limit=1`);
    if (!got.r.ok) { const 글 = got.t; return { res: (res, 말) => /track/.test(글 || '') ? 준비중32(res) : noTable(글) ? 준비중(res) : res.status(502).json({ error: 말 }) }; }
    if (!got.rows.length) return { res: res => res.status(404).json({ error: '내 계약서가 아니거나 지워진 계약서입니다' }) };
    const 지금 = trackCheck(got.rows[0].track || {}) || {};
    const 옛 = 지금.shareN || 0, 판 = 지금.tv || 0;
    const 받은 = 고침(옛, 지금, got.rows[0]);
    if (받은 && 받은.거절) return { res: res => res.status(받은.code || 400).json({ error: 받은.거절 }) };
    const 새 = { ...받은 };
    if (새.shareN == null && 옛) 새.shareN = 옛;
    if (!새.shareN) delete 새.shareN;
    if (!새.notes || !새.notes.length) delete 새.notes;
    새.tv = 판 + 1;
    /* 판 번호가 있으면 그것으로, 아직 없던 track(예전 것)은 링크 번호로 지킨다 */
    const 조건 = 판 ? `track->>tv=eq.${판}` : 옛 ? `track->>shareN=eq.${옛}&track->>tv=is.null` : 'or=(track.is.null,and(track->>shareN.is.null,track->>tv.is.null))';
    const { r, t: 글, rows } = await db('bk_contract', `id=eq.${id}${내것}&${조건}&select=id`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ track: 새 }),
    });
    if (!r.ok) return { res: (res, 말) => /track/.test(글 || '') ? 준비중32(res) : noTable(글) ? 준비중(res) : res.status(502).json({ error: 말 }) };
    if (rows.length) return { track: 새 };
  }
  return { res: res => res.status(409).json({ error: '다른 곳에서 같은 때 고쳐 저장하지 못했습니다 - 다시 눌러 주세요' }) };
}

/* 매일 아침 계약 일정 알림 (Vercel 예약 실행이 GET 으로 부른다 - vercel.json crons, 주소는 예전 이름 그대로).
   CRON_SECRET 이 없으면 돌지 않는다 - 아무나 불러 알림을 쏘게 두지 않는다.
   중개사 설정에 따라 카카오 알림톡은 일정 하나에 한 통, 메일은 중개사별로 하루 한 통(모아서). */
export async function reportDueCron(req, res) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !sameSecret(req.headers.authorization, `Bearer ${secret}`)) return res.status(401).json({ error: '예약 실행만 부를 수 있습니다' });
  await 공휴일더하기(공휴일);   /* 새로 정해진 임시공휴일까지 (2026-12-24) - 못 받으면 적어 둔 표로 */
  const 오늘 = 한국오늘();
  /* 확인·설명서를 뺀 계약서 - 1200일 안에 만든 것. 가장 멀리 가는 일정은 임대차 만기 6개월 전(2년 계약이면 작성 뒤 약 550일,
     4년이어도 약 1300일 전후 - 갱신하면 새 계약서가 생긴다). 전에는 400일이라 2년 임대차의 만기 알림이 나가지 않았다(2026-11-05 리뷰). 쪽으로 나눠 다 읽는다 */
  const 열 = 'id,agent_id,agent_user,form,title,status,reported_at,prev_id,renew:doc->renewOf->>id,sub:doc->>sub,use:doc->>use' + 일정열;   /* use - 입목·재단 매매는 신고 알림 끔(11-24) */   /* renew - 갱신계약인지(일정뺄것) */
  const 쪽 = 1000, rows = [];
  let 트랙 = true;
  for (let 처음 = 0; ; 처음 += 쪽) {
    const { r, t, rows: 받은 } = await db('bk_contract',
      `select=${열}${트랙 ? ',track' : ''}&form=not.like.explain*&created_at=gte.${날더하기(오늘, -1200)}&order=id&limit=${쪽}&offset=${처음}`);
    if (!r.ok && 트랙 && /track/.test(t || '')) { 트랙 = false; 처음 -= 쪽; continue; }
    if (!r.ok) return noTable(t) ? 준비중(res) : res.status(502).json({ error: '계약서를 읽지 못했습니다' });
    rows.push(...받은);
    if (받은.length < 쪽) break;
  }
  /* 확정된 새 판 · 갱신계약으로 이어 간 앞 계약서, 앞 확정본이 살아 있는 작성 중 새 판은 뺀다 - 같은 일정이 두 번 가지 않게(일정뺄것) */
  const 앞판 = 일정뺄것(rows);
  /* 보관함 · 휴지통에 넣은 계약서는 알리지 않는다(2026-11-10) */
  const 살아있음 = rows.filter(c => c.agent_id && !앞판.has(c.id) && !(c.track && (c.track.arch || c.track.trash)));
  /* 휴지통 30일이 지난 작성 중 계약서는 지운다 - 확정본은 휴지통에 남는다(지우지 않음) */
  if (트랙) {
    /* 지우기 전에 그 계약서들의 현장 사진 파일부터 지운다(2026-11-12) */
    try {
      /* 하루 500건씩 - 읽어서 사진을 지운 계약서만 지운다(나머지는 다음 날) */
      /* 대화방이 있는 계약서(체결문자 단계부터 초대 - 2026-11-13)는 지우지 않는다 - 손님과 나눈 대화 · 파일이 주인 없이 남지 않게 */
      const 갈 = await db('bk_contract', `select=id,agent_id,track&status=eq.draft&track->>trash=lt.${날더하기(오늘, -30)}&track->room=is.null&limit=500`);
      const { 파일버킷, 파일치우기 } = await import('./_forms.js');
      const 경로 = (갈.rows || []).flatMap(c => 현장사진값((c.track || {}).fpics).map(v => 현장경로(c.agent_id, c.id, v.i)));
      if (경로.length) await 파일치우기(파일버킷, 경로);
      const ids = (갈.rows || []).map(c => c.id).filter(x => UUID.test(String(x)));
      if (ids.length) await db('bk_contract', `status=eq.draft&track->>trash=lt.${날더하기(오늘, -30)}&track->room=is.null&id=in.(${ids.join(',')})`, { method: 'DELETE' });
    } catch { /* 넘어간다 - 다음 날 다시 */ }
  }
  /* 휴지통 30일이 지난 매물의 사진 파일을 지운다(물건 줄은 제안 기록 때문에 남긴다) - 0039 · 0040 전이면 넘어간다 */
  try {
    const 갈 = await db('bk_listing', `select=id,pics&status=eq.trash&closed_at=lt.${new Date(Date.now() - 30 * 864e5).toISOString()}&pics=neq.[]&limit=200`);
    if (갈.r.ok && 갈.rows.length) {
      const { 파일버킷, 버킷지우기 } = await import('./_forms.js');
      const 경로 = 갈.rows.flatMap(x => (Array.isArray(x.pics) ? x.pics : []).filter(p => typeof p === 'string' && /^listing\//.test(p)));
      /* 못 지웠으면 경로를 비우지 않는다 - 다음 날 다시 (2026-12-23) */
      if (!경로.length || await 버킷지우기(파일버킷, 경로) !== null) await db('bk_listing', `id=in.(${갈.rows.map(x => x.id).join(',')})`, { method: 'PATCH', body: JSON.stringify({ pics: [], photos: 0 }) });
    }
  } catch { /* 넘어간다 */ }
  /* 어제까지 못 지운 파일을 다시 지운다 (2026-12-23) */
  try { await (await import('./_forms.js')).남은파일치우기(); } catch { /* 넘어간다 */ }
  /* 대화방 사진 · 파일 - 잔금 뒤 1년이 지난 것을 지운다(2026-11-10 파트너 기획 '잔금 후 1년 보관') */
  let 파일지움 = 0;
  try { 파일지움 = await (await import('./_room.js')).방파일정리(오늘); } catch { /* 0036 전이면 넘어간다 */ }
  /* 7일 동안 안 열린 제안은 만료로 바꾸고 자리를 돌려준다(2026-11-11) - 0038 전이면 need 만 남긴다 */
  let 제안만료 = { 만료: 0 };
  try { 제안만료 = await (await import('./proposal.js')).미열람만료(); } catch { /* 넘어간다 */ }
  /* 중개사 - 이름·전화·알림 설정. 0032 전이면 설정 없이(모두 켬).
     settings 통째가 아니라 알림 설정만 꺼낸다 - 같은 칸에 내 특약 문구(최대 200개)가 쌓인다 */
  const ids = [...new Set(살아있음.map(c => c.agent_id))], 중개사 = new Map();
  for (let i = 0; i < ids.length; i += 100) {
    const 묶음 = ids.slice(i, i + 100).join(',');
    let x = await db('bk_agent', `select=id,name,phone,user_id,alert:settings->alert&id=in.(${묶음})`);
    if (!x.r.ok && /settings/.test(x.t || '')) x = await db('bk_agent', `select=id,name,phone,user_id&id=in.(${묶음})`);
    if (x.r.ok) for (const a of x.rows) 중개사.set(a.id, a);
  }
  /* 자동 보관 (2026-11-10 파트너 기획 '완료 · 취소 건은 3개월 뒤 자동으로 보관함으로' - 사무소가 켠 경우만).
     완료는 잔금일, 취소는 계약일에서 90일 지난 것. 한 번에 200건까지 */
  const 석달전 = 날더하기(오늘, -90);
  const 보관할 = 살아있음.filter(c => { const a = 중개사.get(c.agent_id), t = c.track || {}; if (!a || !알림설정(a.alert).autoArch) return false;
    const 잔 = 날만(t.balanceDate) || 날만(c.bd), 계 = 날만(c.cd);
    return (t.state === 'done' && 잔 && 잔 < 석달전) || (t.state === 'cancel' && 계 && 계 < 석달전); }).slice(0, 200);
  for (const c of 보관할) await 링크번호지켜쓰기(c.id, { id: c.agent_id }, (n, 지금) => ({ ...지금, arch: 오늘 })).catch(() => {});
  const 보관됨 = new Set(보관할.map(c => c.id));
  const 사람별 = new Map();
  for (const c of 살아있음.filter(c => !보관됨.has(c.id))) {
    const a = 중개사.get(c.agent_id);
    if (!a) continue;
    const 설정 = 알림설정(a.alert);
    const 오늘것 = 오늘알림(c, 설정, 오늘);
    if (!오늘것.length) continue;
    if (!사람별.has(a.id)) 사람별.set(a.id, { a, 설정, uid: a.user_id, 목록: [] });   /* 사무소 일정 전체라 대표에게 - 처음 읽힌 계약서를 쓴 직원(그만둔 분일 수도)에게 갔다 (2026-12-23) */
    사람별.get(a.id).목록.push(...오늘것.map(e => ({ ...e, title: c.title || '소재지 미입력' })));
  }
  /* 다른 사무소가 쓴 계약서(공동중개 · 2026-11-10) - 사무소 설정의 목록. 계약일 · 중도금 · 잔금만 */
  {
    const x = await db('bk_agent', `select=id,name,phone,user_id,alert:settings->alert,ext:settings->ext&settings->ext=not.is.null&limit=1000`).catch(() => null);
    const { 외부들, 외부일정, 공유합치기 } = await import('./_ext.js');
    const 사무소들 = x && x.r.ok ? x.rows : [];
    const 모든코드 = [...new Set(사무소들.flatMap(a => 외부들(a.ext).filter(e => e.link).map(e => e.link)))], 맵 = {};
    for (let i = 0; i < 모든코드.length; i += 100) Object.assign(맵, (await 공유찾기(모든코드.slice(i, i + 100)).catch(() => null)) || {});
    for (const a of 사무소들) {
      const 설정 = 알림설정(a.alert);
      const 오늘것 = 공유합치기(외부들(a.ext), 맵).stored.flatMap(e => 외부일정(e).filter(v => !설정.off.includes(v.k)).map(v => ({ ...v, 남음: 날차(오늘, v.날), title: `${e.title} (${e.ec ? '전자계약' : '공동중개'})` })))
        .filter(v => (알림날[v.k] || []).includes(v.남음));
      if (!오늘것.length) continue;
      if (!사람별.has(a.id)) 사람별.set(a.id, { a, 설정, uid: a.user_id, 목록: [] });
      const p = 사람별.get(a.id); if (!p.uid) p.uid = a.user_id;
      p.목록.push(...오늘것);
    }
  }
  /* 사무소 의무 (2026-11-22) - 공제 만료 · 연수교육 기한. 계약서가 없어도 기한을 넣은 사무소는 받는다 */
  {
    const x = await db('bk_agent', `select=id,name,phone,user_id,alert:settings->alert&settings->alert->duty=not.is.null&role=eq.agent&status=eq.approved&limit=2000`).catch(() => null);
    for (const a of (x && x.r.ok ? x.rows : [])) {
      const 설정 = 알림설정(a.alert);
      const 오늘것 = 의무일정(설정).filter(e => !설정.off.includes(e.k)).map(e => ({ ...e, 남음: 날차(오늘, e.날), title: '우리 사무소' }))
        .filter(e => (알림날[e.k] || []).includes(e.남음));
      if (!오늘것.length) continue;
      if (!사람별.has(a.id)) 사람별.set(a.id, { a, 설정, uid: a.user_id, 목록: [] });
      const p = 사람별.get(a.id); if (!p.uid) p.uid = a.user_id;
      p.목록.push(...오늘것);
    }
  }
  const 사람 = [...사람별.values()];
  for (const p of 사람) p.목록.sort((x, y) => x.남음 - y.남음 || (x.날 > y.날) - (x.날 < y.날));

  /* 카카오 알림톡 - 심사를 통과한 '계약 일정 알림' 템플릿이 있을 때만(SOLAPI_TPL_SCHEDULE). 다섯 통씩 함께 보낸다 */
  const 템플릿 = process.env.SOLAPI_TPL_SCHEDULE, 카톡 = [];
  if (템플릿) for (const { a, 설정, 목록 } of 사람) if (설정.kakao && a.phone) for (const e of 목록) {
    카톡.push({ to: a.phone, template: 템플릿, vars: { 이름: a.name || '중개사', 일정: 알림제목(e), 날짜: 날짜글(e.날), 물건: e.title.slice(0, 40), 확인: e.메모 } });
  }
  let 카톡보냄 = 0;
  for (let i = 0; i < 카톡.length; i += 5) 카톡보냄 += (await Promise.all(카톡.slice(i, i + 5).map(alimtalk))).filter(x => x && x.ok).length;

  /* 메일 - 중개사별로 하루 한 통 */
  const 받을 = 사람.filter(p => p.설정.mail && p.uid), 주소 = [];
  for (let i = 0; i < 받을.length; i += 10) 주소.push(...await Promise.all(받을.slice(i, i + 10).map(p => emailOf(p.uid))));
  const 메일 = [];
  for (const [n, p] of 받을.entries()) {
    const to = 주소[n];
    if (!to) continue;
    const 급한 = Math.min(...p.목록.map(x => x.남음)), 건 = p.목록.length;
    메일.push({ to, subject: 급한 === 0 ? `오늘 챙기실 계약 일정이 ${건}건 있습니다` : `계약 일정 ${건}건 - 가장 가까운 일정이 ${급한}일 남았습니다`,
      rows: p.목록.map(x => [알림제목(x), `${x.title} · ${날짜글(x.날)} · ${x.메모}`]),
      link: '/#/partner/contracts', cta: '계약서 열기',
      note: '받을 항목과 받는 곳(카카오톡·메일)은 계약서 › 일정·알림의 ‘알림 설정’ 에서 바꿀 수 있습니다. 신고를 마쳤으면 ‘신고 마침’ 을, 잔금안내를 했으면 체크해 주세요 - 그 알림이 멈춥니다.' });
  }
  /* notifyMany 는 한 번에 100통까지다(Resend 묶음 상한) - 100통씩 나눠 보낸다 */
  let 보냄 = 0;
  for (let i = 0; i < 메일.length; i += 100) 보냄 += (await notifyMany(req, 메일.slice(i, i + 100))).sent || 0;
  /* 시스템 기록 (2026-11-22) - 아침 점검이 '어제 아침 알림이 돌았나' 를 본다 */
  await (await import('./_sys.js')).기록('cron', { level: 보냄 < 메일.length || 카톡보냄 < 카톡.length ? 'warn' : 'info', msg: `계약 ${살아있음.length}건 · 알림 ${사람.reduce((s, p) => s + p.목록.length, 0)}건 · 메일 ${보냄}/${메일.length}통 · 알림톡 ${카톡보냄}/${카톡.length}통`,
    detail: { job: 'contract', 메일: [보냄, 메일.length], 카톡: [카톡보냄, 카톡.length] } });
  return res.status(200).json({ ok: true, 대상: 살아있음.length, 알림: 사람.reduce((s, p) => s + p.목록.length, 0), 보냄, 카톡: 카톡보냄, 파일지움, 제안만료: 제안만료.만료 || 0, ...(제안만료.need ? { need: 제안만료.need } : {}) });
}

/* 서류 판독 - 등기부등본·건축물대장·토지이용계획확인서를 읽어 칸 값을 돌려준다(_scan.js).
   서류는 저장하지 않는다 - 읽고 버린다. 값은 화면이 계약서에 옮겨 적고, 저장할 때 다시 docCheck 를 거친다 */
/* 문자 캡처 읽기는 처리방침 개정(2026-11-05) 뒤 7일이 지나야 켠다 - 2026-11-12 0시(한국) */
let 문자사진부터 = Date.parse('2026-11-11T15:00:00Z');
export const __setSmsFrom = ms => { 문자사진부터 = ms; };
/* 다른 사무소 계약서 판독 - 처리방침 개정(2026-11-17 게시) 안내 7일 뒤, 11월 24일 0시(한국)부터 */
let 계약서판독부터 = Date.parse('2026-11-23T15:00:00Z');
export const __setExtFrom = ms => { 계약서판독부터 = ms; };
async function scan(req, res, b, user) {
  /* 판독 한 번이 Anthropic 요금이다 - 계정마다 하루 30번, 한 곳(IP)에서 하루 60번까지 (2026-11-03 보안점검).
     서버리스라 인스턴스마다 따로 세는 느슨한 상한이지만, 한 계정이 끝없이 돌리는 것은 막는다 */
  const 많음 = () => res.status(429).json({ error: '오늘 서류 판독을 많이 쓰셨습니다 - 내일 다시 해 주세요', code: 'too_many_scans' });
  /* 문자 캡처는 켜기 전이면 횟수를 세기 전에 막는다(막힌 시도가 하루 상한을 깎지 않게) */
  if (b && b.mode === 'sms' && Date.now() < 문자사진부터) return res.status(403).json({ error: '캡처 사진 읽기는 11월 12일부터 씁니다(개인정보 처리방침 개정 안내 기간) - 지금은 글을 붙여 넣어 주세요', code: 'not_yet' });
  if (b && b.mode === 'ext' && Date.now() < 계약서판독부터) return res.status(403).json({ error: '계약서에서 읽기는 11월 24일부터 씁니다(개인정보 처리방침 개정 안내 기간) - 지금은 날짜 · 금액을 직접 적어 주세요', code: 'not_yet' });
  if (overLimit('scan:u:' + (user && user.id), 30, 864e5) || overLimit('scan:ip:' + ipOf(req), 60, 864e5)) return 많음();
  /* 인스턴스마다 세는 위 상한은 느슨하다 - 운영 기록 표에 남긴 판독 수를 DB 에서 한 번 더 센다(새 표 없이) */
  if (user && user.id) {
    try {
      const q = new URLSearchParams({ select: 'id', action: 'eq.contract-scan', user_id: 'eq.' + user.id,
        at: 'gte.' + new Date(Date.now() - 864e5).toISOString(), limit: '31' });
      const r = await fetch(sbUrl('bk_ops_log', q.toString()), { headers: sbHeaders() });
      if (r.ok && (await r.json()).length >= 30) return 많음();
    } catch { /* 기록을 못 읽어도 판독은 막지 않는다 - 위 상한이 남아 있다 */ }
  }
  const { scanDocs, scanSms, scanExt, ScanError } = await import('./_scan.js');
  try {
    /* 계약체결 문자 캡처 한 장 - 본문 글만 돌려준다(같은 하루 상한을 쓴다) */
    if (b.mode === 'sms') {
      const text = await scanSms(b.file);
      await logOps(req || { headers: {} }, user, { action: 'contract-scan', count: 1 });
      return res.status(200).json({ ok: true, text });
    }
    /* 다른 사무소 계약서 한 파일 - 소재지 · 거래 · 금액 · 날짜만(같은 하루 상한) */
    if (b.mode === 'ext') {
      const ext = await scanExt(b.file);
      await logOps(req || { headers: {} }, user, { action: 'contract-scan', count: 1 });
      return res.status(200).json({ ok: true, ext });
    }
    const out = await scanDocs(b.files);
    await logOps(req || { headers: {} }, user, { action: 'contract-scan', count: Array.isArray(b.files) ? b.files.length : null });
    return res.status(200).json({ ok: true, scan: out });
  } catch (e) {
    if (e instanceof ScanError) return res.status(e.status).json({ error: e.message, code: e.code, ...(e.code === 'no_key' ? { need: 'key' } : {}) });
    throw e;
  }
}

/* 현장 체크리스트 사진 (2026-11-12) - 사무소 보관용. 확정본이어도 붙인다(track 안). 손님 · 초안 링크에는 나가지 않는다 */
const 현장경로 = (사무소, 계약, i) => `field/${사무소}/${계약}/${i}.jpg`;
async function fieldPics(res, agent, b) {
  const id = String(b.id || ''); if (!UUID.test(id)) return res.status(400).json({ error: '어느 계약서인지 알 수 없습니다' });
  const got = await db('bk_contract', `select=track&id=eq.${id}&agent_id=eq.${agent.id}&limit=1`);
  if (!got.r.ok || !got.rows.length) return res.status(got.r.ok ? 404 : 502).json({ error: '계약서를 불러오지 못했습니다' });
  const L = 현장사진값(((got.rows[0].track) || {}).fpics);
  const { 사진주소 } = await import('./_pics.js');
  const 주소 = await 사진주소(L.map(v => 현장경로(agent.id, id, v.i)));
  return res.status(200).json({ ok: true, list: L.map((v, n) => ({ ...v, url: 주소[n] || '' })) });
}
async function fieldPicAdd(res, agent, b) {
  const id = String(b.id || ''); if (!UUID.test(id)) return res.status(400).json({ error: '어느 계약서인지 알 수 없습니다' });
  let buf; try { buf = Buffer.from(String(b.data || '').replace(/^data:[^,]*,/, ''), 'base64'); } catch { buf = null; }
  if (!buf || buf.length < 200) return res.status(400).json({ error: '사진이 비어 있습니다' });
  if (buf.length > 1200 * 1024) return res.status(413).json({ error: '사진이 너무 큽니다 - 다시 골라 주세요' });
  if (!(buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF)) return res.status(400).json({ error: '사진 파일(JPEG)만 올릴 수 있습니다' });
  const { 파일버킷, 버킷올리기, 버킷지우기 } = await import('./_forms.js');
  const i = Date.now().toString(36) + crypto.randomBytes(3).toString('hex'), 경로 = 현장경로(agent.id, id, i);
  const u = await 버킷올리기(파일버킷, 경로, 'jpg', buf);
  if (!u.ok) return res.status(u.need ? 503 : 502).json({ error: u.need ? '파일 저장소를 준비 중입니다' : u.error, need: u.need });
  const k = String(b.k || '').replace(/[\u0000-\u001f<>]/g, ' ').slice(0, 30);
  const z = await 링크번호지켜쓰기(id, agent, (n, 지금) => {
    const L = 현장사진값(지금.fpics);
    if (L.length >= 현장사진최대) return { 거절: `현장 사진은 ${현장사진최대}장까지 붙입니다`, code: 400 };
    return { ...지금, fpics: [...L, { i, at: new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 19), ...(k ? { k } : {}) }] };
  });
  if (z.res) { await 버킷지우기(파일버킷, [경로]).catch(() => 0); return z.res(res, '사진을 저장하지 못했습니다'); }
  return res.status(200).json({ ok: true, n: (z.track.fpics || []).length });
}
async function fieldPicDel(res, agent, b) {
  const id = String(b.id || ''), i = String(b.i || '');
  if (!UUID.test(id) || !/^[a-z0-9]{8,20}$/.test(i)) return res.status(400).json({ error: '어느 사진인지 알 수 없습니다' });
  const z = await 링크번호지켜쓰기(id, agent, (n, 지금) => ({ ...지금, fpics: 현장사진값(지금.fpics).filter(v => v.i !== i) }));
  if (z.res) return z.res(res, '사진을 지우지 못했습니다');
  const { 파일버킷, 버킷지우기 } = await import('./_forms.js');
  await 버킷지우기(파일버킷, [현장경로(agent.id, id, i)]).catch(() => 0);
  return res.status(200).json({ ok: true });
}

/* 매물 등록의 건축물대장 판독 (2026-11-12 대표님 '건축물대장도 사진이나 스캔본 인식해서 자동으로 채워').
   계약서 판독과 같은 하루 상한 · 같은 모델을 쓰고, 서류는 건축물대장(표제부 · 전유부)만 받는다. 직원 권한은 'listing'(feed.js 권한키) */
/* 처리방침에 '매물 등록' 목적을 더해 알린 뒤 7일이 지나야 켠다(문자 캡처와 같은 방식). 개정 게시일이 정해지면 이 날짜를 고친다 */
let 매물대장부터 = Date.parse('2026-11-20T15:00:00Z');   /* 처리방침 11/14 게시 + 7일 */
export const __setListingScanFrom = ms => { 매물대장부터 = ms; };
export async function listingScan(req, res, user, b) {
  if (Date.now() < 매물대장부터) return res.status(403).json({ error: '건축물대장 사진 읽기는 11월 21일부터 씁니다(개인정보 처리방침 개정 안내 기간) - 지금은 칸을 직접 적어 주세요', code: 'not_yet' });
  const files = Array.isArray(b && b.files) ? b.files : [];
  if (!files.length || files.length > 2 || !files.every(f => f && ['bld', 'bldx'].includes(f.kind))) return res.status(400).json({ error: '건축물대장(표제부 · 전유부)만 올려 주세요' });
  /* 매물에는 소유자 · 권리관계가 필요 없다 - 읽은 값에서 빼고 돌려준다 */
  const 원래 = res.json.bind(res);
  res.json = j => 원래(j && j.scan ? { ...j, scan: { ...j.scan, owners: [], rights: [], trust: false, jointCollateral: false } } : j);
  return scan(req, res, { files }, user);
}

/* 작성 중인 것만 지운다(영구 삭제). 확정본은 지우지 않는다(트리거도 막는다).
   2026-11-10 - 휴지통에 들어간 것만, 대표만 지운다(직원은 feed.js 대표만에서 막힌다) */
async function del(res, agent, b) {
  const id = String(b.id || '');
  if (!UUID.test(id)) return res.status(400).json({ error: '어느 계약서인지 알 수 없습니다' });
  if (agent.staff) return res.status(403).json({ error: '영구 삭제는 대표만 할 수 있습니다' });
  /* 손님 대화방이 열린 계약서는 지우지 않는다(2026-11-13 - 작성 중에도 초대하게 되면서). 대화 · 파일이 주인 없이 남지 않게 */
  /* 확정본 (2026-11-19 대표님 결정 '확정본은 중개사가 수동으로 삭제할 수 있음') - 저절로는 지우지 않고, 휴지통에 넣은 것만 대표가 지운다.
     DB 잠금(0045)도 휴지통에 있는 확정본만 지우게 둔다 - 0045 를 넣기 전이면 DB 가 막고, 그때는 준비 중이라고 알린다 */
  const 있나 = await db('bk_contract', `select=status,track&id=eq.${id}&agent_id=eq.${agent.id}&limit=1`);
  if (!있나.r.ok) return noTable(있나.t) ? 준비중(res) : res.status(502).json({ error: '지우지 못했습니다' });
  const 행 = (있나.rows || [])[0];
  if (!행) return res.status(404).json({ error: '계약서를 찾지 못했습니다 - 이미 지워졌을 수 있습니다' });
  if (행.track && 행.track.room) return res.status(409).json({ error: '손님 대화방이 있는 계약서는 지우지 않습니다 - 휴지통에 그대로 둡니다' });
  const 확정 = 행.status === 'sealed';
  if (확정 && !(행.track && 행.track.trash)) return res.status(409).json({ error: '확정본은 휴지통에 넣은 뒤에 지울 수 있습니다' });
  const { r, t, rows } = await db('bk_contract', `id=eq.${id}&agent_id=eq.${agent.id}&status=eq.${확정 ? 'sealed&track->>trash=not.is.null' : 'draft'}&track->room=is.null`, {
    method: 'DELETE', headers: { Prefer: 'return=representation' },
  });
  if (!r.ok) return noTable(t) ? 준비중(res) : /지울 수 없습니다/.test(String(t || '')) ? res.status(409).json({ error: '확정본 지우기는 아직 준비 중입니다 - 조금 뒤에 다시 해 주세요' }) : res.status(502).json({ error: '지우지 못했습니다' });
  if (!rows.length) return res.status(409).json({ error: '지우지 못했습니다 - 목록을 새로 고친 뒤 다시 해 주세요' });
  /* 줄이 지워진 뒤에 현장 사진 파일도 지운다(자동 삭제와 같게) - 파일 지우기가 실패해도 삭제는 끝난 것으로 본다 */
  try { const 경로 = 현장사진값((행.track || {}).fpics).map(v => 현장경로(agent.id, id, v.i));
    if (경로.length) { const { 파일버킷, 파일치우기 } = await import('./_forms.js'); await 파일치우기(파일버킷, 경로); } } catch { /* 넘어간다 */ }
  /* 확정본 보관본도 함께 지운다(2026-11-22) - 중개사가 지운 계약서를 서비스가 따로 쥐고 있지 않게 */
  if (확정) try { const { 파일버킷, 버킷지우기 } = await import('./_forms.js'); await 버킷지우기(파일버킷, [보관경로(agent.id, id)]); } catch { /* 넘어간다 */ }
  return res.status(200).json({ ok: true });
}

/* ════════ 파기 관리 (2026-11-30 한실장 결정 '모두 파기') ════════
   ① 보관 기간 - 잔금일부터 5년(매매 · 임대차 모두. 갱신계약이 있으면 같은 건 안에서 가장 늦은 잔금일).
      2026-12-08 한실장 결정(12-07 파트너 Q2): 임대차도 만기일이 아니라 잔금일. 비었으면 계약일 → 만든 날.
      계약 없이 의뢰만 한 손님(매물장부 의뢰인)은 접수일부터 3년 - feed.js 의뢰파기묶음.
   ② 저절로 지우지 않는다. 기간이 지나면 대시보드 '파기 관리' 에 띄우고, 대표가 확인한 뒤 [모두 파기] 를 누르면 그 건의 자료가 전부 지워진다.
   ③ '남기고 파기 → 보관 고객' 은 없다. ④ '확정본은 자동 삭제하지 않는다' 그대로 - 지우는 것은 사람이 누를 때뿐이다(예약 실행은 이것을 부르지 않는다).
   한 건 = prev_id(고친 판 · 갱신계약)와 확인·설명서의 contractId 로 이어진 계약서 묶음 전부.
   지우는 것: 묶음의 모든 판(작성 중 · 확정본) · 확정본 보관본(keep/) · 현장 사진(field/) · 대화방 말과 파일(room/) */
export const 파기년 = { 계약: 5, 의뢰: 3 };
export const 년더하기 = (d, n) => 달빼기(d, -12 * n);
const 만든날 = c => 날만(String((c && c.created_at) || '').slice(0, 10));
/* 보관 기간을 세는 날 - 잔금일(매매 · 임대차 모두, 2026-12-08). 비었으면 계약일 → 만든 날 차례로 */
export function 끝난날(c) {
  const t = (c && c.track) || {};
  return 날만(t.balanceDate) || 날만(c.bd) || 날만(c.cd) || 만든날(c);
}
/* 기간이 지난 건(5년이 꽉 찬 다음 날부터). rows = { id, created_at, form, title, status, prev_id, ci, cd, bd, ex, track } */
export function 파기묶음(rows, 오늘 = 한국오늘()) {
  const L = (rows || []).filter(c => c && UUID.test(String(c.id))), 맵 = new Map(L.map(c => [c.id, c])), 부모 = new Map(L.map(c => [c.id, c.id]));
  const 뿌리 = x => { while (부모.get(x) !== x) x = 부모.get(x); return x; };
  const 잇기 = (a, b) => { if (!맵.has(a) || !맵.has(b)) return; const x = 뿌리(a), y = 뿌리(b); if (x !== y) 부모.set(x, y); };
  for (const c of L) { if (c.prev_id) 잇기(c.id, c.prev_id); if (c.ci) 잇기(c.id, c.ci); }
  const 묶 = new Map();
  for (const c of L) { const r = 뿌리(c.id); if (!묶.has(r)) 묶.set(r, []); 묶.get(r).push(c); }
  const out = [];
  for (const g of 묶.values()) {
    const 본 = g.filter(c => !/^explain/.test(String(c.form || ''))), 잣대 = 본.length ? 본 : g;
    const 끝 = 잣대.map(끝난날).filter(Boolean).sort().pop();
    if (!끝) continue;
    const 기한 = 년더하기(끝, 파기년.계약);
    if (!(오늘 > 기한)) continue;
    const 대표 = 잣대.slice().sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))[0];
    out.push({ kind: 'contract', id: 대표.id, ids: g.map(c => c.id), title: 대표.title || '', form: 대표.form, lease: 임대차양식.includes(대표.form),
      끝, 기한, n: g.length, sealed: g.filter(c => c.status === 'sealed').length, room: g.some(c => c.track && c.track.room) });
  }
  return out.sort((a, b) => (a.기한 > b.기한) - (a.기한 < b.기한));
}
const 파기열 = 'id,created_at,form,title,status,prev_id,track,ci:doc->>contractId,cd:doc->>contractDate,bd:doc->deal->>balanceDate,ex:doc->period->>to';
async function 계약전부(agentId) {
  const rows = [];
  for (let 처음 = 0; 처음 < 20000; 처음 += 1000) {
    const x = await db('bk_contract', `select=${파기열}&agent_id=eq.${agentId}&order=id&limit=1000&offset=${처음}`);
    if (!x.r.ok) return noTable(x.t) ? { error: '계약서 기능을 준비 중입니다', need: '0031', code: 503 } : /track/.test(x.t || '') ? { error: '파기 관리를 준비 중입니다 (0032 마이그레이션 필요)', need: '0032', code: 503 } : { error: '계약서를 읽지 못했습니다', code: 502 };
    rows.push(...x.rows);
    if (x.rows.length < 1000) break;
  }
  return { rows };
}
export async function 파기할계약(agent, 오늘 = 한국오늘()) {
  const x = await 계약전부(agent.id);
  return x.error ? x : { rows: 파기묶음(x.rows, 오늘) };
}
const 말표없음 = t => /does not exist|PGRST205|bk_contract_msg/i.test(String(t || ''));
export async function 계약파기(agent, id, 오늘 = 한국오늘()) {
  if (!UUID.test(String(id || ''))) return { error: '어느 계약인지 알 수 없습니다', code: 400 };
  const x = await 계약전부(agent.id);
  if (x.error) return x;
  /* 서버가 기간을 다시 센다 - 화면이 보낸 번호만 믿고 지우지 않는다 */
  const g = 파기묶음(x.rows, 오늘).find(v => v.ids.includes(id));
  if (!g) return { error: '아직 보관 기간이 지나지 않았거나 이미 파기한 계약입니다 - 화면을 새로 고쳐 주세요', code: 409 };
  const 행들 = x.rows.filter(c => g.ids.includes(c.id)), ids = 행들.map(c => c.id);
  /* 1) 지울 파일 자리를 먼저 모은다(줄이 지워지면 다시 알 수 없다) - 대화방 파일 · 현장 사진 · 확정본 보관본 */
  const 경로 = [];
  for (let i = 0; i < ids.length; i += 50) {
    /* 한 번에 1,000줄까지만 온다 - 끝까지 넘겨 읽는다 (2026-12-23) */
    for (let 처음 = 0; 처음 < 50000; 처음 += 1000) {
      const m = await db('bk_contract_msg', `select=contract_id,file&contract_id=in.(${ids.slice(i, i + 50).join(',')})&file=not.is.null&order=id&limit=1000&offset=${처음}`);
      if (!m.r.ok) { if (말표없음(m.t) || /file|42703/.test(m.t || '')) break; return { error: '대화방 자료를 읽지 못했습니다 - 아무것도 지우지 않았습니다', code: 502 }; }
      for (const v of m.rows) if (v.file && v.file.id && v.file.ext && !v.file.gone) 경로.push(`room/${v.contract_id}/${v.file.id}.${v.file.ext}`);
      if (m.rows.length < 1000) break;
    }
  }
  for (const c of 행들) {
    경로.push(...현장사진값((c.track || {}).fpics).map(v => 현장경로(agent.id, c.id, v.i)));
    if (c.status === 'sealed') 경로.push(보관경로(agent.id, c.id));
  }
  /* 2) 확정본은 휴지통에 넣은 것만 지워진다(DB 잠금 0045) - 휴지통 표시를 먼저 한다 */
  const 옮김 = [];
  /* 지우기가 실패하면 휴지통 표시를 되돌린다(12-03 코드리뷰) - 파기하지 않은 확정본이 휴지통에 남지 않게 */
  const 되돌리기 = async () => { for (const cid of 옮김) await 링크번호지켜쓰기(cid, agent, (n, 지금) => { const { trash, ...남김 } = 지금; return 남김; }).catch(() => null); };
  for (const c of 행들.filter(c => c.status === 'sealed' && !(c.track && c.track.trash))) {
    const z = await 링크번호지켜쓰기(c.id, agent, (n, 지금) => ({ ...지금, trash: 오늘 }));
    if (z.res) { await 되돌리기(); return { error: '확정본을 파기 준비로 옮기지 못했습니다 - 다시 눌러 주세요', code: 502 }; }
    옮김.push(c.id);
  }
  /* 3) 계약서 줄을 한 번에 지운다. 대화방 말이 계약서를 붙잡고 있으면(외래 키) 말을 먼저 지우고 다시 */
  const 지우기 = () => db('bk_contract', `id=in.(${ids.join(',')})&agent_id=eq.${agent.id}`, { method: 'DELETE', headers: { Prefer: 'return=representation' } });
  let d = await 지우기(), 말지움 = false;
  if (!d.r.ok && /23503|foreign key/i.test(d.t || '')) {
    const m = await db('bk_contract_msg', `contract_id=in.(${ids.join(',')})`, { method: 'DELETE' });
    if (!m.r.ok && !말표없음(m.t)) { await 되돌리기(); return { error: '대화방 대화를 지우지 못했습니다 - 계약서는 그대로입니다', code: 502 }; }
    말지움 = true; d = await 지우기();
  }
  if (!d.r.ok) { await 되돌리기(); return /지울 수 없습니다/.test(d.t || '') ? { error: '확정본 파기를 준비 중입니다 (0045 마이그레이션 필요) - 아무것도 지우지 않았습니다', need: '0045', code: 503 }
    : { error: '파기하지 못했습니다 - 아무것도 지우지 않았습니다', code: 502 }; }
  if (d.rows.length !== ids.length) return { error: `${ids.length}장 중 ${d.rows.length}장만 지웠습니다 - 화면을 새로 고친 뒤 다시 눌러 주세요`, code: 409 };
  /* 4) 대화방 말(외래 키가 연쇄 삭제가 아니었으면 남아 있을 수 있다) · 파일. 파일 지우기가 실패해도 파기는 끝난 것으로 본다 */
  if (!말지움) await db('bk_contract_msg', `contract_id=in.(${ids.join(',')})`, { method: 'DELETE' }).catch(() => null);
  try { if (경로.length) { const { 파일버킷, 파일치우기 } = await import('./_forms.js'); await 파일치우기(파일버킷, 경로); } } catch { /* 넘어간다 */ }
  return { ok: true, n: ids.length, sealed: g.sealed, files: 경로.length };
}

/* ════════ 일정 달력 구독 (2026-11-10 파트너 기획 '구글 · 휴대폰 달력에 계약 일정') ════════
   사무소마다 서명한 주소(C1.사무소.번호.서명) - 휴대폰 · 구글 달력이 이 주소를 몇 시간마다 다시 읽는다.
   번호(settings.icsN)를 올리면 예전 주소는 끊긴다(대표가 '주소 바꾸기'). 로그인이 없으므로 주소를 아는 사람은 일정을 본다 - 화면이 그렇게 알린다 */
const 달력열쇠 = () => crypto.createHash('sha256').update('bk-ics|' + String(process.env.BK_SECRET_KEY || ''), 'utf8').digest();
const 달력서명 = (a, n) => crypto.createHmac('sha256', 달력열쇠()).update(`${a}.${n}`).digest('base64url').slice(0, 32);
export const 달력표 = (agentId, n = 0) => `C1.${agentId}.${n}.${달력서명(agentId, n)}`;
export function 달력표읽기(tok) {
  const m = /^C1\.([0-9a-f-]{36})\.(\d{1,6})\.([A-Za-z0-9_-]{32})$/.exec(String(tok || ''));
  if (!m || !UUID.test(m[1])) return null;
  return sameSecret(m[3], 달력서명(m[1], +m[2])) ? { a: m[1], n: +m[2] } : null;
}
const ics글 = v => String(v || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
/* 한 줄 75바이트 - 넘으면 접는다(RFC 5545). 한글은 3바이트라 글자 단위로 센다 */
function ics접기(줄) {
  const out = []; let 지금 = '', 길이 = 0;
  for (const ch of 줄) { const b = Buffer.byteLength(ch); if (길이 + b > (out.length ? 74 : 75)) { out.push(지금); 지금 = ''; 길이 = 0; } 지금 += ch; 길이 += b; }
  out.push(지금); return out.join('\r\n ');
}
const ics날 = d => d.replace(/-/g, '');
export function 달력글(이름, 일들, 지금 = new Date()) {
  const 찍 = 지금.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const 줄 = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//BeaverKnock//Contract Schedule//KO', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${ics글(이름)}`, 'X-WR-TIMEZONE:Asia/Seoul', 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H'];
  for (const e of 일들) {
    줄.push('BEGIN:VEVENT', `UID:${e.uid}@beaverknock.co.kr`, `DTSTAMP:${찍}`, `DTSTART;VALUE=DATE:${ics날(e.날)}`,
      `DTEND;VALUE=DATE:${ics날(날더하기(e.끝 || e.날, 1))}`, `SUMMARY:${ics글(e.제목)}`, `DESCRIPTION:${ics글(e.설명)}`, 'TRANSP:TRANSPARENT', 'END:VEVENT');
  }
  줄.push('END:VCALENDAR');
  return 줄.map(ics접기).join('\r\n') + '\r\n';
}
export async function icsFeed(req, res) {
  const t = 달력표읽기(req.query.ics);
  const 없음 = () => res.status(404).json({ error: '구독 주소가 맞지 않거나 바뀌었습니다 - 비버노크에서 새 주소를 받아 주세요' });
  if (!t) return 없음();
  await 공휴일더하기(공휴일);
  const a = await db('bk_agent', `select=id,office,alert:settings->alert,icsN:settings->icsN,ext:settings->ext&id=eq.${t.a}&limit=1`);
  const 사 = a.r.ok ? a.rows[0] : null;
  if (!사 || (Number.isInteger(사.icsN) ? 사.icsN : 0) !== t.n) return 없음();
  const 설정 = 알림설정(사.alert), 오늘 = 한국오늘(), 부터 = 날더하기(오늘, -90);
  const x = await 읽기(`select=id,form,title,status,reported_at,prev_id,renew:doc->renewOf->>id,sub:doc->>sub,use:doc->>use${일정열}{track}&agent_id=eq.${t.a}&form=not.like.explain*&created_at=gte.${날더하기(오늘, -1200)}&order=updated_at.desc&limit=1000`);
  if (!x.r.ok) return res.status(502).json({ error: '일정을 읽지 못했습니다' });
  const 앞판 = 일정뺄것(x.rows);
  const 일들 = [];
  for (const c of x.rows) {
    if (앞판.has(c.id) || (c.track && (c.track.arch || c.track.trash || c.track.off))) continue;
    for (const e of 일정목록(c, 설정)) {
      if (e.날 < 부터 || (e.k === 'report' && (c.status !== 'sealed' || c.reported_at)) || (['expiry', 'settle', 'prep'].includes(e.k) && c.status !== 'sealed')) continue;
      if (e.k === 'settle' && c.track && ['done', 'cancel', 'hold'].includes(c.track.state)) continue;
      일들.push({ uid: `${c.id}-${e.k}-${e.날}`, 날: e.날, 끝: e.끝 && e.끝 > e.날 ? e.끝 : '', 제목: `${e.마침 ? '[마침] ' : ''}${e.이름} · ${c.title || '소재지 미입력'}`,
        설명: `${e.메모}\n${c.status === 'sealed' ? '확정본' : '작성 중'} 계약서 - https://beaverknock.co.kr/#/partner/contract/${c.id}` });
    }
  }
  for (const e of 의무일정(설정)) if (e.날 >= 부터) 일들.push({ uid: `duty-${사.id}-${e.k}-${e.날}`, 날: e.날, 끝: '', 제목: `${e.이름} · 우리 사무소`, 설명: e.메모 });
  const { 외부들, 외부일정 } = await import('./_ext.js');
  for (const e of await 외부최신(사.ext)) for (const v of 외부일정(e)) if (v.날 >= 부터)
    일들.push({ uid: `x${e.id}-${v.k}-${v.날}`, 날: v.날, 끝: '', 제목: `${v.이름} · ${e.title} (${e.ec ? '전자계약' : '공동중개'})`, 설명: `${e.office ? e.office + ' 작성 · ' : ''}${e.ec ? '전자계약으로 쓴 계약서' : '다른 사무소가 쓴 계약서'}` });
  일들.sort((p, q) => (p.날 > q.날) - (p.날 < q.날));
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', 'inline; filename="beaverknock.ics"');
  return res.status(200).send(달력글(`비버노크 계약 일정${사.office ? ' · ' + 사.office : ''}`, 일들.slice(0, 2000)));
}
