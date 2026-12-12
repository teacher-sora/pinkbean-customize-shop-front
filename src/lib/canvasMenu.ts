// 우클릭 시 뜨는 가벼운 커스텀 메뉴(브라우저 기본 메뉴 대체). 바닐라 DOM — 컴포넌트/컨텍스트 결합 없음.
// 렌더 루프와 무관하고, 열릴 때만 DOM 노드 하나를 만든다 → 성능 영향 없음.
import { SAVE_SCALES, copyImage, getSaveScale, saveImage, setSaveScale } from './canvasExport'
import { viewH, viewW } from './viewport'

export interface CanvasMenuItem {
  label: string
  onClick: () => void
  danger?: boolean
}

let current: HTMLElement | null = null
let cleanup: (() => void) | null = null

// 캔버스 메뉴 액션 피드백용 경량 토스트(바닐라 — React 컨텍스트 결합 없음, 어느 컴포넌트에서도 동일).
// 앱 Toast.tsx 와 같은 모양. 카드처럼 컨텍스트를 구독하지 않는 곳에서도 쓰려고 DOM 으로 직접 띄운다.
let toastEl: HTMLElement | null = null
let toastT: ReturnType<typeof setTimeout> | null = null
export function flashToast (msg: string): void {
  if (!toastEl) {
    toastEl = document.createElement('div')
    Object.assign(toastEl.style, {
      position: 'fixed', bottom: '32px', left: '50%', zIndex: '10000',
      padding: '12px 22px', background: 'linear-gradient(100deg,#ec86ac,#b57bdb)', color: '#fff',
      border: '1.5px solid #fff', borderRadius: '999px', font: '600 13px system-ui, "Malgun Gothic", sans-serif',
      boxShadow: '0 10px 28px rgba(180,123,219,.38)', pointerEvents: 'none',
      transition: 'opacity .28s ease, transform .28s cubic-bezier(.22,.61,.36,1)',
      opacity: '0', transform: 'translate(-50%, 12px)',
    } as CSSStyleDeclaration)
    document.body.appendChild(toastEl)
  }
  toastEl.textContent = msg
  // 리플로우 강제 후 진입(첫 표시에도 트랜지션 적용).
  void toastEl.offsetWidth
  toastEl.style.opacity = '1'
  toastEl.style.transform = 'translate(-50%, 0)'
  if (toastT) clearTimeout(toastT)
  toastT = setTimeout(() => {
    if (toastEl) { toastEl.style.opacity = '0'; toastEl.style.transform = 'translate(-50%, 12px)' }
  }, 2000)
}

export function closeCanvasMenu (): void {
  if (cleanup) { cleanup(); cleanup = null }
  if (current) { current.remove(); current = null }
  // 혹시라도 이전에 누적된 메뉴 노드가 남아 있으면 모두 제거(안전망).
  document.querySelectorAll('[data-pb-canvas-menu]').forEach((n) => n.remove())
}

// centered=true: 화면 중앙에 큰 다이얼로그(모바일 롱프레스용, 뒤 마스크 없음).
//        false : 커서 옆 작은 컨텍스트 메뉴(데스크톱 우클릭용).
// head: 버튼들 위에 얹는 칸(이미지 메뉴의 배율 줄) — 눌러도 메뉴가 닫히지 않는다. 버튼과는 같은 구분선으로 가른다
export function openCanvasMenu (x: number, y: number, items: CanvasMenuItem[], opts?: { centered?: boolean; head?: HTMLElement }): void {
  closeCanvasMenu()
  const centered = !!opts?.centered
  const el = document.createElement('div')
  el.setAttribute('role', 'menu')
  el.setAttribute('data-pb-canvas-menu', '')
  el.oncontextmenu = (e) => e.preventDefault() // 메뉴 위에서 다시 우클릭해도 브라우저 기본 메뉴가 안 뜨게
  Object.assign(el.style, centered
    ? {
        position: 'fixed', zIndex: '9999', left: '50%', top: '50%',
        transform: 'translate(-50%,-50%) scale(.96)', width: 'min(320px, 84vw)', padding: '0', overflow: 'hidden',
        background: '#fff', border: '1px solid #efe8e0', borderRadius: '12px',
        boxShadow: '0 18px 50px rgba(42,37,33,.24)', font: '15px system-ui, "Malgun Gothic", sans-serif',
        color: '#2a2521', userSelect: 'none', opacity: '0',
        transition: 'opacity .14s ease, transform .14s cubic-bezier(.22,.61,.36,1)',
      } as unknown as CSSStyleDeclaration
    : {
        position: 'fixed', zIndex: '9999', minWidth: '176px', padding: '0', overflow: 'hidden',
        background: '#fff', border: '1px solid #e7ded4', borderRadius: '8px',
        boxShadow: '0 10px 30px rgba(42,37,33,.16)', font: '13px system-ui, "Malgun Gothic", sans-serif',
        color: '#2a2521', userSelect: 'none', left: '0px', top: '0px', opacity: '0',
        transition: 'opacity .1s ease',
      } as CSSStyleDeclaration)

  if (opts?.head) el.appendChild(opts.head)
  for (const [i, it] of items.entries()) {
    // 버튼 사이 구분선 — 양끝이 메뉴 테두리에 닿지 않는 짧은 선(사용자 지시 — 버튼마다 따로인 기능임이 보이게).
    // 여백은 버튼의 8px 하나뿐이다(메뉴 상자에는 여백이 없다 — 사용자 지시: 두 겹으로 깊었다)
    if (i || opts?.head) {
      const hr = document.createElement('div')
      hr.setAttribute('role', 'separator')
      Object.assign(hr.style, { height: '1px', margin: '0 8px', background: '#f1eae2' } as CSSStyleDeclaration)
      el.appendChild(hr)
    }
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = it.label
    Object.assign(b.style, centered
      ? {
          display: 'block', width: '100%', textAlign: 'center', padding: '8px',
          border: 'none', background: 'transparent', borderRadius: '0', cursor: 'pointer',
          font: 'inherit', fontWeight: '600', color: it.danger ? '#c0392b' : '#2a2521', whiteSpace: 'nowrap',
        } as unknown as CSSStyleDeclaration
      : {
          display: 'block', width: '100%', textAlign: 'left', padding: '8px',
          border: 'none', background: 'transparent', borderRadius: '0', cursor: 'pointer',
          font: 'inherit', color: it.danger ? '#c0392b' : '#2a2521', whiteSpace: 'nowrap',
        } as CSSStyleDeclaration)
    b.onmouseenter = () => { b.style.background = it.danger ? '#fdecea' : '#f6edf2' }
    b.onmouseleave = () => { b.style.background = 'transparent' }
    // 터치 하이라이트(누르는 느낌).
    b.addEventListener('touchstart', () => { b.style.background = it.danger ? '#fdecea' : '#f6edf2' }, { passive: true })
    b.onclick = () => { closeCanvasMenu(); it.onClick() }
    el.appendChild(b)
  }

  document.body.appendChild(el)
  current = el // ★ 반드시 대입 — 안 하면 closeCanvasMenu 가 노드를 못 지워 메뉴가 무한 누적된다.
  if (centered) {
    el.style.opacity = '1'
    el.style.transform = 'translate(-50%,-50%) scale(1)'
  } else {
    // 뷰포트 밖으로 나가지 않게 위치 보정.
    const r = el.getBoundingClientRect()
    const px = Math.min(x, viewW() - r.width - 8)
    const py = Math.min(y, viewH() - r.height - 8)
    el.style.left = Math.max(8, px) + 'px'
    el.style.top = Math.max(8, py) + 'px'
    el.style.opacity = '1'
  }

  // 바깥 클릭·스크롤·리사이즈·ESC·다른 우클릭 → 닫기.
  const onDown = (e: Event) => { if (!el.contains(e.target as Node)) closeCanvasMenu() }
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeCanvasMenu() }
  const onScroll = () => closeCanvasMenu()
  // 이번 우클릭이 만든 이벤트가 곧바로 닫지 않도록 다음 틱에 리스너 부착.
  setTimeout(() => {
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('contextmenu', onDown, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onScroll)
    window.addEventListener('keydown', onKey)
  }, 0)
  cleanup = () => {
    window.removeEventListener('pointerdown', onDown, true)
    window.removeEventListener('contextmenu', onDown, true)
    window.removeEventListener('scroll', onScroll, true)
    window.removeEventListener('resize', onScroll)
    window.removeEventListener('keydown', onKey)
  }
}

// 움짤 저장(미리보기만) — 늘 나온다(불러오는 중에도 — 그림이 준비되면 만든다). getBlob 이 한 바퀴 GIF 를 만든다(lib/gifExport).
// 지금 배경과 투명 바탕 둘 — GIF 는 반투명을 담지 못해 투명이면 이펙트의 번지는 빛이 딱딱해진다(gifExport 머리말).
export type GifMenu = { getBlob: (transparent: boolean, scale: number) => Promise<Blob | null> }
// 저장 그림을 만드는 함수 — scale = 저장 배율(정수, 도트 그대로 키운다. canvasExport.SAVE_SCALES)
export type ShotBlob = (scale: number) => Promise<Blob | null>

// 배율 줄 — [1배][2배][3배][4배] 와 그 배율로 저장될 크기(px). 고르면 그 자리에서 바뀌고 메뉴는 열린 채다.
// 고른 배율은 이 브라우저에 기억한다(canvasExport.setSaveScale) — 다음부터는 [이미지 저장] 한 번이면 그 크기다(사용자 지시: 꾹 누르기 / 원클릭 저장 그대로).
// 크기는 메뉴를 열 때 1배 그림을 한 번 만들어 잰다(줄 높이를 미리 잡아 두어 글자가 들어와도 밀리지 않는다).
const fine = () => typeof matchMedia !== 'undefined' && matchMedia('(hover: hover) and (pointer: fine)').matches
function scaleRow (centered: boolean, getBlob: ShotBlob, k0: number, onPick: (k: number) => void): HTMLElement {
  let k = k0, base: { w: number; h: number } | null = null
  const wrap = document.createElement('div')
  wrap.setAttribute('role', 'group'); wrap.setAttribute('aria-label', '저장 배율')
  Object.assign(wrap.style, { padding: '8px' } as CSSStyleDeclaration)
  const row = document.createElement('div')
  Object.assign(row.style, { display: 'flex', gap: '4px' } as CSSStyleDeclaration)
  const size = document.createElement('div')
  Object.assign(size.style, { height: '14px', lineHeight: '14px', marginTop: '6px', fontSize: centered ? '12px' : '11px', fontWeight: '500', color: '#a89e93', textAlign: 'center', fontVariantNumeric: 'tabular-nums' } as CSSStyleDeclaration)
  const btns = SAVE_SCALES.map((v) => {
    const b = document.createElement('button')
    b.type = 'button'; b.textContent = `${v}배`; b.title = v === 1 ? '게임 크기 그대로' : `게임 크기의 ${v}배`
    Object.assign(b.style, {
      flex: '1 1 0', minWidth: '0', height: centered ? '34px' : '26px', padding: '0', border: '1px solid #efe8e0', borderRadius: '6px', cursor: 'pointer',
      font: 'inherit', fontSize: centered ? '14px' : '12px', fontWeight: '600', transition: 'background-color .15s ease, color .15s ease, border-color .15s ease',
    } as CSSStyleDeclaration)
    b.onmouseenter = () => { if (fine() && v !== k) b.style.background = '#f6edf2' }
    b.onmouseleave = () => paint()
    b.onclick = () => { k = v; onPick(v); paint() }
    row.appendChild(b)
    return b
  })
  const paint = () => {
    btns.forEach((b, i) => {
      const on = SAVE_SCALES[i] === k
      b.style.background = on ? '#ec86ac' : '#fff'; b.style.borderColor = on ? '#ec86ac' : '#efe8e0'; b.style.color = on ? '#fff' : '#5c534b'
      b.setAttribute('aria-pressed', String(on))
    })
    size.textContent = base ? `${base.w * k} × ${base.h * k} px` : ''
  }
  paint()
  wrap.append(row, size)
  getBlob(1).then((b) => (b ? createImageBitmap(b) : null)).then((bm) => { if (!bm) return; base = { w: bm.width, h: bm.height }; bm.close(); paint() }).catch(() => {})
  return wrap
}

// 미리보기 캔버스 공용: 우클릭/롱프레스 → "이미지 복사 / 이미지 저장(/ 움짤 저장)" 메뉴(맨 위 배율 줄). getBlob 이 고른 배율로 내보내기 이미지를 만든다.
// centered=true 면 화면 중앙 큰 다이얼로그(모바일용).
// filename 은 함수로도 준다 — 그림이 준비된 뒤(불러오는 중에 눌렀으면 기다린 뒤) 그때의 이름으로 저장한다.
export function openImageMenu (x: number, y: number, getBlob: ShotBlob, filename: string | (() => string), centered?: boolean, gif?: GifMenu): void {
  const nameOf = typeof filename === 'function' ? filename : () => filename
  let k = getSaveScale()
  const shot = () => getBlob(k)
  const items: CanvasMenuItem[] = [
    { label: '이미지 복사', onClick: async () => flashToast((await copyImage(shot)) ? '이미지를 복사했어요' : '이미지 복사에 실패했어요') },
    { label: '이미지 저장', onClick: async () => { const r = await saveImage(shot, nameOf); if (r !== 'cancel') flashToast(r === 'saved' ? '이미지를 저장했어요' : '이미지 저장에 실패했어요') } },
  ]
  // 만드는 데 몇 초 걸릴 수 있어 시작할 때 알린다
  const saveGif = async (transparent: boolean) => { flashToast('GIF를 만들고 있어요'); const r = await saveImage(() => gif!.getBlob(transparent, k), nameOf, 'gif'); if (r !== 'cancel') flashToast(r === 'saved' ? 'GIF를 저장했어요' : 'GIF 저장에 실패했어요') }
  if (gif) items.push({ label: 'GIF 저장', onClick: () => saveGif(false) }, { label: '투명 GIF 저장', onClick: () => saveGif(true) })
  openCanvasMenu(x, y, items, { centered, head: scaleRow(!!centered, getBlob, k, (v) => { k = v; setSaveScale(v) }) })
}

// 요소에 "우클릭(데스크톱·안드로이드) + 롱프레스(iOS 등 터치)" 를 모두 걸어 이미지 메뉴를 띄운다.
// 반환값은 해제 함수. 렌더와 무관한 이벤트 리스너만 붙이므로 성능 영향 없음.
// opts.hold = false: 터치 길게 누르기로 메뉴를 열지 않는다(우클릭 메뉴만) — 그 요소의 길게 누르기를 다른 동작(프리셋 끌기)이 쓸 때
// gif = GIF 메뉴, 또는 메뉴를 열 때 알아보는 함수(목록 '아이템' 보기 — 그 아이템이 제 애니메이션을 갖는지 데이터를 받아야 안다. 없으면 GIF 칸을 넣지 않는다)
export type GifProbe = GifMenu | (() => Promise<GifMenu | null | undefined>)
export function bindImageMenu (el: HTMLElement, getBlob: ShotBlob, filename: string | (() => string), gifIn?: GifProbe, opts?: { hold?: boolean }): () => void {
  let probed: Promise<GifMenu | undefined> | null = null
  const withGif = (open: (g?: GifMenu) => void) => {
    if (typeof gifIn !== 'function') { open(gifIn); return }
    probed ??= gifIn().then((g) => g ?? undefined, () => undefined) // 한 번만 알아본다
    void probed.then(open)
  }
  // 터치 위주 기기(모바일)면 롱프레스 → 중앙 큰 다이얼로그. 마우스면 우클릭 → 커서 옆 작은 메뉴.
  const coarse = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)')?.matches
  // 우클릭: 마우스 기기에서만 메뉴를 연다. 터치 기기(안드로이드)는 롱프레스 타이머가 중앙 다이얼로그를 열고,
  // 여기선 네이티브 메뉴만 막는다(둘 다 열려 중복되는 걸 방지).
  const onCtx = (e: MouseEvent) => { e.preventDefault(); if (!coarse) { const x = e.clientX, y = e.clientY; withGif((gif) => openImageMenu(x, y, getBlob, filename, false, gif)) } }
  el.addEventListener('contextmenu', onCtx)
  // 롱프레스 시 iOS 네이티브 콜아웃/이미지 드래그·선택(영역 드래그)을 막고 우리 메뉴로 대체.
  el.style.setProperty('-webkit-touch-callout', 'none')
  el.style.setProperty('-webkit-user-select', 'none')
  el.style.setProperty('user-select', 'none')
  el.style.setProperty('-webkit-user-drag', 'none')
  el.setAttribute('draggable', 'false')
  const onDrag = (e: Event) => e.preventDefault() // 이미지 드래그 시작 자체를 차단
  el.addEventListener('dragstart', onDrag)

  if (opts?.hold === false) return () => { el.removeEventListener('contextmenu', onCtx); el.removeEventListener('dragstart', onDrag) }

  // 터치 롱프레스 직접 감지(iOS Safari 는 롱프레스에 contextmenu 를 안 쏜다).
  let timer: ReturnType<typeof setTimeout> | null = null
  let sx = 0, sy = 0, fired = false
  const clear = () => { if (timer) { clearTimeout(timer); timer = null } }
  const onStart = (e: TouchEvent) => {
    if (e.touches.length !== 1) { clear(); return }
    const t = e.touches[0]; sx = t.clientX; sy = t.clientY; fired = false
    clear()
    timer = setTimeout(() => { fired = true; withGif((gif) => openImageMenu(sx, sy, getBlob, filename, true, gif)) }, 500) // ≈0.5초 꾹 → 중앙 다이얼로그
  }
  const onMove = (e: TouchEvent) => {
    const t = e.touches[0]; if (!t) return
    if (Math.abs(t.clientX - sx) > 10 || Math.abs(t.clientY - sy) > 10) clear() // 스크롤/스와이프면 취소
  }
  const onEnd = (e: TouchEvent) => { clear(); if (fired) e.preventDefault() } // 메뉴 떴으면 뒤따르는 유령 클릭 억제
  el.addEventListener('touchstart', onStart, { passive: true })
  el.addEventListener('touchmove', onMove, { passive: true })
  el.addEventListener('touchend', onEnd)
  el.addEventListener('touchcancel', clear, { passive: true })

  return () => {
    el.removeEventListener('contextmenu', onCtx)
    el.removeEventListener('dragstart', onDrag)
    el.removeEventListener('touchstart', onStart)
    el.removeEventListener('touchmove', onMove)
    el.removeEventListener('touchend', onEnd)
    el.removeEventListener('touchcancel', clear)
    clear()
  }
}
