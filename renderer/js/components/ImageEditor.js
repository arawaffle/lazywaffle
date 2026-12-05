// 앱의 이미지 편집은 모두 같은 모양이다 (배너 · 배경 · 날짜 칸 이미지 · 일기 사진).
//   ImageField : 미리보기(실제 영역 비율) + [이미지 선택 · 편집 · 제거] 버튼 줄 + 아래에 그 이미지만의 설정
//   ImageEditor: 실제 영역과 같은 비율의 틀 안에서 끌어서 위치, 휠/슬라이더로 확대(=크롭), 맞춤 방식. 초기화 · 취소 · 적용
import { html, useState, useRef, useSize, capture } from '../lib.js';
import { setSetting } from '../actions.js';
import { Popup } from './Popup.js';
import { Segmented, Range } from './controls.js';
import { Icon } from './icons.js';
import { ImageSurface, useNaturalSize, imageLayout } from './Fill.js';

const AREA_SELECTOR = { banner: '.banner', background: '.content' };
const CENTER = { zoom: 1, cx: 0.5, cy: 0.5 };
export const FITS = [{ value: 'cover', label: '영역 채우기' }, { value: 'contain', label: '전체 보기' }];

/** 실제 영역(배너 · 배경)의 가로/세로 비율 */
export function areaAspect(path) {
  const el = document.querySelector(AREA_SELECTOR[path]);
  const r = el && el.getBoundingClientRect();
  return r && r.width && r.height ? r.width / r.height : 16 / 9;
}

/** 편집한 결과 그대로의 작은 미리보기 (aspect: 실제 영역의 가로/세로 비율) */
export function ImagePreview({ fill, aspect, plain }) {
  const ref = useRef(null);
  const box = useSize(ref);
  const nat = useNaturalSize(fill.image);
  return html`<div class="img-preview" ref=${ref} style=${{ aspectRatio: aspect.toFixed(4), width: `min(100%, ${(6 * aspect).toFixed(2)}rem)` }}>
    <${ImageSurface} fill=${fill} box=${box} nat=${nat} plain=${plain} />
  </div>`;
}

/** 이미지 고르기 칸: preview(이미지가 있을 때의 미리보기) · 버튼 줄 · children(그 이미지만의 설정) */
export function ImageField({ preview, has, busy, onPick, onEdit, onRemove, children }) {
  return html`<div class="img-field">
    <div class="img-field-preview">${has ? preview : html`<span class="img-empty muted">이미지 없음</span>`}</div>
    <div class="btn-row img-field-actions">
      <button type="button" class="btn btn-sm" onClick=${onPick} disabled=${busy}><${Icon} name="image" size=${14} /> ${busy ? '여는 중…' : has ? '다른 이미지' : '이미지 선택'}</button>
      ${has && html`<button type="button" class="btn btn-sm" onClick=${onEdit}><${Icon} name="edit" size=${14} /> 편집</button>
        <button type="button" class="btn btn-sm btn-danger-ghost" onClick=${onRemove}><${Icon} name="trash" size=${14} /> 제거</button>`}
    </div>
    ${has && children && html`<div class="img-field-controls">${children}</div>`}
  </div>`;
}

/**
 * path: 'banner' | 'background' (설정에 바로 저장)
 * 또는 onApply(fill) + aspect(가로/세로 비율) + title — 다른 곳의 이미지(날짜 칸 이미지 · 일기 사진). popover: 위젯 옆에 띄울 위치
 * plain: 빈 곳을 흐린 배경 없이 (실제로 그렇게 그려지는 곳) · fits/defaultFit: 고를 수 있는 맞춤 방식과 초기값
 */
export function ImageEditor({ path, fill, onClose, onApply, aspect, title, popover, plain, fits = FITS, defaultFit = 'cover' }) {
  const ar = aspect || areaAspect(path);
  const nat = useNaturalSize(fill.image);
  const [view, setView] = useState(() => fill.view || { zoom: 1, cx: (fill.posX ?? 50) / 100, cy: (fill.posY ?? 50) / 100 });
  const [fit, setFit] = useState(fill.fit || defaultFit);
  const frameRef = useRef(null);
  const box = useSize(frameRef);
  const draft = { ...fill, fit, view };

  function startPan(e) {
    if (e.button !== 0 || !nat) return;
    e.preventDefault();
    const el = e.currentTarget;
    capture(el, e);
    const lay = imageLayout(nat, box, draft);
    const sx = e.clientX;
    const sy = e.clientY;
    const start = view;
    const move = (ev) => {
      setView({
        ...start,
        cx: Math.min(1, Math.max(0, start.cx - (ev.clientX - sx) / lay.W)),
        cy: Math.min(1, Math.max(0, start.cy - (ev.clientY - sy) / lay.H)),
      });
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  }

  function onKey(e) {
    const step = e.shiftKey ? 0.05 : 0.01;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (d) {
      e.preventDefault();
      setView((v) => ({ ...v, cx: Math.min(1, Math.max(0, v.cx + d[0])), cy: Math.min(1, Math.max(0, v.cy + d[1])) }));
    } else if (e.key === '+' || e.key === '=' || e.key === '-') {
      e.preventDefault();
      setView((v) => ({ ...v, zoom: Math.min(4, Math.max(1, v.zoom + (e.key === '-' ? -0.1 : 0.1))) }));
    }
  }

  const zoomPct = Math.round(view.zoom * 100);
  function apply() {
    const r = (n) => Math.round(n * 1000) / 1000;
    const next = { ...fill, fit, view: { zoom: r(view.zoom), cx: r(view.cx), cy: r(view.cy) } };
    if (onApply) onApply(next);
    else setSetting(path + '.fill', next);
    onClose();
  }

  return html`<${Popup} title=${title || (path === 'banner' ? '배너 이미지 편집' : '배경 이미지 편집')} onClose=${onClose} size="lg" backdropClose=${false} popover=${popover}
    className="ie-popup"
    footer=${html`<button type="button" class="btn btn-ghost" onClick=${() => { setView(CENTER); setFit(defaultFit); }}>
        <${Icon} name="reset" size=${14} /> 초기화</button>
      <span class="foot-space"></span>
      <button type="button" class="btn" onClick=${onClose}>취소</button>
      <button type="button" class="btn btn-primary" onClick=${apply}>적용</button>`}>
    <div class="ie-wrap">
      <div class="ie-frame" ref=${frameRef} style=${{ aspectRatio: ar.toFixed(4), width: `min(100%, ${(18 * ar).toFixed(2)}rem)` }}
        tabindex="0" role="application" aria-label="이미지 위치 조절: 끌거나 방향키로 이동, +/- 로 확대"
        onPointerDown=${startPan} onKeyDown=${onKey}
        onWheel=${(e) => { e.preventDefault(); setView((v) => ({ ...v, zoom: Math.min(4, Math.max(1, v.zoom - Math.sign(e.deltaY) * 0.1)) })); }}>
        <${ImageSurface} fill=${draft} box=${box} nat=${nat} plain=${plain} />
        <span class="ie-grid" aria-hidden="true"></span>
      </div>
      <p class="field-hint ie-hint">끌어서 위치를 옮기고, 휠이나 확대 막대로 크기를 바꿉니다.</p>
      <div class="ie-controls">
        <${Segmented} label="맞춤" size="sm" value=${fit} onChange=${setFit} options=${fits} />
        <${Range} label="확대" value=${zoomPct} min=${100} max=${400} step=${5} suffix="%" onChange=${(v) => setView({ ...view, zoom: v / 100 })} />
      </div>
    </div>
  <//>`;
}
