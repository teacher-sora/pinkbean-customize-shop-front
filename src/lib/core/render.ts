// Canvas compositing for assembled characters. Pure client-side; once sprites
// are preloaded, rendering (main canvas + every thumbnail) does zero network IO.
//
// The character is NOT bbox-centered. Instead the body navel
// (world 0,0) is nailed to a FIXED canvas coordinate inside a fixed world box,
// so the body never shifts when hair/hats/weapons change extent. All scaling is
// integer (x1/x2/x3) with smoothing off and integer pixel snapping -> crisp dots.
import { drawChat, prepareChat, type ChatDraw, type ChatRef } from './chatUi'
import { drawParticles, type ParticleDraw } from './particle'
import { spriteUrl, type EffectGroup, type EffectMeta, type Vec } from './data'
import type { PlacedLayer } from './assemble'
import { LRU } from './lru'
import { ANDROID_DX } from './android'
import { canvasReadExact, rememberBytes } from './pngPixels'

// 다 받은 그림(디코딩된 채로 렌더러 메모리를 차지한다)은 최근에 쓴 IMAGE_MAX 장만 둔다 — 1200 장일 때 목록을 넘기면 렌더러가 400MB 를 넘었다(실측).
// 미리보기가 한 동작을 도는 데 쓰는 그림(이펙트 많은 코디도 수백 장 아래)보다 넉넉해야 돌 때마다 다시 받지 않는다
const IMAGE_MAX = 500
const imageCache = new LRU<Promise<HTMLImageElement>>(IMAGE_MAX)

// cors=false(기본): 일반 렌더용. crossOrigin 없이 로드(drawImage 는 tainted 라도 OK).
// cors=true: 염색용. getImageData(픽셀리드)가 필요해 CORS 로 로드해야 하는데, Cloudflare 는 Vary:Origin 을
//   사실상 무시하고 캐시한다 → no-Origin 으로 먼저 캐시된 응답(ACAO 없음)이 crossOrigin 요청에도 서빙돼
//   CORS 에러가 난다. 그래서 CORS 용은 별도 쿼리키(?cors=1)로 분리 → 항상 Origin 과 함께 요청되어
//   ACAO 가 포함된 별도 캐시 엔트리를 쓴다(일반 렌더 캐시는 오염되지 않음).
// loadImage 가 받는 주소. 화면의 <img> 가 같은 그림을 보여 주면 이 주소(와 cors 면 crossOrigin="anonymous")를 쓴다 —
// 주소가 다르면 이미 화면에 뜬 그림을 캔버스용으로 한 번 더 받는다(이모티콘 고르기 → 말풍선)
export function imageSrc(pngRel: string, cors = false): string {
  const base = spriteUrl(pngRel)
  return cors ? base + (base.includes('?') ? '&' : '?') + 'cors=1' : base
}
// 다 받은 그림이 캐시에 있는가 — 기다리지 않고 바로 그릴 수 있는지 고를 때(캐시에서 밀려났으면 false)
export const imageLoaded = (pngRel: string, cors = false) => { const p = imageCache.peek(imageSrc(pngRel, cors)); return !!p && loaded.has(p) }
const loaded = new WeakSet<Promise<HTMLImageElement>>()

export function loadImage(pngRel: string, cors = false): Promise<HTMLImageElement> {
  if (!pngRel) return Promise.reject(new Error('no png')) // 일루전 표지 레이어(png '')는 받을 그림이 없다
  const src = imageSrc(pngRel, cors)
  let p = imageCache.get(src)
  if (!p) {
    const plain = () => new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image()
      if (cors) img.crossOrigin = 'anonymous' // src 설정 전에 지정해야 적용됨
      img.onload = () => resolve(img)
      img.onerror = () => reject(new Error(`load ${src}`))
      img.src = src
    })
    // 캔버스 읽기를 흔드는 브라우저(core/pngPixels)는 파일을 받아 바이트를 쥔 채 그 바이트로 그림을 만든다 — 염색이 쓸 원본 픽셀을
    // 다시 받지 않고 한가할 때 풀어 둔다. 받는 횟수는 같고, 그림은 같은 출처(blob)라 캔버스가 더럽혀지지 않는다. 보통 브라우저는 예전 그대로.
    const held = () => fetch(src, { mode: 'cors', credentials: 'same-origin' })
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`load ${src}`))))
      .then((buf) => new Promise<HTMLImageElement>((resolve, reject) => {
        const bytes = new Uint8Array(buf), url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }))
        const img = new Image()
        img.onload = () => { URL.revokeObjectURL(url); rememberBytes(img, bytes); resolve(img) }
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`load ${src}`)) }
        img.src = url
      }))
    const once = cors && !canvasReadExact() ? held : plain
    // 한 번 실패하면 잠깐 뒤 한 번 더 받는다. 그래도 실패하면 캐시에서 뺀다 — 실패한 Promise 를 캐시에 남기면
    // 순간적인 네트워크 끊김 한 번으로 그 그림이 든 코디가 새로고침 전까지 계속 빈 칸이 됐다(닉네임 불러오기의 빈 '기본' 카드).
    const made: Promise<HTMLImageElement> = once()
      .catch(() => new Promise((r) => setTimeout(r, 400)).then(once))
      .catch((e) => { if (imageCache.peek(src) === made) imageCache.delete(src); throw e })
    p = made
    made.then(() => { loaded.add(made) }, () => {})
    imageCache.set(src, p)
  }
  return p
}

// A single item-effect frame to composite (representative static frame). `z < 0` draws
// behind the body, `z >= 0` in front. The effect's `origin` is aligned to a character
// reference point (ox, oy) in world coords (navel = 0,0): topLeft = anchor + (ox,oy) - origin.
export interface EffectDraw { png: string; origin: { x: number; y: number }; z: number; ox: number; oy: number }

// Character reference points an effect can attach to (world coords; navel = (0,0)).
// foot = body sprite origin (-navel); brow = resolved head brow anchor.
// flip = 시선 반전(오른쪽을 본다) — 펫 자리처럼 캐릭터의 '왼쪽'에 늘 있어야 하는 것은 반전돼도 왼쪽에 남게 거꾸로 둔다. ground = 딛는 바닥(의자에 앉으면 의자가 딛는 줄)
// alone = 캐릭터 없이 그 아이템만 그리는 목록 카드(펫 · 변신 모습 로이드) — 펫 · 안드로이드 자리(pos 5 · 6)도 캐릭터가 서 있을 발 자리에 둔다
// core = 소울 자리(pos 7) — 서기 0프레임의 배꼽. 미리보기는 모든 프레임에 같은 값을 준다(동작과 상관없이 고정). 없으면 배꼽(한 장 그림은 같은 자리다)
// rideY = 탈것을 탔을 때 탈것의 바닥(assemble.groundOf 의 y) — 안드로이드 자리(pos 6)는 캐릭터 발이 아니라 이 줄에 선다(사용자 지시, 조립형 안드로이드와 같다)
export interface EffectAnchors { foot: Vec; brow: Vec; navel?: Vec; core?: Vec; flip?: boolean; ground?: Vec; alone?: boolean; rideY?: number }

// Pick the STATIC representative effect frame for a given action (falls back to the
// `default` group, then repGroup). One frame only — effects never animate.
// Attach point is data-driven by the effect group's `pos` (Effect/ItemEff.wz):
//   pos === 1 → brow (head);  else (pos 0 / absent) → foot.
// Verified against the game across all 959 standing effects (pos ∈ {none,0,1};
// none/0 → foot, 1 → brow). No per-effect offset. (Other actions may carry pos 2/3 —
// map those when those actions are added.)
// Which frame is showing at `elapsed` ms given per-frame delays (looping). elapsed=0 → frame 0.
function frameAtElapsed(delays: number[], elapsed: number): number {
  if (!delays || delays.length <= 1) return 0
  const ds = delays.map((d) => Math.max(20, d || 100))
  const total = ds.reduce((a, b) => a + b, 0)
  let t = ((elapsed % total) + total) % total
  for (let i = 0; i < ds.length; i++) { t -= ds[i]; if (t < 0) return i }
  return ds.length - 1
}
// 캐시 이펙트(이펙트 부위)는 pos 4 도 쓴다 — 허리(배꼽)에 붙는다(호영 꼬리). pos 3 은 발과 같다(땅 위 동반자).
// pos 5 = 펫 자리(펫 부위 — parser pet-build.py): 캐릭터의 **늘 왼쪽**(시선과 상관없이 — 사용자 지시), 바닥에서 PET_DX 만큼. 안드로이드(늘 오른쪽, core/android ANDROID_DX 60)와 대칭으로 벌린다
// pos 6 = 안드로이드 자리(변신 모습 로이드 — Morph 의 서기 그림, parser android-build.py): 조립형 안드로이드와 같은 자리(늘 오른쪽, 바닥에서 ANDROID_DX)
// pos 7 = 소울 자리(parser soul-build.py): 서기 0프레임의 배꼽(anchors.core) — 칭호 · 명찰처럼 동작과 상관없이 고정(사용자 지시)
export const PET_DX = -70
function groupDraw(g: EffectGroup | undefined, anchors: EffectAnchors, elapsed: number): EffectDraw | null {
  if (!g || !g.frames.length) return null
  // animate: pick the frame for the current time (single frame → static rep frame).
  const idx = g.frames.length > 1 ? frameAtElapsed(g.frames.map((f) => f.delay), elapsed) : g.repFrame
  const fr = g.frames[idx] || g.frames[g.repFrame] || g.frames[0]
  const side = anchors.alone ? null : g.pos === 5 ? PET_DX : g.pos === 6 ? ANDROID_DX : null
  const gr = anchors.ground ?? anchors.foot
  const pt = g.pos === 1 ? anchors.brow : g.pos === 4 ? (anchors.navel ?? { x: 0, y: 0 }) : g.pos === 7 ? (anchors.core ?? anchors.navel ?? { x: 0, y: 0 }) : side != null ? { x: gr.x + (anchors.flip ? -side : side), y: g.pos === 6 && anchors.rideY != null ? anchors.rideY : gr.y } : anchors.foot
  return { png: fr.png, origin: fr.origin, z: fr.z ?? g.z, ox: pt.x, oy: pt.y }
}
// 이펙트의 모든 묶음(두 번째 층 extra 까지) — 그림을 미리 받거나 염색할 때 빠뜨리지 않게 한 곳에서 모은다.
// extra 를 빠뜨리면 미리보기가 그 그림을 기다리느라 첫 프레임에 멈췄다(체인지 버닝: 루시드 이펙트).
export function effectGroups(meta: EffectMeta | null | undefined): EffectGroup[] {
  if (!meta) return []
  return [...Object.values(meta.groups), ...effectGroups(meta.extra)]
}
// 이 동작에서 그려질 수 있는 묶음(effectDraws 와 같은 고르기 — 차례로 도는 묶음은 전부, 두 번째 층까지). 미리 받기 · 미리보기의 먼저 받기가 쓴다
export function effectGroupsFor(meta: EffectMeta | null | undefined, action: string): EffectGroup[] {
  if (!meta) return []
  const keys = meta.cycle?.groups.length ? meta.cycle.groups : meta.trail?.length ? meta.trail : [meta.groups[action] ? action : meta.groups['default'] ? 'default' : meta.repGroup]
  return [...keys.map((k) => meta.groups[k]).filter((g): g is EffectGroup => !!g), ...effectGroupsFor(meta.extra, action)]
}
export function effectDraws(meta: EffectMeta | null | undefined, action: string, anchors: EffectAnchors, elapsed = 0): EffectDraw[] {
  if (!meta) return []
  const out: EffectDraw[] = []
  if (meta.cycle?.groups.length) {
    // 묶음을 차례로 돌린다(사원증 카드). 정지 화면(elapsed 0)은 첫 묶음.
    const k = Math.floor(Math.max(0, elapsed) / meta.cycle.ms) % meta.cycle.groups.length
    const d = groupDraw(meta.groups[meta.cycle.groups[k]], anchors, elapsed); if (d) out.push(d)
  } else if (meta.trail?.length) {
    // 따라다니는 겹들 — 멈춰 서 있으면 모두 캐릭터 자리로 모인다.
    for (const key of meta.trail) { const d = groupDraw(meta.groups[key], anchors, elapsed); if (d) out.push(d) }
  } else {
    const d = groupDraw(meta.groups[action] || meta.groups['default'] || meta.groups[meta.repGroup], anchors, elapsed); if (d) out.push(d)
  }
  if (meta.extra) out.push(...effectDraws(meta.extra, action, anchors, elapsed))
  return out
}

// 이 동작에서 그려지는 이펙트 묶음마다 한 바퀴 길이(ms) — effectDraws 와 같은 묶음을 고른다(움짤 저장이 반복 길이를 정할 때).
// 한 장짜리 묶음은 돌지 않아 빠진다. 묶음을 차례로 돌리는 이펙트(cycle)는 차례 한 바퀴도 넣는다.
export function effectPeriods(meta: EffectMeta | null | undefined, action: string): number[] {
  if (!meta) return []
  const len = (g: EffectGroup | undefined) => g && g.frames.length > 1 ? g.frames.reduce((s, f) => s + Math.max(20, f.delay || 100), 0) : 0
  const keys = meta.cycle?.groups.length ? meta.cycle.groups : meta.trail?.length ? meta.trail : [meta.groups[action] ? action : meta.groups['default'] ? 'default' : meta.repGroup]
  const out = keys.map((k) => len(meta.groups[k]))
  if (meta.cycle?.groups.length) out.push(meta.cycle.ms * meta.cycle.groups.length)
  return [...out, ...effectPeriods(meta.extra, action)].filter((v) => v > 0)
}

export interface RenderOpts {
  scale?: number              // canvas = box * scale. Integer (1/2/3) for crisp CSS-scaled views; a fractional
                              //   scale is allowed to render the bitmap at the target's DEVICE-pixel resolution
                              //   (thumbnails) so it displays 1:1 with no extra CSS scaling (nearest-neighbor).
  box: { w: number; h: number }      // fixed world-pixel box (canvas = box * scale)
  anchor: { x: number; y: number }   // world-pixel position of navel inside the box
  flip?: boolean                     // gaze left/right (horizontal mirror)
  override?: Map<string, HTMLCanvasElement>  // dyed source per layer png
  backImage?: string                 // sprite drawn BEHIND the body (ultimate fallback: no body & no effect)
  effects?: EffectDraw[]             // item effects (망토 등) composited around the body (each carries ox/oy)
  particles?: ParticleDraw[]         // 파티클(제네시스 무기 등) — 입자는 sim 이 들고, 그림은 desc.tex.png. z 음수 = 캐릭터 뒤
  chat?: ChatDraw                    // 명찰 · 말풍선(core/chatUi) — 모든 것 위에, 시선과 무관하게 뒤집지 않고 그린다
  chatT?: number                     // 움직이는 이모티콘의 시각(ms) — 주면 보낸 시각(t0) 대신 쓴다(움짤 저장이 프레임마다 정한다)
  chatClock?: number                 // 움직이는 명찰 · 칭호 · 훈장의 시계(ms — 미리보기는 지금 시각, 움짤은 그 프레임의 시각). 없으면 첫 프레임
  chatWait?: boolean                 // 움직이는 판의 프레임을 다 받을 때까지 기다린다(움짤)
  chatRef?: ChatRef                  // 명찰 · 말풍선 · 칭호 · 훈장의 기준점(chatUi.chatRefOf — 그 동작 0프레임으로 잰 값이라 동작 내내 같다). 없으면 이 프레임으로 잰다
  ringFloor?: number                 // 변신 그림을 올리거나 내릴 만큼(월드 px) — 동작의 모든 프레임으로 잰 값(ringFloorOf). 없으면 이 프레임만으로 잰다
  shouldCancel?: () => boolean       // true once a newer render superseded this one → don't paint stale content
  centerX?: boolean                  // pin the body NAVEL to a fixed box point (center X, anchor.y) in BOTH axes →
                                     //   body never moves regardless of sprite/equipment/effect size (body-based, not bbox)
  centerXOnly?: boolean              // 가로(X)만 body navel 로 동적 중앙정렬, 세로(Y)는 anchor.y 그대로 → navel 이
                                     //   프레임마다 상하로 "드리프트"할 수 있다(전투대기 등에서 다리 고정·상체 상하 모션 유지).
                                     //   라이딩처럼 포즈별 가로 폭이 달라 X 정렬은 필요하지만 Y 는 애니메이션대로 둬야 할 때.
  centerBox?: { x?: number; y?: number; k?: number } // 몸 없이 아이템만(염색 창 '아이템' 보기): 처음 그린 프레임의 그림 bbox 가운데를 상자 가운데에 — 값을 여기 적어 두고 다음 프레임도 같은 자리(애니메이션 중 흔들리지 않게)
  centerMount?: boolean              // 캐릭터가 아니라 "마운트(mount* 레이어)"의 실제 스프라이트 bbox 가로중심을 캔버스
                                     //   중앙에 둔다(메탈아머처럼 메카가 주 비주얼일 때 — 조종사 중앙정렬하면 메카가 치우침).
  cors?: boolean                     // load sprites with CORS(?cors=1). DEFAULT true so ALL canvas renders(코디 카드·
                                     //   미리보기·다이얼로그)와 염색(픽셀리드)이 한 캐시를 공유 → 장착 시 재fetch 없음,
                                     //   염색도 재fetch 없음. (Cloudflare 는 ?cors=1 에 CORS 헤더를 주므로 모두 성공.)
}

// 변신 그림 한 프레임: 맨 아래 불투명 줄이 캐릭터가 딛는 줄(그림 origin)보다 몇 px 아래인가(위면 음수). 그림이 없으면 null.
function ringGap (layers: PlacedLayer[], get: (png: string) => HTMLImageElement | HTMLCanvasElement | undefined): number | null {
  let bottom = -Infinity, root = NaN
  for (const p of layers) {
    const src = get(p.png); if (!src) continue
    const ob = opaqueBottom(src); if (ob < 0) continue
    const k = p.scale ?? 1
    bottom = Math.max(bottom, p.y + (ob + 1) * k)
    if (Number.isNaN(root)) root = p.y + p.origin.y * k
  }
  return Number.isFinite(bottom) && !Number.isNaN(root) ? bottom - root : null
}
// 변신의 한 동작(프레임 전부)에서 그림을 올리거나 내릴 만큼 — 가장 낮게 내려오는 프레임의 맨 아래가 바닥에 닿게.
// 둥실대거나 뛰는 움직임은 그대로 두고(프레임마다 맞추면 점프가 사라진다) 동작 전체를 한 번만 옮긴다. 변신이 아니면 undefined.
export async function ringFloorOf (frames: PlacedLayer[][]): Promise<number | undefined> {
  const per = frames.map((f) => f.filter((p) => p.slot === 'ring' && p.root))
  if (!per.some((f) => f.length)) return undefined
  const imgs = new Map<string, HTMLImageElement>()
  await Promise.all([...new Set(per.flat().map((p) => p.png))].map((png) => loadImage(png, true).then((i) => { imgs.set(png, i) }, () => {})))
  let gap = -Infinity
  for (const f of per) { const g = ringGap(f, (png) => imgs.get(png)); if (g != null) gap = Math.max(gap, g) }
  return Number.isFinite(gap) ? -gap : undefined
}

// 그림의 맨 아래 불투명 줄(0부터, 비었으면 -1). 그림마다 한 번만 잰다. 픽셀을 못 읽으면(taint) 그림 높이로 본다.
const bottomCache = new WeakMap<object, number>()
function opaqueBottom (src: HTMLImageElement | HTMLCanvasElement): number {
  const hit = bottomCache.get(src)
  if (hit !== undefined) return hit
  let b = src.height - 1
  try {
    const c = document.createElement('canvas')
    c.width = src.width; c.height = src.height
    const g = c.getContext('2d', { willReadFrequently: true })!
    g.drawImage(src, 0, 0)
    const d = g.getImageData(0, 0, c.width, c.height).data
    b = -1
    for (let y = c.height - 1; y >= 0 && b < 0; y--) {
      // 진한 칸(알파 200 이상)만 본다 — 별빛 걸음처럼 발밑에 옅은 빛이 번진 신발은 그 빛이 복제에서 3배로 더 내려가 복제의 발이 떴다.
      for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] >= 200) { b = y; break }
    }
  } catch { /* 그림 높이 그대로 */ }
  bottomCache.set(src, b)
  return b
}

// Draw the placed character with the navel pinned to a fixed canvas coordinate.
// 몸 없이 아이템만 그릴 때의 기준 크기(게임 px) — 머리 전체를 덮는 큰 모자의 긴 변. 배율은 이 범위 안에서만 곱한다(아주 작은 점 장식이 화면을 덮지 않게)
const BARE_REF = 42, BARE_K_MIN = 0.5, BARE_K_MAX = 3

export async function renderCharacter(
  canvas: HTMLCanvasElement,
  placed: PlacedLayer[],
  opts: RenderOpts,
): Promise<void> {
  const cors = opts.cors ?? true // 기본 CORS → 코디 카드/미리보기/염색이 한 캐시 공유(장착·염색 재fetch 없음)
  const imgs = new Map<string, HTMLImageElement>()
  // 레이어 그림 하나를 못 받았다고 캐릭터 전체를 비우지 않는다 — 그 레이어만 빠진다(아래 그리기가 없는 것을 건너뛴다).
  await Promise.all(placed.map(async (p) => { const img = await loadImage(p.png, cors).catch(() => null); if (img) imgs.set(p.png, img) }))
  // Ultimate fallback only: item has neither a body sprite nor an extracted effect.
  const back = opts.backImage ? await loadImage(opts.backImage, cors).catch(() => null) : null
  // Item effects (망토 등): real Effect/ItemEff sprites composited around the body.
  // A dyed item's effect must recolor too → prefer the dye override canvas for the frame png.
  const effs = opts.effects?.length
    ? (await Promise.all(opts.effects.map(async (e) => ({ e, img: (opts.override?.get(e.png) ?? await loadImage(e.png, cors).catch(() => null)) as CanvasImageSource | null })))).filter((x) => x.img)
    : []
  const parts = opts.particles?.length
    ? (await Promise.all(opts.particles.map(async (p) => ({ p, img: await loadImage(p.sim.desc.tex.png, cors).catch(() => null) })))).filter((x) => x.img)
    : []
  // 이펙트끼리는 z 순서로 쌓는다(작을수록 뒤) — 캐시 이펙트는 원본 z 를 그대로 쓴다(parser cashfx-build.layer_z). 같은 z 는 들어온 순서.
  effs.sort((a, b) => a.e.z - b.e.z)

  // Image loads above are async; if a newer render started while we awaited (fast item
  // swaps), bail BEFORE touching the canvas so this stale pass can't overwrite it.
  const chat = await prepareChat(opts.chat, opts.chatT != null || !!opts.chatWait).catch(() => []) // 움짤은 움직이는 이모티콘 · 판을 기다린다
  if (opts.shouldCancel?.()) return

  // 정수 배율이면 확대가 nearest 로 완벽히 선명. 카드/미리보기는 캔버스를 "디바이스 픽셀" 해상도로 맞추려고
  // 분수 배율을 넘긴다(1:1 표시 → CSS 재확대 없음, nearest). dx/dy 는 아래에서 정수 스냅한다.
  let scale = Math.max(0.01, opts.scale ?? 1) // centerBox 면 아래에서 아이템 크기에 맞춰 곱한다(캔버스 크기는 그대로)
  // 크기가 같으면 재할당하지 않는다 — width 대입은 같은 값이어도 비트맵을 새로 잡아(GPU 캔버스 재할당) 애니메이션·
  // 착용 변경 중 한 프레임 비거나 세로줄이 찢겨 보였다. 같은 크기면 clearRect 만으로 충분.
  const cw = Math.round(opts.box.w * scale), ch = Math.round(opts.box.h * scale)
  if (canvas.width !== cw) canvas.width = cw
  if (canvas.height !== ch) canvas.height = ch

  const ctx = canvas.getContext('2d')!
  ctx.setTransform(1, 0, 0, 1, 0, 0) // 재할당을 건너뛰므로 이전 상태가 남지 않게 초기화
  ctx.imageSmoothingEnabled = false
  ctx.clearRect(0, 0, canvas.width, canvas.height)

  // 몸통 navel 을 박스의 고정점(중앙 X, anchor.y)에 X·Y 모두 핀 고정한다. 헤어/장비/무기/이펙트가 아무리
  // 커지거나 액션으로 팔·다리가 움직여도 몸통(navel)은 절대 이동하지 않는다. 확대 기준도 합성 스프라이트
  // 전체 bbox 가 아니라 항상 몸통 기준(고정 박스). 이것이 스프라이트를 제외한 모든 모델 뷰의 단일 규칙이다.
  let anchorX = opts.anchor.x, anchorY = opts.anchor.y
  if (opts.centerBox && placed.length) {
    const cb = opts.centerBox
    if (cb.x == null || cb.y == null) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
      for (const p of placed) {
        const src = (opts.override?.get(p.png) ?? imgs.get(p.png)) as HTMLImageElement | HTMLCanvasElement | undefined
        if (!src?.width) continue
        const k = p.scale ?? 1
        minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x + src.width * k); maxY = Math.max(maxY, p.y + src.height * k)
      }
      if (minX < maxX) {
        cb.x = (minX + maxX) / 2; cb.y = (minY + maxY) / 2
        // 크기 맞춤(사용자 지시): 머리 전체에 씌우는 큰 모자(흐드러진 악몽 — 머리를 덮는 그림의 긴 변 ≈ BARE_REF 게임 px)가 마네킹 배율에서 보이는 크기로
        // 모든 아이템을 맞춘다. k = BARE_REF / 이 아이템의 긴 변 — 한벌옷 · 신발처럼 몸의 일부에만 붙는 작은 그림은 키우고, 큰 그림은 줄인다.
        cb.k = Math.min(BARE_K_MAX, Math.max(BARE_K_MIN, BARE_REF / Math.max(maxX - minX, maxY - minY)))
      }
    }
    if (cb.x != null && cb.y != null) {
      scale *= cb.k ?? 1
      anchorX = Math.round(cw / scale / 2 - cb.x); anchorY = Math.round(ch / scale / 2 - cb.y)
    }
  } else if (opts.centerMount && placed.length) {
    // 마운트(mount* 레이어)의 실제 스프라이트 가로 bbox 중심을 캔버스 중앙에. 스프라이트 폭은 로드된 이미지에서.
    let minX = Infinity, maxX = -Infinity
    for (const p of placed) {
      if (!p.name.startsWith('mount') || p.slot === 'clone') continue
      const src = opts.override?.get(p.png) ?? imgs.get(p.png)
      const w = (src as HTMLImageElement | HTMLCanvasElement | undefined)?.width ?? 0
      if (p.x < minX) minX = p.x
      if (p.x + w > maxX) maxX = p.x + w
    }
    if (minX < maxX) anchorX = opts.box.w / 2 - (minX + maxX) / 2
  } else if ((opts.centerX || opts.centerXOnly) && placed.length) {
    // 내 뒤에 나의 복제(slot 'clone')는 몸이 아니다. 일루전으로 키운 몸은 배율(k)만큼 navel 도 멀어진다.
    const body = placed.find((p) => p.slot === 'body' && p.name === 'body') || placed.find((p) => p.name === 'body' && p.slot !== 'clone') || placed[0]
    const nav = body.map?.navel
    const k = body.scale ?? 1
    if (nav) {
      anchorX = opts.box.w / 2 - (body.x + (body.origin.x + nav.x) * k)
      // Y 핀은 centerX 만. centerXOnly 는 anchor.y 유지 → navel 이 프레임마다 상하 드리프트(상체 상하 모션, 다리 고정).
      if (opts.centerX) anchorY = opts.anchor.y - (body.y + (body.origin.y + nav.y) * k)
    } else {
      const src = opts.override?.get(body.png) ?? imgs.get(body.png)
      if (src) anchorX += opts.box.w / 2 - (opts.anchor.x + body.x + (src as HTMLImageElement).width * k / 2)
    }
  }

  ctx.save()
  if (opts.flip) { ctx.translate(canvas.width, 0); ctx.scale(-1, 1) } // mirror about center

  // Effect origin aligns to its chosen character reference point (ox,oy): topLeft = anchor + (ox,oy) - origin.
  const drawEffect = ({ e, img }: { e: EffectDraw; img: CanvasImageSource | null }) => {
    if (!img) return
    const w = (img as HTMLImageElement).width, h = (img as HTMLImageElement).height
    const dx = Math.round((anchorX + e.ox - e.origin.x) * scale)
    const dy = Math.round((anchorY + e.oy - e.origin.y) * scale)
    ctx.drawImage(img, dx, dy, w * scale, h * scale)
  }

  const drawPart = ({ p, img }: { p: ParticleDraw; img: HTMLImageElement | null }) => {
    if (img) drawParticles(ctx, p.sim, img, (anchorX + p.ox) * scale, (anchorY + p.oy) * scale, scale)
  }
  // 파티클은 그 z 의 이펙트보다 먼저(더 뒤에) 깐다 — 제네시스의 파장은 캐릭터 · 망토 이펙트 뒤다.
  for (const x of parts) if (x.p.z < 0) drawPart(x)

  // effects behind the body (z < 0)
  for (const fx of effs) if (fx.e.z < 0) drawEffect(fx)

  // 내 뒤에 나: 복제(slot 'clone')의 발 맨 아래 픽셀을 본체의 발 맨 아래 픽셀과 같은 줄에 세운다(사용자 지시 — 모든 경우, 게임과 같다).
  // assemble 은 발(몸 그림의 origin)을 기준으로 키우므로, 발보다 아래로 내려온 픽셀(신발 · 옷자락 · 탈것)은 복제에서 배율만큼 더
  // 내려간다 — 거대한 몸은 그 부분이 이미 3배라 크게 어긋났다. 그림 크기를 아는 여기서 그 차이만큼 복제를 올린다.
  // 견주는 것은 **땅에 닿는 것**(몸 · 신발, 탈것을 탔으면 탈것, 변신이면 변신 그림)만이다 — 모든 레이어의 맨 아래를 견주면 발보다 아래로
  // 내려온 무기 · 망토 · 긴 머리를 맞추게 되어, 그것이 3배로 더 내려간 복제의 발이 위로 떴다.
  // 변신(일루전 링 그림이 캐릭터를 대신한다): 그림의 맨 아래 불투명 줄을 캐릭터가 딛는 줄에 세운다(사용자 지시 — 거대한 몸 · 내 뒤에 나와 같은 바닥).
  // 그림의 origin 은 게임에서 캐릭터가 서는 점이라(수레를 끄는 칠면조면 칠면조의 발) 가로는 그대로 두고 세로만 맞춘다.
  // 대부분은 이미 맞고(맨 아래 = origin), 떠 있는 그림(저승사자 주니어 리퍼 — 9~13px 위)과 바퀴가 내려간 그림(패밀리 칠면조 — 6px 아래)만 움직인다.
  const ringRoot = placed.filter((p) => p.slot === 'ring' && p.root)
  const ringDy = ringRoot.length ? opts.ringFloor ?? -(ringGap(ringRoot, (png) => opts.override?.get(png) ?? imgs.get(png)) ?? 0) : 0

  let cloneDy = 0
  if (placed.some((p) => p.slot === 'clone')) {
    const ground = (slot: string | undefined, name: string) => slot === 'body' || slot === 'shoes' || slot === 'ring' || (slot === 'riding' && name.startsWith('mount'))
    const hasGround = placed.some((p) => p.slot !== 'clone' && ground(p.slot, p.name))
    let self = -Infinity, twin = -Infinity
    for (const p of placed) {
      if (hasGround && !ground(p.slot === 'clone' ? p.twinOf : p.slot, p.name)) continue
      const src = opts.override?.get(p.png) ?? imgs.get(p.png)
      if (!src) continue
      const ob = opaqueBottom(src)
      if (ob < 0) continue
      const y = p.y + (ob + 1) * (p.scale ?? 1)
      if (p.slot === 'clone') twin = Math.max(twin, y)
      else self = Math.max(self, y)
    }
    if (Number.isFinite(self) && Number.isFinite(twin)) cloneDy = self - twin
  }

  if (back) {
    // centered horizontally on the navel, sitting around the upper body / back.
    const dx = Math.round((anchorX - back.width / 2) * scale)
    const dy = Math.round((anchorY - back.height + 6) * scale)
    ctx.drawImage(back, dx, dy, back.width * scale, back.height * scale)
  }

  for (const p of placed) {
    const src = opts.override?.get(p.png) ?? imgs.get(p.png)
    if (!src) continue
    const k = p.scale ?? 1 // 일루전으로 키운 레이어(assemble.applyIllusion)
    const w = (src as HTMLImageElement).width * k, h = (src as HTMLImageElement).height * k
    const dx = Math.round((anchorX + p.x) * scale)
    const dy = Math.round((anchorY + p.y + (p.slot === 'clone' ? cloneDy : 0) + (p.slot === 'ring' && p.root ? ringDy : 0)) * scale)
    ctx.drawImage(src, dx, dy, w * scale, h * scale)
  }

  // effects in front of the body (z >= 0)
  for (const fx of effs) if (fx.e.z >= 0) drawEffect(fx)
  for (const x of parts) if (x.p.z >= 0) drawPart(x)
  ctx.restore()
  // 움직이는 이모티콘은 보낸 뒤 흐른 시간의 프레임(보낸 시각이 없으면 — 복사 그림 등 — 대표 프레임)
  drawChat(ctx, chat, placed, { anchorX, anchorY, scale, flip: opts.flip, width: canvas.width, t: opts.chatT ?? (opts.chat?.t0 != null ? performance.now() - opts.chat.t0 : undefined), main: opts.chat?.emo?.main, clock: opts.chatClock, ref: opts.chatRef })
}
