/* 중개사·소유자·시행사 가입 신청 접수 — 브라우저 대신 여기서 저장한다.
 *
 * bk_demand 와 같은 원칙이다: 키는 서버에만 있고, 표에는 RLS 정책이 없어
 * 브라우저가 직접 넣지 못한다. 방어 순서도 같다 - 검증을 먼저, 속도 제한은 그 뒤.
 * 오타 세 번에 60초 잠기면 그건 방어가 아니라 방해다.
 *
 * 필요한 환경변수
 *   BK_URL         https://xxxx.supabase.co
 *   BK_SECRET_KEY  secret / service_role 키
 */

import crypto from 'node:crypto';
import { notify, mask } from './_notify.js';
import { checkShape, lookupReg, regOpens } from './agent-verify.js';
import { userFrom, overLimit } from './_auth.js';
import { readIdv } from './_idv.js';
import { 색인들 } from './_crypto.js';

const TABLE = 'bk_agent';

/* ── 남의 등록번호로 승인받기를 막는다 (2026-11-03 보안점검) ──
   전에는 번호가 명부에 있고 영업 중이면 누구든 바로 승인됐다 - 번호는 공개 정보라, 남의 사무소 번호만 적으면
   '승인된 파트너' 가 되어 손님 조건 전문을 보고 그 사무소 이름으로 제안할 수 있었다.
   이제 자동 승인은 ① 본인확인을 실제로 받았고(PORTONE_LIVE) ② 그 이름이 명부의 중개업자 이름과 같고
   ③ 같은 번호로 이미 승인된 다른 계정이 없을 때만이다. 아니면 'new' 로 두고 운영자가 본다
   (소속공인중개사처럼 이름이 다른 경우 포함 - 번호 확인 표시 reg_verified 는 그대로 남는다). */
const 이름같음 = (a, b) => !!a && !!b && String(a).replace(/\s+/g, '') === String(b).replace(/\s+/g, '');
async function 번호겹침(regNo, userId) {
  const { BK_URL, BK_SECRET_KEY } = process.env;
  if (!regNo) return false;
  const q = new URLSearchParams({ select: 'id', reg_no: 'eq.' + regNo, status: 'eq.approved', user_id: 'neq.' + userId, limit: '1' });
  try {
    const r = await fetch(`${BK_URL}/rest/v1/${TABLE}?${q}`, { headers: { apikey: BK_SECRET_KEY, Authorization: 'Bearer ' + BK_SECRET_KEY } });
    return r.ok ? (await r.json()).length > 0 : true;      /* 확인을 못 하면 겹친 것으로 - 사람이 본다 */
  } catch { return true; }
}
const 본인맞음 = async (look, name, userId) => process.env.PORTONE_LIVE === '1'
  && 이름같음(name, look && look.hit && look.hit.rep)
  && !(await 번호겹침(look.regNo || look.value, userId));

/* 같은 인스턴스가 살아 있는 동안의 연타 방지 */
const burst = new Map();
const BURST_WINDOW = 60_000, BURST_MAX = 3;

const ipHash = (ip, salt) =>
  crypto.createHash('sha256').update(String(ip) + '|' + salt).digest('hex').slice(0, 32);

function clientIp(req) {
  const f = req.headers['x-forwarded-for'];
  if (typeof f === 'string' && f) return f.split(',')[0].trim();
  return req.headers['x-real-ip'] || req.socket?.remoteAddress || 'unknown';
}

const str = (v, max = 200) => {
  const s = String(v ?? '').trim();
  return s ? s.slice(0, max) : null;
};

/* developer 는 화면에서 뺐지만 여기서는 계속 받는다.
   기존 신청이 남아 있고, 옛 화면을 열어둔 창에서 넘어올 수 있다. */
const ROLES = ['agent', 'owner', 'developer'];
const ROLE_KO = { agent: '공인중개사', owner: '소유자', developer: '시행사' };

/* 소유자는 개인만이 아니다.
   법인이 가진 건물, 신탁등기가 되어 등기부상 소유자가 신탁사인 건물 -
   신탁 건은 형식상 소유자(신탁사)가 아니라 위탁자(시행사)가 물건을 움직인다.
   형식상 소유자만 받으면 정작 올려야 할 사람이 못 올린다. */
const OWNER_TYPES = ['individual', 'corp', 'trustor'];
const OWNER_KO = { individual: '개인', corp: '법인', trustor: '신탁 위탁자' };

/* 숫자만 남긴다. 사람은 하이픈을 넣기도 빼기도 한다. */
const digits = x => String(x ?? '').replace(/[^0-9]/g, '');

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
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } }
  b = b || {};

  /* 사람은 비워두는 칸. 채워져 있으면 사람이 아니다. */
  if (str(b.website)) return res.status(200).json({ ok: true });
  /* 사람은 이 화면들을 3초 안에 통과하지 못한다 */
  if (Number(b.elapsed) < 3000) return res.status(429).json({ error: '너무 빠릅니다. 잠시 후 다시 시도해 주세요' });

  /* 이미 가입한 분이 나중에 자격을 채우러 온다. 새 주소를 낼 자리가 없어
     같은 함수에 갈래로 둔다(함수 상한 12개). */
  if (b.what === 'verify') return verify(req, res, b);

  const role  = ROLES.includes(b.role) ? b.role : null;
  const ownerType = role === 'owner'
    ? (OWNER_TYPES.includes(b.owner_type) ? b.owner_type : 'individual') : null;
  /* 실계약 채널이 붙어 있으면 손으로 적은 이름·연락처를 쓰지 않는다.
     화면에서 무엇을 적었든 서명된 표에 적힌 값만 저장한다 - demand.js 와 같다.
     테스트 MID 일 때는 예전처럼 받는다. 테스트 값으로 공급자를 만들면 안 된다. */
  const idvLive = process.env.PORTONE_LIVE === '1';
  const idv = idvLive ? readIdv(b.idv_token, ((await userFrom(req)) || {}).id) : null;
  if (idvLive && !idv) {
    return res.status(401).json({ error: '본인확인을 먼저 받아주세요', need_idv: true });
  }
  const name  = idv ? str(idv.name, 40) : str(b.name, 40);
  const phone = idv ? idv.phone : String(b.phone ?? '').replace(/-/g, '');

  const bad =
    !role                                        ? '역할이 없습니다' :
    !name || name.length < 2                     ? '성함을 확인해 주세요' :
    !/^01[016789][0-9]{7,8}$/.test(phone)        ? '연락처 형식이 맞지 않습니다' :
    /* 개설등록번호는 가입 자리에서 묻지 않는다(2026-09-21).
       가입은 역할과 연락처까지다 - 자격은 '손님 조건을 열어보려 할 때' 나
       '매물을 올리려 할 때' 따로 받는다(what:'verify').
       적어 보내셨다면 형식만은 여기서 본다. */
    role === 'agent' && str(b.reg_no) && !checkShape(b.reg_no).ok ? checkShape(b.reg_no).reason :
    /* 법인·위탁자라면 어느 법인인지는 있어야 한다. 사람이 확인할 실마리가
       하나도 없으면 승인할 수가 없다 - 그러면 받아둔 의미가 없다. */
    role === 'owner' && ownerType === 'corp' && !str(b.corp_name)
      ? '법인명을 적어주세요' :
    role === 'owner' && ownerType === 'corp' && digits(b.corp_no).length !== 13 && digits(b.biz_no).length !== 10
      ? '법인등록번호(13자리) 또는 사업자등록번호(10자리) 중 하나를 적어주세요' :
    role === 'owner' && ownerType === 'trustor' && !str(b.corp_name)
      ? '위탁자(시행사) 이름을 적어주세요' :
    role === 'owner' && ownerType === 'trustor' && !str(b.trust_co)
      ? '어느 신탁사에 맡기셨는지 적어주세요' :
    null;
  if (bad) return res.status(400).json({ error: bad });

  /* 검증을 통과한 요청만 센다 */
  const ip = clientIp(req);
  const now = Date.now();
  const hits = (burst.get(ip) || []).filter(t => now - t < BURST_WINDOW);
  if (hits.length >= BURST_MAX) {
    return res.status(429).json({ error: '잠시 후 다시 시도해 주세요' });
  }
  hits.push(now); burst.set(ip, hits);

  /* 계정과 이어둬야 나중에 '내가 승인된 파트너인가' 를 물을 수 있다.
     계정 없이 받아주면 user_id 가 null 로 남는다 - 그분은 나중에 로그인해도
     자기 신청과 이어지지 않고, bk_agent_user_idx 가 계정당 하나라 다시 신청할
     수도 없다. 승인은 됐는데 아무것도 못 쓰는 자리가 만들어진다.
     화면도 로그인을 먼저 받지만, 화면만 막으면 막은 것이 아니다. */
  const owner = await userFrom(req);
  if (!owner) {
    return res.status(401).json({ error: '먼저 로그인해 주세요', need_login: true });
  }

  /* 사람이 하나씩 열어주던 것은 2026-09-14 에 없앴다 - 기다리는 동안 파트너는
     아무것도 못 하고, 그 사이 들어온 손님 조건은 아무에게도 안 간다.
     다만 '확인 없이 연다' 는 뜻은 아니다(2026-09-21 에 고쳤다).
     되돌리려면 환경변수 BK_AUTO_APPROVE 를 '0' 으로 둔다. */
  /* 자격이 확인된 신청만 바로 연다.
     공인중개사는 등록번호가 공공데이터와 맞아떨어져야 하고, 소유자·시행사는
     확인할 실마리(법인명·신탁사 등)가 이미 위에서 걸러졌다.
     확인 전이면 'new' 로 두고 요약만 보여준다 - 손님 조건 전문은 자격이
     확인된 뒤에 열린다. */
  /* ⚠ 전에는 `b.reg_verified === true` 를 그대로 믿었다 - 화면이 보내온 값이다.
     화면을 거치지 않고 그 한 줄만 넣으면 **승인된 파트너**가 됐다.
     이제 서버가 공공데이터를 직접 본다. 화면이 뭐라고 보내든 상관없다.
     번호를 안 적었으면 열지 않는다 - 자격은 나중에 what:'verify' 로 받는다. */
  const look = role === 'agent' && str(b.reg_no)
    ? await lookupReg(b.reg_no, b.sigun) : null;
  const verified = role === 'agent' ? regOpens(look) : true;
  /* 소유자·시행사는 공공 명부로 확인할 길이 없다 - 운영자가 보고 승인한다(2026-11-03 대표님 '찾은 문제 다 고쳐').
     전에는 바로 승인돼, 가격을 비운 물건 하나로 그 동네 조건 전부에 제안을 보낼 수 있었다 */
  const autoApprove = process.env.BK_AUTO_APPROVE !== '0' && verified
    && role === 'agent' && await 본인맞음(look, name, owner.id);

  const row = {
    role, name, phone,
    status: autoApprove ? 'approved' : 'new',
    user_id: owner.id,
    email:    str(b.email, 120),
    /* 상호는 **명부에 적힌 것**을 먼저 쓴다 - 번호만 맞고 이름은 다른
       사무소로 남으면, 운영 화면에서 그 줄을 믿을 수 없게 된다.
       상호는 '누구인가' 라서 명부가 이겨야 한다. */
    office:   str((look && look.hit && look.hit.office) || b.office, 80),
    reg_no:   str((look && look.regNo) || b.reg_no, 40),
    /* ⚠ **서버가 본 결과**를 적는다. 화면이 보내온 값을 그대로 담으면,
       운영 화면에 '(공공데이터 확인됨)' 이라고 찍히는 줄을 신청자가 스스로
       만들 수 있다 - 확인했다는 표시는 확인한 쪽만 붙일 수 있어야 한다. */
    reg_verified: verified && role === 'agent',
    /* ⚠ 주소는 **반대다.** 적어 보낸 것을 먼저 쓴다.
       중개사님은 주소 검색으로 정확한 도로명을 골라 보내는데, 경기 실시간 명부가
       주는 주소는 `LEGALDONG_NM`(예: '덕풍동') 한 마디뿐이다 - 명부를 먼저 쓰면
       **정확한 주소를 동 이름으로 덮어쓴다.** 주소는 신분이 아니라 연락에 쓰는
       값이라, 틀리면 운영 화면에서 눈으로 보인다. */
    addr:     str(b.addr || (look && look.hit && look.hit.addr), 200),
    relation: str(b.relation, 40),
    biz_no:   str(b.biz_no, 20),
    dev_type: str(b.dev_type, 40),
    owner_type: ownerType,
    corp_name:  str(b.corp_name, 80),
    corp_no:    digits(b.corp_no).slice(0, 13) || null,
    trust_co:   str(b.trust_co, 80),
    done:     str(b.done, 20),
    memo:     str(b.memo, 500),
    ip_hash:  ipHash(ip, BK_SECRET_KEY),
    ua:       str(req.headers['user-agent'], 200),
  };

  const post = body => fetch(`${BK_URL}/rest/v1/${TABLE}`, {
    method: 'POST',
    headers: {
      apikey: BK_SECRET_KEY,
      Authorization: 'Bearer ' + BK_SECRET_KEY,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    },
    body: JSON.stringify(body),
  });

  try {
    let r = await post(row);

    /* 표를 아직 안 만들었거나 컬럼이 없으면 알아볼 수 있게 답한다 */
    if (!r.ok) {
      const t = await r.text();
      if (/relation .* does not exist|PGRST205/i.test(t)) {
        return res.status(503).json({ error: '신청 표가 아직 준비되지 않았습니다 (bk_agent)' });
      }
      /* 이미 신청한 경우는 실패가 아니다.
         다만 어느 쪽에 걸렸는지는 알려야 한다 - 계정당 한 번(bk_agent_user_idx)인데
         "같은 번호로 접수됐다"고만 하면 번호를 바꿔가며 다시 시도하게 된다. */
      if (/duplicate key|23505/i.test(t)) {
        return res.status(200).json(await 겹친신청(BK_URL, BK_SECRET_KEY, { t, owner, idv, name, phone, role }));
      }
      /* 컬럼이 없더라도 신청 자체는 살린다.
         0016 은 칸을 넷 늘렸다 - 하나만 빼고 다시 넣으면 다음 칸에서 또 걸린다.
         걸릴 때마다 그 칸을 빼고, 뺀 값은 메모에 적어 사람이 보게 남긴다. */
      let body = row, note = [], miss = t, dropped = 0;
      while (dropped < 8) {
        const m = miss.match(/'([a-z_]+)' column/i);
        if (!m || body[m[1]] === undefined) break;
        const k = m[1];
        if (body[k]) note.push(`${k}=${body[k]}`);
        const { [k]: _drop, ...rest } = body;
        body = rest; dropped++;
        if (note.length) {
          body = { ...body, memo: [row.memo, '[표에 없는 칸] ' + note.join(' · ')]
            .filter(Boolean).join(' / ').slice(0, 500) };
        }
        r = await post(body);
        if (r.ok) return res.status(200).json({ ok: true });
        miss = await r.text();
      }
      return res.status(500).json({ error: '저장에 실패했습니다' });
    }
    const sent = await notify(req, {
      subject: `새 파트너 ${autoApprove ? '가입' : '신청'} · ${ROLE_KO[row.role] || row.role}`,
      rows: [
        ['처리', autoApprove
          ? '자동 승인됨 · 등록번호 공공데이터 확인됨'
          : (row.role === 'agent'
              ? '자격 확인 전 · 목록 요약만 보입니다 (등록번호를 확인하면 열립니다)'
              : '승인 대기')],
        ['역할', ROLE_KO[row.role] || row.role],
        ['성함', row.name || '-'],
        ['연락처', mask(row.phone)],
        ['사무소 · 물건', row.office || row.addr || '-'],
        ['등록번호 · 사업자', (row.reg_no || row.biz_no || '-') + (row.reg_no ? (row.reg_verified ? ' (공공데이터 확인됨)' : ' (형식만 확인)') : '')],
        ...(row.owner_type ? [['소유 형태', OWNER_KO[row.owner_type] || row.owner_type]] : []),
        ...(row.corp_name ? [['법인 · 위탁자', row.corp_name + (row.corp_no ? ` (${row.corp_no})` : '')]] : []),
        ...(row.trust_co ? [['신탁사', row.trust_co + ' - 등기부 또는 신탁원부로 위탁자 확인 필요']] : []),
        ['이메일', row.email || '-'],
      ],
      link: '/#/ops/live',
    });
    return res.status(200).json({ ok: true, approved: autoApprove,
      notified: sent && sent.ok ? 'ok' : (sent && sent.skipped) || 'unknown' });
  } catch (e) {
    return res.status(500).json({ error: '저장 중 문제가 생겼습니다' });
  }
}

/* ── 이미 있는 신청과 겹쳤을 때 (2026-10-30) ──
   대표님: "인증하고 신청했는데 왜 또 가입절차가 나오지?"
   같은 번호·같은 역할(bk_agent_uniq)의 신청이 **다른 계정**에 있으면 전에는 '이미 신청하셨습니다' 로만
   답했다. 지금 계정에는 신청이 없으니 파트너 화면을 누를 때마다 가입으로 되돌아갔다.
   (카카오로 신청하고 네이버로 들어온 경우, 로그인 전 시절에 계정 없이 남은 신청 등)
   ① 이 계정에 이미 신청이 있으면 'account' - 어느 인덱스에 먼저 걸렸든 계정이 기준이다.
   ② 실계약 본인확인으로 받은 이름·번호가 그 신청과 같으면 같은 사람이다 - 지금 계정으로 옮겨 잇는다.
      ⚠ 본인확인 없이 손으로 적은 번호로는 옮기지 않는다 - 남의 번호를 적어 승인된 신청을 가져갈 수 있다.
   ③ 못 이으면 'phone' - 화면이 '처음 신청한 로그인으로 들어오세요' 를 안내한다. */
async function 겹친신청(BK_URL, KEY, { t, owner, idv, name, phone, role }) {
  const h = { apikey: KEY, Authorization: 'Bearer ' + KEY };
  const 한줄 = async q => {
    try { const r = await fetch(`${BK_URL}/rest/v1/${TABLE}?${q}`, { headers: h }); return r.ok ? ((await r.json())[0] || null) : null; }
    catch { return null; }
  };
  const 내것 = await 한줄(new URLSearchParams({ select: 'id', user_id: 'eq.' + owner.id, limit: '1' }));
  if (내것 || /bk_agent_user_idx/.test(t)) return { ok: true, already: true, why: 'account' };
  /* 번호가 암호화돼 있으면 색인(phone_idx)으로, 예전 평문 줄은 번호로 찾는다 (2026-11-12) */
  const 번호색인 = /^01\d{8,9}$/.test(String(phone)) ? 색인들(phone, 'phone') : [];
  const 그것 = await 한줄(new URLSearchParams({ select: 'id,name,user_id', role: 'eq.' + role, limit: '1',
    ...(번호색인.length ? { or: `(phone.eq.${phone},${번호색인.map(h => `phone_idx.eq.${h}`).join(',')})` } : { phone: 'eq.' + phone }) }));
  const 같은이름 = 그것 && String(그것.name || '').replace(/\s+/g, '') === String(name || '').replace(/\s+/g, '');
  if (그것 && idv && 같은이름) {
    try {
      const r = await fetch(`${BK_URL}/rest/v1/${TABLE}?id=eq.${encodeURIComponent(그것.id)}`, {
        method: 'PATCH', headers: { ...h, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({ user_id: owner.id }) });
      if (r.ok) return { ok: true, linked: true };
    } catch { /* 못 이으면 아래로 */ }
  }
  return { ok: true, already: true, why: 'phone' };
}

/* ── 자격 확인 ──
   가입은 역할·연락처까지만 받는다. 손님 조건을 열어보려 하거나 매물을 올리려 할 때
   이 자리로 온다. 통과하면 status 를 approved 로 올린다.

   ⚠ 계정으로만 찾는다. 화면이 보내오는 id 는 믿지 않는다 -
   남의 신청을 승격시키는 길이 열린다. */
export async function verify(req, res, b) {
  const { BK_URL, BK_SECRET_KEY } = process.env;
  const user = await userFrom(req);
  if (!user) return res.status(401).json({ error: '먼저 로그인해 주세요', need_login: true });
  if (overLimit('agverify:' + user.id, 10, 3600e3)) return res.status(429).json({ error: '여러 번 접수하셨습니다 - 한 시간 뒤에 다시 시도해 주세요' });

  const q = new URLSearchParams({ select: '*', user_id: 'eq.' + user.id, limit: '1' });
  const r0 = await fetch(`${BK_URL}/rest/v1/${TABLE}?${q}`, {
    headers: { apikey: BK_SECRET_KEY, Authorization: 'Bearer ' + BK_SECRET_KEY } });
  if (!r0.ok) return res.status(502).json({ error: '신청을 확인하지 못했습니다' });
  const me = (await r0.json())[0];
  if (!me) return res.status(404).json({ error: '먼저 파트너 가입을 해주세요', need_join: true });
  if (me.status === 'approved') return res.status(200).json({ ok: true, already: true });
  /* 운영자가 보류한 신청은 스스로 다시 열 수 없다 - 전에는 what:'verify' 한 번이면 다시 승인됐다 (2026-11-03) */
  if (me.status === 'rejected') return res.status(403).json({ error: '보류된 신청입니다 - 고객센터로 문의해 주세요' });

  const patch = {};
  let look_ = null;
  if (me.role === 'agent') {
    /* 공공데이터와 맞아떨어져야 연다. 형식만 맞는 번호로는 열지 않는다 -
       손님 조건 전문이 걸린 문이다.
       ⚠ 그 대조를 **서버가 직접 한다.** 전에는 화면이 보내온 reg_verified 를
       믿었는데, 그러면 이 한 줄을 그냥 넣는 쪽에 문을 열어 주는 것이다. */
    const look = look_ = await lookupReg(b.reg_no, b.sigun);
    if (!look.ok) return res.status(400).json({ error: look.reason });
    if (!regOpens(look)) {
      /* 명부에서 못 찾았거나(최근 개설 - 공공데이터 반영이 늦다) 휴업·폐업으로 나오면
         **문은 열지 않되 신청은 받는다** (2026-12-21 한실장님 '고치고 배포해').
         전에는 400 으로 돌려보내 화면의 '이대로 신청하기' 가 아무것도 남기지 못했다 -
         화면은 '담당자가 확인 후 연락드립니다' 라고 말하는데 실제로는 아무도 몰랐다.
         번호는 '확인 안 됨' 으로 남기고 상태는 늘 'new' - 운영자가 보고 승인한다. */
      const keep = { reg_no: str(look.regNo || b.reg_no, 40), reg_verified: false, status: me.status === 'contacted' ? 'contacted' : 'new' };
      if (look.hit && look.hit.office) keep.office = str(look.hit.office, 80);
      else if (str(b.office))          keep.office = str(b.office, 80);
      if (str(b.addr))                 keep.addr   = str(b.addr, 200);
      else if (look.hit && look.hit.addr) keep.addr = str(look.hit.addr, 200);
      const rk = await fetch(`${BK_URL}/rest/v1/${TABLE}?id=eq.${me.id}`, {
        method: 'PATCH',
        headers: { apikey: BK_SECRET_KEY, Authorization: 'Bearer ' + BK_SECRET_KEY,
                   'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify(keep),
      });
      if (!rk.ok) {
        const t = await rk.text().catch(() => '');
        console.error('[agent:verify:pending]', rk.status, t.slice(0, 160));
        return res.status(502).json({ error: '자격을 저장하지 못했습니다' });
      }
      /* 운영자에게 알린다 - '1~2영업일 안에 연락드립니다' 라고 약속하는데 새로 들어온 줄을 아무도 몰랐다 (2026-12-23) */
      /* 이미 접수한 번호를 다시 보냈거나 하루 세 번을 넘으면 메일은 보내지 않는다 - 신청은 그대로 저장된다 (2026-12-24 코드리뷰) */
      if (me.reg_no !== keep.reg_no && !overLimit('agmail:' + user.id, 3, 864e5)) await notify(req, { subject: '파트너 자격 접수 · 직접 확인 필요',
        rows: [['성함', me.name || '-'], ['연락처', mask(me.phone)], ['사무소', keep.office || me.office || '-'], ['등록번호', keep.reg_no || '-'],
          ['까닭', look.hit ? `명부 상태 '${look.state}'` : '공공데이터에서 찾지 못함'], ['주소', keep.addr || me.addr || '-']], link: '/#/ops/live' }).catch(() => null);
      return res.status(200).json({ ok: true, status: keep.status, verified: false,
        note: look.hit ? `등록은 확인했지만 현재 상태가 '${look.state}' 입니다` : '공공데이터에서 아직 찾지 못했습니다' });
    }
    patch.reg_no = str(look.regNo || b.reg_no, 40);
    patch.reg_verified = true;
    /* 상호는 **명부에 적힌 것**을 먼저 쓴다. 적어 보낸 것을 그대로 담으면
       번호만 맞고 이름은 다른 사무소로 남을 수 있다 - 상호는 '누구인가' 다.
       주소는 반대다. 적어 보낸 것을 먼저 쓴다 - 중개사님은 주소 검색으로 정확한
       도로명을 골라 보내는데, 경기 실시간 명부가 주는 주소는 '덕풍동' 한 마디뿐이라
       명부를 먼저 쓰면 정확한 주소를 동 이름으로 덮어쓴다. */
    if (look.hit && look.hit.office) patch.office = str(look.hit.office, 80);
    else if (str(b.office))          patch.office = str(b.office, 80);
    if (str(b.addr))                 patch.addr   = str(b.addr, 200);
    else if (look.hit && look.hit.addr) patch.addr = str(look.hit.addr, 200);
  }
  patch.status = process.env.BK_AUTO_APPROVE === '0' ? 'new' : 'approved';
  if (me.role !== 'agent' || (patch.status === 'approved' && !(await 본인맞음(look_, me.name, user.id)))) patch.status = 'new';

  const r = await fetch(`${BK_URL}/rest/v1/${TABLE}?id=eq.${me.id}`, {
    method: 'PATCH',
    headers: { apikey: BK_SECRET_KEY, Authorization: 'Bearer ' + BK_SECRET_KEY,
               'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify(patch),
  });
  if (!r.ok) {
    const t = await r.text().catch(() => '');
    console.error('[agent:verify]', r.status, t.slice(0, 160));
    return res.status(502).json({ error: '자격을 저장하지 못했습니다' });
  }
  return res.status(200).json({ ok: true, status: patch.status });
}
