// 바탕화면 모드에서는 키보드를 받을 수 없으므로, 입력이 필요한 순간에 창을 앞으로 올린다(편집 모드).
// hold(key) 가 생기면 편집 모드로 올라온다. 보류가 모두 풀렸을 때(팝업을 닫는 등):
//   - 올라오기 전 바탕화면 위에 다른 창이 없었으면 곧바로 내려간다 (내려가도 화면이 바뀌지 않으므로 · main.js othersOnScreen)
//   - 다른 창이 떠 있었으면 내려가는 순간 그 창들이 확 덮이므로, 이어서 고칠 수 있게 유지하다가 다음 중 하나일 때 내려간다
//       1. 직접 끝냄: 배지의 '바탕화면으로' · Esc · Ctrl+Alt+D · 작업표시줄 버튼 (releaseAll / main.js)
//       2. 15초 동안 아무 조작이 없음 — 5초 전부터 예고 (글자 입력 중 · 설정 · 스티커 편집처럼 붙잡고 있는 동안은 기다린다)
//       3. 위젯 바깥(위젯 사이 틈 · 배너 · 배경)을 누름, 또는 다른 창을 누름 (main.js blur)
// 바탕화면 모드를 쓰지 않으면(일반 창 · 웹) 편집 모드 자체가 없으므로 여기 규칙은 아무 일도 하지 않는다.
const shell = window.desk || null; // storage.js 와의 순환 import 를 피하려고 직접 참조

/** 앱이 받는 화면 요소(위젯 칸 · 위젯 옆 팝오버 · 설정 창 · 화면 도구 · 알림 · 링크 스티커 · 자유 배치 바로가기 등). 이 밖은 '빈 곳' */
export const APP_AREA = [
  '.grid > .cell', '.popover', '.settings', '.banner-add', '.corner-tools', '.quit-confirm',
  '.mode-badge', '.idle-warn', '.whats-new-layer', '.app-toast', '.hover-card', '.sticker.is-link', '.free-link',
].join(',');

const IDLE_MS = 15000;
const WARN_MS = 5000; // 내려가기 이만큼 전부터 예고
// 이 보류가 있는 동안은 빈 곳을 눌러도 내려가지 않는다 (설정 · 스티커 편집 · 파일 선택 · 종료 확인)
const KEEP_ON_OUTSIDE = new Set(['settings', 'sticker-edit', 'file-dialog', 'quit-confirm']);
// 이 보류가 있는 동안은 조작이 없어도 기다린다: 위 목록 + 입력 중인 글자.
// (빈 곳 클릭은 의도가 분명하므로 입력 중이어도 내려간다)
const STICKY = new Set([...KEEP_ON_OUTSIDE, 'text-field', 'memo-rename']);
const holding = (set) => [...holds].some((k) => set.has(k));

const holds = new Set();
const subs = new Set();
const warnSubs = new Set();
let mode = shell ? 'wallpaper' : 'browser';
let keep = true; // 이번 편집 모드를 유지할지 (올라오기 전 바탕화면 위에 다른 창이 있었는지)
let lastActive = Date.now();
let idleWatch = null;
let releaseTimer = null;
let warnLeft = 0; // 예고 중이면 남은 초

function setMode(m) {
  mode = m;
  clearInterval(idleWatch);
  idleWatch = null;
  clearTimeout(releaseTimer);
  setWarn(0);
  if (m === 'edit') {
    lastActive = Date.now();
    idleWatch = setInterval(checkIdle, 250);
  }
  // 다른 창 클릭 등으로 바탕화면에 돌아가면 키보드가 닿지 않으므로 입력란 포커스와 'text-field' 보류를 놓는다
  // (남겨 두면 다음 편집 모드가 팝업을 닫아도 끝나지 않는다)
  if (m === 'wallpaper') {
    holds.delete('text-field');
    if (isTextField(document.activeElement)) document.activeElement.blur();
  }
  document.documentElement.dataset.mode = m;
  subs.forEach((fn) => fn(m));
}

if (shell) {
  shell.onMode(setMode);
  if (shell.onEditKeep) shell.onEditKeep((v) => { keep = v !== false; });
  if (shell.onCovered) shell.onCovered((covered) => document.documentElement.classList.toggle('is-covered', covered));
  shell.info().then((info) => info && setMode(info.mode));
}
document.documentElement.dataset.mode = mode;

export const getMode = () => mode;
export function onModeChange(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}

/** 편집 모드가 조작이 없어 곧 끝날 때: fn(남은 초) — 예고가 끝나면(조작 · 내려감) fn(0) */
export function onIdleWarn(fn) {
  warnSubs.add(fn);
  fn(warnLeft);
  return () => warnSubs.delete(fn);
}
function setWarn(n) {
  if (n === warnLeft) return;
  warnLeft = n;
  warnSubs.forEach((fn) => fn(n));
}
/** 예고창의 '계속 편집': 15초를 처음부터 다시 */
export function keepEditing() {
  lastActive = Date.now();
  setWarn(0);
}

// 보류가 생기면 올라온다. 모두 풀리면: 유지하지 않는 편집 모드는 곧바로, 유지하는 편집 모드는 15초 뒤(checkIdle) · 빈 곳 클릭 때 내려간다
export function hold(key) {
  holds.add(key);
  lastActive = Date.now();
  clearTimeout(releaseTimer);
  requestKeyboard();
}
export function release(key) {
  if (!holds.delete(key)) return;
  lastActive = Date.now();
  if (holds.size || keep || !shell) return;
  clearTimeout(releaseTimer);
  releaseTimer = setTimeout(() => {
    if (!holds.size && !keep && mode === 'edit') shell.releaseFocus();
  }, 220);
}

function checkIdle() {
  if (mode !== 'edit' || holding(STICKY)) {
    lastActive = Date.now(); // 붙잡고 있던 것이 풀린 순간부터 15초를 센다
    setWarn(0);
    return;
  }
  const left = IDLE_MS - (Date.now() - lastActive);
  if (left <= 0) {
    setWarn(0);
    releaseAll();
  } else setWarn(left <= WARN_MS ? Math.ceil(left / 1000) : 0);
}
function requestKeyboard() {
  if (shell && mode === 'wallpaper') shell.requestFocus();
}
export function releaseAll() {
  holds.clear();
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  if (shell && mode === 'edit') shell.releaseFocus();
}

const NON_TEXT = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image']);
function isTextField(el) {
  if (!el || el.nodeType !== 1) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  return el.tagName === 'INPUT' && !NON_TEXT.has(el.type);
}

// 선택된 입력란이 화면에서 사라지면(focusout 이 오지 않는다) 보류가 남아 편집 모드가 끝나지 않으므로, 잡고 있는 동안 확인한다
let fieldWatch = null;
document.addEventListener('focusin', (e) => {
  if (!isTextField(e.target)) return;
  hold('text-field');
  clearInterval(fieldWatch);
  fieldWatch = setInterval(() => {
    if (holds.has('text-field') && isTextField(document.activeElement)) return;
    clearInterval(fieldWatch);
    release('text-field');
  }, 1000);
});
document.addEventListener('focusout', () => {
  setTimeout(() => {
    if (!isTextField(document.activeElement)) release('text-field');
  }, 0);
});
document.addEventListener('pointerdown', (e) => {
  if (isTextField(e.target) || (e.target.closest && e.target.closest('[data-keyboard]'))) requestKeyboard();
}, true);

// 편집 모드 동안의 조작(누름 · 끌기 · 휠 · 키 입력)은 15초를 처음부터 다시 센다
for (const type of ['pointerdown', 'pointermove', 'wheel', 'keydown']) {
  window.addEventListener(type, () => { lastActive = Date.now(); }, { capture: true, passive: true });
}

// 편집 모드에서 위젯 바깥(위젯 사이 틈 · 배너 · 배경)을 누르면 바탕화면으로 돌아간다.
// (바탕화면 모드에서 hitmap.js 가 보내는 가짜 누름은 isTrusted 가 false 라 여기서 무시된다)
document.addEventListener('pointerdown', (e) => {
  if (mode !== 'edit' || !e.isTrusted || e.button !== 0) return;
  if (e.target.closest && e.target.closest(APP_AREA)) return;
  if (holding(KEEP_ON_OUTSIDE)) return;
  releaseAll();
}, true);
