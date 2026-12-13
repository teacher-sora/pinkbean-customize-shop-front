---
name: pinkbean-screencheck
description: 핑크빈 커마샵 화면을 PC 1440 · 절반 860 · 태블릿 1000(터치) · 모바일 390 폭으로 실제 브라우저에 띄워 확인할 때 쓴다. playwright 로 네 폭을 캡처하고 배치 체크리스트를 돌린다. 화면을 고친 뒤 "확인해봐"·"어떻게 보이는지 봐"·폭별 확인·모바일 확인 요청에 사용.
---

# 폭별 화면 확인

## 어디를 볼 것인가

1. **dev 사이트 `https://dev.pinkbean-customize.com`** — 기본. 고친 것을 `dev` 에 올리고 배포가 끝난 뒤 본다.
   왜: CDN 은 `http://localhost`(포트 80)·dev·운영 출처만 허용한다. 다른 곳에서 띄우면 아이템이 안 뜨고, 그 상태로 "확인했다"고 한 적이 있다.
2. **로컬** — 아직 올리지 않은 변경을 꼭 봐야 할 때만. 아래 규칙을 지킨다.
   - **포트 80(`npm run dev`)은 사용자 전용이다.** 백그라운드로도 띄우지 않는다.
   - 사용자의 서버와 `.next` 가 부딪치지 않게 **복사본**에서 3100 으로 띄운다:
     ```
     robocopy <front 폴더> "%TEMP%\pb-check" /MIR /XD node_modules .next .git
     mklink /J "%TEMP%\pb-check\node_modules" <front 폴더>\node_modules
     cd /d %TEMP%\pb-check && npx next dev --port 3100
     ```
   - 3100 은 CDN 이 허용하지 않는 출처다. `shots.mjs` 는 CDN 응답에 허용 헤더를 끼워 넣어 실제 데이터로 보이게 한다. playwright MCP 로 직접 볼 때는 같은 일을 한다:
     ```js
     await page.route('https://cdn.pinkbean-customize.com/**', async (route) => {
       const r = await route.fetch()
       await route.fulfill({ response: r, headers: { ...r.headers(), 'access-control-allow-origin': '*' } })
     })
     ```
   - **확인이 끝나면 띄운 서버를 반드시 끈다**(자식 node 프로세스까지).
3. 운영 사이트는 읽기만 한다. 시험 글·좋아요·댓글을 만들지 않는다.
4. **계정을 남기지 않는다.** 사이트를 열기만 해도 Supabase 에 익명 계정이 생긴다 — `shots.mjs` 는 그 요청을 기본으로 막는다(세션이 있어야 하는 화면만 `--auth`). playwright MCP 로 직접 볼 때도 같은 요청을 막는다(CLAUDE.md '시험 데이터'의 `page.route`). 계정이나 글을 만들었으면 끝에 `node scripts/clean-test-data.mjs --apply`.

## 캡처

처음 한 번 설치한다(크로미움을 내려받는다 — 수백 MB):

```
cd .claude/skills/pinkbean-screencheck && npm ci && npx playwright install chromium
```

`scripts/shots.mjs` 가 네 폭을 한 번에 찍는다(태블릿·모바일은 터치 에뮬레이션 포함). front 폴더에서:

```
node .claude/skills/pinkbean-screencheck/scripts/shots.mjs https://dev.pinkbean-customize.com
node .claude/skills/pinkbean-screencheck/scripts/shots.mjs https://dev.pinkbean-customize.com --tab=plaza
node .claude/skills/pinkbean-screencheck/scripts/shots.mjs http://localhost:3100 --only=tablet --click="액션"
```

- `--tab` 은 `plaza`·`ai`·`look`·`notice` 또는 탭에 적힌 글자, `--click` 은 찍기 전에 누를 버튼(aria-label 또는 글자) — 팝오버·시트를 **연 모습**을 찍을 때.
- `--out=<폴더>` 로 저장할 곳을 정한다(없으면 임시 폴더의 `pb-shots`). 결과는 `pc.png`·`half.png`·`tablet.png`·`mobile.png`. **찍은 뒤 Read 로 직접 본다.**

- 크로미움 판이 안 맞아 `Executable doesn't exist` 가 나면(이 PC 에는 다른 playwright 가 깐 판이 있다) 스크립트가 공용 실행기(`scripts/browser.mjs`)로 깔린 판을 찾아 쓴다. 직접 playwright 를 쓰는 스크립트도 `import { launch, devices } from '<이 폴더>/scripts/browser.mjs'` 로 띄운다.

## 목록 순서 검사

`scripts/order.mjs` — 정렬(기본순 · 인기순 · 최신순)마다 '전체' 첫 쪽과 '즐겨찾기' 순서를 실제 화면에서 읽어 규칙과 대조한다(전체 첫 쪽은 헤어만, 즐겨찾기는 최근 등록이 앞). 즐겨찾기는 이 브라우저에만 남고 익명 로그인은 막으므로 운영에도 쓴다. **정렬 · 목록 순서를 고치면 dev 에 올린 뒤 이것을 돌려 실패 0 을 확인하고 운영에 올린다.** 왜: 기본순만 고쳐 올렸는데 사용자 화면은 최신순이 저장돼 있어 아무것도 고쳐지지 않았다. front 폴더에서:

```
node .claude/skills/pinkbean-screencheck/scripts/order.mjs                               # dev
node .claude/skills/pinkbean-screencheck/scripts/order.mjs https://pinkbean-customize.com
```

## 망 요청 · 캐시 재기

`scripts/net.mjs` — 같은 주소를 망으로 두 번 이상 받은 것, 종류별 요청 수 · 바이트, 콘솔 오류, 원하면 한 주소 무리의 시간 순서. 읽기만 하므로 운영에도 쓴다. front 폴더에서:

```
node .claude/skills/pinkbean-screencheck/scripts/net.mjs                                   # dev 첫 화면, 모바일 + PC
node .claude/skills/pinkbean-screencheck/scripts/net.mjs https://pinkbean-customize.com --path=lookbook/01007122
node .claude/skills/pinkbean-screencheck/scripts/net.mjs --only=pc --tabs=프리셋,광장,코디 --wait=10000
node .claude/skills/pinkbean-screencheck/scripts/net.mjs --only=mobile --watch=api.plaza --wait=22000
```

- **HTTP 캐시를 켠 채로 잰다.** playwright 의 `page.route` 는 요청을 가로채는 순간 HTTP 캐시를 꺼서, 캐시에서 읽을 것까지 망으로 '다시 받는' 것처럼 나온다(그 결과로 낭비라고 잘못 보고한 적이 있다). 캐시 · 중복을 잴 때는 `page.route` 를 쓰지 않고, 익명 로그인 막기도 CDP 로 한다:
  ```js
  const c = await ctx.newCDPSession(page); await c.send('Network.enable')
  await c.send('Network.setBlockedURLs', { urls: ['*supabase.co/auth/*'] })
  ```
- DevTools 에 같은 주소가 또 찍혀도 `(disk cache)` · `(memory cache)` 면 받은 바이트 0 이다. 메모리 LRU(그림 500, meta 160)에서 밀려난 것을 디스크에서 다시 꺼내는 것이라 낭비가 아니다.
- 중복 뒤에 `뒤 확인`(요청 종류 `Other`, 응답 없음)이 붙은 것은 `stale-while-revalidate` 의 뒤 확인이다 — 캐시로 바로 그리고 브라우저가 뒤에서 새 판을 한 번 묻는다. meta 는 `max-age=60` 이라 1분 넘게 지나 다시 부르면 정한 대로 생긴다.
- 진짜 중복은 출처(호출 스택 첫 함수)와 시각으로 가른다: 같은 순간에 출처가 둘이면 로더가 둘이다(하나로 합친다 — 명찰 목록을 두 곳이 따로 받았다). 같은 출처가 잇달아 부르면 받는 중 요청을 함께 쓰지 않는 것이다(`data.loadMeta` 의 `metaInflight` 처럼).
- 사이트 안의 시간 순서(맥박 · 좋아요 수 주기, 미리 받기와 탭 진입이 겹치는지)는 `--watch` 로 본다.
- Git Bash 에서 `/` 로 시작하는 인자(`--watch=/api/plaza/`, `/lookbook/…`)는 윈도 경로로 바뀌어 들어간다. 앞의 `/` 를 빼거나 `MSYS_NO_PATHCONV=1` 을 앞에 붙인다.

## 무엇으로 볼 것인가

| 하려는 것 | 쓸 것 |
|---|---|
| 폭별로 어긋난 데 없나 훑기 | **이 스크립트**(네 폭 한 번에) |
| **태블릿(터치)** | **이 스크립트만.** 폭만 줄이면 태블릿이 아니라 절반 모드가 나온다(터치여야 태블릿이다) |
| 눌러 보며 동작 확인(창 열기·값 적용·되돌아오기) | playwright MCP |
| **수치 재기**(요소 좌표·남는 폭·전환 도중의 값·캔버스 픽셀) | playwright MCP — `getBoundingClientRect`·`getComputedStyle` 을 직접 읽는다. 같은 재기를 여러 폭 · 상태로 되풀이하면 임시 폴더에 작은 스크립트(`browser.mjs` 의 `launch`)를 써서 돌린다 |
| 망 요청 · 캐시 · 중복 받기 | `scripts/net.mjs`(위) |
| 브라우저 저장소에 든 것을 꾸며 띄우기(아이디 목록 등) | `page.addInitScript(() => localStorage.setItem(…))` — 서버에 만들지 않는다. 서버로 가는 요청(`/api/move` 등)은 `page.route` 로 막는다 |
| 어느 CSS 파일·클래스에서 온 값인지 | `/viewer`(아래) |

보고에 쓸 숫자는 재서 적고, "다른 폭에서 안 깨졌나"는 스크립트로 확인한다. 한쪽만 쓰면 태블릿이나 실측 가운데 하나가 빠진다.

- 스쳐 지나가는 프레임을 잡으려면 playwright `route` 로 `_next/static/chunks` 를 늦춘다.
- 페이지의 JS 로는 마우스를 터치로 바꿀 수 없다. 터치 동작은 playwright 의 `hasTouch` 나 크롬의 기기 모드로 본다.

## 화면 뷰어 `/viewer`

앱 안의 개발용 뷰어다(dev 사이트와 로컬에만 있다. 운영에서는 404). 왼쪽에 앱을 폭별로 띄우고, **요소를 누르면 그 요소의 CSS 모듈 파일·클래스와 계산된 값**(크기·padding·display·글자·색·transition)이 나온다. 값을 정확히 집어야 할 때 캡처보다 빠르다.

- 태블릿 프레임은 `?pbtouch=1` 로 터치 모드를 강제한다(iframe 은 `pointer:coarse` 를 만들 수 없다).
- 사용자가 "이 요소 이렇게 바꿔줘"라며 붙여 넣는 블록은 이 뷰어의 **복사** 버튼 출력이다. 첫 줄이 `파일 › .클래스` 이므로 그 파일을 열면 된다.

## 화면 모드 (틀리면 엉뚱한 화면을 본다)

`lib/useBreakpoint.ts` 의 `bpOf(폭, 터치)`

| 모드 | 조건 | 확인 폭 |
|---|---|---|
| mobile | ≤ 520 | **390×844**, 터치 |
| half | 521~1199, 마우스 | **860×900** |
| tablet | 861~1199, **터치** | **1000×1280**, 터치 |
| pc | ≥ 1200 | **1440×900** |

## 체크리스트

**모든 폭**
- [ ] 의도하지 않은 가로 스크롤이 없다.
- [ ] 좌우 여백이 머리·가로줄·카드 격자에서 같다. 탭이 달라도 패널 머리의 컨트롤 높이와 카드 규격이 같다.
- [ ] 잘린 글자, 말줄임 없이 넘치는 글자, 겹친 요소가 없다.
- [ ] 글자나 상태가 바뀔 때 옆 요소가 밀리지 않는다.
- [ ] 빈 상태·스켈레톤이 실제 내용과 같은 자리·크기다.

**모바일 390**
- [ ] 아래 부위 바·탭 바가 내용을 가리지 않는다.
- [ ] 시트 본문이 스크롤된다(자식이 찌그러지지 않는다).
- [ ] 입력에 초점을 줘도 화면이 확대되지 않는다.
- [ ] 목록은 좌우로 넘기고 쪽 번호가 맞물린다. 목록 안에 세로 스크롤이 없다.
- [ ] 카드가 납작하지 않다(세로로 긴 비율을 지킨다).

**절반 860 / 태블릿 1000**
- [ ] 2분할이 유지되고 오른쪽 열의 폭이 312(절반)·330(태블릿)이다.
- [ ] 태블릿에서 hover 로만 보이던 것(카드 위 버튼)이 늘 보인다.
- [ ] 머리가 두 줄로 접히고 컨트롤이 겹치지 않는다.

**PC 1440**
- [ ] 페이지 전체 스크롤이 없다(패널 안에서만 스크롤).
- [ ] 격자가 의도한 열·행이다(코디 6×3, 광장 6열).

## 보고

캡처를 직접 본 뒤 **무엇이 어긋났는지 폭과 함께** 적는다("모바일 390 에서 등록 버튼이 탭 바에 8px 가려짐"). 화면을 못 봤으면 봤다고 하지 않는다. 앞선 확인이 틀렸으면 틀렸다고 분명히 적는다.
