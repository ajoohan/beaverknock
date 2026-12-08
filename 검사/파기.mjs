/* 파기 관리 (2026-11-30 한실장 결정 '모두 파기')
   잔금일부터 5년(매매 · 임대차 모두 · 갱신하면 새 잔금일), 계약 없이 의뢰만 한 손님은 접수일부터 3년 (2026-12-08 한실장 결정).
   저절로 지우지 않는다 - 대시보드 '파기 관리' 에 띄우고 대표가 [모두 파기] 를 누를 때만 지운다. */
import fs from 'node:fs';
import * as 길 from './길.mjs';

let ran = 0, fail = 0;
const ok = (c, m) => { ran++; console.log((c ? '  OK  ' : '  X   ') + m); if(!c) fail++; };
const js = 길.js();
const C = await import(길.api('_contract.js'));
const F = await import(길.api('feed.js'));
const 번 = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const 계 = (n, o = {}) => ({ id: 번(n), created_at: '2020-01-01T00:00:00Z', form: 'sale', title: `물건${n}`, status: 'sealed', prev_id: null, ci: null, cd: '2020-01-01', bd: '', ex: '', track: {}, ...o });

/* ── 기간 ── */
ok(C.파기년.계약 === 5 && C.파기년.의뢰 === 3, '보관 기간 - 계약 5년 · 의뢰만 3년');
ok(C.년더하기('2020-11-29', 5) === '2025-11-29' && C.년더하기('2020-02-29', 5) === '2025-02-28', '해 더하기 - 2월 29일은 28일로');
ok(C.끝난날(계(1, { bd: '2020-11-29' })) === '2020-11-29' && C.끝난날(계(1, { bd: '2020-11-29', track: { balanceDate: '2020-12-10' } })) === '2020-12-10',
   '매매는 잔금일 - 일정에서 바꾼 잔금일이 먼저');
ok(C.끝난날(계(1, { form: 'home-lease', bd: '2020-03-01', ex: '2022-02-28' })) === '2020-03-01' && C.끝난날(계(1, { form: 'shop-lease', ex: '2024-01-01', bd: '', cd: '2020-02-01' })) === '2020-02-01',
   '임대차도 잔금일부터(만기일로 세지 않는다, 12-08) - 잔금일이 비었으면 계약일');
ok(C.끝난날(계(1, { cd: '2019-05-05' })) === '2019-05-05' && C.끝난날(계(1, { cd: '' })) === '2020-01-01', '날짜가 비었으면 계약일 → 만든 날');

/* ── 기간이 지난 건만 ── */
const 매매 = 계(1, { bd: '2020-11-29' });
ok(!C.파기묶음([매매], '2025-11-29').length && C.파기묶음([매매], '2025-11-30').length === 1, '5년이 꽉 찬 다음 날부터 띄운다');
const g1 = C.파기묶음([매매], '2026-11-30')[0];
ok(g1.kind === 'contract' && g1.id === 매매.id && g1.끝 === '2020-11-29' && g1.기한 === '2025-11-29' && !g1.lease && g1.sealed === 1, '매매 한 건 - 잔금일 · 기한 · 확정본 수');

/* 갱신하면 새 잔금일 - 앞 계약 · 갱신계약이 한 건 */
const 앞 = 계(2, { form: 'home-lease', bd: '2019-07-01', ex: '2021-06-30' });
const 갱신 = 계(3, { form: 'home-lease', bd: '2023-06-30', ex: '2025-06-30', prev_id: 앞.id, created_at: '2021-05-01T00:00:00Z' });
ok(!C.파기묶음([앞, 갱신], '2026-11-30').length, '갱신계약이 있으면 새 잔금일(2023-06-30)부터 센다 - 앞 계약만 기한이 지나도 띄우지 않는다');
const g2 = C.파기묶음([앞, 갱신], '2028-07-01')[0];
ok(g2 && g2.ids.length === 2 && g2.끝 === '2023-06-30' && g2.lease && g2.id === 갱신.id, '갱신 묶음은 한 줄 - 가장 나중 계약서 이름으로');

/* 고친 판 · 확인·설명서 · 작성 중 초안도 같은 건으로 묶어 함께 지운다 */
const 판1 = 계(4, { bd: '2019-01-10' }), 판2 = 계(5, { bd: '2019-01-20', prev_id: 판1.id, created_at: '2020-02-01T00:00:00Z' });
const 설명서 = 계(6, { form: 'explain-home', ci: 판2.id, cd: '2024-01-01' }), 초안 = 계(7, { status: 'draft', prev_id: 판2.id, bd: '', cd: '' , created_at: '2020-03-01T00:00:00Z' });
const g3 = C.파기묶음([판1, 판2, 설명서, 초안], '2026-11-30')[0];
ok(g3 && g3.ids.length === 4 && g3.n === 4 && g3.sealed === 3 && g3.끝 === '2020-03-01', '고친 판 · 확인·설명서 · 초안을 한 건으로 - 확인·설명서 날짜로는 세지 않는다');
ok(C.파기묶음([판1, 판2, 설명서, 초안, 계(8, { bd: '2026-01-01' })], '2026-11-30').length === 1, '다른 건(아직 기간 안)은 섞이지 않는다');
ok(C.파기묶음([계(9, { bd: '2015-01-01', track: { room: { n: 1 } } })], '2026-11-30')[0].room === true, '대화방이 있는 건은 그렇다고 알린다(대화 · 파일도 함께 지운다)');

/* ── 의뢰만 한 손님 (매물장부) ── */
const 물 = (n, o = {}) => ({ id: 번(100 + n), name: `물건${n}`, status: 'arch', created_at: '2023-11-01T03:00:00Z', closed_at: '2023-11-01T03:00:00Z', updated_at: '2023-11-01T03:00:00Z', pics: [], ...o });
const 메모 = { [번(101)]: { owner: '김' }, [번(102)]: { owner: '이' }, [번(103)]: { owner: '박' } };
const L = F.의뢰파기묶음([물(1), 물(2, { status: 'done' }), 물(3, { status: 'active' }), 물(4), 물(5, { pics: ['listing/a/b.jpg'] })], 메모, '2026-11-30');
ok(L.length === 2 && L.some(x => x.id === 번(101) && x.memo && !x.done && x.기한 === '2026-11-01') && L.some(x => x.id === 번(105) && x.pics === 1 && !x.memo),
   '의뢰만 - 접수일(장부에 올린 날)부터 3년 · 지울 것(의뢰인 정보 · 사진)이 있을 때만');
ok(!L.some(x => x.id === 번(102)) && !L.some(x => x.id === 번(103)) && !L.some(x => x.id === 번(104)), '거래완료는 5년 · 목록에 있는 물건은 세지 않음 · 지울 것이 없으면 띄우지 않음');
ok(F.의뢰파기묶음([물(2, { status: 'done', closed_at: '2021-11-01T03:00:00Z' })], 메모, '2026-11-30').length === 1, '거래완료 물건은 5년이 지나면 띄운다');
ok(!F.의뢰파기묶음([물(1, { created_at: '2023-11-30T16:00:00Z' })], 메모, '2026-11-30').length, '접수일은 한국 날짜로 센다(UTC 16시 = 다음 날)');
ok(F.의뢰파기묶음([물(2, { status: 'done', created_at: '2015-01-01T00:00:00Z', closed_at: '2023-01-01T00:00:00Z' })], 메모, '2026-11-30').length === 0,
   '의뢰가 계약으로 이어진 거래완료 물건은 접수일이 아니라 거래완료일부터 5년');

/* ── 저절로 지우지 않는다 · 대표만 · 서버가 다시 센다 ── */
const 계약원본 = fs.readFileSync(new URL(길.api('_contract.js')), 'utf8'), 피드원본 = fs.readFileSync(new URL(길.api('feed.js')), 'utf8');
ok((계약원본.match(/계약파기\(/g) || []).length === 1 && !/파기할계약|계약파기/.test(계약원본.slice(계약원본.indexOf('export async function reportDueCron'), 계약원본.indexOf('export async function reportDueCron') + 12000)),
   '예약 실행(매일 아침)은 파기를 부르지 않는다 - 사람이 누를 때만');
ok(F.대표만('purge') && F.대표만('purge-due') && /if \(agent\.staff\) return res\.status\(403\)\.json\(\{ error: '파기는 대표만/.test(피드원본), '파기는 대표만 - 직원은 서버가 막는다');
ok(/const g = 파기묶음\(x\.rows, 오늘\)\.find\(v => v\.ids\.includes\(id\)\)/.test(계약원본) && /의뢰파기묶음\(물\.rows, 물건메모들\(설\.settings\.lmemo\), 오늘\)\.find\(v => v\.id === id\)/.test(피드원본),
   '서버가 기간을 다시 센다 - 화면이 보낸 번호만 믿고 지우지 않는다');
ok(/trash: 오늘/.test(계약원본.slice(계약원본.indexOf('export async function 계약파기'))) && /bk_contract_msg/.test(계약원본.slice(계약원본.indexOf('export async function 계약파기'))) && /보관경로\(agent\.id, c\.id\)/.test(계약원본),
   '확정본은 휴지통 표시 뒤 지우고(0045 잠금) · 대화방 말 · 보관본도 함께');
ok(!/보관 고객|남기고 파기/.test(js), "'남기고 파기 → 보관 고객' 선택지는 없다");

/* ── 화면 ── */
ok(js.includes('${dz파기관리()}') && js.includes('const PRG = { rows: null') && js.includes("case 'purge-run': prgRun(v)") && js.includes("what:'purge-due'") && js.includes("what:'purge', kind, id"), '대시보드 파기 관리 카드 · [모두 파기]');
ok(/function dz파기관리\(\)\{\s*if\(직원\(\) \|\| !세션있음\(\)\) return '';/.test(js), '직원에게는 카드가 보이지 않는다');
ok(/확인창\(`‘\$\{x\.title \|\| '이 건'\}’ 자료를 모두 파기할까요\?`[^)]*\{ 예:'모두 파기', 위험:true \}\)/.test(js), '누르면 무엇이 지워지는지 묻고 나서 지운다');

/* ── 12-03 코드리뷰 ── */
ok(js.includes("llandArea: +L.landArea ? String(L.landArea) : 토지냐(L) && +L.area ? String(L.area) : ''"), '0048 전 토지 물건을 고칠 때 토지면적을 옛 면적으로 채운다 - 저장 때 면적이 0 이 되지 않게');
{ const 피 = fs.readFileSync(new URL(길.api('feed.js')), 'utf8'), 계약 = fs.readFileSync(new URL(길.api('_contract.js')), 'utf8');
  ok(피.includes("body: JSON.stringify({ status: 'closed', closed_at: new Date().toISOString() })"), '물건을 내리면 내린 날을 남긴다 - 거래완료 물건 파기 기한의 기준');
  ok((계약.match(/await 되돌리기\(\)/g) || []).length === 3, '파기 중 지우기가 실패하면 확정본 휴지통 표시를 되돌린다(세 갈래 모두)'); }
ok(F.의뢰파기묶음([{ id: '10000000-0000-4000-8000-000000000001', status: 'closed', created_at: '2020-01-01T00:00:00Z', closed_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', pics: [] }], { '10000000-0000-4000-8000-000000000001': { m: 1 } }, '2027-01-01').length === 1,
   '의뢰만 한 물건의 기한은 접수일(created_at)부터 - 내린 날로 세지 않는다 (12-08 파트너 Q2)');
ok(/select=id,name,status,created_at,closed_at/.test(피드원본), '의뢰 목록을 읽을 때 접수일(created_at)도 읽는다');

console.log(`${ran - fail} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
