/* 비밀번호 재설정 메일 (2026-12-30 한실장 결정 '비밀번호를 잊은 회원이 스스로') - /api/my 의 pw-reset-ask · pw-reset-set
 *  ① 가입된 주소인지 알려 주지 않는다. 있든 없든 같은 답 · 비슷한 시간.
 *  ② 링크는 운영에서 늘 beaverknock.co.kr 로만 만든다 - 요청 머리의 주소를 믿으면 남의 사이트로 열쇠가 샌다.
 *  ③ 열쇠는 주소의 # 뒤에 둔다(서버 기록에 남지 않는다). 한 번 쓰면 끝나고, 메일 앱이 링크를 미리 열어도 쓰이지 않는다 - 새 비밀번호를 보낼 때만 쓴다.
 *  ④ 바꾸고 나면 로그인해 둔 모든 기기를 내보낸다. 이 길로 바로 로그인시키지 않는다(남이 만든 로그인 링크를 막은 11-03 원칙).
 *  ⑤ 카카오 · 네이버 · 구글로 가입한 분에게는 비밀번호를 만들어 주지 않고 어느 단추로 들어오는지 알려 드린다. */
import { sbHeaders, sbUrl, overLimit, ipOf } from './_auth.js';
import { notify } from './_notify.js';
import { logOps } from './_opslog.js';

const 메일꼴 = /^[^@\s<>"']{1,64}@[^@\s<>"']+\.[^@\s<>"']{2,}$/;
const 시간당 = 3;
const 이름들 = { kakao: '카카오', naver: '네이버', google: 'Google' };
const 쉬기 = ms => new Promise(r => setTimeout(r, ms));
export const 재설정주소 = (env = process.env) => !env.VERCEL_ENV || env.VERCEL_ENV === 'production' ? 'https://beaverknock.co.kr'
  : `https://${env.VERCEL_BRANCH_URL || env.VERCEL_URL || 'beaverknock.co.kr'}`;
/* 비밀번호로 들어오는 계정인가. 네이버 계정은 서버가 만들어 두어 겉으로는 email 이라 따로 본다 */
export function 가입방법(u) {
  const a = (u && u.app_metadata) || {}, m = (u && u.user_metadata) || {};
  const 목록 = [...new Set([...(Array.isArray(a.providers) ? a.providers : []), a.provider].filter(Boolean).map(String))];
  if (m.naver_id) return { 소셜: ['네이버'] };
  if (목록.includes('email')) return { 비밀번호: true };
  return { 소셜: 목록.map(p => 이름들[p] || p) };
}
/* 한 계정에 한 시간 세 통까지 - 서버가 여러 대라 메모리로만 세면 새어 나간다. 못 세면 보내지 않는다 */
async function 많이보냄(id) {
  const 부터 = new Date(Date.now() - 36e5).toISOString();
  const r = await fetch(sbUrl('bk_ops_log', `select=id&action=eq.pw-reset-ask&user_id=eq.${id}&at=gte.${부터}&limit=${시간당}`), { headers: sbHeaders() });
  if (!r.ok) return true;
  const L = await r.json().catch(() => null);
  return !Array.isArray(L) || L.length >= 시간당;
}
async function 보내기(req, email) {
  const { BK_URL, BK_SECRET_KEY } = process.env;
  const 머리 = { apikey: BK_SECRET_KEY, Authorization: `Bearer ${BK_SECRET_KEY}`, 'Content-Type': 'application/json' };
  /* 계정을 먼저 찾아 한도를 본 뒤에야 열쇠를 만든다 - 새 열쇠를 만들면 앞서 보낸 링크가 죽는다(12-31 코드리뷰).
     찾기는 '들어 있는 글자'로 걸러 오므로 주소가 똑같은 것만 고른다 */
  const f = await fetch(`${BK_URL}/auth/v1/admin/users?page=1&per_page=50&filter=${encodeURIComponent(email)}`, { headers: 머리 });
  if (!f.ok) { console.error('[pwreset] find', f.status); return; }
  const u = ((await f.json().catch(() => ({}))).users || []).find(x => String((x && x.email) || '').toLowerCase() === email);
  if (!u || !u.id || await 많이보냄(u.id)) return;
  const 방법 = 가입방법(u);
  let 열쇠 = '';
  if (방법.비밀번호) {
    const r = await fetch(`${BK_URL}/auth/v1/admin/generate_link`, { method: 'POST', headers: 머리, body: JSON.stringify({ type: 'recovery', email }) });
    const j = await r.json().catch(() => ({}));
    열쇠 = j.hashed_token || (j.properties && j.properties.hashed_token) || '';
    if (!r.ok || !열쇠) { console.error('[pwreset] link', r.status); return; }
  }
  await logOps(req, { id: u.id }, { action: 'pw-reset-ask' });
  const 공통 = { to: email, host: 재설정주소(), 한번: true };
  if (방법.비밀번호) await notify(req, { ...공통, subject: '비밀번호 재설정', cta: '새 비밀번호 정하기', link: `/#/new-pw/${encodeURIComponent(열쇠)}`,
    rows: [['계정', email], ['유효 시간', '메일을 받은 뒤 1시간 · 한 번만']],
    note: '본인이 요청하지 않으셨다면 이 메일을 무시하세요. 단추를 눌러 새 비밀번호를 정하기 전에는 아무것도 바뀌지 않습니다. 이 메일을 다른 사람에게 전달하지 마세요.' });
  else await notify(req, { ...공통, subject: '로그인 방법 안내', cta: '로그인하러 가기', link: '/#/login',
    rows: [['계정', email], ['가입하신 방법', 방법.소셜.join(' · ') || '소셜 로그인']],
    note: '비밀번호 없이 가입하신 계정입니다. 로그인 화면에서 가입하신 방법의 단추를 눌러 주세요. 본인이 요청하지 않으셨다면 이 메일을 무시하세요.' });
}
/* 최소 - 가입된 주소는 메일 발송(최대 2.5초)까지 기다리므로, 없는 주소도 그만큼 기다렸다 답한다(응답 시간으로 가입 여부가 드러나지 않게 · 12-31 코드리뷰) */
export async function 재설정요청(req, res, b, 최소 = 4000) {
  const email = String(b.email || '').trim().toLowerCase();
  if (email.length > 200 || !메일꼴.test(email)) return res.status(400).json({ error: '이메일을 확인해 주세요' });
  if (!process.env.RESEND_API_KEY) return res.status(503).json({ error: '지금은 메일을 보낼 수 없습니다 - 고객센터로 알려 주세요' });
  if (overLimit('pwr:' + ipOf(req), 10, 36e5)) return res.status(429).json({ error: '요청이 많습니다 - 한 시간 뒤 다시 해 주세요' });
  await Promise.all([보내기(req, email).catch(e => console.error('[pwreset]', e && e.message)), 쉬기(최소)]);
  return res.status(200).json({ ok: true });
}
export async function 재설정저장(req, res, b) {
  const 열쇠 = String(b.token || ''), pw = typeof b.password === 'string' ? b.password : '';
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(열쇠)) return res.status(400).json({ error: '메일의 링크를 다시 눌러 주세요', dead: true });
  /* 링크를 쓰기 전에 먼저 본다 - 쓰고 나서 거절당하면 메일을 다시 받아야 한다. 72바이트는 저장 방식의 한계 */
  if (pw.length < 8) return res.status(400).json({ error: '비밀번호는 8자 이상으로 만들어 주세요' });
  if (Buffer.byteLength(pw) > 72) return res.status(400).json({ error: '비밀번호가 너무 깁니다 - 영문 72자, 한글은 24자까지입니다' });
  if (overLimit('pws:' + ipOf(req), 20, 36e5)) return res.status(429).json({ error: '요청이 많습니다 - 한 시간 뒤 다시 해 주세요' });
  const { BK_URL, BK_PUBLIC_KEY, BK_SECRET_KEY } = process.env, 머리 = { apikey: BK_PUBLIC_KEY || BK_SECRET_KEY, 'Content-Type': 'application/json' };
  try {
    const v = await fetch(`${BK_URL}/auth/v1/verify`, { method: 'POST', headers: 머리, body: JSON.stringify({ type: 'recovery', token_hash: 열쇠 }) });
    const s = await v.json().catch(() => ({}));
    if (!v.ok || !s.access_token) return v.status >= 500 || v.status === 429 ? res.status(502).json({ error: '잠시 뒤 다시 눌러 주세요' })
      : res.status(410).json({ error: '이미 썼거나 시간이 지난 링크입니다 - 메일을 다시 받아 주세요', dead: true });
    const 내머리 = { ...머리, Authorization: `Bearer ${s.access_token}` };
    const p = await fetch(`${BK_URL}/auth/v1/user`, { method: 'PUT', headers: 내머리, body: JSON.stringify({ password: pw }) });
    const pj = p.ok ? {} : await p.json().catch(() => ({})), 까닭 = String(pj.error_code || pj.msg || pj.message || '');
    /* 쓰던 비밀번호와 같다 - 이미 그 비밀번호이니 된 것이다 */
    const 됨 = p.ok || /same_password|different from the old/i.test(까닭);
    await fetch(`${BK_URL}/auth/v1/logout?scope=${됨 ? 'global' : 'local'}`, { method: 'POST', headers: 내머리 }).catch(() => {});
    if (!됨) { console.error('[pwreset] set', p.status, 까닭.slice(0, 80));
      return res.status(p.status >= 500 ? 502 : 400).json({ error: /weak/i.test(까닭) ? '너무 쉬운 비밀번호입니다 - 메일을 다시 받아 다른 비밀번호로 정해 주세요' : '비밀번호를 바꾸지 못했습니다 - 메일을 다시 받아 주세요', dead: true }); }
    await logOps(req, { id: s.user && s.user.id }, { action: 'pw-reset-done' });
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error('[pwreset]', e && e.message);
    return res.status(502).json({ error: '잠시 뒤 다시 눌러 주세요' });
  }
}
