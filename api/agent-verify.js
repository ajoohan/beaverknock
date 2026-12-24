/* 개설등록번호 확인.
 *
 * 1차 조회처: 전국 명부 (api/_brokers.js · 국토교통부 · 106,749곳)
 *   서울은 오픈API 가 종료됐고 지자체 API 는 제각각이라 파일을 통째로 들고 있다.
 *   네트워크를 타지 않아 빠르고 도로명주소까지 나온다.
 *
 * 2차 조회처: 경기데이터드림 "부동산 중개업 사무소 정보 현황"
 *   https://openapi.gg.go.kr/Rlestatebrkragofc
 *   경기도 전역 30,432건 · 하남시 872건 · 호출 제한 없음
 *   파일은 사람이 갱신해야 하니, 파일에 없으면 여기로 한 번 더 물어본다 -
 *   이번 주에 개설한 하남 사무소가 파일에는 아직 없을 수 있다.
 *   인증키 발급: https://data.gg.go.kr/portal/openapi/insertApikeyPage.do
 *
 * 이 API 는 등록번호로 직접 조회하지 못한다. 요청인자가 시군명·시군코드뿐이라
 * 시군 전체를 받아 여기서 대조한다. 그래서 목록을 캐시에 담아둔다.
 *
 * 확인한 척하지 않는다. 찾으면 verified:true, 못 찾으면 false 와 그 이유를
 * 그대로 돌려준다. 어느 쪽이든 신청 자체는 막지 않는다 -
 * 최근 개설한 사무소는 공공데이터에 아직 없을 수 있다.
 *
 * ── 주소도 여기서 찾는다 ──
 * 함수 열두 개가 상한이라 새 파일을 못 만든다. 하는 일이 같으니 -
 * 공공데이터에 물어보고 있는 그대로 돌려주는 일 - 한 지붕 아래 둔다.
 *
 *   what:'addr'  도로명주소 검색 (행정안전부 주소기반산업지원서비스)
 *
 * 선택 환경변수
 *   GG_API_KEY    경기데이터드림 인증키 (없으면 형식만 본다)
 *   JUSO_KEY      도로명주소 검색 승인키 (business.juso.go.kr · 무료·즉시)
 */

import { 토지원자료, 토지열쇠 } from './_bld.js';
import { sameSecret, overLimit, ipOf } from './_auth.js';
import { 공휴일받기, 공시원자료 } from './_open.js';
import { 동네시세, 실거래오류 } from './_rt.js';
import { findByKey, findByName, STATE_NM, STD_DATE, regKey } from './_brokers.js';

const API = 'https://openapi.gg.go.kr/Rlestatebrkragofc';
const DEFAULT_SIGUN = '하남시';
const TTL = 6 * 60 * 60 * 1000;

/* ── 형식 ──
   요즘 번호는 41450-2019-00217 이지만, 1980~90년대에 낸 사무소는
   '가3665-4' 처럼 전혀 다르게 생겼다. 하남시 872곳 안에 그런 번호가 섞여 있다.
   신형만 받으면 오래된 중개사가 자기 진짜 번호를 넣고도 막힌다. */
const MODERN = /^([1-5][0-9]{4})-((?:19|20)[0-9]{2})-([0-9]{1,6})$/;

const norm = v => String(v ?? '').trim().replace(/\s+/g, '');
const digits = v => String(v ?? '').replace(/[^0-9]/g, '');

export function checkShape(raw) {
  const v = norm(raw);
  if (!v) return { ok: false, reason: '개설등록번호를 적어주세요' };
  if (v.length > 30) return { ok: false, reason: '개설등록번호가 너무 깁니다' };
  if (digits(v).length < 3) return { ok: false, reason: '개설등록번호를 다시 확인해 주세요' };
  if (/[^0-9A-Za-z가-힣\-()제호 ]/.test(v)) return { ok: false, reason: '개설등록번호에 쓸 수 없는 문자가 있습니다' };

  const m = MODERN.exec(v);
  if (m) {
    const year = Number(m[2]);
    const now = new Date().getFullYear();
    if (year < 1980 || year > now) return { ok: false, reason: `등록연도(${year})를 확인해 주세요` };
    return { ok: true, form: 'modern', sgg: m[1], year, serial: m[3], value: v };
  }
  /* 옛 번호는 규칙이 제각각이라 형태로 판정하지 않는다 - 조회로 가린다 */
  return { ok: true, form: 'legacy', value: v };
}

/* 41450-2019-00217 과 41450-2019-217 은 같은 번호다 */
const keyOf = regKey;

/* 상호는 표기가 흔들린다 - '미사중앙공인중개사사무소' / '미사중앙 공인중개사 사무소' */
const nameKey = v => norm(v).replace(/[()\-·.]/g, '')
  .replace(/(공인)?중개사?(사무소|사무실|중개인)?$/, '').toUpperCase();

/* 1984-05 를 그대로 보여주면 자료 같다. 사람이 읽는 말로 바꾼다. */
function koMonth(v) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(v ?? ''));
  return m ? `${m[1]}년 ${Number(m[2])}월 등록` : (v || null);
}

const cache = new Map();

/* 시군 이름은 화면에서 온다. 아무 글자나 그대로 캐시 열쇠로 쓰면 표가 끝없이
   자란다 - 한 칸에 최대 6천 줄이 들어간다. 생김새를 보고, 뚜껑도 씌운다. */
const SIGUN_OK = v => /^[가-힣]{2,8}(시|군|구)$/.test(v);

async function fetchSigun(sigun, key) {
  if (!SIGUN_OK(sigun)) throw new Error('시군 이름이 아님');
  const hit = cache.get(sigun);
  if (hit && Date.now() - hit.at < TTL) return hit.rows;

  const rows = [];
  const size = Number(process.env.GG_PAGE_SIZE) || 1000;
  for (let page = 1; page <= Math.ceil(6000 / size); page++) {
    const url = `${API}?KEY=${encodeURIComponent(key)}&Type=json`
      + `&pIndex=${page}&pSize=${size}&SIGUN_NM=${encodeURIComponent(sigun)}`;
    /* 기본 UA 로는 500 이 온다. 평범한 브라우저처럼 물어본다. */
    const r = await fetch(url, { headers: {
      Accept: 'application/json,text/plain,*/*',
      'Accept-Language': 'ko-KR,ko;q=0.9',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                  + ' (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    } });
    if (!r.ok) throw new Error('http ' + r.status);
    const text = await r.text();
    let j; try { j = JSON.parse(text); }
    catch { throw new Error('json 아님: ' + text.slice(0, 120)); }
    /* 키가 틀렸거나 상한을 넘으면 여기로 온다 - 메시지를 그대로 살린다 */
    if (j.RESULT) throw new Error(j.RESULT.CODE + ' ' + (j.RESULT.MESSAGE || ''));
    const body = j.Rlestatebrkragofc;
    if (!Array.isArray(body)) throw new Error('모양이 다름: ' + Object.keys(j).join(','));
    const total = body[0]?.head?.[0]?.list_total_count ?? 0;
    const got = body[1]?.row || [];
    rows.push(...got);
    if (!got.length || rows.length >= total) break;
  }
  /* 경기도 시군은 31곳이다. 그보다 훨씬 많이 쌓였다면 쓰지 않는 것이 섞인 것이니
     오래된 것부터 비운다(Map 은 넣은 차례를 지킨다). */
  if (cache.size >= 40) for (const k of cache.keys()) { cache.delete(k); if (cache.size < 40) break; }
  cache.set(sigun, { at: Date.now(), rows });
  return rows;
}

const STATE_OK = new Set(['영업중', '정상']);

/* ══════════ 도로명주소 검색 ══════════
   행정안전부 주소기반산업지원서비스. 승인키는 무료이고 신청하면 바로 나온다.

   키가 없으면 '없다' 고 말한다. 지금까지는 주소에 '미사' 가 들어 있으면
   미사강변 아파트라고 지어내 채워 넣고 "건축물대장에서 자동으로 채웠습니다"
   라고 적었다. 확인한 적 없는 것을 확인했다고 말하면, 그 말을 믿고 넘어간
   사람이 나중에 다친다. 지어내느니 비워 두는 편이 낫다. */
const JUSO_API = 'https://business.juso.go.kr/addrlink/addrLinkApi.do';

/* ── 남의 돈으로 도는 문에는 빗장을 건다 ──
   주소와 건축물대장은 우리 인증키로 나간다. 건축물대장은 하루 10,000건,
   주소는 5초에 10건이 상한이다. 이 문은 가입 화면에서도 쓰이므로 로그인을
   요구할 수 없는데, 그러면 아무나 두드려 하루치를 태울 수 있다.
   그날 진짜 손님이 주소를 못 찾는 일이 생기지 않게 IP 로 센다.

   서버리스라 이 표는 인스턴스마다 따로 있고 언젠가 접히면서 사라진다.
   정교한 방벽은 아니지만, 한 곳에서 몰아치는 것을 늦추는 데는 충분하다. */
const hits = new Map();
const LOOK_WINDOW = 60_000, LOOK_MAX = 40;

function tooMany(req) {
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  const now = Date.now();
  const seen = (hits.get(ip) || []).filter(t => now - t < LOOK_WINDOW);
  /* 표가 끝없이 자라지 않게 - 서버리스라도 한 인스턴스는 꽤 오래 산다 */
  if (hits.size > 500) for (const [k, v] of hits) if (!v.some(t => now - t < LOOK_WINDOW)) hits.delete(k);
  if (seen.length >= LOOK_MAX) return true;
  seen.push(now); hits.set(ip, seen);
  return false;
}

async function searchAddr(req, res, b) {
  const key = process.env.JUSO_KEY;
  const q = String(b.keyword || '').trim();
  if (!q || q.length < 2) return res.status(400).json({ error: '두 글자 이상 넣어주세요' });
  if (tooMany(req)) return res.status(429).json({ error: '잠시 후 다시 찾아주세요 - 주소를 직접 적으셔도 됩니다' });
  if (!key) {
    return res.status(200).json({ ok: true, off: true, rows: [],
      note: '주소 검색이 아직 연결되지 않았습니다 - 주소를 직접 적어주세요' });
  }
  try {
    const u = new URL(JUSO_API);
    u.searchParams.set('confmKey', key);
    u.searchParams.set('currentPage', String(Math.max(1, parseInt(b.page, 10) || 1)));
    u.searchParams.set('countPerPage', '10');
    u.searchParams.set('keyword', q);
    u.searchParams.set('resultType', 'json');
    const r = await fetch(u, { signal: AbortSignal.timeout(6000) });
    if (!r.ok) return res.status(502).json({ error: '주소를 찾지 못했습니다' });
    const j = await r.json();
    const c = (j.results && j.results.common) || {};
    /* 0 이 정상이다. 그 밖의 코드는 그쪽이 남긴 말을 그대로 옮긴다 -
       '승인키가 잘못되었습니다' 같은 말은 우리가 바꿔 쓸 이유가 없다. */
    if (c.errorCode && c.errorCode !== '0') {
      return res.status(200).json({ ok: true, rows: [], note: c.errorMessage || '주소를 찾지 못했습니다' });
    }
    const rows = (j.results.juso || []).map(x => ({
      road:   x.roadAddrPart1 || x.roadAddr || '',
      detail: x.roadAddrPart2 || '',
      jibun:  x.jibunAddr || '',
      zip:    x.zipNo || '',
      bdNm:   x.bdNm || '',
      si:     x.siNm || '', sgg: x.sggNm || '', emd: x.emdNm || '',
      /* 건축물대장을 물어보려면 이 셋이 필요하다 */
      admCd:  x.admCd || '',            // 법정동코드 10자리 (앞 5 시군구 + 뒤 5 법정동)
      bun:    x.lnbrMnnm || '',         // 지번 본번
      ji:     x.lnbrSlno || '',         // 지번 부번
      mount:  x.mtYn === '1',           // 산 여부
    }));
    return res.status(200).json({ ok: true, rows, total: +c.totalCount || rows.length });
  } catch (e) {
    return res.status(502).json({ error: '주소 조회가 지연되고 있습니다 - 직접 적으셔도 됩니다' });
  }
}

/* ══════════ 등록번호 대조 (서버가 직접) ══════════
   ⚠ 이 함수가 생긴 까닭.
   전에는 화면이 아래 handler 를 부르고, 그 결과를 `reg_verified:true` 로
   되보내면 서버가 **그 말을 그대로 믿었다.** 손님 조건 전문이 걸린 문인데
   두드리는 쪽이 '열어도 된다' 고 말하면 열어 주고 있었다 - 화면을 거치지 않고
   `{role:'agent', reg_no:'형식만 맞는 번호', reg_verified:true}` 를 바로 넣으면
   승인된 파트너가 됐다. 이제 agent.js 가 이 함수를 불러 **직접 본다.**

   돌려주는 것: {ok, reason?, value, hit, state, source}
     ok:false  형식이 틀렸다(reason 에 까닭)
     hit:null  명부에서 못 찾았다 - 없는 것이지 틀린 것은 아니다
     state     '영업중' 이 아니면 열지 않는다(휴업·폐업 등) */
export async function lookupReg(regNo, sigun) {
  const shape = checkShape(regNo);
  if (!shape.ok) return { ok: false, reason: shape.reason };

  const key = keyOf(shape.value);

  /* ① 전국 명부 - 네트워크를 타지 않는다 */
  const local = findByKey(key);
  if (local) {
    const st = typeof local.state === 'number' ? STATE_NM[local.state] : local.state;
    return { ok: true, value: shape.value, regNo: shape.value, hit: local,
             state: st || null, source: `국토교통부 (${STD_DATE} 기준)` };
  }

  /* ② 경기 실시간 - 파일 기준일 이후 개설한 곳을 위해 한 번 더 본다 */
  const gkey = process.env.GG_API_KEY;
  const sig = norm(sigun) || DEFAULT_SIGUN;
  if (gkey) {
    try {
      const rows = await fetchSigun(sig, gkey);
      const row = rows.find(r => keyOf(r.COPRTN_REG_NO) === key);
      if (row) {
        const d = norm(row.REGIST_DE);
        return { ok: true, value: shape.value, regNo: row.COPRTN_REG_NO || shape.value,
                 hit: { office: row.BIZMAN_CMPNM_INFO, rep: row.BRKR_NM,
                        addr: row.LEGALDONG_NM || row.SIGUN_NM,
                        state: norm(row.STATE_DIV_NM),
                        since: /^\d{8}$/.test(d) ? `${d.slice(0,4)}-${d.slice(4,6)}` : null },
                 state: norm(row.STATE_DIV_NM) || null, source: '경기데이터드림' };
      }
    } catch (e) {
      console.error('[agent-verify] gg', sig, e && e.message);
    }
  }

  return { ok: true, value: shape.value, regNo: shape.value, hit: null, state: null };
}

/* 찾았고 영업 중일 때만 연다. 휴업·폐업은 '등록은 있지만 지금은 아니다' 이고,
   못 찾은 것은 '없는 것이 아니라 아직 명부에 안 올라왔을 수 있다' 이다.
   둘 다 자동으로 열지 않는다 - 사람이 확인한다. */
export const regOpens = look => !!(look && look.ok && look.hit
  && (!look.state || STATE_OK.has(look.state)));

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  /* 누구나 보는 공공 자료 (2026-12-24) - 동네 시세 · 공휴일. GET 이라 같은 물음은 배포망이 기억해 포털 한도를 아낀다. 못 받은 답은 기억하지 않는다 */
  if (req.method === 'GET') {
    const q = req.query || {}, 길게 = s => res.setHeader('Cache-Control', `public, max-age=600, s-maxage=${s}`);
    if (q.what === 'holidays') { const o = await 공휴일받기(); if (o.ok && o.날.length) 길게(43200); return res.status(200).json({ ok: o.ok, days: o.날 }); }
    if (q.what === 'market') {
      if (overLimit('mkt:' + ipOf(req), 60, 36e5)) return res.status(429).json({ error: '시세 조회가 많습니다 - 잠시 뒤 다시 봐 주세요' });
      try { const o = await 동네시세(q, undefined, undefined, undefined, () => overLimit('mkt:portal', 3000, 864e5));   /* 손님 시세가 쓰는 포털 호출 수 - 파트너 실거래가 몫을 남긴다 */
        if (o.ok) 길게(43200); return res.status(o.bad ? 400 : 200).json(o.ok ? o : { ok: false, error: o.error }); }
      catch (e) { return res.status(200).json({ ok: false, error: e instanceof 실거래오류 && e.cause !== 'need' ? e.message : '시세를 불러오지 못했습니다' }); }
    }
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST 만 받습니다' });

  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } }
  b = b || {};

  /* 주소는 로그인 전에도 찾을 수 있어야 한다 - 가입하면서 쓰는 것이라
     여기에 문을 두면 가입 자체가 막힌다. 등록번호 조회와 같은 자리다. */
  if (b.what === 'addr') return searchAddr(req, res, b);

  /* 토지 조회 경유 (2026-11-06) - 브이월드가 해외 IP 를 막아(미국 함수에서 502), 이 함수를 서울(icn1)에 둔다(vercel.json functions).
     함수 개수 상한(Hobby 12개) 때문에 따로 두지 않고 여기 얹는다. feed.js 가 서버 비밀값에서 나온 열쇠를 붙여 부른다 - 화면은 부르지 않는다 */
  if (b.what === 'land') {
    if (!process.env.BK_SECRET_KEY || !sameSecret(String(req.headers['x-bk-land'] || ''), 토지열쇠())) return res.status(403).json({ error: '열쇠가 맞지 않습니다' });
    const pnu = String(b.pnu || '');
    if (!/^\d{19}$/.test(pnu)) return res.status(400).json({ error: 'PNU 모양이 아닙니다' });
    if (!process.env.VWORLD_KEY) return res.status(503).json({ error: 'VWORLD_KEY 없음' });
    return res.status(200).json(await 토지원자료(pnu, process.env.VWORLD_KEY));
  }

  /* 공시가격 - 토지와 같은 열쇠 (2026-12-24) */
  if (b.what === 'gong') {
    if (!process.env.BK_SECRET_KEY || !sameSecret(String(req.headers['x-bk-land'] || ''), 토지열쇠())) return res.status(403).json({ error: '열쇠가 맞지 않습니다' });
    if (!/^\d{19}$/.test(String(b.pnu || ''))) return res.status(400).json({ error: 'PNU 모양이 아닙니다' });
    if (!process.env.VWORLD_KEY) return res.status(503).json({ error: 'VWORLD_KEY 없음' });
    return res.status(200).json(await 공시원자료(String(b.pnu), String(b.dong || '').slice(0, 10), String(b.ho || '').slice(0, 10), process.env.VWORLD_KEY));
  }

  /* 번호 조회도 몰아치면 늦춘다 - 매번 명부 10만 건을 훑고 경기 API 를 부른다 (2026-11-03 보안점검) */
  if (tooMany(req)) return res.status(429).json({ error: '잠시 후 다시 확인해 주세요' });
  const shape = checkShape(b.reg_no);
  if (!shape.ok) return res.status(400).json({ error: shape.reason });

  const key = keyOf(shape.value);
  const ok = (hit, source, regNo) => {
    const st = typeof hit.state === 'number' ? STATE_NM[hit.state] : hit.state;
    if (st && st !== '영업중') {
      return res.status(200).json({
        ok: true, verified: false, reg_no: regNo, office: hit.office || null,
        note: `등록은 확인했지만 현재 상태가 '${st}' 입니다. 담당자가 확인한 뒤 연락드립니다.`,
      });
    }
    return res.status(200).json({
      ok: true, verified: true, reg_no: regNo,
      office: hit.office || null, rep: hit.rep || null, addr: hit.addr || null,
      state: st || null, since: koMonth(hit.since), source,
    });
  };
  const unverified = (note, detail) => res.status(200).json({
    ok: true, verified: false, reg_no: shape.value, note,
    ...(detail ? { detail: String(detail).slice(0, 200) } : {}),
  });

  /* ① 전국 명부 - 네트워크를 타지 않는다 */
  const local = findByKey(key);
  if (local) return ok(local, `국토교통부 (${STD_DATE} 기준)`, shape.value);

  /* ② 경기 실시간 - 파일 기준일 이후 개설한 곳을 위해 한 번 더 본다 */
  const gkey = process.env.GG_API_KEY;
  const sigun = norm(b.sigun) || DEFAULT_SIGUN;
  if (gkey) {
    try {
      const rows = await fetchSigun(sigun, gkey);
      const hit = rows.find(r => keyOf(r.COPRTN_REG_NO) === key);
      if (hit) {
        const d = norm(hit.REGIST_DE);
        return ok({
          office: hit.BIZMAN_CMPNM_INFO, rep: hit.BRKR_NM,
          addr: hit.LEGALDONG_NM || hit.SIGUN_NM, state: norm(hit.STATE_DIV_NM),
          since: /^\d{8}$/.test(d) ? `${d.slice(0,4)}-${d.slice(4,6)}` : null,
        }, '경기데이터드림', hit.COPRTN_REG_NO || shape.value);
      }
    } catch (e) {
      console.error('[agent-verify] gg', sigun, e && e.message);
    }
  }

  /* ③ 번호로 못 찾았다. 상호가 정확히 맞으면 오타일 수 있으니 알려만 준다. */
  const byName = findByName(nameKey(b.office));
  if (byName) {
    return unverified(
      `'${byName.office}' 는 명부에 있지만 등록번호가 다릅니다`
      + ` (등록된 번호 ${byName.reg_no}). 번호를 다시 확인해 주세요.`);
  }

  return unverified(
    '전국 공공데이터에서 찾지 못했습니다. 최근 개설하셨다면 아직 반영되지 않았을 수 있습니다'
    + ' - 신청은 접수되며 담당자가 확인 후 연락드립니다.');
}
