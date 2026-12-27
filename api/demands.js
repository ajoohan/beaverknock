/* 운영 조회 — 접수된 수요 조건을 읽는다.
 *
 * 서비스 키는 이 함수 안에서만 쓴다. 브라우저로 절대 내려보내지 않는다.
 * 브라우저는 접근 암호만 보내고, 조회는 여기서 대신 한다.
 *
 * 필요한 환경변수 (Vercel > Settings > Environment Variables)
 *   BK_URL         https://gmbtsucasfwqskfvugzo.supabase.co
 *   BK_SECRET_KEY  service_role 키  ← 절대 커밋하지 않는다
 *   BK_OPS_PASS    운영자 접근 암호
 */

import { opsAccount, opsNeedsPass, opsOpenUntil, opsPassCheck, makeOpsLinkToken, sameSecret, sbHeaders, sbUrl, overLimit, ipOf } from './_auth.js';
import { logOps } from './_opslog.js';

const TABLE = 'bk_demand';

/* 휴대폰만 가리고 사무소 유선(02 · 031 · 070 …)은 그대로 내보내던 것 - 유선 · 그 밖의 번호도 끝 네 자리만 남긴다 (2026-12-23 보안 점검) */
const maskPhone = p => {
  const n = String(p ?? '').replace(/[-\s.]/g, '');
  if (!/^\+?\d{7,}$/.test(n)) return n;
  const m = n.match(/^(01[016789]|02|0\d{2})(\d{3,4})(\d{4})$/);
  return m ? `${m[1]}-****-${m[3]}` : '****' + n.slice(-4);
};
/* 부운영자용 - 손님 · 운영자가 적은 글 안의 전화번호 · 메일도 가린다 (신고 내용 · 처리 메모) */
const 글가림 = t => typeof t !== 'string' ? t : t
  .replace(/(0\d{1,2})[-.\s]?(\d{3,4})[-.\s]?(\d{4})/g, '$1-****-$3')
  .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, m => 메일가림(m));
const maskName = s => {
  const t = String(s ?? '').trim();
  if (t.length <= 1) return t;
  if (t.length === 2) return t[0] + '○';
  return t[0] + '○'.repeat(t.length - 2) + t[t.length - 1];
};

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST 만 받습니다' });

  const { BK_URL, BK_SECRET_KEY, BK_OPS_PASS } = process.env;
  if (!BK_URL || !BK_SECRET_KEY || !BK_OPS_PASS) {
    return res.status(503).json({
      error: '서버에 환경변수가 설정되지 않았습니다',
      need: ['BK_URL', 'BK_SECRET_KEY', 'BK_OPS_PASS'].filter(k => !process.env[k]),
    });
  }

  /* 암호는 본문으로 받는다 — HTTP 헤더는 latin-1 만 담을 수 있어 한글 암호가 깨진다.
     본문이면 로그·리퍼러에 남을 위험도 없다. */
  let payload = typeof req.body === 'object' && req.body ? req.body : {};
  if (typeof req.body === 'string') { try { payload = JSON.parse(req.body); } catch { payload = {}; } }
  const pass = payload.pass;
  /* 계정을 먼저 본다. 로그인도 안 한 요청에 암호를 시험할 기회를 주지 않는다.
     암호는 사람 사이를 돌아다니고, 새면 누가 열었는지도 남지 않는다.
     BK_OPS_USERS 가 비어 있으면 명단은 안 보고 누구인지만 알아둔다. */
  const gate = await opsAccount(req);
  if (gate.error) return res.status(gate.code).json({ error: gate.error });
  const opsUser = gate.user;
  /* 부운영자 - 원문 보기 · 임시 링크는 막고, 목록의 연락처 · 메일은 늘 가린다 */
  const 부 = !!gate.sub;

  /* 로그인으로 이미 확인이 끝났으면 암호는 묻지 않는다.
     명단(BK_OPS_USERS)이 비어 있을 때만 암호가 유일한 문이라 그때는 그대로 받는다. */
  /* 틀린 암호는 IP 마다 10분에 10번까지 - 400ms 쉬기만으로는 한꺼번에 보내는 시도를 못 막았다 (2026-11-03 보안점검) */
  if (opsNeedsPass(gate)) {
    const bad = opsPassCheck(req, pass, BK_OPS_PASS);
    if (bad) { await new Promise(r => setTimeout(r, 400)); return res.status(bad.code).json({ error: bad.error }); }
  }

  /* 운영 화면이 보는 것은 여기로 모은다.
     따로 함수를 두는 편이 깔끔하지만 Vercel 함수 상한(12개)에 걸린다.
     문(계정 + 암호)이 어차피 같으니 한 지붕 아래 둔다. */
  /* 운영 임시 링크 발급 - 진짜 암호로 연 사람(또는 명단 계정)만. 링크로 들어온 사람이 링크를 또 만들어 기한을 늘리지 못하게 */
  if (payload.what === 'whoami') return res.status(200).json({ ok: true, role: 부 ? 'sub' : 'admin' });
  if (payload.what === 'ops-link') {
    if (부) return res.status(403).json({ error: '부운영자는 임시 링크를 만들 수 없습니다' });
    if (opsNeedsPass(gate) && !sameSecret(pass, BK_OPS_PASS)) return res.status(403).json({ error: '접근 암호로 연 뒤에 만들 수 있습니다' });
    const t = makeOpsLinkToken(BK_OPS_PASS, payload.days);
    await logOps(req, opsUser, { action: 'ops-link', detail: '기한 ' + new Date(t.until).toISOString().slice(0, 10) });
    return res.status(200).json({ ok: true, ...t });
  }
  /* 시스템 (2026-11-22) - 오류 · 발송 실패 · 아침 점검 · 사용 현황. 다시 보내기는 운영자만(부운영자 막음) */
  if (payload.what === 'sys' || payload.what === 'sys-retry' || payload.what === 'sys-usage' || payload.what === 'sys-check' || /^sys-backup/.test(String(payload.what))) {
    const S = await import('./_sys.js');
    /* 임시 백업 (2026-11-23) - 목록은 부운영자도, 내려받기 · 지금 백업은 운영자만(손님 연락처가 잠긴 채 들어 있다) */
    if (payload.what === 'sys-backup') return res.status(200).json({ ok: true, rows: await S.백업목록() });
    if (payload.what === 'sys-backup-url' || payload.what === 'sys-backup-now') {
      if (부 || !gate.member) return res.status(403).json({ error: '백업 내려받기 · 지금 백업은 명단에 있는 운영자만 할 수 있습니다' });
      if (payload.what === 'sys-backup-now') { const r = await S.임시백업(); await logOps(req, opsUser, { action: 'sys-backup', count: r.파일.length, detail: r.빠짐.length ? `빠짐 ${r.빠짐.length}` : '' }); return res.status(200).json({ ok: true, 날: r.날, 표: r.표, 빠짐: r.빠짐 }); }
      const u = await S.백업주소(payload.path);
      if (u.url) await logOps(req, opsUser, { action: 'sys-backup-get', reveal: true, detail: String(payload.path).slice(0, 80) });
      return res.status(u.url ? 200 : 400).json(u.url ? { ok: true, url: u.url } : u);
    }
    if (payload.what === 'sys-usage') { const u = await S.사용현황(); return res.status(u.error ? 502 : 200).json(u.error ? u : { ok: true, ...u }); }
    if (payload.what === 'sys-check') { const r = await S.점검(String(process.env.ALERT_SITE || 'https://beaverknock.co.kr').replace(/\/+$/, '')); return res.status(200).json({ ok: true, ...r }); }
    if (payload.what === 'sys-retry') {
      if (부 || !gate.member) return res.status(403).json({ error: '다시 보내기는 명단에 있는 운영자만 할 수 있습니다' });
      const r = await S.다시보내기(payload.id);
      await logOps(req, opsUser, { action: 'sys-retry', detail: r.ok ? '다시 보냄' : String(r.error || '').slice(0, 100) });
      return res.status(r.ok ? 200 : 400).json(r.ok ? { ok: true } : r);
    }
    const x = await S.최근(['client-error', 'server-error', 'send', 'health', 'cron', 'retry'].includes(payload.kind) ? payload.kind : '', payload.days, 부);
    return res.status(x.error ? 502 : 200).json(x.error ? x : { ok: true, rows: x.rows || [], need: x.need || '' });
  }
  /* 1:1 문의 (2026-11-28) - 목록 · 답하기. 부운영자도 답할 수 있다(메일 주소만 가림). 답은 손님 메일로 보내고 열람 기록에 남긴다 */
  if (payload.what === 'inq' || payload.what === 'inq-reply') {
    const S = await import('./_sys.js');
    if (payload.what === 'inq') {
      const x = await S.문의목록(payload.days, 부);
      if (x.rows) await logOps(req, opsUser, { action: 'inq', reveal: !부, count: x.rows.length });
      return res.status(x.rows ? 200 : 502).json(x.rows ? { ok: true, rows: x.rows } : { error: x.need ? '시스템 기록 표가 없습니다(SQL 0046)' : (x.error || '불러오지 못했습니다') });
    }
    const r = await S.문의답(payload.id, payload.text, opsUser && opsUser.email);
    if (!r.ok) return res.status(400).json({ error: r.error || '답하지 못했습니다' });
    let 메일 = 'none';
    if (r.email) {
      const { notify } = await import('./_notify.js');
      const 글 = String(r.text || '').replace(/\s+/g, ' ');
      const m = await notify(req, { to: r.email, subject: '1:1 문의에 답을 드렸습니다', rows: [['문의', `${r.topic} - ${글.length > 60 ? 글.slice(0, 60) + '…' : 글}`], ['답', String(payload.text || '').slice(0, 1500)]],
        link: '/#/ask', cta: '내 문의 보기', note: '이 메일은 보내기 전용입니다. 더 물어보실 것은 사이트의 1:1 문의로 보내 주세요.' }).catch(() => null);
      메일 = m && m.ok ? 'sent' : 'failed';
    }
    await logOps(req, opsUser, { action: 'inq-reply', detail: `${r.다시답 ? '답 고침' : '답함'} · 메일 ${메일}` });
    return res.status(200).json({ ok: true, mail: 메일 });
  }
  if (payload.what === 'log')         return readLog(req, res, { ...payload, __sub: 부 }, opsUser);
  if (payload.what === 'reports')     return readReports(req, res, { ...payload, __sub: 부 }, opsUser);
  if (payload.what === 'report-mark') return markReport(req, res, payload, opsUser);
  if (payload.what === 'lreports')    return readListingReports(req, res, opsUser, 부);
  if (payload.what === 'lreport-mark') return markListingReport(req, res, payload, opsUser);
  if (payload.what === 'listings')    return readListings(req, res, { ...payload, __sub: 부 }, opsUser);
  /* 국세청 사업자 상태 (2026-12-24) - 승인 전에 휴업 · 폐업을 가린다. 번호는 신청 줄에서 서버가 읽는다 */
  if (payload.what === 'biz') {
    const id = String(payload.id || '');
    if (!/^[0-9a-f-]{36}$/i.test(id)) return res.status(400).json({ error: '신청 번호가 맞지 않습니다' });
    if (overLimit('biz:' + ipOf(req), 100, 36e5)) return res.status(429).json({ error: '조금 뒤 다시 눌러 주세요' });
    const r = await fetch(sbUrl('bk_agent', `select=id,biz_no&id=eq.${id}&limit=1`), { headers: sbHeaders() });
    if (!r.ok) return res.status(502).json({ error: '신청을 불러오지 못했습니다' });
    const a = (await r.json())[0];
    if (!a || !a.biz_no) return res.status(404).json({ error: '사업자등록번호를 적지 않은 신청입니다' });
    const { 사업자상태 } = await import('./_open.js');
    const o = await 사업자상태(a.biz_no);
    return res.status(200).json(o.error ? { ok: false, error: o.error } : { ok: true, ...o });
  }
  if (payload.what === 'users')       return readUsers(req, res, { ...payload, __sub: 부 }, opsUser);
  if (payload.what === 'stats')       return readStats(req, res, payload, opsUser);
  if (payload.what === 'mark-sent')   return markSent(req, res, payload, opsUser);
  /* 개인정보 암호화 전환 (2026-11-12) - 예전에 평문으로 저장된 줄을 한 번에 최대 200줄씩 암호화해 다시 쓴다. 운영자만 */
  if (payload.what === 'enc-status' || payload.what === 'enc-migrate') {
    if (부) return res.status(403).json({ error: '운영자만 할 수 있습니다' });
    const { 암호전환 } = await import('./_encmig.js');
    const out = await 암호전환(payload.what === 'enc-migrate');
    if (payload.what === 'enc-migrate') await logOps(req, opsUser, { action: 'enc-migrate', count: out.바꿈 || 0 });
    return res.status(out.error ? 503 : 200).json(out);
  }
  if (payload.what === 'agents')      return readAgents(req, res, { ...payload, reveal: payload.reveal === true && !부 }, opsUser);

  const limit  = Math.min(parseInt(payload.limit, 10) || 200, 1000);
  const kind   = payload.kind;                 // home | shop | office | storage
  const days   = parseInt(payload.days, 10) || 0;
  const reveal = payload.reveal === true && !부;      // 연락처 원문 보기 - 부운영자는 늘 가림

  const q = new URLSearchParams();
  q.set('select', '*');
  q.set('order', 'created_at.desc');
  q.set('limit', String(limit));
  if (['home', 'shop', 'office', 'storage'].includes(kind)) q.set('kind', 'eq.' + kind);
  if (days > 0) q.set('created_at', 'gte.' + new Date(Date.now() - days * 864e5).toISOString());

  let rows;
  try {
    const r = await fetch(`${BK_URL}/rest/v1/${TABLE}?${q}`, {
      headers: {
        apikey: BK_SECRET_KEY,
        Authorization: 'Bearer ' + BK_SECRET_KEY,
        Prefer: 'count=exact',
      },
    });
    if (!r.ok) {
      const t = await r.text();
      return res.status(502).json({ error: 'DB 조회 실패', status: r.status, detail: t.slice(0, 300) });
    }
    rows = await r.json();
  } catch (e) {
    return res.status(502).json({ error: 'DB에 닿지 못했습니다', detail: String(e).slice(0, 200) });
  }

  /* 기본은 가림. 필요할 때만 원문을 내린다 — 열어본 흔적이 남도록 응답에 표시한다 */
  const out = rows.map(x => ({
    ...x,
    name:  reveal ? x.name  : maskName(x.name),
    phone: reveal ? x.phone : maskPhone(x.phone),
    birth: reveal ? x.birth : (x.birth ? String(x.birth).slice(0, 4) + '****' : null),
  }));

  /* 누가 언제 무엇을 봤는지 남긴다. 특히 연락처를 드러낸 조회는 반드시.
     기다렸다 보낸다 - 서버리스는 응답과 함께 접혀서, 띄워만 두면 사라진다. */
  await logOps(req, opsUser, { action: 'demands', reveal, count: out.length,
    detail: [kind || '', days ? days + '일' : ''].filter(Boolean).join(' · ') || null });

  res.status(200).json({
    count: out.length,
    revealed: reveal,
    fetchedAt: new Date().toISOString(),
    /* 문이 열려 있다면 언제 닫히는지 화면이 말할 수 있어야 한다.
       열어둔 것을 잊는 것이 이 기능의 유일한 위험이므로, 눈에 보이게 둔다. */
    openUntil: opsOpenUntil() || null,
    guest: !!gate.guest,
    role: 부 ? 'sub' : 'admin',
    rows: out,
  });
}

/* ── 운영 화면 열람 기록 ──
   남기기만 하고 아무도 안 보면 기록이 아니라 저장 공간이다. */
export async function readLog(req, res, p, opsUser) {
  const limit = Math.min(parseInt(p.limit, 10) || 200, 1000);
  try {
    const q = new URLSearchParams({ select: '*', order: 'at.desc', limit: String(limit) });
    /* 연락처를 드러낸 조회만 따로 볼 수 있어야 한다 - 그게 이 표를 보는 이유다 */
    if (p.only === 'reveal') q.set('reveal', 'is.true');
    /* 손님이 고친 조건(demand-edit)은 운영자가 한 일이 아니다 - 따로 본다(2026-10-15 리뷰).
       섞어 두면 한 번에 읽는 줄 수 안에서 '누가 연락처를 열어 봤나' 가 손님 수정에 밀려난다. */
    /* 손님이 바꾼 상태(멈춤·재개·종료·연장)도 손님 쪽에 넣고, 서류 판독 기록(하루 상한을 세는 용도)은 보이지 않는다 (2026-11-03) */
    else if (p.only === 'edit') q.set('action', 'in.(demand-edit,demand-pause,demand-resume,demand-close,demand-extend)');
    else q.set('action', 'not.in.(demand-edit,demand-pause,demand-resume,demand-close,demand-extend,contract-scan)');
    const r = await fetch(sbUrl('bk_ops_log', q.toString()), { headers: sbHeaders() });
    if (!r.ok) {
      const t = await r.text();
      if (/does not exist|PGRST205/i.test(t)) {
        return res.status(200).json({ rows: [], at: new Date().toISOString(),
          note: '기록 표가 아직 없습니다 (0011 마이그레이션 필요)' });
      }
      return res.status(500).json({ error: '기록을 불러오지 못했습니다' });
    }
    let rows = await r.json();
    /* 부운영자에게는 메일 원문을 주지 않는다 (2026-12-23) */
    if (p.__sub) rows = rows.map(x => ({ ...x, email: 메일가림(x.email) }));
    /* 최근 24시간 본인확인 거절 수는 **따로** 센다 (2026-10-09). 화면이 받은 rows 는
       최근 limit 줄뿐이고 '연락처 열어본 것만' 필터가 걸리면 거절 줄이 아예 빠진다 -
       그 안에서 세면 전부 거절되는 중에도 '켜짐' 이 떴다. 50 건이면 충분히 '많다' 다. */
    let idvRejects = null;
    try {
      const since = new Date(Date.now() - 864e5).toISOString();
      const rq = new URLSearchParams({ select: 'at,detail', action: 'eq.idv-reject',
        at: 'gte.' + since, order: 'at.desc', limit: '50' });
      const rr = await fetch(sbUrl('bk_ops_log', rq.toString()), { headers: sbHeaders() });
      if (rr.ok) { const x = await rr.json(); idvRejects = { n: x.length, last: x[0] || null }; }
    } catch (_) { /* 못 셌으면 null - 화면은 rows 로 물러선다 */ }
    /* 이 조회 자체는 기록하지 않는다. 기록을 보는 일이 기록을 밀어내면 안 된다. */
    return res.status(200).json({ rows, idvRejects, at: new Date().toISOString() });
  } catch (e) {
    return res.status(500).json({ error: '기록을 불러오지 못했습니다' });
  }
}

/* ── 신고 ──
   손님이 신고한 제안을 모아 본다. 메일로도 가지만, 무엇을 이미 처리했는지는
   목록에서 봐야 안다. 메일만 있으면 같은 건을 두 번 보거나 묻힌다. */
async function readReports(req, res, p, opsUser) {
  const limit = Math.min(parseInt(p.limit, 10) || 200, 500);
  try {
    const q = new URLSearchParams({
      select: 'id,created_at,reported_at,report_type,report_detail,report_status,report_note,'
            + 'addr,bname,dep,rent,demand_id,agent_id,status',
      order: 'reported_at.desc', limit: String(limit),
    });
    q.set('reported_at', 'not.is.null');
    /* 아직 손 안 댄 것만 보고 싶을 때가 대부분이다 */
    if (p.only === 'todo') q.set('report_status', 'is.null');

    const r = await fetch(sbUrl('bk_proposal', q.toString()), { headers: sbHeaders() });
    if (!r.ok) {
      const t = await r.text();
      if (/report_status|reported_at|does not exist|PGRST205/i.test(t)) {
        return res.status(200).json({ rows: [], at: new Date().toISOString(),
          note: '신고 칸이 아직 없습니다 (0013·0014 마이그레이션 필요)' });
      }
      return res.status(500).json({ error: '신고를 불러오지 못했습니다' });
    }
    const rows = await r.json();

    /* 어느 지역 조건이었는지, 어느 사무소가 보낸 것인지 붙여준다.
       신고 한 건만 봐서는 무엇을 봐야 할지 알 수 없다. */
    const dIds = [...new Set(rows.map(x => x.demand_id).filter(Boolean))];
    const aIds = [...new Set(rows.map(x => x.agent_id).filter(Boolean))];
    const where = {}, who = {};
    if (dIds.length) {
      const dr = await fetch(sbUrl('bk_demand', `select=id,dongs,kind&id=in.(${dIds.join(',')})`), { headers: sbHeaders() });
      if (dr.ok) for (const d of await dr.json()) where[d.id] = (d.dongs || []).join(' · ');
    }
    if (aIds.length) {
      const ar = await fetch(sbUrl('bk_agent', `select=id,role,office,name,phone,status&id=in.(${aIds.join(',')})`), { headers: sbHeaders() });
      if (ar.ok) for (const a of await ar.json()) who[a.id] = a;
    }

    await logOps(req, opsUser, { action: 'reports', count: rows.length,
      detail: p.only === 'todo' ? '미확인만' : null });

    return res.status(200).json({
      at: new Date().toISOString(),
      /* 부운영자에게는 신고된 중개사 전화를 가리고, 신고 내용 · 처리 메모 안의 번호 · 메일도 가린다 (2026-11-06 결정, 2026-12-23 보안 점검) */
      rows: rows.map(x => { const a = who[x.agent_id]; const 부 = !!p.__sub;
        return {
        ...x,
        ...(부 ? { report_detail: 글가림(x.report_detail), report_note: 글가림(x.report_note) } : {}),
        dongs: where[x.demand_id] || '',
        agent: a
          ? { office: a.office || a.name || '-',
              role: a.role, phone: a.phone ? (부 ? maskPhone(a.phone) : a.phone) : null,
              status: a.status }
          : null,
      }; }),
    });
  } catch (e) {
    return res.status(500).json({ error: '신고를 불러오지 못했습니다' });
  }
}

const REPORT_MARK = ['checking', 'done', 'dismissed'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* 매물 신고 (2026-11-14) - 신고가 있는 매물 · 처리: 'ok'(확인함 - 신고만 닫음) · 'stop'(공개 멈춤 - vis private · 신고 닫음 · 중개사가 다시 못 켬)
   · 'lift'(멈춤 풀기 - 중개사가 다시 노출할 수 있게. 공개는 중개사가 직접 켠다).
   멈춤 표시는 reports 안의 { stop: true, at } 한 줄 - 0042 칸만으로 되고, 중개사 쪽(api/feed.js 운영멈춤)이 이것을 본다 */
const LR_COLS = 'select=id,name,dong,road,deal,dep,rent,vis,status,agent_id,reports,report_at';
const 멈춤중 = reports => (Array.isArray(reports) ? reports : []).some(v => v && v.stop && !v.lifted);
async function readListingReports(req, res, opsUser, 부 = false) {
  try {
    /* 처리 안 된 신고가 있는 매물은 모두(오래된 것도 빠지지 않게) + 최근 신고 매물 50개 (2026-11-16 코드리뷰) */
    const 열린 = encodeURIComponent('[{"done":false}]');
    const [r, r2] = await Promise.all([
      fetch(sbUrl('bk_listing', `${LR_COLS}&reports=cs.${열린}&order=report_at.desc&limit=300`), { headers: sbHeaders() }),
      fetch(sbUrl('bk_listing', `${LR_COLS}&report_at=not.is.null&order=report_at.desc&limit=50`), { headers: sbHeaders() }),
    ]);
    if (!r.ok || !r2.ok) { const t = await (r.ok ? r2 : r).text(); return /report|42703|PGRST204/.test(t) ? res.status(200).json({ rows: [], note: '매물 신고 칸이 아직 없습니다 (0042 마이그레이션 필요)' }) : res.status(500).json({ error: '매물 신고를 불러오지 못했습니다' }); }
    const 모음 = new Map();
    for (const x of [...await r.json(), ...await r2.json()]) 모음.set(x.id, x);
    const rows = [...모음.values()].sort((a, b) => String(b.report_at || '').localeCompare(String(a.report_at || '')));
    const aIds = [...new Set(rows.map(x => x.agent_id).filter(Boolean))], who = {};
    if (aIds.length) { const ar = await fetch(sbUrl('bk_agent', `select=id,office,name&id=in.(${aIds.join(',')})`), { headers: sbHeaders() }); if (ar.ok) for (const a of await ar.json()) who[a.id] = a.office || a.name || '-'; }
    await logOps(req, opsUser, { action: 'lreports', count: rows.length });
    return res.status(200).json({ rows: rows.map(x => ({ ...x, office: who[x.agent_id] || '-', stopped: 멈춤중(x.reports),
      reports: (Array.isArray(x.reports) ? x.reports : []).filter(v => v && !v.stop).map(({ uid, ...y }) => 부 ? { ...y, detail: 글가림(y.detail) } : y) })) });
  } catch (e) { return res.status(500).json({ error: '매물 신고를 불러오지 못했습니다' }); }
}
async function markListingReport(req, res, p, opsUser) {
  const id = String(p.id || ''), op = String(p.op || '');
  if (!UUID.test(id) || !['ok', 'stop', 'lift'].includes(op)) return res.status(400).json({ error: '알 수 없는 요청입니다' });
  try {
    /* 처리하는 사이 새 신고가 들어오면 그 신고가 '처리함' 으로 덮이지 않게 - report_at 이 읽은 때와 같을 때만 쓴다 */
    for (let 번 = 0; 번 < 4; 번++) {
      const g = await fetch(sbUrl('bk_listing', `select=id,reports,report_at&id=eq.${id}&limit=1`), { headers: sbHeaders() });
      const L = g.ok ? (await g.json())[0] : null;
      if (!L) return res.status(404).json({ error: '매물을 찾지 못했습니다' });
      const at = new Date().toISOString(), 앞 = Array.isArray(L.reports) ? L.reports.filter(Boolean) : [];
      const reports = op === 'lift' ? 앞.map(x => x.stop && !x.lifted ? { ...x, lifted: at } : x)
        : [...(op === 'stop' && !멈춤중(앞) ? [{ stop: true, at, done: true }] : []), ...앞.map(x => ({ ...x, done: true }))];
      const body = op === 'stop' ? { reports, vis: 'private', updated_at: at } : { reports };
      const 그대로 = L.report_at ? `report_at=eq.${encodeURIComponent(L.report_at)}` : 'report_at=is.null';
      const w = await fetch(sbUrl('bk_listing', `id=eq.${id}&${그대로}`), { method: 'PATCH', headers: { ...sbHeaders(), Prefer: 'return=representation' }, body: JSON.stringify(body) });
      if (!w.ok) return res.status(500).json({ error: '처리하지 못했습니다' });
      if (!((await w.json().catch(() => [])) || []).length) continue;
      await logOps(req, opsUser, { action: 'lreport-mark', count: 1, detail: { ok: '확인함', stop: '공개 멈춤', lift: '멈춤 풀기' }[op] });
      return res.status(200).json({ ok: true });
    }
    return res.status(409).json({ error: '그사이 새 신고가 들어왔습니다 - 다시 불러와 확인해 주세요' });
  } catch (e) { return res.status(500).json({ error: '처리하지 못했습니다' }); }
}
async function markReport(req, res, p, opsUser) {
  const id = String(p.id || '');
  if (!UUID.test(id)) return res.status(400).json({ error: '어느 신고인지 알 수 없습니다' });
  const mark = p.mark === null || p.mark === '' ? null : String(p.mark || '');
  if (mark !== null && !REPORT_MARK.includes(mark)) {
    return res.status(400).json({ error: '알 수 없는 처리 상태입니다' });
  }
  const note = p.note ? String(p.note).slice(0, 500) : null;

  try {
    const r = await fetch(sbUrl('bk_proposal', `id=eq.${id}&reported_at=not.is.null`), {
      method: 'PATCH',
      headers: { ...sbHeaders(), Prefer: 'return=representation' },
      body: JSON.stringify(note === null ? { report_status: mark } : { report_status: mark, report_note: note }),
    });
    if (!r.ok) {
      const t = await r.text();
      if (/report_status/.test(t)) return res.status(503).json({ error: '아직 준비 중입니다 (0014 마이그레이션 필요)' });
      return res.status(500).json({ error: '처리 상태를 바꾸지 못했습니다' });
    }
    /* 몇 건이 실제로 바뀌었는지 본다 - minimal 로 두면 한 건도 안 바뀌어도 200 이 온다 */
    const changed = (await r.json().catch(() => [])).length;
    if (!changed) return res.status(404).json({ error: '바뀐 건이 없습니다 - 목록을 새로고침해 주세요' });

    await logOps(req, opsUser, { action: 'report-mark', count: changed, detail: mark || '미확인으로' });
    return res.status(200).json({ ok: true, mark, count: changed });
  } catch (e) {
    return res.status(500).json({ error: '처리 상태를 바꾸지 못했습니다' });
  }
}

/* '중개사에게 전달했다' 표시.
 *
 * 전에는 브라우저(localStorage)에만 있었다. 혼자 시험할 때는 괜찮았지만
 * 운영자가 둘이면 서로 다른 목록을 보고, 기기를 바꾸면 전부 사라진다.
 * 서버에 두고 누가 언제 했는지도 남긴다.
 */
async function markSent(req, res, p, opsUser) {
  const id = String(p.id || '').trim();
  /* 하이픈 자리까지 본다. [0-9a-f-]{36} 은 하이픈 서른여섯 개도 통과시켜
     PostgREST 까지 갔다가 500 으로 돌아왔다 - 잘못된 입력은 여기서 끊는다. */
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return res.status(400).json({ error: '조건을 찾지 못했습니다' });
  }
  const on = p.on !== false;
  try {
    const r = await fetch(sbUrl('bk_demand', 'id=eq.' + id), {
      method: 'PATCH',
      headers: { ...sbHeaders(), Prefer: 'return=representation' },
      body: JSON.stringify(on
        ? { sent_at: new Date().toISOString(), sent_by: (opsUser && opsUser.email) || null }
        : { sent_at: null, sent_by: null }),
    });
    if (!r.ok) {
      const t = await r.text().catch(() => '');
      /* 0019 전에는 칸이 없다. 화면이 브라우저 기억으로 버티도록 알려준다. */
      if (/sent_at|PGRST204|column/i.test(t)) {
        return res.status(200).json({ ok: true, local: true,
          note: '서버에 표시 칸이 아직 없습니다 (0019 마이그레이션 필요) - 이 브라우저에만 남습니다' });
      }
      return res.status(500).json({ error: '표시하지 못했습니다' });
    }
    const rows = await r.json();
    if (!rows.length) return res.status(404).json({ error: '조건을 찾지 못했습니다' });
    return res.status(200).json({ ok: true, sent_at: rows[0].sent_at, sent_by: rows[0].sent_by });
  } catch (e) {
    console.error('[ops] 전달 표시', e && e.message);
    return res.status(500).json({ error: '표시하지 못했습니다' });
  }
}

/* 운영 지표.
 *
 * 재는 것만 잰다. 전에 있던 A-04 화면은 깔때기도 미제안 사유도 응답률도
 * 전부 지어낸 숫자였다 - 그래서 지웠다.
 *
 * 여기서 세는 넷은 표에 실제로 들어 있는 값이다.
 *   조건 등록   bk_demand 행
 *   제안 1건+   bk_proposal 이 붙은 demand_id 의 가짓수
 *   열람        read_at 이 찍혔거나 그 뒤 상태로 간 제안
 *   연결        status='accepted'
 *
 * 못 재는 것은 만들지 않는다.
 *   알림 발송   tellPartners 가 기록을 남기지 않는다
 *   성사        7일 뒤 확인하는 절차가 없다
 *   미제안 사유 중개사에게 물어본 적이 없다
 * 화면에서 '아직 못 재는 것' 으로 밝힌다.
 */
async function readStats(req, res, p, opsUser) {
  const days = Math.min(Math.max(parseInt(p.days, 10) || 30, 1), 365);
  const from = new Date(Date.now() - days * 864e5).toISOString();
  /* DB 는 한 번에 1,000줄까지만 준다 - 쪽을 넘겨 만 줄까지 (2026-12-23) */
  const get = async (table, q) => {
    const 모두 = [];
    for (let 처음 = 0; 처음 < 10000; 처음 += 1000) {
      const r = await fetch(sbUrl(table, `${q}&order=id&limit=1000&offset=${처음}`), { headers: sbHeaders() });
      if (!r.ok) {
        const t = await r.text().catch(() => '');
        if (/does not exist|PGRST205/i.test(t)) return null;   /* 표가 아직 없다 */
        throw new Error(table + ' ' + r.status);
      }
      const 쪽 = await r.json(); 모두.push(...쪽);
      if (쪽.length < 1000) break;
    }
    return 모두;
  };

  try {
    const [dem, pro, ag] = await Promise.all([
      get('bk_demand',   new URLSearchParams({ select: 'id,created_at,status,slots,slots_left', created_at: 'gte.' + from }).toString()),
      get('bk_proposal', new URLSearchParams({ select: 'id,demand_id,agent_id,status,read_at,created_at', created_at: 'gte.' + from }).toString()),
      get('bk_agent',    new URLSearchParams({ select: 'id,status,role,created_at' }).toString()),
    ]);
    if (dem === null) return res.status(200).json({ note: '조건 표가 아직 없습니다' });

    const props = pro || [];

    /* 깔때기는 '이 기간에 들어온 조건' 한 무리를 따라간다.
       제안 전체를 그냥 세면, 기간 밖에 등록된 옛 조건에 이번에 제안이 온 것까지
       섞여 분자가 분모를 넘는다(전환율 160% 같은 것이 나왔다).
       조건보다 제안이 먼저 있을 수는 없으므로, 이 기간 조건에 달린 제안은
       모두 이 기간 안에 있다 - 교집합을 취해도 잃는 것이 없다. */
    const demIds = new Set(dem.map(d => d.id));
    const mine = props.filter(x => demIds.has(x.demand_id));
    const wasRead = x => !!x.read_at || ['read', 'accepted', 'rejected'].includes(x.status);
    const gotOne  = new Set(mine.map(x => x.demand_id));
    const readSet = new Set(mine.filter(wasRead).map(x => x.demand_id));
    const doneSet = new Set(mine.filter(x => x.status === 'accepted').map(x => x.demand_id));

    /* 한도에 닿았으면 숫자가 실제보다 작다. 조용히 작은 것이 가장 나쁘다. */
    const capped = [];
    if (dem.length >= 10000) capped.push('조건 10000건');
    if (props.length >= 10000) capped.push('제안 10000건');

    /* 막힌 곳 - 숫자만 보여주고 끝내지 않는다. 눌러서 그 목록으로 간다. */
    const DAY = 864e5, now = Date.now();
    const stuckNoProp = dem.filter(d => d.status !== 'closed' && !gotOne.has(d.id)
      && now - Date.parse(d.created_at) > 2 * DAY).length;
    /* 승인 대기는 'new' · 'contacted' 다 - 'pending' 이라는 값은 없어 늘 0이었다 (2026-12-23) */
    const 대기 = a => a.status === 'new' || a.status === 'contacted';
    const waitAgent = (ag || []).filter(a => 대기(a)
      && now - Date.parse(a.created_at) > 3 * DAY).length;
    const unread = props.filter(x => x.status === 'sent' && !x.read_at
      && now - Date.parse(x.created_at) > 3 * DAY).length;

    return res.status(200).json({
      days,
      funnel: [
        { k: '조건 등록', v: dem.length },
        { k: '제안 1건+', v: gotOne.size },
        { k: '열람',      v: readSet.size },
        { k: '연결',      v: doneSet.size },
      ],
      props: { all: props.length, read: props.filter(wasRead).length,
               accepted: props.filter(x => x.status === 'accepted').length },
      /* sent 는 이 기간에 제안을 보낸 사람, approved 는 기간과 무관한 누적이다.
         분모와 분자의 기간이 달라 화면에서 그렇게 밝힌다. */
      agents: (ag || []).length ? {
        all: ag.length,
        approved: ag.filter(a => a.status === 'approved').length,
        pending:  ag.filter(대기).length,
        sent:     new Set(props.map(x => x.agent_id)).size,
      } : null,
      stuck: { noProp: stuckNoProp, waitAgent, unread },
      capped: capped.length ? capped : null,
      missing: ['알림 발송 수 - 보낸 기록을 남기지 않습니다',
                '성사 - 거래가 끝났는지 확인하는 절차가 없습니다',
                '미제안 사유 - 공급자에게 물어보지 않습니다'],
    });
  } catch (e) {
    console.error('[ops] 지표', e && e.message);
    return res.status(500).json({ error: '지표를 계산하지 못했습니다' });
  }
}

/* ── 매물 ──
   중개사가 올려둔 물건. 손님에게는 목록으로 공개하지 않지만,
   운영자는 어떤 물건이 쌓이고 있는지 봐야 한다. */
async function readListings(req, res, p, opsUser) {
  const limit = Math.min(parseInt(p.limit, 10) || 300, 1000);
  try {
    const q = new URLSearchParams({ select: '*', order: 'created_at.desc', limit: String(limit) });
    if (p.only === 'active') q.set('status', 'eq.active');
    const r = await fetch(sbUrl('bk_listing', q.toString()), { headers: sbHeaders() });
    if (!r.ok) {
      const t = await r.text();
      if (/does not exist|PGRST205|bk_listing/i.test(t)) {
        return res.status(200).json({ rows: [], note: '매물 표가 아직 없습니다 (0015 마이그레이션 필요)' });
      }
      return res.status(500).json({ error: '매물을 불러오지 못했습니다' });
    }
    const rows = await r.json();

    /* 누가 올린 것인지 붙여준다 - 물건만 보고는 연락할 곳을 알 수 없다 */
    const ids = [...new Set(rows.map(x => x.agent_id).filter(Boolean))];
    const who = {};
    if (ids.length) {
      const ar = await fetch(sbUrl('bk_agent',
        `select=id,role,office,name,phone,status&id=in.(${ids.join(',')})`), { headers: sbHeaders() });
      if (ar.ok) for (const a of await ar.json()) who[a.id] = a;
    }
    await logOps(req, opsUser, { action: 'listings', count: rows.length });
    return res.status(200).json({
      at: new Date().toISOString(),
      rows: rows.map(x => { const a = who[x.agent_id] || null;
        /* 부운영자에게는 올린 사람 연락처를 가린다 */
        if (!p.__sub) return { ...x, agent: a };
        const y = { ...x, agent: a ? { ...a, phone: maskPhone(a.phone) } : null };
        for (const k of Object.keys(y)) if (/phone|tel|contact/i.test(k) && typeof y[k] === 'string') y[k] = maskPhone(y[k]);
        return y; }),
    });
  } catch (e) {
    return res.status(500).json({ error: '매물을 불러오지 못했습니다' });
  }
}

/* 가입 신청 목록.
 *
 * 따로 api/agents.js 로 두고 있었는데, 문(계정 + 암호)이 이 파일과 완전히 같고
 * 하는 일도 '운영 화면이 보는 것' 이라 여기로 옮겼다. 함수 상한(12개)이 꽉 차
 * 카카오 연결 해제 웹훅을 놓을 자리가 없어서이기도 하다.
 */
async function readAgents(req, res, p, opsUser) {
  const limit = Math.min(parseInt(p.limit, 10) || 300, 1000);
  try {
    const q = new URLSearchParams({ select: '*', order: 'created_at.desc', limit: String(limit) });
    const r = await fetch(sbUrl('bk_agent', q.toString()), { headers: sbHeaders() });
    if (!r.ok) {
      const t = await r.text().catch(() => '');
      if (/does not exist|PGRST205/i.test(t)) {
        return res.status(200).json({ rows: [], at: new Date().toISOString(), note: '신청 표가 아직 없습니다' });
      }
      return res.status(500).json({ error: '조회에 실패했습니다' });
    }
    const rows = await r.json();
    /* 화면에서는 연락처를 기본으로 가린다 - 원문은 따로 요청해야 나온다 */
    /* 사무소 안에서만 보는 것은 운영자에게도 내보내지 않는다 - 의뢰인 메모(lmemo) · 문자 기록 · 사무소 메모 · 다른 사무소 계약서 · 색인값 (2026-11-12 보안점검) */
    const 사무소만 = s => { if (!s || typeof s !== 'object') return s; const { lmemo, smsLog, memo, memoAt, ext, fieldq, nseen, ...남김 } = s; return 남김; };
    const 다듬 = x => { const { phone_idx, ...y } = x; return { ...y, settings: 사무소만(x.settings) }; };
    /* 부운영자에게는 신청자 메일 · 직원 이름과 메일도 가린다 (2026-12-23) */
    const 부가림 = x => { const { staff, staff_log, ...s } = (x.settings && typeof x.settings === 'object') ? x.settings : {}; return { ...x, email: 메일가림(x.email), settings: x.settings ? s : x.settings }; };
    const out = p.reveal ? rows.map(다듬) : rows.map(x => ({ ...(p.__sub ? 부가림(다듬(x)) : 다듬(x)), phone: maskPhone(x.phone) }));
    await logOps(req, opsUser, { action: 'agents', reveal: !!p.reveal, count: out.length });
    return res.status(200).json({ rows: out, at: new Date().toISOString() });
  } catch (e) {
    console.error('[ops] 가입 신청', e && e.message);
    return res.status(500).json({ error: '조회 중 문제가 생겼습니다' });
  }
}

/* ── 손님 계정 ──
   조건을 낸 사람만 bk_demand 에 남는다. 가입만 하고 아직 조건을 안 건 사람은
   거기에 없다 - 계정 자체는 Supabase 가 들고 있으므로 그쪽에 물어본다. */
/* 부운영자용 메일 가림 - 앞 두 글자와 도메인만 (ab***@gmail.com) */
export const 메일가림 = e => { const s = String(e || ''); const i = s.indexOf('@'); return !s ? null : i < 1 ? '***' : `${s.slice(0, Math.min(2, i))}***${s.slice(i)}`; };
async function readUsers(req, res, p, opsUser) {
  const page = Math.max(1, parseInt(p.page, 10) || 1);
  const per = Math.min(parseInt(p.per, 10) || 50, 200);
  try {
    const r = await fetch(
      `${process.env.BK_URL}/auth/v1/admin/users?page=${page}&per_page=${per}`,
      { headers: { apikey: process.env.BK_SECRET_KEY,
                   Authorization: 'Bearer ' + process.env.BK_SECRET_KEY } });
    if (!r.ok) return res.status(502).json({ error: '계정을 불러오지 못했습니다' });
    const j = await r.json();
    const users = (j.users || j || []).map(u => ({
      id: u.id, email: p.__sub ? 메일가림(u.email) : (u.email || null),
      /* 어떤 길로 들어온 계정인지 - 카카오를 켜기 전에 얼마나 쓰는지 봐야 한다 */
      via: (u.app_metadata && (u.app_metadata.provider || (u.app_metadata.providers||[])[0])) || 'email',
      created_at: u.created_at, last_sign_in_at: u.last_sign_in_at || null,
    }));
    await logOps(req, opsUser, { action: 'users', count: users.length, detail: `${page}쪽` });
    return res.status(200).json({ rows: users, page, at: new Date().toISOString() });
  } catch (e) {
    return res.status(502).json({ error: '계정을 불러오지 못했습니다' });
  }
}
