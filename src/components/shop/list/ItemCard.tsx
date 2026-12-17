'use client'

import clsx from 'clsx'
import { useRef } from 'react'
import { viewH } from '@/lib/viewport'
import { labelBadgeImg, type ListItem } from '@/lib/core/data'
import { CARD_FIT_W_M, CARD_FRACTION_M, CHAT_CARD, DOT_MOVER_IDS, SLOT_TO_CAT, auctionable, isDyeableSkin, openAuction } from '@/lib/shopData'
import { POP_GAP, PopBox, usePop } from '../preview/PopBox'
import ItemThumb from '../ItemThumb'
import { isMultiCat, useShop, type ListMode } from '../ShopContext'
import { IconStar, IconBadgeCollab, IconBadgeBoutique, IconShopBag, IconBookmark } from '../ui/Icons'
import { SetMark } from './SetPop'
import { ItemNameRow, ItemRow } from './ItemSheet'
import { COMBO_SKIP, countLabel, useLookCount } from '@/lib/looks'
import type { ThumbCtx } from './thumbCtx'
import styles from './list.module.css'

// 헤어/성형/피부는 전부 캐시라 캐시 배지가 정보 가치 없음 → 숨김(라벨은 예외 유지).
const NO_CASH_BADGE = new Set(['hair', 'face', 'skin'])

export default function ItemCard({ item, cat, mode, ctx, mobile }: {
  item: ListItem; cat: string; mode: ListMode; ctx: ThumbCtx; mobile: boolean
}) {
  const s = useShop()
  const name = item.name || item.id
  const sel = s.isEquippedInCat(cat, item.id)
  const fav = s.favorites.has(item.id)
  const pinned = s.isBookmarked(item.id)
  const hasSet = item.setGroup != null || !!item.setItemID // 세트에 들 수 있는 아이템(구성 맵을 받기 전에도 자리를 잡는다)
  const isSkinItem = item.slot === 'skin'
  // 피부는 원칙적으로 염색 불가지만, "컬러라인" 커스텀 피부는 라인만 HSB 로 염색 가능.
  const dyeable = isSkinItem ? isDyeableSkin(item.name) : item.dyeMode !== 'none'
  const isDot = DOT_MOVER_IDS.has(item.id)
  const looks = useLookCount(item.id) // 이 아이템이 든 실제 유저 코디 수(코디 룩북 표본 — lib/looks). 0 이면 칩이 없다
  const comboOn = looks > 0 && !COMBO_SKIP.has(item.slot)
  // 모바일 카드에서 누르는 곳은 그림 · 이름 줄 · 즐겨찾기 띠지뿐이다(사용자 지시 — 기능이 늘며 작은 단추가 한 카드에 몰려 손가락으로 정확히 누르기 어려웠다):
  // 그림 = 입기, 아래 이름 줄 전체 = 아이템 시트(list/ItemSheet — 염색 · 북마크 · 코디 룩북 · 세트가 한 줄에 하나씩 큰 단추).
  // 북마크 띠지는 켜져 있을 때만 보이는 표시다(누르지 않는다). PC · 절반 · 태블릿 카드는 hover 막대 [염색 | 더보기](더보기 = 북마크 · 경매장 시세 창, 아래 CardMore) · '코디 N' 칩 · 세트 띠지
  // 왼쪽 아래 표시 하나: 마라벨 · 스라벨 → 콜라보 · 부티크 → 캐시 동전(사용자 지시 — 넷은 한 아이템에 하나만 붙고, 캐시는 모두와 겹친다)
  const kindBadge = !item.label && item.kind ? item.kind : null
  const badgeKind: 'master' | 'special' | 'cash' | null =
    item.label ? item.label : (!kindBadge && item.isCash && !NO_CASH_BADGE.has(item.slot)) ? 'cash' : null

  const equip = () => { if (s.consumeSwipeClick()) return; s.equipFromCat(cat, item) }
  // 누르는 순간(클릭보다 먼저) 착용에 필요한 메타·스프라이트를 받기 시작 → 착용 반영 대기 단축.
  const warm = () => s.warmForPreview(item)
  const pin = (e: React.MouseEvent) => { e.stopPropagation(); s.toggleBookmark(item) } // PC 북마크 띠지(켜져 있을 때 눌러 끈다)
  // 염색 버튼은 착용을 바꾸지 않는다. 사소한 변경점/쩜은 점 위치 전용 다이얼로그.
  const dye = (e: React.MouseEvent) => { e.stopPropagation(); if (isDot) s.openDot(item); else s.openDye(item) }
  // 코디 룩북 — 목록 자리에 이 아이템을 입은 코디와 자주 쓴 염색을 펼친다(combo/ComboPanel). 숨은 기능이 되지 않게 늘 보인다(사용자 지시)
  const combo = (e: React.MouseEvent) => { e.stopPropagation(); if (s.consumeSwipeClick()) return; s.openCombo(item) }
  // 미리 받기(칩에 120ms 머물면 — 지나가기만 하면 받지 않는다 · ShopContext warmCombo). 터치는 머무름이 없어 손가락이 닿는 순간(떼기 전) 시작한다
  const hover = useRef(0)
  const comboPreload = () => s.warmCombo(item.id)
  const comboEnter = (e: React.PointerEvent) => { if (e.pointerType !== 'mouse') return; window.clearTimeout(hover.current); hover.current = window.setTimeout(comboPreload, 120) }
  const comboLeave = () => window.clearTimeout(hover.current)
  const comboDown = (e: React.PointerEvent) => { if (e.pointerType !== 'mouse') comboPreload() }

  return (
    <div onClick={equip} onPointerDown={warm} className="pb-cardwrap" title={name}>
      <div className={clsx('pb-card', styles.card, mobile && styles.cardM, sel && 'pb-card-sel')}>
        {s.newIds.has(item.id) && <span className={clsx(styles.newBadge, mobile && styles.newBadgeM)} aria-label="신규">{mobile ? 'N' : 'NEW'}</span>}
        <button type="button" onClick={(e) => { e.stopPropagation(); s.toggleFavorite(item.id) }} title={fav ? '즐겨찾기 해제' : '즐겨찾기에 모아두기'} aria-label="즐겨찾기" aria-pressed={fav}
          className={clsx('pb-ribbon', styles.fav, mobile && styles.favM, fav && styles.favOn)}>
          <IconStar size={mobile ? 13 : 14} className={styles.favGlyph} />
        </button>
        {mobile
          ? <span aria-hidden={!pinned || undefined} className={clsx(styles.pinMark, styles.pinMarkM, pinned && styles.pinMarkOn, styles.markOnly)} />
          : <button type="button" onClick={pin} title={pinned ? '북마크 해제' : '북마크에 담기'} aria-label="북마크" tabIndex={pinned ? 0 : -1}
              className={clsx('pb-ribbon', styles.pinMark, pinned && styles.pinMarkOn)} />}
        {/* 세트 띠지(list/SetPop) — PC 만, 즐겨찾기 바로 옆. 올리면 그 세트가 뜬다. 북마크 띠지가 나오면 한 칸 옆으로 비킨다 */}
        {!mobile && hasSet && <SetMark item={item} aside={pinned} />}
        {/* 그림 칸 위의 글자 · 칩(N기 · 콜라보 · 코디)을 우클릭해도 그림의 사이트 메뉴가 뜨게 그림(ItemThumb 의 맨 바깥)으로 넘긴다 */}
        <div className={styles.thumb} onContextMenu={(e) => {
          const t = e.currentTarget.firstElementChild
          if (e.defaultPrevented || !t || t.contains(e.target as Node)) return
          e.preventDefault()
          t.dispatchEvent(new MouseEvent('contextmenu', { cancelable: true, clientX: e.clientX, clientY: e.clientY }))
        }}>
          <ItemThumb item={item} mode={mode} fraction={mobile ? CARD_FRACTION_M : undefined} fitW={mobile ? CARD_FIT_W_M : undefined} zoomStep={+s.listZoom - 1} chat={item.chatUi ? CHAT_CARD : undefined} gaze={s.pv.gaze} ctxItems={ctx.items} ctxKey={ctx.key} override={ctx.override} ctxEffs={ctx.effs} pvEff={s.pv}
            zmap={s.index?.zmap || []} smap={s.index?.smap || {}} skinHeadId={isSkinItem ? item.headId : undefined}
            ctxExpr={ctx.expr} faceMeta={ctx.faceMeta} dye={mode === 'mymodel' ? { palette: s.renderPalette, hsb: s.renderHsb } : undefined}
            ear={mode === 'mymodel' ? s.pv.ear : undefined} weapon={s.pv.weapon} isMy={mode === 'mymodel'} stance={ctx.stance} ctxAction={ctx.action} dotOffsets={mode === 'mymodel' ? s.dotPos[item.id] : undefined} />
          {badgeKind && (
            // WZ 등급 배지(픽셀 아트)는 리샘플링 없이 원본 도트로 그린다(next/image 를 쓰지 않는다)
            <img {...labelBadgeImg(badgeKind)} alt={badgeKind} draggable={false} onError={(e) => { e.currentTarget.style.display = 'none' }}
              className={clsx(styles.labelBadge, badgeKind === 'cash' && styles.labelBadgeCash)} />
          )}
          {/* 라벨 기수 — 배지 바로 옆에 흐린 글자 'N기'(사용자 지시: 연하게라도 '마라벨 N기'. 마라벨 · 스라벨은 배지가 말하고, 낱말까지 적으면
              오른쪽 아래 '코디' 칩과 겹쳤다 — '스라벨 161기' 63px). 마우스를 올리면 '마라벨 N기' */}
          {item.label && item.labelGen != null && (
            <span title={`${item.label === 'master' ? '마라벨' : '스라벨'} ${item.labelGen}기`} className={clsx(styles.labelGen, mobile && styles.labelGenM)}>{item.labelGen}기</span>
          )}
          {kindBadge && (
            <span role="img" aria-label={kindBadge === 'collab' ? '콜라보' : '부티크'} title={[kindBadge === 'collab' ? '콜라보' : '부티크', item.kindName].filter(Boolean).join(', ')} className={styles.kindBadge}>
              {kindBadge === 'collab' ? <IconBadgeCollab /> : <IconBadgeBoutique />}
            </span>
          )}
          {comboOn && !mobile && (
            <button type="button" onClick={combo} onPointerEnter={comboEnter} onPointerLeave={comboLeave} onPointerDown={comboDown} data-guide="combo" title={`이 아이템을 입은 코디 ${looks.toLocaleString()}벌 보기`} aria-label={`코디 룩북 ${looks.toLocaleString()}벌`}
              className={styles.combo}>{`코디 ${countLabel(looks)}`}</button>
          )}
        </div>
        {/* 모바일 = 이름 줄 전체가 아이템 시트 단추(list/ItemSheet) — 세트면 이름 앞에 작은 표시 */}
        {mobile ? <ItemNameRow item={item} name={name} /> : <div className={styles.name}>{name}</div>}
        {!mobile && (
        <div className={clsx(styles.bar, styles.barHover)}>
          {dyeable && (
            <button type="button" onClick={dye} title={`${name} 색 바꾸기`} aria-label={isDot ? '점 위치' : '염색'} className={clsx('pb-cardact', styles.act)}>{isDot ? '점 위치' : '염색'}</button>
          )}
          <CardMore item={item} name={name} pinned={pinned} split={dyeable} />
        </div>
        )}
      </div>
    </div>
  )
}

// PC 카드 막대의 [더보기] — 누르면 카드 폭의 작은 팝박스(preview/PopBox, 내용 높이)가 막대 위에(위 자리가 모자라면 아래에) 붙어 [북마크] [경매장 시세] 줄이 뜬다.
// 줄은 모바일 아이템 시트와 같은 부품(ItemRow)의 작은 크기다. 북마크는 켜고 꺼도 창이 그대로라 켜짐(분홍 + 체크)이 바로 보이고, 경매장 시세는 새 탭을 열고 닫는다.
// 창은 body 에 붙지만 React 이벤트는 카드로 올라오므로 창 안의 누름은 카드의 입기로 넘기지 않는다.
const MORE_UP_MIN = 130 // 막대 위에 이만큼 남으면 위로 연다(두 줄 창 + 여백)
function CardMore({ item, name, pinned, split }: { item: ListItem; name: string; pinned: boolean; split: boolean }) {
  const s = useShop()
  const pop = usePop()
  const btn = useRef<HTMLButtonElement>(null)
  const toggle = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (pop.pos) { pop.close(); return }
    const b = btn.current?.getBoundingClientRect(), card = btn.current?.closest('.pb-card')?.getBoundingClientRect()
    if (!b || !card) return
    const w = Math.round(Math.max(card.width, 180)), left = Math.round(card.left + (card.width - w) / 2)
    pop.open(b.top >= MORE_UP_MIN
      ? { left, w, h: Math.round(b.top - POP_GAP), dir: 'up', bottom: Math.round(viewH() - b.top + POP_GAP), fit: true }
      : { left, w, h: Math.round(viewH() - b.bottom - POP_GAP), dir: 'down', top: Math.round(b.bottom + POP_GAP), fit: true })
  }
  const stop = (e: React.SyntheticEvent) => e.stopPropagation()
  return (
    <>
      <button ref={btn} type="button" onClick={toggle} aria-haspopup="dialog" aria-expanded={!!pop.pos} title={`${name} 더보기`}
        className={clsx('pb-cardact', styles.act, split && styles.actSplit, pop.pos && styles.actOpen)}>더보기</button>
      <PopBox pop={pop} label={`${name} 더보기`} keep={[btn]}>
        <div className={styles.cardMore} onClick={stop} onPointerDown={stop}>
          <ItemRow icon={<IconBookmark filled={pinned} />} label="북마크" onClick={() => s.toggleBookmark(item)} opt={{ on: pinned, small: true }} />
          {auctionable(item) && <ItemRow icon={<IconShopBag size={18} />} label="경매장 시세" onClick={() => { openAuction(name); pop.close() }} opt={{ go: true, small: true }} />}
        </div>
      </PopBox>
    </>
  )
}

// 전체·즐겨찾기처럼 부위가 섞인 리스트는 아이템 자신의 슬롯으로 착용 부위를 정한다.
export const catOf = (item: ListItem, activeCat: string) => (isMultiCat(activeCat) ? SLOT_TO_CAT[item.slot] : activeCat)
