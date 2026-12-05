// 업데이트 내역 창: 새 버전으로 업데이트한 뒤 처음 켤 때 한 번 (그 사이 바뀐 점만), 설정 › 일반의 '업데이트 내역'으로 언제든 (전체).
// 마우스만으로 읽고 닫을 수 있어 바탕화면 모드에서도 키보드(편집 모드)가 필요 없다.
import { html, useState, useEffect, useBus } from '../lib.js';
import { setSetting } from '../actions.js';
import { CHANGELOG, changesBetween, cmpVersion } from '../changelog.js';
import { IconButton } from './icons.js';

/** version: 지금 실행 중인 버전 (Electron 에서만) · seen: 마지막으로 내역을 본 버전 */
export function WhatsNew({ version, seen }) {
  const [view, setView] = useState(null); // { list, fresh }

  useEffect(() => {
    if (!version) return;
    // 새로 설치한 경우: 보여줄 '바뀐 점'이 없으므로 지금 버전을 본 것으로 둔다
    if (!seen) return setSetting('seenVersion', version);
    if (cmpVersion(seen, version) >= 0) return;
    const list = changesBetween(seen, version);
    if (list.length) setView({ list, fresh: true });
    else setSetting('seenVersion', version);
  }, [version]);

  useBus('whatsnew:open', () => setView({ list: CHANGELOG, fresh: false }));

  if (!view) return null;
  const close = () => {
    if (version && cmpVersion(seen, version) < 0) setSetting('seenVersion', version);
    setView(null);
  };
  // 뒷배경(반투명 검정)을 깔아 화면과 분리하고, 뒷배경을 누르면 닫힌다.
  // 창은 세 층: 머리(제목 · 닫기) | 내역(버전 줄 + 내용, 버전 줄 밑에 가는 선) | 꼬리(처음 켤 때만)
  return html`<div class="whats-new-layer" onMouseDown=${(e) => { if (e.target === e.currentTarget) close(); }}>
  <aside class="whats-new" role="dialog" aria-modal="true" aria-labelledby="wn-title">
    <header class="whats-new-head">
      <h2 id="wn-title" class="w-title">${view.fresh ? `v${version}(으)로 업데이트했습니다` : '업데이트 내역'}</h2>
      <${IconButton} icon="x" label="닫기" onClick=${close} />
    </header>
    <div class="whats-new-body">
      ${view.list.map((c) => html`<section class="wn-ver" key=${c.version}>
        <h3 class="wn-ver-head">
          <span class="num">v${c.version}</span>
          ${version && c.version === version && html`<span class="wn-now">지금 버전</span>`}
          ${c.date && html`<span class="wn-date num">${c.date}</span>`}
        </h3>
        <ul class="wn-list">${c.items.map((t) => html`<li>${t}</li>`)}</ul>
      </section>`)}
    </div>
    ${view.fresh && html`<footer class="whats-new-foot">
      <button type="button" class="btn btn-sm btn-ghost" onClick=${() => setView({ list: CHANGELOG, fresh: false })}>지난 내역도 보기</button>
      <button type="button" class="btn btn-sm btn-primary" onClick=${close}>확인</button>
    </footer>`}
  </aside>
  </div>`;
}
