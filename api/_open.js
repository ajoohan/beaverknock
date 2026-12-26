/* 공공데이터 더 붙이기 (2026-12-24 한실장님 '지금 할 수 있는 건 모두 진행해') - 공시가격 · 사업자 상태 · 아파트 단지 · 공휴일
 * 넷 다 무료. 키는 이미 쓰는 DATA_GO_KEY(공공데이터포털) · VWORLD_KEY(브이월드). 포털은 서비스마다 '활용신청'을 해야 열린다.
 *   사업자 상태 15081808 · 공동주택 기본 정보 15058453(+ 단지 목록 15057332) · 특일 정보 15012690
 * 못 받은 것은 못 받았다고 돌려준다 - '없음' · '정상' 으로 바꿔 말하지 않는다. */
const 글 = v => String(v ?? '').trim();
const 수 = v => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return isFinite(n) ? n : 0; };
const 풀기 = 키 => /%[0-9A-F]{2}/i.test(키) ? decodeURIComponent(키) : 키;
const 목록 = v => Array.isArray(v) ? v : v && typeof v === 'object' ? [v] : [];
const 신청전 = t => /SERVICE_KEY_IS_NOT_REGISTERED|SERVICE ACCESS DENIED|UNREGISTERED|NOT_REGISTERED|등록되지 않은|Unauthorized|Forbidden/i.test(t);

/* 포털 한 번 묻기 - { rows } 또는 { error, need } */
async function 묻기(url, q, 키, fetchFn, ms = 5000) {
  let r, t;
  try { r = await fetchFn(`${url}?${new URLSearchParams({ serviceKey: 풀기(키), _type: 'json', ...q })}`, { signal: AbortSignal.timeout(ms) }); t = await r.text(); }
  catch { return { error: 'late' }; }
  let j = null; try { j = JSON.parse(t); } catch { j = null; }
  const h = j && j.response && j.response.header;
  if (h && /^0+$/.test(글(h.resultCode))) {
    const body = j.response.body || {}, it = body.items ?? body.item;
    return { rows: 목록(it && !Array.isArray(it) && 'item' in it ? it.item : it), total: +body.totalCount || 0 };
  }
  if (신청전(t) || (r && (r.status === 401 || r.status === 403))) return { error: 'apply', need: 'apply' };
  return { error: r && r.status === 400 || /NO_OPENAPI_SERVICE|폐기/.test(t) ? 'gone' : 'bad' };
}

/* ── 사업자 상태 (국세청) ── 번호 하나. 상태만 - 이름 · 주소는 오지 않는다 */
export async function 사업자상태(번호, 키 = process.env.DATA_GO_KEY, fetchFn = fetch) {
  const n = String(번호 ?? '').replace(/\D/g, '');
  if (n.length !== 10) return { error: '사업자등록번호 10자리가 아닙니다' };
  if (!키) return { error: '사업자 상태 조회가 아직 연결되지 않았습니다', need: 'key' };
  let r, t;
  try {
    r = await fetchFn('https://api.odcloud.kr/api/nts-businessman/v1/status?' + new URLSearchParams({ serviceKey: 풀기(키) }),
      { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ b_no: [n] }), signal: AbortSignal.timeout(6000) });
    t = await r.text();
  } catch { return { error: '국세청 조회가 지연되고 있습니다 - 잠시 뒤 다시 해 주세요' }; }
  let j = null; try { j = JSON.parse(t); } catch { j = null; }
  const d = r.ok && j && Array.isArray(j.data) ? j.data[0] : null;
  if (!d) return r.status === 401 || r.status === 403 || 신청전(t)
    ? { error: '공공데이터포털에서 ‘국세청 사업자등록정보 진위확인 및 상태조회’ 활용신청이 필요합니다', need: 'apply' } : { error: '국세청에서 답을 받지 못했습니다' };
  const 코드 = 글(d.b_stt_cd), 끝 = 글(d.end_dt);
  if (!코드) return { state: 'none', ko: '국세청에 등록되지 않은 번호', tax: '' };
  return { state: { '01': 'on', '02': 'rest', '03': 'closed' }[코드] || 'none', ko: 글(d.b_stt) || '확인 필요', tax: 글(d.tax_type).slice(0, 60),
    ...(/^\d{8}$/.test(끝) ? { end: `${끝.slice(0, 4)}-${끝.slice(4, 6)}-${끝.slice(6)}` } : {}) };
}

/* ── 아파트 단지 (K-apt) ── 법정동 단지 목록에서 이름이 맞는 단지를 찾고 기본 · 상세 정보를 읽는다.
   포털이 주소 끝 판 번호를 올리면 앞 판이 없어진다 - 새 판부터, 없으면 앞 판. 이름이 맞지 않으면 짐작하지 않고 null */
const 단지판 = [['AptListService4/getLegaldongAptList4', 'AptBasisInfoServiceV6/getAphusBassInfoV6', 'AptBasisInfoServiceV6/getAphusDtlInfoV6'],
  ['AptListService3/getLegaldongAptList3', 'AptBasisInfoServiceV4/getAphusBassInfoV4', 'AptBasisInfoServiceV4/getAphusDtlInfoV4']];
const 단지이름 = s => 글(s).replace(/\(.*?\)/g, '').replace(/[\s·.,\-]/g, '').replace(/아파트$/, '').toLowerCase();
const 지번같음 = (주소, b) => { const 본 = parseInt(글(b.bun), 10) || 0, 부 = parseInt(글(b.ji), 10) || 0, m = /(?:동|리|가)\s+(?:산\s*)?(\d+)(?:-(\d+))?(?=\s|번지|$)/.exec(글(주소));
  return !!m && 본 > 0 && +m[1] === 본 && (+m[2] || 0) === 부; };
export async function 단지정보(b, 이름, 키 = process.env.DATA_GO_KEY, fetchFn = fetch) {
  const code = 글(b.admCd), 찾을 = 단지이름(이름);
  if (!키 || !/^\d{10}$/.test(code) || 찾을.length < 2) return null;
  const base = 'https://apis.data.go.kr/1613000/';
  for (const [목, 기본, 상세] of 단지판) {
    const L = await 묻기(base + 목, { bjdCode: code, numOfRows: '200', pageNo: '1' }, 키, fetchFn);
    if (L.error === 'gone') continue;
    if (L.error) return null;
    const 같은 = L.rows.filter(x => 단지이름(x.kaptName) === 찾을);
    const 비슷 = 같은.length ? 같은 : L.rows.filter(x => { const n = 단지이름(x.kaptName); return n.length > 3 && 찾을.length > 3 && (n.includes(찾을) || 찾을.includes(n)); });
    if (비슷.length !== 1) return null;   /* 둘 이상이면 어느 단지인지 모른다 */
    const 짐작 = !같은.length;
    const q = { kaptCode: 글(비슷[0].kaptCode) };
    const [B, D] = await Promise.all([묻기(base + 기본, q, 키, fetchFn), 묻기(base + 상세, q, 키, fetchFn)]);
    const x = (B.rows || [])[0] || {}, y = (D.rows || [])[0] || {};
    /* 이름이 일부만 같으면 단지 주소의 지번까지 같아야 쓴다 - 작은 단지는 목록에 없어 옆 단지가 잡힐 수 있다 (2026-12-24 코드리뷰) */
    if (짐작 && !지번같음(x.kaptAddr, b)) return null;
    const 주차 = 수(y.kaptdPcnt) + 수(y.kaptdPcntu);
    const o = { name: 글(비슷[0].kaptName), units: 수(x.kaptdaCnt), dongs: 수(x.kaptDongCnt), heat: 글(x.codeHeatNm), builder: 글(x.kaptBcompany).slice(0, 40),
      parking: 주차, subway: [글(y.subwayLine), 글(y.subwayStation)].filter(Boolean).join(' ').slice(0, 40), walk: 글(y.kaptdWtimesub).slice(0, 20) };
    return o.units || o.heat || o.parking ? o : null;
  }
  return null;
}
/* 화면 · 매물 특징에 쓰는 한 줄 */
export const 단지글 = o => !o ? '' : [o.units && `${o.units.toLocaleString('ko-KR')}세대${o.dongs ? ` ${o.dongs}개 동` : ''}`, o.heat, o.parking && `주차 ${o.parking.toLocaleString('ko-KR')}대${o.units ? `(세대당 ${(o.parking / o.units).toFixed(1)}대)` : ''}`,
  o.subway && `${o.subway}${o.walk ? ` 걸어서 ${o.walk}` : ''}`, o.builder && `시공 ${o.builder}`].filter(Boolean).join(' · ');

/* ── 공휴일 (한국천문연구원) ── 손으로 적은 표(_contract.js · 화면)에 새로 정해진 날(임시공휴일 등)을 더한다. 빼지는 않는다 */
let 휴일기억 = { at: 0, 날: [] };
export async function 공휴일받기(키 = process.env.DATA_GO_KEY, fetchFn = fetch, 지금 = Date.now()) {
  if (지금 - 휴일기억.at < 12 * 3600e3) return { ok: true, 날: 휴일기억.날 };
  if (!키) return { ok: false, need: 'key', 날: [] };
  const 해 = new Date(지금 + 9 * 3600e3).getUTCFullYear();
  const 답 = await Promise.all([해, 해 + 1].map(y => 묻기('https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo', { solYear: String(y), numOfRows: '100', pageNo: '1' }, 키, fetchFn)));
  const 나쁨 = 답.find(x => x.error);
  if (나쁨) return { ok: false, need: 나쁨.need || '', 날: [] };
  const 날 = [...new Set(답.flatMap(x => x.rows).filter(x => 글(x.isHoliday) === 'Y' && /^\d{8}$/.test(글(x.locdate)))
    .map(x => { const d = 글(x.locdate); return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`; }))].sort();
  if (날.length) 휴일기억 = { at: 지금, 날 };
  return { ok: true, 날 };
}
export async function 공휴일더하기(표, 키, fetchFn, 지금) {
  const o = await 공휴일받기(키, fetchFn, 지금).catch(() => ({ 날: [] }));
  for (const d of o.날) 표.add(d);
  return o;
}

/* ── 공시가격 (브이월드) ── 공동주택은 동 · 호가 맞는 한 집, 단독 · 다가구는 그 지번. 국내에서만 열려 agent-verify(서울)에서 부른다 */
const 숫글 = s => 글(s).replace(/^제/, '').replace(/(동|호)$/, '').replace(/^0+(?=.)/, '').toUpperCase();
export async function 공시원자료(pnu, dong, ho, 키, fetchFn = fetch, 지금 = Date.now()) {
  const 부르기 = async (path, year, page) => {
    const p = new URLSearchParams({ key: 키, domain: 'beaverknock.co.kr', pnu, stdrYear: String(year), format: 'json', numOfRows: '1000', pageNo: String(page) });
    const r = await fetchFn(`https://api.vworld.kr/ned/data/${path}?${p}`, { signal: AbortSignal.timeout(6000) });
    const j = JSON.parse(await r.text());
    const 묶음 = Object.values(j || {}).find(v => v && typeof v === 'object' && 'field' in v);
    if (!묶음) {
      const 빔 = Object.values(j || {}).some(v => v && typeof v === 'object' && (String(v.totalCount) === '0'));
      if (빔) return { rows: [], total: 0 };
      throw new Error('공시가격 답 모양이 다름');
    }
    return { rows: 목록(묶음.field), total: +묶음.totalCount || 0 };
  };
  const 해 = new Date(지금 + 9 * 3600e3).getUTCFullYear();
  try {
    for (const y of [해, 해 - 1]) {
      const 첫 = await 부르기('getApartHousingPriceAttr', y, 1);
      if (첫.rows.length) {
        if (!글(ho)) return { kind: 'apt', need: 'ho' };
        let rows = 첫.rows;
        for (let p = 2; p <= 5 && (p - 1) * 1000 < 첫.total; p++) rows = rows.concat((await 부르기('getApartHousingPriceAttr', y, p)).rows);
        const 맞음 = rows.filter(x => 숫글(x.hoNm) === 숫글(ho) && (!글(dong) || 숫글(x.dongNm) === 숫글(dong)) && 수(x.pblntfPc) > 0);
        /* 동을 안 적었는데 여러 동에 같은 호가 있으면 고르지 않는다 */
        if (맞음.length !== 1) return { kind: 'apt', need: 맞음.length ? 'dong' : 'match' };
        return { kind: 'apt', price: 수(맞음[0].pblntfPc), area: 수(맞음[0].prvuseAr), name: 글(맞음[0].aphusNm).slice(0, 40), year: 글(맞음[0].stdrYear) || String(y) };
      }
      const 단독 = (await 부르기('getIndvdHousingPriceAttr', y, 1)).rows.filter(x => 수(x.housePc) > 0);
      if (단독.length === 1) return { kind: 'house', price: 수(단독[0].housePc), year: 글(단독[0].stdrYear) || String(y) };
      if (단독.length) return { kind: 'house', need: 'match' };
    }
    return { none: true };
  } catch (e) { console.warn('공시가격 조회 실패', pnu.slice(0, 10), String(e && e.message || e).slice(0, 80)); return { error: '공시가격을 불러오지 못했습니다' }; }
}
