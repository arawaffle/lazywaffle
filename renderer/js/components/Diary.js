// 한톳일기장: 하루 한 편의 그림일기. 위에는 사진(여러 장이면 메모처럼 화살표 · 점으로 넘기는 슬라이드), 아래에는 600자까지의 글.
// 사진 틀은 높이 100~200px, 사진은 틀 높이에 맞추고 넘치는 너비는 가운데 기준으로 잘린다 (사진마다 편집기로 위치 · 확대).
// 사진이 없으면 글만 보인다. 날씨 · 기분은 이모지로 고르고, 글자 꾸밈은 굵게 · 기울임 · 밑줄만 된다.
// 쓴 날은 캘린더 날짜 옆에 기분 · 날씨 아이콘이 생기고, 누르면 여기서 그날 일기를 연다 (bus 'diary:show').
// 머리의 화살표로 쓴 일기를 앞뒤로 넘겨 보고, '통계'에서 달마다 쓴 날과 가장 많았던 기분 · 날씨를 본다.
import { html, useState, useEffect, useRef, useMemo, cx, useBus, useNow, useSize } from '../lib.js';
import { useApp } from '../store.js';
import { saveDiary, deleteDiary } from '../actions.js';
import { pickAndCopyImage, storeImage } from '../storage.js';
import { ymd, parse, pad, addMonths, monthMatrix, fmtKoDate, WEEK_KO } from '../util/date.js';
import { Confirm, popoverPlacement } from './Popup.js';
import { Icon, IconButton } from './icons.js';
import { ImageSurface, useNaturalSize } from './Fill.js';
import { ImageEditor } from './ImageEditor.js';

const MAX_CHARS = 600;
const MAX_IMAGES = 10;
const IMAGE_MAX = 1600; // 긴 변 (px)

export const WEATHERS = [
  { v: 'sunny', e: '☀️', label: '맑음' },
  { v: 'partly', e: '⛅', label: '구름 조금' },
  { v: 'cloudy', e: '☁️', label: '흐림' },
  { v: 'rain', e: '🌧️', label: '비' },
  { v: 'storm', e: '⛈️', label: '천둥 번개' },
  { v: 'snow', e: '☃️', label: '눈' },
  { v: 'wind', e: '🌬️', label: '바람' },
  { v: 'fog', e: '🌫️', label: '안개' },
];
export const MOODS = [
  { v: 'great', e: '😆', label: '최고' },
  { v: 'good', e: '🙂', label: '좋음' },
  { v: 'love', e: '🥰', label: '설렘' },
  { v: 'calm', e: '😌', label: '평온' },
  { v: 'meh', e: '😐', label: '그저 그럼' },
  { v: 'tired', e: '😪', label: '피곤' },
  { v: 'sad', e: '😢', label: '슬픔' },
  { v: 'angry', e: '😠', label: '화남' },
];
export const find = (list, v) => list.find((x) => x.v === v) || null;

/* ───────── 글: 굵게 · 기울임 · 밑줄과 줄바꿈만 남긴다 ───────── */
const ALLOWED = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'BR', 'DIV', 'P']);
const DROP = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'IFRAME', 'OBJECT']);
function sanitize(dirty) {
  const doc = new DOMParser().parseFromString(`<body>${dirty || ''}</body>`, 'text/html');
  const walk = (node) => {
    [...node.childNodes].forEach((child) => {
      if (child.nodeType === 3) return;
      if (child.nodeType !== 1 || DROP.has(child.tagName)) return child.remove();
      walk(child);
      if (!ALLOWED.has(child.tagName)) return child.replaceWith(...child.childNodes);
      [...child.attributes].forEach((a) => child.removeAttribute(a.name));
    });
  };
  walk(doc.body);
  return doc.body.innerHTML;
}
const hasText = (h) => /\S/.test(new DOMParser().parseFromString(`<body>${h || ''}</body>`, 'text/html').body.textContent || '');

/* ───────── 사진 (images: [{ src, fit?, view? }]) ───────── */
const PHOTO_FITS = [{ value: 'height', label: '높이 맞춤' }, { value: 'cover', label: '영역 채우기' }, { value: 'contain', label: '전체 보기' }];
const photoFill = (p) => ({ type: 'image', image: p.src, fit: p.fit || 'height', view: p.view || { zoom: 1, cx: 0.5, cy: 0.5 } });

/** 사진 틀의 가로/세로 비율 — 읽기 화면의 틀과 같게 (높이 = 위젯 높이의 40%, 100~200px · 너비 = 글 칸 너비) */
function frameAspect(el) {
  const widget = el && el.closest('.w-diary');
  if (!widget) return 2;
  const h = Math.min(200, Math.max(100, widget.clientHeight * 0.4));
  return Math.max(0.5, el.clientWidth / h);
}

/** 틀 안 사진 한 장 (편집기와 같은 계산으로 그린다) */
function Photo({ photo, className, label }) {
  const ref = useRef(null);
  const box = useSize(ref);
  const nat = useNaturalSize(photo.src);
  return html`<div ref=${ref} class=${cx('dy-photo', className)} role="img" aria-label=${label}>
    <${ImageSurface} fill=${photoFill(photo)} box=${box} nat=${nat} plain />
  </div>`;
}

/* ───────── 사진 슬라이드 (메모 즐겨찾기 슬라이드와 같은 화살표 · 점) ───────── */
function PhotoSlider({ images }) {
  const [at, setAt] = useState(0);
  const [dir, setDir] = useState(0);
  const i = Math.min(at, images.length - 1);
  const many = images.length > 1;
  const show = (j, d) => {
    setDir(d);
    setAt(j);
  };
  const go = (n) => show((i + n + images.length) % images.length, n);
  return html`<div class="dy-photos" aria-roledescription=${many ? '슬라이드' : undefined} aria-label="사진"
      onKeyDown=${(e) => {
        if (!many) return;
        if (e.key === 'ArrowLeft') { e.stopPropagation(); go(-1); }
        if (e.key === 'ArrowRight') { e.stopPropagation(); go(1); }
      }}>
    <div class="dy-photo-frame">
      <${Photo} key=${images[i].src + i} photo=${images[i]} className=${cx(dir > 0 && 'slide-next', dir < 0 && 'slide-prev')} label=${`사진 ${i + 1}/${images.length}`} />
    </div>
    ${many && html`<div class="memo-dots dy-dots" role="group" aria-label="사진 고르기">
      <button type="button" class="memo-arrow" aria-label="이전 사진" onClick=${() => go(-1)}><${Icon} name="chev-left" size=${14} /></button>
      ${images.map((p, j) => html`<button type="button" key=${p.src + j} class=${cx('memo-dot', j === i && 'is-on')} aria-label=${`${j + 1}번째 사진`}
        aria-current=${j === i ? 'true' : undefined} onClick=${() => show(j, j > i ? 1 : j < i ? -1 : 0)}></button>`)}
      <button type="button" class="memo-arrow" aria-label="다음 사진" onClick=${() => go(1)}><${Icon} name="chev-right" size=${14} /></button>
    </div>`}
  </div>`;
}

/** 날짜: 위젯이 좁으면 '12.6' 처럼 짧게 (CSS 가 둘 중 하나를 보인다) */
function DateText({ date }) {
  const d = parse(date);
  return html`<strong class="dy-date"><span class="dy-date-long">${fmtKoDate(date)}</span><span class="dy-date-short num" aria-hidden="true">${d.getMonth() + 1}.${d.getDate()}</span></strong>`;
}

/** 날짜 · 날씨 · 기분 한 줄 */
function DayLine({ date, weather, mood, children }) {
  const w = find(WEATHERS, weather);
  const m = find(MOODS, mood);
  return html`<p class="dy-day">
    <${DateText} date=${date} />
    ${w && html`<span class="dy-emo" title=${`날씨: ${w.label}`} role="img" aria-label=${`날씨 ${w.label}`}>${w.e}</span>`}
    ${m && html`<span class="dy-emo" title=${`기분: ${m.label}`} role="img" aria-label=${`기분 ${m.label}`}>${m.e}</span>`}
    ${children && html`<span class="dy-day-tools">${children}</span>`}
  </p>`;
}

/* ───────── 읽기 ───────── */
function DiaryRead({ date, entry, today, onWrite, onDelete }) {
  if (!entry) {
    return html`<div class="dy-sheet dy-empty">
      <p class="dy-day"><${DateText} date=${date} /></p>
      <p class="empty">${date > today ? '아직 오지 않은 날입니다.' : '이 날은 일기를 쓰지 않았습니다.'}</p>
      ${date <= today && html`<button type="button" class="btn btn-primary btn-sm" data-keyboard onClick=${onWrite}>
        <${Icon} name="edit" size=${13} /> ${date === today ? '오늘 일기 쓰기' : '이 날 일기 쓰기'}</button>`}
    </div>`;
  }
  const images = entry.images || [];
  return html`<article class=${cx('dy-sheet', !images.length && 'no-photo')} aria-label=${`${fmtKoDate(date)} 일기`}>
    ${images.length > 0 && html`<${PhotoSlider} key=${date} images=${images} />`}
    <${DayLine} date=${date} weather=${entry.weather} mood=${entry.mood}>
      <${IconButton} icon="edit" size=${14} label="일기 고치기" data-keyboard onClick=${onWrite} />
      <${IconButton} icon="trash" size=${14} label="일기 삭제" onClick=${onDelete} />
    <//>
    <div class="dy-paper"><div class="dy-text" dangerouslySetInnerHTML=${{ __html: sanitize(entry.html) }}></div></div>
  </article>`;
}

/* ───────── 쓰기 ───────── */
/** 커서가 글 처음부터 몇 번째 글자 뒤에 있는지 (줄바꿈은 세지 않는다) */
function caretOffset(el) {
  const sel = document.getSelection();
  if (!sel.rangeCount || !el.contains(sel.focusNode)) return null;
  const r = document.createRange();
  r.selectNodeContents(el);
  r.setEnd(sel.focusNode, sel.focusOffset);
  return r.toString().length;
}
/** caretOffset 자리에 커서를 둔다 (모르면 글 끝) */
function setCaret(el, offset) {
  const r = document.createRange();
  r.selectNodeContents(el);
  r.collapse(false);
  if (offset !== null) {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let left = offset;
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (left <= n.length) {
        r.setStart(n, left);
        r.collapse(true);
        break;
      }
      left -= n.length;
    }
  }
  const sel = document.getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
}
const TOOLS = [
  { cmd: 'bold', label: '굵게', text: 'B', cls: 'tool-b' },
  { cmd: 'italic', label: '기울임', text: 'I', cls: 'tool-i' },
  { cmd: 'underline', label: '밑줄', text: 'U', cls: 'tool-u' },
];

function EmojiPick({ label, list, value, onChange }) {
  return html`<div class="dy-pick" role="radiogroup" aria-label=${label}>
    <span class="dy-pick-label">${label}</span>
    <span class="dy-pick-list">
      ${list.map((x) => html`<button type="button" key=${x.v} role="radio" aria-checked=${String(value === x.v)} title=${x.label} aria-label=${x.label}
        class=${cx('dy-emo-btn', value === x.v && 'is-on')} onClick=${() => onChange(value === x.v ? null : x.v)}>${x.e}</button>`)}
    </span>
  </div>`;
}

function DiaryEditor({ date, entry, diaries, today, onDone, onCancel, dirtyRef }) {
  const ref = useRef(null);
  const snap = useRef(null);
  const composing = useRef(false);
  const [day, setDay] = useState(date);
  const [images, setImages] = useState(entry ? entry.images || [] : []);
  const [weather, setWeather] = useState(entry ? entry.weather || null : null);
  const [mood, setMood] = useState(entry ? entry.mood || null : null);
  const [count, setCount] = useState(0); // 글자 수
  const [editing, setEditing] = useState(null); // { i, aspect, placement } — 사진 편집기
  const [active, setActive] = useState({});
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const touch = () => { dirtyRef.current = true; };

  const measure = () => ref.current.textContent.length;
  /** 입력 직전 상태(글 + 커서 자리)를 기억해 둔다 — 넘친 입력을 정확히 그 한 번만 되돌리려고 (브라우저 '되돌리기'는 여러 글자를 한꺼번에 지운다) */
  function snapshot() {
    snap.current = { html: ref.current.innerHTML, caret: caretOffset(ref.current) };
  }
  /** 600자를 넘긴 입력은 직전 상태로 되돌린다. 한글처럼 조합 중인 글자는 조합이 끝난 뒤 본다 */
  function enforce() {
    if (composing.current) return;
    let c = measure();
    if (c > MAX_CHARS && snap.current) {
      setNote(`${MAX_CHARS}자까지 쓸 수 있습니다.`);
      ref.current.innerHTML = snap.current.html;
      setCaret(ref.current, snap.current.caret);
      c = measure();
    } else if (c < MAX_CHARS) setNote(''); // 꽉 찬 동안은 넘친 입력을 알린 글을 그대로 둔다
    setCount(c);
  }

  useEffect(() => {
    ref.current.innerHTML = sanitize(entry ? entry.html : '');
    setCount(measure());
    if (!entry) ref.current.focus();
    const onSel = () => {
      if (!ref.current || !ref.current.contains(document.getSelection().anchorNode)) return;
      const st = {};
      TOOLS.forEach((t) => { try { st[t.cmd] = document.queryCommandState(t.cmd); } catch { /* 무시 */ } });
      setActive(st);
    };
    document.addEventListener('selectionchange', onSel);
    return () => document.removeEventListener('selectionchange', onSel);
  }, []);

  async function addImages(blobs) {
    const files = blobs.filter((b) => b && /^image\/(png|jpeg|webp|gif)$/.test(b.type)).slice(0, MAX_IMAGES - images.length);
    if (!files.length) return;
    setBusy(true);
    try {
      const urls = [];
      for (const b of files) {
        const url = await storeImage(b, IMAGE_MAX);
        if (url) urls.push({ src: url });
      }
      setImages((v) => [...v, ...urls].slice(0, MAX_IMAGES));
      touch();
    } finally {
      setBusy(false);
    }
  }
  async function pickImage() {
    setBusy(true);
    try {
      const url = await pickAndCopyImage(IMAGE_MAX);
      if (url) {
        setImages((v) => [...v, { src: url }].slice(0, MAX_IMAGES));
        touch();
      }
    } finally {
      setBusy(false);
    }
  }
  const moveImage = (i, d) => setImages((v) => {
    const j = i + d;
    if (j < 0 || j >= v.length) return v;
    const next = [...v];
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  });

  /** 사진 편집기: 위젯이 작으면 위젯 옆에 띄운다 */
  function editImage(i, el) {
    const paper = el.closest('.dy-editor').querySelector('.dy-paper');
    const widget = el.closest('.w-diary');
    setEditing({ i, aspect: frameAspect(paper), placement: widget ? popoverPlacement(widget, 24, 26) : null });
  }

  function exec(cmd) {
    ref.current.focus();
    document.execCommand(cmd, false, null);
    setActive((st) => ({ ...st, [cmd]: document.queryCommandState(cmd) }));
    touch();
  }

  function save() {
    const clean = hasText(ref.current.innerHTML) ? sanitize(ref.current.innerHTML) : '';
    if (!clean && !images.length) {
      setNote('글이나 사진을 넣어 주세요.');
      return;
    }
    saveDiary(day, { html: clean, images, weather, mood }, entry ? date : day);
    dirtyRef.current = false;
    onDone(day);
  }

  const taken = day !== date && diaries[day];
  return html`<form class="dy-editor" aria-label="일기 쓰기" onSubmit=${(e) => { e.preventDefault(); save(); }}>
    <div class="dy-ed-top">
      <input type="date" class="input input-sm dy-ed-date" value=${day} max=${today} required aria-label="일기 날짜"
        onChange=${(e) => { if (e.currentTarget.value) { setDay(e.currentTarget.value); touch(); } }} />
    </div>
    ${taken && html`<p class="field-hint dy-warn" role="status">이 날 일기가 이미 있습니다. 저장하면 지금 쓴 글로 바뀝니다.</p>`}

    <div class="dy-ed-photos" aria-label=${`사진 ${images.length}/${MAX_IMAGES}장`}
      onDragOver=${(e) => { if ([...e.dataTransfer.items].some((x) => x.type.startsWith('image/'))) e.preventDefault(); }}
      onDrop=${(e) => { e.preventDefault(); addImages([...e.dataTransfer.files]); }}>
      ${images.map((p, i) => html`<figure class="dy-thumb" key=${p.src + i}>
        <button type="button" class="dy-thumb-face" aria-label=${`사진 ${i + 1} 편집`} title="편집" onClick=${(e) => editImage(i, e.currentTarget)}>
          <${Photo} photo=${p} label=${`사진 ${i + 1}`} />
        </button>
        <span class="dy-thumb-tools">
          ${i > 0 && html`<button type="button" class="dy-thumb-btn" aria-label=${`사진 ${i + 1} 앞으로`} title="앞으로" onClick=${() => { moveImage(i, -1); touch(); }}><${Icon} name="chev-left" size=${11} /></button>`}
          <button type="button" class="dy-thumb-btn" aria-label=${`사진 ${i + 1} 빼기`} title="빼기" onClick=${() => { setImages((v) => v.filter((_, j) => j !== i)); touch(); }}><${Icon} name="x" size=${11} /></button>
        </span>
      </figure>`)}
      ${images.length < MAX_IMAGES && html`<button type="button" class="dy-thumb dy-thumb-add" disabled=${busy} onClick=${pickImage}
        title="사진 넣기 (끌어다 놓거나 붙여 넣어도 됩니다)" data-keyboard>
        <${Icon} name="image" size=${16} /><span>${images.length ? '더 넣기' : '사진 넣기'}</span>
      </button>`}
    </div>

    <div class="dy-picks">
      <${EmojiPick} label="날씨" list=${WEATHERS} value=${weather} onChange=${(v) => { setWeather(v); touch(); }} />
      <${EmojiPick} label="기분" list=${MOODS} value=${mood} onChange=${(v) => { setMood(v); touch(); }} />
    </div>

    <div class="dy-ed-tools" role="toolbar" aria-label="글자 꾸밈">
      ${TOOLS.map((t) => html`<button type="button" key=${t.cmd} class=${cx('tool', t.cls, active[t.cmd] && 'is-on')} aria-label=${t.label} title=${t.label}
        aria-pressed=${String(!!active[t.cmd])} onMouseDown=${(e) => e.preventDefault()} onClick=${() => exec(t.cmd)}><span aria-hidden="true">${t.text}</span></button>`)}
    </div>
    <div class="dy-paper dy-paper-edit" onMouseDown=${(e) => {
      // 줄 노트의 빈 곳을 눌러도 글 끝에서 이어 쓴다
      if (e.target !== e.currentTarget) return;
      e.preventDefault();
      ref.current.focus();
      setCaret(ref.current, null);
    }}>
      <div ref=${ref} class="dy-text dy-input" contenteditable="true" role="textbox" aria-multiline="true"
        aria-label=${`일기 내용 (${MAX_CHARS}자까지)`}
        onBeforeInput=${(e) => {
          if (composing.current) return;
          snapshot();
          // 여러 글자를 한 번에 넣는 입력(자동 완성 · 받아쓰기 등)은 통째로 되돌리지 않고 남은 자리만큼만 넣는다 (붙여 넣기와 같게)
          if (e.inputType !== 'insertText' || !e.data || e.data.length < 2) return;
          const sel = document.getSelection();
          const room = MAX_CHARS - measure() + (sel.rangeCount && ref.current.contains(sel.anchorNode) ? sel.toString().length : 0);
          if (e.data.length <= room) return;
          e.preventDefault();
          if (room > 0) document.execCommand('insertText', false, e.data.slice(0, room));
          setNote(`${MAX_CHARS}자까지 쓸 수 있습니다.`);
        }}
        onInput=${() => { touch(); enforce(); }}
        onCompositionStart=${() => { snapshot(); composing.current = true; }}
        onCompositionEnd=${() => { composing.current = false; enforce(); }}
        onPaste=${(e) => {
          e.preventDefault();
          const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'));
          if (files.length) return addImages(files);
          const room = MAX_CHARS - ref.current.textContent.length;
          const text = e.clipboardData.getData('text/plain').replace(/\r/g, '');
          if (room <= 0 || !text) return setNote(`${MAX_CHARS}자까지 쓸 수 있습니다.`);
          snapshot();
          document.execCommand('insertText', false, text.slice(0, room));
        }}
        onDrop=${(e) => {
          // 다른 곳의 서식 있는 글이 끌려 들어오지 않게: 사진은 사진 칸으로, 글은 글자만
          e.preventDefault();
          const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'));
          if (files.length) return addImages(files);
          const text = e.dataTransfer.getData('text/plain');
          if (text) snapshot();
          if (text) document.execCommand('insertText', false, text.slice(0, Math.max(0, MAX_CHARS - ref.current.textContent.length)));
        }}
        onKeyDown=${(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
        }}></div>
      ${!count && html`<span class="dy-placeholder" aria-hidden="true">오늘 있었던 일을 적어 보세요</span>`}
    </div>

    <div class="dy-ed-foot">
      <span class=${cx('dy-count num', note && 'is-warn')} role="status" aria-live="polite">
        ${note || html`${count}/${MAX_CHARS}자`}
      </span>
      <button type="button" class="btn btn-sm" onClick=${onCancel}>취소</button>
      <button type="submit" class="btn btn-primary btn-sm" disabled=${busy}>저장</button>
    </div>
    ${editing && images[editing.i] && html`<${ImageEditor} fill=${photoFill(images[editing.i])} aspect=${editing.aspect} popover=${editing.placement}
      title="일기 사진 편집" plain fits=${PHOTO_FITS} defaultFit="height" onClose=${() => setEditing(null)}
      onApply=${(f) => { setImages((v) => v.map((p, j) => (j === editing.i ? { src: p.src, fit: f.fit, view: f.view } : p))); touch(); }} />`}
  </form>`;
}

/* ───────── 달마다 작성 통계: 달력 · 가장 많았던 날씨와 기분 · 지금까지 쓴 편수 ───────── */
/** 그 달에 가장 많이 고른 하나 { ...item, n } — 같은 수면 더 최근에 고른 것 */
function topOf(list, dates, diaries, key) {
  const counts = {};
  const last = {};
  dates.forEach((d) => {
    const v = diaries[d][key];
    if (!v) return;
    counts[v] = (counts[v] || 0) + 1;
    if (!last[v] || d > last[v]) last[v] = d;
  });
  const best = Object.keys(counts).sort((a, b) => counts[b] - counts[a] || (last[b] > last[a] ? 1 : -1))[0];
  const item = best && find(list, best);
  return item ? { ...item, n: counts[best] } : null;
}

function TopPick({ title, item }) {
  return html`<div class="dy-st-top">
    <dt>${title}</dt>
    <dd>${item ? html`<span class="dy-st-top-emo" aria-hidden="true">${item.e}</span>
      <span class="dy-st-top-label">${item.label}</span>
      <span class="dy-st-top-n muted num">${item.n}일</span>` : html`<span class="muted">고른 날이 없습니다</span>`}</dd>
  </div>`;
}

function DiaryStats({ diaries, today, weekStart, ym, onMonth, onPick }) {
  const prefix = `${ym.year}-${pad(ym.month + 1)}-`;
  const dates = useMemo(() => Object.keys(diaries).filter((d) => d.startsWith(prefix)), [diaries, prefix]);
  const weeks = useMemo(() => monthMatrix(ym.year, ym.month, weekStart), [ym.year, ym.month, weekStart]);
  const total = Object.keys(diaries).length;
  return html`<div class="dy-stats">
    <div class="dy-st-nav">
      <${IconButton} icon="chev-left" label="이전 달" onClick=${() => onMonth(-1)} />
      <strong class="num" aria-live="polite">${ym.year}년 ${ym.month + 1}월</strong>
      <${IconButton} icon="chev-right" label="다음 달" onClick=${() => onMonth(1)} />
    </div>
    <section class="dy-st-cal" aria-label=${`쓴 날 달력, ${dates.length}일`}>
      <div class="dy-st-week dy-st-wd" aria-hidden="true">
        ${weeks[0].map((d) => html`<span key=${d}>${WEEK_KO[parse(d).getDay()]}</span>`)}
      </div>
      ${weeks.map((week) => html`<div class="dy-st-week" key=${week[0]}>
        ${week.map((d) => {
          if (parse(d).getMonth() !== ym.month) return html`<span key=${d} class="dy-st-day is-other" aria-hidden="true"></span>`;
          const e = diaries[d] || null;
          const m = e && find(MOODS, e.mood);
          const w = e && find(WEATHERS, e.weather);
          return html`<button type="button" key=${d} class=${cx('dy-st-day', e && 'is-on', d === today && 'is-today')} onClick=${() => onPick(d)}
              aria-label=${`${fmtKoDate(d)}${e ? ` 일기${m ? ', 기분 ' + m.label : ''}${w ? ', 날씨 ' + w.label : ''}` : ', 일기 없음'}`}>
            <span class="dy-st-num num">${+d.slice(8)}</span>
            ${e && html`<span class="dy-st-mark" aria-hidden="true">${m ? m.e : ''}${w ? w.e : ''}</span>`}
          </button>`;
        })}
      </div>`)}
    </section>
    <dl class="dy-st-tops">
      <${TopPick} title="가장 많은 기분" item=${topOf(MOODS, dates, diaries, 'mood')} />
      <${TopPick} title="가장 많은 날씨" item=${topOf(WEATHERS, dates, diaries, 'weather')} />
    </dl>
    <p class="dy-st-foot muted">지금까지 쓴 일기 <strong class="num">${total}</strong>편</p>
  </div>`;
}

/* ───────── 위젯 ───────── */
export function Diary() {
  const { diaries, settings } = useApp();
  const today = ymd(useNow(60000));
  const [date, setDate] = useState(today);
  const [view, setView] = useState('read'); // read | edit | stats
  const [ym, setYm] = useState(() => ({ year: +today.slice(0, 4), month: +today.slice(5, 7) - 1 }));
  const [confirm, setConfirm] = useState(null); // { type: 'delete' } | { type: 'leave', date }
  const dirtyRef = useRef(false);
  const written = useMemo(() => Object.keys(diaries).sort(), [diaries]);
  const entry = diaries[date] || null;
  const prevDate = [...written].reverse().find((d) => d < date) || null;
  const nextDate = written.find((d) => d > date) || null;

  function open(d) {
    setDate(d);
    setYm({ year: +d.slice(0, 4), month: +d.slice(5, 7) - 1 });
    setView('read');
  }
  // 캘린더의 동그라미: 쓰던 일기가 있으면 버릴지 먼저 묻는다
  useBus('diary:show', (d) => {
    if (view === 'edit' && dirtyRef.current) setConfirm({ type: 'leave', date: d });
    else open(d);
  });
  const write = () => {
    dirtyRef.current = false;
    setView('edit');
  };
  const cancel = () => {
    dirtyRef.current = false;
    setView('read');
  };

  return html`<section class="widget w-diary" aria-labelledby="dy-title"
      onKeyDown=${(e) => {
        if (view !== 'read' || e.target.closest('input, textarea, [contenteditable="true"]')) return;
        if (e.key === 'ArrowLeft' && prevDate) open(prevDate);
        if (e.key === 'ArrowRight' && nextDate) open(nextDate);
      }}>
    <header class="dy-head">
      <h2 class="w-title" id="dy-title">한톳일기장</h2>
      ${view === 'read' && html`<div class="dy-nav" role="group" aria-label="쓴 일기 넘기기">
        <${IconButton} icon="chev-left" label=${prevDate ? `이전 일기 (${fmtKoDate(prevDate)})` : '이전 일기 없음'} disabled=${!prevDate} onClick=${() => open(prevDate)} />
        <button type="button" class="btn btn-ghost btn-sm dy-today" disabled=${date === today} onClick=${() => open(today)}>오늘</button>
        <${IconButton} icon="chev-right" label=${nextDate ? `다음 일기 (${fmtKoDate(nextDate)})` : '다음 일기 없음'} disabled=${!nextDate} onClick=${() => open(nextDate)} />
      </div>`}
      <div class="dy-tools">
        ${view !== 'edit' && html`<button type="button" class=${cx('btn btn-sm', view === 'stats' ? 'btn-primary' : 'btn-ghost')} aria-pressed=${String(view === 'stats')}
          onClick=${() => setView(view === 'stats' ? 'read' : 'stats')} title="달마다 쓴 날 · 날씨 · 기분 통계">
          <${Icon} name="chart" size=${14} /><span class="dy-tool-text"> 통계</span></button>`}
      </div>
    </header>

    <div class="dy-body">
      ${view === 'read' && html`<${DiaryRead} date=${date} entry=${entry} today=${today} onWrite=${write} onDelete=${() => setConfirm({ type: 'delete' })} />`}
      ${view === 'edit' && html`<${DiaryEditor} key=${date} date=${date} entry=${entry} diaries=${diaries} today=${today} dirtyRef=${dirtyRef}
        onDone=${open} onCancel=${cancel} />`}
      ${view === 'stats' && html`<${DiaryStats} diaries=${diaries} today=${today} weekStart=${settings.weekStart} ym=${ym}
        onMonth=${(n) => setYm((v) => addMonths(v.year, v.month, n))} onPick=${open} />`}
    </div>

    ${confirm && confirm.type === 'delete' && html`<${Confirm} title="일기 삭제" danger confirmLabel="삭제" message=${`${fmtKoDate(date)} 일기를 삭제할까요?`}
      onConfirm=${() => { deleteDiary(date); setConfirm(null); }} onCancel=${() => setConfirm(null)} />`}
    ${confirm && confirm.type === 'leave' && html`<${Confirm} title="쓰던 일기" confirmLabel="버리고 보기"
      message=${`저장하지 않은 일기가 있습니다. 버리고 ${fmtKoDate(confirm.date)} 일기를 볼까요?`}
      onConfirm=${() => { dirtyRef.current = false; open(confirm.date); setConfirm(null); }} onCancel=${() => setConfirm(null)} />`}
  </section>`;
}
