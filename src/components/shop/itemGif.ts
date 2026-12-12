// 목록 카드 우클릭 · 길게 누르기 메뉴의 GIF(사용자 지시 — 어느 부위 · 어느 보기 방식의 카드든 같은 메뉴. GIF 는 제 애니메이션이 있어
// 한 바퀴씩 도는 아이템만). 마네킹 · 내 캐릭터 카드의 GIF 는 ItemThumb 의 CardGif(그 카드의 합성을 그대로 돌린다)이고, 여기는 그 밖의 카드다:
//  - 명찰 · 칭호 · 훈장(chatGif): 움직이는 판(ani 프레임)의 프레임을 그대로 잇는다. 말풍선은 움직이는 판이 없다
//  - 소울(soulGif): 소울 이펙트를 몸 없이 — 소울은 모두 움직인다
//  - '아이템' 보기(aloneGif): 그 아이템만. 기본 피부 마네킹에 입혀 자리를 잡고 몸 · 머리를 빼고 그린다(dropBase) — 마네킹 카드의 '제 움직임'과
//    같은 규칙(머리에 붙는 아이템은 제 프레임, 무기는 도는 레이어, 이펙트는 여러 장인 것). 피부 · 외형 안드로이드 · 탈것 본체는 돌리지 않는다
// 바탕은 그 카드의 바탕색이다(목록 카드에는 미리보기 같은 배경 장면이 없다). 데이터 · 인코더는 메뉴를 쓸 때 받는다.
import { assemble, dropBase, footOf, frameDelays, getFrameLayers, weaponActionKey, type AssembleInput, type PlacedLayer } from '@/lib/core/assemble'
import { loadEffect, loadEffectIndex, loadIndex, loadMeta, loadWeaponMotion, type ListItem } from '@/lib/core/data'
import { effectDraws, effectPeriods, type EffectDraw } from '@/lib/core/render'
import { chatFrameAt, chatPreviewFrames, type ChatUi } from '@/lib/core/chatUi'
import { shotPlace } from '@/lib/canvasExport'
import type { GifMenu } from '@/lib/canvasMenu'
import type { GifStage } from '@/lib/gifExport'
import { DEFAULT_TONE, THUMB_VIEW, frameAtElapsed, frameCycleMs } from '@/lib/shopData'

// 목록 카드의 바탕색 — 조상으로 올라가며 처음 칠해진 색
export const cardBg = (el: HTMLElement) => { for (let n: HTMLElement | null = el; n; n = n.parentElement) { const c = getComputedStyle(n).backgroundColor; if (c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c)) return c } return '#fff' }
const paintWith = (color: string): GifStage['paint'] => async (g) => { g.fillStyle = color; g.fillRect(0, 0, g.canvas.width, g.canvas.height); return false }
const sigOf = (ds: EffectDraw[]) => ds.map((e) => `${e.png},${Math.round(e.origin.x)},${Math.round(e.origin.y)}`).join(';')

// 명찰 · 칭호 · 훈장. name = 카드에 쓴 글자(칭호 · 훈장은 그 아이템 이름, 명찰은 카드 이름)
export function chatGif (ui: ChatUi, name: string, el: HTMLElement): GifMenu | undefined {
  if (!ui.anim || !ui.animAtlas || ui.kind === 'chatBalloon') return undefined
  return {
    getBlob: async (transparent, scale) => {
      const fr = await chatPreviewFrames(ui, { name, text: '' })
      if (!fr) return null
      const { animatedGif } = await import('@/lib/gifExport')
      const color = cardBg(el)
      return animatedGif({
        periods: [fr.d.reduce((s, v) => s + Math.max(1, v), 0)],
        sigAt: (t) => String(chatFrameAt(fr.d, t)),
        pictAt: (t) => { const f = fr.frames[chatFrameAt(fr.d, t)]; return { c: f.c, x: f.dx, y: f.dy } },
        stage: { place: { box: { w: 1, h: 1 }, anchor: { x: 0, y: 0 } }, paint: paintWith(color) },
      }, transparent, scale)
    },
  }
}

// 소울 — 그림은 미리보기와 같은 이펙트 그리기(소울 자리 pos 7 은 core 점)로, 몸 없이 이펙트만
export const SOUL_PT = { foot: { x: 0, y: 0 }, brow: { x: 0, y: 0 }, core: { x: 0, y: 0 } }
export function soulGif (item: ListItem, el: HTMLElement): GifMenu {
  return {
    getBlob: async (transparent, scale) => {
      const em = await loadEffect(item.id).catch(() => null)
      if (!em) return null
      const { animatedGif } = await import('@/lib/gifExport')
      const color = cardBg(el)
      const draws = (t: number) => effectDraws(em, 'stand1', SOUL_PT, t)
      return animatedGif({
        periods: effectPeriods(em, 'stand1'),
        sigAt: (t) => sigOf(draws(t)),
        shotAt: (t) => ({ placed: [], effects: draws(t) }),
        stage: { place: { box: { w: 960, h: 960 }, anchor: { x: 480, y: 480 } }, paint: paintWith(color) },
      }, transparent, scale)
    },
  }
}

// '아이템' 보기 — 그 아이템만 움직이는 GIF. 제 애니메이션이 없으면 undefined(메뉴에 GIF 칸이 없다)
export async function aloneGif (item: ListItem, zmap: string[], smap: Record<string, string>, el: HTMLElement, chatName?: string): Promise<GifMenu | undefined> {
  if (item.chatUi) return chatGif(item.chatUi, chatName ?? item.name ?? '', el)
  if (item.slot === 'soul') return soulGif(item, el)
  if (item.slot === 'skin') return undefined
  const sm = await loadMeta(item.id)
  if (item.android ?? sm.android) return undefined // 외형 안드로이드 = 캐릭터 그림(제 애니메이션이 아니다)
  const view = THUMB_VIEW
  const idx = await loadIndex()
  const tone = idx.base.tones.find((t) => t.tone === DEFAULT_TONE) ?? idx.base.tones[0]
  const [bm, hm] = await Promise.all([loadMeta(tone.body), loadMeta(tone.head)])
  const base: AssembleInput[] = [
    { itemId: bm.id, slot: 'body', vslot: null, layers: getFrameLayers(bm, view) },
    { itemId: hm.id, slot: 'head', vslot: null, layers: getFrameLayers(hm, view) },
  ]
  const me: AssembleInput = { itemId: sm.id, slot: sm.slot, vslot: sm.vslot ?? null, layers: getFrameLayers(sm, view), invisibleFace: sm.invisibleFace, name: sm.name }
  const alone = item.slot === 'pet' || item.slot === 'android' // 펫 · 변신 로이드는 이펙트로만 선다
  // 제 프레임 — 마네킹 카드(ItemThumb ModelThumb)와 같은 규칙
  let live: Record<string, [number, number][]> | null = null
  if (item.slot === 'weapon') { const e = (await loadWeaponMotion())[sm.id]?.[weaponActionKey(sm, view)]; live = e && !Array.isArray(e) && Object.keys(e).length ? e : null }
  const moves = !alone && item.slot !== 'riding' && (item.slot === 'weapon' ? !!live : !!sm.frames['base'] && ((sm.frames as Record<string, unknown[]>)[view.action]?.length ?? 0) > 1)
  // 제 이펙트(여러 장인 것만 움직인다)
  const eidx = await loadEffectIndex().catch(() => new Set<string>())
  const em = eidx.has(String(parseInt(item.id, 10))) ? await loadEffect(item.id).catch(() => null) : null
  const fx = !!em && effectPeriods(em, view.action).length > 0
  if (!moves && !fx) return undefined
  const { placed: p0, anchors } = assemble([...base, me], zmap, smap)
  const foot = footOf(p0) ?? { x: 8, y: 21 }
  const anch = { foot, brow: anchors.brow ?? foot, flip: false, alone }
  const still: PlacedLayer[] = alone ? [] : dropBase(p0)
  const delays = moves ? frameDelays(bm, view) : []
  const lv = live
  const placedAt = (fi: number) => {
    let layers = getFrameLayers(sm, view, fi)
    if (lv) layers = [...me.layers.filter((l) => !lv[l.name]), ...layers.filter((l) => lv[l.name])] // 무기 본체는 정지 그림, 도는 레이어만 이 프레임
    const q = assemble([...base, { ...me, layers }], zmap, smap).placed
    const r = lv ? q.map((p) => { const o = p.slot === 'weapon' ? lv[p.name] : undefined; const d = o?.length ? o[fi % o.length] : null; return d && (d[0] || d[1]) ? { ...p, x: p.x + d[0], y: p.y + d[1] } : p }) : q
    return dropBase(r)
  }
  const fiAt = (t: number) => (moves ? frameAtElapsed(delays, t) : 0)
  const effAt = (t: number) => (em ? effectDraws(em, view.action, anch, t) : [])
  return {
    getBlob: async (transparent, scale) => {
      const { animatedGif } = await import('@/lib/gifExport')
      const color = cardBg(el)
      const pl = shotPlace({ placed: still, effects: effAt(0) })
      return animatedGif({
        periods: [moves ? frameCycleMs(delays) : 0, ...(em ? effectPeriods(em, view.action) : [])].filter((x) => x > 0),
        sigAt: (t) => `${fiAt(t)}|${sigOf(effAt(t))}`,
        shotAt: (t) => ({ placed: moves ? placedAt(fiAt(t)) : still, effects: effAt(t) }),
        stage: { place: { box: pl.box, anchor: pl.anchor }, paint: paintWith(color) },
      }, transparent, scale)
    },
  }
}
