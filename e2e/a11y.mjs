// アクセシビリティの自動検査(axe)。架空データ(fixtures/)で作った dist/ を手元で配り、
// 主な画面をスマホ幅と PC 幅で開いて WCAG 2.2 AA の規則に当てる。
// 使い方:npm run build のあとに npm run a11y
// A11Y_REPORT_ONLY=1 のときは違反があっても成功で終わる(手元で一覧だけ見たいとき用。CI は違反で赤にする)
// 外への通信はしない(localhost だけを開く)。本物のデータは使わない(local-data/ があるときは止める)
import { appendFileSync, existsSync } from 'node:fs'
import { preview } from 'vite'
import { chromium } from 'playwright'
import { AxeBuilder } from '@axe-core/playwright'

if (existsSync('local-data')) {
  console.error('a11y:local-data/ がある環境では動かしません(本物のデータで作った dist/ を検査しないため)')
  process.exit(1)
}
if (!existsSync('dist/index.html')) {
  console.error('a11y:dist/ がありません。先に npm run build を実行してください')
  process.exit(1)
}

const ROUTES = [
  ['トップ', '#/home'],
  ['ジャンル', '#/genre/work'],
  ['記事', '#/item/2026-01-02-01'],
  ['公式情報', '#/feed'],
  ['脆弱性', '#/vuln'],
  ['脆弱性の詳細', '#/vuln/feed-007'],
  ['保存', '#/saved'],
  ['バックナンバー', '#/archive'],
  ['さがす', '#/search?q=AI'],
  ['設定', '#/settings'],
]
const VIEWPORTS = [
  ['スマホ', { viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true }],
  ['PC', { viewport: { width: 1280, height: 800 } }],
]
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

// CI(GitHub のランナー)は入っている Google Chrome を使う。手元は PW_CHROMIUM_PATH で場所を渡せる
const launchOptions = process.env.PW_CHROMIUM_PATH
  ? { executablePath: process.env.PW_CHROMIUM_PATH }
  : process.env.CI
    ? { channel: 'chrome' }
    : {}

const server = await preview({ preview: { port: 4173, strictPort: true, host: '127.0.0.1' }, logLevel: 'error' })
const base = 'http://127.0.0.1:4173/'
const browser = await chromium.launch(launchOptions)
const singleLine = (value) => value.replace(/[\r\n]/g, '')
const found = []
try {
  for (const [vpName, ctxOptions] of VIEWPORTS) {
    const context = await browser.newContext(ctxOptions)
    const page = await context.newPage()
    // 開くのは手元のサーバーだけ。ほかの宛先(フォント・画像の外部 URL など)は止める
    await page.route('**/*', (route) =>
      route.request().url().startsWith(base) ? route.continue() : route.abort(),
    )
    for (const [name, hash] of ROUTES) {
      await page.goto(base + hash, { waitUntil: 'networkidle' })
      await page.waitForTimeout(300)
      // 見本の ID の間違いで「見つかりません」の画面だけを検査しないよう、想定の画面が出たことを確かめる
      const notFound = await page.getByText(/見つかりません/).count()
      if (notFound > 0) throw new Error(`a11y:${vpName}・${name}(${hash})が「見つかりません」の画面になりました。見本の ID を確かめてください`)
      const result = await new AxeBuilder({ page }).withTags(TAGS).analyze()
      for (const v of result.violations) {
        found.push({
          where: `${vpName}・${name}`,
          id: singleLine(v.id),
          impact: singleLine(v.impact ?? ''),
          help: singleLine(v.help),
          nodes: v.nodes.map((n) => singleLine(n.target.join(' '))),
        })
      }
    }
    await context.close()
  }
} finally {
  await browser.close()
  await new Promise((resolve) => server.httpServer.close(resolve))
}

const lines = [`## アクセシビリティ検査(axe、${TAGS.join(' ')})`, '']
if (found.length === 0) {
  lines.push(`違反なし(${ROUTES.length} 画面 × ${VIEWPORTS.length} 幅)`)
} else {
  lines.push(`違反 ${found.length} 件(${ROUTES.length} 画面 × ${VIEWPORTS.length} 幅)`, '')
  lines.push('| 画面 | 規則 | 重さ | 内容 | 場所 |', '|---|---|---|---|---|')
  for (const f of found) {
    lines.push(`| ${f.where} | ${f.id} | ${f.impact} | ${f.help} | ${f.nodes.slice(0, 3).join('<br>')} |`)
  }
}
const text = lines.join('\n')
console.log(text)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n')
if (process.env.GITHUB_ACTIONS) {
  const level = process.env.A11Y_REPORT_ONLY === '1' ? 'warning' : 'error'
  for (const f of found) console.log(`::${level} title=axe ${f.id}::${f.where}:${f.help}`)
}

if (found.length > 0 && process.env.A11Y_REPORT_ONLY !== '1') process.exit(1)
