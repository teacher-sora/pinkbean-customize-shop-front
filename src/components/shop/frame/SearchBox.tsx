// 목록 머리의 검색 칸 하나(돋보기 + 입력) — 코디 · AI 검색 · 코디 룩북 · 광장이 함께 쓴다. 생김새는 frame/search.module.css
// go 를 주면 칸 오른쪽 안에 채운 검색 버튼(프리셋 불러오기 칸의 버튼과 같은 모양) — AI 코디 검색은 엔터나 이 버튼으로만 찾는다(사용자 지시).
// 입력칸은 부르는 쪽이 만들고 searchInputClass 로 생김새를 받는다(값 · 키 처리가 칸마다 다르다). children 뒤에 붙는 것(찾기 창 등)도 같은 칸 안에 둔다
import clsx from 'clsx'
import { IconSearch } from '../ui/Icons'
import styles from './search.module.css'

export const searchInputClass = (mobile: boolean) => clsx('pb-input', mobile ? styles.inputM : styles.input)

export default function SearchBox({ mobile, narrow, plaza, go, children }: { mobile: boolean; narrow?: boolean; plaza?: boolean; go?: () => void; children: React.ReactNode }) {
  return (
    <div className={clsx(mobile ? styles.wrapM : clsx(styles.wrap, narrow && styles.wrapNarrow), plaza && styles.plaza, go && styles.hasGo)}>
      <IconSearch className={mobile ? styles.iconM : styles.icon} />
      {children}
      {go && <button type="button" onClick={go} title="검색" aria-label="검색" className={clsx('pb-solid', styles.go, mobile && styles.goM)}><IconSearch size={14} bold /></button>}
    </div>
  )
}
