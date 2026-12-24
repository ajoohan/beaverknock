/* 동 칸 다듬기 · 넓은 지역 견주기 (2026-12-23 전수점검)
 * 제안 · 맞춤매물 · 손님 화면 응답이 같은 기준을 쓰게 한 곳에 둔다. */

/* 동까지만 (호수는 특정 세대를 지목하는 값 - 연결 전에 나가지 않는다).
   글자 · 숫자가 아닌 것은 모두 경계로 본다 - '101(1203호)' · '101~1203' 이 '1011203' 으로 붙어 호수가 보였다.
   '호' 가 든 값은 동이 아니라 호를 적은 것이다 - 버린다 */
export const 동만 = v => {
  let t = String(v ?? '').trim();
  const i = t.indexOf('동'); if (i >= 0) t = t.slice(0, i);
  t = t.split(/[^0-9A-Za-z가-힣]+/).filter(Boolean)[0] || '';
  if (/[0-9A-Za-z]\s*호/.test(t) || /호$/.test(t)) return null;
  return t.slice(0, 10) || null;
};

/* '미사역 상권' 과 '미사역' 을 같은 곳으로 본다 */
export const norm = x => String(x || '').replace(/\s*(상권|전체|어디든)\s*/g, '').trim();
const HANAM = ['미사1동','미사2동','미사3동','신장1동','신장2동','신장동','덕풍1동','덕풍2동','덕풍3동',
  '덕풍동','천현동','감일동','감북동','초이동','위례동','춘궁동','미사역','하남시청역','스타필드 인근'];
const WIDE = /(어디든|전체)/;
export const siOf = n => HANAM.includes(n) ? '하남시' : (/(시|군|구)$/.test(n) ? n : (/^하남/.test(n) ? '하남시' : ''));
export const isWide = raw => WIDE.test(String(raw)) || /(시|군|구)$/.test(norm(raw));

/* 손님이 고른 곳(동 이름 · '하남 어디든' · '강남구' · '서울 전체')에 이 매물이 드는가.
   콕 집은 동은 이름이 같아야 한다. 넓게 고른 곳은 시 · 군 · 구, 없으면 매물 주소로 본다 */
export function 지역맞음(고른곳, L) {
  const n = norm(고른곳), 동 = norm(L && L.dong);
  if (!n) return false;
  if (동 && n === 동) return true;
  if (!isWide(고른곳)) return false;
  const 시 = siOf(n);
  if (시 && 동 && siOf(동) === 시) return true;
  const 주소 = String((L && L.road) || '').trim().split(/\s+/);
  return 주소.includes(시 || n) || (주소[0] || '').startsWith(n);
}
