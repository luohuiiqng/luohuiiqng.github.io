import { createServer } from 'node:http'
import { randomBytes, createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, join, resolve, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdir, readFile, realpath } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { build } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { zipSync } from 'fflate'
import { createTwoFilesPatch } from 'diff'
import { createArticleService } from './articles.mjs'
import { createReleaseService } from './release.mjs'
import { createSettingsService } from './settings.mjs'
import { createPreviewHosts, mime } from './preview.mjs'

const admin = dirname(dirname(fileURLToPath(import.meta.url)))
const root = await realpath(dirname(admin))
const workspace = createHash('sha256').update(root).digest('hex').slice(0, 16)
const base = process.env.FUWARI_ADMIN_HOME || join(homedir(), 'Library/Application Support/Fuwari Admin')
const stateDir = resolve(base, workspace)
const host = '127.0.0.1',
  port = Number(process.env.FUWARI_ADMIN_PORT || 4310)
const origin = 'http://' + host + ':' + port,
  session = randomBytes(32).toString('hex')
const siteUrl = 'https://luohuiiqng.github.io/'
await mkdir(stateDir, { mode: 0o700, recursive: true })
if ((await realpath(stateDir)) !== stateDir || stateDir.startsWith(root + '/'))
  throw new Error('请将本地数据存放在项目外的真实目录。')

// Build in memory. Only the emitted files can be served, never a dev server
// with filesystem access, the user's .git directory or the project sources.
const bundle = await build({
  root: admin,
  configFile: false,
  envFile: false,
  publicDir: false,
  logLevel: 'error',
  plugins: [svelte({ configFile: false })],
  css: { postcss: { plugins: [] } },
  build: { write: false, reportCompressedSize: false, target: 'es2022' },
})
const ui = new Map(
  bundle.output.map((item) => ['/' + item.fileName, item.type === 'asset' ? item.source : item.code])
)
ui.set('/', String(ui.get('/index.html')).replace('ADMIN_SESSION', session))
ui.delete('/index.html')
ui.set('/lotus-portrait.webp', await readFile(join(root, 'public/images/lotus-portrait.webp')))

const articles = createArticleService({ root, stateDir })
const settings = createSettingsService({ root, stateDir })
const release = createReleaseService({
  root,
  stateDir,
  siteUrl,
  articles,
  onCommitted: ({ planId, version, action, sha }) =>
    action === 'settings'
      ? settings.onCommitted(planId, version, sha)
      : articles.onCommitted(planId, version, action, sha),
})
await release.recoverRemovals()
// Keep reads (including image requests) and autosaves out of the short window
// between changing HEAD and reconciling the private article records.
let articleQueue = Promise.resolve()
function accessArticles(fn) {
  const result = articleQueue.then(fn)
  articleQueue = result.catch(() => {})
  return result
}
const message = (text, status = 400) => Object.assign(new Error(text), { status })
async function makePlan({ id, version, action }, preview = false) {
  if (action === 'settings') return settings.plan(id, version, preview)
  if (!['publish', 'update', 'withdraw'].includes(action)) throw message('操作无效。')
  return accessArticles(() => articles.plan(id, version, preview ? 'preview' : action))
}

async function prepare(data) {
  if (data.action === 'withdraw' && !(await release.overview({ refresh: true })).verified)
    throw message('尚未核实线上版本，暂时不能撤下。请先核对线上状态。')
  const plan = await makePlan(data)
  const checked = await release.prepare(plan)
  const entries = checked.files.map((path) => {
    const bytes = plan.files[path]
    const item = { path, size: bytes.length }
    if (/\.(md|ts)$/.test(path)) {
      let previous = ''
      try {
        previous = execFileSync('git', ['show', checked.head + ':' + path], {
          cwd: root,
          stdio: ['ignore', 'pipe', 'ignore'],
          maxBuffer: 16 * 1024 * 1024,
        }).toString()
      } catch (error) {
        if (error.status !== 128) throw error
      }
      item.diff = createTwoFilesPatch(path, path, previous, bytes.toString(), '原文', '即将公开')
    } else item.image = 'data:' + mime[extname(path)] + ';base64,' + bytes.toString('base64')
    return item
  })
  entries.sort((a, b) => Number(!!a.image) - Number(!!b.image))
  return { ...checked, entries, title: plan.title }
}
let previews
async function articleApi(method, d, raw) {
  switch (method) {
    case 'list':
      return articles.list()
    case 'get':
      return articles.get(d.id)
    case 'baseline':
      return articles.baseline(d.id)
    case 'save':
      return articles.save(d)
    case 'create':
      return articles.create()
    case 'import':
      return articles.importSource(d.id)
    case 'trash':
      return articles.trash(d.id, d.version)
    case 'restore':
      return articles.restore(d.id, d.version)
    case 'prepareRemoval':
      return release.prepareRemoval(d)
    case 'applyRemoval':
      return release.applyRemoval(d)
    case 'discard':
      return articles.discard(d.id, d.version)
    case 'upload':
      return articles.upload(d.id, raw, d.lossless === 'true')
    case 'copy':
      return articles.copyImage(d.id, d.sourceId, d.name)
    case 'deleteImage':
      return articles.deleteImage(d.id, d.name)
    case 'export':
      return zipSync(await articles.exportFiles(d.id, d.version, d.article), { level: 0 })
    default:
      throw message('未找到对应操作。', 404)
  }
}
async function api(method, d, raw) {
  switch (method) {
    case 'prepareRemovalSync':
      return release.prepareRemovalSync()
    case 'syncRemovals':
      return release.syncRemovals(d)
    case 'previewSite':
      return previews.serve(await release.previewSite(), 0)
    case 'settings':
      return settings.get(d.id)
    case 'saveSettings':
      return settings.save(d)
    case 'discardSettings':
      return settings.save(d, true)
    case 'avatar':
      return settings.upload(raw)
    case 'preview':
      return previews.serve(await release.preview(await makePlan(d, true)), d.version)
    case 'closePreview':
      return previews.close(d.id)
    case 'overview':
      return release.overview({ refresh: d.refresh === true })
    case 'prepare':
      return prepare(d)
    case 'publish': {
      if (d.confirm !== true || !/^[\da-f-]{36}$/.test(d.token)) throw message('请先核对清单并确认发布。')
      return release.publish(d.token, await makePlan(d))
    }
    case 'history':
      return release.history({ refresh: d.refresh === true })
    case 'retry':
      return release.retry(d.id)
    default:
      return accessArticles(() => articleApi(method, d, raw))
  }
}

async function input(req, limit) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw message('文件过大。图片上限为 20 MiB，文字上限为 8 MiB。', 413)
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
const policy =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-src http://127.0.0.1:*; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Security-Policy', policy)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  function send(data, type = 'application/json; charset=utf-8', status = 200) {
    res.writeHead(status, { 'Content-Type': type })
    res.end(type.startsWith('application/json') ? JSON.stringify(data ?? null) : data)
  }
  try {
    if (req.headers.host !== host + ':' + port || (req.headers.origin && req.headers.origin !== origin))
      throw message('只允许本机同源请求。', 403)
    const url = new URL(req.url, origin)
    const path = url.pathname,
      query = Object.fromEntries(url.searchParams)
    if (req.method === 'GET') {
      if (ui.has(path)) return send(ui.get(path), mime[path === '/' ? '.html' : extname(path)])
      if (path !== '/api/image') throw message('页面不存在。', 404)
      if (query.s !== session) throw message('会话已失效。', 403)
      const bytes =
        query.id === 'avatar'
          ? settings.avatar(query.name)
          : await accessArticles(() => articles.asset(query.id, query.name))
      return send(bytes, mime[extname(query.name).toLowerCase()] || 'application/octet-stream')
    }
    if (req.method !== 'POST' || req.headers.origin !== origin || req.headers['x-admin-session'] !== session)
      throw message('会话已失效，请先备份未保存的内容，再刷新页面。', 403)
    if (!path.startsWith('/api/')) throw message('请求无效。')
    const method = path.slice(5)
    const file = ['upload', 'avatar'].includes(method)
    const body = await input(req, (file ? 20 : 8) * 1024 * 1024)
    const data = file ? query : JSON.parse(body.toString())
    const result = await api(method, data, body)
    send(result, method === 'export' ? 'application/zip' : undefined)
  } catch (error) {
    const text = error instanceof SyntaxError ? '请求格式不正确。' : error.message
    send(
      { message: text || '操作失败，请检查本机文件。' },
      undefined,
      error.status >= 400 && error.status <= 599 ? error.status : 400
    )
  }
})
server.on('error', (err) => {
  console.error(err.code === 'EADDRINUSE' ? '端口已被占用，请检查后台是否已启动。' : err.message)
  process.exit(1)
})
server.listen(port, host, async () => {
  previews = await createPreviewHosts(stateDir, origin)
  console.log('行远集 · 本地博客管理  ' + origin + '/')
})
async function end() {
  server.close()
  await previews?.clear()
  server.closeIdleConnections()
}
process.once('SIGINT', end)
process.once('SIGTERM', end)
