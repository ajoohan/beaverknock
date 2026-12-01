/* 가입 신청 상태 바꾸기 — 운영자만.
 *
 * 상태는 DB 에 남긴다. 브라우저에만 두면 기기를 바꾼 순간 사라지고,
 * 두 사람이 같은 신청에 두 번 연락하게 된다.
 *
 * 필요한 환경변수
 *   BK_URL · BK_SECRET_KEY · BK_OPS_PASS
 */

import { opsAccount, opsAllowlist, opsNeedsPass, opsPassCheck, sbHeaders, sbUrl } from './_auth.js';
import { logOps } from './_opslog.js';

const TABLE = 'bk_agent';
const STATUS = ['new', 'contacted', 'approved', 'rejected'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

  let p = req.body;
  if (typeof p === 'string') { try { p = JSON.parse(p); } catch { p = {}; } }
  p = p || {};

  /* 계정을 먼저 본다. 로그인도 안 한 요청에 암호를 시험할 기회를 주지 않는다.
     암호는 사람 사이를 돌아다니고, 새면 누가 열었는지도 남지 않는다.
     BK_OPS_USERS 가 비어 있으면 명단은 안 보고 누구인지만 알아둔다. */
  const gate = await opsAccount(req);
  if (gate.error) return res.status(gate.code).json({ error: gate.error });
  const opsUser = gate.user;

  /* 로그인으로 이미 확인이 끝났으면 암호는 묻지 않는다.
     명단(BK_OPS_USERS)이 비어 있을 때만 암호가 유일한 문이라 그때는 그대로 받는다. */
  /* 틀린 암호는 IP 마다 10분에 10번까지 (2026-11-03 보안점검 - 전에는 횟수 제한이 없었다) */
  if (opsNeedsPass(gate)) {
    const bad = opsPassCheck(req, p.pass, BK_OPS_PASS);
    if (bad) return res.status(bad.code).json({ error: bad.error });
  }
  /* 한 건이든 여럿이든 같은 길로 처리한다 - 목록에서 골라 한 번에 바꾸는 일이 잦다 */
  const ids = Array.isArray(p.ids) ? p.ids : (p.id ? [p.id] : []);
  if (!ids.length)          return res.status(400).json({ error: '대상이 없습니다' });
  if (ids.length > 100)     return res.status(400).json({ error: '한 번에 100건까지만 바꿀 수 있습니다' });
  if (!ids.every(x => UUID.test(String(x || '')))) return res.status(400).json({ error: '대상이 올바르지 않습니다' });
  /* 지우기 전에 무엇이 함께 사라지는지 세어 본다.
     bk_proposal 과 bk_listing 이 on delete cascade 로 물려 있어서,
     신청 한 줄을 지우면 그 사람이 보낸 제안과 올린 매물이 같이 없어진다. */
  /* 부운영자 - 지우기 · 승인 · 반려는 운영자만. '새 신청' · '연락함' 으로 돌리는 것까지 */
  if (gate.sub && (p.op === 'preview' || p.op === 'delete')) return res.status(403).json({ error: '부운영자는 신청을 지울 수 없습니다' });
  if (gate.sub && ['approved', 'rejected'].includes(p.status)) return res.status(403).json({ error: '승인 · 반려는 운영자만 할 수 있습니다' });
  if (p.op === 'preview' || p.op === 'delete') return agentOp(req, res, ids, p.op, opsUser, p.withdraw === true);

  if (!STATUS.includes(p.status)) return res.status(400).json({ error: '알 수 없는 상태입니다' });

  try {
    const q = ids.length === 1
      ? `id=eq.${encodeURIComponent(ids[0])}`
      : `id=in.(${ids.map(encodeURIComponent).join(',')})`;
    const r = await fetch(`${BK_URL}/rest/v1/${TABLE}?${q}`, {
      method: 'PATCH',
      headers: {
        apikey: BK_SECRET_KEY,
        Authorization: 'Bearer ' + BK_SECRET_KEY,
        'Content-Type': 'application/json',
        /* 몇 건이 실제로 바뀌었는지 받아야 한다. minimal 로 두면 한 건도
           안 바뀌어도 200 이 와서, 운영자는 승인했다고 믿고 중개사는 계속 막힌다. */
        Prefer: 'return=representation',
      },
      body: JSON.stringify({ status: p.status }),
    });
    if (!r.ok) return res.status(500).json({ error: '상태를 바꾸지 못했습니다' });
    const changed = (await r.json().catch(() => [])).length;
    if (!changed) return res.status(404).json({ error: '바뀐 건이 없습니다 - 목록을 새로고침해 주세요', count: 0 });
    await logOps(req, opsUser, { action: 'agent-status', count: changed,
      detail: `${p.status} · 요청 ${ids.length}건` });
    return res.status(200).json({ ok: true, status: p.status, count: changed, asked: ids.length });
  } catch (e) {
    return res.status(500).json({ error: '상태 변경 중 문제가 생겼습니다' });
  }
}

/* ── 신청 지우기 ── */
/* 로그인 계정까지 지우기 (2026-12-01 사무소 탈퇴 처리) - 손님 탈퇴(api/my.js withdraw)와 같은 순서.
   운영자 계정은 지우지 않는다(운영 화면이 닫힌다). 돌려주는 값: gone · ops · none · fail */
async function 계정지우기(uid) {
  const 관리 = { apikey: process.env.BK_SECRET_KEY, Authorization: 'Bearer ' + process.env.BK_SECRET_KEY };
  try {
    const ur = await fetch(`${process.env.BK_URL}/auth/v1/admin/users/${encodeURIComponent(uid)}`, { headers: 관리 });
    const u = ur.ok ? await ur.json().catch(() => null) : null;
    if (!u || !u.id) return 'none';
    const allow = opsAllowlist();
    if (allow.includes(String(u.email || '').toLowerCase()) || allow.includes(String(u.id).toLowerCase())) return 'ops';
    const 지움 = (t, q) => fetch(sbUrl(t, q), { method: 'DELETE', headers: { ...sbHeaders(), Prefer: 'return=minimal' } }).catch(() => null);
    await 지움('bk_demand', `user_id=eq.${uid}`);
    await 지움('bk_consent', `user_id=eq.${uid}`);
    await 지움('bk_sys_event', `kind=eq.inquiry&detail->>uid=eq.${uid}`);
    const dr = await fetch(`${process.env.BK_URL}/auth/v1/admin/users/${encodeURIComponent(uid)}`, { method: 'DELETE', headers: 관리 });
    if (!dr.ok && dr.status !== 404) return 'fail';
    /* 카카오로 가입한 계정은 카카오 쪽 연결도 끊는다 - 못 끊어도 계정은 이미 지워졌다 */
    try {
      const m = u.user_metadata || {};
      const 번호 = [...(u.identities || []).filter(i => i && i.provider === 'kakao').map(i => String(i.provider_id ?? (i.identity_data && i.identity_data.sub) ?? '')),
        String(m.provider) === 'kakao' ? String(m.provider_id ?? m.sub ?? '') : ''].find(v => /^[0-9]{1,20}$/.test(v));
      if (번호 && process.env.KAKAO_ADMIN_KEY) await Promise.race([fetch('https://kapi.kakao.com/v1/user/unlink', { method: 'POST',
        headers: { Authorization: 'KakaoAK ' + process.env.KAKAO_ADMIN_KEY, 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
        body: `target_id_type=user_id&target_id=${번호}` }), new Promise(ok => setTimeout(() => ok(null), 2500))]);
    } catch { /* 넘어간다 */ }
    return 'gone';
  } catch { return 'fail'; }
}

async function agentOp(req, res, ids, op, opsUser, withdraw = false) {
  const inList = `in.(${ids.map(encodeURIComponent).join(',')})`;
  const get = async (table, col) => {
    /* 한 번에 1,000줄까지만 온다 - 끝까지 넘겨 센다. 전에는 1,000건을 넘으면 '1,000건'으로 보였다(12-01 코드리뷰) */
    const by = {};
    for (let off = 0; off < 20000; off += 1000) {
      const r = await fetch(sbUrl(table, `select=${col}&${col}=${inList}&order=id.asc&limit=1000&offset=${off}`), { headers: sbHeaders() });
      if (!r.ok) return off ? by : null;
      const rows = await r.json();
      for (const x of rows) by[x[col]] = (by[x[col]] || 0) + 1;
      if (rows.length < 1000) break;
    }
    return by;
  };

  try {
    const [who, props, lists, conts] = await Promise.all([
      (async () => {
        const r = await fetch(sbUrl('bk_agent', `select=id,name,office,role,status,user_id&id=${inList}`), { headers: sbHeaders() });
        return r.ok ? await r.json() : [];
      })(),
      get('bk_proposal', 'agent_id'),
      get('bk_listing', 'agent_id'),
      get('bk_contract', 'agent_id'),
    ]);

    const rows = who.map(a => ({
      id: a.id, name: a.name, office: a.office, role: a.role, status: a.status,
      proposals: (props || {})[a.id] || 0,
      listings: (lists || {})[a.id] || 0,
      contracts: (conts || {})[a.id] || 0, login: !!a.user_id,
    }));

    if (op === 'preview') {
      await logOps(req, opsUser, { action: 'agent-del-preview', count: rows.length });
      return res.status(200).json({ ok: true, rows });
    }

    /* 사무소 탈퇴 처리 (2026-12-01) - 줄을 지우면 제안 · 매물 · 계약서는 DB 가 함께 지우지만 저장소 파일과 로그인 계정은 남았다.
       처리방침은 '파트너 계정이 지워질 때 함께 파기'라고 적는다 - 지우기 전에 딸린 파일을 모아 두고, 지운 뒤에 치운다 */
    /* 한 번에 1,000줄까지만 온다(DB 설정) - 끝까지 넘겨 읽는다. 1,000건을 넘는 사무소의 파일이 남았다(12-01 코드리뷰) */
    const 모으기 = async (table, q) => { const 다 = [];
      for (let off = 0; off < 20000; off += 1000) { const x = await fetch(sbUrl(table, `${q}&order=id.asc&limit=1000&offset=${off}`), { headers: sbHeaders() }).catch(() => null);
        const 줄 = x && x.ok ? await x.json().catch(() => []) : []; 다.push(...줄); if (줄.length < 1000) break; }
      return 다; };
    const [계약들, 물건들, 말들] = await Promise.all([
      모으기('bk_contract', `select=id,agent_id,fpics:track->fpics&agent_id=${inList}`),
      모으기('bk_listing', `select=pics&agent_id=${inList}`),
      모으기('bk_contract_msg', `select=contract_id,file&agent_id=${inList}&file=not.is.null`),
    ]);
    const { 현장사진값 } = await import('./_contract.js');
    const 파일 = [
      ...계약들.map(c => `keep/${c.agent_id}/${c.id}.json`),
      ...계약들.flatMap(c => 현장사진값(c.fpics).map(v => `field/${c.agent_id}/${c.id}/${v.i}.jpg`)),
      ...말들.filter(v => v && v.file && !v.file.gone && /^[\w-]{1,60}$/.test(String(v.file.id)) && /^[a-z0-9]{1,5}$/i.test(String(v.file.ext)) && UUID.test(String(v.contract_id))).map(v => `room/${v.contract_id}/${v.file.id}.${v.file.ext}`),
      ...물건들.flatMap(x => (Array.isArray(x.pics) ? x.pics : []).filter(p => typeof p === 'string' && /^listing\//.test(p))),
    ];
    const 계정들 = [...new Set(who.map(a => a.user_id).filter(Boolean))];

    const r = await fetch(sbUrl('bk_agent', `id=${inList}`), {
      method: 'DELETE', headers: { ...sbHeaders(), Prefer: 'return=representation' },
    });
    if (!r.ok) {
      console.error('[agent-status] 삭제 실패', r.status, (await r.text()).slice(0, 200));
      return res.status(502).json({ error: '지우지 못했습니다' });
    }
    const gone = (await r.json().catch(() => [])).length;
    if (!gone) return res.status(404).json({ error: '지워진 건이 없습니다 - 목록을 새로고침해 주세요', count: 0 });

    /* 딸린 파일 - 확정본 보관본 · 현장 사진 · 대화방 파일 · 매물 사진 · 다른 사무소 계약서 · 직원 자격증 · 사무소 서식 */
    let 치움 = 0;
    try {
      const { 버킷지우기, 파일버킷, 서식버킷 } = await import('./_forms.js');
      const 폴더 = async (bucket, prefix) => { const x = await fetch(`${process.env.BK_URL}/storage/v1/object/list/${bucket}`, { method: 'POST', headers: { ...sbHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify({ prefix, limit: 1000 }) });
        const j = x.ok ? await x.json().catch(() => []) : []; return (Array.isArray(j) ? j : []).filter(v => v && v.name && v.id).map(v => prefix + v.name); };
      for (const id of ids) {
        파일.push(...await 폴더(파일버킷, `ext/${id}/`), ...await 폴더(파일버킷, `staffcert/${id}/`));
        치움 += await 버킷지우기(서식버킷, await 폴더(서식버킷, `${id}/`));
      }
      for (let i = 0; i < 파일.length; i += 500) 치움 += await 버킷지우기(파일버킷, 파일.slice(i, i + 500));
    } catch (e) { console.error('[agent-status] 파일 치우기', e && e.message); }
    /* 로그인 계정 - 탈퇴 처리로 지울 때만(반려한 신청을 지울 때는 그분의 손님 계정을 건드리지 않는다) */
    const accounts = [];
    if (withdraw) for (const uid of 계정들) accounts.push(await 계정지우기(uid));

    /* 지운 것은 되돌릴 수 없다. 무엇을 지웠는지는 남겨야 한다. */
    await logOps(req, opsUser, { action: withdraw ? 'agent-withdraw' : 'agent-delete', count: gone,
      detail: (`파일 ${치움}${withdraw ? ` · 계정 ${accounts.join(',') || '없음'}` : ''} · ` + rows.map(x => `${x.office || x.name}(제안 ${x.proposals}·매물 ${x.listings}·계약서 ${x.contracts})`).join(' / ')).slice(0, 200) });
    return res.status(200).json({ ok: true, count: gone, files: 치움, ...(withdraw ? { accounts } : {}) });
  } catch (e) {
    console.error('[agent-status:op]', e && e.message);
    return res.status(502).json({ error: 'DB에 닿지 못했습니다' });
  }
}
