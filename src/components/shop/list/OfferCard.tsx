'use client'

// 캐시샵 탭의 상품 카드(패키지 · 쿠폰 — 아이템이 아닌 상품, ShopContext cashList 의 slot 'offer' 항목). 꼴은 아이템 카드(list/ItemCard)와 같다:
// 그림 칸 = 든 아이템 그림(넷까지, 북마크 칸과 같은 BookmarkSprite), 든 것을 모르면(고르는 쿠폰 — 원본에 목록이 없다) 쇼핑백 그림.
// 오른쪽 아래 = 값(캐시 동전 + 숫자 — 코디 룩북 칩 자리 · 꼴). 누르면 든 아이템을 세트 보기와 같은 창 · 시트로 보여 입어 본다(list/SetPop).
import clsx from 'clsx'
import { useRef } from 'react'
import { labelBadgeImg, type ListItem } from '@/lib/core/data'
import { useShop } from '../ShopContext'
import { BookmarkSprite } from '../preview/PreviewParts'
import { IconTab } from '../ui/Icons'
import { hoverOpen } from './SetPop'
import { cashPriceLabel } from './ItemCard'
import styles from './list.module.css'

export default function OfferCard({ item, mobile }: { item: ListItem; mobile: boolean }) {
  const s = useShop()
  const ref = useRef<HTMLDivElement>(null)
  const t = useRef(0)
  const o = s.cashOfferOf(item.id)
  const entry = s.cashEntryOf(item.id)
  if (!o) return null
  const open = () => {
    if (s.consumeSwipeClick() || !entry) return
    if (mobile) s.openSetSheet(item); else if (ref.current) hoverOpen(item, entry, ref.current)
  }
  // PC 는 올리면 뜬다(세트 띠지와 같다 — 누를 필요가 없다)
  const enter = (e: React.PointerEvent) => { if (e.pointerType !== 'mouse' || !entry) return; window.clearTimeout(t.current); t.current = window.setTimeout(() => { if (ref.current) hoverOpen(item, entry, ref.current) }, 90) }
  const leave = () => window.clearTimeout(t.current)
  const pics = entry?.members.slice(0, 4) ?? []
  const label = cashPriceLabel(o)
  const note = o.ids === null ? '목록 정리 중' : !entry ? '' : `${entry.members.length}개`
  return (
    <div ref={ref} onClick={open} onPointerEnter={enter} onPointerLeave={leave} className="pb-cardwrap" title={[o.name, label.title, note].filter(Boolean).join(', ')}>
      <div className={clsx('pb-card', styles.card, mobile && styles.cardM, !entry && styles.offerQuiet)}>
        <div className={styles.thumb}>
          {pics.length ? (
            <div className={clsx(styles.offerPics, pics.length > 1 && styles.offerPics4)}>
              {pics.map((m) => <span key={m.id} className={styles.offerPic}><BookmarkSprite item={{ id: m.id, slot: m.slot, name: m.name, icon: m.icon || undefined } as ListItem} /></span>)}
            </div>
          ) : <span className={styles.offerIco}><IconTab id="cash" size={mobile ? 28 : 34} /></span>}
          {note && <span className={styles.offerNote}>{note}</span>}
          <span className={styles.price}><img {...labelBadgeImg('cash')} alt="" draggable={false} className={styles.priceCoin} />{label.text}</span>
        </div>
        {mobile
          ? <div className={clsx(styles.nameM, styles.nameRowM, styles.offerNameM)}><span /><span className={styles.nameRowText}>{o.name}</span><span /></div>
          : <div className={styles.name}>{o.name}</div>}
      </div>
    </div>
  )
}
