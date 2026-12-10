// 망 요청 재기 — 같은 주소를 망으로 두 번 이상 받은 것, 종류별 요청 수 · 바이트, 콘솔 오류, (선택) 한 주소 무리의 시간 순서.
// HTTP 캐시를 켠 채로 잰다: page.route 를 쓰면 playwright 가 HTTP 캐시를 끄므로 '다시 받는다'는 거짓 결과가 나온다.
// 그래서 익명 로그인 막기도 CDP Network.setBlockedURLs 로 한다. 읽기만 하므로 운영에도 쓸 수 있다.
//
// front 폴더에서:
//   node .claude/skills/pinkbean-screencheck/scripts/net.mjs                       (dev, 첫 화면, 모바일 + PC)
//   node .claude/skills/pinkbean-screencheck/scripts/net.mjs https://pinkbean-customize.com --path=lookbook/01007122
//   node .claude/skills/pinkbean-screencheck/scripts/net.mjs --only=pc --tabs=프리셋,광장,코디 --wait=10000
//   node .claude/skills/pinkbean-screencheck/scripts/net.mjs --only=mobile --watch='/api/plaza|plaza_posts' --wait=22000
//
// 결과 읽기:
//   - '망'은 디스크 · 메모리 캐시에서 읽지 않은 요청이다. DevTools 에 다시 찍혀도 '(disk cache)' 면 받은 바이트 0 — 낭비가 아니다.
//   - 중복에 '뒤 확인'이 붙은 것은 stale-while-revalidate 의 뒤 확인이다(캐시로 바로 그리고 브라우저가 뒤에서 한 번 새 판을 묻는다).
//     meta 처럼 max-age 가 짧은 파일은 시간이 지나면 정한 대로 생긴다 — 낭비로 세지 않는다.
//   - 중복이 진짜인지는 '출처'(호출 스택 첫 함수)와 시각으로 가른다. 같은 순간에 두 출처면 로더가 둘이다(하나로 합친다).
import { devices, launch } from './browser.mjs'

const args = process.argv.slice(2)
const opt = (k, d) => { const a = args.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d }
const BASE = (args.find((x) => !x.startsWith('--')) || 'https://dev.pinkbean-customize.com').replace(/\/$/, '')
const PATH = opt('path', '')
const ONLY = opt('only', '')
const TABS = opt('tabs', '').split(',').filter(Boolean)
const WAIT = Number(opt('wait', '10000'))
const WATCH = opt('watch', '') ? new RegExp(opt('watch')) : null

const b = await launch()
for (const m of ['mobile', 'pc']) {
  if (ONLY && ONLY !== m) continue
  const ctx = await b.newContext(m === 'mobile'
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: devices['Pixel 7'].userAgent }
    : { viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  const c = await ctx.newCDPSession(page)
  await c.send('Network.enable')
  await c.send('Network.setBlockedURLs', { urls: ['*supabase.co/auth/*'] }) // 익명 계정을 만들지 않는다
  const errs = []
  page.on('console', (x) => { if (x.type() === 'error') errs.push(x.text().slice(0, 160)) })
  page.on('pageerror', (e) => errs.push(String(e).slice(0, 160)))
  let t0 = 0, phase = '열기'
  const reqs = new Map()
  c.on('Network.requestWillBeSent', (e) => {
    if (!t0) t0 = e.timestamp
    const f = e.initiator?.stack?.callFrames?.[0]
    reqs.set(e.requestId, { url: e.request.url, method: e.request.method, type: e.type, net: true, bytes: 0, phase, t: Math.round((e.timestamp - t0) * 1000), from: f ? `${f.functionName || '?'}@${f.url.split('/').pop().split('?')[0]}` : e.initiator?.type })
  })
  c.on('Network.requestServedFromCache', (e) => { const r = reqs.get(e.requestId); if (r) r.net = false })
  c.on('Network.responseReceived', (e) => { const r = reqs.get(e.requestId); if (r && (e.response.fromDiskCache || e.response.fromPrefetchCache)) r.net = false })
  c.on('Network.loadingFinished', (e) => { const r = reqs.get(e.requestId); if (r) r.bytes = e.encodedDataLength })

  await page.goto(`${BASE}/${PATH}`, { waitUntil: 'load' })
  await page.waitForTimeout(WAIT)
  for (const tab of TABS) {
    phase = tab
    await page.locator(`button[aria-label="${tab}"], button[title="${tab}"]`).filter({ visible: true }).first().click().catch(() => {})
    await page.waitForTimeout(4000)
  }

  const short = (u) => u.replace(/^https?:\/\/[^/]+/, '')
  const all = [...reqs.values()].filter((r) => r.net && r.method === 'GET')
  const by = new Map()
  for (const r of all) { const k = short(r.url); const a = by.get(k) || []; a.push(r); by.set(k, a) }
  const dup = [...by.entries()].filter(([k, a]) => a.length > 1 && !/analytics|vitals|_vercel|plaza_posts/.test(k))
  const real = dup.filter(([, a]) => a.some((r, i) => i > 0 && r.type !== 'Other'))
  console.log(`[${m}] ${BASE}/${PATH} | 망 요청 ${all.length} | ${Math.round(all.reduce((s, r) => s + r.bytes, 0) / 1024)}KB | 같은 주소 망 두 번 이상 ${dup.length}(뒤 확인 빼면 ${real.length}) | 콘솔 오류 ${errs.length}`)
  for (const [k, a] of dup.slice(0, 8)) {
    const tail = a.slice(1).every((r) => r.type === 'Other') ? ' 뒤 확인' : ''
    console.log(`    ${a.length}번 ${Math.round(a.reduce((s, r) => s + r.bytes, 0) / 1024)}KB${tail} ${k.slice(0, 80)}`)
    for (const r of a) console.log(`        ${r.phase} ${r.t}ms ${r.type} ${r.from}`)
  }
  const kind = {}
  for (const r of all) { const u = short(r.url); const k = u.startsWith('/sprites/') ? '그림' : u.startsWith('/meta/') ? '아이템 정보' : u.startsWith('/effects/') ? '이펙트' : u.includes('list.json') || u.includes('/slots/') ? '목록' : u.startsWith('/_next/') ? '앱 코드' : '기타'; kind[k] = (kind[k] || 0) + 1 }
  console.log('    종류', JSON.stringify(kind))
  for (const x of errs.slice(0, 5)) console.log('    오류', x)
  if (WATCH) for (const r of reqs.values()) if (WATCH.test(r.url)) console.log(`    - ${r.phase} ${r.t}ms ${r.net ? '망' : '캐시'} ${Math.round(r.bytes / 1024)}KB ${short(r.url).slice(0, 90)}`)
  await ctx.close()
}
await b.close()
