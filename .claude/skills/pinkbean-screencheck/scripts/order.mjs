// 코디 탭 목록 순서 검사 — 정렬 방식(기본순 · 인기순 · 최신순)마다 '전체' 첫 쪽과 '즐겨찾기' 순서를 실제 화면에서 읽고 규칙과 대조한다.
// 왜: 정렬을 고칠 때 기본순만 보고 올렸는데 사용자는 최신순이 저장된 화면이라 아무것도 고쳐지지 않았다(2026-12-13).
//     정렬 · 목록 순서를 고치면 올린 뒤 이 스크립트로 세 정렬을 모두 보고, 실패가 0 일 때만 운영에 올린다.
// 즐겨찾기는 이 브라우저(localStorage)에만 있어 서버에 아무것도 남기지 않는다. 익명 로그인은 막는다. 읽기만 하므로 운영에도 쓴다.
//
// front 폴더에서:
//   node .claude/skills/pinkbean-screencheck/scripts/order.mjs                                  (dev)
//   node .claude/skills/pinkbean-screencheck/scripts/order.mjs https://pinkbean-customize.com
//
// 검사하는 규칙(ARCHITECTURE '정렬'):
//   · '전체' 첫 쪽은 어느 정렬이든 헤어만이다(부위 줄 순서가 먼저 — 이름에 '헤어'가 든 것으로 가른다, 대략의 검사)
//   · '즐겨찾기'는 어느 정렬이든 최근에 등록한 것부터다(신규를 먼저 등록하고 신규가 아닌 것을 나중에 등록 → 나중 것이 앞)
import { launch } from './browser.mjs'

const args = process.argv.slice(2)
const BASE = (args.find((x) => !x.startsWith('--')) || 'https://dev.pinkbean-customize.com').replace(/\/$/, '')
const b = await launch()
let fail = 0
const cards = (page) => page.evaluate(() => [...document.querySelectorAll('button[aria-label="즐겨찾기"]')].map((btn) => {
  let el = btn.parentElement
  while (el && !el.querySelector('[class*="name"]')) el = el.parentElement
  return { name: el?.querySelector('[class*="name"]')?.textContent.trim() ?? '?', isNew: !!el?.querySelector('[aria-label="신규"]') }
}))
const tab = async (page, label) => { await page.locator('nav[aria-label="부위"] button', { hasText: label }).first().click(); await page.waitForTimeout(2500) }

for (const sort of ['base', 'popular', 'recent']) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } })
  await ctx.addInitScript((s) => {
    if (sessionStorage.getItem('pb-order-seeded')) return
    sessionStorage.setItem('pb-order-seeded', '1')
    const v = JSON.parse(localStorage.getItem('pb_ui_pref_v1') || '{}'); v.listSort = s
    localStorage.setItem('pb_ui_pref_v1', JSON.stringify(v)); localStorage.removeItem('pb_favorites_v1')
  }, sort)
  const page = await ctx.newPage()
  const c = await ctx.newCDPSession(page)
  await c.send('Network.enable')
  await c.send('Network.setBlockedURLs', { urls: ['*supabase.co/auth/*'] }) // 익명 계정을 만들지 않는다
  await page.goto(BASE)
  await page.waitForSelector('button[aria-label="즐겨찾기"]', { timeout: 30000 })
  await page.waitForTimeout(6000) // 정렬 표(지난 시즌 · 코디 수)와 전 부위 목록을 받을 시간
  await tab(page, '전체')
  const all = await cards(page)
  const notHair = all.filter((x) => !x.name.includes('헤어'))
  console.log(`\n[${sort}] 전체 첫 쪽(${all.length}): ${all.slice(0, 12).map((x) => x.name + (x.isNew ? '*' : '')).join(', ')}`)
  if (notHair.length) { fail++; console.log(`  ✗ 헤어가 아닌 카드: ${notHair.map((x) => x.name).join(', ')}`) } else console.log('  ✓ 헤어만')
  // 즐겨찾기: 신규 하나를 먼저, 신규가 아닌 것 하나를 나중에 등록
  await tab(page, '신규')
  const fresh = (await cards(page))[0]
  await page.locator('button[aria-label="즐겨찾기"]').first().click()
  await tab(page, '전체')
  const oldIdx = (await cards(page)).findIndex((x) => !x.isNew)
  const old = (await cards(page))[oldIdx]
  await page.locator('button[aria-label="즐겨찾기"]').nth(oldIdx).click()
  await tab(page, '즐겨찾기')
  const fav = (await cards(page)).map((x) => x.name)
  const want = [old.name, fresh.name]
  const ok = fav.length === 2 && fav[0] === want[0] && fav[1] === want[1]
  if (!ok) fail++
  console.log(`  ${ok ? '✓' : '✗'} 즐겨찾기: ${fav.join(', ')} (기대: ${want.join(', ')} — 최근 등록이 앞)`)
  await ctx.close()
}
await b.close()
console.log(fail ? `\n실패 ${fail}` : '\n모두 통과')
process.exit(fail ? 1 : 0)
