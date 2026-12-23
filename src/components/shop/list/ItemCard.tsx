'use client'

import clsx from 'clsx'
import { useEffect, useRef, useState } from 'react'
import { labelBadgeImg, type CashPrice, type ListItem } from '@/lib/core/data'
import { CARD_FIT_W_M, CARD_FRACTION_M, CHAT_CARD, DOT_MOVER_IDS, SLOT_TO_CAT, isDyeableSkin } from '@/lib/shopData'
import { auctionable, openAuction, useAuctionWords } from '@/lib/auction'
import { useDismiss } from '../ui/useDismiss'
import ItemThumb from '../ItemThumb'
import { isMultiCat, useShop, type ListMode } from '../ShopContext'
import { IconStar, IconBadgeCollab, IconBadgeBoutique, IconShopBag, IconBookmark } from '../ui/Icons'
import { SetMark } from './SetPop'
import { ItemNameRow } from './ItemSheet'
import { COMBO_SKIP, countLabel, useLookCount } from '@/lib/looks'
import type { ThumbCtx } from './thumbCtx'
import styles from './list.module.css'

// 캐시샵 값 — 칩 글자는 숫자만(카드가 좁다), 기간 · 끝 날은 title(3,500캐시, 7일, 3.17까지)
export const cashPriceLabel = (o: CashPrice) => ({
  text: o.price.toLocaleString(),
  title: [`${o.price.toLocaleString()}캐시`, o.days ? `${o.days}일` : '영구', o.end ? `${Math.floor(o.end / 100) % 100}.${o.end % 100}까지` : ''].filter(Boolean).join(', '),
})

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
  // 캐시샵 탭은 오른쪽 아래가 값 칩이다(코디 룩북 칩 자리 — 캐시샵에서는 값이 먼저다)
  const price = s.primary === 'cash' ? s.cashPriceOf(item.id) : undefined
  const comboOn = looks > 0 && !COMBO_SKIP.has(item.slot) && !price
  // 모바일 카드에서 누르는 곳은 그림 · 이름 줄 · 즐겨찾기 띠지뿐이다(사용자 지시 — 기능이 늘며 작은 단추가 한 카드에 몰려 손가락으로 정확히 누르기 어려웠다):
  // 그림 = 입기, 아래 이름 줄 전체 = 아이템 시트(list/ItemSheet — 염색 · 북마크 · 코디 룩북 · 세트가 한 줄에 하나씩 큰 단추).
  // 북마크 띠지는 켜져 있을 때만 보이는 표시다(누르지 않는다). PC · 절반 · 태블릿 카드는 hover 막대(할 일이 셋이면 [시세 / 북마크 | 염색] 묶음, 아래 CardMore) · '코디 N' 칩 · 세트 띠지
  // 왼쪽 아래 표시 하나: 마라벨 · 스라벨 → 콜라보 · 부티크 → 캐시 동전(사용자 지시 — 넷은 한 아이템에 하나만 붙고, 캐시는 모두와 겹친다)
  const kindBadge = !item.label && item.kind ? item.kind : null
  // 캐시샵 탭은 값 칩에 같은 동전이 있어 캐시 동전은 붙이지 않는다(라벨은 그대로)
  const badgeKind: 'master' | 'special' | 'cash' | null =
    item.label ? item.label : (!kindBadge && item.isCash && !price && !NO_CASH_BADGE.has(item.slot)) ? 'cash' : null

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
          {price && (() => { const l = cashPriceLabel(price); return (
            <span title={l.title} className={styles.price}><img {...labelBadgeImg('cash')} alt="" draggable={false} className={styles.priceCoin} />{l.text}</span>
          ) })()}
          {comboOn && !mobile && (
            <button type="button" onClick={combo} onPointerEnter={comboEnter} onPointerLeave={comboLeave} onPointerDown={comboDown} data-guide="combo" title={`이 아이템을 입은 코디 ${looks.toLocaleString()}벌 보기`} aria-label={`코디 룩북 ${looks.toLocaleString()}벌`}
              className={styles.combo}>{`코디 ${countLabel(looks)}`}</button>
          )}
        </div>
        {/* 모바일 = 이름 줄 전체가 아이템 시트 단추(list/ItemSheet) — 세트면 이름 앞에 작은 표시 */}
        {mobile ? <ItemNameRow item={item} name={name} /> : <div className={styles.name}>{name}</div>}
        {!mobile && (
        <CardMore item={item} name={name} pinned={pinned} dye={dyeable && (
          <button type="button" onClick={dye} title={`${name} 색 바꾸기`} aria-label={isDot ? '점 위치' : '염색'} className={clsx('pb-cardact', styles.act, styles.actSplit)}>{isDot ? '점 위치' : '염색'}</button>
        )} />
        )}
      </div>
    </div>
  )
}

// PC 카드 hover 막대 — 할 일(경매장 시세, 북마크, 염색)이 두 개 이하면 막대에 그대로 늘어놓고([북마크 | 염색], [시세 | 북마크]),
// 셋이면 나머지 둘을 [시세 / 북마크] 하나로 묶는다. 염색은 늘 맨 오른쪽(사용자 지시). 묶음을 누르면 막대 바로 위, 카드 안에 붙는 작은 메뉴(막대와 같은 좌우 끝선)에 [경매장 시세] [북마크]. 좁은 막대 칸만 '시세'로 줄이고 넓은 칸은 '경매장 시세'다(사용자 지시).
// 카드 안에 두어 마우스를 메뉴로 옮겨도 카드 hover(막대)가 풀리지 않고, 카드 밖으로 넘치지 않아 자리 계산이 없다.
// 북마크는 눌러도 메뉴가 그대로라 켜짐(분홍)이 바로 보이고, 경매장 시세는 새 탭을 열고 닫는다. 바깥 누름 · Esc · 마우스가 카드 밖으로 나가면 닫힌다.
// 메뉴 안의 누름은 카드의 입기로 넘기지 않는다.
function CardMore({ item, name, pinned, dye }: { item: ListItem; name: string; pinned: boolean; dye: React.ReactNode }) {
  const s = useShop()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useDismiss(open, (t) => !!box.current?.contains(t), () => setOpen(false))
  // 카드 밖으로 마우스가 나가면 닫는다(메뉴 · 막대만 벗어나는 것은 그대로 — 사용자 지시)
  useEffect(() => {
    const card = open ? box.current?.closest('.pb-cardwrap') : null
    if (!card) return
    const leave = (e: Event) => { if ((e as PointerEvent).pointerType === 'mouse') setOpen(false) }
    card.addEventListener('pointerleave', leave)
    return () => card.removeEventListener('pointerleave', leave)
  }, [open])
  const stop = (e: React.SyntheticEvent) => e.stopPropagation()
  useAuctionWords() // 검색어 표를 받으면 헤어 · 성형 카드에 단추가 붙는다
  const auc = auctionable(item)
  if (!(dye && auc)) {
    const mark = (e: React.MouseEvent) => { e.stopPropagation(); s.toggleBookmark(item) }
    const sise = (e: React.MouseEvent) => { e.stopPropagation(); openAuction(item) }
    return (
      <div className={clsx(styles.bar, styles.barHover)}>
        {auc && <button type="button" onClick={sise} title={`${name} 경매장 시세`} className={clsx('pb-cardact', styles.act, styles.actFit)}><Fit k="fitAuc" txt="시세" ico={<IconShopBag />} /></button>}
        <button type="button" onClick={mark} aria-pressed={pinned} title={`${name} ${pinned ? '북마크 해제' : '북마크'}`}
          className={clsx('pb-cardact', styles.act, styles.actFit, auc && styles.actSplit, pinned && styles.actOpen)}><Fit k="fitBm" txt="북마크" ico={<IconBookmark filled={pinned} />} /></button>
        {dye}
      </div>
    )
  }
  return (
    <div ref={box} onClick={stop} className={styles.moreWrap}>
      <div role="menu" aria-label={`${name} 경매장 시세, 북마크`} aria-hidden={!open} className={clsx(styles.moreMenu, open && styles.moreMenuOn)}>
        <button type="button" role="menuitem" tabIndex={open ? 0 : -1} onClick={() => { openAuction(item); setOpen(false) }}
          className={styles.moreItem}><IconShopBag size={15} />경매장 시세</button>
        <button type="button" role="menuitemcheckbox" aria-checked={pinned} tabIndex={open ? 0 : -1} onClick={() => s.toggleBookmark(item)}
          className={clsx(styles.moreItem, pinned && styles.moreItemOn)}><IconBookmark filled={pinned} />{pinned ? '북마크 해제' : '북마크'}</button>
      </div>
      <div className={clsx(styles.bar, styles.barHover, open && styles.barOpen)}>
        <button type="button" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} title={`${name} 경매장 시세, 북마크`}
          className={clsx('pb-cardact', styles.act, styles.actFit, open && styles.actOpen)}><Fit k="fitBoth" txt={'시세\u00a0/\u00a0북마크'} ico={<><IconShopBag /><IconBookmark filled={pinned} /></>} /></button>
        {dye}
      </div>
    </div>
  )
}

// 막대 칸 글자 — 칸이 글자보다 좁으면(1280 이하 PC, 절반, 태블릿의 좁은 카드) 글자 대신 아이콘. 칸마다 제 폭을 보는 container query(list.module.css 의 fit*)
function Fit({ k, txt, ico }: { k: 'fitBm' | 'fitAuc' | 'fitBoth'; txt: string; ico: React.ReactNode }) {
  return <span className={clsx(styles.fit, styles[k])}><span className={styles.fitTxt}>{txt}</span><span className={styles.fitIco} aria-hidden="true">{ico}</span></span>
}

// 전체·즐겨찾기처럼 부위가 섞인 리스트는 아이템 자신의 슬롯으로 착용 부위를 정한다.
export const catOf = (item: ListItem, activeCat: string) => (isMultiCat(activeCat) ? SLOT_TO_CAT[item.slot] : activeCat)
