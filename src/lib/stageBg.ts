// 미리보기의 배경. 피팅룸(배경 장면) · 그림 배경(기본은 홈 버섯 집) · 흰색 · 검은색 · 직접 올린 그림 가운데 하나를 고른다.
// 고른 것과 올린 그림은 이 브라우저에만 둔다(localStorage `pb_stage_bg_v1`). 서버에 보내지 않는다.
//  · 올린 그림은 긴 변 1000px 로 줄여 JPEG 로 담는다 — localStorage 는 5MB 남짓이고 프리셋과 나눠 쓴다(원본을 그대로 담으면 한두 장에 찬다).
//  · 여덟 장까지. 담지 못하면(용량) 없던 일로 하고 알린다.
import { useSyncExternalStore } from 'react'

export interface StageBgImage { id: string; src: string }
export interface StageBg { sel: string; images: StageBgImage[] }   // sel = 'room' | 'white' | 'black' | 'system'(시스템 테마 — 라이트 #f7f2ec · 다크 카드 색) | 캐시샵 배경(cs0~cs4) | 올린 그림의 id

// 캐시샵 배경(public/stagebg). 게임 캐시샵(리마스터) 미리보기의 배경 다섯 장
// (UI.wz UICashShop.img/avatarView/layer:preview_back0~4, 516×512 — 원본 그대로 무손실 WebP). 짝인 preview_cover 는 위아래 가장자리를
// 게임 창 색으로 흐리는 테두리라 넣지 않는다. ground = 그림 위에서 캐릭터가 딛는 줄(세 장의 바닥이 모두 이 줄), top · bottom = 그림 밖을 채우는 색.
// 맵 배경(home-* — 메이플 홈의 버섯집 1층 · 유랑자의 거처 앞 나무 데크)도 같은 꼴로 이 목록에 있다 — parser scripts/stagebg-build.cjs 가 게임 맵을 잘라 만든다
// (516×512, 바닥 줄 362 를 그 자리의 발판 · 그림의 바닥 윗선에 맞춘다)
// 순서 = 고르기 칸 순서: 그림 배경(캐시샵 셋 · 맵) → 흰 사다리 · 검은 사다리 — 사다리 둘은 바로 뒤의 흰색 · 검은색 · 시스템과 이어 놓는다(사용자 지시)
export interface CashBg { id: string; label: string; src: string; top: string; bottom: string }
export const CASH_BG_W = 516, CASH_BG_H = 512, CASH_BG_GROUND = 362
export const CASH_BGS: CashBg[] = [
  { id: 'cs0', label: '버섯 집', src: '/stagebg/cs0.webp', top: '#26b2ff', bottom: '#ccd7e6' },
  { id: 'cs1', label: '숲', src: '/stagebg/cs1.webp', top: '#2c8bb5', bottom: '#08233c' },
  { id: 'cs2', label: '선술집', src: '/stagebg/cs2.webp', top: '#a68d7f', bottom: '#100b07' },
  { id: 'home-mush', label: '홈 버섯 집', src: '/stagebg/home-mush.webp', top: '#ccaa77', bottom: '#554433' },
  { id: 'home-wander-out', label: '홈 거처 앞', src: '/stagebg/home-wander-out.webp', top: '#66ddee', bottom: '#bbdd22' },
  { id: 'cs3', label: '흰 사다리', src: '/stagebg/cs3.webp', top: '#ffffff', bottom: '#ffffff' },
  { id: 'cs4', label: '검은 사다리', src: '/stagebg/cs4.webp', top: '#292a2a', bottom: '#292a2a' },
]
// 파일이 있을 때만(dev) 고를 수 있다 — 한 번만 본다
let cashOn: Promise<boolean> | null = null
export const cashBgsOn = () => (cashOn ??= fetch(CASH_BGS[0].src, { method: 'HEAD' }).then((r) => r.ok).catch(() => false))
export const STAGE_BG_MAX = 8
const KEY = 'pb_stage_bg_v1'
// 기본 배경 = 홈 버섯 집(사용자 지시 — 처음 오는 사람 · 꾸민 적 없는 프리셋 칸(배경 값이 없는 옛 저장소의 칸 포함) · 배경이 담기지 않은 광장 글). 배경 값이 없는
// 꾸민 옛 프리셋만 그동안 보던 피팅룸 그대로다(ShopContext 의 `snapBgOf` — 미리보기, 프리셋 카드, 비교 칸이 같은 규칙)
export const DEFAULT_BG = 'home-mush'
const DEFAULT: StageBg = { sel: DEFAULT_BG, images: [] }
// 없는 값(지운 그림 · 오래된 값)은 기본 배경
const validSel = (sel: unknown, images: StageBgImage[]): string => typeof sel === 'string' && (['room', 'white', 'black', 'system'].includes(sel) || CASH_BGS.some((c) => c.id === sel) || images.some((i) => i.id === sel)) ? sel : DEFAULT_BG

let state: StageBg | null = null
const subs = new Set<() => void>()
function read(): StageBg {
  if (state) return state
  state = DEFAULT
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null') as StageBg | null
    if (v && typeof v.sel === 'string' && Array.isArray(v.images)) {
      const images = v.images.filter((i) => i && typeof i.id === 'string' && typeof i.src === 'string').slice(0, STAGE_BG_MAX).map((i) => ({ id: i.id, src: i.src }))
      state = { sel: validSel(v.sel, images), images }
    }
  } catch { /* 저장소를 못 쓰면 기본 배경 */ }
  return state
}
// 담지 못하면 false(그때는 바꾸지 않는다)
function write(next: StageBg): boolean {
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { return false }
  state = next
  subs.forEach((fn) => fn())
  return true
}
const subscribe = (fn: () => void) => { subs.add(fn); return () => { subs.delete(fn) } }

// 서버와 첫 그리기에서는 기본 배경이고, 화면이 뜬 뒤에 저장된 것으로 바뀐다.
export function useStageBg(): StageBg { return useSyncExternalStore(subscribe, read, () => DEFAULT) }
export function getStageBg(): StageBg { return read() }
// 프리셋마다 배경이 다르다(ShopContext 가 프리셋을 고를 때 그 프리셋의 값으로 부른다 — Snapshot.bg)
export function setStageBg(sel: string) { const s = read(), v = validSel(sel, s.images); if (s.sel !== v) write({ ...s, sel: v }) }
// 카드(프리셋) 배경 그리기용 — 그 값이 아직 쓸 수 있는지(지운 그림 · 값 없음이면 기본 배경)
export const stageSelOf = (sel: string | undefined): string => validSel(sel, read().images)
export function removeStageBg(id: string) {
  const s = read()
  write({ sel: s.sel === id ? DEFAULT_BG : s.sel, images: s.images.filter((i) => i.id !== id) })
}

function shrink(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      const k = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight)), w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k))
      const c = document.createElement('canvas')
      c.width = w; c.height = h
      const g = c.getContext('2d')
      if (!g) { reject(new Error('canvas')); return }
      g.fillStyle = '#fff'; g.fillRect(0, 0, w, h)   // 투명한 그림은 흰 바탕으로
      g.drawImage(img, 0, 0, w, h)
      resolve(c.toDataURL('image/jpeg', 0.82))
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image')) }
    img.src = url
  })
}
// 그림을 올려 맨 뒤에 붙이고 그것을 고른다(select=false 면 미리보기 배경은 그대로 — 코디 프로필 창이 제 배경으로만 쓴다).
// 돌려주는 값: 올린 그림의 id · 'full' = 여덟 장이 찼다 · 'bad' = 그림이 아니다 · 'store' = 담을 자리가 없다
export async function addStageBg(file: File, select = true): Promise<{ id: string } | 'full' | 'bad' | 'store'> {
  const s = read()
  if (s.images.length >= STAGE_BG_MAX) return 'full'
  let src: string
  try { src = await shrink(file) } catch { return 'bad' }
  const id = `c${Date.now().toString(36)}`
  return write({ sel: select ? id : read().sel, images: [...read().images, { id, src }] }) ? { id } : 'store'
}
