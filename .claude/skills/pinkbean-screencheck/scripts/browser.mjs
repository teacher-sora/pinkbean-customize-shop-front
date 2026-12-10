// 크로미움 띄우기 — 이 스킬의 playwright 가 찾는 판이 없으면(다른 playwright 가 다른 판을 깔아 둔 PC) 깔려 있는 판을 찾아 쓴다.
// 왜: 스킬 package 의 playwright 는 판마다 정해진 크로미움 폴더(chromium_headless_shell-NNNN)만 찾아, 판이 다르면
//     "Executable doesn't exist" 로 멈췄다. 정식 해결은 이 폴더에서 `npx playwright install chromium` 이다(수백 MB).
import { createRequire } from 'module'
import { fileURLToPath } from 'url'
import fs from 'fs'
import os from 'os'
import path from 'path'
const here = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(path.join(here, '..', 'package.json'))
export const { chromium, devices } = require('playwright')

function installed() {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH || (process.platform === 'win32' ? path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright') : path.join(os.homedir(), '.cache', 'ms-playwright'))
  let dirs = []
  try { dirs = fs.readdirSync(root) } catch { return null }
  const pick = (prefix, rel) => dirs.filter((d) => d.startsWith(prefix)).sort().reverse().map((d) => path.join(root, d, ...rel)).find((p) => fs.existsSync(p))
  return process.platform === 'win32'
    ? pick('chromium_headless_shell-', ['chrome-headless-shell-win64', 'chrome-headless-shell.exe']) || pick('chromium-', ['chrome-win', 'chrome.exe']) || pick('chromium-', ['chrome-win64', 'chrome.exe'])
    : pick('chromium_headless_shell-', ['chrome-headless-shell-linux64', 'chrome-headless-shell']) || pick('chromium-', ['chrome-linux', 'chrome'])
}

export async function launch(o = {}) {
  try { return await chromium.launch(o) } catch (e) {
    if (!/Executable doesn't exist/.test(String(e))) throw e
    const exe = installed()
    if (!exe) throw e
    return chromium.launch({ ...o, executablePath: exe })
  }
}
