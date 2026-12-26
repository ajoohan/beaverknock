/* ── 실거래가 (2026-11-23) ── 국토교통부 실거래가 공개(공공데이터포털) - 아파트 · 연립다세대 · 오피스텔 매매.
 * 키는 DATA_GO_KEY(건축물대장과 같은 포털 키). 포털에서 서비스마다 '활용신청'을 해야 열린다 - 안 했으면 알린다.
 *   아파트 매매 실거래가 상세 자료(15126469) · 연립다세대 매매(15126467) · 오피스텔 매매(15126464)
 * 전월세 (2026-12-24) - 아파트(15126474) · 연립다세대(15126473) · 오피스텔(15126475) · 단독다가구(15126472). 갱신 계약은 시세보다 낮아 빼고 센다
 * 같은 시군구 · 같은 동 · 같은 지번의 최근 거래만 고른다(해제된 거래는 뺀다). 금액은 원으로.
 * 전세 안전 점검의 '시세'와 매물장부 가격 참고에 쓴다. 계약서에 저절로 넣지는 않는다 - 중개사가 보고 고른다. */
const 바탕 = {
  apt:  ['https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade', 'aptNm'],
  rh:   ['https://apis.data.go.kr/1613000/RTMSDataSvcRHTrade2/getRTMSDataSvcRHTrade2', 'mhouseNm'],
  offi: ['https://apis.data.go.kr/1613000/RTMSDataSvcOffiTrade/getRTMSDataSvcOffiTrade', 'offiNm'],
};
const 전세바탕 = Object.fromEntries([['apt', 'AptRent', 'aptNm'], ['rh', 'RHRent', 'mhouseNm'], ['offi', 'OffiRent', 'offiNm'], ['sh', 'SHRent', '']]
  .map(([k, s, 이름]) => [k, [`https://apis.data.go.kr/1613000/RTMSDataSvc${s}/getRTMSDataSvc${s}`, 이름]]));
export const 종류이름 = { apt: '아파트', rh: '연립 · 다세대', offi: '오피스텔', sh: '단독 · 다가구' };
const 글 = v => String(v ?? '').trim();
const 수 = v => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return isFinite(n) ? n : 0; };
export class 실거래오류 extends Error {}

/* 건물 용도로 어느 자료를 볼지 - 모르면 아파트부터 */
export function 고를종류(용도 = '') {
  const u = 글(용도);
  if (/오피스텔/.test(u)) return ['offi'];
  if (/연립|다세대|빌라/.test(u)) return ['rh'];
  if (/아파트/.test(u)) return ['apt'];
  return ['apt', 'rh'];
}
/* 지번 - '220' · '220-1' · '산 12' */
export const 지번글 = (bun, ji) => { const b = parseInt(글(bun), 10) || 0, j = parseInt(글(ji), 10) || 0; return b ? (j ? `${b}-${j}` : String(b)) : ''; };
/* 지난 n달(이번 달 포함) - YYYYMM */
export function 달들(n, 지금 = Date.now()) {
  const t = new Date(지금 + 9 * 3600e3), out = [];
  for (let i = 0; i < n; i++) { const d = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - i, 1)); out.push(`${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`); }
  return out;
}

/* 받은 달은 6시간 기억한다 (2026-12-24 코드리뷰) - 손님이 동 · 면적을 바꿀 때마다 같은 자료를 다시 받아, 파트너와 함께 쓰는 포털 하루 한도를 썼다.
   함께 온 같은 물음은 한 번만 묻고, 실패는 기억하지 않는다. 쓰는 칸만 남긴다 */
const 달기억 = new WeakMap(), 기억시간 = 6 * 3600e3, 기억최대 = 240;
const 쓰는칸 = ['umdNm', 'umdCd', 'jibun', 'excluUseAr', 'totalFloorAr', 'deposit', 'monthlyRent', 'dealAmount', 'dealYear', 'dealMonth', 'dealDay', 'floor', 'contractType', 'cdealType', 'aptNm', 'mhouseNm', 'offiNm'];
function 한달(종류, 시군구, 달, 키, fetchFn, 전월세 = false, 막나 = null) {
  if (!달기억.has(fetchFn)) 달기억.set(fetchFn, new Map());
  const 방 = 달기억.get(fetchFn), k = [종류, 시군구, 달, 전월세 ? 1 : 0].join('|'), 앞 = 방.get(k);
  if (앞 && Date.now() - 앞.at < 기억시간) return 앞.p;
  const p = 한달받기(종류, 시군구, 달, 키, fetchFn, 전월세, 막나).then(rows => rows.map(x => { const o = {}; for (const c of 쓰는칸) if (x[c] != null && x[c] !== '') o[c] = x[c]; return o; }));
  방.delete(k); 방.set(k, { at: Date.now(), p });
  while (방.size > 기억최대) 방.delete(방.keys().next().value);
  p.catch(() => { if (방.get(k) && 방.get(k).p === p) 방.delete(k); });
  return p;
}
/* 한 달에 1,000건이 넘는 구가 있다 - 끝까지(최대 5쪽) 이어 받는다. 막나() 는 포털을 부르기 직전마다 센다 */
async function 한달받기(종류, 시군구, 달, 키, fetchFn, 전월세, 막나) {
  const out = [];
  for (let 쪽 = 1; 쪽 <= 5; 쪽++) {
    if (막나 && 막나()) throw new 실거래오류('시세 조회가 많습니다 - 잠시 뒤 다시 봐 주세요');
    const { rows, total } = await 한쪽(종류, 시군구, 달, 키, fetchFn, 전월세, 쪽);
    out.push(...rows);
    if (rows.length < 1000 || out.length >= total) break;
  }
  return out;
}
async function 한쪽(종류, 시군구, 달, 키, fetchFn, 전월세, 쪽) {
  const [주소] = (전월세 ? 전세바탕 : 바탕)[종류];
  const p = new URLSearchParams({ serviceKey: /%[0-9A-F]{2}/i.test(키) ? decodeURIComponent(키) : 키, LAWD_CD: 시군구, DEAL_YMD: 달, numOfRows: '1000', pageNo: String(쪽), _type: 'json' });
  let r, t;
  try { r = await fetchFn(`${주소}?${p}`, { signal: AbortSignal.timeout(7000) }); t = await r.text(); }
  catch { throw new 실거래오류('실거래가 조회가 지연되고 있습니다 - 잠시 뒤 다시 해 주세요'); }
  let j = null; try { j = JSON.parse(t); } catch { j = null; }
  const h = j && j.response && j.response.header;
  if (h && /^0+$/.test(String(h.resultCode))) { const it = (((j.response.body || {}).items) || {}).item; return { rows: Array.isArray(it) ? it : it ? [it] : [], total: +(j.response.body || {}).totalCount || 0 }; }
  if (/SERVICE_KEY_IS_NOT_REGISTERED|SERVICE ACCESS DENIED|UNREGISTERED|NOT_REGISTERED|Unauthorized|Forbidden/i.test(t) || (r && (r.status === 401 || r.status === 403)))
    throw new 실거래오류(`실거래가 자동 조회가 아직 열리지 않았습니다 - 공공데이터포털에서 ‘${종류이름[종류]} ${전월세 ? '전월세' : '매매'} 실거래가’ 활용신청이 필요합니다`, { cause: 'need' });
  throw new 실거래오류((h && h.resultMsg) || '실거래가를 불러오지 못했습니다');
}

/* 답에는 동 코드가 없고 이름(umdNm)만 온다 - 이름을 견주지 않으면 같은 시의 다른 동 같은 지번이 섞인다(2026-12-24).
   동 이름은 지번 주소에서, 없으면 도로명 주소 괄호에서. 둘 다 없으면 찾은 거래가 한 동뿐일 때만 쓴다 */
const 읍면동 = /^[가-힣]+[0-9]*[가-힣]*(동|리|가)$/;
export const 동이름 = b => { const t = `${글(b.jibun)} ${(/\(([^)]*)\)/.exec(글(b.road)) || [])[1] || ''}`.split(/[\s,]+/); return t.find(x => 읍면동.test(x) && !/^\d/.test(x)) || ''; };
const 동맞춤 = (이름, 동) => x => { if (글(x.umdCd)) return 글(x.umdCd) === 동; return !이름 || !글(x.umdNm) || 글(x.umdNm).split(/\s+/).pop() === 이름; };
const 섞임 = (이름, rows) => !이름 && new Set(rows.map(x => 글(x.umdNm)).filter(Boolean)).size > 1;
const 거래날 = x => `${글(x.dealYear)}-${글(x.dealMonth).padStart(2, '0')}-${글(x.dealDay).padStart(2, '0')}`;
const 넓이값 = x => 수(x.excluUseAr) || 수(x.totalFloorAr);

/* 이 지번의 최근 전월세 (2026-12-24) - 계약서 전세 점검에서 매매 옆에 함께 본다 */
export async function 전월세지번(b, 키 = process.env.DATA_GO_KEY, fetchFn = fetch, 지금 = Date.now()) {
  const admCd = 글(b.admCd), 지번 = 지번글(b.bun, b.ji);
  if (!키 || !/^\d{10}$/.test(admCd) || !지번) return { rows: [] };
  /* 단독 · 다가구 전월세는 지번 없이 공개된다 - 찾지 않은 것을 '신고 없음' 으로 말하지 않는다 (2026-12-24 코드리뷰) */
  if (/단독|다가구|다중/.test(글(b.use)) && !/아파트|연립|다세대|오피스텔/.test(글(b.use))) return { rows: [], note: '단독 · 다가구는 지번별 전월세가 공개되지 않아 여기서 찾을 수 없습니다 - 먼저 든 보증금은 확정일자 부여현황 · 전입세대 확인서로 확인하세요' };
  const 이름 = 동이름(b), 맞나 = 동맞춤(이름, admCd.slice(5)), 넓이 = 수(b.area);
  for (const 종류 of 고를종류(b.use)) {
    const 달목록 = 달들(6, 지금), 모두 = [];
    for (let i = 0; i < 달목록.length; i += 3) for (const rows of await Promise.all(달목록.slice(i, i + 3).map(m => 한달(종류, admCd.slice(0, 5), m, 키, fetchFn, true))))
      모두.push(...rows.filter(x => 맞나(x) && 글(x.jibun).replace(/\s/g, '') === 지번));
    if (!모두.length) continue;
    if (섞임(이름, 모두)) return { rows: [], note: '소재지에 동 이름이 없어 같은 지번의 다른 동과 가르지 못했습니다' };
    const rows = 모두.map(x => ({ 날: 거래날(x), 보증금: Math.round(수(x.deposit) * 1e4), 월세: Math.round(수(x.monthlyRent) * 1e4), 넓이: 넓이값(x), 층: 글(x.floor), 갱신: /갱신/.test(글(x.contractType)) }))
      .filter(x => x.보증금 || x.월세).sort((a, c) => (c.날 > a.날) - (c.날 < a.날));
    const 비슷 = 넓이 ? rows.filter(x => Math.abs(x.넓이 - 넓이) <= 3) : [];
    return { rows: (비슷.length ? 비슷 : rows).slice(0, 8), 같은넓이: 비슷.length > 0 };
  }
  return { rows: [], note: '최근 6개월 이 지번의 신고가 없습니다(아파트 · 연립 · 다세대 · 오피스텔만 찾습니다)' };
}

/* ── 동네 시세 (2026-12-24) ── 손님이 조건을 걸거나 제안을 볼 때. 최근 석 달 신고된 거래의 금액만 돌려준다 - 지번 · 건물 이름은 싣지 않는다.
   하남시는 손님이 고르는 행정동이 법정동과 달라, 그 행정동에 드는 법정동을 모아 본다(화면에 어느 동을 셌는지 적는다). 그 밖은 시 · 구 전체 */
const 구코드 = { 종로구: 11110, 중구: 11140, 용산구: 11170, 성동구: 11200, 광진구: 11215, 동대문구: 11230, 중랑구: 11260, 성북구: 11290, 강북구: 11305, 도봉구: 11320, 노원구: 11350, 은평구: 11380,
  서대문구: 11410, 마포구: 11440, 양천구: 11470, 강서구: 11500, 구로구: 11530, 금천구: 11545, 영등포구: 11560, 동작구: 11590, 관악구: 11620, 서초구: 11650, 강남구: 11680, 송파구: 11710, 강동구: 11740 };
const 시코드 = { 수원시: [41111, 41113, 41115, 41117], 성남시: [41131, 41133, 41135], 의정부시: [41150], 안양시: [41171, 41173], 부천시: [41192, 41194, 41196], 광명시: [41210], 평택시: [41220], 동두천시: [41250],
  안산시: [41271, 41273], 고양시: [41281, 41285, 41287], 과천시: [41290], 구리시: [41310], 남양주시: [41360], 오산시: [41370], 시흥시: [41390], 군포시: [41410], 의왕시: [41430], 하남시: [41450],
  용인시: [41461, 41463, 41465], 파주시: [41480], 이천시: [41500], 안성시: [41550], 김포시: [41570], 화성시: [41590, 41591, 41593, 41595, 41597], 광주시: [41610], 양주시: [41630], 포천시: [41650], 여주시: [41670],
  연천군: [41800], 가평군: [41820], 양평군: [41830] };
const 미사 = ['망월동', '풍산동', '선동', '미사동'];
const 하남동 = { 미사1동: 미사, 미사2동: 미사, 미사3동: 미사, 미사역: ['망월동'], 신장1동: ['신장동'], 신장2동: ['신장동'], 신장동: ['신장동'], 하남시청역: ['신장동', '덕풍동'], '스타필드 인근': ['신장동'],
  덕풍1동: ['덕풍동'], 덕풍2동: ['덕풍동'], 덕풍3동: ['덕풍동'], 덕풍동: ['덕풍동'], 천현동: ['천현동', '창우동'], 감일동: ['감일동', '감이동'], 감북동: ['감북동'], 초이동: ['초이동'], 위례동: ['학암동'], 춘궁동: ['춘궁동', '교산동'] };
export function 시세곳(v) {
  const n = 글(v).replace(/\s*상권$/, '');
  if (Object.hasOwn(하남동, n)) return { codes: [41450], dongs: 하남동[n], 이름: `하남시 ${하남동[n].join(' · ')}` };
  if (/^하남( |시| 어디든)*$/.test(n) || n === '하남 어디든') return { codes: 시코드.하남시, dongs: null, 이름: '하남시 전체' };
  if (Object.hasOwn(구코드, n)) return { codes: [구코드[n]], dongs: null, 이름: `서울 ${n}` };
  if (Object.hasOwn(시코드, n)) return { codes: 시코드[n], dongs: null, 이름: n };
  return null;
}
const 넓이칸 = [[0, 33], [33, 66], [66, 99], [99, 132], [132, 1e9]];
const 분위 = (a, q) => a.length ? a[Math.min(a.length - 1, Math.floor(a.length * q))] : 0;
export async function 동네시세(b, 키 = process.env.DATA_GO_KEY, fetchFn = fetch, 지금 = Date.now(), 막나 = null) {
  const 곳 = 시세곳(b.dong), 거래 = 글(b.deal), 종류 = 글(b.type), 칸 = /^[0-4]$/.test(글(b.band)) ? 넓이칸[+b.band] : null;
  if (!곳 || !['전세', '월세', '매매'].includes(거래) || !Object.hasOwn(종류이름, 종류) || (거래 === '매매' && 종류 === 'sh')) return { error: '시세를 셀 수 있는 지역 · 유형이 아닙니다', bad: true };
  if (!키) return { error: '시세 조회가 아직 연결되지 않았습니다', need: 'key' };
  const 일 = 곳.codes.flatMap(c => 달들(3, 지금).map(m => [String(c), m])), 줄 = [];
  for (let i = 0; i < 일.length; i += 4) for (const rows of await Promise.all(일.slice(i, i + 4).map(([c, m]) => 한달(종류, c, m, 키, fetchFn, 거래 !== '매매', 막나)))) {
    for (const x of rows) {
      if (곳.dongs && !곳.dongs.includes(글(x.umdNm).split(/\s+/).pop())) continue;
      const 넓 = 넓이값(x);
      if (칸 && !(넓 >= 칸[0] && 넓 < 칸[1])) continue;
      if (거래 === '매매') { if (/O|해제/.test(글(x.cdealType))) continue; const v = 수(x.dealAmount); if (v > 0) 줄.push([v, 0]); continue; }
      if (/갱신/.test(글(x.contractType))) continue;
      const 보 = 수(x.deposit), 월 = 수(x.monthlyRent);
      if (거래 === '전세' ? !월 && 보 > 0 : 월 > 0) 줄.push([보, 월]);
    }
  }
  줄.sort((a, c) => a[0] - c[0] || a[1] - c[1]);
  const 보 = 줄.map(x => x[0]), 월 = 줄.map(x => x[1]).sort((a, c) => a - c), 만 = v => Math.round(v * 1e4);
  /* 예산 안에 드는 비율은 화면이 센다 - 많으면 고르게 400건만(만원 단위) */
  const 걸음 = Math.max(1, 줄.length / 400), s = []; for (let i = 0; i < 줄.length; i += 걸음) s.push(줄[Math.floor(i)]);
  return { ok: true, where: 곳.이름, type: 종류이름[종류], deal: 거래, months: 3, n: 줄.length, mid: 만(분위(보, .5)), lo: 만(분위(보, .25)), hi: 만(분위(보, .75)),
    ...(거래 === '월세' ? { rent: 만(분위(월, .5)), rlo: 만(분위(월, .25)), rhi: 만(분위(월, .75)) } : {}), s };
}

/* b = { admCd(법정동코드 10자리), bun, ji, use(건물 용도), area(전용면적 ㎡, 선택), months(기본 12) } */
export async function 실거래가(b, 키 = process.env.DATA_GO_KEY, fetchFn = fetch, 지금 = Date.now()) {
  const admCd = 글(b.admCd);
  if (!/^\d{10}$/.test(admCd)) return { error: '법정동코드가 없습니다 - 소재지를 ‘도로명 찾기’로 다시 골라 주세요' };
  const 지번 = 지번글(b.bun, b.ji);
  if (!지번) return { error: '지번(본번)이 없어 실거래가를 찾지 못합니다 - 소재지를 다시 골라 주세요' };
  if (!키) return { error: '실거래가 자동 조회가 아직 연결되지 않았습니다 - 국토교통부 실거래가 화면에서 확인해 넣어 주세요', need: 'key' };
  const 시군구 = admCd.slice(0, 5), 동 = admCd.slice(5, 10), 개월 = Math.min(Math.max(parseInt(b.months, 10) || 12, 1), 24), 넓이 = 수(b.area);
  const 이름 = 동이름(b), 맞나 = 동맞춤(이름, 동);
  for (const 종류 of 고를종류(b.use)) {
    const 이름칸 = 바탕[종류][1], 거래 = [], 찾은 = [];
    const 달목록 = 달들(개월, 지금);
    /* 세 달씩 함께 묻는다 - 포털이 한꺼번에 많이 받으면 느려진다 */
    for (let i = 0; i < 달목록.length; i += 3) {
      const 묶음 = await Promise.all(달목록.slice(i, i + 3).map(m => 한달(종류, 시군구, m, 키, fetchFn)));
      for (const rows of 묶음) for (const x of rows) {
        if (!맞나(x)) continue;
        if (글(x.jibun).replace(/\s/g, '') !== 지번) continue;
        if (/O|해제/.test(글(x.cdealType))) continue;
        const 금액 = Math.round(수(x.dealAmount) * 1e4);
        if (!금액) continue;
        찾은.push(x);
        거래.push({ 날: `${글(x.dealYear)}-${String(글(x.dealMonth)).padStart(2, '0')}-${String(글(x.dealDay)).padStart(2, '0')}`, 금액, 넓이: 수(x.excluUseAr), 층: 글(x.floor), 이름: 글(x[이름칸]) });
      }
    }
    if (!거래.length) continue;
    if (섞임(이름, 찾은)) return { rows: [], 개월, note: '소재지에 동 이름이 없어 같은 지번의 다른 동과 가르지 못했습니다 - 소재지를 ‘도로명 찾기’로 다시 골라 주세요' };
    거래.sort((a, c) => (c.날 > a.날) - (c.날 < a.날));
    /* 같은 넓이(±3㎡)가 있으면 그것으로 대표값 - 최근 거래 셋의 가운데 값 */
    const 비슷 = 넓이 ? 거래.filter(x => Math.abs(x.넓이 - 넓이) <= 3) : [];
    const 기준 = (비슷.length ? 비슷 : 거래).slice(0, 3).map(x => x.금액).sort((a, c) => a - c);
    return { kind: 종류, kindName: 종류이름[종류], name: 거래[0].이름, rows: 거래.slice(0, 20), 대표: 기준[Math.floor(기준.length / 2)], 같은넓이: 비슷.length > 0, 개월 };
  }
  return { rows: [], 개월, note: `최근 ${개월}개월 이 지번의 매매 실거래가 없습니다(아파트 · 연립 · 다세대 · 오피스텔만 찾습니다)` };
}
