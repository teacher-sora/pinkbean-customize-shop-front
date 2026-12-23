'use client'

/*
 * 단일 서피스 — 연출 설정 · 북마크 · 염색 · 점 위치가 모두 이 컴포넌트 하나를 공유한다.
 *  - PC(절반·태블릿): 중앙 다이얼로그 min(900px, 앱 영역−40px) × min(620px, 86svh)
 *  - 모바일: 하단 시트 85%. 패널·마스크 어디를 잡아도(버튼 포함) 아래로 끌어 닫힘(70px), 핸들은 56px.
 *    제외 = 글자 입력·슬라이더·점 위치 캔버스. 안쪽 스크롤이 맨 위가 아니면 먼저 스크롤한다. 손 뗀 최종 위치로만 판정.
 *    ⚠️ 포인터 이벤트는 브라우저가 세로 팬을 가져가며 pointercancel 로 끊겨(핸들만 동작하던 버그), 비수동(passive:false)
 *    touchmove 에서 "아래로·스크롤 맨 위"일 때만 preventDefault 로 제스처를 가져온다. 드래그 중 이동은 DOM 직접 갱신.
 *    단추에서 시작해 24px 안에서 뗀 끌기는 그 단추의 누름이다(가져간 제스처라 브라우저가 click 을 만들지 않는다 — 닫기가 가끔 무시됐다).
 *  - 마스크는 누름(pointerdown)·뗌(pointerup)이 둘 다 마스크일 때만 닫힘. click 으로 판정하면 마스크에서 눌러 패널에서
 *    떼도 click 대상이 공통 조상(마스크)이 되어 닫히므로 쓰지 않는다. 8px 넘게 움직였거나 드래그 직후 400ms 는 무시.
 *  - 등장은 마운트 후 한 프레임 뒤, 닫힘은 대칭 곡선 후 320ms 뒤 언마운트(ShopContext).
 *  - PC 등장·퇴장은 translateY + opacity 만(scale 금지 — 내용까지 확대돼 미리보기 캔버스가 움찔한다).
 *  - 부위 염색 ↔ 염색/점 위치 전환은 패널을 유지한 채 **본문만** 가로 슬라이드(본문 래퍼만 kind·item 키로 리마운트).
 *  - 닉네임으로 불러온 코디 고르기(look)도 이 틀이다.
 *  - 모든 종류에 공용 푸터(닫기)가 있다. 부위 염색을 거쳐 들어온 염색/점 위치만 '이전'.
 */

import { lockBody } from '@/lib/bodyLock'
import clsx from 'clsx'
import dynamic from 'next/dynamic'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useShop, type Surface as SurfaceState } from '../ShopContext'
import { BookmarkSheetBody, PvSheetBody } from '../preview/PreviewParts'
import { BM_SHEET_H, SHEET_EASE } from './sheetMotion'
import { glideTo, place, release } from './glide'
import PartPickBody from './PartPickBody'
import StageBgBody from './StageBgBody'
import ChatEmoPicker from '../preview/ChatEmoPicker'
import PlazaDetailBody from '../plaza/PlazaDetailBody'
import PlazaTakeBody from '../plaza/PlazaTakeBody'
import NoticeBody from '../plaza/NoticeBody'
import LookPickBody from '../preset/LookPickBody'
import MoveBody from '../preset/MoveBody'
import MoveIoBody from '../preset/MoveIo'
import { SetSheetBody, sheetEntryOf } from '../list/SetPop'
import { ItemSheetBody } from '../list/ItemSheet'
import { plazaWhen } from '@/lib/plaza'
import { IconClose } from '../ui/Icons'
import { useMaskClose } from '../ui/useMaskClose'
import DotSurfaceBody from './DotSurfaceBody'
import DyeSurfaceBody from './DyeSurfaceBody'
import styles from './surface.module.css'
import { NEXON_CREDIT } from '@/lib/nexonLook'
import { viewW } from '@/lib/viewport'

// 코디 프로필(공유 카드) 창은 누를 때만 받는다 — 카드 그리기 · 디자인이 첫 화면 코드에 들어가지 않게
const ProfileCardBody = dynamic(() => import('./ProfileCardBody'), { ssr: false, loading: () => <div className={styles.partBody} /> })

export default function Surface() {
  const s = useShop()
  const sf = s.surface
  if (!sf) return null
  return <SurfaceView sf={sf} />
}

// 앱 영역(프레임) 폭 — 다이얼로그 폭 기준(뷰포트가 아니라 앱 영역).
function useFrameWidth(bp: string) {
  const [vw, setVw] = useState(0)
  useEffect(() => {
    const m = () => setVw(viewW())
    m()
    window.addEventListener('resize', m)
    return () => window.removeEventListener('resize', m)
  }, [])
  return bp === 'half' ? Math.min(vw, 860) : bp === 'tablet' ? Math.min(vw, 1024) : Math.min(vw, 1440)
}

function SurfaceView({ sf }: { sf: SurfaceState }) {
  const s = useShop()
  const mobile = s.bp === 'mobile'
  const [entered, setEntered] = useState(false)
  const dragRef = useRef({ draggedAt: 0 })
  const overlayRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const frameW = useFrameWidth(s.bp)
  const hidden = s.surfaceClosing || !entered
  // 모바일 시트 높이: 연출 설정 = 내용 높이(최대 85%), 북마크 = 명시값 376↔624(VS 확장 — 전환은 sheetMotion FLIP), 그 외 85%.
  // 어느 시트든 뷰포트가 줄면(내비게이션 바 등) max-height 85% 로 줄고 본문이 스크롤된다.
  // 모바일: 시트 종류가 바뀌면(아이템 시트 ↔ 염색 · 세트, 받기 → 받은 프리셋 등) 높이도 부드럽게 바뀐다(사용자 지시).
  // 연출 설정 시트와 같은 FLIP — 높이 전환이 아니라, 높이는 한 번에 바꾸고 보이는 움직임은 패널 · 푸터의 translateY 로만(pinkbean-design).
  //  · 늘 때 = 새 높이로 바뀐 뒤 직전 자리로 되돌려 놓고 0 으로 미끄러진다. 푸터는 반대로 붙들어 늘 화면 아래에 보인다.
  //  · 줄 때 = 직전 높이를 붙든 채 먼저 내려가고(먼저 줄이면 아래가 비어 보인다), 다 내려간 자리에서 높이를 푼다. 푸터는 그동안 화면 아래에 붙들어 둔다.
  const lastH = useRef(0)
  const flipT = useRef<ReturnType<typeof setTimeout> | null>(null)
  const settle = (panel: HTMLElement, foot: HTMLElement | null) => {
    flipT.current = null
    if (foot) { release([foot]); foot.style.marginTop = '' }
    panel.style.transition = 'none'
    panel.style.height = ''
    panel.style.transform = 'translateY(0px)'
    panel.getBoundingClientRect()
    panel.style.transition = SHEET_EASE
    lastH.current = panel.offsetHeight
  }
  useLayoutEffect(() => {
    const panel = panelRef.current
    if (!mobile || !panel) return
    const h = panel.offsetHeight, from = lastH.current
    lastH.current = h
    if (!from || from === h) return
    const foot = panel.querySelector<HTMLElement>('[data-sheet-foot]')
    if (flipT.current) clearTimeout(flipT.current)
    const d = h - from
    if (d > 0) {
      place(foot ? [[panel, d], [foot, -d]] : [[panel, d]])
      const ms = glideTo(foot ? [[panel, 0], [foot, 0]] : [[panel, 0]])
      flipT.current = setTimeout(() => settle(panel, foot), ms + 20)
    } else {
      // 붙든 높이 안에서 푸터는 맨 아래에 두고(margin-top auto) 패널과 반대로 움직여 늘 화면 아래에 보이게 한다
      panel.style.height = `${from}px`
      if (foot) foot.style.marginTop = 'auto'
      const ms = glideTo(foot ? [[panel, -d], [foot, d]] : [[panel, -d]])
      flipT.current = setTimeout(() => settle(panel, foot), ms)
    }
  }, [sf.kind, sf.item?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  // 종류가 그대로인 채 내용으로 높이가 바뀌면(세트 표를 받은 뒤 줄이 생기는 등) 다음 비교의 출발점만 고친다
  useEffect(() => {
    const panel = panelRef.current
    if (!mobile || !panel || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => { if (!flipT.current) lastH.current = panel.offsetHeight })
    ro.observe(panel)
    return () => { ro.disconnect(); if (flipT.current) clearTimeout(flipT.current) }
  }, [mobile])
  const tall = sf.kind !== 'pv' && sf.kind !== 'bm' && sf.kind !== 'bg' && sf.kind !== 'emo' && sf.kind !== 'set' && sf.kind !== 'moveio' && sf.kind !== 'item'   // 배경 · 이모티콘 고르기는 내용 높이만큼만 — 고르는 동안 미리보기가 보여야 한다(이동 창 · 아이템 시트도 내용만큼)
  const bmH = sf.kind === 'bm' ? BM_SHEET_H : null

  // 등장 전환이 보이도록 마운트 후 한 프레임 뒤 위치를 바꾼다.
  useEffect(() => {
    let r2 = 0
    const r1 = requestAnimationFrame(() => { r2 = requestAnimationFrame(() => setEntered(true)) })
    return () => { cancelAnimationFrame(r1); cancelAnimationFrame(r2) }
  }, [])
  // Esc 닫기(드롭다운·점 위치 편집기는 캡처 단계에서 먼저 처리한다).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') s.closeSurface() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  // 모바일은 문서 스크롤이 열려 있어, 시트가 떠 있는 동안 뒤 페이지를 **제자리에 고정**한다.
  // overflow:hidden 만으로는 부족하다: 가상 키보드가 뜨면서 입력칸을 보이게 하려는
  // 브라우저의 스크롤은 막지 못해, 키보드가 닫힌 뒤 뒤 페이지가 엉뚱한 위치(빈 공간)에 남고 터치 위치도 어긋난다.
  // body 를 현재 스크롤 위치 그대로 position:fixed 로 세워 두면 문서가 움직일 수 없고, 닫을 때 그 위치로 되돌린다(lib/bodyLock).
  // 터치 기기(태블릿 포함)는 모두 문서 스크롤이 열려 있어(globals.css pointer:coarse) 같은 잠금이 필요하다.
  useEffect(() => {
    if (!mobile && !window.matchMedia('(pointer: coarse)').matches) return
    return lockBody() // lib/bodyLock — 아이폰 키패드도 같은 잠금을 쓴다
  }, [mobile])

  // 모바일 끌어내리기(터치 — 마우스 에뮬레이션은 넣지 않는다).
  const EASE = SHEET_EASE
  useEffect(() => {
    const layer = overlayRef.current
    if (!mobile || !layer) return
    let st: { x: number; y: number; baseY: number; lastY: number; mode: 'y' | 'skip' | null; threshold: number; scroller: HTMLElement | null; dist: number; btn: HTMLElement | null } | null = null
    // 단추를 누르다 손가락이 아래로 밀려 끌기로 바뀌면 브라우저가 click 을 만들지 않아 누름이 사라졌다(닫기가 가끔 무시된다 — 사용자 지적,
    // 실측: 12px 넘게 밀리면 click 이 없다). 단추에서 시작해 TAP_MAX 안에서 뗀 끌기는 누름으로 보고 그 단추를 한 번 누른다.
    // 브라우저 click 이 뒤늦게 오면(조금만 밀린 경우) 버려 두 번 눌리지 않게 한다(tapUntil 동안 isTrusted click 을 버린다).
    const TAP_MAX = 24
    let tapUntil = 0
    // 시작점에서 패널까지 올라가며 실제로 세로 스크롤 가능한 조상을 찾는다.
    const scrollerOf = (el: HTMLElement | null) => {
      for (let n = el; n && n !== layer; n = n.parentElement) {
        if (n.scrollHeight - n.clientHeight > 1) { const oy = getComputedStyle(n).overflowY; if (oy === 'auto' || oy === 'scroll') return n }
      }
      return null
    }
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) { st = null; return }
      const t = e.target as HTMLElement
      if (t.closest?.('input, textarea, select, .pb-slider, .pb-range, .pb-ddmenu, [data-no-sheet-drag]')) { st = null; return }
      const onHandle = !!t.closest?.('[data-sheet-handle]')
      const p = e.touches[0]
      const btn = t.closest?.('button, [role=button], a') as HTMLElement | null
      st = { x: p.clientX, y: p.clientY, baseY: p.clientY, lastY: p.clientY, mode: null, threshold: onHandle ? 56 : 70, scroller: onHandle ? null : scrollerOf(t), dist: 0, btn: btn && layer.contains(btn) ? btn : null }
    }
    const onMove = (e: TouchEvent) => {
      if (!st || st.mode === 'skip') return
      const p = e.touches[0]
      const dy = p.clientY - st.y, dx = p.clientX - st.x
      if (!st.mode) {
        if (Math.abs(dy) < 8 && Math.abs(dx) < 8) return
        // 세로·아래 방향이고 안쪽 스크롤이 맨 위일 때만 시트 드래그. 그 외(가로·위로·스크롤 중)는 기본 동작.
        st.mode = Math.abs(dy) > Math.abs(dx) && dy > 0 && (!st.scroller || st.scroller.scrollTop <= 0) ? 'y' : 'skip'
        if (st.mode === 'skip') return
        st.baseY = p.clientY // 판정 거리만큼 튀지 않게
      }
      if (e.cancelable) e.preventDefault()
      st.lastY = p.clientY
      st.dist = Math.max(0, p.clientY - st.baseY)
      const el = panelRef.current
      if (el) { el.style.transition = 'transform 0s'; el.style.transform = `translateY(${st.dist}px)` }
    }
    const onEnd = () => {
      if (!st) return
      const { mode, dist, threshold, btn, y, lastY } = st
      st = null
      if (mode !== 'y') return
      const el = panelRef.current
      if (el) el.style.transition = EASE
      if (btn && lastY - y < TAP_MAX) {
        if (el) el.style.transform = 'translateY(0px)'
        tapUntil = Date.now() + 400
        btn.click()
        return
      }
      dragRef.current.draggedAt = Date.now()
      if (dist > threshold) s.closeSurface() // 닫힘은 React 가 translateY(100%)로
      else if (el) el.style.transform = 'translateY(0px)'
    }
    // 드래그 직후의 클릭(버튼 위에서 시작한 경우 등)은 무시.
    const onClickCapture = (e: MouseEvent) => {
      if (e.isTrusted && Date.now() < tapUntil) { tapUntil = 0; e.stopPropagation(); e.preventDefault(); return }
      if (dragRef.current.draggedAt && Date.now() - dragRef.current.draggedAt < 400) { e.stopPropagation(); e.preventDefault() }
    }
    layer.addEventListener('touchstart', onStart, { passive: true })
    layer.addEventListener('touchmove', onMove, { passive: false })
    layer.addEventListener('touchend', onEnd)
    layer.addEventListener('touchcancel', onEnd)
    layer.addEventListener('click', onClickCapture, true)
    return () => {
      layer.removeEventListener('touchstart', onStart)
      layer.removeEventListener('touchmove', onMove)
      layer.removeEventListener('touchend', onEnd)
      layer.removeEventListener('touchcancel', onEnd)
      layer.removeEventListener('click', onClickCapture, true)
    }
  }, [mobile])

  // 드래그 직후 400ms 는 마스크 닫기 무시(끌다 놓은 손이 마스크 위였던 경우).
  const mask = useMaskClose(() => s.closeSurface(), () => {
    const recent = !!dragRef.current.draggedAt && Date.now() - dragRef.current.draggedAt < 400
    if (recent) dragRef.current.draggedAt = 0
    return recent
  })

  const k = sf.kind
  const setE = k === 'set' && sf.item ? sheetEntryOf(s, sf.item) : null
  const title = k === 'card' ? '코디 프로필' : k === 'moveio' ? '프리셋 이동' : k === 'move' ? '받은 프리셋' : k === 'set' ? (setE?.name ?? '세트') : k === 'pv' ? '연출 설정' : k === 'bm' ? '북마크' : k === 'part' ? '부위 염색' : k === 'bg' ? '미리보기 배경' : k === 'emo' ? '이모티콘'
    : k === 'plaza' ? (sf.post?.name || '코디') : k === 'ptake' ? (sf.combo ? '코디 룩북' : '공유받은 코디') : k === 'notice' ? '도움 및 건의함' : k === 'look' ? (sf.look?.nick ?? '') : (sf.item?.name || sf.item?.id || '')
  const sub = k === 'set' ? (setE ? `${setE.members.length}개` : '') : k === 'move' ? `${sf.move?.length ?? 0}개` : k === 'pv' ? '미리보기 연출' : k === 'bm' || k === 'part' || k === 'bg' || k === 'emo' || k === 'card' || k === 'moveio' || k === 'item' ? '' : k === 'notice' || k === 'look' ? NEXON_CREDIT // 출처 표기(lib/nexonLook) — 넥슨 데이터를 보여 주는 창(닉네임으로 불러온 코디)과 앱 어디서나 닿는 자리
    : k === 'plaza' ? (sf.post ? plazaWhen(sf.post.createdAt) : '') : k === 'ptake' ? '어느 프리셋에 저장할까요?'
        : k === 'dot' ? '점 위치 / 염색' : (sf.item && s.isMixSlot(sf.item.slot) ? '염색 / 발색' : '염색')

  // 패널 폭(앱 영역 기준)·등장/닫힘 위치는 즉시 반영 값이라 인라인(드래그 중 오프셋은 위 터치 핸들러가 DOM 직접).
  // PC 패널 크기는 **모든 종류가 같다**. 프리셋 옮기기 창만 600 × 400(코드와 아이디만 있는 창이라 — 사용자 허락)
  const panelStyle: React.CSSProperties = mobile
    ? { transform: `translateY(${hidden ? '100%' : '0px'})`, transition: EASE, ...(bmH ? { height: bmH } : {}) }
    : k === 'moveio' ? { width: `min(600px, ${Math.max(320, frameW - 40)}px)`, height: 'min(400px, 86svh)' }
    : { width: `min(900px, ${Math.max(320, frameW - 40)}px)`, height: 'min(620px, 86svh)' }
  // 본문 가로 슬라이드(부위 염색 전환) — 즉시 값이라 인라인.
  const slideStyle: React.CSSProperties = { transform: `translateX(${s.partSlide}px)`, opacity: s.partSlide ? 0 : 1 }

  return (
    <div data-pb-layer className={styles.layer}>
      <div
        ref={overlayRef}
        className={clsx(styles.overlay, mobile && styles.overlayM, hidden && styles.overlayHidden)}
        {...mask}>
        <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}
          ref={panelRef}
          onPointerDown={(e) => e.stopPropagation()}
          className={clsx(mobile ? styles.panelM : styles.panel, mobile && tall && styles.panelMTall, !mobile && hidden && styles.panelHidden)}
          style={panelStyle}>
          {mobile && (
            <div title="아래로 끌어 닫기" data-sheet-handle className={styles.handle}>
              <span className={styles.handleBar} />
            </div>
          )}
          <div className={styles.head}>
            <div className={styles.headL}>
              <span className={styles.title}>{title}</span>
              {sub && <span className={styles.sub}>{sub}</span>}
            </div>
            <button type="button" onClick={s.closeSurface} title="닫기 (Esc)" aria-label="닫기" className={clsx('pb-icon', styles.close)}><IconClose size={15} /></button>
          </div>
          <div key={`${k}:${sf.item?.id ?? ''}`} className={styles.slide} style={slideStyle}>
            {/* 연출 설정은 자체 푸터를 쓴다 — 고르기 화면에서는 '이전'이 되어야 해서. */}
            {k === 'pv' && <PvSheetBody />}
            {k === 'bm' && <><BookmarkSheetBody /><SurfaceFooter /></>}
            {k === 'part' && <><PartPickBody mobile={mobile} /><SurfaceFooter /></>}
            {k === 'bg' && <><StageBgBody /><SurfaceFooter /></>}
            {/* 채팅 이모티콘(모바일) — 고르면 보내고 닫는다 */}
            {k === 'emo' && <><ChatEmoPicker mobile onPick={(emo) => { s.sendChat({ text: '', emo }); s.closeSurface() }} /><SurfaceFooter /></>}
            {/* 광장 상세의 푸터는 '닫기'만 — 하트·링크 복사·가져오기는 본문 액션 줄에 모았다. */}
            {k === 'plaza' && sf.post && <><PlazaDetailBody post={sf.post} mobile={mobile} /><SurfaceFooter /></>}
            {/* 공유받은 코디 — 광장 상세를 거쳐 왔으면(post 있음) '이전'으로 상세로 되돌아가고, 링크·코드로 받은 경우는 '닫기'. */}
            {k === 'ptake' && sf.take && <><PlazaTakeBody snap={sf.take} mobile={mobile} title={sf.combo ? '코디 룩북' : undefined} /><SurfaceFooter onBack={sf.post ? s.plazaTakeBack : undefined} /></>}
            {/* 닉네임으로 불러온 코디 — 카드를 누르면 그 한 벌을 지금 프리셋에 넣고 닫는다 */}
            {k === 'look' && sf.look && <><LookPickBody nick={sf.look.nick} options={sf.look.options} mobile={mobile} /><SurfaceFooter /></>}
            {/* 옮겨 온 프리셋 고르기 — 발의 단추가 [덮어쓰기] 또는 [추가 N](본문이 그린다) */}
            {k === 'move' && sf.move && <MoveBody items={sf.move} mobile={mobile} />}
            {/* 프리셋 옮기기(보내기 · 받기) — 받기로 찾으면 위 '옮긴 프리셋'으로 바뀐다 */}
            {k === 'moveio' && <><MoveIoBody mobile={mobile} /><SurfaceFooter /></>}
            {/* 세트 보기(모바일) — 칸을 누르면 입고 벗는다. 내용 높이만큼이라 미리보기가 보인다 */}
            {k === 'set' && sf.item && <><SetSheetBody item={sf.item} /><SurfaceFooter /></>}
            {/* 아이템 시트(모바일 카드 이름 줄) — 할 일을 한 줄에 하나씩 큰 단추로 */}
            {k === 'item' && sf.item && <><ItemSheetBody item={sf.item} /><SurfaceFooter /></>}
            {k === 'notice' && <NoticeBody mobile={mobile} />}   {/* 푸터는 본문이 그린다(상세에서 '이전') */}
            {k === 'card' && <ProfileCardBody mobile={mobile} />}   {/* 푸터(닫기 · 저장)는 본문이 그린다 */}
            {k === 'dye' && sf.item && <DyeSurfaceBody item={sf.item} mobile={mobile} init={sf.dyeInit} />}
            {k === 'dot' && sf.item && <DotSurfaceBody item={sf.item} mobile={mobile} />}
          </div>
        </div>
      </div>
    </div>
  )
}

// 공용 푸터. 적용은 염색·점 위치만. 부위 염색을 거쳐 들어온 염색·점 위치는 '이전'(부위 고르기로 슬라이드 복귀), 그 외는 '닫기'(즉시 종료).
// 모바일은 얇고 긴 34px(버튼 하나면 전체 폭, 닫기+적용이면 반씩).
// applyLabel: 글자가 바뀌는 단추(옮긴 프리셋의 [추가 N])는 나올 수 있는 글자를 겹친 부품을 넘겨 폭을 고정한다.
// onBack: 본문 안에서 화면만 바뀐 경우(염색표 보기 등) 그 화면이 직접 넘겨주는 '이전'. 서피스 종류를 바꾸지 않는다.
// closeToo: '이전'이 닫기 자리를 차지하지 않고 닫기 왼쪽에 따로 선다(도움 및 건의함의 상세 — 바로 닫고 싶을 수도 있다).
export function SurfaceFooter({ onApply, applyLabel = '적용', onBack, closeToo }: { onApply?: () => void; applyLabel?: React.ReactNode; onBack?: () => void; closeToo?: boolean }) {
  const s = useShop()
  const mobile = s.bp === 'mobile'
  const sf = s.surface
  // '이전' = 부위 염색을 거쳐 들어온 염색·점 위치, 그리고 광장 상세를 거쳐 들어온 프리셋 칸 고르기.
  const back = !!onBack || (!!sf?.fromPart && (sf.kind === 'dye' || sf.kind === 'dot')) || !!sf?.fromItem
  const goBack = onBack ?? (sf?.fromItem ? s.itemBack : s.partBack)
  return (
    <div data-sheet-foot className={mobile ? styles.footM : styles.foot}>
      {closeToo && back && <button type="button" onClick={goBack} className={clsx(mobile ? 'pb-soft' : 'pb-ghost', mobile ? styles.btnCloseM : styles.btnClose)}>이전</button>}
      <button type="button" onClick={back && !closeToo ? goBack : s.closeSurface} className={clsx(mobile ? 'pb-soft' : 'pb-ghost', mobile ? styles.btnCloseM : styles.btnClose)}>{back && !closeToo ? '이전' : '닫기'}</button>
      {onApply && <button type="button" onClick={onApply} className={clsx('pb-solid', mobile ? styles.btnApplyM : styles.btnApply)}>{applyLabel}</button>}
    </div>
  )
}
