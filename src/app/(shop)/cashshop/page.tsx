// '캐시샵' 탭의 주소(dev 에만 — 운영은 없는 주소). 본문은 (shop)/layout.tsx 가 그리고, 어느 탭을 열지는 주소에서 읽는다(lib/tabRoute).
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { DEV_SITE } from '@/lib/catalog'

export const metadata: Metadata = { title: '캐시샵' }

export default function Page() {
  if (!DEV_SITE) notFound()
  return null
}
