// 목록 머리의 입력 칸 하나 — 코디 · AI 코디 검색 · 프리셋 불러오기 · 코디 룩북 · 광장이 함께 쓴다(사용자 지시: 한 부품에서 파생). 생김새는 frame/search.module.css
// lead(기본 켬) = 칸 왼쪽 돋보기. 프리셋 불러오기는 돋보기 없이 글이 왼쪽 끝부터 시작한다.
// go 를 주면 칸 오른쪽 안에 채운 정사각 버튼(위 · 아래 · 오른쪽 띄움이 같다) — 아이콘 · 이름은 칸마다 다르다(goIcon · goLabel).
// 입력칸은 부르는 쪽이 만들고 searchInputClass 로 생김새를 받는다(값 · 키 처리가 칸마다 다르다). children 뒤에 붙는 것(찾기 창 등)도 같은 칸 안에 둔다
import clsx from 'clsx'
import { IconSearch } from '../ui/Icons'
import styles from './search.module.css'

export const searchInputClass = (mobile: boolean) => clsx('pb-input', mobile ? styles.inputM : styles.input)

export default function SearchBox({ mobile, narrow, plaza, lead = true, go, goIcon, goLabel = '검색', goTitle, busy, className, children }: {
  mobile: boolean; narrow?: boolean; plaza?: boolean; lead?: boolean
  go?: () => void; goIcon?: React.ReactNode; goLabel?: string; goTitle?: string; busy?: boolean
  className?: string; children: React.ReactNode
}) {
  return (
    <div className={clsx(mobile ? styles.wrapM : clsx(styles.wrap, narrow && styles.wrapNarrow), plaza && styles.plaza, !lead && styles.noLead, go && styles.hasGo, className)}>
      {lead && <IconSearch className={mobile ? styles.iconM : styles.icon} />}
      {children}
      {go && (
        <button type="button" onClick={go} disabled={busy} title={goTitle ?? goLabel} aria-label={goLabel} aria-busy={busy || undefined}
          className={clsx('pb-solid', styles.go, mobile && styles.goM, busy && styles.busy)}>{goIcon ?? <IconSearch size={14} bold />}</button>
      )}
    </div>
  )
}
