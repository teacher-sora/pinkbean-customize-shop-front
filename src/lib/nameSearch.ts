// 아이템 이름 검색(필터링) 매처.
//  - 공백 무시: "꼬마 버블리" ↔ "꼬마버블리"
//  - 한/영 자판 무관(en2ko): 영문 자판으로 친 검색어("Rhakqjqmf")를 두벌식으로 조합해 한글("꼬마버블리")로 바꿔 비교한다.
//  - ⚠️ 비교는 **음절 단위**다. 이름까지 키 입력열(ko2en)로 풀어 비교하면 음절 경계를 넘는 오탐이 난다
//    ("가방" = rkqkd 가 "모험가 바이퍼" = …rkqkdl… 에 걸린다).
//  - 조합 중인 마지막 글자는 느슨하게: "가ㅂ"·"가바"(→ 가방 입력 도중)는 "가방"에 걸린다(받침 넘김 완화는 안 함, 아래 참고).
//  - Shift 없이 친 영문 자판("rhakqjqmf")은 쌍자음·ㅒ·ㅖ 구분 없이 비교한다. 한글로 친 검색어는 정확히("고마"≠"꼬마").
//  - 영문이 섞인 이름("BTS", "007 가방")은 원문 대소문자 무시 비교도 함께 한다.
//  - 영문 이름 + 한글을 영문 자판으로 이어 친 검색어("vaud" · "v aud" · "V명")는 앞의 영문은 그대로, 뒤만 en2ko 로 바꿔 비교한다("v명" → "V 명찰 반지").
//    나누는 자리마다 이름에 그대로 들어 있어야 하므로 엉뚱한 조합은 걸리지 않는다.
//  - 순서(rank, 사용자 지시): 영문 앞부분이 낱말 하나로 들어맞은 이름("[BTS] V 가면", "V 명찰 반지") → 낱말 첫머리에 걸린 이름("Ver.2", "VIP")
//    → 낱말 가운데 걸린 이름("MVP", "Blavy") → en2ko 로만 걸린 이름. 같은 무리 안의 순서는 그대로다.

const CHO_KEYS = 'rRseEfaqQtTdwWczxvg'
const CHO_JAMO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'
const JUNG_JAMO = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ'
const JONG_JAMO = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ']
const VOWEL_KEYS: Record<string, string> = { k: 'ㅏ', o: 'ㅐ', i: 'ㅑ', O: 'ㅒ', j: 'ㅓ', p: 'ㅔ', u: 'ㅕ', P: 'ㅖ', h: 'ㅗ', y: 'ㅛ', n: 'ㅜ', b: 'ㅠ', m: 'ㅡ', l: 'ㅣ' }
const CONS_KEYS: Record<string, string> = Object.fromEntries([...CHO_KEYS].map((k, i) => [k, CHO_JAMO[i]]))
// 영문 대문자는 쌍자음/ㅒㅖ 외엔 소문자와 같은 키
for (const k of 'ABCDFGHIJKLMNSUVXYZ') { const l = k.toLowerCase(); if (CONS_KEYS[l]) CONS_KEYS[k] = CONS_KEYS[l]; else if (VOWEL_KEYS[l]) VOWEL_KEYS[k] = VOWEL_KEYS[l] }
const JUNG_COMBO: Record<string, string> = { 'ㅗㅏ': 'ㅘ', 'ㅗㅐ': 'ㅙ', 'ㅗㅣ': 'ㅚ', 'ㅜㅓ': 'ㅝ', 'ㅜㅔ': 'ㅞ', 'ㅜㅣ': 'ㅟ', 'ㅡㅣ': 'ㅢ' }
const JONG_COMBO: Record<string, string> = { 'ㄱㅅ': 'ㄳ', 'ㄴㅈ': 'ㄵ', 'ㄴㅎ': 'ㄶ', 'ㄹㄱ': 'ㄺ', 'ㄹㅁ': 'ㄻ', 'ㄹㅂ': 'ㄼ', 'ㄹㅅ': 'ㄽ', 'ㄹㅌ': 'ㄾ', 'ㄹㅍ': 'ㄿ', 'ㄹㅎ': 'ㅀ', 'ㅂㅅ': 'ㅄ' }
const JONG_SPLIT: Record<string, [string, string]> = Object.fromEntries(Object.entries(JONG_COMBO).map(([k, v]) => [v, [k[0], k[1]]]))

const syl = (cho: string, jung: string, jong = '') =>
  String.fromCharCode(0xac00 + CHO_JAMO.indexOf(cho) * 588 + JUNG_JAMO.indexOf(jung) * 28 + JONG_JAMO.indexOf(jong))

// 영문 자판 키 입력열 → 두벌식 조합 한글. 한글 키가 아닌 문자(숫자·기호)는 그대로 둔다.
export function en2ko(text: string): string {
  let out = ''
  let cho = '', jung = '', jong = ''
  const flush = () => {
    if (cho && jung) out += syl(cho, jung, jong)
    else out += cho + jung + jong
    cho = ''; jung = ''; jong = ''
  }
  for (const ch of text) {
    const v = VOWEL_KEYS[ch], c = CONS_KEYS[ch]
    if (v) {
      if (jong) {
        // 종성을 다음 음절 초성으로 넘긴다(겹받침이면 뒤 자음만).
        const split = JONG_SPLIT[jong]
        const moved = split ? split[1] : jong
        if (split) jong = split[0]; else jong = ''
        flush(); cho = moved; jung = v
      } else if (cho && !jung) jung = v
      else if (jung && JUNG_COMBO[jung + v]) jung = JUNG_COMBO[jung + v]
      else { flush(); jung = v }
    } else if (c) {
      if (cho && jung && !jong) {
        if (JONG_JAMO.includes(c)) jong = c; else { flush(); cho = c }
      } else if (jong && JONG_COMBO[jong + c]) jong = JONG_COMBO[jong + c]
      else { flush(); cho = c }
    } else { flush(); out += ch }
  }
  flush()
  return out
}

type Parts = { cho: number; jung: number; jong: number } | null
const partsOf = (ch: string): Parts => {
  const c = ch.charCodeAt(0) - 0xac00
  return c >= 0 && c <= 11171 ? { cho: Math.floor(c / 588), jung: Math.floor((c % 588) / 28), jong: c % 28 } : null
}

// Shift 없이 친 검색어용 정규화: 쌍자음 → 홑자음, ㅒ→ㅐ, ㅖ→ㅔ (이름·검색어 양쪽에 적용).
const LOOSE_CHO: Record<string, string> = { 'ㄲ': 'ㄱ', 'ㄸ': 'ㄷ', 'ㅃ': 'ㅂ', 'ㅆ': 'ㅅ', 'ㅉ': 'ㅈ' }
const LOOSE_JUNG: Record<string, string> = { 'ㅒ': 'ㅐ', 'ㅖ': 'ㅔ' }
const LOOSE_JONG: Record<string, string> = { 'ㄲ': 'ㄱ', 'ㅆ': 'ㅅ' }
function loosen(s: string): string {
  let out = ''
  for (const ch of s) {
    const p = partsOf(ch)
    if (p) {
      const cho = CHO_JAMO[p.cho], jung = JUNG_JAMO[p.jung], jong = JONG_JAMO[p.jong]
      out += syl(LOOSE_CHO[cho] || cho, LOOSE_JUNG[jung] || jung, LOOSE_JONG[jong] || jong)
    } else out += LOOSE_CHO[ch] || LOOSE_JUNG[ch] || ch
  }
  return out
}

// 조합 중인 마지막 글자 q 가 이름의 글자 n 과 맞는가.
function lastMatches(q: string, n: string | undefined): boolean {
  if (n === undefined) return false
  if (q === n) return true
  const pn = partsOf(n)
  if (!pn) return false
  const ci = CHO_JAMO.indexOf(q)
  if (ci >= 0) return pn.cho === ci // "가ㅂ" → "가방"
  const pq = partsOf(q)
  if (!pq || pq.cho !== pn.cho || pq.jung !== pn.jung) return false
  // ⚠️ 받침을 다음 글자 초성으로 넘겨 보는 완화("갑"→"가ㅂ…")는 하지 않는다 — "가방"이 "모험가 바이퍼"(가바ㅇ)에 걸린다.
  return pq.jong === 0 // "가바" → "가방"
}

function includesLoose(name: string, q: string): boolean {
  if (!q) return false
  const head = q.slice(0, -1), last = q[q.length - 1]
  for (let i = name.indexOf(head); i >= 0 && i + head.length < name.length; i = name.indexOf(head, i + 1)) {
    if (lastMatches(last, name[i + head.length])) return true
  }
  return false
}

const stripCache = new Map<string, { exact: string; loose: string; lower: string; lowerLoose: string }>()
function keysOf(name: string) {
  let k = stripCache.get(name)
  if (!k) { const exact = name.replace(/\s+/g, ''), lower = exact.toLowerCase(); k = { exact, loose: loosen(exact), lower, lowerLoose: loosen(lower) }; stripCache.set(name, k) }
  return k
}

// 검색어 → 이름 판정 함수. 빈 검색어면 null(필터 없음). rank = 순서 무리(작을수록 앞, 위 설명).
export type NameMatch = ((name: string) => boolean) & { rank: (name: string) => number }
const isWordCh = (c: string | undefined) => !!c && /[a-z0-9]/i.test(c)
export function nameMatcher(query: string): NameMatch | null {
  const raw = query.replace(/\s+/g, '')
  if (!raw) return null
  const latin = /[a-z]/i.test(raw)
  const ko = latin ? en2ko(raw) : raw
  // Shift 를 안 친 영문 자판 입력이면 쌍자음·ㅒ·ㅖ 구분 없이. 한글로 친 검색어는 정확히.
  const loose = latin && raw === raw.toLowerCase() ? loosen(ko) : null
  const lowerRaw = raw.toLowerCase()
  // 앞은 영문 그대로, 뒤는 en2ko(뒤에 영문 자판 글자가 있을 때만)
  const mixed: string[] = []
  if (latin) for (let i = 1; i < raw.length; i++) {
    const tail = raw.slice(i)
    if (!/^[a-z0-9]+$/i.test(raw.slice(0, i)) || !/[a-z]/i.test(tail)) continue
    mixed.push(lowerRaw.slice(0, i) + en2ko(tail))
  }
  const literal = (name: string) => {
    if (!latin) return false
    const k = keysOf(name)
    return k.lower.includes(lowerRaw) || mixed.some((m) => includesLoose(k.lower, m) || includesLoose(k.lowerLoose, loosen(m))) // 영문이 들어간 이름("BTS")은 원문 대소문자 무시
  }
  // 영문 앞부분 가운데 이름에 들어 있는 가장 긴 것이 낱말 경계에 걸리는 모양으로 무리를 정한다
  const head = (lowerRaw.match(/^[a-z0-9]+/) || [''])[0]
  const rank = (name: string) => {
    if (!literal(name)) return 3
    const low = name.toLowerCase()
    let best = 2
    for (let n = head.length; n > 0 && best === 2; n--) {
      const p = head.slice(0, n)
      let found = false
      for (let i = low.indexOf(p); i >= 0; i = low.indexOf(p, i + 1)) {
        found = true
        if (isWordCh(low[i - 1])) continue
        best = Math.min(best, isWordCh(low[i + n]) ? 1 : 0)
        if (best === 0) break
      }
      if (found) break
    }
    return best
  }
  const base = (name: string) => {
    const k = keysOf(name)
    if (includesLoose(k.exact, ko)) return true
    if (loose !== null && includesLoose(k.loose, loose)) return true
    return literal(name)
  }
  // 다른 이름(SEARCH_ALIAS): 검색어에 든 별칭을 원래 이름으로 바꾼 검색어로도 찾는다
  const alts = SEARCH_ALIAS.filter(([a]) => ko.includes(a)).map(([a, to]) => nameMatcher(ko.replace(a, to))).filter((m): m is NameMatch => !!m)
  if (!alts.length) return Object.assign(base, { rank })
  return Object.assign((name: string) => base(name) || alts.some((m) => m(name)), { rank: (name: string) => Math.min(rank(name), ...alts.map((m) => m.rank(name))) })
}
// 아이템 이름에 없는 부르는 이름 → 이름에 쓰인 글자(사용자 지시 — 오버워치 콜라보 D.Va 는 '디바' · '송하나' · '오버워치'로도 찾는다.
// '오버워치'는 콜라보 IP 이름표로도 걸리지만, 표시가 없는 D.Va 메카(라이딩)까지 찾게 여기에도 둔다. '힐데'는 단절의 집행자 — 힐데의 세트다.
// 원래 이름도 그대로 찾으므로 '위대한 힐데의 소울'은 이름으로, 나머지는 '단절의 집행자'로 걸린다(세트 이름도 같은 매처)
const SEARCH_ALIAS: [string, string][] = [['송하나', 'D.Va'], ['디바', 'D.Va'], ['오버워치', 'D.Va'], ['힐데', '단절의집행자']]

// 라벨 기수 검색(사용자 지시): '마라벨1기' · '마라벨 1' · '마스터라벨1' · 'akfkqpf1'(영문 자판) → 마라벨 1기, '스라벨161기' · '스페셜라벨161' → 스라벨 161기.
// 라벨 이름은 앞부분만 쳐도 된다: '마 5' · '마라 5' · '마스5' → 마라벨 5기, '스 5' · '스라5' → 스라벨 5기.
// 라벨 없이 기수만 친 것('5기' · '5rl' · '5 rl')은 마라벨 5기와 스라벨 5기 둘 다(label null) — 숫자만('5')은 아이템 이름이 많이 걸려 기수로 보지 않는다.
// 숫자 없이 라벨 이름의 앞부분만 친 것('마라' · '스라벨' · '마스터')은 gen 없이 — 그 라벨 아이템 전부를 이름 검색 결과의 맨 뒤에 붙인다.
// 기수는 아이템의 labelGen(core/data loadLabels). 붙이는 순서는 ShopContext 의 목록 검색이 정한다.
export type LabelQuery = { label: 'master' | 'special' | null; gen: number | null }
const LABEL_WORDS: [string, 'master' | 'special'][] = [['마라벨', 'master'], ['마스터라벨', 'master'], ['스라벨', 'special'], ['스페셜라벨', 'special']]
// 라벨 이름의 앞부분 — 조합 중인 마지막 글자도 느슨하게('마랍'은 아니고 '마ㄹ' · '스라' 처럼 — lastMatches)
const labelOf = (p: string) => LABEL_WORDS.find(([x]) => p.length <= x.length && x.startsWith(p.slice(0, -1)) && lastMatches(p[p.length - 1], x[p.length - 1]))?.[1] ?? null
export function labelQuery(query: string): LabelQuery | null {
  // 라벨 낱말에는 쌍자음이 없어 영문 자판 입력은 소문자로 읽는다(Caps Lock 으로 친 'AKFKQPF1' 도)
  const raw = query.replace(/\s+/g, '').toLowerCase()
  const ko = /[a-z]/.test(raw) ? en2ko(raw) : raw
  const m = ko.match(/^(\D*?)(\d+)(기|ㄱ)?$/) // 'ㄱ' = '기' 를 치는 도중
  if (m) {
    if (!m[1]) return m[3] ? { label: null, gen: +m[2] } : null
    const label = labelOf(m[1])
    return label ? { label, gen: +m[2] } : null
  }
  if (ko.length < 2) return null
  const label = labelOf(ko)
  return label ? { label, gen: null } : null
}

// 걸린 목록을 rank 무리 순으로(같은 무리 안의 순서는 그대로)
export function rankSort<T>(list: T[], match: NameMatch, nameOf: (x: T) => string): T[] {
  const g: T[][] = [[], [], [], []]
  for (const x of list) g[match.rank(nameOf(x))].push(x)
  return g.flat()
}
