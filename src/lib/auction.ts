// 경매장 시세 — 넥슨 웹 경매장의 이름 검색을 새 탭으로 연다(사용자 지시. 경매장은 로그인이 필요하고 다른 사이트 안에 넣을 수 없다).
// 검색어는 아이템 이름이고, 경매장에 아이템 대신 그것을 받는 물건만 오가는 것은 검색어 표(parser scripts/auction-build.py → CDN catalog/auction.json)의 이름이다
//   — 낱개 교환권(지옥의 후부키 코트 → 교환권), 세트 교환권으로만 얻는 것(시로코의 헤어핀 → 시로코 세트 교환권), 헤어 · 성형(쿠폰).
// 헤어 · 성형은 표에 쿠폰이 있을 때만 단추가 있다(경매장에 올릴 수 있는 쿠폰이 없으면 찾을 것이 없다). 피부는 없다.
// 표는 목록이 뜬 뒤 한가할 때 한 번 받는다(59KB, gzip 6KB) — 받으면 헤어 · 성형 카드의 단추가 붙는다.
import { useSyncExternalStore } from 'react'
import { loadAuctionWords } from '@/lib/core/data'

let words: Record<string, string> | null = null, asked = false
const subs = new Set<() => void>()
const ask = () => {
  if (asked) return
  asked = true
  void loadAuctionWords().then((w) => { words = w; subs.forEach((g) => g()) })
}
const sub = (f: () => void) => {
  subs.add(f)
  if (!asked) { if ('requestIdleCallback' in window) requestIdleCallback(ask, { timeout: 2500 }); else setTimeout(ask, 300) }
  return () => { subs.delete(f) }
}
// 단추를 그리는 곳이 부른다 — 표를 받으면 다시 그린다
export const useAuctionWords = () => useSyncExternalStore(sub, () => words, () => null)

type It = { id: string; slot: string; name?: string }
const BEAUTY = new Set(['hair', 'face'])
export const auctionable = (it: It) => it.slot !== 'skin' && (BEAUTY.has(it.slot) ? !!words?.[it.id] : !!it.name)

const auctionUrl = (kw: string) => {
  // 넥슨 로그인을 거쳐 연다. 경매장은 로그인이 없으면 돌아갈 곳을 도메인만 넘겨 검색이 사라진다(로그인 뒤 다시 눌러야 했다 — 사용자 지적).
  // 로그인 페이지에 검색 주소 전체를 돌아갈 곳으로 준다. 검색어는 두 번 감싼다 — 한 번이면 로그인 페이지가 주소를 풀며 한글에서 오류(113903)를 낸다.
  const auc = `https://auction.maplestory.nexon.com/buy?searchTab=condition&keyword=${encodeURIComponent(encodeURIComponent(kw))}&isExactMatch=false&page=1&limit=20&sortType=PRICE_PER_ITEM_ASC&itemCategory=ALL_CATEGORIES`
  return `https://signin.nexon.com/signin?use_game_token=false&locale=ko-KR&krpc_member_access_code=1&redirect_uri=${encodeURIComponent(auc)}`
}
// (남)/(여)까지가 경매장의 아이템 이름이다(사용자 지시)
const wordOf = (it: It, w: Record<string, string>) => (w[it.id] ?? it.name ?? '').trim()
export const openAuction = (it: It) => {
  if (words) { window.open(auctionUrl(wordOf(it, words)), '_blank', 'noopener'); return }
  // 표를 받기 전에 누르면 빈 탭을 먼저 열고(누름 안에서 열어야 팝업이 막히지 않는다) 받은 뒤 그 탭을 보낸다
  const tab = window.open('', '_blank')
  ask()
  void loadAuctionWords().then((w) => {
    if (!tab) return
    tab.opener = null
    tab.location.href = auctionUrl(wordOf(it, w))
  })
}
