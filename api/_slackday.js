/* 어제 요약을 Slack 에 (2026-12-03 한실장님 '이렇게 슬랙에 어제 요약 보고 올릴 수 있게')
 * 매일 아침 8시 50분 점검(feed.js ?cron=health)이 끝나면 #프로젝트_비버노크 에 한 번 올린다.
 * 11-30 '비버노크 Slack 앱으로 글을 올리지 않는다' 의 예외는 이 요약 한 가지뿐이다 - 채널 감시 · 답글은 하지 않는다.
 * 채널에 파트너도 있으므로 숫자만 싣는다. 이름 · 사무소 · 연락처 · 문의 내용은 싣지 않는다.
 * 열쇠: SLACK_BOT_TOKEN(비버노크 Slack 앱, chat:write). 채널: SLACK_REPORT_CHANNEL(없으면 #프로젝트_비버노크).
 * 열쇠가 없으면 아무것도 하지 않는다. 같은 날 두 번 올리지 않는다(예약 실행이 다시 불려도). */
import { sbHeaders, sbUrl } from './_auth.js';
import 변경 from './_changes.js';

export const 기본채널 = 'C0CHN4YBWTV';
const 사이트 = () => String(process.env.ALERT_SITE || 'https://beaverknock.co.kr').replace(/\/+$/, '');
const 시간제한 = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]);

/* 한국 날짜 하루의 시작 · 끝(UTC ISO) */
export function 하루(날) { const a = Date.parse(날 + 'T00:00:00+09:00'); return { 부터: new Date(a).toISOString(), 까지: new Date(a + 864e5).toISOString() }; }
export const 어제날 = (지금 = Date.now()) => new Date(지금 + 9 * 3600e3 - 864e5).toISOString().slice(0, 10);

/* 건수만 센다(줄은 읽지 않는다). 못 세면 null */
async function 세기(표, q, fetchFn) {
  const r = await 시간제한(fetchFn(sbUrl(표, `select=id&${q}`), { method: 'HEAD', headers: { ...sbHeaders(), Prefer: 'count=exact', Range: '0-0' } }).catch(() => null), 5000);
  if (!r || !(r.ok || r.status === 206)) return null;
  const m = /\/(\d+)$/.exec(r.headers.get('content-range') || '');
  return m ? +m[1] : null;
}

/* 어제 숫자 - 개인정보 없이 건수만 */
export async function 어제숫자(날, fetchFn = fetch) {
  const { 부터, 까지 } = 하루(날), 그날 = 칸 => `${칸}=gte.${부터}&${칸}=lt.${까지}`;
  const [조건, 제안, 매물, 계약, 가입, 대기, 문의] = await Promise.all([
    세기('bk_demand', 그날('created_at'), fetchFn),
    세기('bk_proposal', 그날('created_at'), fetchFn),
    세기('bk_listing', 그날('created_at'), fetchFn),
    세기('bk_contract', 그날('updated_at'), fetchFn),
    세기('bk_agent', `role=eq.agent&${그날('created_at')}`, fetchFn),
    세기('bk_agent', 'role=eq.agent&status=in.(new,contacted)', fetchFn),
    세기('bk_sys_event', 'kind=eq.inquiry&done=is.false', fetchFn),
  ]);
  return { 조건, 제안, 매물, 계약, 가입, 대기, 문의 };
}

/* 글 만들기 - 한 줄 요약 + 빈 줄로 나눈 단락 + 항목은 한 줄에 하나 */
export function 요약글(날, { 바뀜 = [], 숫자 = {}, 점검 = null, 버전 = '' } = {}) {
  const 날표 = `${+날.slice(5, 7)}/${+날.slice(8)}`, 건 = (v, 단위 = '건') => v == null ? '못 셈' : `${v}${단위}`;
  const 줄 = [`*어제 요약 (${날표})*${버전 ? ` · 비버노크 ${버전}` : ''}`, ''];
  줄.push('*바뀐 것*');
  if (바뀜.length) for (const b of 바뀜) for (const t of b.줄) 줄.push(`• ${b.v} · ${String(t).length > 140 ? String(t).slice(0, 139) + '…' : t}`);
  else 줄.push('• 배포 없음');
  줄.push('', '*숫자*',
    `• 새 손님 조건 ${건(숫자.조건)}`, `• 보낸 제안 ${건(숫자.제안)}`, `• 새 매물 ${건(숫자.매물)}`,
    `• 작성 · 수정한 계약서 ${건(숫자.계약)}`, `• 새로 가입한 사무소 ${건(숫자.가입, '곳')}`);
  const 확인 = [];
  if (숫자.대기) 확인.push(`• 가입 승인을 기다리는 사무소 ${숫자.대기}곳`);
  if (숫자.문의) 확인.push(`• 답하지 않은 1:1 문의 ${숫자.문의}건`);
  if (점검) {
    for (const x of 점검.결과 || []) if (x.급) 확인.push(`• 점검 이상 - ${x.이름}`);
    if (점검.셈 && 점검.셈.발송실패) 확인.push(`• 어제 알림 발송 실패 ${점검.셈.발송실패}건`);
    if (점검.셈 && 점검.셈.서버오류) 확인.push(`• 어제 서버 오류 ${점검.셈.서버오류}건`);
  }
  줄.push('', '*확인할 것*', ...(확인.length ? 확인 : ['• 없음']));
  줄.push('', `<${사이트()}/#/ops/live|운영 화면 열기> · 매일 아침 8시 50분 자동 점검 뒤에 올립니다`);
  return 줄.join('\n');
}

/* 오늘 이미 올렸나 - 시스템 기록(slackday) */
async function 올렸나(오늘, fetchFn) {
  const { 부터 } = 하루(오늘);
  const n = await 세기('bk_sys_event', `kind=eq.slackday&level=eq.info&at=gte.${부터}`, fetchFn);
  return n == null ? null : n > 0;
}

export async function 슬랙요약(점검 = null, 지금 = Date.now(), fetchFn = fetch) {
  const 열쇠 = process.env.SLACK_BOT_TOKEN, 채널 = process.env.SLACK_REPORT_CHANNEL || 기본채널;
  if (!열쇠) return { skipped: 'no token' };
  const 날 = 어제날(지금), 오늘 = new Date(지금 + 9 * 3600e3).toISOString().slice(0, 10);
  const 이미 = await 올렸나(오늘, fetchFn);
  if (이미 !== false) return { skipped: 이미 ? 'already' : 'cannot check' };   /* 못 세면 올리지 않는다 - 두 번 올리는 것보다 낫다 */
  const 바뀜 = (Array.isArray(변경) ? 변경 : []).filter(b => b && b.날 === 날).reverse();
  const 숫자 = await 어제숫자(날, fetchFn);
  const 버전 = (Array.isArray(변경) && 변경[0] && 변경[0].v) || '';
  const text = 요약글(날, { 바뀜, 숫자, 점검, 버전 });
  const r = await 시간제한(fetchFn('https://slack.com/api/chat.postMessage', {
    method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8', Authorization: `Bearer ${열쇠}` },
    body: JSON.stringify({ channel: 채널, text, unfurl_links: false, unfurl_media: false }) }).catch(() => null), 6000);
  const j = r && r.ok ? await r.json().catch(() => ({})) : {};
  const S = await import('./_sys.js');
  await S.기록('slackday', { level: j.ok ? 'info' : 'error', msg: j.ok ? `어제 요약 올림 (${날})` : `어제 요약을 올리지 못했습니다 - ${j.error || (r ? `응답 ${r.status}` : '응답 없음')}` }, fetchFn).catch(() => null);
  return j.ok ? { ok: true, 날 } : { error: j.error || 'post failed' };
}
