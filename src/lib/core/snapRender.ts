// 스냅샷(착용+톤+염색+점 위치+연출설정 일부) → 합성 결과(placed·염색 override·이펙트). 렌더 캔버스와 무관한 순수 조립.
// SnapThumb(프리셋 카드·닉네임 코디 선택)과 공유 카드 이미지(shareImage)가 같은 그림이어야 해서 한 곳에 둔다.
import { assemble, dropBase, dropWeaponEffects, frameDelays, getFrameLayers, groundOf, ILLUSION_FREE_SLOTS, isBackFrame, weaponPose, type AssembleInput, type PlacedLayer } from './assemble'
import { loadMeta, loadAnima, loadParticle, loadParticleIndex, loadSlot, type AnimaRace, type Index, type ItemMeta, type ListItem } from './data'
import { LRU } from './lru'
import { applyHsb, loadDyeImage, buildOverrides, skinHsb as skinHsbFor } from './dye'
import { effectDraws, loadImage, type EffectDraw } from './render'
import { placeParticles, shownSpots, spotsFor, stillSim, type ParticleDesc, type ParticleDraw } from './particle'
import { collectWornEffects } from './thumbEffects'
import { androidDx, androidPlaced, androidView, loadAndroidParts } from './android'
import { CHAT_SLOTS, RIDING_FILE, animaLayers, chairLift, chairSeat, resolveAction, ridingSeatedSet, skinDyeFamily, thumbView, THUMB_VIEW, viewTone } from '@/lib/shopData'
import { PV_SNAP_DEFAULT, type Snapshot } from '@/components/shop/ShopContext'

// center = 라이딩일 때의 가로 정렬 기준(미리보기·부위 카드와 같은 규칙). 'x' = 캐릭터 navel, 'mount' = 메카 bbox.
// lift = 의자에 앉았을 때 의자가 딛는 바닥이 발보다 아래인 만큼(월드 px, shopData.chairLift). 그리는 쪽이 그 절반만큼 올려 캐릭터와 바닥의 가운데를 칸 가운데에 둔다(미리보기와 같은 규칙)
export type SnapComposite = { placed: PlacedLayer[]; overrides: Map<string, HTMLCanvasElement>; effects: EffectDraw[]; particles?: ParticleDraw[]; center?: 'x' | 'mount'; lift?: number }

// 받기만(합성 전 미리): 몸 · 머리 · 착용 아이템의 meta 와 카드 정지 자세(서기 0번)의 그림 파일. 조립 · 염색 · 합성은 하지 않아 화면을 붙잡지 않는다 —
// 코디 룩북 칩에 머무는 동안 부른다(누르면 합성만 남는다). 염색 그림 · 이펙트 · 탈것은 합성 때 받는다(드물거나 무겁다)
export async function preloadSnapshot(snap: Snapshot, index: Index, view = false): Promise<void> {
  const te = index.base.tones.find((t) => t.tone === viewTone(snap.tone, snap.hidden)) || index.base.tones[0]
  if (!te) return
  const spv = snap.pv ?? PV_SNAP_DEFAULT
  const ids = [te.body, te.head, ...Object.entries(snap.equipped).filter(([slot, id]) => id && !snap.hidden?.[slot] && !CHAT_SLOTS.has(slot) && slot !== 'riding').map(([, id]) => id)]
  const metas = await Promise.all(ids.map((id) => loadMeta(id).catch(() => null)))
  // 그릴 때와 같은 자세(view 면 스냅샷의 시선 · 액션 — composeSnapshot 과 같은 규칙, 아니면 카드 정지 서기)
  const TV = view ? { ...THUMB_VIEW, action: spv.gaze === 'back' ? 'rope' : resolveAction(spv.action || 'basic', spv.weapon || 'basic'), expression: spv.expr || THUMB_VIEW.expression, ear: spv.ear || THUMB_VIEW.ear, weaponMotion: spv.weapon || THUMB_VIEW.weaponMotion }
    : thumbView('left', undefined, spv.ear, spv.weapon, true).view
  for (const m of metas) if (m) for (const l of getFrameLayers(m, TV)) if (l.png) void loadImage(l.png, true).catch(() => {})
}

// 프리셋 카드 = 그 프리셋의 연출 그대로(사용자 지시): 액션(첫 프레임) · 표정 · 이펙트 · 형상 변이 · 귀. 시선은 왼쪽 고정, 고른 프레임은 쓰지 않는다.
// view 로 그리되(SnapThumb view · composeSnapshotCached view) 시선 · 프레임만 카드 값으로 덮는다 — 프리셋 탭 · 저장할 프리셋 고르기 · 광장에 올릴 프리셋 고르기 · 미리 합성이 같은 값을 쓴다
export const presetCard = (snap: Snapshot): Snapshot => ({ ...snap, pv: { ...(snap.pv ?? PV_SNAP_DEFAULT), gaze: 'left', frame: -1 } })

// view=true 면 카드 고정 뷰 대신 **스냅샷에 담긴 연출 설정(액션·표정)** 으로 그린다.
// 연출 설정 고르기(PvPicker)의 작은 미리보기 · 코디 비교 · 코디 룩북 · 프리셋 카드(presetCard) — 광장 카드는 정지 서기 자세다.
export async function composeSnapshot(snap: Snapshot, index: Index, animaRaces: AnimaRace[], view = false): Promise<SnapComposite | null> {
  // 프리셋은 "저장된 연출설정(snap.pv)"을 쓴다(형상변이·귀·무기모션·이펙트토글). 시선은 적용 안 함(왼쪽 고정).
  const spv = snap.pv ?? PV_SNAP_DEFAULT
  const te = index.base.tones.find((t) => t.tone === viewTone(snap.tone, snap.hidden)) || index.base.tones[0]
  if (!te) return null
  // 라이딩(탑승)이 들어 있으면 **목록부터** 받는다. 라이딩 meta 는 CDN 이 아니라 프론트 public 에 있어,
  // 목록이 그 경로(metaUrl)를 등록해 줘야 loadMeta 가 찾는다 — 등록 전엔 CDN 404 라 카드에서 탈것만 조용히 빠진다.
  // 목록에는 이 아이템이 "앉는 액션"인지, 정렬을 메카 기준으로 할지(메탈아머)도 함께 들어 있다.
  const rideId = snap.hidden?.riding ? undefined : snap.equipped.riding
  const rideItem: ListItem | null = rideId
    ? await loadSlot(RIDING_FILE).then((l) => l.find((x) => x.id === rideId) ?? null).catch(() => null)
    : null
  const baseP = Promise.all([loadMeta(te.body), loadMeta(te.head)])
  // 착용 아이템의 meta 는 **한꺼번에** 받는다(순서는 스냅샷 그대로). 하나씩 기다리면 아이템이 열 개인 코디는 왕복 열 번이
  // 줄을 서서, 카드 한 장에 1초 가까이 걸렸다(광장 한 쪽이 다 뜨는 데 5초).
  // 명찰 · 말풍선 · 칭호 · 훈장은 그릴 레이어가 없고 meta 가 CDN 에 없다 — 받지 않는다(카드의 명찰은 SnapThumb 의 tagName 이 덧그린다. 칭호 · 훈장은 카드 틀 밖으로 나가 그리지 않는다).
  const wornIds = Object.entries(snap.equipped).filter(([slot, id]) => !snap.hidden?.[slot] && id && !CHAT_SLOTS.has(slot))
  const [[bodyMeta, headMeta], got] = await Promise.all([baseP, Promise.all(wornIds.map(([, id]) => loadMeta(id).catch(() => null)))])
  const equipMetas: { slot: string; meta: ItemMeta }[] = wornIds.flatMap(([slot], i) => (got[i] ? [{ slot, meta: got[i]! }] : []))
  // 표정 얼굴장식(fixedEmotion)이 프리셋에 들어있으면 그 표정으로 굳는다. 없으면 종전대로 THUMB_VIEW.
  // 프리셋 스냅샷은 id 만 담으므로 표정은 meta 에서 읽는다.
  const snapExpr = equipMetas.find(({ meta }) => meta.fixedEmotion)?.meta.fixedEmotion
  // 시선=왼쪽 고정(gaze='left' → flip 없음) + 저장된 귀/무기모션 반영.
  // stance=true: 무기 모션은 **자세까지** 바꾼다(두손 → stand2). 미리보기와 같은 규칙으로 맞춘다
  //   (카드를 늘 stand1 로 그리면 '두손'으로 둔 코디가 광장에서 다른 자세로 보인다).
  // view 면 시선도 따른다 — 뒷쪽 = 밧줄(rope) 첫 프레임 정지(미리보기 buildView 와 같은 규칙. 오른쪽 반전은 그리는 쪽 SnapThumb 이 한다)
  const back = view && spv.gaze === 'back'
  const TV0 = view
    ? { ...THUMB_VIEW, action: back ? 'rope' : resolveAction(spv.action || 'basic', spv.weapon || 'basic'), expression: snapExpr || spv.expr || THUMB_VIEW.expression, ear: spv.ear || THUMB_VIEW.ear, weaponMotion: spv.weapon || THUMB_VIEW.weaponMotion }
    : thumbView('left', snapExpr, spv.ear, spv.weapon, true).view
  // 서기 자세는 착용한 무기가 정한다(두손 전용 무기 → stand2) — assemble.weaponPose 주석 참고.
  const TV = weaponPose(equipMetas.find(({ slot }) => slot === 'weapon')?.meta, TV0)
  // 탑승 중이면 캐릭터는 **앉는다**(미리보기·부위 카드와 같은 규칙, shopData.ridingSeatedSet).
  //   · 탈것은 자기 액션(TV)으로, 캐릭터·옷은 sit 으로 그린다.
  //   · 방패는 탑승 중 숨김(직업 불일치), 무기는 앉은 채에선 미출력.
  //   카드의 액션은 정지 서기('basic')다. 연출 고르기 미리보기(view)만 스냅샷의 액션을 쓴다(일어서는 액션도 있다).
  const uiAction = view ? (spv.action || 'basic') : 'basic'
  // 뒷쪽은 탑승해도 앉히지 않는다(줄타기 뒷모습) — 뒤에서도 앉는 탈것(ridingBackSit)만 예외. 미리보기와 같은 규칙
  // 의자는 어느 동작 · 시선에서나 앉는다(shopData.chairSeat)
  const chair = chairSeat(snap.equipped, snap.hidden)
  const seated = chair || (!!rideId && (!back || !!rideItem?.ridingBackSit) && ridingSeatedSet(rideItem).has(uiAction))
  const charTV = seated ? { ...TV, action: 'sit' } : TV
  const rideTV = TV.action === 'proneStab' ? { ...TV, action: 'prone' } : TV // 탈것 프레임 키 매핑(엎드리기)
  const shown = equipMetas.filter(({ slot }) => !((rideId || chair) && slot === 'shield') && !(seated && slot === 'weapon'))
  // 정지 프레임(0번)이 하필 뒷모습인 액션이 있다 — 두손 스윙(마무리) 0번. 미리보기와 같은 규칙으로 판단한다
  // (안 하면 긴 헤어가 backBody 를 덮어 카드가 '머리만' 나온다 — assemble.isBackFrame 주석 참고).
  // 멈춘 프레임(연출 고르기의 프레임 칸 · 코디 프로필 — view 일 때만): 그 액션의 fi 번째 자세. 없으면 대표 프레임(지금까지와 같다)
  const fi = view && !back && spv.frame != null && spv.frame >= 0 && !seated && spv.frame < frameDelays(bodyMeta, charTV).length ? spv.frame : undefined
  const backFrame = isBackFrame(bodyMeta, charTV, fi)
  // 무기 이펙트를 끄면 **무기 자신의 이펙트 레이어**도 뺀다 — 미리보기(PreviewModel)와 같은 규칙(assemble.dropWeaponEffects).
  //   이펙트는 ItemEff(별도 png)뿐 아니라 무기 프레임 안에 레이어로 박혀 있기도 해서(예 01703646: effect 90장),
  //   ItemEff 만 걸러서는 꺼지지 않는다.
  const wornLayers = (slot: string, meta: ItemMeta) => {
    // 탈것만 자기 액션(TV)을 돈다 — 캐릭터의 뒷프레임 판단도 붙이지 않는다(별도 모델).
    const ls = slot === 'riding' ? getFrameLayers(meta, rideTV) : getFrameLayers(meta, charTV, fi, backFrame) // 정지 화면 = 대표 프레임(fi 가 있으면 그 프레임)
    return dropWeaponEffects(slot, ls, spv.wEffect)
  }
  const items: AssembleInput[] = [
    { itemId: bodyMeta.id, slot: 'body', vslot: null, layers: getFrameLayers(bodyMeta, charTV, fi) },
    { itemId: headMeta.id, slot: 'head', vslot: null, layers: getFrameLayers(headMeta, charTV, fi ?? 0, backFrame) },
    // name 은 투명 아이템 판별에 쓰인다 — 없으면 투명 모자/장식이 헤어·얼굴을 가려 구멍이 생긴다.
    ...shown.map(({ slot, meta }) => ({ itemId: meta.id, slot, vslot: meta.vslot ?? null, layers: wornLayers(slot, meta), invisibleFace: meta.invisibleFace, name: meta.name, dotOffsets: snap.dotPos?.[meta.id] })),
    ...animaLayers(spv.form, animaRaces), // 형상변이 — 프리셋에 저장된 값
  ]
  const asm = assemble(items, index.zmap, index.smap), anchors = asm.anchors
  // 프레임을 골랐거나 view 면 미리보기와 같이 배꼽을 stand1 기준으로 되돌린다(발은 고정, 몸통 · 팔다리만 움직인다 — 프레임 칸끼리,
  // 코디 비교의 정지 칸과 움직이는 칸이 같은 자리에 서게. 액션 · 뒷쪽마다 배꼽이 그림 안에서 달라 그대로 두면 몸통이 옮겨 간다). 탑승해 앉으면 미리보기처럼 되돌리지 않는다
  const refNav = fi != null || (view && !seated) ? bodyMeta.frames['stand1']?.[0]?.layers?.find((l) => l.name === 'body')?.map?.navel : undefined
  const curNav = refNav ? asm.placed.find((p) => p.slot === 'body' && p.name === 'body')?.map?.navel : undefined
  const placed = refNav && curNav && (curNav.x !== refNav.x || curNav.y !== refNav.y) ? asm.placed.map((p) => ({ ...p, x: p.x + curNav.x - refNav.x, y: p.y + curNav.y - refNav.y })) : asm.placed
  // 의자: 의자가 딛는 바닥이 발보다 아래인 만큼(shopData.chairLift) — 안드로이드는 그 바닥에 서고, 그리는 쪽은 그 절반만큼 올린다
  const lift = chair ? chairLift(equipMetas.find(({ slot }) => slot === 'chair')?.meta) : 0
  // 안드로이드: 캐릭터 옆(뒤쪽)에 두 번째 캐릭터로 — 미리보기와 같은 규칙(core/android). 부위를 못 받으면 안드로이드만 빠진다
  const andLook = equipMetas.find(({ slot }) => slot === 'android')?.meta.android
  const andParts = andLook ? await loadAndroidParts(andLook) : null
  const andLayers = andParts ? androidPlaced(andParts, androidView(TV, seated), undefined, index.zmap, index.smap, androidDx(view && spv.gaze === 'right'), lift, rideId ? groundOf(placed)?.y : undefined) : []
  // 그릴 그림을 지금 받기 시작한다(그리는 쪽 renderCharacter 가 같은 캐시를 쓴다) — 아래의 염색 · 이펙트를 기다리는 동안 함께 온다.
  for (const p of [...andLayers, ...placed]) void loadImage(p.png, true).catch(() => {})
  // 염색: 착용 아이템(팔레트/HSB) + 컬러라인 피부 라인. (오래된 프리셋엔 dye 키가 없을 수 있어 방어)
  // 염색 비활성화(dyeOff) 슬롯은 수치가 있어도 렌더에서 뺀다.
  const off = snap.dyeOff || {}
  const onlyOn = <T,>(r: Record<string, T> | undefined) => Object.fromEntries(Object.entries(r || {}).filter(([k]) => !off[k])) as Record<string, T>
  const snapPal = onlyOn(snap.dyePalette), snapHsb = onlyOn(snap.dyeHsb)
  const overrides = await buildOverrides(shown.map((e) => e.meta), { palette: snapPal, hsb: snapHsb }, charTV, fi ?? false, backFrame, rideTV)
  const skinHsb = snapHsb['skin']
  const skinFam = skinDyeFamily(te.name)
  if (skinHsb && (skinHsb.h || skinHsb.s || skinHsb.b) && skinFam != null) {
    for (const meta of [bodyMeta, headMeta]) for (const l of getFrameLayers(meta, charTV, fi ?? 0, backFrame)) {
      try { overrides.set(l.png, applyHsb(await loadDyeImage(l.png), skinHsbFor(skinHsb, skinFam), l.png)) } catch (_) {}
    }
  }
  // 이펙트(망토 등 ItemEff): 착용 아이템의 이펙트를 정지 프레임0으로 합성.
  const curBody = placed.find((pl) => pl.slot === 'body' && pl.name === 'body')
  const bnav = refNav && curNav ? refNav : curBody?.map?.navel // 배꼽을 되돌렸으면 발도 그만큼(= stand1 배꼽 기준)
  const foot = { x: bnav ? -bnav.x : 8, y: bnav ? -bnav.y : 21 }
  const brow = anchors.brow ? { x: anchors.brow.x, y: anchors.brow.y } : foot
  // 거대한 몸 · 변신 링은 몸에 입은 아이템의 이펙트를 그리지 않는다(원본 hideEffect) — 미리보기와 같은 규칙. 캐릭터 밖에 서는 것은 그대로(ILLUSION_FREE_SLOTS)
  const noFx = !!equipMetas.find(({ slot }) => slot === 'ring')?.meta.illusion?.hideEffect
  const fxShown = noFx ? shown.filter(({ slot }) => ILLUSION_FREE_SLOTS.has(slot)) : shown
  const worn = await collectWornEffects(fxShown.map(({ slot, meta }) => ({ slot, id: meta.id, dyeable: meta.dyeMode !== 'none' })), spv, snapHsb, overrides).catch(() => [])
  const effects: EffectDraw[] = worn.flatMap(({ em }) => effectDraws(em, charTV.action, { foot, brow, flip: view && spv.gaze === 'right', ground: { x: foot.x, y: foot.y + lift }, ...(rideId ? { rideY: groundOf(placed)?.y } : {}) }, 0)) // 그리는 쪽(SnapThumb)이 view 의 오른쪽 시선을 반전한다
  // 파티클(제네시스 무기 · 마라벨 무기 등) — 다 퍼진 한 장(stillSim). 무기 이펙트 · 마라벨 효과를 끄거나 무기를 숨기는 링이면 없다(미리보기와 같은 규칙).
  const ringIll = equipMetas.find(({ slot }) => slot === 'ring')?.meta.illusion
  const pHide = noFx || !!ringIll?.hideWeapon
  const pIdx = pHide && !shown.some(({ slot }) => ILLUSION_FREE_SLOTS.has(slot)) ? {} : await loadParticleIndex() // 다 가려지면 받지 않는다
  const spots = shown.filter(({ slot, meta }) => pIdx[meta.id] && (!pHide || ILLUSION_FREE_SLOTS.has(slot))).flatMap(({ slot, meta }) => shownSpots(spotsFor(pIdx[meta.id], charTV.action), slot, spv))
  const pDescs = new Map<string, ParticleDesc>()
  for (const d of await Promise.all([...new Set(spots.map((x) => x.name))].map((n) => loadParticle(n)))) if (d) pDescs.set(d.name, d)
  const particles = placeParticles(spots, pDescs, foot, (d) => stillSim(d))
  // 탑승 중엔 가로 정렬 기준이 다르다(포즈마다 폭이 달라진다) — 메탈아머는 메카(mount) bbox, 그 외는 캐릭터 navel.
  const center = rideId ? (rideItem?.ridingCenterMount ? 'mount' : 'x') : undefined
  return { placed: [...andLayers, ...(snap.hidden?.skin ? dropBase(placed) : placed)], overrides, effects, ...(particles.length ? { particles } : {}), ...(center ? { center } : {}), ...(lift ? { lift } : {}) }
}

// ── 합성 결과 캐시 ─────────────────────────────────────────────────────────────
// 광장에서 자유 코디 ↔ 블아 대회 필터를 오가도 느려지지 않게 합성 결과를 기억한다.
// 필터를 바꾸면 카드 키(post.id)가 전부 바뀌어 18~54장이 통째로 언마운트→재마운트되는데, 합성 결과를
// 기억하지 않으면 **돌아올 때마다 처음부터 다시** 조립·염색한다. 게다가 시작된 합성은 중간에 멈출 수
// 없어서(네트워크·픽셀 작업의 연쇄 await) 빨리 오갈수록 버려질 작업이 메인 스레드에 쌓인다.
//  · 같은 코디(스냅샷)면 결과를 그대로 재사용한다 → 되돌아온 필터는 계산 0.
//  · 같은 키를 여러 장이 동시에 부르면 한 번만 계산하고 나눠 쓴다(같은 코디를 올린 사람이 여럿일 때).
//  · 중간에 취소된 카드의 작업도 캐시에 남으므로 헛일이 되지 않는다.
// 담기는 건 배치 정보(작은 객체)와 염색 캔버스 **참조**(실물은 dye.ts 의 캐시가 이미 쥐고 있다)라 가볍다.
// 120 칸 = 광장 전체(현재 96장) + 여유. 오래된 것부터 밀려난다 — 밀려나도 다시 합성하면 되는 값이라 안전하고,
// 염색 캔버스를 참조로 붙들고 있으므로 무한정 키우지 않는다(모바일 메모리).
const composeCache = new LRU<SnapComposite | null>(120)
const composeFlight = new Map<string, Promise<SnapComposite | null>>()
const FLIGHT_MS = 8000

export const snapKey = (snap: Snapshot): string => JSON.stringify(snap)
// 카탈로그(index)는 loadIndex 를 부를 때마다 **새 객체**다(공유 카드 만들기 등에서 따로 받는다). 내용이 달라지면
// 결과도 달라지므로 객체마다 번호를 붙여 캐시를 나눈다 — 길이 같은 걸로 퉁치면 패치 직후 옛 결과가 섞일 수 있다.
const indexIds = new WeakMap<Index, number>()
let nextIndexId = 0
const indexId = (index: Index) => {
  let id = indexIds.get(index)
  if (id === undefined) { id = ++nextIndexId; indexIds.set(index, id) }
  return id
}
const cacheKey = (key: string, index: Index, animaRaces: AnimaRace[], view?: boolean) => `${key}|${indexId(index)}|${animaRaces.length}${view ? '|v' : ''}`

// 이미 합성해 둔 코디인지 **동기로** 본다 → 맞으면 줄(thumbQueue)을 서지 않고 그 자리에서 바로 그린다.
export function composePeek(key: string, index: Index, animaRaces: AnimaRace[], view?: boolean): SnapComposite | null | undefined {
  const k = cacheKey(key, index, animaRaces, view)
  return composeCache.has(k) ? (composeCache.get(k) ?? null) : undefined
}

export function composeSnapshotCached(key: string, snap: Snapshot, index: Index, animaRaces: AnimaRace[], view?: boolean): Promise<SnapComposite | null> {
  const k = cacheKey(key, index, animaRaces, view)
  if (composeCache.has(k)) return Promise.resolve(composeCache.get(k) ?? null)
  let p = composeFlight.get(k)
  if (!p) {
    p = composeSnapshot(snap, index, animaRaces, view)
      .then((r) => { composeCache.set(k, r); return r })
      .finally(() => { if (composeFlight.get(k) === p) composeFlight.delete(k) })
    composeFlight.set(k, p)
    // 오래 끝나지 않는 합성은 진행 중 목록에서 뺀다 — 다시 부르면 새로 시작한다(SnapThumb 의 다시 줄서기). 늦게라도 끝나면 캐시에는 남는다
    const mine = p
    setTimeout(() => { if (composeFlight.get(k) === mine) composeFlight.delete(k) }, FLIGHT_MS)
  }
  return p
}

// 형상변이 목록은 세션에 한 번만 받는다. ⚠️ **동기로 꺼낼 수 있어야** 한다 —
// 카드가 빈 배열로 한 번 그리고 목록이 도착한 뒤 또 그리면 카드마다 합성이 두 번씩 돌았다(같은 제보).
let animaReady: AnimaRace[] | null = null
export const animaNow = (): AnimaRace[] | null => animaReady
export function animaOnce(): Promise<AnimaRace[]> {
  return loadAnima().then((r) => { animaReady = r; return r })
}
