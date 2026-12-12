// 모델(캐릭터) → "복사/저장용 이미지" 유틸. **우클릭 시점에만** 실행되므로 렌더 루프·성능에 영향 없음.
//
// ★ 복사 이미지의 **단일 규칙**. 우측 미리보기 · 광장/프리셋 카드 · 부위 카드 ·
//   염색 미리보기가 전부 modelShotBlob 하나로 만든다.
//   규칙:
//    1) 화면 픽셀을 가공하지 않고 합성 입력(placed)으로 **다시 그린다** — 카드가 작아도 결과가 같다.
//       가운데 기준은 화면과 같다(마네킹 중심 / 라이딩은 navel·메카).
//    2) 그림이 닿는 데(불투명 픽셀의 상자)까지만 자르고 사방에 조금만 남긴다(SHOT_PAD) → 이펙트가 한쪽에 커도 빈 곳이 없다.
//    3) 기본은 **게임 크기(1배)** — 게임 픽셀 하나가 이미지 픽셀 하나다(포토샵 등에서 1px 로 쓰려는 것, 사용자 지시).
//       메뉴 맨 위 배율 줄에서 2 ~ 4배를 고르면 도트를 그대로(번지지 않게) 그 배수로 키워 낸다(사용자 지시 — 원하는 크기로).
//       고른 배율은 이 브라우저에 기억한다(SAVE_SCALE_KEY) — 다음부터 [이미지 저장] 한 번이면 그 크기다.
//    4) **배경은 투명**이다. ⚠️ 투명을 모르는 곳에 붙여 넣으면(그림판·일부 메신저) 바탕이 검게 나올 수 있다.
// renderCharacter 가 CORS 로 이미지를 로드해 그리므로 taint 되지 않는다 → getImageData / toBlob 이 동작한다.
import type { PlacedLayer } from './core/assemble'
import { computeModelPlacement } from './core/modelPlacement'
import type { ParticleDraw } from './core/particle'
import type { ChatDraw, ChatRef } from './core/chatUi'
import { renderCharacter, type EffectDraw } from './core/render'
import { defaultPresetName } from './shopData'

// 다시 그릴 때 필요한 것 = 화면에 그린 입력 그대로. center* 는 화면 렌더와 같은 값을 넘긴다.
export type ModelShot = {
  placed: PlacedLayer[]
  override?: Map<string, HTMLCanvasElement>
  effects?: EffectDraw[]
  particles?: ParticleDraw[] // 다 퍼진 한 장(particle.stillSim)
  chat?: ChatDraw            // 명찰 · 말풍선
  flip?: boolean
  centerX?: boolean; centerXOnly?: boolean; centerMount?: boolean // 라이딩 정렬(renderCharacter 옵션 그대로)
  centerDx?: number; centerDy?: number                            // 뒷모습 등 중심 오프셋(없으면 기본)
  lift?: number              // 캐릭터 전체를 올릴 만큼(월드 px, 위가 음수) — 부유
  chatT?: number             // 움직이는 이모티콘의 시각(ms)
  chatClock?: number         // 움직이는 명찰 · 칭호 · 훈장의 시계(ms). 없으면 첫 프레임
  chatWait?: boolean         // 움직이는 판의 프레임을 기다린다(움짤)
  chatRef?: ChatRef          // 명찰 · 말풍선 · 칭호 · 훈장의 기준점(동작 내내 같은 값, render.RenderOpts)
  ringFloor?: number         // 변신 그림을 올리거나 내릴 만큼 — 동작 전체로 잰 값(움짤). 없으면 그리는 한 프레임으로 잰다
}

// 다시 그리는 판(게임 픽셀, 몸통 가운데에서 사방 반씩). 가장 큰 이펙트(시즌 I 챌린저 문장)가 가운데에서 약 344칸까지 그려져
// 480(반 240)이면 잘렸다 — 1,150개 이펙트를 재서 넉넉히 잡는다. 결과 크기와는 무관(그림이 닿는 데까지 다시 자른다)
const SHOT_BOX = 960
export const SHOT_PAD = 4 // 그림 상자 둘레 여백(게임 픽셀)

// 합성 입력을 게임 크기(1배)로 다시 그린 판(SHOT_BOX)과, 그 판에서 불투명 픽셀이 닿는 상자. 그림이 없으면 null.
// 움짤 저장(lib/gifExport)도 프레임마다 이것으로 그린다 — 한 장 저장과 그리는 규칙이 같다.
// place 를 주면 그 판(상자 · 기준점, 게임 1배)에 그린다 — 배경이 있는 움짤이 미리보기 캔버스와 같은 판에 그려 미리보기 칸에 그대로 얹는다.
// 판 안에서 캐릭터가 딛는 자리(발 — 미리보기의 stageFloor 와 같은 점: 판 가로 가운데, 기준점 아래 21칸). 부유해도 바닥은 그대로다.
export const shotFoot = (shot: ModelShot): { x: number; y: number } => { const pl = shotPlace(shot); return { x: pl.box.w / 2, y: pl.anchor.y + 21 } }
export const shotPlace = (shot: ModelShot) => computeModelPlacement({ divW: SHOT_BOX, divH: SHOT_BOX, dpr: 1, margin: 1, fraction: 0, scale: 1, centerDx: shot.centerDx, centerDy: shot.centerDy })
export async function drawShot (shot: ModelShot, place?: { box: { w: number; h: number }; anchor: { x: number; y: number } }): Promise<{ c: HTMLCanvasElement; x0: number; y0: number; x1: number; y1: number } | null> {
  // 레이어가 없어도 이펙트만으로 그린 카드가 있다(펫 · 안드로이드 — 캐릭터 없이 그것만). 빈 그림은 아래 불투명 상자 검사가 거른다.
  if (!shot.placed.length && !shot.effects?.length && !shot.particles?.length && !shot.chat) return null
  const off = document.createElement('canvas')
  const pl = place ? { scale: 1, ...place } : shotPlace(shot)
  try {
    await renderCharacter(off, shot.placed, {
      scale: pl.scale, box: pl.box, anchor: shot.lift ? { x: pl.anchor.x, y: pl.anchor.y + shot.lift } : pl.anchor, flip: shot.flip,
      centerX: shot.centerX, centerXOnly: shot.centerXOnly, centerMount: shot.centerMount,
      override: shot.override, effects: shot.effects, particles: shot.particles, chat: shot.chat, chatT: shot.chatT, chatClock: shot.chatClock, chatWait: shot.chatWait, chatRef: shot.chatRef, ringFloor: shot.ringFloor,
    })
  } catch { return null }
  const w = off.width, h = off.height
  const sctx = off.getContext('2d')
  if (!w || !h || !sctx) return null
  // 불투명 픽셀의 상자.
  let x0 = w, y0 = h, x1 = -1, y1 = -1
  try {
    const data = sctx.getImageData(0, 0, w, h).data
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] > 8) {
          if (x < x0) x0 = x
          if (x > x1) x1 = x
          if (y < y0) y0 = y
          y1 = y
        }
      }
    }
  } catch { return null } // 혹시라도 taint 면 조용히 포기
  if (x1 < 0) return null
  return { c: off, x0, y0, x1, y1 }
}

// 저장 배율(메뉴 맨 위 배율 줄). 정수 배만 — 도트 하나가 정확히 k × k px 가 된다
export const SAVE_SCALES = [1, 2, 3, 4] as const
const SAVE_SCALE_KEY = 'pb_save_scale_v1'
export function getSaveScale (): number {
  try { const v = Number(localStorage.getItem(SAVE_SCALE_KEY)); return (SAVE_SCALES as readonly number[]).includes(v) ? v : 1 } catch { return 1 }
}
export function setSaveScale (k: number): void { try { localStorage.setItem(SAVE_SCALE_KEY, String(k)) } catch { /* 저장소를 못 쓰면 이번만 */ } }

// 판 c 의 (sx, sy, w, h) 칸을 k 배로 키워 PNG 로 — 도트 그대로(번짐 없이). 바탕은 칠하지 않는다(투명)
export function scaledPng (c: HTMLCanvasElement, k = 1, sx = 0, sy = 0, w = c.width, h = c.height): Promise<Blob | null> {
  const out = document.createElement('canvas')
  out.width = w * k; out.height = h * k
  const ctx = out.getContext('2d')!
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(c, sx, sy, w, h, 0, 0, w * k, h * k)
  return new Promise((res) => out.toBlob((b) => res(b), 'image/png'))
}

export async function modelShotBlob (shot: ModelShot, scale = 1): Promise<Blob | null> {
  const d = await drawShot(shot)
  if (!d) return null
  const bw = d.x1 - d.x0 + 1 + SHOT_PAD * 2, bh = d.y1 - d.y0 + 1 + SHOT_PAD * 2
  return scaledPng(d.c, scale, d.x0 - SHOT_PAD, d.y0 - SHOT_PAD, bw, bh)
}

// 지금 미리보기의 그림 재료(우클릭 저장과 같은 것). 미리보기(PreviewModel, 화면에 하나)가 등록하고 코디 프로필(lib/profileCard)이 쓴다.
// 불러오는 중이면 첫 그림을 기다린다(등록한 쪽이 기다려 준다).
let previewShot: (() => Promise<ModelShot | null>) | null = null
export const setPreviewShot = (f: typeof previewShot): void => { previewShot = f }
export const getPreviewShot = (): Promise<ModelShot | null> => (previewShot ? previewShot() : Promise.resolve(null))

// 클립보드에 PNG 복사. getBlob 은 Promise<Blob> 을 반환해 ClipboardItem 에 그대로 넘긴다
// (사용자 제스처 유지 — Safari 포함).
export async function copyImage (getBlob: () => Promise<Blob | null>): Promise<boolean> {
  try {
    const item = new ClipboardItem({ 'image/png': (async () => {
      const b = await getBlob(); if (!b) throw new Error('no blob'); return b
    })() })
    await navigator.clipboard.write([item])
    return true
  } catch { return false }
}

// 파일 이름에 못 쓰는 글자(윈도우 \ / : * ? " < > |, 제어 문자)는 _ 로, 앞뒤 공백 · 끝의 점은 지운다. 남는 것이 없으면 ''.
export const fileSafe = (name: string): string => name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().replace(/\.+$/, '')
// 프리셋의 저장 이름 — 프리셋 이름, 비었거나 못 쓰는 글자뿐이면 그 프리셋 번호의 기본 이름(코디 N — 사용자 지시)
export const presetFileName = (name: string | undefined, i: number): string => fileSafe(name ?? '') || defaultPresetName(i)

// PNG(움짤은 GIF, 코디 프로필 카드는 JPEG) 파일로 저장 — 브라우저의 다운로드로 내려받는다(사용자 지시). 그래서
//  · 브라우저 다운로드 기록(크롬 오른쪽 위 다운로드 목록)에 남는다. 'showSaveFilePicker'(파일 시스템 API)로 직접 쓰면 남지 않았다.
//  · 같은 이름 · 형식의 파일이 이미 있으면 브라우저가 이름 끝에 (1), (2) … 를 붙인다(크롬 · 엣지 · 파이어폭스). 페이지는 사용자의 폴더를
//    볼 수 없어 이 일은 브라우저만 할 수 있다.
//  · 위치를 고르고 싶으면 브라우저 설정의 '다운로드 전에 각 파일의 저장 위치 확인'을 켜면 저장 창이 뜬다.
// 반환: 'saved' 내려받기 시작 · 'error' 그림을 못 만들었다.
// filename 이 함수면 그림을 다 만든 뒤에 부른다(불러오는 중에 눌러도 그때의 프리셋 이름으로).
// 휴대폰(터치)에서는 내려받기 대신 공유 창에 파일을 넘긴다 — 웹은 갤러리에 직접 쓸 수 없고, 공유 창의 '이미지 저장'(iOS) · 갤러리 · 포토(안드로이드)가
// 사진 앱에 넣는다(사용자 지시 — 브라우저 내려받기 폴더가 아니라 갤러리에). 공유를 못 쓰거나(데스크톱 · 옛 브라우저) 막히면(눌러서 시간이 오래 지난 뒤 등)
// 예전처럼 내려받는다. 사용자가 공유 창을 닫으면 'cancel'(알림을 띄우지 않는다).
const touchDevice = () => typeof matchMedia !== 'undefined' && matchMedia('(hover: none), (pointer: coarse)').matches
export async function saveImage (getBlob: () => Promise<Blob | null>, filename: string | (() => string), kind: 'png' | 'gif' | 'jpg' = 'png'): Promise<'saved' | 'cancel' | 'error'> {
  try {
    const b = await getBlob(); if (!b) return 'error'
    const base = fileSafe(typeof filename === 'function' ? filename() : filename) || 'pinkbean' // 부르는 쪽이 이름을 정한다(프리셋은 presetFileName) — 여기는 마지막 안전망
    const name = base.endsWith(`.${kind}`) ? base : `${base}.${kind}`
    if (touchDevice() && typeof navigator.share === 'function' && typeof File !== 'undefined') {
      const file = new File([b], name, { type: kind === 'gif' ? 'image/gif' : kind === 'jpg' ? 'image/jpeg' : 'image/png' })
      if (navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file] }); return 'saved' } catch (e) {
          if ((e as DOMException)?.name === 'AbortError') return 'cancel'
          // NotAllowedError 등 — 아래 내려받기로
        }
      }
    }
    const url = URL.createObjectURL(b)
    const a = document.createElement('a')
    a.href = url; a.download = name
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 30000) // 내려받기가 시작될 때까지 주소를 살려 둔다
    return 'saved'
  } catch { return 'error' }
}
