/* 검사를 전부 돌린다.  node 검사/모두.mjs
   ── 왜 있나 ──
   검사를 하나씩 손으로 돌리면 **빠뜨린 것이 통과한 것처럼 보인다.**
   2026-09-24 에 임시 폴더가 청소되어 일곱 개가 사라졌는데, 하나씩 돌리고 있어서
   '파일이 없다' 는 오류가 통과 줄 사이에 묻혔다. 여기서는 없어진 것도 실패로 센다. */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import * as 길 from './길.mjs';

const 여기 = path.dirname(fileURLToPath(import.meta.url));

/* 이름 옆의 수는 **그때 통과하던 건수**다. 줄어들면 검사가 지워진 것이고,
   늘면 새로 넣은 것이다 - 둘 다 눈에 띄어야 한다. */
const 목록 = [
  ['밴드',          59, '면적·연식·층 밴드의 경계와 빈 값'],
  ['게이트',        277, '등록·제안·접수의 문턱 · 파트너가 자기 화면으로 가는 문'],
  ['호',            32, '호수는 손님에게 가지 않는다 (동은 간다)'],
  ['동의',          36, '필수·선택을 가르고 **언제** 동의했는지를 남긴다'],
  ['광고',          33, '표시·광고 명시사항이 손님 화면까지 닿는가'],
  ['가입',          65, '파트너 자격 - 손님 조건 전문이 걸린 문. 서버가 직접 대조한다'],
  ['연락처',        24, '연결을 누르기 전에는 양쪽 다 연락처가 안 오간다'],
  ['문',            39, '운영 화면과 본인확인 - 누가 들어올 수 있는가'],
  ['돌아올주소',    23, '네이버 로그인이 돌아올 주소 - 세션이 실려 온다'],
  ['spectest',      35, '명시사항·강점·제안이 표에 그대로 담기는가'],
  ['ranktest',      15, '매칭 우선순위 표와 무게 · 읽는 차례도 같은 말을 하는가'],
  ['proptest',      14, '제안 화면의 동·주택유형이 세 자리에서 같은 이름을 보는가'],
  ['steptest',      28, '홈 네 걸음의 시간표와 되감기'],
  ['mapgaptest',    21, '매칭이 읽는 값이 실제로 실려 오는가 · 유형이 양쪽에 다 있는가'],
  ['조판',          139, '보이지 않는 글자 · 칩의 표 - 눈으로는 안 보이지만 틀리면 티가 난다'],
  ['키보드',        26, '마우스가 없어도 끝까지 갈 수 있는가 - 닿는가 · 눌리는가 · 보이는가'],
  ['창구',          51, '본인확인 창구 둘(간편인증 · 문자) - 고른 곳으로 열리는가'],
  ['동작',          38, '화면 코드 조각을 실제로 돌린다 - 한글 조합 · 커서 · 엔터'],
  ['알림톡',        32, '받은 제안 알림 - 카카오 알림톡(솔라피)과 사이트 뱃지'],
  ['demandrepro',   null, '조건 접수 네 유형을 서버까지 돌려본다'],
  ['확인설명서틀',  50, '확인·설명서 hwp 원본 틀 - 쪽 수 · 표 높이가 원본과 같고, 칸 값이 서식 자리에 보이고 고치면 그 칸에 들어간다 · 중개보수 부가세'],
  ['계약서',        608, '중개사 계약서 - 주민번호는 저장 안 함 · 확정본은 못 고침 · 조항 번호·금액이 맞는가'],
  ['대시보드',      128, '운영자·중개사 대시보드 - 왼쪽 메뉴는 넓은 화면만 · 선 그래프가 칸 밖으로 안 튄다 · 나란히 놓인 버튼은 같은 폭'],
  ['건축물대장',    14, '주소로 건축물대장 - 표제부·전유부를 불러와 빈칸만 · 활용신청 전이면 알린다'],
  ['맞춤매물',      95, '매물장부 노출 기준 열 가지 · 일치율 100점 · 손님에게 호수가 가지 않는다'],
  ['서식올리기',    10, '우리 사무소 서식 - 비공개 저장소 · 확장자와 파일 머리 확인 · 5분짜리 내려받기 주소'],
  ['대화방',        53, '계약진행 대화방 - 당사자마다 따로 · 초대 표 · 자리 묶기 · 끊기 · 보조원은 대화만 · 손님에게 원문 · 연락처 안 보임'],
  ['파일대리인',    55, '대화방 대리인 · 사진 · 파일(잔금 뒤 1년) · 잔금 준비물 안내 · 달력 구독 · 다른 사무소 계약서'],
  ['직원',          21, '직원 계정 - 대표가 메일로 초대 · 보조원은 계약서 불가 · 직원 관리는 대표만'],
  ['부운영자',      10, '부운영자 - 운영 화면은 보되 연락처 · 메일은 가림 · 승인 · 반려 · 지우기 · 임시 링크는 못 한다'],
  ['휴면정리',      43, '오래 쓰지 않은 계정 - 1년 미이용 손님만 · 안내 30일 뒤 삭제 · 파트너 · 운영자 · 살아 있는 조건은 뺀다 · 못 읽으면 아무것도 안 한다'],
  ['탈퇴처리',      33, '사무소 탈퇴 처리 - 딸린 파일 치우기 · 켰을 때만 로그인 계정 · 카카오 연결 끊기 · 문의 180일 · 자료 내려받기는 대표만'],
  ['서류판독',      52, '서류로 먼저 채우기 - 서류는 저장 안 함 · 주민번호 지움 · 읽은 값이 계약서·확인·설명서 맞는 칸에'],
  ['조건고치기',    84, '걸어 둔 조건의 상세를 고치면 서버까지 간다 - 내 조건만, 상세 칸만'],
  ['listingrepro',  null, '매물 등록을 서버까지 돌려본다'],
  ['proposalrepro', null, '제안 보내기를 서버까지 돌려본다'],
  ['간단제안',      30, '간단 제안(한마디만 · 자리 하나) · 정식 제안으로 올리기 · 구하기 어려워요(건수와 이유만)'],
  ['매물소개',      26, '매물 소개 한 장 - 7일 링크 · 끊기 · 명시사항을 채운 내 물건만 · 호 · 의뢰인 · 좌표는 나가지 않는다'],
  ['시스템',        45, '시스템 기록 · 아침 점검 · 사용 현황 · 확정본 보관본 · 링크 열람 - 번호 · 메일은 평문으로 안 남김 · 다시 보낼 내용은 잠가서만'],
  ['중개도구',      21, '실거래가 · 잔금 전 등기 다시 보기 · 중개보수 장부 · 만기 재계약'],
  ['파기',          30, '파기 관리 - 계약 5년(매매 · 임대차 모두 잔금일 · 갱신은 새 잔금일) · 의뢰만 접수일부터 3년 · 저절로 안 지움 · 대표가 [모두 파기]'],
  ['슬랙요약',      21, 'Slack 어제 요약 - 아침 점검 뒤 하루 한 번 · 바뀐 것 · 숫자 · 확인할 것 · 건수만(개인정보 없음) · 열쇠 없으면 안 함'],
  ['시험환경',      12, '시험 주소에서만 시험 DB · 시험 띠 · 메일 로그인만 - 운영 주소는 언제나 운영 DB'],
  ['암호화',        15,'개인정보 칸 암호화 - DB 로 가는 쓰기는 잠그고 읽기는 푼다 · 찾는 칸은 그대로 · 열쇠가 없으면 평문'],
];

console.log(`보는 곳: ${길.보는곳} (${길.HTML경로})\n`);

let 합 = 0, 실패 = 0;
/* ── 화면 스크립트가 통째로 읽히는가 (2026-10-13) ──
   다른 검사들은 코드를 **조각내서** 돈다. 그래서 문자열 따옴표 하나가 어긋나 스크립트
   전체가 죽어도(사이트가 로더에서 멈춰도) 758건이 모두 통과했다. 맨 먼저 통째로 읽어 본다. */
try{
  new Function(길.js());
  console.log(`  OK    ${'문법'.padEnd(14)}  통과  화면 스크립트 전체가 문법 오류 없이 읽힌다`);
}catch(e){
  실패++;
  console.log(`  실패  ${'문법'.padEnd(14)} 화면 스크립트가 통째로 죽는다 - ${e.message}`);
}
/* ── 배포될 파일이 검사한 파일과 같은가 (2026-10-13) ──
   검사는 저장소 밖의 원본을 본다. 배포되는 것은 저장소의 index.html 이다.
   복사를 빠뜨리면 검사는 '실패 없음' 인데 낡거나 깨진 화면이 나간다.
   2026-11-12 속도: index.html 은 원본을 빌드(tools/빌드.mjs - 주석 · 공백 제거, 스크립트를 app/ 로 떼기)한 것이다 -
   원본을 지금 빌드한 결과와 index.html · app 파일이 같은지 본다. */
{
  const 배포본 = path.resolve(여기, '..', 'index.html');
  if(길.보는곳 === '원본' && fs.existsSync(배포본)){
    const { 빌드 } = await import('../tools/빌드.mjs');
    const 원 = fs.readFileSync(길.HTML경로, 'utf8');
    const b = await 빌드(원);
    const 앱 = path.resolve(여기, '..', b.이름), 사본 = path.resolve(여기, '..', '원본', '비버노크_프로토타입.html');
    /* 줄바꿈은 맞춰 비교한다 - Windows 에서 새로 받으면 CRLF 로 풀릴 수 있다(.gitattributes 가 LF 로 묶지만 옛 작업본 대비) */
    const 읽기 = p => fs.existsSync(p) ? fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n') : null;
    const lf = t => t.replace(/\r\n/g, '\n');
    const 같다 = 읽기(배포본) === lf(b.html) && Object.entries(b.파일).every(([p, c]) => 읽기(path.resolve(여기, '..', p)) === lf(c)) && 읽기(사본) === lf(원);
    if(같다) console.log(`  OK    ${'배포본'.padEnd(14)}  통과  index.html · ${b.이름} · 원본/ 사본이 검사한 원본을 빌드한 것과 같다`);
    else { 실패++; console.log(`  실패  ${'배포본'.padEnd(14)} index.html · app · 원본/ 사본이 원본 빌드와 다르다 - node tools/빌드.mjs 를 빠뜨렸다`); }
    /* 리뷰 11-12: 실제로 나가는 것은 줄인 스크립트다 - 그것도 문법이 살아 있는지 본다(원본 검사가 통과해도 줄이기에서 깨질 수 있다) */
    try { new Function(b.파일[b.이름]); console.log(`  OK    ${'빌드 문법'.padEnd(14)}  통과  배포되는 줄인 스크립트도 문법 오류 없이 읽힌다`); }
    catch(e){ 실패++; console.log(`  실패  ${'빌드 문법'.padEnd(14)} 줄인 스크립트가 깨졌다 - ${e.message}`); }
    /* 첫 화면 미리 그리기 (2026-12-24 속도) - 줄인 코드로 다시 그려도 HTML 안의 것과 같고, 로그인한 사람 · 다른 주소에서는 끼어들지 않는다 */
    {
      const 까닭 = [], h = b.html, 조각 = (/<script>(\(function\(\)\{try\{\nvar L=location[\s\S]*?)<\/script>/.exec(h) || [])[1] || '';
      for(const k of ['mo', 'pc']){ const t = (new RegExp(`<template id="pre-${k}">([\\s\\S]*?)</template>`).exec(h) || [])[1] || ''; if(!/찾아다니지 마세요/.test(t) || !/data-go="#\/kind"/.test(t) || /scr fade/.test(t)) 까닭.push(k + ' 첫 그림'); }
      if(h.indexOf('<template id="pre-mo">') > h.indexOf('<script src="/app/')) 까닭.push('코드보다 앞에 있어야 한다');
      const 돌리기 = (hash, search, 세션) => { const a = { set innerHTML(v){ this.v = v; }, setAttribute(k){ this.pre = k; } }, 창 = {}; new Function('location', 'localStorage', 'document', 'matchMedia', 'window', 조각)({ hash, search, hostname: 'beaverknock.co.kr' }, { getItem: () => 세션 },
        { getElementById: id => id === 'app' ? a : { innerHTML: id, style: {} }, body: {}, head: { appendChild: l => { 창.연결 = l.href; } }, createElement: () => ({}), addEventListener(){} }, () => ({ matches: true }), 창); return { 그림: a.v || '', ...창 }; };
      if(돌리기('', '', null).그림 !== 'pre-mo' || 돌리기('#/', '?utm_source=x', null).그림 !== 'pre-mo') 까닭.push('첫 방문에 그려야 한다');
      if(돌리기('#/login', '', null).그림 || 돌리기('', '?code=abc&state=1', null).그림 || 돌리기('', '?identityVerificationId=1', null).그림 || 돌리기('#access_token=x', '', null).그림) 까닭.push('다른 주소 · 돌아오는 길에는 안 그린다');
      const 들어온 = 돌리기('', '', '{"access_token":"x"}'); if(들어온.그림 || !/supabase\.co$/.test(들어온.연결 || '')) 까닭.push('로그인한 사람에게는 안 그리고 연결만 미리');
      const 내역 = Object.keys(b.파일).find(p => p.startsWith('app/ver.')), 앞 = JSON.parse(fs.readFileSync(path.resolve(여기, '..', 'version.json'), 'utf8')).v;
      if(!내역 || !b.파일[b.이름].includes('/' + 내역) || JSON.parse(b.파일[내역]).length < 100 || JSON.parse(b.파일[내역]).some(x => x.v === 앞)) 까닭.push('지난 업데이트 내역 파일');
      if(까닭.length){ 실패++; console.log(`  실패  ${'첫 그림'.padEnd(14)} ${까닭.join(' · ')}`); } else console.log(`  OK    ${'첫 그림'.padEnd(14)}  통과  첫 화면이 HTML 안에 미리 그려져 있고(휴대폰 · PC), 로그인 · 다른 주소 · 돌아오는 길에는 끼어들지 않는다 · 지난 내역은 따로 받는다`);
    }
  }
}
for(const [이름, 기대, 설명] of 목록){
  const p = path.join(여기, 이름 + '.mjs');
  if(!fs.existsSync(p)){ console.log(`  없음  ${이름.padEnd(14)} ← 파일이 사라졌다`); 실패++; continue; }
  const r = spawnSync(process.execPath, [p], { encoding: 'utf8' });
  const out = (r.stdout || '') + (r.stderr || '');
  const m = out.match(/(\d+) 통과 \/ (\d+) 실패/);
  if(r.status !== 0 || (m && +m[2] > 0)){
    실패++;
    console.log(`  실패  ${이름.padEnd(14)} ${m ? m[0] : '(오류)'}`);
    console.log(out.split('\n').filter(l => /^\s{2}X|Error|없음/.test(l)).slice(0, 6).map(l => '        ' + l).join('\n'));
    continue;
  }
  const n = m ? +m[1] : null;
  합 += n || 0;
  const 표 = n === null ? '통과' : `${n}건`;
  const 경고 = (기대 != null && n !== null && n !== 기대) ? `  ⚠ 전에는 ${기대}건이었다` : '';
  console.log(`  OK    ${이름.padEnd(14)} ${String(표).padStart(5)}  ${설명}${경고}`);
}
console.log(`\n${합}건 통과 · ${실패 ? 실패 + '개 검사 실패' : '실패 없음'}`);
process.exit(실패 ? 1 : 0);
