// Static data access. Everything is fetched from DATA_BASE — the Cloudflare R2/CDN bucket
// (bucket contents live at the bucket root, e.g. <cdn>/index.json). NEXT_PUBLIC_DATA_BASE
// overrides the base. Index is split per slot for virtualization.
import { CATS, DEV_SITE } from '@/lib/catalog'
import { LRU } from './lru'
import type { ChatUi } from './chatUi'
import type { ParticleDesc, ParticleSpot } from './particle'
export const DATA_BASE =
  process.env.NEXT_PUBLIC_DATA_BASE ?? 'https://cdn.pinkbean-customize.com'

export type Vec = { x: number; y: number }
// 안드로이드의 외형(parser android-build.py) — 피부 = 몸 id(2003), 헤어 · 성형 · 입는 장비 = 8자리 id. 그리기는 core/android
export interface AndroidLook { gender: number; skin: number; hair: string; face: string; items: string[] }

export interface Layer {
  name: string
  png: string
  z: string
  origin: Vec
  map: Record<string, Vec>
  // 원본에 앵커(map)가 없는 캔버스 — 뼈대의 어느 점에도 붙지 않고 캐릭터 원점(발)에 origin 을 맞춘다(이펙트 프레임과
  // 같은 좌표계). 추출기가 머리부착 아이템의 액션 프레임에서만 단다(extract.cjs extractFrame). z 가 정수일 수 있다.
  root?: boolean
  // 일루전(반지 부위의 일루전 링 · 이펙트 부위의 내 뒤에 나)의 표지 레이어 — 그림이 없다(png ''). assemble 이 읽어 캐릭터를
  // 키우거나 바꾸고, 그리는 목록에서는 뺀다. 프레임마다 다를 수 있는 값(거대한 몸의 headorigin = origin)도 이 레이어에 둔다.
  illusion?: Illusion
}

// 일루전의 종류(parser scripts/ring-build.py · cashfx-build.py 가 쓴다).
//   bigHead   = 머리 쪽 부위를 scale 배(거대한 머리)            bigBody = 몸 · 옷 · 신발 · 장갑 · 망토를 scale 배, 머리는 그대로(거대한 몸)
//   transform = 캐릭터 대신 반지의 그림(변신 링)                  clone   = 지금 캐릭터를 scale 배로 키워 offset 만큼 비켜 뒤에(내 뒤에 나)
// hideEffect · hideWeapon = 착용 아이템의 이펙트 · 무기와 방패를 그리지 않는다(원본 info.hideEffect · illusionequip).
export interface Illusion { kind: 'bigHead' | 'bigBody' | 'transform' | 'clone'; scale?: number; offset?: Vec; hideEffect?: boolean; hideWeapon?: boolean }

// One animation frame: its display duration (ms) + the layers to draw.
export interface Frame { delay: number; layers: Layer[] }

export type DyeMode = 'palette' | 'hsb' | 'none'

export interface ItemMeta {
  id: string
  slot: string
  isCash?: boolean
  grade?: 'master' | 'special' | 'cash' | 'none'
  islot?: string | null
  vslot?: string | null
  dyeMode?: DyeMode
  color?: number
  colorGroup?: number
  colorVariants?: string[]
  thumb?: string | null
  // Phase-4 anchors / Phase-0 injection slots (all optional; populated by extract).
  icon?: string | null        // info.iconRaw path — fast placeholder/fallback
  setItemID?: number          // set-item grouping
  reqLevel?: number
  sn?: number                 // Commodity serial (~release order), when matched
  name?: string               // Korean name (PKG2 join) + (남)/(여) gender suffix
  gender?: number             // 0=남 1=여 2=공용
  label?: 'master' | 'special' // external grade badge (마라벨/스라벨); none = undefined
  invisibleFace?: number      // info.invisibleFace: 착용 시 성형(face)을 가림
  illusion?: Illusion         // 일루전 링 · 내 뒤에 나(프레임의 표지 레이어와 같은 값 — 그리기 밖에서 이펙트 · 박자를 정할 때 쓴다)
  chatUi?: ChatUi             // 명찰 · 말풍선 반지의 UI 조각(core/chatUi)
  fixedEmotion?: string       // info.fixedEmotion: 착용 시 표정을 이 값으로 고정(표정 얼굴장식 25종)
  android?: AndroidLook       // 안드로이드(ListItem 과 같은 값 — 스냅샷은 meta 에서 읽는다)
  bodyRelMove?: Vec           // 의자(ListItem 과 같은 값 — 스냅샷처럼 id 만 들고 있을 때 meta 에서 읽는다)
  stances?: string[]         // weapon only: available weapon-type stance codes (30s한손/40s두손/49건)
  // frameKey → animation frames. (Legacy data may still be Layer[]; assemble.ts normalizes.)
  frames: Record<string, Frame[]>
}

// lightweight per-slot list entry (for virtualization/search/filter)
export interface ListItem {
  id: string
  slot: string
  isCash: boolean
  grade: 'master' | 'special' | 'cash' | 'none'
  islot: string | null
  vslot: string | null
  dyeMode: DyeMode
  color?: number
  colorGroup?: number
  thumb?: string | null
  icon?: string | null
  setItemID?: number
  reqLevel?: number
  sn?: number
  name?: string
  gender?: number
  label?: 'master' | 'special'
  invisibleFace?: number
  fixedEmotion?: string       // 표정 얼굴장식: 'smile' 같은 표정 키 또는 'blink/1' 처럼 키+프레임 인덱스
  headId?: string             // skin-only: paired head id for live compositing
  actions: string[]
  ridingActions?: string[]    // 라이딩 아이템: 허용 연출 액션(UI값). 없으면 기본 재규어 세트.
  ridingSeated?: string[]     // 라이딩 아이템: 캐릭터가 앉는(sit) 액션(UI값). 메탈아머는 전부 앉음.
  ridingCenterMount?: boolean // 라이딩 아이템: 캐릭터가 아니라 마운트(메카)를 중앙정렬(메탈아머).
  ridingBackSit?: boolean     // 라이딩 아이템: 뒷쪽 시선에도 캐릭터 sit 강제(탱크: 뒤=줄타기 프레임+앉은 조종사).
  android?: AndroidLook       // 안드로이드: 외형(core/android 가 두 번째 캐릭터로 조립한다)
  bodyRelMove?: Vec           // 의자: 앉은 캐릭터를 의자가 딛는 바닥에서 옮긴 값(원본 info.bodyRelMove — 카드 의자 (0,-182)). 바닥 = 발 - 이 값
  metaUrl?: string            // 프론트 public 의 meta.json 경로(CDN 밖 — 라이딩 · 명찰과 말풍선)
  chatUi?: ChatUi             // 명찰 · 말풍선 반지의 UI 조각(core/chatUi)
  dupOf?: number              // 헤어 · 성형: 같은 그림의 원본 색 묶음(이 묶음은 복제다 — loadBeautyDups)
  dupId?: string              // 그 밖의 부위: 같은 그림 · 같은 이름(띄어쓰기 무시)의 원본 id(이 아이템은 재출시 복제다 — loadItemDups). 소울은 목록 파일에 직접 — 같은 생김새의 대표 id(parser soul-build.py)
  setGroup?: number           // 공식 세트 무리 번호(loadSets — lib/setOrder 가 목록에서 한자리에 모은다)
  setSub?: number             // 무리 안 순서(0 = 여자 전용, 1 = 남자 전용, 2 = 공용 — 남녀 세트에 함께 든 것)
  setName?: string            // 세트 이름(세트 표의 무리 이름, 없으면 게임 세트 번호의 이름) — 이름 검색이 함께 본다(사용자 지시: '와카모'로 찾으면 '진홍빛 재액'도)
  labelGen?: number           // 마라벨 · 스라벨의 기수(loadLabels 의 gen) — 이름 검색 '마라벨1기' · '스라벨161' 이 본다(lib/nameSearch labelQuery)
  kind?: 'collab' | 'boutique' // 콜라보(원본 collabo 표시) · 부티크(loadLabels) — 필터와 카드 왼쪽 아래 표시가 본다. 라벨이 있으면 붙지 않는다(라벨 → 콜라보 → 부티크)
  kindName?: string           // 콜라보면 IP('블루 아카이브' — 이름표가 있을 때만), 부티크면 상자 이름('펌킨 캔디 팟') — 이름 검색이 함께 본다
}

export interface SlotSummary {
  slot: string
  islot: string | null
  count: number
  file: string
  dye: 'palette' | 'cashHsb' | 'none'
  attach: 'head' | 'body'
}

// Item effect (Effect/ItemEff.wz). Drawn as an overlay behind/in front of the body;
// see parser 레포의 scripts/extract-effects.cjs. `repFrame` indexes the representative static frame.
// 캐시 이펙트(이펙트 부위, parser scripts/cashfx-build.py)도 같은 모양이고, 몇 가지가 더 붙는다.
//   frame.z  = 프레임마다 다른 앞뒤(없으면 묶음의 z).
//   앞뒤: 캐시 이펙트는 pos 가 있으면 캐릭터 뒤(음수), pos 가 없으면 원본 z 그대로(0 이상 = 모든 레이어 앞) — parser 가 정해 쓴다. 이펙트끼리는 z 순서(render).
//   trail    = 여러 겹이 캐릭터를 따라다니는 이펙트의 묶음들(반짝반짝 스타). 함께 그린다.
//   cycle    = 묶음을 ms 마다 차례로 돌린다(사원증의 카드 세 장).
//   extra    = 두 번째 층(effect2). 함께 그린다.
export interface EffectFrame { png: string; origin: Vec; delay: number; z?: number }
export interface EffectGroup { z: number; pos: number; repFrame: number; frames: EffectFrame[] }
export interface EffectMeta {
  id: string
  fixed: number
  z: number
  repGroup: string
  groups: Record<string, EffectGroup>
  trail?: string[]
  cycle?: { groups: string[]; ms: number }
  extra?: EffectMeta
}

export interface Index {
  version: number
  zmap: string[]
  smap: Record<string, string>
  slots: SlotSummary[]
  base: { tones: { tone: number; body: string; head: string; name?: string }[]; default: number }
}

// Build a data URL, defensively: strip leading slashes and a redundant leading base
// segment from `rel`, and self-heal a doubled base ("/data/data/…") from a misconfigured
// NEXT_PUBLIC_DATA_BASE, so a stray prefix can never yield "/data/data/sprites/…".
const url = (rel: string) => {
  // 절대경로(/riding/…)·완전URL 은 그대로(프론트 public 서빙 — 라이딩 데이터가 CDN 밖에서 로드되게).
  if (/^(https?:)?\//.test(rel)) return rel
  const base = DATA_BASE.replace(/\/+$/, '')
  const seg = base.split('/').filter(Boolean).pop() || '' // e.g. "data"
  let r = rel.replace(/^\/+/, '')
  if (seg && r.startsWith(seg + '/')) r = r.slice(seg.length + 1) // drop leading "data/"
  let out = `${base}/${r}`
  while (seg && out.includes(`/${seg}/${seg}/`)) out = out.replace(`/${seg}/${seg}/`, `/${seg}/`)
  return out
}

// 목록·카탈로그 JSON 은 **새로고침하면 반드시 최신**이어야 한다.
// CDN 은 `max-age=60, stale-while-revalidate=86400` 이라, 60초가 지나면 브라우저가 **옛 사본을 그대로 쓰고**
// 갱신은 뒤에서 한다 → 패치나 신규 아이템이 새로고침 한 번으로는 안 나오고 그 다음 번에야 나온다.
// `no-cache` 는 "캐시는 두되 매번 서버에 물어본다"라서, 안 바뀌었으면 304(본문 없음)로 끝난다 — 크기가 아니라
// 왕복 한 번만 더 드는 값이다. 스프라이트(png)와 아이템별 meta 는 그대로 둔다(개수가 많고 id 가 바뀌면 경로도 바뀐다).
const FRESH: RequestInit = { cache: 'no-cache' }

// 앱 코드가 도착하기 전에 미리 받기 시작한 것(app/(shop)/layout 의 BOOT 스크립트)을 한 번 가져다 쓴다. 없으면 null.
// 실패한 약속일 수 있으므로 쓰는 쪽이 평소의 요청으로 되받는다(pre).
function boot<T>(rel: string): Promise<T> | null {
  const b = typeof window === 'undefined' ? undefined : (window as unknown as { __pbBoot?: Record<string, Promise<unknown>> }).__pbBoot
  const p = b?.[rel]
  if (!p) return null
  delete b![rel]
  return p as Promise<T>
}
const pre = <T,>(rel: string, load: () => Promise<T>): Promise<T> => { const p = boot<T>(rel); return p ? p.catch(load) : load() }

// dev 사이트가 운영보다 먼저 보는 목록(테스트 서버 신규 — 사용자 지시: 신규는 dev 에서 보고 운영 반영을 정한다. parser scripts/dev-stage.py 가 올린다).
// CDN dev/manifest.json = { files: [CDN 경로…] } 에 적힌 파일은 dev/<경로>(병합된 전체 목록 — 순서가 운영 반영 뒤와 같다)를 대신 받는다.
// 운영 빌드는 이 파일을 받지 않고 경로도 그대로다 — CDN 을 같이 읽어도 운영 화면은 바뀌지 않는다. 운영에 낼 때는 parser 가 dev/ 의 목록을 제자리에 올리고 manifest 를 비운다.
const NO_STAGE = Promise.resolve(new Set<string>())
let devStagePromise: Promise<Set<string>> | null = null
function devStage(): Promise<Set<string>> {
  if (!DEV_SITE) return NO_STAGE
  if (!devStagePromise) {
    devStagePromise = fetch(url('dev/manifest.json'), FRESH).then((r) => (r.ok ? r.json() : {}))
      .then((j: { files?: string[] }) => new Set(j.files || []))
      .catch(() => new Set<string>())
  }
  return devStagePromise
}
// 받을 경로 — dev 사이트에서 먼저 보는 목록이면 dev/<경로>, 아니면 그대로(운영은 늘 그대로).
// front public 의 파일(/chatui/… — 명찰 · 말풍선 · 훈장 · 칭호 · 이모티콘)도 manifest 에 있으면 CDN 의 dev/chatui/… 로 받는다
const stagedRel = async (rel: string) => ((await devStage()).has(rel) ? `dev/${rel.replace(/^\/+/, '')}` : rel)
// 직접 fetch 하는 곳(명찰 계열)이 쓰는 주소
export const stagedUrl = async (rel: string) => url(await stagedRel(rel))

// 최근 패치 신규 아이템 id(파서 stringwz-merge 가 패치마다 catalog/new.json 을 교체). 없거나 실패하면 빈 집합.
let newItemsPromise: Promise<Set<string>> | null = null
export function loadNewItems(): Promise<Set<string>> {
  if (!newItemsPromise) {
    newItemsPromise = stagedRel('catalog/new.json').then((rel) => pre<{ ids?: string[] }>(rel, () => fetch(url(rel), FRESH).then((r) => (r.ok ? r.json() : { ids: [] }))))
      .then((j: { ids?: string[] }) => new Set(j.ids || []))
      .catch(() => new Set<string>())
  }
  return newItemsPromise
}
// 지난 시즌들의 신규 — 파서가 catalog/new.json 이 바뀔 때마다 catalog/released.json 의 seasons 끝에 그 시즌의 신규를 쌓는다(오래된 시즌이 앞, parser scripts/released-update.cjs).
// 목록의 '최신순' 정렬이 쓴다(shopData.sortItems): id → 시즌 번호(1 = 가장 오래된 시즌). 없거나 실패하면 빈 표(그때는 이번 신규 뒤로 id 큰 순)
let releasedPromise: Promise<Map<string, number>> | null = null
export function loadReleased(): Promise<Map<string, number>> {
  if (!releasedPromise) {
    releasedPromise = stagedRel('catalog/released.json').then((rel) => fetch(url(rel), FRESH).then((r) => (r.ok ? r.json() : { seasons: [] })))
      .then((j: { seasons?: { ids?: string[] }[] }) => { const m = new Map<string, number>(); (j.seasons || []).forEach((se, i) => { for (const id of se.ids || []) m.set(id, i + 1) }); return m })
      .catch(() => new Map<string, number>())
  }
  return releasedPromise
}


export async function loadIndex(): Promise<Index> {
  return pre<Index>('index.json', async () => {
    const r = await fetch(url('index.json'), FRESH)
    if (!r.ok) throw new Error(`index.json ${r.status}`)
    return r.json()
  })
}
// 원본 WZ 의 자리 코드(islot·vslot)가 **남의 부위로** 들어간 아이템 보정. 리스트·단건 어디로 들어와도 같은
// 값이 되도록 여기 한 곳에서 고친다(islot = 인벤 충돌로 다른 부위를 **벗기고**, vslot = 가림으로 **숨긴다**).
//  · 예: 쿨썸머 보드(무기인데 islot·vslot 이 MaPn) — 장착하면 한벌옷이 사라진다.
//  · 전수 조사(14슬롯 32,693개): 같은 꼴이 21개 더 있다 —
//      신발 '투명 신발'·장갑 '투명 장갑'·망토 '투명 망토'/'숟가락X포크 망토'/'메이플 갤럭시 망토' = Cp(모자),
//      신발 '유피테르 슈즈' 등 5개 = MaPn, 한벌옷 '커플/솔로부대 전투복' 등 6개 = Sr(망토), 무기 5개 = MaPn.
//    이들은 하나같이 **islot 과 vslot 이 똑같이 남의 코드**다(원본이 통째로 잘못 들어간 꼴).
//  · 반대로 '정당한 가림'은 islot 이 제 부위이고 vslot 만 남을 가린다 — 모자 vslot=CpH1H5(헤어 가림),
//    얼굴장식 '오만의 원죄' vslot=CpH1H5, 장갑 vslot=GlGw(장갑 레이어), 헤어 vslot=H1H2…(앞/뒷머리).
//    그래서 **islot 이 제 부위일 때는 vslot 을 건드리지 않는다**.
//  · 겸용도 정당하다: 양손무기 WpSi, 포스실드류 무기 Si(방패 칸 장착), 전신 인형탈 모자 HrCp,
//    상하의를 함께 차지하는 상의·하의 MaPn.
const OK_ISLOT: Record<string, string[]> = {
  hair: ['Hr'], face: ['Fc'], cap: ['Cp', 'HrCp'], faceAcc: ['Af'], eyeAcc: ['Ay'], earring: ['Ae'],
  coat: ['Ma', 'MaPn'], longcoat: ['MaPn'], pants: ['Pn', 'MaPn'], shoes: ['So'], glove: ['Gv'],
  cape: ['Sr'], weapon: ['Wp', 'WpSi', 'Si'], shield: ['Si'],
}
const BASE_ISLOT: Record<string, string> = {
  hair: 'Hr', face: 'Fc', cap: 'Cp', faceAcc: 'Af', eyeAcc: 'Ay', earring: 'Ae',
  coat: 'Ma', longcoat: 'MaPn', pants: 'Pn', shoes: 'So', glove: 'Gv', cape: 'Sr', weapon: 'Wp', shield: 'Si',
}
function fixSlotCodes<T extends { slot?: string; islot?: string | null; vslot?: string | null }>(it: T): T {
  const slot = it.slot || ''
  const ok = OK_ISLOT[slot]
  if (!ok || !it.islot || ok.includes(it.islot)) return it
  const base = BASE_ISLOT[slot]
  return { ...it, islot: base, vslot: base } // islot 이 통째로 남의 코드 = vslot 도 같은 값이라 함께 되돌린다
}

// 원본의 아이콘이 다른 물건 그림인 아이템 → 같은 이름의 올바른 아이콘으로 바꿔 끼운다.
//  · 투명 방패 01092056: 원본 아이콘이 투명 장갑 그림이다. 같은 이름의 01092067 은 방패 그림이다(둘 다 입으면 아무것도 안 보인다).
//    목록은 같은 이름 가운데 가장 낮은 id 를 대표로 쓰므로(foldList) 장갑 그림이 방패 칸에 떴다.
//  · 투명 얼굴장식 01012104: 원본 아이콘이 투명 귀고리 그림이다. 같은 이름의 01012289 는 가면 그림이다(사용자 지적).
const ICON_FIX: Record<string, string> = { '01092056': 'sprites/01092067/icon.png', '01012104': 'sprites/01012289/icon.png' }
const fixIcon = <T extends { id: string; icon?: string | null }>(it: T): T => (ICON_FIX[it.id] ? { ...it, icon: ICON_FIX[it.id] } : it)

// 라이딩(프론트 public) 아이템의 meta 경로를 id→url 로 등록. 슬롯 로드 시 채워지고 loadMeta 가 이걸 우선 쓴다.
const ridingMetaUrl = new Map<string, string>()

// 헤어 · 성형의 복제 묶음 표(parser scripts/beauty-dups.py → CDN catalog/beauty-dups.json) = { slot: { 복제 colorGroup: 원본 colorGroup } }.
// 넥슨은 같은 그림을 반대 성별 id 로 다시 냈고, (남)/(여) 는 id 규칙으로 붙어 복제는 이름의 성별이 그림과 반대다
// (차차 얼굴 (여) 54036 = 남자 그림 50037). 목록에서 빼고(foldList), 저장된 코디의 복제 id 는 원본으로 읽는다(ShopContext).
// 목록에서 지우지 않고 표시만 하는 것은 그 id 로 저장된 프리셋 · 광장 글이 비지 않게 하려는 것이다. 없거나 실패하면 빈 표.
type BeautyDups = Record<string, Record<string, number>>
let beautyDupsPromise: Promise<BeautyDups> | null = null
export function loadBeautyDups(): Promise<BeautyDups> {
  if (!beautyDupsPromise) {
    beautyDupsPromise = pre<BeautyDups>('catalog/beauty-dups.json', () => fetch(url('catalog/beauty-dups.json'), FRESH).then((r) => (r.ok ? r.json() : {})))
      .catch(() => ({}))
  }
  return beautyDupsPromise
}
// 헤어 · 성형 밖의 부위의 복제 표(parser scripts/dedup-catalog.cjs → CDN catalog/item-dups.json) = { slot: { 복제 id: 원본 id } }.
// 넥슨이 같은 아이템을 새 id 로 다시 낸 것(페어리피코 01703287 = 페어리 피코 01702456 등) — 띄어쓰기만 다른 이름, 무기는 같은 종류까지 같아야 복제다.
// 헤어 · 성형(loadBeautyDups)과 같이 목록에서 지우지 않고 표시만 해, 화면 목록에서 빼고(foldList) 저장된 코디 · 검색의 복제 id 는 원본으로 읽는다(ShopContext).
type ItemDups = Record<string, Record<string, string>>
let itemDupsPromise: Promise<ItemDups> | null = null
export function loadItemDups(): Promise<ItemDups> {
  if (!itemDupsPromise) {
    itemDupsPromise = pre<ItemDups>('catalog/item-dups.json', () => fetch(url('catalog/item-dups.json'), FRESH).then((r) => (r.ok ? r.json() : {})))
      .catch(() => ({}))
  }
  return itemDupsPromise
}
// 목록 '필터'의 분류 표(parser scripts/labels-build.cjs · kinds-build.py → CDN catalog/labels.json)
//   = { collabo: id[], master: id[], gen: { id: 기수 }, collab: { IP: id[] }, boutique: { 상자 이름: id[] } }
// (collabo = 원본 info.collabo 등 — 맞지 않아 필터에서 뺐다, 사용자 지시). master = 마스터라벨 세트의 헤어 · 성형 · 얼굴장식 —
// 원본에 표시가 없어 기수별 이름표로 찾은 것이다(장비의 마스터라벨은 목록의 label 에 이미 있다). 합치면 배지도 마스터라벨이 된다.
// gen = 마라벨 · 스라벨 아이템의 기수(마라벨은 기수별 세트, 스라벨은 parser label-gens.json 의 기수 표로 찾은 것).
// collabo = 원본 info 의 콜라보 표시(사용자 지시 — 그대로 쓴다), collab = 그 가운데 IP 이름표(이름 검색용), boutique = 티켓 교환형 상자의 교환 목록 전부.
// 목록(slots/)에 싣지 않고 따로 두는 것은 목록을 meta 로 다시 만들 때(relist) 지워지지 않게 하려는 것이다. 없거나 실패하면 빈 표.
type LabelFile = { master?: string[]; gen?: Record<string, number>; collabo?: string[]; collab?: Record<string, string[]>; boutique?: Record<string, string[]> }
type Labels = { master: Set<string>; gen: Record<string, number>; kind: Map<string, ['collab' | 'boutique', string | undefined]> }
let labelsPromise: Promise<Labels> | null = null
export function loadLabels(): Promise<Labels> {
  if (!labelsPromise) {
    labelsPromise = stagedRel('catalog/labels.json').then((rel) => pre<LabelFile>(rel, () => fetch(url(rel), FRESH).then((r) => (r.ok ? r.json() : {}))))
      .catch(() => ({} as LabelFile))
      .then((d) => {
        // 콜라보(표시)가 부티크보다 먼저다 — 둘 다인 아이템(냥냥 카페 등)은 콜라보
        const kind = new Map<string, ['collab' | 'boutique', string | undefined]>()
        const ip = new Map<string, string>()
        for (const [name, ids] of Object.entries(d.collab ?? {})) for (const id of ids) ip.set(id, name)
        for (const id of d.collabo ?? []) kind.set(id, ['collab', ip.get(id)])
        for (const [name, ids] of Object.entries(d.boutique ?? {})) for (const id of ids) if (!kind.has(id)) kind.set(id, ['boutique', name])
        return { master: new Set(d.master ?? []), gen: d.gen ?? {}, kind }
      })
  }
  return labelsPromise
}
// 공식 세트 표(parser scripts/sets-build.py → CDN catalog/sets.json) = { items: { id: [무리 번호, 무리 안 세트 순서] }, names: [무리 이름] }.
// 공지 본문 · 선택권 설명 · 옛 캐시 패키지 · 사용자 확인 묶음으로 확인된 세트만 있다. dev 빌드는 dev 단계의 표를 먼저 본다(stagedRel). 없거나 실패하면 빈 표(세트 번호 · 남녀판만 묶인다)
// names = 무리 이름(items 의 무리 번호 자리), sid = 게임 세트 번호(setItemID) → 세트 이름(원본 Etc/SetItemInfo.img — '안개 제독 세트')
type SetFile = { items?: Record<string, [number, number]>; names?: string[]; sid?: Record<string, string> }
type SetTable = { items: Record<string, [number, number]>; names: string[]; sid: Record<string, string> }
let setsPromise: Promise<SetTable> | null = null
export function loadSets(): Promise<SetTable> {
  if (!setsPromise) {
    setsPromise = stagedRel('catalog/sets.json').then((rel) => pre<SetFile>(rel, () => fetch(url(rel), FRESH).then((r) => (r.ok ? r.json() : {}))))
      .catch(() => ({} as SetFile))
      .then((d) => ({ items: d.items ?? {}, names: d.names ?? [], sid: d.sid ?? {} }))
  }
  return setsPromise
}
// 세트 구성 맵(parser scripts/set-members-build.py → CDN catalog/set-members.json, 압축 62KB)
//   = { v: 2, slots: [부위…], sets: [[세트 이름, [[id, 부위 번호, 이름(, 아이콘 — 기본 꼴 sprites/<id>/icon.png 이면 없다)]…]]…] }.
// 세트는 lib/setOrder 와 같은 묶음(세트 표 무리 → 게임 세트 번호), 무리 안 순서도 같다. 헤어 · 성형은 색 묶음마다 한 id 만 있어 찾을 때 8색 id 를 모두 본다(setOf).
// 목록이 뜬 뒤 한가할 때 미리 받는다(list/SetPop useSetTable) — 카드의 세트 칩이 그 뒤에 붙고, 열 때 기다리지 않는다
// line = 같은 부위 안의 줄 번호(parser set-members-build 의 다섯째 값 — 번호가 바뀌면 새 줄). 마스터라벨의 밤의 가발 · 모자는 세트 모자와 다른 줄,
//   헤어가 여 · 남 같은 수이면 짝마다 한 줄(왼쪽 여, 오른쪽 남 — 아린 / 은율, 안개 아린 / 안개 은율 …). 둘 다 사용자 지시
export type SetMember = { id: string; slot: string; name: string; icon: string; line?: number }
export type SetEntry = { name: string; members: SetMember[] }
export type SetMembers = { sets: SetEntry[]; by: Map<string, number> }
let setMembersPromise: Promise<SetMembers> | null = null
export function loadSetMembers(): Promise<SetMembers> {
  if (!setMembersPromise) {
    type Raw = { slots?: string[]; sets?: [string, [string, number, string, string?, number?][]][] }
    setMembersPromise = fetch(url('catalog/set-members.json'), FRESH).then((r) => (r.ok ? r.json() : {})).then((d: Raw) => {
      const sl = d.slots ?? []
      const sets = (d.sets ?? []).map(([name, ms]) => ({ name, members: ms.map(([id, k, nm, icon, ln]) => ({ id, slot: sl[k] ?? '', name: nm, icon: icon ?? '', ...(ln ? { line: ln } : {}) })) }))
      const by = new Map<string, number>()
      sets.forEach((s, i) => s.members.forEach((m) => by.set(m.id, i)))
      return { sets, by }
    }).catch(() => { setMembersPromise = null; return { sets: [], by: new Map() } }) // 실패는 기억하지 않는다
  }
  return setMembersPromise
}
// 캐시샵 표(parser scripts/cashshop-build.py → CDN catalog/cashshop.json, 압축 전 39KB) — 캐시샵 탭(dev)이 처음 열릴 때 받는다.
//   cats = 게임 캐시샵 분류(원본 CashShopCategory — 이름 · 묶음 장비 / 뷰티 / 펫), kind 'item' = 사이트 목록의 아이템, 'offer' = 패키지 · 쿠폰 같은 상품.
//   지금 파는 것만 있다(판매 표시 + 판매 기간). 끝 날이 지난 줄은 여기서 한 번 더 뺀다(표를 만든 뒤 날이 지나도 맞게).
//   상품의 ids = 든 아이템(사이트 목록 id), null = 원본에 목록이 없다(고르는 쿠폰 — 베이직 · 프리미엄 헤어 쿠폰 등), [] = 아이템을 주지 않는다(염색 쿠폰 등)
export type CashCat = { id: string; name: string; group: string; kind: 'item' | 'offer' }
export type CashPrice = { price: number; days: number; end: number } // days 0 = 영구, end YYYYMMDD(0 = 끝 날 없음)
export type CashOffer = CashPrice & { id: string; name: string; ids: string[] | null }
export type CashShop = { cats: CashCat[]; items: Record<string, (CashPrice & { id: string })[]>; offers: Record<string, CashOffer[]> }
let cashPromise: Promise<CashShop | null> | null = null
export function loadCashShop(): Promise<CashShop | null> {
  if (!cashPromise) {
    type Raw = { cats?: [number, string, string, 'item' | 'offer'][]; items?: Record<string, [string, number, number, number][]>; offers?: Record<string, [string, string, number, number, number, string[] | null][]> }
    const d0 = new Date(), today = d0.getFullYear() * 10000 + (d0.getMonth() + 1) * 100 + d0.getDate()
    const live = (end: number) => !end || end >= today
    cashPromise = fetch(url('catalog/cashshop.json'), FRESH).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))).then((d: Raw) => {
      const items: CashShop['items'] = {}, offers: CashShop['offers'] = {}
      for (const [k, v] of Object.entries(d.items ?? {})) items[k] = v.filter((o) => live(o[3])).map(([id, price, days, end]) => ({ id, price, days, end }))
      for (const [k, v] of Object.entries(d.offers ?? {})) offers[k] = v.filter((o) => live(o[4])).map(([id, name, price, days, end, ids]) => ({ id, name, price, days, end, ids }))
      return { cats: (d.cats ?? []).map(([id, name, group, kind]) => ({ id: String(id), name, group, kind })), items, offers }
    }).catch(() => { cashPromise = null; return null }) // 실패는 기억하지 않는다
  }
  return cashPromise
}
// 경매장 검색어 표(parser scripts/auction-build.py → CDN catalog/auction.json) = { v: 1, kw: { 아이템 id: 검색어 } } — lib/auction 이 쓴다.
// 아이템 이름과 다른 것만 있다(교환권 · 세트 교환권 · 헤어 · 성형 쿠폰). 실패하면 빈 표(아이템 이름으로 찾는다)
let auctionPromise: Promise<Record<string, string>> | null = null
export function loadAuctionWords(): Promise<Record<string, string>> {
  if (!auctionPromise) {
    auctionPromise = fetch(url('catalog/auction.json'), FRESH).then((r) => (r.ok ? r.json() : {})).then((d: { kw?: Record<string, string> }) => d.kw ?? {})
      .catch(() => { auctionPromise = null; return {} }) // 실패는 기억하지 않는다
  }
  return auctionPromise
}
// 이 아이템이 든 세트(없으면 null). 헤어는 끝자리, 성형은 백의 자리가 색이라 8색 id 를 모두 본다
export function setOf(t: SetMembers, it: { id: string; slot: string }): SetEntry | null {
  const hit = t.by.get(it.id)
  if (hit != null) return t.sets[hit]
  if (it.slot !== 'hair' && it.slot !== 'face') return null
  const n = Number(it.id), step = it.slot === 'hair' ? 1 : 100, base = n - (Math.floor(n / step) % 10) * step
  for (let c = 0; c < 8; c++) { const i = t.by.get(String(base + c * step).padStart(it.id.length, '0')); if (i != null) return t.sets[i] }
  return null
}
const slotCache = new Map<string, Promise<ListItem[]>>()
export function loadSlot(file: string): Promise<ListItem[]> {
  let p = slotCache.get(file)
  if (!p) {
    const labels = loadLabels() // 목록과 함께 받는다(기다리는 시간이 겹치게)
    const sets = loadSets()
    p = stagedRel(file).then((rel) => pre<ListItem[]>(rel, () => fetch(url(rel), FRESH).then((r) => r.json()))).then((items: ListItem[]) => {
      for (const it of items) { const mu = (it as { metaUrl?: string }).metaUrl; if (mu) ridingMetaUrl.set(it.id, mu) }
      // 같은 동작 목록은 한 배열을 함께 쓴다 — JSON 은 아이템마다 같은 글자를 새로 만든다(무기 3,961개의 동작 목록은 365가지뿐인데
      // 문자열 20만 개가 힙에 남았다). 동작 목록은 읽기만 한다
      const acts = new Map<string, string[]>()
      for (const it of items) {
        const a = (it as { actions?: string[] }).actions
        if (!a) continue
        const k = a.join('|'), hit = acts.get(k)
        if (hit) (it as { actions?: string[] }).actions = hit; else acts.set(k, a)
      }
      return items.map((it) => fixIcon(fixSlotCodes(it)))
    }).then(async (items) => {
      const { master, gen, kind } = await labels
      return items.map((it) => {
        const label = it.label ?? (master.has(it.id) ? 'master' as const : undefined)
        const g = label ? gen[it.id] : undefined
        const k = label ? undefined : kind.get(it.id)
        return label === it.label && !g && !k ? it : { ...it, label, ...(g ? { labelGen: g } : {}), ...(k ? { kind: k[0], ...(k[1] ? { kindName: k[1] } : {}) } : {}) }
      })
    }).then(async (items) => {
      const { items: tb, names, sid } = await sets
      return items.map((it) => {
        const s = tb[it.id]
        if (s) return { ...it, setGroup: s[0], setSub: s[1], setName: names[s[0]] }
        const n = it.setItemID ? sid[it.setItemID] : undefined
        return n ? { ...it, setName: n } : it
      })
    }).then(async (items) => {
      const first = items[0]
      if (!first) return items
      if (first.slot !== 'hair' && first.slot !== 'face') {
        const dup = (await loadItemDups())[first.slot]
        return dup ? items.map((it) => (dup[it.id] ? { ...it, dupId: dup[it.id] } : it)) : items
      }
      if (first.colorGroup == null) return items
      const dup = (await loadBeautyDups())[first.slot] || {}
      return items.map((it) => (it.colorGroup != null && dup[it.colorGroup] != null ? { ...it, dupOf: dup[it.colorGroup] } : it))
    })
    slotCache.set(file, p)
    // 실패는 남기지 않는다 — 망이 한 번 끊겼다고 그 부위 목록이 새로고침 전까지 계속 비지 않게(다음에 부르면 다시 받는다)
    const mine = p
    mine.catch(() => { if (slotCache.get(file) === mine) slotCache.delete(file) })
  }
  return p
}
// 아이템 meta(동작마다의 프레임 — 하나에 객체 2천여 개)는 최근에 쓴 META_MAX 개만 둔다. 목록 카드가 카드마다 받으므로 끝없이 두면
// 목록을 넘길수록 힙이 자랐다(60쪽에 JS 힙 40 → 130MB, 렌더러 510MB — 실측). 밀려나도 브라우저 캐시에서 다시 읽는다.
// 입고 있는 것 · 미리보기 · 카드가 쓰는 meta 는 그쪽이 참조를 쥐고 있어 그대로 남는다.
const META_MAX = 160
const metaCache = new LRU<Promise<ItemMeta>>(META_MAX)
// 받는 중인 meta — 받는 동안 LRU 에서 밀려나도(카드가 한꺼번에 많이 부를 때) 같은 요청을 함께 쓴다.
// 왜: 밀려난 뒤 다시 부르면 첫 요청이 아직 브라우저 캐시에 들기 전이라 같은 파일을 망으로 한 번 더 받았다(운영 PC, 한 화면에 9 ~ 13건 — 실측)
const metaInflight = new Map<string, Promise<ItemMeta>>()
export function loadMeta(id: string): Promise<ItemMeta> {
  let p = metaCache.get(id) ?? metaInflight.get(id)
  // ⚠️ 실패한 결과는 캐시에 남기지 않는다. 라이딩 meta 는 목록(riding.json)이 경로를 등록해 줘야 찾을 수 있는데,
  //    그 전에 한 번 부르면 CDN 404 로 실패한다 — 실패까지 캐시하면 목록이 온 뒤에도 영영 안 나온다.
  if (!p) {
    const rel = ridingMetaUrl.get(id) ?? `meta/${id}.json`
    const made = pre<ItemMeta>(rel, () => fetch(url(rel)).then((r) => r.json())).then(fixSlotCodes)
    p = made
    made.catch(() => { if (metaCache.peek(id) === made) metaCache.delete(id) })
    metaInflight.set(id, made)
    const done = () => { if (metaInflight.get(id) === made) metaInflight.delete(id) }
    made.then(done, done)
  }
  if (metaCache.peek(id) !== p) metaCache.set(id, p)
  return p
}

// --- item effects (Effect/ItemEff.wz) ---
// 이펙트 부위(캐시 이펙트)의 목록. 목록의 아이템은 모두 이펙트가 있으므로 이 목록이 곧 그 색인이다 —
// effects/index.json(parser extract-effects 가 다시 쓴다)에 섞지 않고 여기서 합친다.
export const CASHFX_FILE = 'cashfx/list.json'
// 반지 부위(일루전 링)의 목록 — CDN rings/(parser scripts/ring-build.py). 카탈로그 index 밖이라 slotFile 이 고른다.
export const RING_FILE = 'rings/list.json'
// 의자 부위의 목록 — CDN chairs/(parser scripts/chair-build.py). 의자 그림도 이펙트(effects/<id>.json)라 이 목록의 id 를 이펙트 색인에 합친다.
export const CHAIR_FILE = 'chairs/list.json'
// 안드로이드 부위의 목록 — CDN androids/(parser scripts/android-build.py)
export const ANDROID_FILE = 'androids/list.json'
// 소울 부위의 목록 — CDN souls/(parser scripts/soul-build.py). 소울 이펙트도 이펙트(effects/<id>.json)라 이 목록의 id 를 이펙트 색인에 합친다
export const SOUL_FILE = 'souls/list.json'
// 펫 부위의 목록 — CDN pets/(parser scripts/pet-build.py). 펫 그림도 이펙트(effects/<id>.json, pos 5 = 펫 자리)라 이 목록의 id 를 이펙트 색인에 합친다
export const PET_FILE = 'pets/list.json'
let effectIndexPromise: Promise<Set<string>> | null = null
// Set of item ids (non-padded, as stored in ItemEff) that have an extracted effect.
export function loadEffectIndex(): Promise<Set<string>> {
  if (!effectIndexPromise) {
    effectIndexPromise = Promise.all([
      pre<string[]>('effects/index.json', () => fetch(url('effects/index.json'), FRESH).then((r) => (r.ok ? r.json() : []))).catch(() => [] as string[]),
      loadSlot(CASHFX_FILE).catch(() => [] as ListItem[]),
      // 의자 · 소울 · 펫 · 안드로이드(변신 모습 로이드의 Morph 그림) 부위가 없는 빌드(운영의 의자 — catalog.DEV_HOLD_CATS)는 받지 않는다
      ...[['chair', CHAIR_FILE], ['soul', SOUL_FILE], ['pet', PET_FILE], ['android', ANDROID_FILE]].map(([cat, f]) => (CATS.some((c) => c.id === cat) ? loadSlot(f).catch(() => [] as ListItem[]) : Promise.resolve([] as ListItem[]))),
    // 복제(dupId — 소울의 같은 생김새 아이템들)와 조립형 안드로이드(android 외형)는 이펙트 파일이 없다 — 복제는 대표로 읽힌다(ShopContext.toOriginal)
    ]).then(([ids, ...lists]) => new Set([...(ids as string[]), ...(lists as ListItem[][]).flat().filter((it) => !it.dupId && !it.android).map((it) => String(parseInt(it.id, 10)))]))
  }
  return effectIndexPromise
}
// 이펙트 · 파티클 규칙은 최근에 쓴 것만 둔다(목록 카드가 카드마다 받아, 캐시 이펙트 · 망토 목록을 넘길수록 끝없이 자랐다 — meta 와 같은 이유).
// 없는 것(404)은 null 로 기억하고, 받기 실패(망 끊김 · 5xx)는 기억하지 않는다 — 새로고침 전까지 그 이펙트가 빠지지 않게
const FX_MAX = 240
const fxGet = (r: Response) => (r.ok ? r.json() : r.status === 404 ? null : Promise.reject(new Error(String(r.status))))
const effectCache = new LRU<Promise<EffectMeta | null>>(FX_MAX)
// id may be padded (meta id "01104029") or bare ("1104029"); effects are keyed bare.
export function loadEffect(id: string): Promise<EffectMeta | null> {
  const bare = String(parseInt(id, 10))
  let p = effectCache.get(bare)
  if (!p) {
    const mine: Promise<EffectMeta | null> = fetch(url(`effects/${bare}.json`)).then(fxGet).catch(() => { if (effectCache.peek(bare) === mine) effectCache.delete(bare); return null })
    p = mine
    effectCache.set(bare, p)
  }
  return p
}

// --- 파티클(제네시스 무기의 붉은 파장 등 — parser scripts/extract-particles.cjs → CDN particles/) ---
// index = { 8자리 id: { 동작 키(stand1 · 30/stand1 …): [{ name, z, origin }] } }. 규칙 · 그림은 particles/<이름>.json.
let particleIndexPromise: Promise<Record<string, Record<string, ParticleSpot[]>>> | null = null
export function loadParticleIndex(): Promise<Record<string, Record<string, ParticleSpot[]>>> {
  if (!particleIndexPromise) particleIndexPromise = fetch(url('particles/index.json'), FRESH).then((r) => (r.ok ? r.json() : {})).catch(() => ({}))
  return particleIndexPromise
}
const particleCache = new LRU<Promise<ParticleDesc | null>>(FX_MAX)
export function loadParticle(name: string): Promise<ParticleDesc | null> {
  let p = particleCache.get(name)
  if (!p) {
    const mine: Promise<ParticleDesc | null> = fetch(url(`particles/${name}.json`)).then(fxGet).catch(() => { if (particleCache.peek(name) === mine) particleCache.delete(name); return null })
    p = mine
    particleCache.set(name, p)
  }
  return p
}
// 부유 아이템(별빛 걸음 · 이펙트 수면안대 등 — parser scripts/float-items.cjs → CDN effects/float.json, { 8자리 id: 값 }).
// 서기 때 원래의 흔들림에 위아래로 둥둥 뜨는 움직임을 더한다(PreviewModel).
let floatPromise: Promise<Record<string, number>> | null = null
export function loadFloatItems(): Promise<Record<string, number>> {
  if (!floatPromise) floatPromise = fetch(url('effects/float.json'), FRESH).then((r) => (r.ok ? r.json() : {})).catch(() => ({}))
  return floatPromise
}
// 무기가 '제 프레임으로 움직이는' 서기 동작(parser scripts/weapon-motion.py → CDN weapons/motion.json).
// 값 = { 동작 키: { 도는 레이어 이름: 프레임마다 [dx, dy] } } — 몸이 멈춘 '기본'에서 이 레이어만 프레임대로 돌리고(보정만큼 옮겨),
// 나머지 레이어(손에 든 무기 본체)는 첫 프레임 그림에 고정한다. 이펙트는 보정 0(원본대로 움직인다), 조각이 든 본체는 큰 덩어리를 제자리에 두는 보정.
export type WeaponMotion = Record<string, Record<string, Record<string, [number, number][]>>>
let weaponMotionPromise: Promise<WeaponMotion> | null = null
export function loadWeaponMotion(): Promise<WeaponMotion> {
  if (!weaponMotionPromise) weaponMotionPromise = fetch(url('weapons/motion.json'), FRESH).then((r) => (r.ok ? r.json() : {})).catch(() => ({}))
  return weaponMotionPromise
}

// 형상변이(Anima race) appearance parts (parser 레포의 scripts/extract-anima.cjs → CDN anima.json).
export interface AnimaPart { name: string; png: string; origin: Vec; map: Record<string, Vec>; z: string; islot: string | null; w: number; h: number }
export interface AnimaRace { node: string; name: string; parts: AnimaPart[] }
let animaPromise: Promise<AnimaRace[]> | null = null
export function loadAnima(): Promise<AnimaRace[]> {
  if (!animaPromise) animaPromise = pre<AnimaRace[]>('anima.json', () => fetch(url('anima.json'), FRESH).then((r) => (r.ok ? r.json() : []))).catch(() => [] as AnimaRace[])
  return animaPromise
}

export const spriteUrl = (pngRel: string) => url(pngRel)

// WZ-extracted grade badge icon (master/special/cash); 404 → text fallback in UI.
export const badgeUrl = (kind: string) => url(`badges/${kind}.png`)
// 마라벨, 스라벨 배지 — 원본(31×34)을 반으로 줄여 도트로 그리면 카드 자리(소수 px)에 따라 남는 도트가 달라져 M, S 가 가끔 뭉개졌다(사용자 지적).
// 그래서 빈 테두리를 잘라 30×32(2배)로 두고, 거기서 한 칸 걸러 고른 15×16(1배)을 따로 둔다(front public/badges). 화면에는 16px 높이로 그려
// 배율 100% 는 1배를, 200% 는 2배를 1:1 로 쓴다(소수 배율은 매끄럽게 줄인다 — list.module.css .labelBadge). 캐시 배지(13×13)는 CDN 그대로
export const labelBadgeImg = (kind: string): { src: string; srcSet?: string } =>
  kind === 'master' || kind === 'special' ? { src: `/badges/${kind}.png`, srcSet: `/badges/${kind}.png 1x, /badges/${kind}@2x.png 2x` } : { src: badgeUrl(kind) }
