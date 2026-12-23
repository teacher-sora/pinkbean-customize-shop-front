'use client'

// 코디 · AI 코디 검색 리스트 영역. 두 탭은 같은 헤더/페이지 구조를 공유하고 데이터만 다르다.
//  PC(절반·태블릿 포함) = 패널(section) + 헤더 + 뷰포트 + 힌트 바 / 모바일 = 컨트롤 2줄 + 뷰포트.

import clsx from 'clsx'
import EmptyState from '../frame/EmptyState'
import SearchBox, { searchInputClass } from '../frame/SearchBox'
import PageChip from '../frame/PageChip'
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { labelBadgeImg, type ListItem } from '@/lib/core/data'
import { ITEM_KINDS, ITEM_KIND_ROWS, MOBILE_GRID, type ListSort } from '@/lib/shopData'
import { useShop, type GenderFilter, type ListMode, type ListDir, type ListZoom } from '../ShopContext'
import { Seg, SegStack, type SegOpt } from '../ui/controls'
import { IconCaretDown, IconSearch, IconDirX, IconDirY, IconBadgeCollab, IconBadgeBoutique } from '../ui/Icons'
import { CashTabsM, CatTabsM, StickyBarM } from '../nav/BottomNav'
import ItemCard, { catOf } from './ItemCard'
import OfferCard from './OfferCard'
import { SetHoverHost } from './SetPop'
import { useCodiThumbs, useSearchThumbs, type ThumbApi } from './thumbCtx'
import { useDismiss } from '../ui/useDismiss'
import ClearField from '../ui/ClearField'
import styles from './list.module.css'
import { applyMobileFit, heroBaseProbe, svhProbe, RELAYOUT_EVENT } from '@/lib/heroView'

const VIEW_MODES: SegOpt<ListMode>[] = [
  { v: 'sprite', l: '아이템', t: '아이템 그림만 보기' },
  { v: 'model', l: '마네킹', t: '마네킹에 입힌 모습' },
  { v: 'mymodel', l: '내 캐릭터', t: '내 캐릭터에 입힌 모습' },
]
// 카드 캐릭터 배율 — 1배 = 지금까지의 크기, 2 · 3배 = 정수 배율 한 단계씩 크게(ShopContext ListZoom). '아이템' 보기는 그림을 칸에 맞춰 키워 두어 쓰지 않는다
const ZOOMS: SegOpt<ListZoom>[] = [
  { v: '1', l: '1배', t: '기본 크기' },
  { v: '2', l: '2배', t: '한 단계 크게' },
  { v: '3', l: '3배', t: '두 단계 크게' },
]
export const GENDERS: SegOpt<GenderFilter>[] = [
  { v: 'all', l: '전체', t: '모든 아이템' },
  { v: 'f', l: '여', t: '여자 캐릭터가 입을 수 있는 것' },
  { v: 'm', l: '남', t: '남자 캐릭터가 입을 수 있는 것' },
]
// 넘기는 방향 — 기본 가로. 세로여도 PC · 절반 · 태블릿은 한 쪽씩 넘기고, 모바일은 목록 안에서 세로로 스크롤한다(넘기는 방향만 바뀐다).
// 정렬(코디 탭 목록 — shopData.sortItems, AI 코디 검색도 같은 칸). 부위순 = 전체 · 신규 · 즐겨찾기는 부위 줄 순서 먼저, 그 안(한 부위 탭은 목록 전체)은 마라벨 → 스라벨 → 캐시 → 일반(칸 안은 최신순), 인기순 = 실제 유저 코디가 많은 순, 최신순 = 신규 → 지난 시즌 신규 → id 큰 순
const SORTS: SegOpt<ListSort>[] = [
  { v: 'base', l: '부위순', t: '카테고리 부위 순서대로, 부위 안은 마라벨, 스라벨, 캐시 순' },
  { v: 'popular', l: '인기순', t: '실제 유저 코디에 많이 쓰인 순서' },
  { v: 'recent', l: '최신순', t: '라벨 상관없이 새로 나온 아이템부터' },
]
export const DIRS: SegOpt<ListDir>[] = [
  { v: 'x', l: '가로로 넘기기', t: '가로로 넘겨 보기', icon: <IconDirX /> },
  { v: 'y', l: '세로로 넘기기', t: '세로로 넘겨 보기', icon: <IconDirY /> },
]
// 보이는 순서대로 적는다. keep = 자리가 좁아 줄일 때 남기는 순서(작을수록 끝까지 남는다) — 모바일은 둘, 좁은 화면은 셋만 보인다
const AI_EXAMPLES = [{ q: '동물 귀', keep: 2 }, { q: '한벌옷 스타킹', keep: 0 }, { q: '귀여운 얼굴', keep: 3 }, { q: '단발 헤어', keep: 1 }]

// 모바일 뷰포트의 스크롤 위치 → 쪽 번호(쪽 = MOBILE_GRID 열 × 줄). 가로는 열 = 폭/열 수, 세로는 줄 = 높이/줄 수 단위로 반올림한 뒤 쪽으로. 크기가 없으면 -1.
export const scrollIdx = (vp: HTMLElement, y: boolean, cols: number = MOBILE_GRID.cols, rows: number = MOBILE_GRID.rows) => {
  const w = y ? vp.clientHeight : vp.clientWidth; if (!w) return -1
  const n = y ? rows : cols
  return Math.floor(Math.round((y ? vp.scrollTop : vp.scrollLeft) / (w / n)) / n)
}

// 모바일 가로 쪽 넘김: 브라우저 스크롤 ↔ 쪽 번호를 서로 맞춘다 — 목록 · 광장 · 코디 룩북이 함께 쓴다(세로는 usePagerY).
//  스크롤 → 번호: 한 프레임에 한 번, 열 단위로 반올림해 쪽을 정한다.
//  번호 → 스크롤: 화살표 · 번호 입력 등으로 번호가 바뀌어 스크롤 위치와 어긋날 때만 이동(같으면 아무것도 안 함 →
//  사용자 스크롤 · 프로그램 스크롤이 서로 싸우지 않는다). key(부위 · 탭 · 거르기)가 바뀌거나 처음이면 움직임 없이 즉시.
//  farJump: 세 쪽보다 멀리 가면 움직임 없이 바로 간다(광장은 끈다 — 멀리 가도 미끄러진다, 지금 동작 그대로).
export function usePagerX (vpRef: React.RefObject<HTMLDivElement | null>, on: boolean, idx: number, setIdx: (i: number, anim?: boolean) => void, pageCount: number, key: string,
  cols: number = MOBILE_GRID.cols, rows: number = MOBILE_GRID.rows, farJump = true) {
  const live = useRef({ idx, setIdx, cols, rows })
  live.current = { idx, setIdx, cols, rows }
  useEffect(() => {
    const vp = vpRef.current
    if (!on || !vp) return
    let raf = 0
    const onScroll = () => {
      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        const i = scrollIdx(vp, false, live.current.cols, live.current.rows); if (i < 0) return
        if (i !== live.current.idx) live.current.setIdx(i, false)
      })
    }
    vp.addEventListener('scroll', onScroll, { passive: true })
    return () => { vp.removeEventListener('scroll', onScroll); cancelAnimationFrame(raf) }
  }, [on]) // eslint-disable-line react-hooks/exhaustive-deps -- vpRef 는 같은 ref
  const lastKey = useRef(key)
  const scrolledOnce = useRef(false)
  useLayoutEffect(() => {
    const vp = vpRef.current
    if (!on || !vp) return
    const w = vp.clientWidth; if (!w) return
    // 첫 마운트(예: 태블릿 → 모바일 폭 전환)도 즉시 이동 — 보던 위치가 스크롤 애니메이션 없이 유지돼 보이게. 방향을 바꿔도 즉시.
    const jump = lastKey.current !== key || !scrolledOnce.current
    lastKey.current = key
    scrolledOnce.current = true
    if (scrollIdx(vp, false, live.current.cols, live.current.rows) === idx && !jump) return
    const target = idx * w
    const smooth = !(jump || (farJump && Math.abs(vp.scrollLeft - target) > w * 3))
    // ⚠️ 트랙 폭은 `pageCount * 100cqw`(컨테이너 쿼리 단위)라, 페이지 수가 늘어난 **그 커밋의 layout effect
    //    시점엔 아직 한 페이지 폭**이다. 그때 scrollTo 를 부르면 브라우저가 목표를 최대 스크롤(=0)로 깎는다
    //    → 인덱스는 6 인데 스크롤은 0 이라 페이지 DOM(현재 ±1) 이 화면 밖에 있어 **빈 리스트**가 보인다.
    //    트랙이 다 자랄 때까지 프레임을 넘겨 다시 시도한다(조건이 맞는 즉시 끝난다).
    let raf = 0
    let left = 120 // 폭주 방지용 상한(≈2초). 대기 시간이 아니라 안전장치다 — 조건이 맞는 즉시 빠져나간다.
    const go = () => {
      raf = 0
      if (!vp.isConnected) return
      // 트랙이 목표까지 자랐으면 이동. 아직이면 다음 프레임에 다시 본다(보통 1~3프레임).
      const room = vp.scrollWidth - vp.clientWidth
      if (room < target && left-- > 0) { raf = requestAnimationFrame(go); return }
      vp.scrollTo({ left: Math.min(target, Math.max(0, room)), top: 0, behavior: smooth ? 'smooth' : ('instant' as ScrollBehavior) })
    }
    go()
    return () => { if (raf) cancelAnimationFrame(raf) }
  }, [on, idx, key, pageCount, cols, rows]) // eslint-disable-line react-hooks/exhaustive-deps
}

// 한번 정해 두고 쓰는 보기 값들(목록 = 보기 · 성별 · 방향 · 필터 — 어느 폭이든, 코디 룩북 · 광장 = 모바일 · 절반 · 태블릿)을 버튼 하나에 접어 둔다.
// 누르면 버튼 아래에 묶음들이 펼쳐진다. 왜: 늘 펼쳐 두느라 목록 머리가 두 줄이었다(쪽 번호 · 검색은 매번 쓰는 것이라 그대로 내놓는다).
// 버튼에는 무엇을 정하는 곳인지 적는다('연출 설정'처럼 — 지금 값만 적으면 무엇을 하는 버튼인지 알 수 없다는 지적). 펼친 칸은 바깥을 누르거나 Esc 로 닫는다 — 값을 골라도 닫지 않는다(이어서 고를 수 있게).
// 같은 부품을 코디 룩북 머리도 쓴다(combo/ComboPanel — 사용자 지시: 같은 역할은 부품 하나)
// 묶음 = 하나 고르기(Seg). set = 거르는 중(목록 '필터'를 전체가 아닌 것으로 골랐다) — 버튼도 켜진 모양이라 닫혀 있어도 거르는 중인 걸 안다
// sub = 같은 묶음의 둘째 줄(값이 다르다 — '보기' 아래의 배율). 필터 두 줄과 같은 생김새로 한 트랙에 쌓는다(SegStack)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type FilterGroup = { label: string; title: string; opts: SegOpt<any>[]; value: string; onPick: (v: any) => void; set?: boolean; rows?: number[]; sub?: { title: string; opts: SegOpt<any>[]; value: string; onPick: (v: any) => void } }
// extra = 묶음 아래에 붙는 단추 줄(프리셋 탭 — 순서 변경). 누르면 칸을 닫고 할 일을 한다(close 를 받는다)
export function FilterM({ groups, mobile, guide, extra }: { mobile: boolean; groups: FilterGroup[]; guide?: string; extra?: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement | null>(null)
  // 바깥을 누르면 닫기만 한다 — 그 누름이 아래 카드로 넘어가 아이템이 입혀지면 안 된다. 화면 전체 덮개를 두었더니 그보다 위에 붙은 헤더 · 미리보기를 누를 때는
  // 닫히지 않아(모바일 — 헤더 · 미리보기가 머리 묶음보다 위에 붙는다) 문서 전체의 누름을 먼저 받아 가로챈다
  useDismiss(open, (t) => !!root.current?.contains(t), () => setOpen(false), { event: 'click', swallow: true })
  const now = groups.map((g) => g.opts.find((o) => o.v === g.value)?.l ?? '').join(', ')
  const set = groups.some((g) => g.set)
  return (
    <div ref={root} className={styles.filterM}>
      <button type="button" data-guide={guide} onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={`보기 설정: ${now}`} className={clsx('pb-ddbtn', styles.filterBtnM, !mobile && styles.filterBtnPc, (open || set) && styles.filterBtnOn, set && styles.filterBtnSet)}>
        <span className={styles.filterText}>보기 설정</span>
        <IconCaretDown className={clsx(styles.filterCaret, open && styles.filterCaretOn)} />
      </button>
      {/* 늘 붙여 두고 보임만 바꾼다 — 닫힐 때도 전환이 보이게 */}
      <div role="group" aria-label={groups.map((g) => g.label).join(' · ')} aria-hidden={!open} className={clsx(styles.filterPop, open && styles.filterPopOn)}>
        {groups.map((g) => (
          <Fragment key={g.label}>
            <span className={styles.filterLabel}>{g.label}</span>
            {g.sub
              ? <SegStack variant="mobileFlex" lines={[{ opts: g.opts, value: g.value, onPick: g.onPick, title: g.title }, g.sub]} />
              : <Seg variant="mobileFlex" title={g.title} opts={g.opts} value={g.value} onPick={g.onPick} rows={g.rows} />}
          </Fragment>
        ))}
        {extra?.(() => setOpen(false))}
      </div>
    </div>
  )
}

// 모바일 목록 칸의 높이(--pb-min-h — 페이지 컬럼 높이). 목록은 칸 안에서 세로로 스크롤하지 않고 페이지 스크롤로 내려 본다.
//  · 맞춤: 들어왔을 때 화면(100svh — 툴바가 펴진 높이)에서 하단 탭이 사라지면 마지막 줄이 30 ~ 45% 보이도록 줄 높이를 정한다(사용자 지시 — 3번째 줄이 있음을 알린다).
//    넓게 보려는 것이 아니라 알리는 것이다 — 3줄을 다 보려면 페이지를 내린다. 보이는 몫과 미리보기 높이는 마네킹이 그림 칸의 52 ~ 56% 가 되도록 함께 정한다(lib/mobileFit).
//    부위 · 보기 설정 줄은 붙이지 않는다 — 부위를 바꿀 때는 목록에서 눈을 떼므로 살짝 올려 고르면 된다(사용자와 정한 흐름).
//  · 바닥: 화면이 낮아(작은 폰 · 미리보기 크게) 맞춤 칸이 너무 작으면 카드 그림 칸 ≥ 폭 × ratio + 카드 아래(이름 줄 · [북마크 · 염색] 막대 · 여백) foot 로
//    받친다('캐릭터만' 보기 — 맞춤이 없을 때). 맞춤에서는 그림 칸만 MIN_THUMB_M 아래로 줄지 않게 받친다.
//  그 외 요소 높이(chrome)는 컬럼 − 뷰포트로 실측 → 컬럼이 늘어도 chrome 은 그대로라 값이 수렴한다.
// ⚠️ 목록은 언마운트(염색 · 프리셋 탭 이동) 때 값을 지우지 않는다 — 지우면 페이지가 100vh 로 줄어 스크롤 위치가 끌려 올라가고
//    하단 공백이 남았다. 마지막 계산값을 유지해 탭을 오가도 페이지 높이가 그대로다. restore 면(코디 룩북 — 목록보다 길 수 있다) 떠날 때 붙기 전 값으로 되돌린다.
// 0.6 = 맞춤 칸의 바닥. 툴바가 접히지 않는 앱 안 브라우저(390 × 664)에서도 3줄이 든다(그림 칸 76px)
export const CARD_RATIO_M = 0.6
export const CARD_FOOT_M = 61 // 카드 아래 = 이름 줄 + [북마크 · 염색] 막대 28 + 여백(코디 룩북 · 광장 카드의 바닥도 이 값)
const MIN_THUMB_M = 36 // 맞춤에서 그림 칸의 바닥 — 아주 낮은 화면에서만 닿는다(그때는 마지막 줄이 덜 보인다)
// 맞춤에 쓰는 미리보기 높이 = 기본 보기의 높이(heroBaseProbe). '크게'로 바꿔도 카드는 그대로이고 보이는 줄만 준다 —
// 실제 높이로 맞추면 카드가 86px 까지 눌려 캐릭터가 아주 작았다
export const LIST_COL_GAP_M = 6 // 목록 격자의 열 간격(list.module.css .gridM 과 같은 값 — 카드 폭을 조금 넓힌다)
// 목록의 높이 — 코디 탭 · AI 코디 검색 목록 · 프리셋
export const useListMinHeight = (vpRef: React.RefObject<HTMLDivElement | null>, mobile: boolean) => useMobileRows(vpRef, mobile, MOBILE_GRID.cols, CARD_RATIO_M, MOBILE_GRID.rows, false, CARD_FOOT_M, 0, 0, LIST_COL_GAP_M)
// extra = 바닥 계산에서 목록 칸 밖에 더 잡아 둘 높이, inset = 카드 폭을 잴 때 칸 폭에서 더 뺄 값(코디 광장 — 광장 목록 칸은 좌우 여백 7 이 없어 그만큼 넓다)
export function useMobileRows(vpRef: React.RefObject<HTMLDivElement | null>, mobile: boolean, cols: number, ratio: number, rows = 2, restore = false, foot = 0, extra = 0, inset = 0, colGap = 10) {
  useEffect(() => {
    if (!mobile) return
    const vp0 = vpRef.current
    const col = vp0?.closest('[data-mobile-col]') as HTMLElement | null
    if (!vp0 || !col) return
    const before = col.style.getPropertyValue('--pb-min-h')
    const hero = col.querySelector<HTMLElement>('[data-hero]')
    const svh = svhProbe(), base = heroBaseProbe()
    const PAD_X = 14, PAD_Y = 20, GAP = 10 // 쪽 여백 좌우 7 · 위아래 10(list.module.css .pageM · .pageMY)
    const m = () => {
      const vp = vpRef.current?.isConnected ? vpRef.current : vp0 // 넘기는 방향을 바꾸면 칸이 새로 붙을 수 있다 — 지금 칸을 잰다
      // 칸 밖 높이 = 틀 위 끝에서 칸 위 끝까지 + 칸 뒤에 붙은 요소들(룩북 출처 줄). 하단 탭은 떠 있어 세지 않는다.
      // 틀 높이에서 칸 높이를 빼 재면 앞 탭이 남긴 틀 높이의 빈자리까지 들어가 그대로 남았다(코디 정보에서 페이지가 172px 내려갔다)
      let below = 0
      for (let el = vp.nextElementSibling; el; el = el.nextElementSibling) if (el instanceof HTMLElement && el.getClientRects().length && !el.matches('nav[data-hero-below]')) below += el.offsetHeight
      const chrome = vp.getBoundingClientRect().top - col.getBoundingClientRect().top + below
      const cardW = (vp.clientWidth - inset - PAD_X - colGap * (cols - 1)) / cols
      const floor = extra + PAD_Y + GAP * (rows - 1) + rows * (cardW * ratio + foot)
      // 맞춤: 칸 위까지(헤더 + 기본 보기 미리보기 + 머리 묶음 · 룩북의 자주 쓴 염색 줄) 빼고 남은 처음 화면에 (줄 수 − 1) + 보이는 몫(peek) 줄을 넣는다. 하단 탭은 사라졌을 때가 기준이라 빼지 않는다
      let fit = 0
      if (hero && document.documentElement.getAttribute('data-pb-view') !== 'full') {
        const peek = applyMobileFit() // 미리보기 높이가 먼저 정해져야 아래 재기가 맞다
        const heroR = hero.getBoundingClientRect()
        const above = heroR.top - col.getBoundingClientRect().top + base.offsetHeight + vp.getBoundingClientRect().top - heroR.bottom
        const row = (svh.offsetHeight - above - PAD_Y / 2 - GAP * (rows - 1)) / (rows - 1 + peek)
        fit = PAD_Y + GAP * (rows - 1) + rows * Math.max(row, foot + MIN_THUMB_M)
      }
      const h = fit > 0 ? Math.floor(fit) : Math.ceil(floor) // 맞춤은 내림 — 올리면 소수점 몫만큼 페이지가 헤더보다 1px 더 내려갔다
      // 하단 탭은 떠서 덮는다 — 틀 아래에 탭 높이만큼 여백을 두어 페이지를 맨 아래로 내리면 아무것도 가리지 않는다(사용자 지시). 칸 높이는 그대로다(여백은 틀의 padding)
      const nav = document.documentElement.getAttribute('data-pb-view') === 'full' ? null : col.querySelector<HTMLElement>(':scope > nav[data-hero-below]')
      const navH = nav?.offsetHeight ?? 0
      if (col.style.getPropertyValue('--pb-nav-h') !== navH + 'px') col.style.setProperty('--pb-nav-h', navH + 'px')
      const need = Math.floor(chrome + h) + navH + 'px' // 내림 — 칸 위 높이(미리보기)의 소수점 몫까지 올리면 1px 더 내려갔다
      if (col.style.getPropertyValue('--pb-min-h') !== need) col.style.setProperty('--pb-min-h', need)
      const page = h + 'px' // 한 쪽 높이 — 세로 넘기기에서 목록 칸 안에 쪽을 쌓을 때(usePagerY)
      if (col.style.getPropertyValue('--pb-page-h') !== page) col.style.setProperty('--pb-page-h', page)
    }
    m()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(m) : null
    ro?.observe(col); ro?.observe(vp0); ro?.observe(svh); ro?.observe(base)
    // 칸 위아래에 함께 놓이는 것(머리 묶음 · 룩북 염색 줄 · 출처 줄)이 붙고 빠지거나 크기가 바뀌면 다시 잰다 — 칸 크기는 그대로라 위 감시가 모른다
    const sibs = () => { for (const el of vp0.parentElement?.children ?? []) if (el !== vp0) ro?.observe(el) }
    sibs()
    const mo = vp0.parentElement ? new MutationObserver(() => { sibs(); m() }) : null
    if (mo && vp0.parentElement) mo.observe(vp0.parentElement, { childList: true })
    window.addEventListener(RELAYOUT_EVENT, m) // 보기를 바꿔 칸이 자리만 옮겨 갔을 때 — 틀 높이가 그대로라 ResizeObserver 가 모른다
    return () => { ro?.disconnect(); mo?.disconnect(); window.removeEventListener(RELAYOUT_EVENT, m); if (restore) { if (before) col.style.setProperty('--pb-min-h', before); else col.style.removeProperty('--pb-min-h') } }
  }, [vpRef, mobile, cols, ratio, rows, restore, foot, extra, inset, colGap])
}

// 모바일 세로 넘기기의 쪽 묶음 길이 = 쪽 수 × 한 쪽 높이 + 끝 여백. 끝 여백 = (마지막 쪽의 줄 수 − 1) × 한 줄 몫이라, 끝까지 내리면 마지막 줄이 칸 맨 위에 오고
// 그 아래는 빈 칸이다(사용자 지시 — 칸 아래가 화면 밖에 남는 낮은 휴대폰에서 끝까지 내려도 마지막 줄이 보이지 않았다). 마지막 쪽이 덜 차면 그 줄 수만큼만 둔다.
// 한 줄 몫 = (한 쪽 높이 − 10) / 줄 수 — 쪽 = 위아래 여백 10 · 줄 간격 10 · 카드 줄(.pageMY · .gridM, useMobileRows 의 PAD_Y · GAP)
export const trackHeightMY = (pages: number, rows: number, cols: number, total: number) => {
  const lastRows = Math.min(rows, Math.max(1, Math.ceil((total - (pages - 1) * rows * cols) / cols)))
  return `calc(${pages} * var(--pb-page-h) + ${lastRows - 1} * (var(--pb-page-h) - 10px) / ${rows})`
}

// 모바일 세로 넘기기: 목록 칸 안 스크롤(사용자 지시 — 페이지 하나로 합쳤더니 목록을 스크롤할 수 없었고 페이지가 쪽 수만큼 길어졌다). 쪽은 한 쪽 높이(--pb-page-h,
// useMobileRows — 칸 높이와 같다)로 쌓인다. 칸 끝에 닿으면 페이지가 이어서 스크롤한다.
// 스크롤 위치 ↔ 쪽 번호: 쪽 i 의 자리 = 그 쪽 위 끝이 칸 위 끝에 오는 스크롤. 줄 단위로 반올림해 센다(가로와 같다)
export function usePagerY(vpRef: React.RefObject<HTMLDivElement | null>, on: boolean, idx: number, setIdx: (i: number, anim?: boolean) => void, pageCount: number, key: string, rows: number = MOBILE_GRID.rows) {
  const live = useRef({ idx, setIdx, pageCount, rows })
  live.current = { idx, setIdx, pageCount, rows }
  const geo = useCallback(() => {
    const vp = vpRef.current, tr = vp?.querySelector<HTMLElement>('[data-pb-pages]')
    if (!vp || !tr) return null
    const ph = parseFloat(getComputedStyle(vp).getPropertyValue('--pb-page-h'))
    if (!ph) return null
    return { vp, off: tr.offsetTop, ph } // off = 쪽들 위의 것(룩북의 자주 쓴 염색 줄)
  }, [vpRef])
  const at = (g: { vp: HTMLElement; off: number; ph: number }) => {
    const { pageCount: n, rows: r } = live.current
    return Math.max(0, Math.min(n - 1, Math.floor(Math.round((g.vp.scrollTop - g.off) / (g.ph / r)) / r)))
  }
  useEffect(() => {
    const vp = vpRef.current
    if (!on || !vp) return
    let raf = 0
    const f = () => { raf = 0; const g = geo(); if (!g) return; const i = at(g); if (i !== live.current.idx) live.current.setIdx(i, false) }
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(f) }
    vp.addEventListener('scroll', onScroll, { passive: true })
    return () => { vp.removeEventListener('scroll', onScroll); if (raf) cancelAnimationFrame(raf) }
  }, [on, geo, vpRef])
  // 쪽 번호가 스크롤 밖에서 바뀌면(번호 입력 · 부위 · 검색을 바꿔 첫 쪽으로) 그 쪽 자리로 옮긴다. 멀거나 목록이 바뀌었으면 바로, 가까우면 부드럽게
  const lastKey = useRef(key)
  useLayoutEffect(() => {
    if (!on) return
    const jump = lastKey.current !== key
    lastKey.current = key
    const g = geo(); if (!g) return
    if (at(g) === idx && !(jump && idx === 0)) return
    const to = idx === 0 ? 0 : g.off + idx * g.ph
    g.vp.scrollTo({ top: to, behavior: jump || Math.abs(g.vp.scrollTop - to) > g.ph * 3 ? ('instant' as ScrollBehavior) : 'smooth' })
  }, [on, idx, key, pageCount, geo])
}

// 필터 칸 앞 표시 = 카드 왼쪽 아래 표시와 같은 그림(마라벨 · 스라벨 · 캐시 = WZ 배지, 콜라보 · 부티크 = ui/Icons) — 카드에서 본 표시로 바로 고른다
const KIND_MARK: Record<string, React.ReactNode> = {
  master: <img {...labelBadgeImg('master')} alt="" draggable={false} />,
  special: <img {...labelBadgeImg('special')} alt="" draggable={false} />,
  cash: <img {...labelBadgeImg('cash')} alt="" data-mark="cash" draggable={false} />,
  collab: <IconBadgeCollab />,
  boutique: <IconBadgeBoutique />,
}
const KIND_OPTS: SegOpt<string>[] = ITEM_KINDS.map((k) => ({ v: k.v, l: k.l, t: k.t, mark: KIND_MARK[k.v] }))

export default function ListArea({ mobile }: { mobile: boolean }) {
  const { primary } = useShop()
  return primary === 'search' ? <SearchList mobile={mobile} /> : <CodiList mobile={mobile} />
}

function CodiList({ mobile }: { mobile: boolean }) {
  const s = useShop()
  const list = s.activeList
  const thumbs = useCodiThumbs(list)
  const cash = s.primary === 'cash'
  const isFav = !cash && s.activeCat === 'fav'
  const isNew = !cash && s.activeCat === 'new'
  const empty = !s.catLoading && list.length === 0
  const noCash = cash && !s.cash // 캐시샵 표를 받지 못했다
  return (
    <ListFrame mobile={mobile} thumbs={thumbs} isAi={false}
      list={list} loading={s.catLoading}
      emptyTitle={empty ? (noCash ? '캐시샵을 불러오지 못했어요' : isFav ? '즐겨찾기한 아이템이 없어요' : isNew && !s.search ? '신규 아이템이 없어요' : '검색 결과가 없어요') : null}
      emptyHint={noCash ? '잠시 뒤에 다시 열어 주세요.' : isFav ? '카드 오른쪽 위 별 띠지를 눌러 즐겨찾기에 모아둬요.' : isNew && !s.search ? '업데이트로 새 아이템이 추가되면 여기에 모여요.' : '다른 이름이나 필터로 찾아주세요.'} />
  )
}

function SearchList({ mobile }: { mobile: boolean }) {
  const s = useShop()
  const list = s.searchResults
  const thumbs = useSearchThumbs(list)
  const empty = list.length === 0 && !s.searchLoading && s.searchQuery !== null
  return (
    <ListFrame mobile={mobile} thumbs={thumbs} isAi
      list={list} loading={s.searchLoading}
      emptyTitle={empty ? '찾은 아이템이 없어요' : null} emptyHint="다른 표현으로 다시 찾아주세요." />
  )
}

function ListFrame({ mobile, thumbs, isAi, list, loading, emptyTitle, emptyHint }: {
  mobile: boolean; thumbs: ThumbApi; isAi: boolean; list: ListItem[]; loading: boolean; emptyTitle: string | null; emptyHint: string
}) {
  const s = useShop()
  const narrow = s.listNarrow
  const vpRef = useRef<HTMLDivElement | null>(null)
  const bindVp = s.bindVp
  const setVp = useCallback((el: HTMLDivElement | null) => { vpRef.current = el; bindVp(el) }, [bindVp])
  useListMinHeight(vpRef, mobile) // 모바일: 붙은 미리보기 아래에 3줄이 다 들어가는 높이(위 주석)
  // ── 모바일: 네이티브 자유 스크롤(스냅 없음, 스크롤바 숨김) ↔ 페이지 인덱스 동기화. 가로면 가로, 세로면 세로(쪽 = MOBILE_GRID 열 × 줄) ──
  //  세로: 쪽 높이 = 뷰포트 높이(100cqh), 줄 = 높이/2 — 스크롤 → 인덱스는 줄 = round(스크롤/(높이/2)), 쪽 = floor(줄/2).
  //  페이지 좌우 패딩 5px + 뷰포트 좌우 7px 들임 → 열 간격 = 페이지 경계 간격 = 10px 이라 열 위치가 정확히 폭/열 수의 배수.
  //  스크롤 → 인덱스: 열 = round(스크롤/(폭/열 수)), 페이지 = floor(열/열 수).
  //  인덱스 → 스크롤: 화살표·페이지 입력 등으로 인덱스가 바뀌어 스크롤 위치와 어긋날 때만 이동(같으면 아무것도 안 함 →
  //  사용자 스크롤·프로그램 스크롤이 서로 싸우지 않는다). 부위·탭이 바뀌면 애니메이션 없이 즉시.
  //  가상화 유지: 트랙 폭만 페이지 수만큼 잡고, 페이지 DOM 은 현재 ±1 만 만든다(아래 pages).
  const dirY = s.listDir === 'y'
  const scrollKey = `${s.primary}|${s.primary === 'cash' ? s.cashCat : s.activeCat}|${isAi ? s.searchQuery : ''}|${s.listDir}`
  usePagerX(vpRef, mobile && !dirY, s.curIdx, s.setIdx, s.pageCount, scrollKey)
  usePagerY(vpRef, mobile && dirY, s.curIdx, s.setIdx, s.pageCount, scrollKey)
  const hero = isAi && s.searchQuery === null && !loading
  const noSprite = thumbs.noSprite
  const viewOpts = VIEW_MODES.map((m) => (m.v === 'sprite' && noSprite
    ? { ...m, disabled: true, disabledTitle: '피부는 아이템 보기를 지원하지 않아요' }
    : m))
  const filterGroups: FilterGroup[] = [
    { label: '보기', title: '아이템을 무엇에 입혀서 볼지', opts: viewOpts, value: thumbs.mode, onPick: s.setListMode,
      sub: { title: '카드 캐릭터 크기', opts: thumbs.mode === 'sprite' ? ZOOMS.map((z) => ({ ...z, disabled: true, disabledTitle: '마네킹, 내 캐릭터 보기에서 쓸 수 있어요' })) : ZOOMS, value: s.listZoom, onPick: s.setListZoom } },
    { label: '성별', title: '성별', opts: GENDERS, value: s.genderFilter, onPick: s.setGenderFilter },
    { label: '방향', title: '넘기는 방향', opts: DIRS, value: s.listDir, onPick: s.setListDir },
    { label: '정렬', title: '목록 순서', opts: SORTS, value: s.listSort, onPick: s.setListSort }, // AI 코디 검색도 같은 칸(부위순은 부위 안을 검색 순서 그대로 — ShopContext searchResultsView)
    { label: '필터', title: '아이템 거르기', opts: KIND_OPTS, rows: ITEM_KIND_ROWS, value: s.kindFilter, onPick: s.setKindFilter, set: s.kindFilter !== 'all' },
  ]
  const runAi = (q?: string) => { const t = (q ?? s.aiQ).trim(); if (!t) return; if (q !== undefined) s.setAiQ(q); s.runSearch(t) }
  // 칸 안 검색 버튼(사용자 지시: 코디 탭에도). AI 코디 검색은 이 버튼이나 엔터로 찾고, 코디 탭은 적는 대로 이미 걸러져 있어 입력을 마친다(휴대폰 키패드가 내려간다)
  const go = isAi ? () => runAi() : () => { const a = document.activeElement; if (a instanceof HTMLInputElement) a.blur() }

  const pageChip = (
    <PageChip mobile={mobile} narrow={narrow} count={`${list.length.toLocaleString()}개`} countTitle="이 부위, 조건의 아이템 수" cur={s.curIdx} pageCount={s.pageCount} onStep={s.step}
      prevTitle="이전 페이지 (←)" nextTitle="다음 페이지 (→)" inputTitle="번호를 입력해 이동" />
  )
  const searchInput = isAi ? (
    <ClearField onClear={() => s.setAiQ('')}>
      <input data-guide="ai" value={s.aiQ} onChange={(e) => s.setAiQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') runAi() }} placeholder="생김새 검색"
        className={searchInputClass(mobile)} />
    </ClearField>
  ) : (
    <ClearField onClear={() => s.setSearch('')}>
      <input value={s.search} onChange={(e) => s.setSearch(e.target.value)} placeholder="아이템 검색"
        className={searchInputClass(mobile)} />
    </ClearField>
  )

  const controls = mobile ? (
    // 한 줄: 보기와 성별(접어 둔 버튼) · 쪽 번호 · 검색. 높이는 프리셋 · 코디 정보의 머리와 같다(48)
    <div className={styles.controlsM}>
      <FilterM mobile guide="listdir" groups={filterGroups} />
      {pageChip}
      <SearchBox mobile go={go}>{searchInput}</SearchBox>
    </div>
  ) : (
    <div className={styles.header}>
      {/* 보기 · 성별 · 방향 · 필터는 어느 폭이든 '보기 설정' 하나에 접어 둔다(사용자 지시) */}
      <FilterM mobile={false} guide="listdir" groups={filterGroups} />
      <div className={styles.groupB}>
        {pageChip}
        <SearchBox mobile={false} narrow={narrow} go={go}>{searchInput}</SearchBox>
      </div>
    </div>
  )

  const per = s.itemsPerPage
  // 페이지 div 는 현재 ±1 만 만든다(전체 페이지 수만큼 만들면 검색어 입력마다 수천 개를 다시 그려 지연). 각 페이지는
  // 트랙 안 절대 위치(가로 left · 세로 top = 인덱스×100%)라 translateX · translateY 이동 · 스냅은 그대로다.
  const pages: { pi: number; items: ListItem[] }[] = []
  for (let pi = Math.max(0, s.curIdx - 1); pi <= Math.min(s.pageCount - 1, s.curIdx + 1); pi++) pages.push({ pi, items: list.slice(pi * per, pi * per + per) })
  const gridStyle = mobile ? undefined : { gridTemplateColumns: `repeat(${s.cols},minmax(0,1fr))`, gridTemplateRows: `repeat(${s.rows},minmax(0,1fr))` }
  const skeletons = (
    <div className={mobile ? styles.loadWrapM : styles.loadWrap}>
      <div className={mobile ? styles.gridM : styles.grid} style={gridStyle}>
        {Array.from({ length: per }, (_, i) => <div key={i} className={clsx('pb-skel', styles.skel, mobile && styles.skelM)} />)}
      </div>
    </div>
  )

  const viewport = (
    <div ref={setVp} data-pb-list={dirY ? 'y' : 'x'} className={clsx(styles.viewport, dirY && styles.viewportY, mobile && 'pb-norail', mobile && (dirY ? styles.viewportMY : styles.viewportM))}>
      {hero ? (
        <div className={mobile ? styles.heroM : styles.hero}>
          <span className={clsx(styles.heroTitle, mobile && styles.heroTitleM)}>코디 생김새로 검색</span>
          <div className={mobile ? styles.heroRowM : styles.heroRow}>
            <ClearField onClear={() => s.setAiQ('')}>
              <input data-guide="ai" value={s.aiQ} onChange={(e) => s.setAiQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') runAi() }} placeholder="예: 동물 귀 모자" aria-label="생김새 묘사"
                className={clsx('pb-input', styles.heroInput, mobile && styles.heroInputM)} />
            </ClearField>
            <button type="button" onClick={() => runAi()} className={clsx('pb-solid', styles.heroBtn, mobile && styles.heroBtnM)}>
              <IconSearch size={mobile ? 14 : 15} bold />찾기
            </button>
          </div>
          <div className={mobile ? clsx('pb-norail', 'pb-fade', styles.chipsM) : styles.chips}>
            {AI_EXAMPLES.filter((e) => e.keep < (mobile ? 2 : narrow ? 3 : 4)).map(({ q }) => (
              <button key={q} type="button" onClick={() => runAi(q)} className={clsx('pb-soft', styles.chip)}>{q}</button>
            ))}
          </div>
          <span className={mobile ? styles.betaM : styles.beta}>원하는 코디 생김새를 적어보아요</span>
        </div>
      ) : loading ? skeletons : emptyTitle ? (
        <EmptyState size={mobile ? 'm' : 'pc'} title={emptyTitle} hint={emptyHint} />
      ) : (
        // 트랙 위치·전환은 즉시 반영 값이라 인라인(스와이프 중엔 ShopContext 가 DOM 직접 갱신). 셀은 현재 페이지 ±1 만
        // 마운트하되, 스냅 애니메이션 중에는 새로 창에 들어온 페이지 마운트를 미뤄(캔버스 합성 부하) 전환이 끊기지 않게 한다.
        <div ref={mobile ? undefined : s.bindTrack} data-pb-pages className={styles.track}
          style={mobile
            ? (dirY ? { height: trackHeightMY(s.pageCount, MOBILE_GRID.rows, MOBILE_GRID.cols, list.length) } : { width: `calc(${s.pageCount} * 100cqw)` }) // 모바일: 길이만 페이지 수만큼(페이지 DOM 은 ±1)
            : { transform: `${dirY ? 'translateY' : 'translateX'}(${-s.curIdx * 100}%)`, transition: s.snapping ? 'transform .34s cubic-bezier(.22,.61,.36,1)' : 'none' }}>
          {pages.map(({ pi, items }) => (
            <div key={pi} className={clsx('pb-page', mobile && 'pb-scroll pb-norail', mobile ? (dirY ? styles.pageMY : styles.pageM) : styles.page, mobile && pi > 0 && styles.pageSep)}
              style={dirY ? { top: mobile ? `calc(${pi} * var(--pb-page-h))` : `${pi * 100}%` } : { left: mobile ? `calc(${pi} * 100cqw)` : `${pi * 100}%` }}>
              {(!s.snapping || pi === s.curIdx || Math.abs(pi - s.snapFrom) <= 1) && (
                <div className={mobile ? styles.gridM : styles.grid} style={gridStyle}>
                  {items.map((it) => (it.slot === 'offer'
                    ? <OfferCard key={it.id} item={it} mobile={mobile} />
                    : <ItemCard key={it.id} item={it} cat={catOf(it, isAi ? 'all' : s.listCat)} mode={thumbs.effMode(it)} ctx={thumbs.ctxFor(it)} mobile={mobile} />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )

  if (mobile) {
    return (
      <>
        <StickyBarM>{s.primary === 'cash' ? <CashTabsM /> : <CatTabsM />}{controls}<div className={styles.hrM} /></StickyBarM>
        {viewport}
      </>
    )
  }
  return (
    <section className={styles.panel}>
      {controls}
      <div className={styles.hr} />
      {viewport}
      <div className={clsx('pb-hintbar', styles.hintBar)}>
        <span className={styles.hintText}>{dirY ? '스크롤, 스와이프, ↑ ↓ 로 페이지를 넘겨요' : '스크롤, 스와이프, ← → 로 페이지를 넘겨요'}</span>
      </div>
      <SetHoverHost />
    </section>
  )
}
