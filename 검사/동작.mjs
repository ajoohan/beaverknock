/* 동작 — 화면 코드의 조각을 **실제로 돌려 본다** (2026-10-09).
   ── 왜 있나 ──
   한글 조합 미루기 · 커서 되돌리기 · 엔터 처리기 검사는 지금까지 소스에
   특정 글자가 있는지만 봤다. 같은 글자를 남긴 채 조건 순서나 판정을 바꾸면
   검사는 통과하고 한글은 다시 끊긴다. 그래서 **소스에서 그 조각을 그대로 떼어**
   가짜 document 위에서 돌린다. 조각을 여기 다시 적으면 검사가 아니다. */
import * as 길 from './길.mjs';

let ran = 0, fail = 0;
const ok = (c, m) => { ran++; console.log((c ? '  OK  ' : '  X   ') + m); if(!c) fail++; };

const js = 길.js();
const 떼기 = (시작, 끝, 끝포함 = true) => {
  const i = js.indexOf(시작); if(i < 0) throw new Error('못 찾음: ' + 시작.slice(0, 40));
  const j = js.indexOf(끝, i + 시작.length); if(j < 0) throw new Error('끝 못 찾음: ' + 끝.slice(0, 40));
  return js.slice(i, 끝포함 ? j + 끝.length : j);
};

/* ── 가짜 document ── */
function 가짜문서(){
  const 귀 = {};
  return {
    귀, activeElement: null,
    addEventListener(t, f){ (귀[t] ||= []).push(f); },
    울림(t, e = {}){ (귀[t] || []).forEach(f => f(e)); },
  };
}
const 앱안 = { closest: s => s === '#app' ? {} : null };
const 입력칸 = (값 = '', 커서 = 0) => ({
  tagName: 'INPUT', value: 값, selectionStart: 커서, selectionEnd: 커서,
  closest: s => s === '#app' ? {} : null,
  setSelectionRange(a, b){ this.selectionStart = a; this.selectionEnd = b; },
});

/* ═════ ⓪ 미리 그린 첫 화면 이어받기 · 그 사이 누른 단추 (2026-12-24) ═════ */
{
  const 같나 = 떼기('function 첫그림같나(app, h, html){', '\n}');
  const 물어 = (앱, h, html, modal = null) => new Function('document', 'S', `${같나}\nreturn 첫그림같나;`)({ createElement: () => { const c = {}; return { set innerHTML(v){ c.v = v; }, get innerHTML(){ return c.v; } }; } }, { modal })(앱, h, html);
  const 앱 = () => ({ dataset: { pre: '' }, innerHTML: '<div class="scr">가</div>' }), 새 = '<div class="scr fade">가</div>';
  { const a = 앱(); ok(물어(a, '#/', 새) === true && 물어(a, '#/', 새) === false, '미리 그린 것과 같으면 갈아끼우지 않는다 - 처음 한 번만'); }
  ok(!물어(앱(), '#/', 새.replace('가', '나')) && !물어(앱(), '#/login', 새) && !물어(앱(), '#/', 새, { type: 'ver' }), '내용이 다르거나 다른 화면이거나 창이 떠 있으면 새로 그린다');
  const 잇기 = 떼기('function 첫누름잇기(){', '\n}');
  const 눌림 = []; const 단추 = (act, v) => ({ dataset: { act, v }, click: () => 눌림.push(act + v) }), 창 = { __첫: { act: '열기', v: '2', 끄기: () => 눌림.push('끔') } };
  const f = new Function('window', 'document', `${잇기}\nreturn 첫누름잇기;`)(창, { querySelectorAll: () => [단추('열기', '1'), 단추('열기', '2')] }); f(); f();
  ok(눌림.join() === '끔,열기2', '화면 코드를 받는 동안 누른 단추를 뜬 뒤 한 번만 이어 눌러 준다');
}

/* ═════ ① 한글을 적는 중에는 다시 그리지 않는다 ═════ */
{
  const 적는중src = 떼기('const 적는중 = () => {', '};');
  const 문턱 = 떼기("if(IME && 적는중() && S.lastRoute === (location.hash || '#/')){", 'return; }');
  const 조합src = 떼기('var IME = false, 밀린그리기 = null, 밀린전체 = false;', '}, 0);\n});');

  const 만들기 = () => {
    const document = 가짜문서(), 타이머 = [], 셈 = { n: 0 };
    const S = { lastRoute: '#/register' }, location = { hash: '#/register' };
    const f = new Function('document', 'S', 'location', 'setTimeout', '셈', 'redrawKeepingCaret', `
      ${적는중src}
      function render(){ ${문턱} 셈.n++; }
      ${조합src}
      return { render, get IME(){ return IME; }, get 밀린(){ return 밀린전체; } };`);
    const 틀 = f(document, S, location, fn => 타이머.push(fn), 셈, () => {});
    return { document, 타이머, 셈, S, location, 틀, 흘리기: () => { while(타이머.length) 타이머.shift()(); } };
  };

  { const t = 만들기(); t.틀.render();
    ok(t.셈.n === 1, '조합 중이 아니면 바로 그린다'); }
  { const t = 만들기(); t.document.activeElement = 입력칸('미사');
    t.document.울림('compositionstart'); t.틀.render();
    ok(t.셈.n === 0 && t.틀.밀린, '조합 중이면 같은 화면 다시 그리기를 미룬다');
    t.document.울림('compositionend');
    ok(t.셈.n === 1 && !t.틀.밀린, '조합이 끝나면 미뤄 둔 그리기를 한 번 한다'); }
  { const t = 만들기(); t.document.activeElement = 입력칸('미사');
    t.document.울림('compositionstart'); t.틀.render();
    t.document.울림('focusout', { target: 앱안 });
    ok(t.셈.n === 0, '칸을 떠난 그 순간에는 아직 그리지 않는다 (새 칸을 덮지 않게)');
    t.흘리기();
    ok(t.셈.n === 1 && !t.틀.IME, 'compositionend 없이 칸을 떠나도 미뤄 둔 그리기를 한다'); }
  { /* 칸 이름이 붙은 미뤄 둔 그리기(redrawKeepingCaret)가 칸을 떠난 뒤 남아 있으면,
       나중에 다른 칸의 compositionend 가 옛 칸 이름으로 그려 초점을 끌고 갔다 */
    const document = 가짜문서(), 타이머 = [], 셈 = { n: 0 }, 끌림 = [];
    const S = { lastRoute: '#/register' }, location = { hash: '#/register' };
    const 조합 = 떼기('var IME = false, 밀린그리기 = null, 밀린전체 = false;', '}, 0);\n});');
    const 적는중src2 = 떼기('const 적는중 = () => {', '};');
    const 문턱2 = 떼기("if(IME && 적는중() && S.lastRoute === (location.hash || '#/')){", 'return; }');
    const 틀 = new Function('document', 'S', 'location', 'setTimeout', '셈', '끌림', `
      ${적는중src2}
      function render(){ ${문턱2} 셈.n++; }
      function redrawKeepingCaret(key){ if(IME){ 밀린그리기 = key; return; } 끌림.push(key); render(); }
      ${조합}
      return { redrawKeepingCaret, get 밀린그리기(){ return 밀린그리기; } };`)(document, S, location, fn => 타이머.push(fn), 셈, 끌림);
    document.activeElement = 입력칸('5000');
    document.울림('compositionstart'); 틀.redrawKeepingCaret('dep');
    ok(틀.밀린그리기 === 'dep', '(준비) 보증금 칸 조합 중 칸 이름 붙은 그리기가 미뤄졌다');
    document.울림('focusout', { target: 앱안 }); while(타이머.length) 타이머.shift()();
    ok(틀.밀린그리기 === null && 셈.n === 1, '칸을 떠나면 칸 이름 없이 한 번 그리고 미뤄 둔 이름을 지운다');
    document.activeElement = 입력칸('미사');
    document.울림('compositionstart'); document.울림('compositionend');
    ok(끌림.length === 0, '나중에 다른 칸에서 조합이 끝나도 옛 칸(보증금)으로 끌고 가지 않는다'); }
  { const t = 만들기(); t.document.activeElement = 입력칸('미사');
    t.document.울림('compositionstart'); t.location.hash = '#/contact'; t.틀.render();
    ok(t.셈.n === 1, '화면이 바뀌는 그리기는 미루지 않는다'); }
  { const t = 만들기(); t.document.activeElement = { tagName: 'BUTTON', closest: () => ({}) };
    t.document.울림('compositionstart'); t.틀.render();
    ok(t.셈.n === 1, '입력칸에 있지 않으면(단추 등) 미루지 않는다'); }
}

/* ═════ ② 다시 그린 뒤 커서가 있던 자리 ═════ */
{
  const 적는중src = 떼기('const 적는중 = () => {', '};');
  const 잡기 = 떼기('  let 커서 = null;', '  /* 배포본은 첫 화면을', false);
  const 놓기 = 떼기('  if(커서 && 적는중()){', '}catch(_){}\n  }');
  const f = new Function('document', 'same', '새것', `
    ${적는중src}
    ${잡기}
    document.activeElement = 새것;          /* innerHTML 로 바뀐 뒤 되돌린초점이 새 칸에 초점을 준 상태 */
    ${놓기}
    return 새것;`);
  { const document = 가짜문서(); document.activeElement = 입력칸('미사강변', 2);
    const 새것 = f(document, true, 입력칸('미사강변', 0));
    ok(새것.selectionStart === 2 && 새것.selectionEnd === 2, '다시 그린 뒤에도 커서가 2 에 있다'); }
  { const document = 가짜문서(); document.activeElement = 입력칸('미사강변', 4);
    const 새것 = f(document, true, 입력칸('미사', 0));
    ok(새것.selectionStart === 2, '글자가 줄었으면 끝으로 당긴다 (범위를 넘지 않는다)'); }
  { const document = 가짜문서(); document.activeElement = 입력칸('미사강변', 2);
    const 새것 = f(document, false, 입력칸('', 0));
    ok(새것.selectionStart === 0, '화면이 바뀌면 커서를 옮기지 않는다'); }
}

/* ═════ ③ 엔터·띄어쓰기 - 한 번만, 자기 자리에서만 ═════ */
{
  const src = 떼기("document.addEventListener('keydown', e => {\n  if(e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;", '\n});');
  const document = 가짜문서();
  new Function('document', src)(document);
  ok((document.귀.keydown || []).length === 1, '처리기 조각을 떼어 걸었다');

  /* 두 선택자를 그대로 흉내 낸다: a[tabindex="0"][role] , [tabindex="0"][role="button"] */
  const 요소 = (tag, at, 부모 = null) => ({
    tagName: tag, at, 부모, 눌림: 0,
    getAttribute(k){ return this.at[k] ?? null; }, hasAttribute(k){ return k in this.at; },
    click(){ this.눌림++; },
    closest(){ let x = this; while(x){ if(x.at.tabindex === '0' && (x.tagName === 'A' ? !!x.at.role : x.at.role === 'button')) return x; x = x.부모; } return null; },
  });
  const 누르기 = (el, key, 조합 = {}) => {
    document.activeElement = 조합.초점 || el;
    let 막음 = false;
    document.울림('keydown', { key, target: el, altKey: !!조합.alt, ctrlKey: !!조합.ctrl, metaKey: false, preventDefault(){ 막음 = true; } });
    return 막음;
  };
  { const a = 요소('A', { tabindex: '0', role: 'button' }); 누르기(a, 'Enter');
    ok(a.눌림 === 1, 'role=button 링크는 엔터로 한 번 눌린다'); }
  { const a = 요소('A', { tabindex: '0', role: 'button' }); const 막음 = 누르기(a, ' ');
    ok(a.눌림 === 1 && 막음, '띄어쓰기로도 눌리고, 화면이 내려가지 않게 막는다'); }
  { const a = 요소('A', { tabindex: '0', role: 'link' }); 누르기(a, ' ');
    ok(a.눌림 === 0, '링크는 띄어쓰기로 눌리지 않는다'); 누르기(a, 'Enter');
    ok(a.눌림 === 1, '링크는 엔터로 눌린다'); }
  { const a = 요소('A', { tabindex: '0', role: 'link', href: '/terms' }); 누르기(a, 'Enter');
    ok(a.눌림 === 0, '진짜 링크(href)는 브라우저에 맡긴다 - 두 번 눌리지 않는다'); }
  { const 카드 = 요소('DIV', { tabindex: '0', role: 'button' });
    const 속단추 = 요소('BUTTON', {}, 카드);
    누르기(속단추, 'Enter', { 초점: 속단추 });
    ok(카드.눌림 === 0, '카드 안 단추에서 친 엔터가 바깥 카드를 누르지 않는다'); }
  { const a = 요소('A', { tabindex: '0', role: 'button' }); 누르기(a, 'Enter', { ctrl: true });
    ok(a.눌림 === 0, '조합키가 눌린 엔터는 넘긴다'); }
}

/* ═════ ④ 라디오는 다시 눌러도 풀리지 않고, 비우는 길은 눈에 보인다 (2026-10-12) ═════
   처음엔 키보드에서만 '다시 누르기' 를 막았다 - 마우스·터치로는 여전히 풀렸다.
   근본에서 고쳤다: 처리기가 같은 값을 다시 받아도 그대로이고, 비울 수 있는 줄에만
   '선택 해제' 단추가 있다. 화면 코드의 chipsHTML 과 처리기 조각을 그대로 돌린다. */
{
  const escSrc = 떼기('const esc = s =>', ');\n', true);
  const 줄src = 떼기('const 비울수있는줄 = new Set([', ']);');
  const 칩src = 떼기('function chipsHTML(list, sel, act, multi, off){', "      ? `<button class=\"chip-clear\" data-act=\"${act}\" data-v=\"\">선택 해제</button>` : ''}`;}");
  const chipsHTML = new Function(`${escSrc}\n${줄src}\n${칩src}\nreturn chipsHTML;`)();
  const 해제 = h => /class="chip-clear"/.test(h);
  ok(!해제(chipsHTML(['1개','2개'], '', 'hbath', false)), '아직 안 고른 줄에는 선택 해제가 없다');
  ok(해제(chipsHTML(['1개','2개'], '2개', 'hbath', false)), '고른 줄(비울 수 있는 줄)에는 선택 해제가 보인다');
  ok(/data-act="hbath" data-v="">선택 해제/.test(chipsHTML(['1개','2개'], '2개', 'hbath', false)), '선택 해제는 빈 값으로 같은 처리기를 부른다');
  ok(!해제(chipsHTML(['전세','월세','매매'], '월세', 'ldeal', false)), '기본값이 있는 줄(거래방식)에는 선택 해제가 없다');
  ok(!해제(chipsHTML(['A','B'], ['A'], 'htype', true)), '여럿 고르는 줄에는 없다 (다시 눌러 끄면 된다)');
  /* 처리기: 같은 값을 다시 받아도 그대로, 빈 값이면 비운다 */
  const 처리 = 떼기("    case 'hbath':", 'return true;');
  const d = { hBath: '2개' };
  const 돌리기 = v => new Function('d', 'v', 'render', `switch('hbath'){ ${처리} }`)(d, v, () => {});
  돌리기('2개'); ok(d.hBath === '2개', '고른 칩을 다시 눌러도 선택이 풀리지 않는다 (마우스·터치·키보드 모두)');
  돌리기(''); ok(d.hBath === '', '선택 해제를 누르면 비워진다');
  const 남은토글 = (js.match(/case '([^']+)':[^\n]*===v ?\? ?'' ?: ?v/g) || []).join(' ');
  ok(!/'(hbath|hage|elev|keyOk|signNeed|move-when|rooms|ldeal|lhtype)'/.test(남은토글), '라디오 줄 처리기에 "같으면 비우기" 가 남아 있지 않다');
  ok(!/'고른 것을 다시 눌러 해제' 하지 않는다/.test(js), '키보드에서만 막던 특수 처리기는 걷었다 - 근본에서 고쳤으니 필요 없다');
}

/* ═════ ⑤ 손으로 짠 칩 줄도 골라졌는지를 보조기기에 말한다 ═════ */
for(const 이름 of ['harea', 'move-month', 'move-part', 'dfilter', 'ptab', 'sc-assets', 'sc-exclude']){
  const i = js.indexOf(`data-act="${이름}"`);
  const 줄 = i < 0 ? '' : js.slice(i, i + 160);
  ok(/aria-pressed="\$\{/.test(줄), `${이름} 칩이 aria-pressed 를 단다`);
}
ok(!/aria-describedby="nextwhy"/.test(js), '없는 id 를 가리키는 aria-describedby 가 없다');

console.log(`\n${ran - fail} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
