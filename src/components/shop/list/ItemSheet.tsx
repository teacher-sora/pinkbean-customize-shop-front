'use client'

// 모바일 아이템 카드의 이름 줄과, 그 줄을 누르면 뜨는 아이템 시트(서피스 'item').
// 왜(사용자 지시): 카드 하나에 즐겨찾기 · 북마크 · 염색 · 코디 룩북 · 세트가 작은 단추로 몰려 손가락으로 정확히 누르기 어려웠다.
// 그래서 모바일 카드에서 누르는 곳은 둘뿐이다. 그림을 누르면 입고, 아래 이름 줄 전체(높이 36)를 누르면 이 시트가 뜬다.
// 시트에는 할 일을 한 줄에 하나씩 큰 단추(높이 52)로 둔다: 염색 · 북마크 · 코디 룩북 · 세트 · 경매장 시세(새 탭). 즐겨찾기는 카드 오른쪽 위 띠지 그대로다(사용자 지시).
// 북마크는 켜고 꺼도 시트가 그대로라 상태가 바로 보인다. 염색 · 세트는 다른 시트처럼 본문이 가로로 미끄러지며 바뀌고 높이도 부드럽게 바뀌며,
// 푸터가 '이전'이 되어 이 시트로 돌아온다(부위 염색 → 염색과 같은 전환 — ShopContext openItemPart · itemBack). 코디 룩북은 시트를 닫고 목록 자리에 펼친다.
// 시트는 내용 높이만큼이라 위의 미리보기가 보인다. 한 줄 단추(ItemRow)는 PC 카드의 [더보기] 창(ItemCard CardMore)도 작은 크기(small)로 쓴다.
import clsx from 'clsx'
import type { ListItem } from '@/lib/core/data'
import { DOT_MOVER_IDS, auctionable, isDyeableSkin, openAuction } from '@/lib/shopData'
import { COMBO_SKIP, useLookCount } from '@/lib/looks'
import { useShop } from '../ShopContext'
import { IconShopBag, IconBookmark, IconCat, IconCheck, IconChevronRight, IconDot, IconDrop, IconMore, IconTab } from '../ui/Icons'
import { setEntryOf, useSetTable } from './SetPop'
import styles from './list.module.css'

// 카드 이름 줄 — 줄 전체가 단추. 왼쪽 = 세트 표시(세트일 때), 오른쪽 = 더 보기 점. 이름은 세 칸 격자의 가운데라 표시가 있어도 카드 한가운데다
export function ItemNameRow({ item, name }: { item: ListItem; name: string }) {
  const s = useShop()
  useSetTable()
  const set = !!setEntryOf(item)
  const open = (e: React.MouseEvent) => { e.stopPropagation(); if (s.consumeSwipeClick()) return; s.openItemSheet(item) }
  return (
    <button type="button" onClick={open} aria-haspopup="dialog" aria-label={name} className={clsx(styles.nameM, styles.nameRowM)}>
      <span className={styles.nameRowSet} style={set ? undefined : { visibility: 'hidden' }}><IconCat id="all" size={9} /></span>
      <span className={styles.nameRowText}>{name}</span>
      <span className={styles.nameRowMore}><IconMore size={14} /></span>
    </button>
  )
}

// 할 일 한 줄 — go = 다른 화면으로 넘어간다(오른쪽 화살표), 아니면 켜고 끄기(켜지면 분홍 + 체크). small = PC 카드 [더보기] 창의 작은 줄
type RowOpt = { on?: boolean; val?: string; go?: boolean; small?: boolean }
export function ItemRow({ icon, label, onClick, opt = {} }: { icon: React.ReactNode; label: string; onClick: (e: React.MouseEvent) => void; opt?: RowOpt }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={opt.go ? undefined : !!opt.on}
      className={clsx(styles.itemRow, opt.small && styles.itemRowS, opt.on && styles.itemRowOn)}>
      <span className={styles.itemRowIco}>{icon}</span>
      <span className={styles.itemRowLabel}>{label}</span>
      {opt.val && <span className={styles.itemRowVal}>{opt.val}</span>}
      <span className={styles.itemRowEnd}>{opt.go ? <IconChevronRight /> : <span style={opt.on ? undefined : { visibility: 'hidden' }}><IconCheck size={14} /></span>}</span>
    </button>
  )
}

export function ItemSheetBody({ item }: { item: ListItem }) {
  const s = useShop()
  useSetTable()
  const looks = useLookCount(item.id)
  const set = setEntryOf(item)
  const pinned = s.isBookmarked(item.id)
  const dyeable = item.slot === 'skin' ? isDyeableSkin(item.name) : item.dyeMode !== 'none'
  const isDot = DOT_MOVER_IDS.has(item.id)
  const row = (key: string, icon: React.ReactNode, label: string, onClick: () => void, opt: RowOpt = {}) => <ItemRow key={key} icon={icon} label={label} onClick={onClick} opt={opt} />
  return (
    <div className={clsx('pb-scroll', styles.itemSheet)}>
      {dyeable && row('dye', isDot ? <IconDot size={18} /> : <IconDrop size={18} />, isDot ? '점 위치' : '염색', () => s.openItemPart(isDot ? 'dot' : 'dye', item), { go: true })}
      {row('bm', <IconBookmark filled={pinned} />, '북마크', () => s.toggleBookmark(item), { on: pinned })}
      {looks > 0 && !COMBO_SKIP.has(item.slot) && row('combo', <IconTab id="codi" size={18} />, '코디 룩북', () => { s.closeSurface(); s.openCombo(item) }, { go: true, val: `${looks.toLocaleString()}벌` })}
      {set && row('set', <IconCat id="all" size={15} />, '세트', () => s.openItemPart('set', item), { go: true, val: `${set.members.length}개` })}
      {auctionable(item) && row('auc', <IconShopBag size={18} />, '경매장 시세', () => openAuction(item.name!), { go: true })}
    </div>
  )
}
