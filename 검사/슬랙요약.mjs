/* Slack 아침 보고 (2026-12-03 어제 요약 → 12-07 매일 오전 9시 AI.프로젝트 매니저 · 어제 요약 · 진행해야 할 것 · 권고 조치). 숫자만, 개인정보 없이 */
import fs from 'node:fs';
import * as 길 from './길.mjs';

let ran = 0, fail = 0;
const ok = (c, m) => { ran++; console.log((c ? '  OK  ' : '  X   ') + m); if(!c) fail++; };
process.env.BK_URL = 'https://db.test'; process.env.BK_SECRET_KEY = 'k';
const D = await import(길.api('_slackday.js'));
const 변경 = (await import(길.api('_changes.js'))).default;
const 지금 = Date.parse('2026-12-04T00:00:00Z');   /* 한국 12-04 09:00 → 어제 = 12-03 */

let 불린, 보낸, 이미 = 0, 막힘 = '';
const 가짜 = async (u, o = {}) => { u = String(u); 불린.push({ u, m: o.method || 'GET', b: o.body });
  if (/slack\.com/.test(u)) { 보낸 = JSON.parse(o.body); return new Response(JSON.stringify(막힘 === 'slack' ? { ok: false, error: 'not_in_channel' } : { ok: true }), { status: 200 }); }
  if (o.method === 'HEAD') {
    if (막힘 === 'count') return new Response(null, { status: 500 });
    const n = /kind=eq\.slackday/.test(u) ? 이미 : /bk_demand/.test(u) ? 3 : /bk_proposal/.test(u) ? 5 : /status=in\.\(new,contacted\)/.test(u) ? 2 : /kind=eq\.inquiry/.test(u) ? 1 : 0;
    return new Response(null, { status: 206, headers: { 'content-range': `0-0/${n}` } }); }
  return new Response('[]', { status: 201 }); };
const 돌리기 = (점검 = null) => { 불린 = []; 보낸 = null; return D.슬랙요약(점검, 지금, 가짜); };

/* 열쇠 */
delete process.env.SLACK_BOT_TOKEN;
let r = await 돌리기();
ok(r.skipped === 'no token' && !불린.length, '열쇠(SLACK_BOT_TOKEN)가 없으면 아무것도 하지 않는다');
process.env.SLACK_BOT_TOKEN = 'xoxb-test';

/* 올리기 */
r = await 돌리기({ 결과: [{ 이름: 'DB', 급: false }, { 이름: '임시 백업', 급: true }], 셈: { 발송실패: 4, 서버오류: 0 } });
ok(r.ok && 보낸 && 보낸.channel === D.기본채널 && D.기본채널 === 'C0CHN4YBWTV', '#프로젝트_비버노크 에 올린다(채널을 따로 정하지 않았으면)');
const 글 = 보낸 ? 보낸.text : '';
ok(/^\*아침 보고 \(12\/4\)\*/.test(글) && /\*1\. 어제 요약 \(12\/3\)\*/.test(글), '첫 줄은 아침 보고 (오늘), 첫 단락은 어제 요약 (어제)');
ok(/\*1\. 어제 요약/.test(글) && /\*2\. 진행해야 할 것\*/.test(글) && /\*3\. 권고 조치\*/.test(글), '어제 요약 · 진행해야 할 것 · 권고 조치 세 단락 (12-07 한실장님)');
ok(/\n\n\*2\. 진행/.test(글) && /\n\n\*3\. 권고/.test(글), '단락 사이는 빈 줄');
ok(/새 손님 조건 3건/.test(글) && /보낸 제안 5건/.test(글) && /승인된 사무소 0곳/.test(글), '어제 건수와 지금까지 사무소 · 매물 수');
ok(/• 가입 승인을 기다리는 사무소 2곳/.test(글) && /• 답하지 않은 1:1 문의 1건/.test(글), '진행해야 할 것 - 승인 대기 · 답 안 한 문의');
ok(/• 시험용 Supabase[^\n]*- 한실장님/.test(글) && /- AI\.QA팀장/.test(글), '진행해야 할 것 - 고정 할 일(api/_pmtodo.js)과 맡은 사람');
ok(/\*3\. 권고 조치\*\n• 공급이 먼저/.test(글) && /가입 승인에서 오늘 안에/.test(글) && /솔라피 잔액/.test(글), '권고 조치 - 사무소 0곳이면 공급부터 · 승인 대기 · 발송 실패마다 할 일');
ok(/• 점검 이상 - 임시 백업/.test(글) && !/점검 이상 - DB/.test(글) && /• 어제 알림 발송 실패 4건/.test(글), '진행해야 할 것 - 점검 이상 · 발송 실패(정상 항목은 빼고)');
ok(/• 오늘 아침 점검 2개 항목 중 이상 1건 - 임시 백업/.test(글), '아침 점검 결과를 어제 요약에 한 줄로(이상 건수 · 이름)');
ok(/• 오늘 아침 점검 3개 항목 모두 정상/.test(D.요약글('2026-12-06', { 점검: { 결과: [{ 이름: 'a' }, { 이름: 'b' }, { 이름: 'c' }] } })), '정상인 날에도 아침 점검 줄이 보인다');
const 어제것 = 변경.filter(b => b.날 === '2026-12-03');
ok(어제것.length > 0 && 어제것.every(b => 글.includes(`• ${b.v} · `)), '바뀐 것 - 어제 날짜의 변경 목록(배포 버전마다)');
ok(글.indexOf('26.12.3.1 · ') < 글.indexOf('26.12.3.3 · '), '바뀐 것은 먼저 배포한 것부터');
ok(!/@|010-?\d{4}/.test(글.replace(/<https?:[^>]+>/g, '')), '개인정보(메일 · 전화)는 싣지 않는다');
ok(보낸 && 보낸.unfurl_links === false, '링크 미리보기를 펼치지 않는다');
const 기록 = 불린.find(x => /bk_sys_event/.test(x.u) && x.m === 'POST');
ok(기록 && /"kind":"slackday"/.test(기록.b) && /"level":"info"/.test(기록.b), '올린 것을 시스템 기록에 남긴다(같은 날 두 번 안 올리게)');

/* 두 번 안 올림 */
이미 = 1; r = await 돌리기();
ok(r.skipped === 'already' && !보낸, '오늘 이미 올렸으면 다시 올리지 않는다(예약 실행이 다시 불려도)');
ok(불린.some(x => /kind=eq\.slackday&level=eq\.info/.test(x.u)), '올렸나는 성공한 기록만 센다 - 실패한 날은 다시 불리면 다시 해 본다');
이미 = 0; 막힘 = 'count'; r = await 돌리기();
ok(r.skipped === 'cannot check' && !보낸, '올렸는지 셀 수 없으면 올리지 않는다(두 번 올리는 것보다 낫다)');
막힘 = 'slack'; r = await 돌리기();
const 실패기록 = 불린.find(x => /bk_sys_event/.test(x.u) && x.m === 'POST');
ok(r.error === 'not_in_channel' && 실패기록 && /"level":"error"/.test(실패기록.b) && /not_in_channel/.test(실패기록.b), 'Slack 이 거절하면 이유를 시스템 기록에 남긴다');
막힘 = '';

/* 배포 없던 날 */
{ const t = D.요약글('2026-11-15', { 바뀜: [], 숫자: { 조건: 0, 제안: null, 사무소: 3, 매물전체: 9 }, 고정: [] });
  ok(/• 배포 없음/.test(t) && /보낸 제안 못 셈/.test(t) && /\*2\. 진행해야 할 것\*\n• 없음/.test(t) && /\*3\. 권고 조치\*\n• 급한 조치는 없습니다/.test(t), '배포가 없던 날 · 못 센 숫자 · 할 것 없음 · 급한 조치 없음'); }

/* 연결 */
{ const 피 = fs.readFileSync(new URL(길.api('feed.js')), 'utf8'), 빌드 = fs.readFileSync(new URL('../tools/빌드.mjs', import.meta.url), 'utf8');
  const i점검 = 피.indexOf("req.query.cron === 'health'"), i요약 = 피.indexOf("(await import('./_slackday.js')).슬랙요약(r)");
  ok(i점검 > 0 && i요약 > i점검 && i요약 < 피.indexOf("req.query.cron === 'backup'"), '아침 점검(오전 9시) 뒤에 올린다 - 열쇠 확인을 거친 예약 실행 안에서');
  ok(!/notify\(/.test(피.slice(i점검, 피.indexOf("req.query.cron === 'backup'"))), '아침 점검 결과는 메일로 보내지 않는다 - Slack 어제 요약으로만 (2026-12-06 한실장님)');
  ok(빌드.includes("'_changes.js'") && 빌드.includes('변경목록(원본).slice(0, 40)'), '빌드가 원본 변경 목록을 서버용(api/_changes.js)으로 뽑는다'); }

console.log(`${ran - fail} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
