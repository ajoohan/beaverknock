/* 조건 접수 — 브라우저 대신 여기서 저장한다.
 *
 * 이 함수를 두는 이유는 하나다: 페이지에서 Supabase 키를 없애기 위해서.
 * 예전에는 퍼블리시 키가 소스에 그대로 있어 누구나 직접 INSERT 할 수 있었다.
 * 이제 브라우저는 이 함수만 부르고, 키는 서버에만 있다.
 *
 * 필요한 환경변수
 *   BK_URL         https://xxxx.supabase.co
 *   BK_SECRET_KEY  service_role 키
 */

import crypto from 'node:crypto';
import { won } from './_notify.js';
import { notify, notifyMany, mask } from './_notify.js';
import { readIdv } from './_idv.js';
import { userFrom, sbHeaders, sbUrl } from './_auth.js';
import { scopeHits, scopeOf, anyFits } from './feed.js';
import { dbWhy } from './_dberr.js';
import { 고른곳들 } from './_match.js';

const TABLE = 'bk_demand';

/* 유형은 넷이다. 목록에 없는 값은 받지 않는다 - 화면을 우회해 들어와도 여기서 걸린다.
   갈림길은 '주거냐 아니냐' 하나뿐이고, 상가·오피스·창고의 차이는 spec 에 담긴다. */
const KINDS = ['home', 'shop', 'office', 'storage'];
const KIND_KO = { home: '주거', shop: '상가', office: '오피스', storage: '창고' };
const SPEC_KEYS = { office: ['headcount', 'bld_type'], storage: ['ceil_h', 'dock', 'temp'] };

/* 넘어온 것을 그대로 넣지 않는다 - 유형에 있는 열쇠만, 길이도 잘라서 담는다. */
function spec(kind, v) {
  const keys = SPEC_KEYS[kind];
  if (!keys || !v || typeof v !== 'object') return null;
  const out = {};
  for (const k of keys) {
    const x = v[k];
    if (x === null || x === undefined || x === '') continue;
    out[k] = typeof x === 'number' ? x : String(x).slice(0, 40);
  }
  return Object.keys(out).length ? out : null;
}
const NONHOME = k => k === 'shop' || k === 'office' || k === 'storage';

/* '그 칸이 아예 없다' 는 오류만 골라낸다.
   컬럼 이름은 not-null 위반 메시지에도 똑같이 들어 있어서, 이름만 보고 지우면
   값이 비어 실패한 칸까지 버리고 DB 기본값으로 조용히 저장해 버린다 -
   보증금을 못 받았는데 0원짜리 조건이 중개사에게 나가는 식이다. */
const NO_COLUMN = [
  /Could not find the '([a-z_]+)' column/i,          // PGRST204 (스키마 캐시)
  /column "([a-z_]+)".{0,80}?does not exist/is,      // 42703
];
function missingColumn(row, text) {
  for (const re of NO_COLUMN) {
    const m = re.exec(text);
    if (m && m[1] !== 'kind' && m[1] in row) return m[1];
  }
  return null;
}

/* 같은 인스턴스가 살아 있는 동안의 연타 방지.
   서버리스라 인스턴스가 갈리면 초기화된다 — 지속적인 차단은 아래 DB 카운트가 맡는다. */
const burst = new Map();
const BURST_WINDOW = 60_000, BURST_MAX = 3;
/* '이미 받은 전달인가' 조회의 따로 된 횟수 제한(같은 1분 창). 저장 시도 연타와 섞지 않는다 -
   섞으면 막힌 요청까지 세어져 다시 누르는 손님이 계속 갇힌다(2026-10-14). */
const LOOKUP_MAX = 10;
const lookups = new Map();

const WINDOW_MIN = 10;     // DB 기준 창
const WINDOW_MAX = 5;      // 한 IP가 10분 안에 넣을 수 있는 최대 건수

const ipHash = (ip, salt) =>
  crypto.createHash('sha256').update(String(ip) + '|' + salt).digest('hex').slice(0, 32);

function clientIp(req) {
  const f = req.headers['x-forwarded-for'];
  if (typeof f === 'string' && f) return f.split(',')[0].trim();
  return req.headers['x-real-ip'] || req.socket?.remoteAddress || 'unknown';
}

const str = (v, max = 400) => {
  const s = String(v ?? '').trim();
  return s ? s.slice(0, max) : null;
};
const int = v => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : null; };
const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
const arr = (v, max = 30) =>
  Array.isArray(v) ? v.filter(x => typeof x === 'string' && x.trim()).slice(0, max).map(x => x.trim().slice(0, 80)) : [];

/* ── 맞는 공급자에게 알린다 ──
   중개사는 정해둔 활동 조건으로, 소유자는 올려둔 물건으로 맞춘다.
   목록을 거르는 규칙과 같은 것을 쓴다 - 목록에는 보이는데 알림은 안 오면
   어느 쪽이 맞는지 알 수 없게 된다.

   한 번에 보내는 수를 막아둔다. 서버리스는 응답과 함께 접히므로 오래 끌면
   뒤쪽이 통째로 잘린다. 조건 하나에 다섯 곳이 상한인 서비스에서 서른 통이면
   충분하고, 그보다 많아지는 날이 오면 그때는 큐를 두는 것이 맞다. */
const TELL_MAX = 30;

async function tellPartners(req, d) {
  if (!process.env.RESEND_API_KEY) return;
  try {
    const q = new URLSearchParams({
      select: 'id,role,email,office,name,scope_regions,scope_kinds,scope_set,notify_paused',
      status: 'eq.approved', limit: '400',
    });
    const r = await fetch(sbUrl('bk_agent', q.toString()), { headers: sbHeaders() });
    if (!r.ok) return;                       /* 0017 전이면 칸이 없다 - 조용히 넘어간다 */
    const all = await r.json();

    const agents = [], owners = [];
    for (const a of all) {
      if (a.notify_paused || !a.email) continue;
      (a.role === 'agent' ? agents : owners).push(a);
    }

    const hit = agents.filter(a => scopeHits(scopeOf(a), d));

    /* 소유자는 올려둔 물건으로 맞춘다. 물건을 한 번에 받아와 여기서 견준다 -
       사람마다 물어보면 요청이 사람 수만큼 늘어난다. */
    if (owners.length) {
      const ids = owners.map(o => o.id);
      const lq = new URLSearchParams({
        select: 'agent_id,kind,dong,deal,dep,rent', status: 'eq.active',
        agent_id: `in.(${ids.join(',')})`, limit: '1000',
      });
      const lr = await fetch(sbUrl('bk_listing', lq.toString()), { headers: sbHeaders() });
      if (lr.ok) {
        const byOwner = new Map();
        for (const L of await lr.json()) {
          if (!byOwner.has(L.agent_id)) byOwner.set(L.agent_id, []);
          byOwner.get(L.agent_id).push(L);
        }
        for (const o of owners) if (anyFits(byOwner.get(o.id), d)) hit.push(o);
      }
    }
    if (!hit.length) return;

    const money = NONHOME(d.kind)
      ? `보증금 ${won(d.dep)} / 월 ${won(d.rent)}`
      : `${d.deal || ''} ${won(d.dep)}${d.rent ? ` / 월 ${won(d.rent)}` : ''}`.trim();
    const rows = [
      ['유형', KIND_KO[d.kind] || '주거'],
      ['지역', (d.dongs || []).join(' · ') || '-'],
      ['예산', money],
      ['남은 자리', `${d.slots_left ?? 5} / ${d.slots ?? 5}`],
    ];

    /* 이름도 연락처도 담지 않는다. 메일은 가장 허술한 통로다 -
       누가 무엇을 찾는지까지만 알리고, 나머지는 로그인해서 본다.

       한 통씩 따로 던지지 않는다. Resend 는 초당 2건이 기본 한도라
       서른 통을 동시에 던지면 대부분 429 로 조용히 버려졌다. */
    const out = await notifyMany(req, hit.slice(0, TELL_MAX).map(a => ({
      to: a.email,
      subject: `맞는 손님이 왔습니다 · ${KIND_KO[d.kind] || '주거'} · ${(d.dongs || []).join(' · ') || '하남'}`,
      rows,
      link: '/#/partner/demands',
      cta: '조건 보러 가기',
      note: '정해두신 활동 조건(소유자는 올려두신 물건)에 맞아서 보내드립니다. '
          + '손님 성함과 연락처는 손님이 연결을 누르신 뒤에 오갑니다. '
          + '알림을 멈추시려면 활동 조건 설정에서 바꾸실 수 있습니다.',
    })));
    if (!out.ok) console.error('[demand] 공급자 알림 못 보냄', out.skipped, hit.length, '명');
  } catch (e) {
    /* 알림이 접수를 무너뜨리지 않는다 */
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST 만 받습니다' });

  const { BK_URL, BK_SECRET_KEY } = process.env;
  if (!BK_URL || !BK_SECRET_KEY) {
    return res.status(503).json({
      error: '서버에 환경변수가 설정되지 않았습니다',
      need: ['BK_URL', 'BK_SECRET_KEY'].filter(k => !process.env[k]),
    });
  }

  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = null; } }
  if (!b || typeof b !== 'object') return res.status(400).json({ error: '본문을 읽지 못했습니다' });

  /* ── 사람인지 보는 세 가지 ── */
  if (str(b.website)) return res.status(200).json({ ok: true });          // 함정칸: 봇만 채운다. 조용히 성공처럼 답한다.
  if (Number(b.elapsed) < 3000) return res.status(429).json({ error: '너무 빠릅니다. 잠시 후 다시 시도해 주세요' });

  const ip = clientIp(req);
  const now = Date.now();


  /* ── 값 검사 — 화면을 우회해 들어오는 요청도 여기서 걸린다 ── */
  const kind = KINDS.includes(b.kind) ? b.kind : null;
  /* 희망 지역은 5곳까지 (2026-11-11 파트너 기획) - 넓게 걸수록 맞지 않는 중개사에게까지 간다 */
  const 고른동 = arr(b.dongs, 5);
  /* 동 말고 고른 곳(역 · 단지 · 반경 - 2026-11-14 구글 지도). 동과 합쳐 5곳까지.
     중개사에게 가는 길(활동 지역 대조)은 지금처럼 dongs 로 - 고른 곳이 든 시 · 구를 dongs 에 함께 적는다 */
  const places = 고른곳들(b.places).slice(0, Math.max(0, 5 - 고른동.length));
  const dongs = [...고른동, ...[...new Set(places.map(p => p.area).filter(Boolean))].filter(a => !고른동.includes(a))].slice(0, 10);

  /* 본인확인이 붙어 있으면 화면에서 적은 이름을 쓰지 않는다.
     처리방침에 '본인확인된 이름을 전달한다' 고 적어둔 이상, 손으로 고친 이름이
     중개사에게 나가면 안 된다. 표가 없거나 서명이 어긋나면 접수 자체를 막는다. */
  const idvOn = !!process.env.PORTONE_API_SECRET;
  const idv = idvOn ? readIdv(b.idv_token, ((await userFrom(req)) || {}).id) : null;
  if (idvOn && !idv) {
    return res.status(401).json({ error: '본인확인을 먼저 받아주세요', need_idv: true });
  }

  const name = idv ? str(idv.name, 40) : str(b.name, 40);
  const phone = idv ? idv.phone : String(b.phone ?? '').replace(/-/g, '');
  const bad =
    !kind ? '유형이 없습니다' :
    !dongs.length ? '지역을 하나 이상 골라주세요' :
    places.some(p => !p.area) ? '고른 곳의 지역(시 · 구)을 알 수 없습니다 - 다시 골라 주세요' :
    !name ? '이름이 없습니다' :
    !/^01[016789][0-9]{7,8}$/.test(phone) ? '연락처 형식이 맞지 않습니다' :
    (b.agree_third_party !== true || b.agree_multi_alert !== true) ? '필수 동의가 없습니다' :
    null;
  if (bad) return res.status(400).json({ error: bad });

  const salt = BK_SECRET_KEY.slice(0, 24);
  const iph = ipHash(ip, salt);
  const sb = p => `${BK_URL}/rest/v1/${p}`;
  const H = {
    apikey: BK_SECRET_KEY,
    Authorization: 'Bearer ' + BK_SECRET_KEY,
    'Content-Type': 'application/json',
  };

  /* ── 이미 받은 전달인가 (2026-10-13, 0029) ──
     답을 못 받은 손님이 다시 누르면 같은 번호로 온다. 빈도 제한보다 **먼저** 본다 -
     이미 저장된 것을 '잠시 후 다시' 로 막으면 손님은 또 누르고 또 막힌다.
     다만 본인확인·값 검사 **뒤에** 본다 - 그 앞에 두면 표 없는 가짜 요청도 번호만 붙이면
     빈도 제한 없이 DB 조회를 일으킨다. 진짜 재전송은 유효한 표와 같은 값을 들고 온다.
     번호는 무작위라 남의 것을 맞힐 수 없고, 답은 '받았다' 한 줄뿐이라 드러나는 것도 없다.
     0029 전이면 조회가 실패한다 - 그때는 그냥 지나간다. */
  const 요청번호 = /^[A-Za-z0-9_-]{8,64}$/.test(String(b.client_req || '')) ? String(b.client_req) : null;
  /* 조회는 따로 센다 - 본인확인 표 하나로 번호만 바꿔 가며 보내도 1분에 LOOKUP_MAX 번까지만
     DB 를 묻는다. 그 이상이면 묻지 않고 아래 저장 길로 간다(색인이 마지막으로 막는다). */
  const 조회 = (lookups.get(ip) || []).filter(t => now - t < BURST_WINDOW);
  if (요청번호 && 조회.length < LOOKUP_MAX) {
    조회.push(now); lookups.set(ip, 조회);
    if (lookups.size > 5000) lookups.clear();
    try {
      const r0 = await fetch(sb(`${TABLE}?select=id&client_req=eq.${encodeURIComponent(요청번호)}&limit=1`), { headers: H });
      if (r0.ok) {
        const prev = await r0.json();
        /* 번호도 돌려준다 - 화면의 '조건 더 채우기' 가 이 조건을 고칠 수 있게(2026-10-15) */
        if (Array.isArray(prev) && prev.length) return res.status(200).json({ ok: true, already: true, id: prev[0].id || null });
      }
    } catch { /* 조회가 안 되면 아래로 - 색인이 마지막으로 막는다 */ }
  }

  /* 빈도 제한은 값 검사를 통과한 뒤에 센다 - 오타로 몇 번 되돌아온 사람이 잠겨 버리면 안 된다.
     '이미 받은 전달' 확인 **뒤에** 본다 - 이미 저장된 것을 '잠시 후 다시' 로 막지 않는다.
     막힌 요청은 세지 않는다(저장을 시도한 것만 센다) - 다시 누르는 손님이 갇히지 않게. */
  const hit = (burst.get(ip) || []).filter(t => now - t < BURST_WINDOW);
  if (hit.length >= BURST_MAX) return res.status(429).json({ error: '잠시 후 다시 시도해 주세요' });
  hit.push(now); burst.set(ip, hit);
  if (burst.size > 5000) burst.clear();

  /* ── 인스턴스를 갈아타도 남는 제한: 최근 10분 접수 수를 센다 ── */
  try {
    const since = new Date(now - WINDOW_MIN * 60_000).toISOString();
    const r = await fetch(sb(`${TABLE}?select=id&ip_hash=eq.${iph}&created_at=gte.${since}`), { headers: H });
    if (r.ok) {
      const prev = await r.json();
      if (Array.isArray(prev) && prev.length >= WINDOW_MAX) {
        return res.status(429).json({ error: `${WINDOW_MIN}분 안에 너무 많이 접수됐습니다. 잠시 후 다시 시도해 주세요` });
      }
    }
    /* 조회가 실패해도(컬럼 없음 등) 접수는 막지 않는다 — 앞의 두 방어는 이미 통과했다 */
  } catch { /* 무시 */ }

  /* 로그인하고 내신 조건이면 주인을 적어둔다 - 그래야 본인이 다시 볼 수 있다.
     비로그인 접수도 그대로 받는다. 조건을 거는 데 계정을 요구하지는 않는다. */
  const owner = await userFrom(req);

  const row = {
    kind, who: kind, dongs,
    ...(places.length ? { places } : {}),
    user_id: owner ? owner.id : null,
    deal: NONHOME(kind) ? null : str(b.deal, 20),
    dep: int(b.dep), rent: int(b.rent), fee_included: true,
    key_money: kind === 'shop' ? int(b.key_money) : null,

    htype: NONHOME(kind) ? [] : arr(b.htype),
    rooms: NONHOME(kind) ? null : str(b.rooms, 20),
    when_text: NONHOME(kind) ? null : str(b.when_text, 200),
    musts: NONHOME(kind) ? [] : arr(b.musts),
    must_free: NONHOME(kind) ? null : str(b.must_free, 300),
    floor_avoid: NONHOME(kind) ? null : str(b.floor_avoid, 20),
    /* 중개사 3차 회신(2026-09-16) - 손님은 밴드로 고르고 중개사는 정확히 적는다.
       주거에만 둔다: 상가·사무실은 시설·화장실·방향을 조건으로 걸지 않는다.
       0022 가 아직 안 돌았으면 위 missingColumn 고리가 이 칸만 빼고 다시 넣는다. */
    area_bands:  NONHOME(kind) ? [] : arr(b.area_bands),
    bath_want:   NONHOME(kind) ? null : str(b.bath_want, 20),
    floor_bands: NONHOME(kind) ? [] : arr(b.floor_bands),
    dir_want:    NONHOME(kind) ? [] : arr(b.dir_want),
    age_band:    NONHOME(kind) ? null : str(b.age_band, 20),
    household: NONHOME(kind) ? null : str(b.household, 20),
    elevator: NONHOME(kind) ? null : str(b.elevator, 20),
    loan_plan: NONHOME(kind) ? null : str(b.loan_plan, 20),

    biz: NONHOME(kind) ? str(b.biz, 100) : null,
    area_min: NONHOME(kind) ? num(b.area_min) : null,
    area_max: NONHOME(kind) ? num(b.area_max) : null,
    shop_floor_free: NONHOME(kind) ? str(b.shop_floor_free, 300) : null,
    facilities_free: NONHOME(kind) ? str(b.facilities_free, 300) : null,
    key_ok: kind === 'shop' ? str(b.key_ok, 30) : null,
    sign_need: kind === 'shop' ? str(b.sign_need, 30) : null,
    park_need: NONHOME(kind) ? int(b.park_need) : null,
    shop_note: NONHOME(kind) ? str(b.shop_note, 500) : null,
    /* 입주 시기는 유형을 가리지 않는다. 화면은 주거에서도 묻고 보내는데
       여기서 주거만 버리고 있었다 - 클라이언트만 고치고 서버를 안 고친 자국이다. */
    open_when: str(b.open_when, 30),

    /* 유형마다 다른 몇 가지. 칸을 새로 파지 않고 한 곳에 담는다 -
       사무실은 인원·건물, 창고는 층고·하역·온도. */
    spec: spec(kind, b.spec),

    memo: str(b.memo, 1000),

    name, phone,
    /* 본인확인이 안 붙어 있으면 생년월일은 받지 않는다.
       대조하지도 않을 것을 저장하는 것은 그냥 쌓아두는 것이다. */
    birth: idv ? str(idv.birth, 8) : null,
    /* 확인 수단과 시각도 표에서 가져온다 - 브라우저가 적어 보낸 값을 믿지 않는다 */
    verify_method: idv ? 'portone'
      : b.verify_method === 'pass' ? 'pass' : b.verify_method === 'sms' ? 'sms' : null,
    verified_at: idv ? new Date(idv.at).toISOString()
      : (b.verified_at ? new Date().toISOString() : null),

    contact_pref: str(b.contact_pref, 30),
    contact_times: arr(b.contact_times, 10),

    agree_third_party: true,
    agree_multi_alert: true,
    agree_marketing: b.agree_marketing === true,

    /* 자리는 1~5 - 화면이 보낸 값을 그대로 쓰면 slots:1000 으로 '조건당 5곳' 약속이 깨졌다 (2026-11-03 보안점검) */
    slots: Math.min(5, Math.max(1, int(b.slots) || 5)),
    slots_left: Math.min(5, Math.max(1, int(b.slots) || 5)),
    /* 같은 전달을 두 번 받지 않는다(2026-10-13). 화면이 접수마다 번호를 붙이고, 응답을 못 받아
       다시 누르면 같은 번호로 온다 - 표의 유일 색인(0029)이 두 번째를 막는다.
       0029 전이면 아래 missingColumn 고리가 이 칸만 빼고 넣는다(막지 못할 뿐 접수는 산다). */
    client_req: 요청번호,
    source: str(b.source, 80),
    user_agent: String(req.headers['user-agent'] ?? '').slice(0, 300),
    ip_hash: iph,
  };

  /* 새 조건의 번호만 돌려받는다(2026-10-15). 화면의 '조건 더 채우기' 가 방금 건 조건을 고치려면
     어느 행인지 알아야 한다 - 전에는 아무것도 돌려받지 않아 고칠 길이 없었다. */
  const insert = payload => fetch(sb(`${TABLE}?select=id`), {
    method: 'POST', headers: { ...H, Prefer: 'return=representation' }, body: JSON.stringify(payload),
  });

  let 새번호 = null;
  try {
    let r = await insert(row);
    /* 표에 아직 없는 칸이 있으면 그 칸만 빼고 다시 넣는다.
       칸 하나 때문에 손님 조건을 통째로 잃을 수는 없다.
       마이그레이션이 늦어도 접수는 살아 있고, 로그에 무엇이 빠졌는지 남는다. */
    if (!r.ok) {
      let t = await r.text();
      for (let i = 0; i < 4 && !r.ok; i++) {
        const miss = missingColumn(row, t);
        if (!miss) break;
        /* 고른 곳(역 · 단지 · 반경)은 빼고 넣으면 지역에 시 · 구 이름만 남아 맞춤매물이 하나도 안 뜬다 -
           말없이 빼지 않고 손님께 동으로 다시 골라 달라고 한다 (2026-11-16 코드리뷰 · 0042 전) */
        if (miss === 'places') return res.status(503).json({ error: '역 · 단지 · 장소로 고르기는 아직 준비 중입니다 - 동으로 골라 주세요', need: '0042' });
        console.warn(`${miss} 칸 없음 — 그 칸 없이 저장한다 (마이그레이션 필요)`);
        delete row[miss];
        r = await insert(row);
        if (!r.ok) t = await r.text();
      }
      /* 본인확인 방식 칸이 'portone' 을 아직 받지 않는 표(0051 전) - 방식만 비우고 넣는다. 확인한 시각(verified_at)은 그대로 남는다.
         본인확인을 마친 접수가 이 규칙 하나로 모두 실패했다 (2026-12-23 전수점검) */
      if (!r.ok && row.verify_method && /23514/.test(t) && /verify_method/.test(t)) {
        console.warn('verify_method 규칙이 옛것 - 방식을 비우고 저장한다 (0051 필요)');
        row.verify_method = null;
        r = await insert(row);
        if (!r.ok) t = await r.text();
      }
      /* 같은 번호로 이미 받은 전달이다 - 처음 것이 저장돼 있으니 성공으로 답한다.
         알림은 다시 보내지 않는다(처음 접수 때 보냈다). */
      if (!r.ok && r.status === 409 && /bk_demand_client_req|client_req/.test(t)) {
        /* 번호도 찾아 돌려준다 - 앞의 조회가 횟수 제한으로 건너뛰어진 경우다(2026-10-15 리뷰).
           번호가 없으면 화면의 '조건 더 채우기' 가 방금 건 조건을 고칠 수 없다. 못 찾아도 성공이다. */
        let 있던번호 = null;
        try {
          const r1 = await fetch(sb(`${TABLE}?select=id&client_req=eq.${encodeURIComponent(row.client_req)}&limit=1`), { headers: H });
          if (r1.ok) { const a = await r1.json(); 있던번호 = Array.isArray(a) && a[0] ? a[0].id || null : null; }
        } catch { /* 번호는 덤이다 */ }
        return res.status(200).json({ ok: true, already: true, id: 있던번호 });
      }
      if (!r.ok) {
        /* 왜 거절당했는지 코드로 가려 사람 말로 돌려준다 - '저장하지 못했습니다'
           한 줄만으로는 손님도 우리도 무엇을 고쳐야 하는지 알 수 없었다.
           칸 이름이 든 원문은 로그에만 남기고 밖으로는 코드만 내보낸다. */
        const why = dbWhy(t);
        console.error('접수 저장 실패', r.status, why.code || '-', t.slice(0, 300));
        return res.status(502).json({
          error: why.msg || '저장하지 못했습니다',
          code: why.code,
        });
      }
    }
    /* 돌려받은 번호 - 못 읽어도 접수는 성공이다(그때는 '내 조건' 에서 고치면 된다) */
    const 몸 = await r.json().catch(() => null);
    새번호 = Array.isArray(몸) && 몸[0] ? 몸[0].id || null : null;
  } catch (e) {
    console.error('접수 저장 오류', e);
    return res.status(502).json({ error: 'DB에 닿지 못했습니다' });
  }

  /* 맞는 공급자에게도 알린다.
     지금까지 '맞는 손님 카톡 알림' 이라고 적어두고 실제로 가는 것은 없었다.
     알림톡은 템플릿 심사가 있어 아직인데, 메일은 이미 붙어 있다.
     안 가도 접수는 성공이다 - 알림 때문에 조건이 사라지면 안 된다. */
  await tellPartners(req, row).catch(() => {});

  /* 알림이 안 가도 접수는 성공이다. 붙잡아 두지 않는다. */
  const sent = await notify(req, {
    subject: `새 조건 · ${KIND_KO[row.kind] || '주거'} · ${(row.dongs || []).join(' · ') || '하남'}`,
    rows: [
      ['유형', KIND_KO[row.kind] || '주거'],
      ['지역', (row.dongs || []).join(' · ') || '-'],
      ['예산', NONHOME(row.kind)
        ? `보증금 ${won(row.dep)} / 월 ${won(row.rent)}`
        : `${row.deal || ''} ${won(row.dep)}${row.rent ? ` / 월 ${won(row.rent)}` : ''}`.trim()],
      ['성함', row.name || '-'],
      ['연락처', mask(row.phone)],
    ],
    link: '/#/ops/live',
  });

  res.status(201).json({ ok: true, id: 새번호, notified: sent && sent.ok ? 'ok' : (sent && sent.skipped) || 'unknown' });
}
