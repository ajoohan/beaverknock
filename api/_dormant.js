/* 오래 쓰지 않은 계정 정리 (2026-12-01 한실장님 결정: 1년 미이용 → 30일 전 메일 안내 → 삭제)
 *
 * 손님 계정만 다룬다. 파트너(사무소 · 직원)는 계약서 보존 의무가 있어 빼고, 운영자 · 부운영자도 뺀다.
 * 매일 아침 예약 실행(feed.js ?cron=report-due)이 부른다.
 *
 * '마지막 이용'은 셋 중 가장 늦은 것 - 마지막 로그인 · 가입일 · 다녀간 표시(app_metadata.bk_seen).
 *   Supabase 는 로그인 열쇠를 새로 받을 때(화면을 다시 열 때) 마지막 로그인 시각을 고치지 않는다.
 *   그래서 로그인해 둔 채로 계속 쓰는 분이 '안 쓰는 계정'으로 보인다 - 열쇠를 새로 받을 때 7일에 한 번 다녀간 표시를 남긴다(api/my.js rtRefresh).
 * 안내 표시는 app_metadata.bk_dormant_notice(안내 메일을 보낸 시각). 표 · SQL 을 늘리지 않는다.
 *   안내 뒤에 다시 쓰면 '마지막 이용'이 안내보다 늦어져 표시는 저절로 무효가 된다(지우지 않아도 된다).
 *
 * 잘못 지우지 않게:
 *   - 계정 목록 · 파트너 명단 · 살아 있는 조건 중 하나라도 못 읽으면 아무것도 하지 않는다
 *   - 메일 주소가 없는 계정은 알릴 길이 없어 지우지 않는다(건수만 기록)
 *   - 안내 메일이 나간 것을 확인한 뒤에만 표시를 남긴다
 *   - 지우기 직전에 그 계정을 다시 읽어 그 사이 다녀갔으면 지우지 않는다
 *   - 한 번에 20건까지만 지우고, 지울 계정이 50건을 넘으면 하나도 지우지 않고 경고만 남긴다
 * 어떤 경우에도 던지지 않는다 */
import { sbHeaders, sbUrl, opsAllowlist, opsSublist } from './_auth.js';

const 날 = 864e5;
export const 휴면기준일 = 365, 휴면유예일 = 30, 다녀감간격일 = 7;
const 관리 = () => ({ apikey: process.env.BK_SECRET_KEY, Authorization: 'Bearer ' + process.env.BK_SECRET_KEY, 'Content-Type': 'application/json' });
const 계정주소 = uid => `${process.env.BK_URL}/auth/v1/admin/users/${encodeURIComponent(uid)}`;
const 제한 = (p, ms) => Promise.race([p, new Promise(ok => setTimeout(() => ok(null), ms))]);
const 때 = v => { const t = Date.parse(v); return Number.isFinite(t) ? t : 0; };
const uid모양 = v => /^[0-9a-f-]{36}$/i.test(String(v || ''));

export const 마지막이용 = u => Math.max(때(u && u.last_sign_in_at), 때(u && u.created_at), 때(u && u.app_metadata && u.app_metadata.bk_seen));
const 안내때 = u => 때(u && u.app_metadata && u.app_metadata.bk_dormant_notice);

/* app_metadata 에 값을 더한다 - 더할 키만 보낸다. Supabase Auth 는 app_metadata 를 키 단위로 합친다(provider 등은 그대로).
   전에는 읽어 둔 값을 통째로 다시 실어, 그 사이 새로 남긴 다녀간 표시를 옛 값으로 덮을 수 있었다(12-03 코드리뷰) */
async function 표시(u, 더할, fetchFn = fetch, ms = 3000) {
  const r = await 제한(fetchFn(계정주소(u.id), { method: 'PUT', headers: 관리(), body: JSON.stringify({ app_metadata: 더할 }) }), ms);
  return !!(r && r.ok);
}

/* 다녀간 표시 - 로그인 열쇠를 새로 받을 때 부른다. 7일에 한 번만 쓴다. 못 써도 로그인은 그대로다.
   처리방침에 '이용 시각'을 적은 개정이 12-08 적용이라 그 전에는 남기지 않는다(12-03 코드리뷰).
   로그인 응답을 붙잡고 기다리므로 짧게(1.2초) 기다린다 */
export const 다녀감부터 = Date.parse('2026-12-07T15:00:00Z');
export async function 다녀감(u, 지금 = Date.now(), fetchFn = fetch) {
  try {
    if (지금 < 다녀감부터) return false;
    if (!u || !uid모양(u.id) || !process.env.BK_URL || !process.env.BK_SECRET_KEY) return false;
    if (지금 - 때(u.app_metadata && u.app_metadata.bk_seen) < 다녀감간격일 * 날) return false;
    return await 표시(u, { bk_seen: new Date(지금).toISOString() }, fetchFn, 1200);
  } catch { return false; }
}

/* 안내 메일을 믿고 보낼 주소 - 메일 확인을 마쳤거나 소셜 로그인으로 받은 주소만. 확인 안 된 주소는 남의 주소일 수 있다(12-03 코드리뷰) */
const 믿는메일 = u => !!(u && u.email && /@/.test(u.email) && (u.email_confirmed_at || u.confirmed_at || (u.app_metadata && u.app_metadata.provider && u.app_metadata.provider !== 'email')));
/* 하루에 안내하는 수 = 하루에 지우는 수. 전에는 안내 100 · 삭제 20 이라 30일 뒤 지울 계정이 50건을 넘어 정리가 영영 멈췄다(12-03 코드리뷰) */
const 하루안내 = 20, 하루삭제 = 20, 멈춤기준 = 50, 다시시도일 = 7;

/* 로그인 계정까지 지우기 - 손님 탈퇴(api/my.js withdraw)와 같은 순서. 사무소 탈퇴 처리(api/agent-status.js)와 여기서 같이 쓴다.
   운영자 계정은 지우지 않는다(운영 화면이 닫힌다). 그대로둘(u) 가 참이면 지우지 않는다(지우기 직전 다시 확인).
   돌려주는 값: gone · ops · none · kept · fail */
export async function 계정지우기(uid, { 그대로둘 = null, fetchFn = fetch } = {}) {
  const 열쇠 = { apikey: process.env.BK_SECRET_KEY, Authorization: 'Bearer ' + process.env.BK_SECRET_KEY };
  try {
    const ur = await fetchFn(계정주소(uid), { headers: 열쇠 });
    /* 계정이 없는 것(404)과 못 읽은 것은 다르다 (2026-12-23) */
    if (ur.status === 404) return 'none';
    if (!ur.ok) return 'fail';
    const u = await ur.json().catch(() => null);
    if (!u || !u.id) return 'fail';
    const allow = opsAllowlist();
    if (allow.includes(String(u.email || '').toLowerCase()) || allow.includes(String(u.id).toLowerCase())) return 'ops';
    if (그대로둘 && 그대로둘(u)) return 'kept';
    /* 하나라도 못 지우면 계정을 남기고 멈춘다 - 계정만 사라지면 이름 · 연락처가 주인 없이 남는다 (2026-12-23) */
    const 지움 = async (t, q) => { const r = await fetchFn(sbUrl(t, q), { method: 'DELETE', headers: { ...sbHeaders(), Prefer: 'return=minimal' } }).catch(() => null);
      if (r && r.ok) return true;
      return !!r && /does not exist|PGRST205|42P01/i.test(await r.text().catch(() => '')); };
    if (!await 지움('bk_demand', `user_id=eq.${uid}`) || !await 지움('bk_consent', `user_id=eq.${uid}`)
      || !await 지움('bk_sys_event', `kind=eq.inquiry&detail->>uid=eq.${uid}`)) return 'fail';
    const dr = await fetchFn(계정주소(uid), { method: 'DELETE', headers: 열쇠 });
    if (!dr.ok && dr.status !== 404) return 'fail';
    /* 카카오로 가입한 계정은 카카오 쪽 연결도 끊는다 - 못 끊어도 계정은 이미 지워졌다 */
    try {
      const m = u.user_metadata || {};
      const 번호 = [...(u.identities || []).filter(i => i && i.provider === 'kakao').map(i => String(i.provider_id ?? (i.identity_data && i.identity_data.sub) ?? '')),
        String(m.provider) === 'kakao' ? String(m.provider_id ?? m.sub ?? '') : ''].find(v => /^[0-9]{1,20}$/.test(v));
      if (번호 && process.env.KAKAO_ADMIN_KEY) await Promise.race([fetchFn('https://kapi.kakao.com/v1/user/unlink', { method: 'POST',
        headers: { Authorization: 'KakaoAK ' + process.env.KAKAO_ADMIN_KEY, 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
        body: `target_id_type=user_id&target_id=${번호}` }), new Promise(ok => setTimeout(() => ok(null), 2500))]);
    } catch { /* 넘어간다 */ }
    return 'gone';
  } catch { return 'fail'; }
}

const 한국날짜 = t => new Date(t + 9 * 3600e3).toISOString().slice(0, 10);

/* 마감 - 아침 실행이 함수 시간(60초)을 넘기지 않게 부르는 쪽이 준다. 넘으면 하던 데까지만 하고 멈춘다(12-03 코드리뷰) */
export async function 휴면정리(req, 지금 = Date.now(), fetchFn = fetch, 마감 = Infinity) {
  try {
    const 넘음 = () => Date.now() > 마감;
    if (넘음()) return { skipped: 'time' };
    if (!process.env.BK_URL || !process.env.BK_SECRET_KEY) return { skipped: 'env' };
    /* 1. 계정을 끝까지 읽는다 - 한 쪽이라도 못 읽으면 그만둔다 */
    const 모두 = [];
    for (let page = 1; page <= 50; page++) {
      const r = await 제한(fetchFn(`${process.env.BK_URL}/auth/v1/admin/users?page=${page}&per_page=200`, { headers: 관리() }), 8000);
      if (!r || !r.ok) return { skipped: 'users' };
      const j = await r.json().catch(() => null);
      const 줄 = j && (Array.isArray(j) ? j : j.users);
      if (!Array.isArray(줄)) return { skipped: 'users' };
      모두.push(...줄);
      if (줄.length < 200) break;
    }
    /* 다녀간 표시는 7일까지 늦을 수 있다 - 그만큼 더 기다린다 */
    const 선 = 지금 - (휴면기준일 + 다녀감간격일) * 날;
    let 후보 = 모두.filter(u => u && uid모양(u.id) && 마지막이용(u) > 0 && 마지막이용(u) < 선);
    if (!후보.length) return { ok: true, 안내: 0, 삭제: 0 };
    /* 2. 운영자 · 부운영자 · 파트너(사무소 · 직원)를 뺀다 */
    const 운영 = new Set([...opsAllowlist(), ...opsSublist()]);
    const 파트너 = new Set(), 직원메일 = new Set();
    for (let off = 0; off < 20000; off += 1000) {
      const r = await 제한(fetchFn(sbUrl('bk_agent', `select=user_id,staff:settings->staff&order=id.asc&limit=1000&offset=${off}`), { headers: sbHeaders() }), 8000);
      if (!r || !r.ok) return { skipped: 'agents' };
      const 줄 = await r.json().catch(() => null);
      if (!Array.isArray(줄)) return { skipped: 'agents' };
      for (const a of 줄) {
        if (a.user_id) 파트너.add(String(a.user_id).toLowerCase());
        for (const s of Array.isArray(a.staff) ? a.staff : []) {
          if (s && s.uid) 파트너.add(String(s.uid).toLowerCase());
          if (s && s.email) 직원메일.add(String(s.email).trim().toLowerCase());
        }
      }
      if (줄.length < 1000) break;
    }
    후보 = 후보.filter(u => { const id = String(u.id).toLowerCase(), 메일 = String(u.email || '').trim().toLowerCase();
      return !운영.has(id) && !(메일 && 운영.has(메일)) && !파트너.has(id) && !(메일 && 직원메일.has(메일)); });
    if (!후보.length) return { ok: true, 안내: 0, 삭제: 0 };
    /* 3. 살아 있는 조건이 걸린 계정은 쓰고 있는 것으로 본다(조건은 30일마다 본인이 연장해야 살아 있다) */
    const 쓰는중 = new Set();
    for (let i = 0; i < 후보.length; i += 100) {
      const ids = 후보.slice(i, i + 100).map(u => u.id).join(',');
      const r = await 제한(fetchFn(sbUrl('bk_demand', `select=user_id&status=eq.active&expires_at=gt.${new Date(지금).toISOString()}&user_id=in.(${ids})&limit=1000`), { headers: sbHeaders() }), 8000);
      if (!r || !r.ok) return { skipped: 'demands' };
      const 줄 = await r.json().catch(() => null);
      if (!Array.isArray(줄)) return { skipped: 'demands' };
      for (const d of 줄) if (d && d.user_id) 쓰는중.add(String(d.user_id).toLowerCase());
    }
    후보 = 후보.filter(u => !쓰는중.has(String(u.id).toLowerCase()));
    const 유효안내 = u => 안내때(u) > 마지막이용(u);
    /* 보내려던 표시(bk_dormant_try) - 메일 앞에 남긴다. 메일 뒤 안내 표시를 못 남겼거나 함수가 중간에 끊겨도 매일 같은 메일이 가지 않게, 7일 뒤에 다시 해 본다 */
    const 시도때 = u => 때(u && u.app_metadata && u.app_metadata.bk_dormant_try);
    const 최근시도 = u => 시도때(u) > 마지막이용(u) && 지금 - 시도때(u) < 다시시도일 * 날;
    const 지울 = 후보.filter(u => 유효안내(u) && 지금 - 안내때(u) >= 휴면유예일 * 날);
    const 알릴 = 후보.filter(u => !유효안내(u) && !최근시도(u));
    const { 기록 } = await import('./_sys.js');
    /* 4. 지우기 */
    let 삭제 = 0, 못지움 = 0, 멈춤 = false;
    if (지울.length > 멈춤기준) {
      멈춤 = true;
      await 기록('withdraw', { level: 'warn', msg: `오래 쓰지 않은 계정 정리를 멈춤 - 지울 계정이 ${지울.length}건이라 확인이 필요합니다(한 번에 ${멈춤기준}건 넘게는 지우지 않습니다)` }).catch(() => {});
    } else {
      for (const u of 지울.slice(0, 하루삭제)) {
        if (넘음()) break;
        const 안내 = 안내때(u);
        const x = await 계정지우기(u.id, { fetchFn, 그대로둘: 새 => 마지막이용(새) >= 안내 || 지금 - 안내때(새) < 휴면유예일 * 날 });
        if (x === 'gone') { 삭제++; await 기록('withdraw', { msg: '오래 쓰지 않은 계정 정리(1년 미이용 · 안내 30일 뒤)', detail: { why: 'dormant' } }).catch(() => {}); }
        else if (x === 'fail') { 못지움++; await 기록('withdraw', { level: 'warn', msg: '오래 쓰지 않은 계정을 지우지 못함', detail: { uid: u.id } }).catch(() => {}); }
      }
    }
    /* 5. 안내 메일 - 보내려던 표시를 남긴 계정에만 보내고, 나간 것을 확인한 뒤에만 안내 표시를 남긴다(안내 표시 없이는 지우지 않는다) */
    let 안내 = 0, 메일없음 = 0, 표시못함 = 0;
    const 고른 = [], 받는 = [];
    for (const u of 알릴) { if (고른.length >= 하루안내) break; if (믿는메일(u)) 고른.push(u); else 메일없음++; }
    const 시각 = new Date(지금).toISOString();
    for (const u of 고른) { if (넘음()) break; if (await 표시(u, { bk_dormant_try: 시각 }, fetchFn).catch(() => false)) 받는.push(u); else 표시못함++; }
    if (받는.length && !넘음()) {
      const 예정 = 한국날짜(지금 + 휴면유예일 * 날);
      const { notifyMany } = await import('./_notify.js');
      const m = await notifyMany(req, 받는.map(u => ({ to: u.email, subject: '1년 넘게 이용이 없어 30일 뒤 계정을 정리합니다',
        rows: [['마지막 이용', 한국날짜(마지막이용(u))], ['정리 예정일', 예정]],
        link: '/#/login', cta: '로그인하고 계속 쓰기',
        note: '정리 예정일 전에 한 번만 로그인하시면 계정은 그대로 유지됩니다. 로그인하지 않으시면 걸어 두신 조건 · 받은 제안 · 동의 기록 · 1:1 문의와 로그인 계정을 지웁니다. 계약 대화방에 남기신 말과 공인중개사가 보관하는 계약서는 그 공인중개사의 법정 보존 자료라 남습니다.' }))).catch(() => null);
      if (m && m.ok) {
        for (const u of 받는) { if (await 표시(u, { bk_dormant_notice: 시각 }, fetchFn).catch(() => false)) 안내++; else 표시못함++; }
      }
    }
    if (삭제 || 못지움 || 메일없음 || 고른.length)
      await 기록('cron', { level: 못지움 || 표시못함 || (받는.length && !안내) ? 'warn' : 'info',
        msg: `오래 쓰지 않은 계정 - 안내 ${안내}/${고른.length}통 · 정리 ${삭제}건${못지움 ? ` · 못 지움 ${못지움}건` : ''}${메일없음 ? ` · 메일 주소 없음 · 확인 안 됨 ${메일없음}건(그대로 둠)` : ''}${표시못함 ? ` · 표시 못 남김 ${표시못함}건(7일 뒤 다시)` : ''}${넘음() ? ' · 시간이 다 되어 하던 데까지' : ''}` }).catch(() => {});
    return { ok: true, 안내, 삭제, 못지움, 메일없음, 표시못함, ...(멈춤 ? { 멈춤: 지울.length } : {}) };
  } catch { return { skipped: 'error' }; }
}
