/* 공공데이터 더 붙이기 (2026-12-24) - 동네 시세 · 지번 전월세 · 공시가격 · 사업자 상태 · 아파트 단지 · 공휴일 */
import * as 길 from './길.mjs';
let ran = 0, fail = 0;
const ok = (c, m) => { ran++; console.log((c ? '  OK  ' : '  X   ') + m); if(!c) fail++; };
const js = 길.js(), R = await import(길.api('_rt.js')), O = await import(길.api('_open.js')), B = await import(길.api('_bld.js'));
const 답 = (b, s = 200) => new Response(typeof b === 'string' ? b : JSON.stringify(b), { status: s });
const 포털 = (item, total) => 답({ response: { header: { resultCode: '000' }, body: { items: { item }, totalCount: total ?? (Array.isArray(item) ? item.length : 1) } } });
const 막힘 = async () => 답('<returnAuthMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</returnAuthMsg>');
const 지금 = Date.parse('2026-12-24T10:00:00+09:00');
const 세 = o => ({ umdNm: '망월동', jibun: '220', excluUseAr: 84.9, deposit: '50,000', monthlyRent: 0, dealYear: 2026, dealMonth: 12, dealDay: 3, floor: 5, contractType: '신규', ...o });

/* ── 동네 시세 ── */
{
  const 물음 = [];
  const f = async u => { 물음.push(String(u)); return /DEAL_YMD=202612/.test(u) ? 포털([세(), 세({ deposit: '40,000' }), 세({ deposit: '60,000' }), 세({ deposit: '10,000', contractType: '갱신' }), 세({ umdNm: '덕풍동', deposit: '1,000' }), 세({ deposit: '3,000', monthlyRent: '150' }), 세({ excluUseAr: 59, deposit: '30,000' })]) : 포털([], 0); };
  const o = await R.동네시세({ dong: '미사1동', deal: '전세', type: 'apt', band: '2' }, 'K', f, 지금);
  ok(o.ok && o.n === 3 && o.mid === 5e8 && o.lo === 4e8 && o.hi === 6e8 && !o.rent, `전세 - 그 동 · 그 넓이 · 새 계약만 센다 (${o.n}건)`);
  ok(/망월동 · 풍산동/.test(o.where) && !/220|미사강변/.test(JSON.stringify(o)), '어느 법정동을 셌는지 밝히고 지번 · 건물은 싣지 않는다');
  ok(물음.length === 3 && 물음.every(u => /RTMSDataSvcAptRent\/getRTMSDataSvcAptRent/.test(u) && /LAWD_CD=41450/.test(u)), '석 달치만 묻는다');
  const w = await R.동네시세({ dong: '하남 어디든', deal: '월세', type: 'apt', band: '' }, 'K', f, 지금);
  ok(w.n === 1 && w.mid === 3e7 && w.rent === 15e5, '월세는 월세가 있는 거래만 · 보증금과 월세를 따로');
  ok((await R.동네시세({ dong: '서울 전체', deal: '전세', type: 'apt' }, 'K', f)).bad && (await R.동네시세({ dong: '강남구', deal: '매매', type: 'sh' }, 'K', f)).bad && (await R.동네시세({ dong: 'constructor', deal: '전세', type: 'apt' }, 'K', f)).bad, '셀 수 없는 지역 · 유형은 돌려보낸다');
  ok(R.시세곳('성남시').codes.length === 3 && R.시세곳('강남구').codes[0] === 11680 && R.시세곳('미사역 상권').dongs[0] === '망월동', '구가 있는 시는 구를 모두 센다');
  let e = null; try { await R.동네시세({ dong: '강남구', deal: '전세', type: 'apt' }, 'K', 막힘); } catch (x) { e = x; }
  ok(e instanceof R.실거래오류 && /전월세 실거래가’ 활용신청/.test(e.message), '활용신청 전이면 오류 - 거래 없음으로 답하지 않는다');
  let 쪽 = 0; const 많음 = async u => { if (!/DEAL_YMD=202612/.test(u)) return 포털([], 0); 쪽++; return 포털(Array.from({ length: 쪽 === 1 ? 1000 : 200 }, () => 세()), 1200); };
  const m = await R.동네시세({ dong: '강남구', deal: '전세', type: 'apt' }, 'K', 많음, 지금);
  ok(m.n === 1200 && m.s.length <= 400, `한 달 1,000건이 넘으면 이어 받는다 (${m.n}건)`);
}
/* 지역 이름이 화면과 서버에서 어긋나지 않는다 */
{
  const i = js.indexOf('const SEOUL_GU = ['), j = js.indexOf('const HANAM_ZONE');
  const 이름 = [...js.slice(i, js.indexOf('const HANAM_ZONE = [') + 1200).matchAll(/\{t:'([^']+)',lat/g)].map(x => x[1]);
  ok(j > i && 이름.length > 65 && 이름.every(R.시세곳), `화면에서 고르는 시 · 구 · 동은 모두 시세를 셀 수 있다 (${이름.length}곳)`);
}
/* ── 지번 ── */
{
  const 매 = o => ({ umdNm: '망월동', jibun: '220', aptNm: '가', excluUseAr: 84.9, dealAmount: '95,000', dealYear: 2026, dealMonth: 12, dealDay: 3, ...o });
  const f = async u => /202612/.test(u) ? 포털([매(), 매({ umdNm: '덕풍동', dealAmount: '10,000', dealDay: 9 })]) : 포털([], 0);
  const q = { admCd: '4145010600', bun: '220', use: '아파트', months: 3 };
  ok((await R.실거래가({ ...q, jibun: '경기도 하남시 망월동 220' }, 'K', f, 지금)).rows.length === 1 && (await R.실거래가({ ...q, road: '경기도 하남시 미사대로 1 (망월동, 가아파트)' }, 'K', f, 지금)).대표 === 95e7, '다른 동의 같은 지번 거래를 섞지 않는다');
  const x = await R.실거래가(q, 'K', f, 지금); ok(!x.rows.length && /가르지 못/.test(x.note), '동 이름을 모르는데 두 동이 섞이면 고르지 않는다');
  const L = await R.전월세지번({ ...q, jibun: '망월동 220', area: 84.9 }, 'K', async u => /202612/.test(u) ? 포털([세({ contractType: '갱신' }), 세({ jibun: '221' }), 세({ umdNm: '덕풍동' }), 세({ excluUseAr: 59 })]) : 포털([], 0), 지금);
  ok(L.rows.length === 1 && L.rows[0].보증금 === 5e8 && L.rows[0].갱신 && L.같은넓이, '지번 전월세 - 같은 넓이, 갱신은 갱신이라고 적는다');
}
/* ── 공시가격 ── */
{
  const 집 = [{ dongNm: '101', hoNm: '1203', pblntfPc: '412000000', prvuseAr: '84.9', stdrYear: '2026' }, { dongNm: '102', hoNm: '1203', pblntfPc: '1', stdrYear: '2026' }];
  const f = async u => 답(/Apart/.test(u) ? { apartHousingPrices: { field: 집, totalCount: '2' } } : { indvdHousingPrices: { field: [], totalCount: '0' } });
  const pnu = '4145010600102200000';
  const o = await O.공시원자료(pnu, '101', '1203', 'K', f, 지금);
  ok(o.price === 412000000 && o.year === '2026', '동 · 호가 맞는 한 집의 공시가격');
  ok((await O.공시원자료(pnu, '', '1203', 'K', f, 지금)).need === 'dong' && (await O.공시원자료(pnu, '', '', 'K', f, 지금)).need === 'ho' && (await O.공시원자료(pnu, '101', '9', 'K', f, 지금)).need === 'match', '한 집으로 좁혀지지 않으면 값을 고르지 않는다');
  const 해 = []; const 작년 = async u => { 해.push(/stdrYear=(\d+)/.exec(u)[1]); return 답(/Indvd/.test(u) && /2025/.test(u) ? { indvdHousingPrices: { field: { housePc: '300000000', stdrYear: '2025' }, totalCount: '1' } } : { x: { totalCount: '0' } }); };
  ok((await O.공시원자료(pnu, '', '', 'K', 작년, 지금)).price === 3e8 && 해.includes('2026'), '올해 값이 없으면 지난해 · 단독주택도');
  ok(!!(await O.공시원자료(pnu, '1', '1', 'K', async () => 답({ response: { status: 'ERROR' } }), 지금)).error, '열쇠 오류를 공시가격 없음으로 말하지 않는다');
  process.env.BK_SECRET_KEY = 'x'.repeat(40); let 보냄 = null;
  await B.공시가격({ admCd: '4145010600', bun: '220', unit: '미사대로 1 101동 1203호' }, 'K', async (u, q) => { 보냄 = { u, ...q, b: JSON.parse(q.body) }; return 답({ none: true }); }, true);
  ok(보냄.b.what === 'gong' && 보냄.b.dong === '101' && 보냄.b.ho === '1203' && 보냄.headers['x-bk-land'] === B.토지열쇠(), '운영에서는 열쇠를 붙여 서울 함수로');
}
/* ── 사업자 ── */
{
  const f = d => async () => 답({ data: [d] });
  ok((await O.사업자상태('123-45-67890', 'K', f({ b_stt_cd: '01', b_stt: '계속사업자' }))).state === 'on', '계속사업자');
  const c = await O.사업자상태('1234567890', 'K', f({ b_stt_cd: '03', b_stt: '폐업자', end_dt: '20260301' })); ok(c.state === 'closed' && c.end === '2026-03-01', '폐업자와 폐업일');
  ok((await O.사업자상태('1234567890', 'K', f({ b_stt_cd: '', tax_type: '국세청에 등록되지 않은 사업자등록번호입니다.' }))).state === 'none', '등록되지 않은 번호');
  ok(/활용신청/.test((await O.사업자상태('1234567890', 'K', async () => 답('Unauthorized', 401))).error) && !!(await O.사업자상태('12', 'K')).error, '못 물었으면 오류 - 정상으로 보이지 않는다');
}
/* ── 단지 ── */
{
  const f = 새 => async u => { u = String(u);
    if (/V5|4\/get.*List4/.test(u) && !새) return 답('NO_OPENAPI_SERVICE_ERROR', 400);
    if (/AptList/.test(u)) return 답({ response: { header: { resultCode: '00' }, body: { items: [{ kaptCode: 'A1', kaptName: '미사강변자이' }, { kaptCode: 'A2', kaptName: '미사푸르지오1차' }, { kaptCode: 'A3', kaptName: '미사푸르지오2차' }] } } });
    return 답({ response: { header: { resultCode: '00' }, body: { item: /Bass/.test(u) ? { kaptdaCnt: 1222, kaptDongCnt: 12, codeHeatNm: '지역난방' } : { kaptdPcnt: 22, kaptdPcntu: 1500, subwayLine: '5호선', subwayStation: '미사역', kaptdWtimesub: '5분이내' } } } }); };
  const o = await O.단지정보({ admCd: '4145010600' }, '미사강변자이아파트', 'K', f(true));
  ok(o.units === 1222 && /1,222세대 12개 동 · 지역난방 · 주차 1,522대\(세대당 1\.2대\) · 5호선 미사역/.test(O.단지글(o)), O.단지글(o));
  ok((await O.단지정보({ admCd: '4145010600' }, '미사강변자이', 'K', f(false))).units === 1222, '포털이 앞 판만 주면 앞 판으로');
  ok(await O.단지정보({ admCd: '4145010600' }, '미사푸르지오', 'K', f(true)) === null, '비슷한 이름이 둘이면 고르지 않는다');
}
/* ── 공휴일 ── */
{
  const 표 = new Set(['2026-12-25']), 막 = await O.공휴일더하기(표, 'K', 막힘, 지금); ok(!막.ok && 표.size === 1, '못 받으면 적어 둔 표 그대로');
  const f = async u => /solYear=2027/.test(u) ? 포털([{ locdate: 20270405, isHoliday: 'Y' }, { locdate: 20270406, isHoliday: 'N' }]) : 포털({ locdate: 20261225, isHoliday: 'Y' });
  await O.공휴일더하기(표, 'K', f, 지금); ok([...표].join() === '2026-12-25,2027-04-05', '새 임시공휴일만 더한다 - 쉬지 않는 날은 빼고, 있던 날은 지우지 않는다');
}
/* ── 창구 ── */
{
  const { default: 창구 } = await import(길.api('agent-verify.js'));
  const 부르기 = async r => { const o = { h: {}, setHeader(k, v){ this.h[k] = v; }, status(c){ this.code = c; return this; }, json(b){ this.body = b; return this; } }; await 창구({ headers: {}, socket: {}, query: {}, ...r }, o); return o; };
  delete process.env.DATA_GO_KEY;
  const m = await 부르기({ method: 'GET', query: { what: 'market', dong: '강남구', deal: '전세', type: 'apt' } });
  ok(m.body.ok === false && m.h['Cache-Control'] === 'no-store' && (await 부르기({ method: 'GET' })).code === 405, '못 받은 시세는 기억시키지 않는다 · 다른 GET 은 받지 않는다');
  ok((await 부르기({ method: 'POST', body: { what: 'gong', pnu: '4145010600102200000' } })).code === 403, '공시가격 창구는 서버 열쇠가 있어야');
}
/* ── 화면 ── */
{
  const i = js.indexOf('const 시세안 ='), 끝 = js.indexOf('/* 머리 { places');
  const F = new Function('won', js.slice(i, 끝) + 'return { 시세안, 시세예산글 };')(String), D = { deal: '월세', s: [[1000, 50], [2000, 80], [3000, 60], [9000, 10]] };
  ok(F.시세안(D, 3e7, 6e5) === 50 && F.시세안({ deal: '전세', s: [[10000, 0], [30000, 0]] }, 2e8, 0) === 50, '예산 안에 드는 비율 - 월세는 보증금과 월세를 함께');
  ok(/거의 없었/.test(F.시세예산글({ deal: '전세', s: [[50000, 0]] }, 1e7, 0)) && /월세를 적으면/.test(F.시세예산글(D, 3e7, 0)), '예산이 시세에 못 미치면 알리고, 월세가 비면 비율을 말하지 않는다');
}
/* ── 코드리뷰에서 고친 것 (26.12.24.4) ── */
{
  let 번 = 0; const f = async u => { 번++; return /202612/.test(u) ? 포털([세()]) : 포털([], 0); };
  await Promise.all([R.동네시세({ dong: '미사1동', deal: '전세', type: 'apt' }, 'K', f, 지금), R.동네시세({ dong: '신장동', deal: '전세', type: 'apt', band: '2' }, 'K', f, 지금)]);
  const o = await R.동네시세({ dong: '미사2동', deal: '월세', type: 'apt', band: '1' }, 'K', f, 지금);
  ok(번 === 3 && o.ok, `같은 시의 같은 달은 동 · 면적 · 거래를 바꿔도 한 번만 받는다 (${번}번)`);
  let 셈 = 0, e = null; try { await R.동네시세({ dong: '강남구', deal: '전세', type: 'apt' }, 'K', f, 지금, () => ++셈 > 2); } catch (x) { e = x; }
  ok(e instanceof R.실거래오류 && 번 === 5, '손님 시세가 쓸 포털 호출 수를 넘으면 더 부르지 않는다');
  let 실패 = true, 몇 = 0; const g = async () => { 몇++; return 실패 ? 막힘() : 포털([], 0); }, q = { dong: '강남구', deal: '전세', type: 'apt' };
  await R.동네시세(q, 'K', g, 지금).catch(() => 0); 실패 = false; const 앞 = 몇;
  ok((await R.동네시세(q, 'K', g, 지금)).ok && 몇 === 앞 + 3, '실패한 답은 기억하지 않는다');
}
{
  let 번 = 0; const f = async () => { 번++; return 포털([], 0); }, q = { admCd: '4145010600', bun: '220', jibun: '망월동 220' };
  const a = await R.전월세지번({ ...q, use: '단독주택(다가구주택)' }, 'K', f, 지금), 뒤 = 번, c = await R.전월세지번({ ...q, use: '다세대주택' }, 'K', f, 지금);
  ok(!뒤 && /공개되지 않아/.test(a.note) && 번 === 6 && /신고가 없습니다/.test(c.note), '다가구는 찾지 못한다고 말하고, 다세대는 찾아본 뒤 없다고 말한다');
}
{
  const f = 주소 => async u => /AptList/.test(u) ? 포털([{ kaptCode: 'A1', kaptName: '하남풍산아이파크5단지' }]) : 포털({ kaptAddr: 주소, kaptdaCnt: 900, codeHeatNm: '지역난방' }), b = { admCd: '4145010700', bun: '100', ji: '2' };
  ok(await O.단지정보(b, '풍산아이파크', 'K', f('경기도 하남시 풍산동 700 하남풍산아이파크5단지')) === null, '이름 일부만 같고 지번이 다르면 옆 단지 정보를 쓰지 않는다');
  ok((await O.단지정보(b, '풍산아이파크', 'K', f('경기도 하남시 풍산동 100-2 하남풍산아이파크'))).units === 900 && (await O.단지정보(b, '하남풍산아이파크5단지아파트', 'K', f(''))).units === 900, '지번까지 같거나 이름이 같으면 쓴다');
}
{
  const 부르기 = async (unit, 답함 = () => 답({ none: true })) => { const 온 = []; await B.공시가격({ admCd: '4145010800', bun: '424', unit }, 'K', async (u, q) => { 온.push({ u: String(u), ...JSON.parse(q.body) }); return 답함(String(u)); }, true); return 온; };
  const 꼴 = async s => { const [x] = await 부르기(s); return x.dong + '/' + x.ho; };
  const 본 = [await 꼴('경기도 하남시 선동 424 1203호'), await 꼴('미사강변동로 1 경기도 하남시 선동 424-1 101동 1203호'), await 꼴('하남시 신장동 523번지 가동 302호'), await 꼴('가동 302호'), await 꼴('서울 양천구 목동 산 12 3층 301호')];
  ok(본.join() === '/1203,101/1203,가/302,가/302,/301', '한 글자 동네 이름은 건물 동이 아니다 (' + 본.join(' · ') + ')');
  const 이름 = [await 꼴('경기도 하남시 선동 424 호반베르디움 1203호'), await 꼴('하남시 선동 424 동원빌라 302호'), await 꼴('하남시 선동 424-1 동원빌라 가동 302호'), await 꼴('선동 424 호반써밋 101동 1203호')];
  ok(이름.join() === '/1203,/302,가/302,101/1203', '지번 뒤 건물 이름이 호 · 동으로 시작해도 동네 이름을 건물 동으로 읽지 않는다 (' + 이름.join(' · ') + ')');
  process.env.VERCEL_ENV = 'preview'; process.env.VERCEL_URL = 'x.vercel.app';
  const 온 = await 부르기('1호'), 막 = await 부르기('1호', u => /x\.vercel/.test(u) ? 답({}, 401) : 답({ none: true })); delete process.env.VERCEL_ENV; delete process.env.VERCEL_URL;
  ok(온.length === 1 && /x\.vercel\.app/.test(온[0].u) && 막.length === 2 && /beaverknock\.co\.kr/.test(막[1].u), '시험 사이트는 제 함수를 먼저 부르고, 막히면 운영으로');
}
ok(/const 시 = 사무소중심\(p\.dong\)/.test(js), '받은 제안 시세는 시 · 도까지 맞을 때만');
{ /* 포털이 바꾼 주소 (26.12.26) */
  const 온 = [], f = async u => { 온.push(String(u)); return /AptList/.test(u) ? 포털([{ kaptCode: 'A1', kaptName: '가나다마을' }]) : /AptBasis/.test(u) ? 포털({ kaptdaCnt: 10 }) : 포털([], 0); };
  await R.동네시세({ dong: '하남시', deal: '매매', type: 'rh' }, 'K', f, 지금); await O.단지정보({ admCd: '4145010700' }, '가나다마을', 'K', f);
  ok(온.some(u => /RTMSDataSvcRHTrade2\/getRTMSDataSvcRHTrade2\?/.test(u)) && 온.some(u => /AptBasisInfoServiceV6\/getAphusBassInfoV6/.test(u)) && 온.some(u => /AptBasisInfoServiceV6\/getAphusDtlInfoV6/.test(u)), '연립 매매 · 단지 기본정보는 포털의 새 주소로 부른다');
}
console.log(`${ran - fail} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
