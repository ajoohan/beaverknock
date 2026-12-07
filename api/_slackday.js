/* 아침 보고를 Slack 에 (2026-12-03 한실장님 '슬랙에 어제 요약' → 12-07 '매일 오전 9시 프로젝트 매니저가 어제 요약 · 진행해야 할 것 · 권고 조치')
 * 매일 오전 9시 점검(feed.js ?cron=health)이 끝나면 #프로젝트_비버노크 에 한 번 올린다.
 * 올리는 봇은 AI.프로젝트 매니저(역할 봇) - 12-07 '세션 담당 봇은 Slack 에서 직접 소통하지 않는다'. 채널 감시 · 답글은 하지 않는다.
 * 채널에 파트너도 있으므로 숫자만 싣는다. 이름 · 사무소 · 연락처 · 문의 내용은 싣지 않는다.
 * 열쇠: SLACK_BOT_TOKEN(AI.프로젝트 매니저 봇 열쇠, chat:write). 채널: SLACK_REPORT_CHANNEL(없으면 #프로젝트_비버노크).
 * 열쇠가 없으면 아무것도 하지 않는다. 같은 날 두 번 올리지 않는다(예약 실행이 다시 불려도). */
import { sbHeaders, sbUrl } from './_auth.js';
import 변경 from './_changes.js';
import 할일 from './_pmtodo.js';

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
  const [조건, 제안, 매물, 계약, 가입, 대기, 문의, 사무소, 매물전체] = await Promise.all([
    세기('bk_demand', 그날('created_at'), fetchFn),
    세기('bk_proposal', 그날('created_at'), fetchFn),
    세기('bk_listing', 그날('created_at'), fetchFn),
    세기('bk_contract', 그날('updated_at'), fetchFn),
    세기('bk_agent', `role=eq.agent&${그날('created_at')}`, fetchFn),
    세기('bk_agent', 'role=eq.agent&status=in.(new,contacted)', fetchFn),
    세기('bk_sys_event', 'kind=eq.inquiry&done=is.false', fetchFn),
    세기('bk_agent', 'role=eq.agent&status=eq.approved', fetchFn),
    세기('bk_listing', `created_at=lt.${까지}`, fetchFn),
  ]);
  return { 조건, 제안, 매물, 계약, 가입, 대기, 문의, 사무소, 매물전체 };
}

/* 보고 만들기 (12-07 한실장님 '세로 줄을 넣고 개조식으로 · 줄바꿈 띄어쓰기 잘해서 가독성 좋게')
 * 제목 한 줄 + 색 막대(세로 줄)가 붙은 세 단락. 단락 안은 작은 제목으로 묶고, 항목은 한 줄에 하나. */
const 색 = { 요약: 'blue', 할일: 'orange', 권고: 'red', 괜찮음: 'green' };   /* 단락 성격 표시(검사 · 나중 쓰임) */
const 첫문장 = t => { const s = String(t).split(/(?<=[.다])\s+|\s-\s/)[0].replace(/[.\s]+$/, ''); return s.length > 80 ? s.slice(0, 79) + '…' : s; };
const 표 = 날 => `${+날.slice(5, 7)}/${+날.slice(8, 10)}`;

export function 보고판(날, { 바뀜 = [], 숫자 = {}, 점검 = null, 버전 = '', 고정 = 할일 } = {}) {
  const 건 = (v, 단위 = '건') => v == null ? '못 셈' : `${v}${단위}`;
  const 오늘 = new Date(Date.parse(날 + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10);
  const 제목 = `*비버노크 아침 보고  |  ${표(오늘)}*${버전 ? `   (${버전})` : ''}`;

  /* 1. 어제 요약 */
  const 가 = [`*1. 어제 요약*  (${표(날)})`, ''];
  가.push('*배포*');
  if (바뀜.length) for (const b of 바뀜) for (const t of b.줄) 가.push(`•  ${b.v}  ${첫문장(t)}`);
  else 가.push('•  없음');
  가.push('', '*어제 들어온 것*',
    `•  새 손님 조건  ${건(숫자.조건)}`, `•  보낸 제안  ${건(숫자.제안)}`, `•  새 매물  ${건(숫자.매물)}`,
    `•  작성 · 수정한 계약서  ${건(숫자.계약)}`, `•  새로 가입한 사무소  ${건(숫자.가입, '곳')}`);
  if (숫자.사무소 != null || 숫자.매물전체 != null) 가.push('', '*지금까지*', `•  승인된 사무소  ${건(숫자.사무소, '곳')}`, `•  등록 매물  ${건(숫자.매물전체)}`);
  const 이상 = 점검 ? (점검.결과 || []).filter(x => x.급).map(x => x.이름) : [];
  const 실패 = 점검 && 점검.셈 ? 점검.셈.발송실패 || 0 : 0, 오류 = 점검 && 점검.셈 ? 점검.셈.서버오류 || 0 : 0;
  /* 아침 점검 결과는 정상인 날에도 보인다 (12-07 한실장님 '아침 점검은 슬랙에 올리라는 것') */
  if (점검) {
    const n = (점검.결과 || []).length;
    가.push('', '*오늘 아침 점검*', 이상.length ? `•  ${n}개 항목 중 이상 ${이상.length}건` : `•  ${n}개 항목 모두 정상`);
    for (const x of 이상) 가.push(`•  이상: ${x}`);
  }

  /* 2. 진행해야 할 것 - 운영에서 처리할 것 먼저, 다음은 맡은 사람별 */
  const 나 = ['*2. 진행해야 할 것*'];
  const 운영 = [];
  if (숫자.대기) 운영.push(`•  가입 승인을 기다리는 사무소  ${숫자.대기}곳`);
  if (숫자.문의) 운영.push(`•  답하지 않은 1:1 문의  ${숫자.문의}건`);
  for (const x of 이상) 운영.push(`•  점검 이상  ${x}`);
  if (실패) 운영.push(`•  어제 알림 발송 실패  ${실패}건`);
  if (오류) 운영.push(`•  어제 서버 오류  ${오류}건`);
  if (운영.length) 나.push('', '*운영 화면에서 처리*', ...운영);
  const 사람 = new Map();
  for (const t of 고정 || []) if (t && t.일) { const k = t.누구 || '담당 미정'; if (!사람.has(k)) 사람.set(k, []); 사람.get(k).push(`•  ${t.일}`); }
  for (const [k, v] of 사람) 나.push('', `*${k}*`, ...v);
  if (나.length === 1) 나.push('', '•  없음');

  /* 3. 권고 조치 - 할 일을 앞에, 까닭은 괄호로 짧게 */
  const 권 = [];
  if (숫자.사무소 === 0 || 숫자.매물전체 === 0) 권.push('•  중개사 모집 · 매물 등록 안내를 가장 먼저  (사무소 · 매물이 없으면 손님이 제안을 받지 못함)');
  if (숫자.대기) 권.push('•  운영 화면 › 가입 승인에서 오늘 안에 승인 · 거절');
  if (숫자.문의) 권.push('•  답하지 않은 문의는 하루 안에 답하기  (운영 화면 › 문의)');
  if (이상.length) 권.push('•  운영 화면 › 시스템에서 점검 이상 항목 확인');
  if (실패) 권.push('•  솔라피 잔액과 알림톡 템플릿 확인  (알림 발송 실패)');
  if (오류) 권.push('•  운영 화면 › 시스템의 오류 기록 확인  (서버 오류)');
  const 다 = ['*3. 권고 조치*', '', ...(권.length ? 권 : ['•  급한 조치 없음', '•  위 진행해야 할 것을 이어 가기'])];

  const 끝 = `<${사이트()}/#/ops/live|운영 화면 열기>   ·   매일 오전 9시 자동 점검 뒤에 올립니다`;
  return { 제목, 끝, 단락: [
    { 색: 색.요약, 글: 가.join('\n') },
    { 색: 색.할일, 글: 나.join('\n') },
    { 색: 권.length ? 색.권고 : 색.괜찮음, 글: 다.join('\n') },
  ] };
}

/* 글로 펼친 모양 - Slack 알림 미리보기와 검사용 */
export function 요약글(날, 옵션 = {}) {
  const p = 보고판(날, 옵션);
  return [p.제목, ...p.단락.map(x => x.글), p.끝].join('\n\n');
}

/* Slack 에 보낼 몸 - 단락 제목 아래 내용을 인용(>)으로 넣어 세로 줄을 긋는다.
 * 색 막대(attachments)는 Slack 이 긴 내용을 '자세히 표시'로 접어 버려서 쓰지 않는다(12-07 미리보기에서 확인). 단락 사이는 구분선. */
export const 인용 = 글 => { const [머리, ...몸] = 글.split('\n'); while (몸.length && !몸[0].trim()) 몸.shift(); return [머리, ...몸.map(l => l.trim() ? '>' + l : '>')].join('\n'); };
export function 슬랙몸(채널, p) {
  const blocks = [{ type: 'section', text: { type: 'mrkdwn', text: p.제목 } }];
  for (const x of p.단락) blocks.push({ type: 'divider' }, { type: 'section', text: { type: 'mrkdwn', text: 인용(x.글) } });
  blocks.push({ type: 'divider' }, { type: 'context', elements: [{ type: 'mrkdwn', text: p.끝 }] });
  return { channel: 채널, text: p.제목.replace(/\*/g, ''), unfurl_links: false, unfurl_media: false, blocks };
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
  const 판 = 보고판(날, { 바뀜, 숫자, 점검, 버전 });
  const r = await 시간제한(fetchFn('https://slack.com/api/chat.postMessage', {
    method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8', Authorization: `Bearer ${열쇠}` },
    body: JSON.stringify(슬랙몸(채널, 판)) }).catch(() => null), 6000);
  const j = r && r.ok ? await r.json().catch(() => ({})) : {};
  const S = await import('./_sys.js');
  await S.기록('slackday', { level: j.ok ? 'info' : 'error', msg: j.ok ? `아침 보고 올림 (${날})` : `아침 보고를 올리지 못했습니다 - ${j.error || (r ? `응답 ${r.status}` : '응답 없음')}` }, fetchFn).catch(() => null);
  return j.ok ? { ok: true, 날 } : { error: j.error || 'post failed' };
}
