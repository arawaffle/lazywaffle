// 바탕화면 모드에서 앱이 마우스를 받아야 하는 영역(위젯 · 팝업 · 버튼 등)을 메인 프로세스에 알린다.
// 이 영역 밖의 빈 곳(위젯 사이 틈 · 배너 · 배경)에서 시작한 클릭은 탐색기로 넘어가서, 일반 바탕화면처럼
// 아이콘을 끌어서 선택할 수 있다. Alt 를 누른 채 끌면 위젯 위에서도 선택된다 (main.js appOwnsClick).
// 메인 프로세스의 마우스 훅은 클릭 순간 바로 판단해야 하므로(렌더러에 물어볼 수 없음) 영역을 미리 보내 둔다.
// (편집 모드에서 이 영역 밖을 누르면 바탕화면으로 돌아가는 것도 같은 목록을 쓴다 — focus.js)
import { APP_AREA as OWNED } from './focus.js';

const shell = window.desk || null;

// 이 상태에서는 화면 전체를 앱이 받는다 (스티커 · 바로가기 편집 중)
const ALL = '.app.is-sticker-edit';

let last = '';
let timer = 0;

function measure() {
  timer = 0;
  const all = !!document.querySelector(ALL);
  const rects = [];
  if (!all) {
    for (const el of document.querySelectorAll(OWNED)) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) rects.push([Math.floor(r.left), Math.floor(r.top), Math.ceil(r.right), Math.ceil(r.bottom)]);
    }
  }
  const key = JSON.stringify([all, rects]);
  if (key === last) return;
  last = key;
  shell.setHitMap({ all, rects });
}

// requestAnimationFrame 은 창이 가려지거나 숨으면 멈추므로 타이머로 묶는다 (변화가 몰려도 50ms 에 한 번)
function schedule() {
  if (!timer) timer = setTimeout(measure, 50);
}

if (shell && shell.setHitMap) {
  // 화면 구성이 바뀔 때(팝업 열고 닫기 · 레이아웃 · 설정 창 이동 등)마다 다시 잰다. 바뀐 게 없으면 보내지 않는다
  new MutationObserver(schedule).observe(document.documentElement, {
    subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'],
  });
  window.addEventListener('resize', schedule);
  // 애니메이션 · 전환처럼 DOM 변화 없이 자리가 바뀌는 경우를 위한 안전망
  setInterval(schedule, 2000);
  schedule();

  // 앱이 우클릭을 받겠다고 한 동안(일정 복사 중) 바탕화면 모드의 우클릭: 그 자리 요소에 contextmenu 를 보낸다
  if (shell.onRightPress) {
    shell.onRightPress((p) => {
      const x = Number(p && p.x) || 0;
      const y = Number(p && p.y) || 0;
      const el = document.elementFromPoint(x, y) || document.documentElement;
      el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: x, clientY: y }));
    });
  }
  // 빈 곳 클릭을 탐색기로 넘겼을 때: 앱은 그 클릭을 받지 못하므로 '바깥을 눌렀다'만 알려 열린 팝오버 등이 닫히게 한다.
  // (어떤 위젯도 반응하지 않도록 문서 최상위에 보낸다)
  if (shell.onDesktopPress) {
    shell.onDesktopPress(() => {
      document.documentElement.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse' }));
    });
  }
}
