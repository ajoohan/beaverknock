/* 손님 화면 — 내가 건 조건과 거기에 온 제안.
 *
 * 지금까지 이 화면은 브라우저 메모리의 시드였다. 조건을 내면 DB 에는 들어갔지만
 * 본인은 다시 볼 수 없었고, 새로고침하면 방금 낸 조건도 사라졌다.
 *
 * 누가 보냈는지는 Supabase 토큰으로만 정한다 - 브라우저가 적어 보내는 id 는 안 믿는다.
 */

import { userFrom, sbHeaders, sbUrl, opsAllowlist } from './_auth.js';
import { approvedAgent, meAgent } from './feed.js';
import { roomGuest } from './_room.js';
import { 동만 } from './_addr.js';
import { logOps } from './_opslog.js';
import { 간단주소, 어려움요약 } from './proposal.js';
import { matched, matchWant, matchPics, matchReport, matchAlert, browse, 글가림 } from './_match.js';

const KIND_KO = { home: '주거', shop: '상가', office: '오피스', storage: '창고' };

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'GET 또는 POST 만 받습니다' });
  }
  if (!process.env.BK_URL || !process.env.BK_SECRET_KEY) {
    return res.status(503).json({ error: '서버에 환경변수가 설정되지 않았습니다' });
  }

  /* ── 오래 가는 열쇠(refresh token)는 HttpOnly 쿠키에 (2026-11-03 보안점검) ──
     전에는 localStorage 에 두어, 화면에 스크립트가 한 번만 끼어도 계정을 오래 빼앗길 수 있었다.
     이제 브라우저 저장소에는 1시간짜리 열쇠(access token)만 두고, 갱신은 서버가 쿠키로 대신한다.
     쿠키는 이 주소(/api/my)에만, 같은 사이트에서만 간다. 본문이 JSON 이라 다른 사이트에서는 미리 묻기(preflight)에 막힌다 */
  const 본문 = req.method === 'POST' ? (typeof req.body === 'string' ? (() => { try { return JSON.parse(req.body); } catch { return {}; } })() : (req.body || {})) : {};
  if (본문.what === 'rt-refresh') return rtRefresh(req, res);
  /* 비밀번호 재설정 (2026-12-30 · api/_pwreset.js) - 로그인 못 하는 분이 쓰는 길이라 계정 확인보다 앞 */
  if (본문.what === 'pw-reset-ask') return (await import('./_pwreset.js')).재설정요청(req, res, 본문);
  if (본문.what === 'pw-reset-set') return (await import('./_pwreset.js')).재설정저장(req, res, 본문);
  if (본문.what === 'rt-clear') { 쿠키(res, ''); return res.status(200).json({ ok: true }); }

  const user = await userFrom(req);
  if (!user) return res.status(401).json({ error: '로그인이 필요합니다' });
  if (본문.what === 'rt-set') {
    const rt = String(본문.rt || '');
    if (!/^[A-Za-z0-9._-]{8,512}$/.test(rt)) return res.status(400).json({ error: '열쇠 모양이 맞지 않습니다' });
    쿠키(res, rt); return res.status(200).json({ ok: true });
  }

  /* 가입 동의. 함수 상한(12개)이 꽉 차서 새 주소를 낼 수 없다 - 여기에 붙인다.
     손님·파트너 공통이라 '내 것' 을 다루는 이 자리가 맞다. */
  const body = req.method === 'POST' ? (req.body || {}) : {};
  if (body.what === 'consent') return consent(req, res, user, body);
  /* 계약진행 대화방 - 손님 쪽 (2026-11-06 · api/_room.js) */
  if (['invite-join', 'my-rooms', 'my-room', 'my-room-send', 'my-room-file', 'my-room-file-url', 'my-room-doc'].includes(body.what)) return roomGuest(req, res, user, body);

  /* 내가 파트너인가.
     ── 왜 여기에 있나 ──
     지금까지 이 물음에 답하는 자리는 `/api/feed` 뿐이었다. 그런데 feed 는
     **파트너 화면에서만** 불린다. 그래서 승인된 중개사가 첫 화면으로 들어오면
     화면은 그분이 파트너인 줄을 모른다 - 상단바에 파트너로 가는 문이 없고,
     '이미 신청한 계정은 가입 화면을 다시 걸지 않는다' 는 라우터의 가드도
     `S.agent` 가 비어 있어서 한 번도 돌지 못했다(2026-09-28 이훈희 님 제보).
     로그인 직후 한 번 물어볼 자리가 필요한데, 함수 상한(12개)이 꽉 찼다 -
     동의와 같은 이유로 '내 것' 을 다루는 이 자리에 붙인다.
     ⚠ 못 물어봤다고 막지 않는다. 파트너인지 모르면 손님 화면을 보여주면 되고,
     진짜 문턱은 어차피 서버가 각 화면에서 다시 본다. */
  if (body.what === 'agent') return agentAnswer(res, user);
  /* 1:1 문의 · 회원 탈퇴 (2026-11-28) - 함수 상한(12개) 때문에 '내 것'을 다루는 이 자리에 */
  if (body.what === 'inquiry-send' || body.what === 'inquiry-mine') return inquiry(req, res, user, body);
  if (body.what === 'withdraw') return withdraw(req, res, user, body);

  /* 동의 + 파트너를 한 번에 (2026-10-12).
     로그인할 때마다 화면이 이 둘을 따로 물어서 함수 호출 두 번 · 토큰 확인(userFrom)
     두 번이 들었다. 콜드스타트 둘이 boot 의 1.2초와 겹치면 늦게 온 쪽이 화면을 다시
     그렸다. 각 답은 따로 부를 때와 **같은 모양**으로 담는다 - 화면은 그대로 읽는다. */
  if (body.what === 'me') {
    const 담기 = () => { const o = { status: 200, body: null };
      return { o, res: { setHeader() {}, status(c) { o.status = c; return this; }, json(j) { o.body = j; return this; } } }; };
    const c = 담기(), a = 담기();
    await Promise.all([
      consent(req, c.res, user, {}).catch(() => { c.o.status = 502; c.o.body = { error: '확인하지 못했습니다' }; }),
      agentAnswer(a.res, user),
    ]);
    return res.status(200).json({ ok: true, consent: c.o, agent: a.o });
  }

  /* 걸어 둔 조건의 상세를 고친다 (2026-10-15).
     전에는 화면의 '저장했습니다' 가 메모리만 바꾸고 서버에는 아무것도 보내지 않았다 -
     덧붙인 상세는 중개사에게 한 번도 가지 않았다. 함수 상한(12개)이 꽉 차 여기에 붙인다. */
  if (body.what === 'demand-edit') return demandEdit(req, res, user, body);
  /* 맞춤매물 (2026-11-12) - 노출된 물건 가운데 내 조건과 80점 이상 */
  if (body.what === 'matched') return matched(res, user);
  if (body.what === 'browse') { const ag = await approvedAgent(user).catch(() => ({})); return browse(res, user, body, !!(ag && ag.agent && !ag.pending && ag.agent.role === 'agent')); }   /* 직접 매물찾기 (2026-11-24) · 중개사는 공동중개용(11-26) */
  if (body.what === 'match-want') return matchWant(req, res, user, body);
  if (body.what === 'match-report') return matchReport(res, user, body);
  if (body.what === 'match-pics') return matchPics(res, body);
  if (body.what === 'match-alert') return matchAlert(res, user, body);
  /* 일시중지 · 재개 · 종료 · 연장 (2026-11-03) - 전에는 화면에서만 바뀌어, 종료한 조건이 중개사 목록에 계속 떠 있었다 */
  if (body.what === 'demand-status') return demandStatus(req, res, user, body);

  try {
    const dq = new URLSearchParams({
      select: '*', user_id: 'eq.' + user.id, order: 'created_at.desc', limit: '50',
    });
    const dr = await fetch(sbUrl('bk_demand', dq.toString()), { headers: sbHeaders() });
    if (!dr.ok) {
      const t = await dr.text();
      /* user_id 칸이 아직 없으면 그렇다고 알린다 - 빈 목록으로 속이지 않는다 */
      if (/user_id/.test(t)) return res.status(503).json({ error: '아직 준비 중입니다 (0009 마이그레이션 필요)' });
      return res.status(502).json({ error: '조건을 불러오지 못했습니다' });
    }
    const demands = await dr.json();
    if (!demands.length) return res.status(200).json({ ok: true, demands: [], proposals: [] });

    const ids = demands.map(d => d.id);
    const pq = new URLSearchParams({
      select: '*', demand_id: `in.(${ids.join(',')})`, order: 'created_at.desc', limit: '200',
    });
    const pr = await fetch(sbUrl('bk_proposal', pq.toString()), { headers: sbHeaders() });
    /* 못 읽은 것을 '받은 제안 없음' 으로 답하지 않는다 (2026-12-23) */
    if (!pr.ok) return res.status(502).json({ error: '받은 제안을 불러오지 못했습니다' });
    const proposals = await pr.json();

    /* 누가 보냈는지는 '어떤 자격인지' 까지만 알린다. 사무소 이름도 보내지 않는다 -
       손님이 '연결' 을 누르기 전까지는 서로를 특정할 수 있는 것이 오가지 않는다.
       사무소를 밝히는 것은 손님이 연결을 고른 그 순간이다. */
    const ROLE_KO = { agent: '공인중개사', owner: '소유자', developer: '시행사' };
    const agentIds = [...new Set(proposals.map(p => p.agent_id).filter(Boolean))];
    let by = {}, contact = {};
    if (agentIds.length) {
      const aq = new URLSearchParams({
        select: 'id,role,name,phone,office,reg_no,addr', id: `in.(${agentIds.join(',')})`,
      });
      const ar = await fetch(sbUrl('bk_agent', aq.toString()), { headers: sbHeaders() });
      if (ar.ok) for (const a of await ar.json()) {
        by[a.id] = ROLE_KO[a.role] || '공인중개사';
        /* 연결한 제안에만 붙여 내보낸다 - 아래 map 에서 status 를 보고 고른다.
           여기서 다 만들어 두되, 연결하지 않은 제안에는 절대 싣지 않는다. */
        contact[a.id] = {
          role: ROLE_KO[a.role] || '공인중개사',
          office: a.office || null, name: a.name || null, phone: a.phone || null,
          reg_no: a.reg_no || null, addr: a.addr || null,
        };
      }
    }

    return res.status(200).json({
      ok: true,
      demands: demands.map(d => ({
        id: d.id, kind: d.kind, kind_ko: KIND_KO[d.kind] || '주거',
        dongs: d.dongs || [], deal: d.deal, dep: d.dep, rent: d.rent,
        biz: d.biz, area_min: d.area_min, area_max: d.area_max,
        htype: d.htype || [], rooms: d.rooms, memo: d.memo,
        /* 상세 - '수정' 화면이 지금 값을 채워 보여 주려면 함께 와야 한다 */
        floor_bands: d.floor_bands || [], dir_want: d.dir_want || [], age_band: d.age_band || null,
        household: d.household || null, elevator: d.elevator || null, loan_plan: d.loan_plan || null,
        key_ok: d.key_ok || null, sign_need: d.sign_need || null, park_need: d.park_need ?? null,
        shop_note: d.shop_note || null,
        slots: d.slots, slots_left: d.slots_left,
        /* 종료 · 멈춤과 남은 기한(연장 단추) - 빠져 있어 늘 '활성 · 30일'로 보였다(2026-11-18 점검) */
        status: d.status, expires_at: d.expires_at,
        created_at: d.created_at,
        /* 중개사가 '구하기 어려워요'라고 답한 건수와 이유만 - 누가 답했는지는 싣지 않는다 (0047) */
        hard: 어려움요약(d.hard),
      })),
      proposals: proposals.map(p => ({
        id: p.id, demand_id: p.demand_id, status: p.status,
        /* 주거면 '공급면적', 상가·오피스·창고면 '계약면적' 이라 부른다.
           그 이름은 조건의 종류에서 갈리므로 여기서 함께 실어 보낸다. */
        kind: (demands.find(d => d.id === p.demand_id) || {}).kind || 'home',
        by: by[p.agent_id] || '공인중개사',
        addr_manual: p.addr_manual === true,   /* 직접 적은 주소 (0049) - 주소 전체는 여전히 보내지 않는다 */
        bname: p.bname, addr_area: p.addr === 간단주소 ? '' : String(p.addr || '').split(' ').slice(0, 2).join(' '),
        deal: (demands.find(d => d.id === p.demand_id) || {}).deal || '',   /* 매매 제안이 '전세' 로 보였다 (2026-12-23) */
        dep: p.dep, rent: p.rent, fee: p.fee,
        fee_type: p.fee_type, fee_items: p.fee_items, fee_basis: p.fee_basis,
        /* 연결 전에는 특징 글 속 전화번호를 가린다 - 맞춤매물 화면과 같은 기준 (2026-12-23) */
        note: p.status === 'accepted' ? p.note : 글가림(p.note),
        area_sup: p.area_sup, area: p.area, rooms: p.rooms, baths: p.baths,
        /* 동까지만. 호는 제안 표에 아예 없다(0025) - 실을 것이 없다. */
        bdong: 동만(p.bdong), htype: p.htype,
        dir: p.dir, dir_base: p.dir_base,
        /* 'B1' 처럼 숫자가 아닌 표기에 '층' 을 붙이면 'B1층' 이 된다 */
        floor: p.floor_mode === '비공개' ? '비공개'
             : (p.floor_no ? (/^[0-9]+$/.test(p.floor_no) ? p.floor_no + '층' : p.floor_no) : p.band || ''),
        duplex: p.duplex === true,
        move_in: p.move_in, park: p.park, approved: p.approved, photos: p.photos,
        msg: p.status === 'accepted' ? p.msg : 글가림(p.msg), created_at: p.created_at,
        /* 간단 제안(한마디만) · 손님이 자세히 보고 싶다고 누른 때 (0047) */
        quick: p.addr === 간단주소, ask_at: p.ask_at || null,
        /* '보고 싶어요'로 만든 제안 - 가격 변동 알림을 손님이 켜고 끈다(0044) */
        listing_id: p.listing_id || '', price_alert: p.price_alert,
        /* 연결한 뒤에야 상대가 누구인지 나간다. 새로고침해도 번호가 남아 있어야
           손님이 나중에 다시 걸 수 있다. */
        contact: p.status === 'accepted' ? (contact[p.agent_id] || null) : null,
      })),
    });
  } catch (e) {
    console.error('[my]', e && e.message);
    return res.status(502).json({ error: 'DB에 닿지 못했습니다' });
  }
}

/* ── 가입 동의 ──
   읽기: {what:'consent'} · 쓰기: {what:'consent', set:{terms, privacy, marketing}}
   항목마다 '언제' 를 담는다. true/false 로 두면 언제 동의했는지가 사라지고,
   철회한 것인지 처음부터 안 한 것인지도 구분되지 않는다. */
async function agentAnswer(res, user) {
  try {
    const chk = await approvedAgent(user);
    if (chk.error) return res.status(200).json({ ok: true, agent: null, note: 'lookup-failed' });
    return res.status(200).json({ ok: true, agent: meAgent(chk.agent) || null });
  } catch (e) {
    return res.status(200).json({ ok: true, agent: null, note: 'lookup-failed' });
  }
}

async function consent(req, res, user, body) {
  const url = sbUrl('bk_consent', new URLSearchParams({
    select: '*', user_id: 'eq.' + user.id, limit: '1' }).toString());

  /* '행이 없다' 와 '못 읽었다' 는 다르다. 둘을 같은 null 로 돌려주면
     아직 동의 안 한 분에게 502 를 주게 된다 - 가입 첫날이 바로 그 경우다.
     겉을 씌워 셋을 구분한다: 표가 없다 · 못 읽었다 · 읽었다(행은 있거나 없다). */
  const read = async () => {
    const r = await fetch(url, { headers: sbHeaders() });
    if (!r.ok) {
      const t = await r.text().catch(() => '');
      if (/does not exist|PGRST205/i.test(t)) return { missing: true };
      return { err: true };
    }
    return { row: (await r.json())[0] || null };
  };

  if (!body.set) {
    const got = await read();
    if (got.missing) {
      /* 0023 이 아직 안 돌았다. 아무도 못 지나가게 막는 것보다 통과시키는 편이 낫다 -
         동의 화면에 갇혀 서비스를 못 쓰는 것이 더 나쁘다. 대신 그렇다고 답한다. */
      return res.status(200).json({ ok: true, ready: false, consent: null });
    }
    if (got.err) return res.status(502).json({ error: '확인하지 못했습니다' });
    return res.status(200).json({ ok: true, ready: true, consent: got.row });
  }

  const set = body.set || {};
  if (!set.terms || !set.privacy) {
    return res.status(400).json({ error: '필수 항목에 동의해 주세요' });
  }
  const now = new Date().toISOString();

  /* 이미 적힌 시각은 덮지 않는다.
     나중에 **광고 수신만** 바꿔도 terms_at·privacy_at 이 지금으로 밀리면,
     '언제 동의했는가' 에 답할 수 없게 된다 - 그러자고 만든 표다(0023).
     못 읽었으면 지금 시각으로 적는다. 기록을 남기는 편이 안 남기는 것보다 낫다. */
  const before = await read();
  if (before.err) return res.status(502).json({ error: '확인하지 못했습니다' });
  const prev = before.row || {};

  const row = {
    user_id: user.id,
    terms_at:   prev.terms_at   || now,
    privacy_at: prev.privacy_at || now,
    marketing_at: set.marketing ? now : null,
    /* 철회한 시각은 **실제로 철회한 그때**다. 동의한 적이 없으면 처음 거절한 때를
       적고, 그 뒤로 계속 거절이면 그 시각을 그대로 둔다 - 저장할 때마다
       밀어 두면 '언제 거두었나' 가 사라진다. */
    marketing_off_at: set.marketing ? null
      : (prev.marketing_at ? now : (prev.marketing_off_at || now)),
    ua: String(req.headers['user-agent'] || '').slice(0, 200),
    updated_at: now,
  };
  const r = await fetch(sbUrl('bk_consent', ''), {
    method: 'POST',
    headers: { ...sbHeaders(), 'Content-Type': 'application/json',
               Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(row),
  });
  if (!r.ok) {
    const t = await r.text().catch(() => '');
    if (/does not exist|PGRST205/i.test(t)) {
      return res.status(503).json({ error: '아직 준비 중입니다 (0023 마이그레이션 필요)' });
    }
    console.error('[my:consent]', r.status, t.slice(0, 160));
    return res.status(502).json({ error: '동의를 저장하지 못했습니다' });
  }
  return res.status(200).json({ ok: true, consent: row });
}

/* ── 걸어 둔 조건 고치기 ── {what:'demand-edit', id, set:{...}}
   고칠 수 있는 것은 '상세 보강' 화면의 칸뿐이다. 지역·예산·유형처럼 중개사가 이미 보고 제안을
   맞춰 온 기준은 여기서 바꾸지 않는다 - 바꾸면 이미 온 제안이 엉뚱한 조건에 걸린 것이 된다.
   누구의 조건인지는 토큰의 사용자로만 정한다. 남의 번호를 보내도 user_id 가 달라 고쳐지지 않는다. */
const EDIT_HOME = ['memo', 'floor_bands', 'dir_want', 'age_band', 'household', 'elevator', 'loan_plan'];
const EDIT_SHOP = ['memo', 'park_need', 'shop_note'];
const EDIT_SHOP_ONLY = ['key_ok', 'sign_need'];           /* 상가에만 있는 칸 */
const EDIT_LIST = ['floor_bands', 'dir_want'];
const EDIT_MAX = { memo: 1000, shop_note: 500, key_ok: 30, sign_need: 30 };
/* 고치기 횟수 제한 - 한 계정이 1분에 EDIT_MAX_PER_MIN 번까지(2026-10-15 리뷰).
   접수에는 빈도 제한이 있는데 고치기에는 없어, 스크립트가 메모를 끝없이 바꿀 수 있었다.
   서버리스라 인스턴스마다 따로 센다 - 막으려는 것은 연타이지 정밀한 할당량이 아니다. */
const EDIT_MAX_PER_MIN = 10;
const editHits = new Map();
const KINDS_OK = ['home', 'shop', 'office', 'storage'];
export async function demandEdit(req, res, user, body) {
  const id = String(body.id || '');
  if (!/^[0-9a-f-]{8,64}$/i.test(id)) return res.status(400).json({ error: '어느 조건인지 알 수 없습니다' });
  /* 유형은 화면이 알려 주고, 고칠 때 DB 에서 '그 유형인 내 조건' 으로 함께 거른다 -
     유형을 묻는 조회를 따로 하지 않아도(2026-10-15 리뷰) 다른 유형의 칸이 들어갈 수 없다. */
  /* 유형이 비어 오면 주거다 - 예전 주거 행은 유형 칸이 비어 있다(2026-10-15 리뷰).
     주거로 걸러도 DB 가 '주거이거나 비어 있는' 행만 고치므로 다른 유형에 닿지 않는다. */
  const kind = body.kind == null || body.kind === '' ? 'home' : KINDS_OK.includes(body.kind) ? body.kind : null;
  if (!kind) return res.status(400).json({ error: '어떤 조건인지 알 수 없습니다' });
  const set = body.set && typeof body.set === 'object' ? body.set : {};

  const now = Date.now();
  const 최근 = (editHits.get(user.id) || []).filter(t => now - t < 60_000);
  if (최근.length >= EDIT_MAX_PER_MIN) return res.status(429).json({ error: '너무 자주 고치셨습니다 - 잠시 뒤 다시 해 주세요' });

  const home = kind === 'home';
  const 칸 = home ? EDIT_HOME : [...EDIT_SHOP, ...(kind === 'shop' ? EDIT_SHOP_ONLY : [])];
  const patch = {};
  for (const k of 칸) {
    if (!(k in set)) continue;
    const v = set[k];
    if (EDIT_LIST.includes(k)) {
      patch[k] = Array.isArray(v) ? v.filter(x => typeof x === 'string' && x.trim()).slice(0, 20).map(x => x.trim().slice(0, 40)) : [];
    } else if (k === 'park_need') {
      const n = parseInt(v, 10);
      patch[k] = Number.isFinite(n) && n >= 0 && n < 1000 ? n : null;
    } else {
      const s = String(v ?? '').trim();
      patch[k] = s ? s.slice(0, EDIT_MAX[k] || 20) : null;
    }
  }
  if (!Object.keys(patch).length) return res.status(400).json({ error: '고칠 내용이 없습니다' });
  /* 횟수는 DB 에 닿는 시도부터 센다. 잘못된 요청(400)은 DB 를 부르지 않으니 세지 않고,
     DB 쪽 장애(5xx·연결 실패)는 되돌린다 - 다시 누른 손님이 429 를 받지 않게(2026-10-15 리뷰).
     남의 조건(404)은 센다 - 번호를 더듬는 것도 막아야 한다. */
  최근.push(now); editHits.set(user.id, 최근);
  if (editHits.size > 5000) editHits.clear();
  const 셈되돌리기 = () => { const a = editHits.get(user.id); if (a && a.length) a.pop(); };
  /* 언제 고쳤는지 - 중개사 화면이 '조건 고침' 을 띄운다(0030). 칸이 아직 없으면 빼고 고친다. */
  const 고친시각 = new Date(now).toISOString();
  try {
    const pq = new URLSearchParams({ id: 'eq.' + id, user_id: 'eq.' + user.id, select: 'id' });
    /* 주거는 예전 행에 유형이 비어 있을 수 있다 - 비어 있어도 주거로 본다 */
    if (home) pq.set('or', '(kind.eq.home,kind.is.null)'); else pq.set('kind', 'eq.' + kind);
    const 고치기 = body => fetch(sbUrl('bk_demand', pq.toString()), {
      method: 'PATCH', headers: { ...sbHeaders(), Prefer: 'return=representation' }, body: JSON.stringify(body),
    });
    let r = await 고치기({ ...patch, edited_at: 고친시각 });
    let 시각남김 = true;
    let t = r.ok ? '' : await r.text();
    if (!r.ok && /edited_at/.test(t) && /PGRST204|does not exist|42703/i.test(t)) {
      시각남김 = false; r = await 고치기(patch); t = r.ok ? '' : await r.text();
    }
    if (!r.ok) {
      console.error('[my:demand-edit]', r.status, t.slice(0, 160));
      /* DB 가 값을 거절한 것(4xx)은 센다 - 다시 눌러도 같은 답이고, 안 세면 거절될 값을 보내
         횟수 제한 없이 DB 를 부를 수 있다(2026-10-15 리뷰). DB 쪽 장애(5xx)만 되돌린다. */
      if (r.status < 500) return res.status(400).json({ error: '저장할 수 없는 값이 있습니다 - 고친 내용을 확인해 주세요' });
      셈되돌리기();
      return res.status(502).json({ error: '고치지 못했습니다 - 잠시 뒤 다시 해 주세요' });
    }
    /* 고쳐진 행이 없다 = 내 조건이 아니거나, 유형이 다르거나, 이미 없다 */
    const 고친행 = await r.json().catch(() => []);
    if (!Array.isArray(고친행) || !고친행.length) return res.status(404).json({ error: '내 조건이 아니거나 이미 없어진 조건입니다' });
    /* 운영 기록 - 중개사가 본 뒤 손님이 무엇을 언제 바꿨는지 운영자가 되짚을 수 있게 */
    await logOps(req, user, { action: 'demand-edit', detail: `${id} · ${Object.keys(patch).join(',')}` });
    return res.status(200).json({ ok: true, id, set: patch, edited_at: 시각남김 ? 고친시각 : null });
  } catch (e) {
    셈되돌리기();
    console.error('[my:demand-edit]', e && e.message);
    return res.status(502).json({ error: 'DB에 닿지 못했습니다' });
  }
}

/* ── 조건 상태 바꾸기 (2026-11-03 리뷰) ──
   op: pause(멈춤) · resume(다시 받기) · close(종료 - 되돌릴 수 없다) · extend(기한 30일 연장 - 7일 이하 남았을 때만).
   종료 사유는 표에 칸이 없어 운영 기록에 남긴다. 내 조건(user_id)만 바뀐다 */
const STATUS_OPS = { pause: 'paused', resume: 'active', close: 'closed' };
export async function demandStatus(req, res, user, body) {
  const id = String(body.id || '');
  if (!/^[0-9a-f-]{8,64}$/i.test(id)) return res.status(400).json({ error: '어느 조건인지 알 수 없습니다' });
  const op = String(body.op || '');
  if (!STATUS_OPS[op] && op !== 'extend') return res.status(400).json({ error: '할 수 없는 일입니다' });
  try {
    const q = new URLSearchParams({ select: 'id,status,expires_at,purge_at', id: 'eq.' + id, user_id: 'eq.' + user.id, limit: '1' });
    const r0 = await fetch(sbUrl('bk_demand', q.toString()), { headers: sbHeaders() });
    if (!r0.ok) return res.status(502).json({ error: '조건을 확인하지 못했습니다' });
    const d = (await r0.json())[0];
    if (!d) return res.status(404).json({ error: '내 조건이 아니거나 이미 없어진 조건입니다' });
    if (d.status === 'closed') return res.status(409).json({ error: '이미 종료한 조건입니다' });
    const 남은날 = d.expires_at ? (Date.parse(d.expires_at) - Date.now()) / 864e5 : 30;
    const patch = {};
    if (op === 'extend') {
      if (남은날 > 7) return res.status(409).json({ error: '기한이 7일 이하로 남았을 때 연장하실 수 있습니다' });
      /* 조건은 등록 3개월 뒤 자동 파기된다(동의받은 보유 기간). 그보다 긴 기한을 보여 주면 약속한 날보다 먼저 사라진다 (2026-12-23) */
      const 파기 = Date.parse(d.purge_at) || Infinity, 시작 = Math.max(Date.now(), Date.parse(d.expires_at) || Date.now());
      if (파기 - 시작 < 864e5) return res.status(409).json({ error: '조건은 등록한 날부터 3개월까지 보관합니다 - 새 조건으로 다시 걸어 주세요' });
      patch.expires_at = new Date(Math.min(파기, 시작 + 30 * 864e5)).toISOString();
      if (d.status === 'expired') patch.status = 'active';
    } else {
      if (op === 'resume' && 남은날 <= 0) return res.status(409).json({ error: '기한이 지난 조건입니다 - 연장해 주세요' });
      patch.status = STATUS_OPS[op];
    }
    /* 읽고 쓰는 사이 종료됐으면 되살리지 않는다 (2026-12-23) */
    const r = await fetch(sbUrl('bk_demand', 'id=eq.' + id + '&user_id=eq.' + user.id + '&status=neq.closed'), {
      method: 'PATCH', headers: { ...sbHeaders(), Prefer: 'return=representation' }, body: JSON.stringify(patch) });
    if (!r.ok) return res.status(502).json({ error: '바꾸지 못했습니다 - 잠시 뒤 다시 해 주세요' });
    const row = (await r.json().catch(() => []))[0];
    if (!row) return res.status(409).json({ error: '이미 종료한 조건입니다' });
    const 사유 = op === 'close' ? String(body.reason || '').slice(0, 60) : '';
    await logOps(req, user, { action: 'demand-' + op, detail: id + (사유 ? ' · ' + 사유 : '') });
    return res.status(200).json({ ok: true, id, status: row.status || patch.status || d.status, expires_at: row.expires_at || patch.expires_at || d.expires_at });
  } catch (e) {
    console.error('[my:demand-status]', e && e.message);
    return res.status(502).json({ error: 'DB에 닿지 못했습니다' });
  }
}

/* ── refresh token 쿠키 ── */
function 쿠키(res, v) {
  res.setHeader('Set-Cookie', `bk_rt=${v}; Path=/api/my; HttpOnly; Secure; SameSite=Strict; Max-Age=${v ? 60 * 60 * 24 * 30 : 0}`);
}
const 쿠키값 = req => { const m = /(?:^|;\s*)bk_rt=([^;]+)/.exec(String(req.headers.cookie || '')); return m ? m[1] : ''; };
async function rtRefresh(req, res) {
  const rt = 쿠키값(req);
  if (!rt) return res.status(401).json({ error: '다시 로그인해 주세요' });
  const { BK_URL, BK_PUBLIC_KEY, BK_SECRET_KEY } = process.env;
  try {
    const r = await fetch(`${BK_URL}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST', headers: { apikey: BK_PUBLIC_KEY || BK_SECRET_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: rt }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) {
      /* 서버가 열쇠를 거절했으면(만료·폐기) 쿠키도 지운다. 일시 오류면 남겨 두고 다시 시도하게 */
      /* 요청이 몰려 잠시 막힌 것(429)은 일시 오류다 - 쿠키를 지우면 멀쩡한 분이 로그아웃된다 (2026-12-23) */
      const 잠시 = r.status >= 500 || r.status === 429 || r.ok;
      if (!잠시) 쿠키(res, '');
      return res.status(잠시 ? 502 : 401).json({ error: '다시 로그인해 주세요' });
    }
    쿠키(res, j.refresh_token);
    /* 다녀간 표시(12-01) - 로그인해 둔 채 계속 쓰는 분이 '오래 쓰지 않은 계정'으로 보이지 않게 7일에 한 번 남긴다(api/_dormant.js). 못 남겨도 로그인은 그대로 */
    if (j.user) await (await import('./_dormant.js')).다녀감(j.user).catch(() => {});
    return res.status(200).json({ ok: true, access_token: j.access_token, expires_in: j.expires_in || 3600 });
  } catch (e) {
    return res.status(502).json({ error: '잠시 뒤 다시 시도해 주세요' });
  }
}

/* ── 1:1 문의 (2026-11-28) ── 저장은 api/_sys.js (bk_sys_event kind 'inquiry', 글은 잠가서). 새 문의는 운영 메일로 알린다(내용은 싣지 않음) */
/* 계정 원본 (2026-12-01 코드리뷰) - userFrom 은 id · 메일 · 로그인 방식만 돌려준다. 이름(user_metadata) · 카카오 번호(identities)는 여기서 따로 읽는다.
   못 읽으면 빈 것으로 - 이것 때문에 문의 · 탈퇴가 막히면 안 된다 */
async function 계정원본(uid) {
  try {
    const r = await Promise.race([fetch(`${process.env.BK_URL}/auth/v1/admin/users/${encodeURIComponent(uid)}`, { headers: { apikey: process.env.BK_SECRET_KEY, Authorization: 'Bearer ' + process.env.BK_SECRET_KEY } }),
      new Promise(ok => setTimeout(() => ok(null), 3000))]);
    const j = r && r.ok ? await r.json().catch(() => null) : null;
    return j && j.id ? j : {};
  } catch { return {}; }
}

async function inquiry(req, res, user, body) {
  const S = await import('./_sys.js');
  if (body.what === 'inquiry-mine') {
    const x = await S.내문의(user.id);
    return res.status(x.rows ? 200 : 502).json(x.rows ? { ok: true, rows: x.rows, need: '' } : { error: x.need ? '문의 받기를 준비하고 있습니다' : '불러오지 못했습니다' });
  }
  const ag = await approvedAgent(user).catch(() => ({}));
  const 파트너 = !!(ag && ag.agent);
  /* 이름 - 전에는 늘 비어 운영 화면에 '이름 없음'으로 보였다(12-01 코드리뷰). 파트너는 사무소에 적힌 이름, 손님은 로그인 계정의 이름 */
  const 메타 = 파트너 && ag.agent.name ? {} : ((await 계정원본(user.id)).user_metadata || {});
  const 이름 = (파트너 && ag.agent.name) || 메타.name || 메타.full_name || 메타.nickname || '';
  const r = await S.문의넣기(user, { topic: String(body.topic || ''), text: body.text, role: 파트너 ? 'partner' : 'guest', office: 파트너 ? ag.agent.office : '', name: 이름 });
  if (!r.ok) return res.status(r.code || 400).json({ error: r.error });
  const { notify } = await import('./_notify.js');
  await notify(req, { subject: `새 1:1 문의 - ${r.topic}`, rows: [['종류', r.topic], ['보낸 분', 파트너 ? `파트너${ag.agent.office ? ' · ' + ag.agent.office : ''}` : '손님']],
    link: '/#/ops/live', cta: '운영 화면에서 답하기', note: '문의 내용은 메일에 싣지 않습니다. 운영 화면 ‘1:1 문의’에서 보고 답해 주세요.' }).catch(() => {});
  return res.status(200).json({ ok: true, id: r.id });
}

/* ── 회원 탈퇴 (2026-11-28) ──
 * 손님: 걸어 둔 조건(받은 제안은 함께 지워진다) · 동의 기록 · 로그인 계정을 지운다.
 *   계약 대화방에 남긴 말과 중개사무소가 보관하는 계약서는 중개사무소의 법정 보존 자료라 남는다(화면에서 미리 알린다).
 * 파트너(사무소 · 직원): 계약서 보존(5년) · 직원 · 손님 대화방이 걸려 있어 바로 지우지 않는다 - 화면에서 '자료 내려받기 → 탈퇴 신청(1:1 문의)'으로. */
async function withdraw(req, res, user, body) {
  if (body.confirm !== true) return res.status(400).json({ error: '탈퇴 확인이 필요합니다' });
  const ag = await approvedAgent(user).catch(() => null);
  if (!ag || ag.error) return res.status(502).json({ error: '계정을 확인하지 못했습니다 - 잠시 뒤 다시 시도해 주세요' });
  if (ag.agent) return res.status(409).json({ error: ag.agent.staff ? '직원 계정은 사무소 대표가 ‘직원 · 권한’에서 내보낸 뒤에 탈퇴할 수 있습니다' : '파트너 계정은 계약서 보존 때문에 바로 지우지 않습니다 - 자료를 내려받은 뒤 ‘탈퇴 신청’을 눌러 주세요', partner: true });
  /* 운영자 계정은 이 길로 지우지 않는다 - 잘못 누르면 운영 화면이 닫힌다(12-01 코드리뷰. 카카오 연결 해제 · 사무소 탈퇴 처리와 같은 기준) */
  { const 명단 = opsAllowlist();
    if (명단.includes(String(user.id).toLowerCase()) || (user.email && 명단.includes(String(user.email).toLowerCase())))
      return res.status(409).json({ error: '운영자 계정은 여기서 탈퇴할 수 없습니다 - 운영 명단에서 먼저 빼 주세요' }); }
  const 지우기 = async (표, q) => { const r = await fetch(sbUrl(표, q), { method: 'DELETE', headers: { ...sbHeaders(), Prefer: 'return=minimal' } });
    if (!r.ok) { const t = await r.text().catch(() => ''); if (!/does not exist|PGRST205|42P01/i.test(t)) throw new Error(표 + ' ' + r.status); } };
  /* 카카오 번호는 계정을 지우기 전에 읽어 둔다 - 지운 뒤에는 읽을 곳이 없다(12-01 코드리뷰: userFrom 에는 identities 가 없어 연결 끊기가 한 번도 돌지 않았다) */
  const 원본 = await 계정원본(user.id);   /* 메일로 가입한 뒤 카카오를 붙인 계정도 있다 - 로그인 방식으로 거르지 않는다 */
  try {
    await 지우기('bk_demand', `user_id=eq.${user.id}`);
    await 지우기('bk_consent', `user_id=eq.${user.id}`);
    /* 보낸 1:1 문의(잠근 메일 · 이름 · 글)도 지운다 - 탈퇴한 분에게 답 메일이 가지 않게(11-29 코드리뷰) */
    await 지우기('bk_sys_event', `kind=eq.inquiry&detail->>uid=eq.${user.id}`);
    const r = await fetch(`${process.env.BK_URL}/auth/v1/admin/users/${encodeURIComponent(user.id)}`, { method: 'DELETE', headers: { apikey: process.env.BK_SECRET_KEY, Authorization: 'Bearer ' + process.env.BK_SECRET_KEY } });
    if (!r.ok && r.status !== 404) throw new Error('auth ' + r.status);
  } catch (e) {
    console.error('[withdraw]', e && e.message);
    /* 조건 · 동의는 지워졌는데 계정이 남았을 수 있다 - 운영 화면 시스템 탭에서 보이게 */
    await (await import('./_sys.js')).기록('withdraw', { level: 'warn', msg: '손님 탈퇴를 마치지 못함 - ' + String((e && e.message) || '').slice(0, 80), detail: { uid: user.id } }).catch(() => {});
    return res.status(502).json({ error: '탈퇴를 마치지 못했습니다 - 잠시 뒤 다시 시도하시거나 1:1 문의로 알려 주세요' });
  }
  /* 카카오로 가입한 분은 카카오 쪽 앱 연결도 끊는다(12-01) - 계정을 지운 뒤에 부른다(카카오가 연결 해제 웹훅을 두드려도 지울 계정이 없다).
     못 끊어도 탈퇴는 끝난 것이다 - 기록만 남긴다. 네이버는 본인 토큰이 있어야 끊을 수 있어 화면에서 안내한다 */
  let 카카오 = '';
  try {
    const m = 원본.user_metadata || {};
    const 번호 = [...(원본.identities || []).filter(i => i && i.provider === 'kakao').map(i => String(i.provider_id ?? (i.identity_data && i.identity_data.sub) ?? '')),
      String(m.provider) === 'kakao' ? String(m.provider_id ?? m.sub ?? '') : ''].find(v => /^[0-9]{1,20}$/.test(v));
    if (번호 && process.env.KAKAO_ADMIN_KEY) {
      const r = await Promise.race([fetch('https://kapi.kakao.com/v1/user/unlink', { method: 'POST',
        headers: { Authorization: 'KakaoAK ' + process.env.KAKAO_ADMIN_KEY, 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
        body: `target_id_type=user_id&target_id=${번호}` }), new Promise(ok => setTimeout(() => ok(null), 2500))]);
      카카오 = r && r.ok ? 'ok' : 'fail';
    } else if (번호) 카카오 = 'nokey';
  } catch { 카카오 = 'fail'; }
  const S = await import('./_sys.js');
  /* 탈퇴 사유(12-01) - 고르는 것만 받는다(적는 칸 없음). 누구인지는 함께 남기지 않는다 */
  const 사유 = ['done', 'few', 'noisy', 'hard', 'privacy', 'etc'].includes(body.why) ? body.why : '';
  await S.기록('withdraw', { level: 카카오 === 'fail' || 카카오 === 'nokey' ? 'warn' : 'info', ...(사유 ? { detail: { why: 사유 } } : {}),
    msg: '손님 계정 탈퇴' + (카카오 === 'ok' ? ' · 카카오 연결 끊음' : 카카오 === 'fail' ? ' · 카카오 연결은 끊지 못함' : 카카오 === 'nokey' ? ' · 카카오 연결은 끊지 못함(KAKAO_ADMIN_KEY 없음)' : '') });
  쿠키(res, '');
  return res.status(200).json({ ok: true });
}
