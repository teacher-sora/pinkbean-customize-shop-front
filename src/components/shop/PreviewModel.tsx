'use client'

/*
 * PreviewModel — 실제 스프라이트 합성 미리보기(자체완결, 고성능).
 *  - 프레임을 "미리 조립"(spec)해 두고, 이미지 프리로드 후 명령형 rAF 루프로 캔버스에 직접 그린다
 *    → 애니메이션/이펙트 중 React 리렌더 없음(부드럽고 렉 없음).
 *  - navel 고정 + stabOffset + centerX(body navel 중심)로 장비/프레임 무관하게 중앙 고정.
 *  - 아이템 이펙트(ItemEff)와 형상변이(anima) 합성. 뒷쪽=rope 첫 프레임 정지.
 * ⚠️ 다음 단계: 염색 시각화(dye.buildOverrides).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { EffectDraw } from '@/lib/core/render'
import type { PlacedLayer } from '@/lib/core/assemble'
import { assemble, dropBase, dropWeaponEffects, footOf, groundOf, ILLUSION_FREE_SLOTS, weaponActionKey, frameDelays, getFrameLayers, hasBackFrame, isBackFrame, weaponPose, type AssembleInput } from '@/lib/core/assemble'
import { loadAnima, loadEffect, loadEffectIndex, loadFloatItems, loadMeta, loadParticle, loadParticleIndex, loadWeaponMotion, type AnimaRace, type WeaponMotion, type EffectMeta, type ItemMeta, type ListItem } from '@/lib/core/data'
import { androidDx, androidKey, androidPlaced, androidView, loadAndroidParts, type AndroidParts } from '@/lib/core/android'
import { ParticleSim, placeParticles, shownSpots, spotsFor, stillSim, type ParticleDesc, type ParticleDraw, type ParticleSpot } from '@/lib/core/particle'
import { applyHsb, loadDyeImage, buildOverrides, skinHsb as skinHsb2, type HsbParams, type PaletteParams } from '@/lib/core/dye'
import { effectDraws, effectGroups, effectGroupsFor, effectPeriods, loadImage, renderCharacter, ringFloorOf } from '@/lib/core/render'
import { PV_ACTIONS_FLAT, PV_EXPRS, PV_WEAPONS, type Pv } from '@/lib/catalog'
import { MODEL_REF, computeModelPlacement, zoomStepScale } from '@/lib/core/modelPlacement'
import { modelShotBlob, setPreviewShot, type ModelShot } from '@/lib/canvasExport'
import { chatAnimPeriods, chatAnimSig, chatAnimated, chatRefOf, emoFrameAt, type ChatDraw, type ChatRef } from '@/lib/core/chatUi'
import { heroBaseProbe, useHeroView } from '@/lib/heroView'
import { bindImageMenu, type GifMenu } from '@/lib/canvasMenu'
import { setStageFloor } from '@/lib/stageFloor'
import { isStacked } from '@/lib/useBreakpoint'
import { DEFAULT_TONE, MOVE_POSTURE_ACTIONS, PREVIEW_FRACTION, viewTone, chatDrawOf, PREVIEW_FRACTION_MOBILE, PREVIEW_MARGIN, ZOOM_WORLD, ZOOM_WORLD_M, animaLayers, buildView, fixedExpr, frameAtElapsed, frameAtElapsedAlt, frameCycleMs, resolveAction, ridingSeatedSet, chairSeat, chairLift, skinDyeFamily } from '@/lib/shopData'
import { peekSavedZoom, useShop, type DotOffsets } from './ShopContext'
import { useLiveRedraw } from './useLiveRedraw'
import { useIsoLayoutEffect } from '@/lib/uiState'
import styles from './PreviewModel.module.css'

// 라이딩 중 "앉은 채" 나오는 액션(캐릭터=sit, 재규어가 대신 움직임)은 shopData.ridingSeatedSet 하나로 정한다 —
// 미리보기·부위 카드·프리셋/광장 카드가 같은 답을 내야 한다.


// 미리보기를 코디 상태 대신 주어진 값으로 그린다(염색 창의 보기 모델 — render/DyeModelPreview).
// 그리는 규칙(액션 · 표정 · 무기 모션 · 이펙트 · 애니메이션 · 염색)은 그대로이고, 배경 바닥(stageFloor)은 알리지 않는다.
export type PreviewSource = {
  equipped: Record<string, ListItem | null>; hidden: Record<string, boolean>; tone: number
  palette: Record<string, PaletteParams>; hsb: Record<string, HsbParams>; dotPos: Record<string, DotOffsets>
  bare?: boolean // 몸 · 머리를 그리지 않고(뼈대로만 쓰고) 아이템만, 그 그림의 가운데를 상자 가운데에 — 염색 창의 '아이템' 보기(사용자 지시)
  pv: Pv; interacting: boolean                       // interacting = 발색 조절 중(애니메이션을 멈추고 보이는 프레임만 칠한다)
  zoomMults: Record<number, number>; fraction: (h: number) => number
}

// 모바일 히어로 기본 높이(--pb-hero-base — lib/mobileFit). '크게' · '캐릭터만'의 캐릭터 = 기본 보기 크기 × 배수
const heroBaseH = () => (typeof document === 'undefined' ? 216 : heroBaseProbe().offsetHeight || 216)

// 부유 아이템의 둥둥 뜨기 — 위로 최대 FLOAT_AMP 게임 픽셀, FLOAT_MS 한 바퀴(원본에 값이 없어 게임 화면으로 맞췄다).
const FLOAT_AMP = 5
const FLOAT_MS = 2400
// 이펙트를 첫 프레임(repFrame)으로 고정한 사본 — 펫을 '기본'에서 멈출 때 쓴다. 묶음마다 대표 프레임 한 장만 남겨 애니메이션이 돌지 않는다(두 번째 층 extra 까지).
function freezeEffect (em: EffectMeta): EffectMeta {
  const one = (g: EffectMeta['groups'][string]) => ({ ...g, frames: [g.frames[g.repFrame] || g.frames[0]], repFrame: 0 })
  const groups: EffectMeta['groups'] = {}
  for (const [k, g] of Object.entries(em.groups)) groups[k] = one(g)
  return { ...em, groups, extra: em.extra ? freezeEffect(em.extra) : undefined }
}
// 보이는 프레임을 칠한 뒤 전 프레임 염색을 시작하기까지 — 연달아 입는 동안은 전 프레임을 건너뛰어 새 아이템이 바로 입혀진다
const FULL_DYE_WAIT_MS = 150

// cmp: 코디 비교의 고른 칸(preview/PreviewStage) — 칸 높이에 맞춘 비율로 그리고, 그림을 다 그릴 때마다 알린다(칸을 옮긴 직후 직전 칸의 그림이 비치지 않게 가려 두었다가 연다).
export default function PreviewModel({ src, cmp }: { src?: PreviewSource; cmp?: { fraction: number; onDrawn: (w: number, h: number) => void } } = {}) {
  const shop = useShop()
  const { index, bp } = shop
  // 염색 비활성화 슬롯은 제외된 렌더용 값
  const equipped = src?.equipped ?? shop.equipped, hidden = src?.hidden ?? shop.hidden, tone = viewTone(src?.tone ?? shop.tone, hidden), pv = src?.pv ?? shop.pv
  const dyePalette = src?.palette ?? shop.renderPalette, dyeHsb = src?.hsb ?? shop.renderHsb, dotPos = src?.dotPos ?? shop.dotPos
  const dyeInteracting = !!src?.interacting
  const zoomMults = src?.zoomMults ?? (bp === 'mobile' ? ZOOM_WORLD_M : ZOOM_WORLD) // 휴대폰은 1배가 작다(shopData.ZOOM_WORLD_M)
  const [metas, setMetas] = useState<Map<string, ItemMeta>>(new Map())
  const [dyeOverrides, setDyeOverrides] = useState<Map<string, HTMLCanvasElement>>(new Map())
  const [effectIndex, setEffectIndex] = useState<Set<string>>(new Set())
  const [effMetas, setEffMetas] = useState<Map<string, EffectMeta | null>>(new Map()) // null = 로드 실패(대기 해제용)
  const [animaRaces, setAnimaRaces] = useState<AnimaRace[]>([])
  // cf = 잴 때의 비교 칸 비율(비교 중이 아니면 null). 비율을 칸 크기와 **같이** 바꾼다 — 비교를 켜고 끌 때 새 비율 · 옛 크기로 한 번 그리면
  // 캐릭터와 배경 장면이 크게 그려졌다가 줄어 화면이 흔들렸다(사용자 지적)
  const [dims, setDims] = useState<{ w: number; h: number; dpr: number; cf: number | null }>({ w: 0, h: 0, dpr: 1, cf: null })
  const cmpFracRef = useRef<number | null>(cmp?.fraction ?? null)
  cmpFracRef.current = cmp?.fraction ?? null
  // 세로 스택(태블릿+모바일)은 미리보기 영역이 낮고 넓다 → PC 비율(0.25)이면 모델이 콩알만 해진다.
  // 모바일 미리보기 크기(lib/heroView): 칸이 커져도 캐릭터를 칸 높이에 그대로 비례시키지 않는다(캐릭터만에서 화면을 넘친다).
  // 마네킹 키를 기본 칸 기준의 1.5배(크게) · 2배(캐릭터만)로 정하고, 남는 자리는 여백(모자 · 무기 · 이펙트가 잘리지 않게)으로 둔다.
  const hv = useHeroView()
  const heroGrow = !src && dims.cf == null && bp === 'mobile' && hv !== 'base' ? (hv === 'wide' ? 1.5 : 2) : 1
  const cmpDrawn = useRef(cmp?.onDrawn)
  cmpDrawn.current = cmp?.onDrawn
  const fraction = src ? src.fraction(dims.h) : dims.cf != null ? dims.cf : isStacked(bp)
    ? (heroGrow > 1 && dims.h > 0 ? (PREVIEW_FRACTION_MOBILE * heroBaseH() * heroGrow) / dims.h : PREVIEW_FRACTION_MOBILE)
    : PREVIEW_FRACTION
  const bare = !!src?.bare
  const [dyeSettling, setDyeSettling] = useState(false) // 이펙트/피부 전 프레임 염색 중(애니메이션 잠깐 정지 → 점멸 방지)
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // 애니메이션 시계(effect 밖에 유지). 염색·착용·이펙트 변경으로 그리기 effect 가 연달아 재실행돼도 프레임이 0으로
  // 되돌아가지 않게 한다 — 되돌아가면 숨쉬기 모션 중이던 상체가 첫 프레임 자세로 툭툭 튀어 "일렁"인다.
  // 액션·시선·프레임 구성이 바뀔 때만 0부터. 정지(발색 드래그·전 프레임 염색 중)는 시계를 멈춘다.
  const clockRef = useRef({ key: '', elapsed: 0, since: 0, running: false })
  const drawSeqRef = useRef(0) // 가장 최근에 시작한 합성만 캔버스에 반영(늦게 끝난 이전 합성이 덮어쓰기 방지)
  // 우클릭 "이미지 복사"용 스냅샷 — 화면 미리보기와 별개로, 정사각형·큰 모델 이미지를 즉석에서 그리기 위한
  // 현재 프레임(정지=0프레임) 합성 입력. draw effect 가 매번 최신값으로 갱신한다.
  const copyRef = useRef<{
    placed: PlacedLayer[]; effects: EffectDraw[]; particles: ParticleDraw[]; chat?: ChatDraw; flip: boolean
    centerXOnly: boolean; centerMount: boolean; override: Map<string, HTMLCanvasElement>
    cDx: number; cDy: number; chatRef: ChatRef | null
  } | null>(null)
  // 우클릭 "움짤 저장"용 — 지금 그리는 동작의 전 프레임과 움직이는 것들(이펙트 · 입자 · 부유). draw effect 가 그림을 그리기 시작할 때 갱신한다.
  const animRef = useRef<{
    frames: { placed: PlacedLayer[]; foot: { x: number; y: number }; brow: { x: number; y: number }; navel: { x: number; y: number }; core: { x: number; y: number }; flip?: boolean; ground?: { x: number; y: number }; rideY?: number }[]
    delays: number[]; animated: boolean; pingpong: boolean; effList: EffectMeta[]; action: string
    spots: ParticleSpot[]; descs: Map<string, ParticleDesc>; floating: boolean; ringFloor?: number; chatRef: ChatRef | null
    // 미리보기 캔버스의 판(게임 1배 상자 · 기준점)과 칸 안 자리(디바이스 px) — 배경 움짤이 같은 자리에 얹는다
    stage: { box: { w: number; h: number }; anchor: { x: number; y: number }; scale: number; left: number; top: number; dpr: number }
  } | null>(null)

  // 표시 영역(div) 크기 + dpr 실측. dpr 변경(브라우저 줌/모니터 이동)은 window resize 로도 잡는다.
  const measureRef = useRef<() => void>(() => {})
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const measure = () => {
      const w = el.clientWidth, h = el.clientHeight, dpr = window.devicePixelRatio || 1, cf = cmpFracRef.current
      if (w > 0 && h > 0) setDims((d) => (d.w === w && d.h === h && d.dpr === dpr && d.cf === cf ? d : { w, h, dpr, cf }))
    }
    measureRef.current = measure
    measure()
    const ro = new ResizeObserver(measure); ro.observe(el)
    window.addEventListener('resize', measure)
    return () => { ro.disconnect(); window.removeEventListener('resize', measure) }
  }, [])
  // 비교를 켜고 끄면 칸 크기가 바뀐 그 커밋에서 바로 다시 잰다(그리기 전에 — ResizeObserver 를 기다리면 한 번 어긋나게 그린다)
  useIsoLayoutEffect(() => { measureRef.current() }, [cmp?.fraction])

  const toneEntry = index
    ? index.base.tones.find((t) => t.tone === tone) || index.base.tones.find((t) => t.tone === DEFAULT_TONE) || index.base.tones[0]
    : null
  const bodyId = toneEntry?.body
  const headId = toneEntry?.head

  useEffect(() => { loadEffectIndex().then(setEffectIndex).catch(() => {}) }, [])
  // 파티클(제네시스 무기의 붉은 파장 등)과 무기의 제 프레임 움직임 — 색인은 한 번만 받는다.
  const [particleIndex, setParticleIndex] = useState<Record<string, Record<string, ParticleSpot[]>>>({})
  const [partDescs, setPartDescs] = useState<Map<string, ParticleDesc>>(new Map())
  const [weaponMotion, setWeaponMotion] = useState<WeaponMotion>({})
  const [floatItems, setFloatItems] = useState<Record<string, number>>({})
  useEffect(() => { loadParticleIndex().then(setParticleIndex); loadWeaponMotion().then(setWeaponMotion); loadFloatItems().then(setFloatItems) }, [])
  useEffect(() => { loadAnima().then(setAnimaRaces).catch(() => {}) }, [])
  // 안드로이드의 부위(피부 · 헤어 · 성형 · 옷 meta) — 착용 meta 와 따로 받는다. CDN 에 없는 부위가 있어도 기다림이 멈추지 않게(core/android)
  const andItem = equipped['android'] && !hidden['android'] ? equipped['android'] : null
  const andLook = andItem ? andItem.android ?? metas.get(andItem.id)?.android : undefined
  const [andParts, setAndParts] = useState<{ key: string; parts: AndroidParts | null } | null>(null)
  useEffect(() => {
    if (!andLook) return
    const key = androidKey(andLook)
    if (andParts?.key === key) return
    let alive = true
    loadAndroidParts(andLook).then((parts) => { if (alive) setAndParts({ key, parts }) })
    return () => { alive = false }
  }, [andLook, andParts])
  useEffect(() => {
    if (!index || !bodyId || !headId) return
    const need = new Set<string>([bodyId, headId])
    for (const it of Object.values(equipped)) if (it) need.add(it.id)
    const missing = [...need].filter((id) => !metas.has(id))
    if (!missing.length) return
    let alive = true
    Promise.all(missing.map((id) => loadMeta(id).then((m) => [id, m] as const).catch(() => null))).then((res) => {
      if (!alive) return
      setMetas((prev) => { const n = new Map(prev); for (const r of res) if (r) n.set(r[0], r[1]); return n })
    })
    return () => { alive = false }
  }, [index, bodyId, headId, equipped, metas])
  useEffect(() => {
    if (!effectIndex.size) return
    const missing: string[] = []
    for (const it of Object.values(equipped)) if (it && effectIndex.has(String(parseInt(it.id, 10))) && !effMetas.has(it.id)) missing.push(it.id)
    if (!missing.length) return
    let alive = true
    Promise.all(missing.map((id) => loadEffect(id).then((m) => [id, m ?? null] as const).catch(() => [id, null] as const))).then((res) => {
      if (!alive) return
      setEffMetas((prev) => { const n = new Map(prev); for (const r of res) n.set(r[0], r[1]); return n })
    })
    return () => { alive = false }
  }, [equipped, effectIndex, effMetas])

  // 표정 얼굴장식(fixedEmotion)을 착용 중이면 표정을 그 값으로 고정한다. 숨김(hidden) 처리된 슬롯은 제외 —
  // 안 보이는 아이템이 표정을 붙잡고 있으면 안 되니까. 연출 설정(pv.expr)은 건드리지 않고 여기서만 덮어쓴다.
  const fixedE = fixedExpr(Object.entries(equipped).filter(([sl]) => !hidden[sl]).map(([, it]) => it), pv.expr)
  const viewInfo = useMemo(() => buildView({ ...pv, expr: fixedE }), [pv.action, pv.weapon, fixedE, pv.ear, pv.gaze])
  // 서기·걷기 자세는 착용한 무기가 정한다(두손 전용 무기 → stand2) — assemble.weaponPose 주석 참고.
  const wpnMeta = equipped['weapon'] && !hidden['weapon'] ? metas.get(equipped['weapon'].id) : undefined
  const V = useMemo(() => weaponPose(wpnMeta, viewInfo.view), [wpnMeta, viewInfo])
  const bodyMeta = bodyId ? metas.get(bodyId) : undefined
  const headMeta = headId ? metas.get(headId) : undefined
  const ready = !!(bodyMeta && headMeta)

  // 프레임 "미리 조립"(spec) — 구조 변화(장비/뷰/톤/메타/형상변이)에만 재계산. 프레임 루프에선 재계산 안 함.
  const spec = useMemo(() => {
    if (!ready || !bodyMeta || !headMeta || !index || !bodyId || !headId) return null
    // 라이딩(탑승) 렌더 규칙(실제 게임 기준):
    //   · 기본/서기/걷기 = "앉은 채"(캐릭터 sit 고정) → 재규어가 대신 걷기/서기 애니메이션, 무기 미출력.
    //   · 전투대기/점프/사다리/밧줄/석궁사격 = 캐릭터가 "일어서서" 해당 모션 → 무기 출력.
    //   V.action 은 이미 resolved WZ 키(walk1/jump/rope/shoot2…)라 재규어 프레임과 그대로 매칭된다(없으면
    //   stand1 폴백). 뒤 시선(back)은 buildView 가 action='rope' 정지 → 재규어 rope(캐릭터 뒤)도 함께 나온다.
    //   방패는 탑승 중 항상 숨김(직업 불일치).
    // ⚠️ 착용 아이템 메타가 하나라도 아직 안 왔으면 조립하지 않는다(null → 캔버스는 직전 그림 유지). 되돌리기/다시실행·
    //    프리셋 전환처럼 여러 부위가 한꺼번에 바뀔 때 "일부 부위가 빠진 중간 상태"가 한 프레임 그려지던 티어링의 원인.
    for (const it of Object.values(equipped)) if (it && !metas.has(it.id)) return null
    // 안드로이드를 끼었으면 그 부위를 다 받을 때까지 기다린다(위와 같은 이유 — 안드로이드만 늦게 붙는 그림을 한 번 그리지 않게)
    if (andLook && andParts?.key !== androidKey(andLook)) return null
    const andP = andLook ? andParts!.parts : null
    const ridingItem = equipped['riding']
    const ridingMeta = ridingItem && !hidden['riding'] ? metas.get(ridingItem.id) : undefined
    const riding = !!ridingMeta
    // 뒤 시선(back)은 buildView 가 action='rope' 정지로 만든다 → 캐릭터도 재규어도 줄타기 뒷모습으로. 그래서
    // 뒤 시선일 땐 sit 로 덮지 않는다(안 그러면 캐릭터가 앞/옆 sit 로 나온다).
    // 아이템별 "앉는 액션"(riding.json ridingSeated). 없으면 기본 재규어 세트. 메탈아머는 조종사가 항상 앉음(전부).
    const seatedSet = ridingSeatedSet(ridingItem)
    // 뒷쪽 시선은 보통 sit 로 안 덮지만(캐릭터 등반 뒷모습), ridingBackSit(탱크)면 뒤에서도 sit 강제.
    const backOk = pv.gaze !== 'back' || !!ridingItem?.ridingBackSit
    // 의자: 어느 동작 · 시선에서나 앉는다(shopData.chairSeat). 의자와 라이딩은 함께 끼지 않는다(자리 코드 Tm)
    const chair = chairSeat(equipped, hidden)
    const seated = chair || (riding && backOk && seatedSet.has(pv.action)) // 앉은 채(캐릭터 sit)
    const charV = seated ? { ...V, action: 'sit' } : V     // 앉는 액션이면 캐릭터는 sit 로 그린다
    // 재규어 액션 키 매핑: 엎드리기(캐릭터 proneStab) → 재규어 'prone'. 나머지는 V.action 그대로 매칭된다.
    const jagV = riding ? { ...V, action: V.action === 'proneStab' ? 'prone' : V.action } : V
    // 클럭: 앉으면 재규어(jagV) 애니메이션이 주체 → 재규어가 클럭. 서면 캐릭터(charV=V) 액션이 클럭.
    // 변신 링은 캐릭터 대신 반지 그림이 돈다 → 반지가 클럭(그림 수 · 박자가 몸과 다르다).
    const ringMeta = equipped['ring'] && !hidden['ring'] ? metas.get(equipped['ring'].id) : undefined
    const transform = ringMeta?.illusion?.kind === 'transform'
    const rideClock = seated && riding
    const delays = transform ? frameDelays(ringMeta!, charV) : frameDelays((rideClock ? ridingMeta : bodyMeta) ?? bodyMeta, rideClock ? jagV : charV)
    const N = Math.max(1, delays.length)
    // stabOffset 기준 navel = stand1 고정(라이딩 포함). 액션 내 navel 드리프트는 "상체 상하 모션"이므로 죽이지
    // 않는다(발은 고정, 상체가 오르내림). 라이딩 가로 정렬은 렌더의 centerXOnly 가 담당(세로는 이 드리프트 유지).
    const refNav = bodyMeta.frames['stand1']?.[0]?.layers?.find((l) => l.name === 'body')?.map?.navel
    // 형상변이(정적 파츠) — 프레임 공통. 공용 헬퍼(리스트 카드와 동일 로직).
    const animaParts = animaLayers(pv.form, animaRaces)
    // 의자는 의자가 딛는 줄(발 - bodyRelMove)이 바닥이다 — 그 아래로 안드로이드를 세우고(아래), 화면은 그 절반만큼 올린다(raise)
    const lift = chair ? chairLift(equipped['chair']) : 0
    const andV = andP ? androidView(V, seated) : null
    // '기본'(정지)에서도 머리에 붙는 아이템이 그 액션의 프레임을 따로 가지면(액션 헤어 · 움직이는 모자) 그것만 돈다 — 망토 · 무기
    // 이펙트가 정지 화면에서도 도는 것과 같다(사용자 지시). 캐릭터(몸 · 머리)와 몸에 붙는 옷 · 탈것은 0번 프레임에 그대로 둔다:
    // 옷은 몸과 함께 숨 쉬는 프레임이라 몸이 멈춘 채 돌리면 어긋나고, 재규어는 통짜 그림이라 돌리면 1px 씩 떨린다.
    // 박자는 게임처럼 몸의 그 액션 박자(delays)를 따른다.
    const itemMotion = viewInfo.isStatic && pv.action === 'basic' && pv.gaze !== 'back'
    // 무기는 그림이 바뀌는 레이어만 돈다(weapons/motion.json). 손에 든 본체는 첫 프레임 그림에 고정하고(숨쉬기 프레임은 위아래 · 좌우로
    // 밀리고 모양도 조금씩 달라 몸이 멈춘 채 돌리면 손에서 떨린다), 이펙트 · 떠다니는 조각만 프레임대로 돌린다(사용자 지시).
    const weaponEntry = (m: ItemMeta, v: typeof charV) => {
      const e = weaponMotion[m.id]?.[weaponActionKey(m, v)]
      return e && !Array.isArray(e) && Object.keys(e).length ? e : null
    }
    const ownMotion = (m: ItemMeta, v: typeof charV) => m.slot === 'weapon'
      ? !!weaponEntry(m, v)
      : !!m.frames['base'] && ((m.frames as Record<string, unknown[]>)[v.action]?.length ?? 0) > 1
    let itemAnimated = false
    const frames = Array.from({ length: N }, (_, fi) => {
      let weaponLive: Record<string, [number, number][]> | null = null
      // 정지 + 아이템만 돌 때: 캐릭터는 0번 프레임(지금까지의 정지 화면과 같다), 아이템만 fi.
      const ci = itemMotion ? 0 : fi
      // 이 프레임만 뒷모습인가(두손/한손 스윙 마무리) — 맞으면 머리·헤어도 뒷프레임을 쓰고 얼굴은 숨긴다.
      // (사다리·밧줄은 액션 자체가 뒷모습이라 이 판단 없이도 같은 결과가 나온다.)
      const backFrame = isBackFrame(bodyMeta, charV, ci)
      const items: AssembleInput[] = [
        // 몸통/머리/코스튬은 charV(앉는 액션이면 sit, 아니면 선택 액션). 탈것만 V(자기 액션으로 애니메이션).
        { itemId: bodyId, slot: 'body', vslot: null, layers: getFrameLayers(bodyMeta, charV, ci) },
        { itemId: headId, slot: 'head', vslot: null, layers: getFrameLayers(headMeta, charV, ci, backFrame) },
      ]
      for (const [slot, it] of Object.entries(equipped)) {
        if (!it || hidden[slot]) continue
        if ((riding || chair) && slot === 'shield') continue // 탑승 중 · 의자에 앉으면 방패 숨김
        if (seated && slot === 'weapon') continue  // 앉은 채(기본/서기/걷기)에선 무기 미출력
        const m = metas.get(it.id); if (!m) continue
        const itemV = slot === 'riding' ? jagV : charV // 탈것은 자기(매핑된) 액션, 나머지는 캐릭터 포즈(sit/선택)를 따른다
        // 탈것(riding)은 자기 액션을 도는 별도 모델이라 캐릭터의 뒷프레임 판단을 붙이지 않는다.
        // 정지('기본' 액션)면 프레임 번호를 넘기지 않는다 → 머리부착 아이템은 대표 그림(카드와 같은 규칙, assemble.stillIndex).
        const moves = itemMotion && slot !== 'riding' && ownMotion(m, itemV)
        if (moves) itemAnimated = true
        if (moves && slot === 'weapon') weaponLive = weaponEntry(m, itemV)
        let layers = getFrameLayers(m, itemV, moves ? fi : viewInfo.isStatic ? undefined : fi, slot === 'riding' ? false : backFrame)
        // 무기: 도는 레이어만 이 프레임, 나머지(본체)는 정지 그림.
        if (slot === 'weapon' && weaponLive) { const live = weaponLive; layers = [...getFrameLayers(m, itemV, undefined, backFrame).filter((l) => !live[l.name]), ...layers.filter((l) => live[l.name])] }
        layers = dropWeaponEffects(slot, layers, pv.wEffect)
        items.push({ itemId: m.id, slot, vslot: m.vslot ?? null, layers, invisibleFace: m.invisibleFace, name: m.name, dotOffsets: dotPos[m.id] })
      }
      items.push(...animaParts)
      // navel-only 앵커링은 프레임마다 navel 의 스프라이트 내부 위치가 달라 몸통이 몇 px 흔들린다. 매 프레임
      // stand1 navel 기준으로 보정(stabOffset)해 몸통·옷은 고정되고 팔·다리만 움직이게 한다.
      // ⚠️ 이 보정을 무효화하지 않도록 렌더는 centerX(navel 재중심) 대신 고정 anchor 를 쓴다.
      const { placed: assembled, anchors } = assemble(items, index.zmap, index.smap)
      const wl = weaponLive as Record<string, [number, number][]> | null
      const nudgeOf = (p: PlacedLayer) => { const o = p.slot === 'weapon' ? wl?.[p.name] : undefined; return o?.length ? o[fi % o.length] : null }
      const raw = wl ? assembled.map((p) => { const o = nudgeOf(p); return o && (o[0] || o[1]) ? { ...p, x: p.x + o[0], y: p.y + o[1] } : p }) : assembled
      const curBody = raw.find((p) => p.slot === 'body' && p.name === 'body')
      const curNav = curBody?.map?.navel
      // 캐릭터 stab = 발(origin) 고정, 몸통/사지만 움직임(stand1 navel 기준). 앉은 채(seated)면 stab 없음(안장 위 원위치).
      const stab = refNav && curNav ? { x: curNav.x - refNav.x, y: curNav.y - refNav.y } : { x: 0, y: 0 }
      // ⚠️ stab 은 캐릭터+마운트 "전 레이어에 균일" 적용해야 한다. 마운트를 stab 에서 빼면
      //   centerX/centerMount(캐릭터 navel/마운트 bbox 재중심)에서 stab 만큼 마운트가 어긋난다(카드는 stab 이
      //   없어 안 어긋남 → 미리보기만 왼쪽 치우침). 균일 적용하면 재중심에서 stab 이 상쇄돼 카드와 동일해진다.
      const shift = riding && seated ? { x: 0, y: 0 } : stab
      const placed0 = shift.x || shift.y ? raw.map((p) => ({ ...p, x: p.x + shift.x, y: p.y + shift.y })) : raw
      // 안드로이드: 캐릭터 옆(뒤쪽)에 같은 바닥으로 — 캐릭터가 의자에 앉았으면 의자가 딛는 바닥에 선다. 캐릭터보다 먼저(뒤에) 그린다
      const placed = andP && andV ? [...androidPlaced(andP, andV, ci, index.zmap, index.smap, androidDx(viewInfo.flip), lift, riding ? groundOf(placed0)?.y : undefined), ...placed0] : placed0
      // 발 = 몸 그림의 origin(일루전이 몸을 옮겼으면 옮긴 자리 — 바닥 장면이 이 높이에 깔린다). 변신은 몸이 없어 맨몸의 발.
      const bnav = curBody?.map?.navel
      const bf = footOf(raw)
      const foot = bf ? { x: bf.x + stab.x, y: bf.y + stab.y } : { x: (bnav ? -bnav.x : 8) + stab.x, y: (bnav ? -bnav.y : 21) + stab.y }
      const brow = anchors.brow ? { x: anchors.brow.x + stab.x, y: anchors.brow.y + stab.y } : foot
      // navel = 배꼽(월드 원점) + 같은 보정 — 허리 · 몸통에 붙는 이펙트(pos 4 — 소울). flip · ground = 펫 자리(pos 5 — 늘 캐릭터 왼쪽, 의자에 앉으면 의자가 딛는 바닥)
      return { placed: bare || hidden.skin ? dropBase(placed) : placed, foot, brow, navel: stab, core: stab, flip: viewInfo.flip, ground: { x: foot.x, y: foot.y + lift }, ...(riding ? { rideY: groundOf(placed0)?.y } : {}) }
    })
    // core = 소울 자리(pos 7): 서기 0프레임의 배꼽 = 첫 프레임의 발 + stand1 배꼽. 모든 프레임이 같은 값을 본다 — 숨 쉬기 · 동작 · 탈것의 출렁임에 흔들리지 않는다
    // (사용자 지시 — 칭호 · 명찰처럼 고정. 배꼽(navel)을 따르면 프레임마다 1~2px 씩 움직였다)
    const core = frames[0] && refNav ? { x: frames[0].foot.x + refNav.x, y: frames[0].foot.y + refNav.y } : frames[0]?.navel
    if (core) for (const f of frames) f.core = core
    // 핑퐁(왕복)은 "캐릭터가 클럭"일 때(전투대기 등 일어선 액션)만. 앉은 채(seated)는 재규어가 클럭이고 4족
    // 보행은 루프여야 뒷발이 되돌아가며 움찔하지 않는다. (전투대기가 중간에 툭 끊기던 건 라이딩 전체를 loop 로
    // 막았기 때문 — seated 아닐 때는 원래대로 왕복시킨다.)
    // 메탈아머(ridingCenterMount)는 메카(마운트)를 중앙정렬, 그 외 라이딩은 캐릭터(navel) 가로 중앙정렬(centerXOnly).
    const centerMount = riding && !!ridingItem?.ridingCenterMount
    // 바닥에 닿는 높이(navel 기준). 맨몸은 발, 탑승 중이면 탈것의 원점 — 배경 장면이 이 높이에 바닥을 깐다(lib/stageFloor).
    const mount = riding ? frames[0]?.placed.find((p) => p.slot === 'riding' && p.name.startsWith('mount')) : undefined
    // 의자는 캐릭터와 의자가 딛는 바닥의 가운데가 화면 가운데에 오게 그 절반만큼 올린다(raise)
    const ground = mount ? mount.y + mount.origin.y : (frames[0]?.foot.y ?? 21) + lift
    const raise = Math.round(lift / 2)
    // 멈춘 프레임(pv.frame — 연출 설정 > 액션에서 고른 자세): 그 한 장만 남긴다. 복사 · 움짤 · 염색이 모두 이 목록을 보므로 함께 따른다.
    // 이펙트 · 입자는 계속 돈다(몸만 멈춘다 — 게임에서 멈춰 선 캐릭터의 망토 이펙트가 도는 것과 같다)
    const fz = !viewInfo.isStatic && pv.frame >= 0 && pv.frame < N ? pv.frame : -1
    if (fz >= 0) return { frames: [frames[fz]], delays: [delays[fz]], N: 1, riding, chair, centerMount, ground, raise, animated: false, pingpong: false, frozen: fz }
    return { frames, delays, N, riding, chair, centerMount, ground, raise, animated: (!viewInfo.isStatic || itemAnimated) && N > 1, pingpong: !seated && MOVE_POSTURE_ACTIONS.has(pv.action), frozen: -1 }
  }, [ready, bodyMeta, headMeta, index, bodyId, headId, equipped, hidden, metas, andLook, andParts, animaRaces, dotPos, pv.form, pv.wEffect, pv.gaze, pv.action, pv.frame, V, viewInfo.isStatic, weaponMotion, bare])
  // 아이템만 볼 때의 가운데 — 합성이 바뀔 때마다 새로(첫 프레임의 bbox 로 한 번 정하고 애니메이션 내내 같은 자리)
  const bareBox = useMemo(() => (bare ? {} : undefined), [bare, spec, dims, pv.zoom]) // eslint-disable-line react-hooks/exhaustive-deps

  // 그릴 파티클 자리 — 이펙트와 같은 규칙으로 끈다(부위 숨김 · 무기 이펙트 끔 · 마라벨 효과 끔 · 이펙트를 숨기는 링).
  const partSpots = useMemo(() => {
    const ring = equipped['ring'] && !hidden['ring'] ? metas.get(equipped['ring'].id) : undefined
    const hide = !!(ring?.illusion?.hideEffect || ring?.illusion?.hideWeapon)
    const out: ParticleSpot[] = []
    for (const [slot, it] of Object.entries(equipped)) {
      if (!it || hidden[slot] || !particleIndex[it.id]) continue
      if (hide && !ILLUSION_FREE_SLOTS.has(slot)) continue // 링은 몸에 입은 것의 입자만 가린다
      out.push(...shownSpots(spotsFor(particleIndex[it.id], V.action), slot, { wEffect: pv.wEffect, mlFx: pv.mlFx }))
    }
    return out
  }, [equipped, hidden, metas, particleIndex, pv.wEffect, pv.mlFx, V.action])
  useEffect(() => {
    const miss = [...new Set(partSpots.map((x) => x.name))].filter((n) => !partDescs.has(n))
    if (!miss.length) return
    Promise.all(miss.map((n) => loadParticle(n).then((d) => [n, d] as const))).then((res) => {
      setPartDescs((prev) => { const m = new Map(prev); for (const [n, d] of res) if (d) m.set(n, d); return m })
    })
  }, [partSpots, partDescs])
  // 흐르는 입자는 그림을 다시 합성해도 이어져야 한다(착용 · 액션이 바뀌어도 파장이 처음부터 다시 퍼지지 않게) — 자리 번호 · 이름으로 들고 있는다.
  // 처음 만들 때 한 바퀴 돌려 두어 이미 퍼진 모습으로 시작한다.
  const simsRef = useRef(new Map<string, ParticleSim>())
  const simOf = useCallback((d: ParticleDesc, i: number) => {
    const k = `${i}|${d.name}`
    let sim = simsRef.current.get(k)
    if (!sim) { sim = new ParticleSim(d, i + 1); sim.step(Math.min(12, d.life + d.lifeVar + 1)); simsRef.current.set(k, sim) }
    return sim
  }, [])

  // 부유 — 보이는 착용 아이템 가운데 부유 아이템이 하나라도 있고 '서기' 동작일 때만. '기본'은 몸이 멈춘 화면이라 뜨지 않는다(사용자 지시).
  // 연출 설정 > 이펙트의 '부유 효과'(pv.floatFx)로 끈다(사용자 지시 — 부유는 이펙트로 본다).
  const floating = useMemo(() => pv.floatFx && pv.action !== 'basic' && (V.action === 'stand1' || V.action === 'stand2')
    && Object.entries(equipped).some(([slot, it]) => !!it && !hidden[slot] && !!floatItems[it.id]), [pv.floatFx, pv.action, V.action, equipped, hidden, floatItems])

  // 명찰 · 말풍선 — 그릴 레이어가 없고 renderCharacter 가 덧그린다(core/chatUi).
  // 말을 보낼 때마다 아래 합성 effect 를 처음부터 다시 돌리지 않는다(프레임 · 스프라이트 준비를 건너뛰고) — 값은 ref 로 넘기고
  // 그리기만 한 번 다시 부른다(redrawRef). 말풍선 그림은 채팅 칸에 적는 동안 미리 만들어 두어(core/chatUi.warmChat) 바로 나온다.
  const chat = useMemo(() => chatDrawOf(equipped, hidden, shop.chatName, shop.chatMsg, metas, shop.chatDefault, shop.chatOn && pv.baseTag), [equipped, hidden, shop.chatName, shop.chatMsg, metas, shop.chatDefault, shop.chatOn, pv.baseTag])
  const chatRef = useRef(chat), chatVer = useRef(0)
  const redrawRef = useRef<(() => void) | null>(null)
  useEffect(() => {
    if (chatRef.current === chat) return
    chatRef.current = chat; chatVer.current++
    if (copyRef.current) copyRef.current = { ...copyRef.current, chat }
    redrawRef.current?.()
  }, [chat])
  // 움직이는 이모티콘이 떠 있거나 움직이는 명찰 · 칭호 · 훈장을 끼었으면 캐릭터가 멈춰 있어도 프레임마다 그린다
  // (그리기는 시그니처의 프레임 번호가 바뀔 때만 실제로 합성한다). 판은 캐릭터 동작과 상관없는 제 시계(지금 시각)로 돈다 — 사용자 지시
  useEffect(() => {
    if (!(chat?.emo?.frames?.length && chat.t0 != null) && !chatAnimated(chat)) return
    let raf = 0
    // 캐릭터 · 이펙트 루프가 이미 돌고 있으면 그 루프가 그린다(같은 프레임에 그리기 판정을 두 번 하지 않는다 — 시그니처 · 이펙트 자리 계산이 두 배였다)
    const tick = () => { if (!clockRef.current.running) redrawRef.current?.(); raf = requestAnimationFrame(tick) }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [chat])

  const effList = useMemo(() => {
    const out: EffectMeta[] = []
    // 거대한 몸 · 변신 링은 몸에 입은 아이템의 이펙트를 그리지 않는다(원본 hideEffect). 캐릭터 밖에 서는 것(펫 · 안드로이드 · 소울 · 칭호 · 훈장 …)은 그대로(assemble.ILLUSION_FREE_SLOTS)
    const ring = equipped['ring'] && !hidden['ring'] ? metas.get(equipped['ring'].id) : undefined
    const hideFx = !!ring?.illusion?.hideEffect
    // '기본'(정지) 상태에서는 펫을 첫 프레임으로 고정한다(사용자 지시 — 펫은 캐릭터가 멈추면 함께 멈춘다). 서기 · 걷기에서는 제 애니메이션을 돈다.
    const basicPose = viewInfo.isStatic && pv.action === 'basic'
    for (const [slot, it] of Object.entries(equipped)) {
      if (!it || hidden[slot]) continue
      if (hideFx && !ILLUSION_FREE_SLOTS.has(slot)) continue
      if (slot === 'cape' && !pv.cEffect) continue
      if (slot === 'weapon' && !pv.wEffect) continue
      if (slot === 'cap' && !pv.capEffect) continue
      const em = effMetas.get(it.id); if (em) out.push((slot === 'pet' || slot === 'android') && basicPose ? freezeEffect(em) : em) // 변신 모습 로이드도 펫처럼 '기본'에서 멈춘다
    }
    return out
  }, [equipped, hidden, metas, effMetas, pv.cEffect, pv.wEffect, pv.capEffect, viewInfo.isStatic, pv.action])

  // 염색 발색 오버라이드: 착용한 헤어/성형(palette)을 선택 색상으로 리컬러한 레이어 캔버스 맵.
  // renderCharacter 가 png 키로 조회해 원본 대신 그린다. 색/뷰/착용/메타 변화 시에만 재계산(비동기).
  // 발색 슬라이더를 빠르게 드래그해도 렉 없이 바로바로 반영: single-flight(폭주 방지) + 최신값 수렴.
  // 장착 직후 지연 제거: "정지/첫 프레임에 보이는 것"(아이템 레이어 + 이펙트 프레임0 + 피부 프레임0)을 먼저
  // 칠해 즉시 반영하고(장착 시 애니메이션은 프레임0부터 재시작하므로 이게 곧 보이는 프레임), 나머지 전 프레임은
  // 백그라운드로 이어 칠한다(망토 같은 큰 이펙트도 지연 없이 염색돼 보임).
  // 염색 오버라이드가 "지금 입력"으로 계산된 것인지 판별하는 키. 착용·염색·뷰가 바뀐 직후엔 이전 착용 기준 오버라이드만
  // 있어 새 아이템이 원본색으로 한 프레임 그려졌다(되돌리기 티어링) → 키가 맞을 때까지 그리기를 보류한다.
  const dyeKey = JSON.stringify([
    Object.entries(equipped).map(([k, it]) => [k, it?.id ?? null, !!(it && metas.has(it.id)), !!(it && effMetas.has(it.id))]),
    hidden, dyePalette, dyeHsb, V, pv.gaze, pv.action, toneEntry?.name ?? '', !!bodyMeta, !!headMeta,
  ])
  const hasDye = Object.keys(dyePalette).length > 0 || Object.values(dyeHsb).some((h) => !!h && (h.h !== 0 || h.s !== 0 || h.b !== 0))
  const [ovKey, setOvKey] = useState('')
  useLiveRedraw(async (stale) => {
    const myKey = dyeKey
    const dyeable: ItemMeta[] = []
    for (const it of Object.values(equipped)) { if (!it) continue; const m = metas.get(it.id); if (m) dyeable.push(m) }
    // 라이딩 앉은 액션이면 캐릭터가 sit 로 그려지므로 염색도 sit 프레임 기준으로 계산해야 그 프레임 옷/피부
    //   png 가 칠해진다(안 그러면 선택 액션 png 만 칠해져 sit 옷이 원본색으로 보인다). ⚠️ seated 판정은 spec 과
    //   똑같이 "아이템별 ridingSeated"를 써야 한다(메탈아머는 prone/ladder/rope 도 seated라 상수만 보면 안 칠해짐).
    const dyeRidingIt = equipped['riding']
    const dyeSeatedSet = ridingSeatedSet(dyeRidingIt)
    const dyeBackOk = pv.gaze !== 'back' || !!dyeRidingIt?.ridingBackSit
    const dyeSeated = chairSeat(equipped, hidden) || (!!dyeRidingIt && !hidden['riding'] && dyeBackOk && dyeSeatedSet.has(pv.action))
    const dyeV = dyeSeated ? { ...V, action: 'sit' } : V
    // 탈것은 앉아도 자기 액션으로 그린다(위 spec 의 jagV — 엎드리기만 'prone') → 그 프레임을 칠한다
    const rideV = V.action === 'proneStab' ? { ...V, action: 'prone' } : V
    // 이 액션에 뒷모습 프레임이 섞여 있으면(두손/한손 스윙 마무리) 그 프레임의 '뒷' 스프라이트도 칠한다.
    const dyeBack = !!bodyMeta && hasBackFrame(bodyMeta, dyeV)
    // ⚠️ 1단계는 반드시 allFrames=false — 보이는 프레임만 칠해 즉시 반영한다(기존과 동일한 비용/체감속도).
    //    전 프레임은 아래 2단계에서 백그라운드로 이어 칠한다. 여기서 전 프레임을 칠하면 장착/드래그가 눈에 띄게 느려진다.
    // 실패해도 키는 반드시 갱신돼야 미리보기가 보류 상태로 멈추지 않는다 → 1단계는 예외를 삼킨다.
    // 지금 화면에 멈춰 있는 프레임. 발색 드래그 동안 애니메이션은 이 프레임에 멈춘다 — 0번만 칠하면 제 프레임으로 도는 무기
    // (겨울여우 솜펀치 등)나 이펙트가 0번이 아닌 프레임에 멈췄을 때 그 부위만 염색이 풀려 보였다. 그래서 이 프레임도 함께 칠한다.
    const clk = clockRef.current
    const shownAt = clk.running ? clk.elapsed + (performance.now() - clk.since) : clk.elapsed
    const shownFi = spec && spec.frozen >= 0 ? spec.frozen : spec?.animated ? Math.min((spec.pingpong ? frameAtElapsedAlt : frameAtElapsed)(spec.delays, shownAt), spec.frames.length - 1) : 0
    const shownFrame = spec?.frames[spec.frozen >= 0 ? 0 : shownFi]
    const ov = await buildOverrides(dyeable, { palette: dyePalette, hsb: dyeHsb }, dyeV, shownFi || false, dyeBack, rideV).catch(() => new Map<string, HTMLCanvasElement>())
    // 이펙트/피부 프레임 염색을 override(ov)에 추가. allFrames=false 면 프레임0만, true 면 전 프레임.
    // ⚠️ 프레임 png 는 반드시 "병렬 로드"(Promise.all)로 받는다 — 순차 fetch(프레임마다 await)면 큰 이펙트(망토)
    //    처럼 프레임이 많을 때 fetch 가 줄줄이 늘어져 매우 느리고 점멸한다. 병렬로 한 번에 받아 즉시 리컬러.
    // 이펙트는 이 동작에서 그려지는 묶음만 칠한다(effectGroupsFor — 그림을 받는 쪽과 같은 고르기). 모든 동작의 묶음을 칠하면 날개 망토처럼
    // 묶음이 많은 이펙트는 수백 장을 받아 칠하느라 다음 장착이 그 뒤로 밀렸고, 염색 캐시(400칸)도 밀려났다. 동작을 바꾸면 이 계산이 다시 돈다.
    // 전 프레임(allFrames)은 새 입력이 오면(stale) 그 자리에서 그만둔다.
    const dyeExtras = async (allFrames: boolean) => {
      for (const [slot, it] of Object.entries(equipped)) {
        if (allFrames && stale()) return
        if (!it) continue
        if (it.dyeMode === 'none') continue // 일반(메소) 아이템 등 염색 불가 → 이펙트도 원본 색
        const h = dyeHsb[slot]
        if (!h || (h.h === 0 && h.s === 0 && h.b === 0)) continue
        const em = effMetas.get(it.id); if (!em) continue
        const pngs: string[] = []
        for (const g of effectGroupsFor(em, V.action)) {
          const frames = allFrames ? g.frames : g.frames.slice(0, 1)
          for (const fr of frames) pngs.push(fr.png)
        }
        if (!allFrames && shownFrame) for (const d of effectDraws(em, V.action, shownFrame, shownAt)) pngs.push(d.png)
        const loaded = await Promise.all(pngs.map((p) => loadDyeImage(p).then((img) => [p, img] as const).catch(() => null)))
        let n = 0
        for (const e of loaded) {
          if (e) { try { ov.set(e[0], applyHsb(e[1], h, e[0])) } catch (_) {} }
          if (++n % 6 === 0) { await new Promise((r) => setTimeout(r, 0)); if (allFrames && stale()) return } // applyHsb 동기 루프를 끊어 UI 멈춤 방지
        }
      }
      // 피부(컬러라인 커스텀) 라인 염색: body+head 프레임 png 를 HSB 로 리컬러(피부는 무채색이라 라인만 변한다).
      const skinHsb = dyeHsb['skin']
      const skinFam = skinDyeFamily(toneEntry?.name)
      if (allFrames && stale()) return
      if (skinHsb && (skinHsb.h || skinHsb.s || skinHsb.b) && skinFam != null && bodyMeta && headMeta) {
        const pngs: string[] = []
        const seen = new Set<string>()
        for (const meta of [bodyMeta, headMeta]) {
          const nf = allFrames ? Math.max(1, frameDelays(meta, dyeV).length) : 1
          for (const fi of [...Array(nf).keys(), ...(allFrames ? [] : [shownFi])]) {
            for (const l of getFrameLayers(meta, dyeV, fi)) { if (!seen.has(l.png)) { seen.add(l.png); pngs.push(l.png) } }
          }
          // 뒷모습 프레임이 섞인 액션이면 뒷머리 png 도 함께(안 그러면 그 프레임만 피부 라인이 원본색).
          if (dyeBack) for (const l of getFrameLayers(meta, dyeV, 0, true)) { if (!seen.has(l.png)) { seen.add(l.png); pngs.push(l.png) } }
        }
        const loaded = await Promise.all(pngs.map((p) => loadDyeImage(p).then((img) => [p, img] as const).catch(() => null)))
        let n = 0
        for (const e of loaded) {
          if (e) { try { ov.set(e[0], applyHsb(e[1], skinHsb2(skinHsb, skinFam), e[0])) } catch (_) {} }
          if (++n % 6 === 0) { await new Promise((r) => setTimeout(r, 0)); if (allFrames && stale()) return }
        }
      }
    }
    // 1) 보이는 프레임(0)만 먼저 → 즉시 반영(장착/드래그 모두 지연 없음).
    await dyeExtras(false).catch(() => {})
    setDyeOverrides(new Map(ov)); setOvKey(myKey)
    // 2) 드래그 중이 아니면 나머지 전 프레임까지 이어서 → 애니메이션에서도 색 유지. 이 동안(전 프레임 염색 중)
    //    이펙트/피부가 있으면 애니메이션을 잠깐 정지해 덜 칠해진 프레임 점멸을 막는다(끝나면 재개).
    //    전 프레임은 급하지 않다 — 잠깐 기다려 연달아 입는 중이면(새 입력) 건너뛰고 새 아이템의 보이는 프레임을 먼저 칠한다.
    if (!dyeInteracting) {
      // 전 프레임을 칠하는 동안 애니메이션이 돌면 덜 칠해진 프레임이 점멸한다 → 그런 대상이 하나라도 있으면 잠깐 정지.
      // 이펙트뿐 아니라 "염색된 착용 아이템" 자체도 2단계로 칠해지므로 함께 본다.
      const willDyeFrames =
        Object.entries(equipped).some(([slot, it]) => { const h = dyeHsb[slot]; return !!it && !!h && (h.h !== 0 || h.s !== 0 || h.b !== 0) }) ||
        (() => { const sh = dyeHsb['skin']; return !!sh && (sh.h !== 0 || sh.s !== 0 || sh.b !== 0) && skinDyeFamily(toneEntry?.name) != null })()
      if (willDyeFrames) setDyeSettling(true)
      try {
        await new Promise((r) => setTimeout(r, FULL_DYE_WAIT_MS))
        if (stale()) return
        // 아이템(착용 장비)의 나머지 프레임을 여기서 이어 칠한다 — 이게 없으면 액션 애니메이션 2번째 프레임부터
        // override 가 없어 염색이 풀린 원본색으로 보였다(이펙트/피부는 dyeExtras 가 이미 전 프레임을 칠하고 있었다).
        const full = await buildOverrides(dyeable, { palette: dyePalette, hsb: dyeHsb }, dyeV, true, dyeBack, rideV)
        if (stale()) return // 새 입력 — 다음 차례가 보이는 프레임부터 다시 칠한다
        for (const [k, v] of full) ov.set(k, v)
        await dyeExtras(true)
        if (stale()) return
        setDyeOverrides(new Map(ov))
      } finally { if (willDyeFrames) setDyeSettling(false) }
    }
  }, [equipped, metas, effMetas, dyePalette, dyeHsb, V, hidden, pv.gaze, pv.action, pv.frame, bodyMeta, headMeta, toneEntry, dyeInteracting])

  // 연출 변경 즉시 반영용 유휴 프리페치: 지금 착용·시선·귀 기준으로 "다른 액션 / 표정 / 무기 모션"의 첫 프레임
  // 스프라이트를 미리 받고, 염색이 있으면 그 발색(override)도 미리 구워 캐시를 데운다. 바꾸는 순간엔 네트워크·리컬러
  // 대기 없이 그린다. 첫 프레임만(나머지 프레임은 선택 후 재생하며 받음), 8장씩 쉬어가며, 조건이 바뀌면 중단.
  useEffect(() => {
    if (!bodyMeta || !headMeta || dyeInteracting) return
    let alive = true
    const wornMetas: ItemMeta[] = [bodyMeta, headMeta]
    for (const [slot, it] of Object.entries(equipped)) { if (!it || hidden[slot]) continue; const m = metas.get(it.id); if (m) wornMetas.push(m) }
    const dyeable = wornMetas.slice(2)
    const views = [
      ...(pv.gaze === 'back' ? [] : PV_ACTIONS_FLAT.map((a) => ({ ...V, action: resolveAction(a.v, pv.weapon) }))),
      ...PV_EXPRS.map((e) => ({ ...V, expression: e.v })),
      ...(pv.gaze === 'back' ? [] : PV_WEAPONS.map((w) => ({ ...V, action: resolveAction(pv.action, w.v), weaponMotion: w.v }))),
    ]
    const idle = (fn: () => void) => {
      const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }
      if (w.requestIdleCallback) w.requestIdleCallback(fn, { timeout: 300 }); else setTimeout(fn, 16)
    }
    const nextIdle = () => new Promise<void>((r) => idle(r))
    const timer = setTimeout(async () => {
      const seen = new Set<string>()
      const queue: string[] = []
      for (const v of views) for (const m of wornMetas) for (const l of getFrameLayers(m, v, 0)) if (!seen.has(l.png)) { seen.add(l.png); queue.push(l.png) }
      for (let i = 0; i < queue.length && alive; i += 8) {
        await Promise.all(queue.slice(i, i + 8).map((p) => loadImage(p, true).catch(() => null)))
        await nextIdle()
      }
      const hasDye = Object.keys(dyePalette).length > 0 || Object.values(dyeHsb).some((h) => h && (h.h || h.s || h.b))
      if (!hasDye) return
      for (const v of views) {
        if (!alive) return
        await buildOverrides(dyeable, { palette: dyePalette, hsb: dyeHsb }, v, false).catch(() => null)
        await nextIdle()
      }
    }, 600) // 연속 변경 중엔 시작하지 않는다
    return () => { alive = false; clearTimeout(timer) }
  }, [bodyMeta, headMeta, equipped, hidden, metas, V, pv.gaze, pv.weapon, pv.action, dyePalette, dyeHsb, dyeInteracting])

  // 이펙트 인덱스에 있는 착용 아이템의 이펙트 메타가 아직 안 왔으면(성공/실패 무관 도착 전) 그리기 보류 — 이펙트 없이 한 번
  // 그려졌다가 붙는 깜빡임 방지.
  const [everReady, setEverReady] = useState(false)
  useEffect(() => { if (spec && !everReady) setEverReady(true) }, [spec, everReady])
  const effPending = effectIndex.size > 0 && Object.values(equipped).some((it) => !!it && effectIndex.has(String(parseInt(it.id, 10))) && !effMetas.has(it.id))
  const dyeStale = hasDye && !dyeInteracting && ovKey !== dyeKey

  // 캐릭터가 그려지기 전에도 설 자리와 배율(미리보기 배율 설정)을 알린다 — 피팅룸 배경이 처음 깔릴 때부터 그 배율이다.
  // 아래(그릴 때)와 같은 계산이다. 캐릭터가 그려지면 그쪽이 정확한 값(자세 · 라이딩)으로 다시 알린다.
  // 배율은 저장된 값을 직접 읽는다 — 연출 설정(pv)은 목록을 받은 뒤에야 복원돼, 그 전의 pv.zoom 은 기본값이다.
  // 발 높이 21 은 서 있는 캐릭터의 값이다(spec 의 ground 기본값과 같다).
  useEffect(() => {
    const wrapEl = wrapRef.current
    if (src || spec || !wrapEl || !dims.w || !dims.h) return
    const pl = computeModelPlacement({ divW: dims.w, divH: dims.h, dpr: dims.dpr, margin: PREVIEW_MARGIN, fraction, scale: zoomStepScale({ fraction, divH: dims.h, dpr: dims.dpr, level: index ? pv.zoom : peekSavedZoom() ?? pv.zoom, mults: zoomMults }), centerDx: MODEL_REF.centerDx, centerDy: MODEL_REF.centerDy, snap: true, drop: true })
    const bw = Math.round(pl.box.w * pl.scale), bh = Math.round(pl.box.h * pl.scale)
    const rect = wrapEl.getBoundingClientRect()
    const leftDev = Math.round((dims.w * dims.dpr - bw) / 2) - ((rect.left * dims.dpr) % 1), topDev = Math.round((dims.h * dims.dpr - bh) / 2) - ((rect.top * dims.dpr) % 1)
    setStageFloor({ wrap: wrapEl, cx: (leftDev + bw / 2) / dims.dpr, footY: (topDev + Math.round((pl.anchor.y + 21) * pl.scale)) / dims.dpr, scale: pl.scale, shadow: 13 })
  }, [src, spec, dims, pv.zoom, fraction, index, zoomMults])

  // 명령형 rAF: 프리로드 후 캔버스에 직접 그림(React state 갱신 없음 → 부드럽고 렉 없음).
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !spec || !dims.w || !dims.h) return
    if (effPending || dyeStale) return // 입력이 다 모일 때까지 직전 그림 유지(중간 상태 미표시)
    let cancelled = false, raf = 0
    const { frames, delays, animated, pingpong, riding, chair, centerMount, ground, raise } = spec
    // 명찰 · 말풍선 · 칭호 · 훈장의 기준점 — 이 동작 0프레임으로 한 번 잰다(동작 내내 제자리, chatUi.chatRefOf)
    const chatAt = frames[0] ? chatRefOf(frames[0].placed, centerMount) : null
    const hasEff = effList.length > 0
    const hasPart = partSpots.some((x) => partDescs.has(x.name))
    let partT = -1 // 입자를 마지막으로 흘린 시계(ms)
    // div 크기·dpr·연출배율로 배치 계산: 캔버스는 div×margin(디바이스 해상도), 마네킹은 fraction×divH 고정.
    // 미리보기는 stabOffset 적용 → 뒷쪽은 카드용 back* 대신 stab 보정된 previewBack* 사용(중앙 고정).
    const back = pv.gaze === 'back'
    // 사다리/밧줄(등반) 포즈는 stand1 과 navel↔시각중심 오프셋이 달라 centerDx(stand1 튜닝)로는 오른쪽으로 쏠린다.
    // 뒷쪽 시선(rope 첫프레임)이 previewBack* 로 중앙에 오는 것과 동일하게, 비라이딩 사다리/밧줄도 previewBack* 사용.
    const climbCenter = !chair && (back || (!riding && (pv.action === 'ladder' || pv.action === 'rope'))) // 의자에 앉으면 어느 시선 · 동작이든 앉은 앞모습이다
    // snap:true — 정수 배율로 렌더해 도트(애교점 등)가 픽셀에 딱 맞고 선명하다(카드 썸네일·내보내기와 동일 규칙).
    const pl0 = computeModelPlacement({ divW: dims.w, divH: dims.h, dpr: dims.dpr, margin: PREVIEW_MARGIN, fraction, scale: zoomStepScale({ fraction, divH: dims.h, dpr: dims.dpr, level: pv.zoom, mults: zoomMults }), centerDx: climbCenter ? MODEL_REF.previewBackDx : MODEL_REF.centerDx, centerDy: climbCenter ? MODEL_REF.previewBackDy : MODEL_REF.centerDy, snap: true, drop: true })
    const pl = raise ? { ...pl0, anchor: { x: pl0.anchor.x, y: pl0.anchor.y - raise } } : pl0 // 의자: 캐릭터와 의자 바닥의 가운데를 화면 가운데에
    // 캔버스를 화면 픽셀 격자에 정확히 맞춘다: CSS 크기 = 비트맵 ÷ dpr, 위치는 translate(-50%) 대신 디바이스 픽셀 단위로
    // 반올림한 left/top(+ wrap 자신의 소수 px 위치 보정). 소수 px 크기·위치면 재샘플링돼 세로줄이 찢겨 보였다.
    const bw = Math.round(pl.box.w * pl.scale), bh = Math.round(pl.box.h * pl.scale)
    const wrapEl = wrapRef.current
    const rect = wrapEl?.getBoundingClientRect()
    const fx = rect ? (rect.left * dims.dpr) % 1 : 0, fy = rect ? (rect.top * dims.dpr) % 1 : 0
    canvas.style.width = bw / dims.dpr + 'px'
    canvas.style.height = bh / dims.dpr + 'px'
    const leftDev = Math.round((dims.w * dims.dpr - bw) / 2) - fx, topDev = Math.round((dims.h * dims.dpr - bh) / 2) - fy
    canvas.style.left = leftDev / dims.dpr + 'px'
    canvas.style.top = topDev / dims.dpr + 'px'
    if (wrapEl && !src) setStageFloor({ wrap: wrapEl, cx: (leftDev + bw / 2) / dims.dpr, footY: (topDev + Math.round((pl.anchor.y + ground) * pl.scale)) / dims.dpr, scale: pl.scale, shadow: riding ? 30 : 13 })
    // 이 동작에서 돌 그림(모든 프레임 + 이 동작의 이펙트 묶음)은 곧바로, 다른 동작의 이펙트 묶음은 한참 뒤 한가할 때 받는다 — 입을 때마다 이펙트의
    // 모든 동작(걷기 · 엎드리기 · 사다리 …) 프레임 수백 장을 한꺼번에 받아(사용자 지적: 입은 뒤에야 받는 것이 줄줄이 보였다) 지금 그림과 다퉜다.
    // 동작을 바꾸면 이 effect 가 다시 돌아 그 동작의 묶음이 곧바로 쪽이 된다
    const pngs = new Set<string>(), later = new Set<string>()
    frames.forEach((f) => f.placed.forEach((p) => pngs.add(p.png)))
    effList.forEach((em) => effectGroupsFor(em, V.action).forEach((g) => g.frames.forEach((fr) => pngs.add(fr.png))))
    effList.forEach((em) => effectGroups(em).forEach((g) => g.frames.forEach((fr) => { if (!pngs.has(fr.png)) later.add(fr.png) })))
    let laterT = 0
    let lastSig = '' // 마지막으로 실제 합성한 "보이는 프레임" 시그니처
    const clock = clockRef.current
    const clockKey = `${V.action}|${pv.action}|${pv.gaze}|${frames.length}|${pingpong ? 1 : 0}`
    const nowElapsed = () => (clock.running ? clock.elapsed + (performance.now() - clock.since) : clock.elapsed)
    if (clock.key !== clockKey) { clock.key = clockKey; clock.elapsed = 0; clock.since = performance.now() }
    else { clock.elapsed = nowElapsed(); clock.since = performance.now() }
    clock.running = false // 이 effect 가 루프를 시작할 때만 다시 흐른다
    // 이 effect 에서 로드가 끝난 스프라이트. 애니메이션은 전 프레임 로드를 기다리지 않고 바로 시작하고, 아직 안 받은
    // 프레임 차례면 직전 프레임을 유지한다(액션·표정·모션 변경 즉시 반영). 캐시된 이미지는 마이크로태스크로 곧바로 채워진다.
    const loaded = new Set<string>()
    const track = (list: Iterable<string>) => Promise.all([...list].map((p) => loadImage(p, true).then(() => { loaded.add(p) }, () => { loaded.add(p) })))
    const draw = (elapsed: number) => {
      if (cancelled) return
      const fi = animated ? (pingpong ? frameAtElapsedAlt : frameAtElapsed)(delays, elapsed) : 0
      const f = frames[Math.min(fi, frames.length - 1)]
      const effects = hasEff ? effList.flatMap((em) => effectDraws(em, V.action, f, elapsed)) : []
      if (!f.placed.every((p) => loaded.has(p.png)) || !effects.every((d) => loaded.has(d.png))) return // 아직 로드 중 → 직전 프레임 유지
      // 파티클은 시계만큼 흘리고 매 프레임(약 30fps) 다시 그린다 — 입자는 프레임 그림이 아니라 계속 움직인다.
      const particles = hasPart ? placeParticles(partSpots, partDescs, f.foot, simOf) : []
      if (particles.length) {
        const dt = partT < 0 ? 0 : (elapsed - partT) / 1000
        partT = elapsed
        for (const pd of new Set(particles.map((x) => x.sim))) pd.step(dt)
      }
      // ⚠️ 매 rAF(60fps)마다 재합성하지 않는다 — 메이플 스프라이트/이펙트 프레임 delay 는 ~100~180ms(≈6~10fps)라
      //   60fps 로 그리면 "같은 프레임"을 5~6번 덧그리는 순수 낭비다(착용·이펙트가 많을수록 비용↑). 캐릭터 프레임
      //   인덱스 + 이 프레임의 이펙트 draw(png·위치) 시그니처가 직전과 같으면 픽셀이 동일하므로 건너뛴다(화질 손실 0).
      //   염색/착용/액션이 바뀌면 이 effect 자체가 재실행되어 lastSig 가 초기화되므로 즉시 다시 그린다.
      // 부유: 원래의 프레임(몸 흔들림)은 그대로 두고 캐릭터 전체(이펙트 · 파티클 포함)를 위아래로 부드럽게 띄운다. 바닥 그림자는 그 자리에 둔다.
      // 디바이스 픽셀 단위로 잘라 도트가 흐려지지 않게 하고, 한 칸 움직일 때만 다시 그린다(1초에 십여 번).
      const fy = floating ? Math.round(-FLOAT_AMP * (1 - Math.cos((2 * Math.PI * elapsed) / FLOAT_MS)) / 2 * pl.scale) / pl.scale : 0
      const ce = chatRef.current
      const emoF = ce?.emo?.frames?.length && ce.t0 != null ? emoFrameAt(ce.emo, performance.now() - ce.t0) : -1
      const now = performance.now()
      const sig = fi + '|' + chatVer.current + '|' + emoF + '|' + chatAnimSig(ce, now) + '|' + effects.map((e) => `${e.png},${Math.round(e.origin.x)},${Math.round(e.origin.y)}`).join(';') + (particles.length ? `|${Math.floor(elapsed / 33)}` : '') + (fy ? `|${fy}` : '')
      if (sig === lastSig) return
      lastSig = sig
      // 분수 scale = 디바이스 해상도(1:1 표시로 선명). 마네킹 중심을 캔버스 중앙에(anchor 보정) → flip 대칭.
      // renderCharacter 는 CORS(기본)로 로드 → 코디 카드/미리보기/염색이 한 캐시 공유(장착·염색 재fetch 없음).
      // 라이딩은 centerXOnly 로 캐릭터 body navel 을 "가로"만 박스 중앙에 동적 고정 → 포즈(sit/rope/alert) 무관하게
      // 좌우 중앙. 세로(Y)는 애니메이션 드리프트를 살려 발은 고정되고 상체가 오르내린다(허공 울렁임 방지).
      const seq = ++drawSeqRef.current
      renderCharacter(canvas, f.placed, { scale: pl.scale, box: pl.box, anchor: fy ? { x: pl.anchor.x, y: pl.anchor.y + fy } : pl.anchor, flip: viewInfo.flip, centerXOnly: riding && !centerMount, centerMount, centerBox: bareBox, override: dyeOverrides, effects, particles, chat: chatRef.current, chatClock: now, chatRef: chatAt ?? undefined, ringFloor, shouldCancel: () => cancelled || seq !== drawSeqRef.current }).then(() => { if (!cancelled && seq === drawSeqRef.current) cmpDrawn.current?.(dims.w, dims.h) }).catch(() => {})
    }
    // 장착 즉시 합성: 전 프레임 로드를 기다리지 말고 "지금 보일 프레임에 필요한 스프라이트만" 먼저 로드해 바로 그린다.
    const f0 = frames[0]
    const e0 = animated || hasEff ? clock.elapsed : 0
    const fNow = animated ? frames[Math.min((pingpong ? frameAtElapsedAlt : frameAtElapsed)(delays, e0), frames.length - 1)] : f0
    // 우클릭 복사용 스냅샷 갱신 — 정지(0프레임) 기준. 화면 draw 와 동일 입력이되 배치만 복사 시점에 정사각형으로 다시 잡는다.
    copyRef.current = f0
      ? {
          placed: f0.placed,
          effects: hasEff ? effList.flatMap((em) => effectDraws(em, V.action, f0, 0)) : [],
          particles: hasPart ? placeParticles(partSpots, partDescs, f0.foot, (d) => stillSim(d)) : [],
          chat: chatRef.current,
          flip: viewInfo.flip, centerXOnly: riding && !centerMount, centerMount, override: dyeOverrides,
          cDx: climbCenter ? MODEL_REF.previewBackDx : MODEL_REF.centerDx,
          cDy: climbCenter ? MODEL_REF.previewBackDy : MODEL_REF.centerDy,
          chatRef: chatAt,
        }
      : null
    const essential = new Set<string>()
    fNow?.placed.forEach((p) => essential.add(p.png))
    if (hasEff && fNow) effList.flatMap((em) => effectDraws(em, V.action, fNow, e0)).forEach((d) => essential.add(d.png))
    // 변신(일루전 링): 동작의 모든 프레임으로 그림을 바닥에 맞출 만큼을 잰다(render.ringFloorOf — 반지 그림만 받는다, 변신이 아니면 바로 끝).
    // 첫 그림부터 맞춘 자리에 그리도록 기다린다 — 나중에 맞추면 한 번 툭 내려앉는다.
    let ringFloor: number | undefined
    Promise.all([track(essential), ringFloorOf(frames.map((f) => f.placed)).then((v) => { ringFloor = v })]).then(() => {
      if (cancelled) return
      animRef.current = { frames, delays, animated, pingpong, effList, action: V.action, spots: hasPart ? partSpots : [], descs: partDescs, floating, ringFloor, chatRef: chatAt, stage: { box: pl.box, anchor: pl.anchor, scale: pl.scale, left: leftDev, top: topDev, dpr: dims.dpr } }
      draw(e0) // 지금 시계의 프레임을 즉시 합성(장착 지연 제거, 프레임 되감기 없음)
      redrawRef.current = () => draw(nowElapsed()) // 명찰 · 말풍선만 바뀌었을 때(시그니처에 chatVer 가 있어 다시 그린다)
      // 발색 조절 중/전 프레임 염색 중/정지 뷰면 애니메이션 없이 여기서 끝(정지 프레임 유지).
      if (dyeInteracting || dyeSettling || (!animated && !hasEff && !hasPart && !floating)) return
      // 나머지 프레임은 백그라운드로 받으면서 곧바로 애니메이션 시작(안 받은 프레임은 draw 가 건너뜀).
      track(pngs)
      if (later.size) laterT = window.setTimeout(() => { if (!cancelled) for (const p of later) void loadImage(p, true).catch(() => {}) }, 3000)
      clock.elapsed = e0; clock.since = performance.now(); clock.running = true
      const loop = () => { draw(nowElapsed()); raf = requestAnimationFrame(loop) }
      raf = requestAnimationFrame(loop)
    })
    return () => {
      cancelled = true; cancelAnimationFrame(raf); clearTimeout(laterT)
      if (clock.running) { clock.elapsed = nowElapsed(); clock.since = performance.now(); clock.running = false }
    }
  }, [spec, effList, partSpots, partDescs, simOf, floating, viewInfo.flip, V.action, pv.action, pv.gaze, dyeOverrides, dims, pv.zoom, fraction, zoomMults, src, dyeInteracting, dyeSettling, effPending, dyeStale, everReady])

  // 우클릭 → 복사/저장 메뉴(화면 미리보기는 그대로 둔다). 브라우저 기본 "이미지 복사"는 캔버스 비트맵
  // (세로로 길고 모델 작음)을 그대로 복사하므로 가로채, 정사각형·흰 배경 이미지를 만든다.
  // 카드·광장·염색 미리보기와 **같은 함수**다(lib/canvasExport.modelShotBlob — 그림에 맞춘 상자 · 메뉴에서 고른 배율, 기본 1배).
  const saveNameRef = useRef(shop.saveName)
  saveNameRef.current = shop.saveName
  const currentShot = useCallback(async (): Promise<ModelShot | null> => {
    for (let i = 0; i < 300 && !copyRef.current; i++) await new Promise((r) => setTimeout(r, 100)) // 불러오는 중이면 첫 그림을 기다린다
    const snap = copyRef.current
    if (!snap) return null
    return { placed: snap.placed, override: snap.override, effects: snap.effects, particles: snap.particles, chat: snap.chat, flip: snap.flip, centerXOnly: snap.centerXOnly, centerMount: snap.centerMount, centerDx: snap.cDx, centerDy: snap.cDy, chatRef: snap.chatRef ?? undefined }
  }, [])
  const makeBlob = useCallback(async (scale: number): Promise<Blob | null> => { const shot = await currentShot(); return shot ? modelShotBlob(shot, scale) : null }, [currentShot])
  // 코디 프로필(lib/profileCard)이 쓰도록 지금 그림 재료를 등록한다 — 화면의 미리보기만(염색 창 등 src 가 있는 미리보기는 빼고)
  useEffect(() => { if (src) return; setPreviewShot(currentShot); return () => setPreviewShot(null) }, [src, currentShot])

  // 움짤 — 화면과 같은 시계 규칙으로 시각 t 의 그림을 만든다(lib/gifExport 가 한 바퀴를 훑는다). 그리는 법은 위 draw 와 같고,
  // 정렬 · 염색 · 명찰 · 말풍선은 한 장 저장(copyRef)의 것을 쓴다. 입자는 이 움짤만의 시뮬을 새로 돌린다(화면의 입자를 건드리지 않게).
  const gifMenu = useMemo<GifMenu>(() => {
    const periodsOf = () => {
      const a = animRef.current, snap = copyRef.current
      if (!a || !snap) return null
      const emo = snap.chat?.emo?.frames?.length && snap.chat.t0 != null ? snap.chat.emo : undefined
      const periods = [
        a.animated ? frameCycleMs(a.delays, a.pingpong) : 0,
        ...a.effList.flatMap((em) => effectPeriods(em, a.action)),
        a.floating ? FLOAT_MS : 0,
        emo ? (emo.frames ?? []).reduce((n, f) => n + Math.max(1, f.d), 0) : 0,
        ...chatAnimPeriods(snap.chat), // 움직이는 명찰 · 칭호 · 훈장의 한 바퀴
      ].filter((p) => p > 0)
      return { a, snap, emo, periods, flowing: a.spots.length > 0 }
    }
    return {
      getBlob: async (transparent, scale) => {
        // 불러오는 중에 눌렀으면 첫 그림이 준비될 때까지 기다린다(메뉴는 늘 움짤을 보인다 — 사용자 지시). 움직이는 것이 없으면 한 장짜리
        for (let i = 0; i < 300 && !periodsOf(); i++) await new Promise((r) => setTimeout(r, 100))
        const p = periodsOf()
        if (!p) return null
        const { a, snap, emo } = p
        const fiAt = (t: number) => a.animated ? Math.min((a.pingpong ? frameAtElapsedAlt : frameAtElapsed)(a.delays, t), a.frames.length - 1) : 0
        const effAt = (t: number) => { const f = a.frames[fiAt(t)]; return a.effList.flatMap((em) => effectDraws(em, a.action, f, t)) }
        const liftAt = (t: number) => a.floating ? Math.round(-FLOAT_AMP * (1 - Math.cos((2 * Math.PI * t) / FLOAT_MS)) / 2) : 0
        const sims = new Map<string, ParticleSim>()
        const simOf = (d: ParticleDesc, i: number) => {
          const k = `${i}|${d.name}`
          let sim = sims.get(k)
          if (!sim) { sim = new ParticleSim(d, i + 1); sim.step(Math.min(12, d.life + d.lifeVar + 1)); sims.set(k, sim) }
          return sim
        }
        let partT = -1
        // 배경: 캐릭터를 미리보기 캔버스와 같은 판에 그리고, 판의 (x0, y0) 칸이 움짤의 왼쪽 위에 오도록 지금 배경을 깐다.
        // 판 칸 b 는 칸 안 CSS (left + b × scale) / dpr 에 보인다 → CSS c 는 움짤의 c × (s × dpr / scale) − (left / scale + x0) × s
        const st = a.stage, wrap = wrapRef.current
        const [{ animatedGif }, { paintStage }] = await Promise.all([import('@/lib/gifExport'), import('@/lib/stageShot')])
        return animatedGif({
          stage: { place: { box: st.box, anchor: st.anchor }, paint: async (g, x0, y0, s) => !!wrap && paintStage(g, wrap, (s * st.dpr) / st.scale, s, -(st.left / st.scale + x0) * s, -(st.top / st.scale + y0) * s) },
          periods: p.periods,
          flowing: p.flowing,
          sigAt: (t) => `${fiAt(t)}|${liftAt(t)}|${emo ? emoFrameAt(emo, t) : -1}|${chatAnimSig(snap.chat, t)}|` + effAt(t).map((e) => `${e.png},${Math.round(e.origin.x)},${Math.round(e.origin.y)}`).join(';'),
          shotAt: (t) => {
            const f = a.frames[fiAt(t)]
            const particles = a.spots.length ? placeParticles(a.spots, a.descs, f.foot, simOf) : []
            if (particles.length) { const dt = partT < 0 ? 0 : (t - partT) / 1000; partT = t; for (const sim of new Set(particles.map((x) => x.sim))) sim.step(dt) }
            return { placed: f.placed, override: snap.override, effects: effAt(t), particles, chat: snap.chat, chatT: emo ? t : undefined, chatClock: t, chatWait: true, flip: snap.flip, centerXOnly: snap.centerXOnly, centerMount: snap.centerMount, centerDx: snap.cDx, centerDy: snap.cDy, lift: liftAt(t), ringFloor: a.ringFloor, chatRef: a.chatRef ?? undefined }
          },
        }, transparent, scale)
      },
    }
  }, [])

  // 우클릭(데스크톱·안드로이드) + 롱프레스(iOS 등)로 복사/저장 메뉴. wrap 은 항상 존재하므로 여기 바인딩.
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const off = bindImageMenu(el, makeBlob, () => saveNameRef.current, gifMenu) // 파일 이름 = 저장하는 순간에 쓰고 있는 프리셋 이름(사용자 지시)
    return off
  }, [makeBlob, gifMenu])

  return (
    <div ref={wrapRef} className={styles.wrap}>
      {/* 캔버스는 div 보다 크게(디바이스 해상도) 잡아 절대배치 중앙정렬 → wrap overflow:hidden 으로만 잘린다. */}
      {/* 한 번이라도 그릴 수 있게 된 뒤엔 캔버스를 절대 언마운트하지 않는다 — 착용 변경 중 조립 보류(spec=null)마다
          스켈레톤으로 바뀌면 캐릭터가 사라졌다 나타나는 점멸이 생긴다. 보류 중엔 직전 그림이 그대로 남는다. */}
      {everReady ? <canvas ref={canvasRef} className={styles.canvas} /> : <div className={styles.skeleton} />}
    </div>
  )
}
