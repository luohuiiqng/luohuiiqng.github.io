import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname } from 'node:path'
import { pinyin } from 'pinyin-pro'
import { isAlias, parseDocument } from 'yaml'
import { createImageStore, encodeImage, inside, matchesBlob, relocateImages } from './images.mjs'

const posts = 'src/content/posts'
const noSeries = { series: '', seriesOrder: null }
const keys = ['title', 'published', 'updated', 'description', 'image', 'tags', 'category', 'series', 'seriesOrder']
const editable = [...keys, 'body', 'slug']
const removals = ['withdraw', 'trash', 'restore', 'purge']
const stamp = () => new Date().toISOString()
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date())
const hash = (data) => createHash('sha256').update(data).digest('hex')
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const maxSlugLength = 120
const validSlug = (str) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(str) && str !== 'index' && str.length <= maxSlugLength
const slugOf = (path) => path.slice(posts.length + 1).replace(/(\/index)?\.md$/, '')
const exists = (path) => lstatSync(path, { throwIfNoEntry: false })
const conflict = (message = '当前版本已变化，请先比较最新内容，再继续编辑。') => {
  throw Object.assign(new Error(message), { status: 409 })
}

function titleSlug({ title, id }, occupied) {
  const words = pinyin(title.trim().slice(0, 512).normalize('NFKC'), {
    type: 'array',
    toneType: 'none',
    nonZh: 'consecutive',
    v: true,
  })
  const base = words.join('-').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .match(/[a-z0-9]+/g)?.join('-') || 'post-' + hash(id).slice(0, 10)
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? '' : '-' + n
    const slug = base.slice(0, maxSlugLength - suffix.length).replace(/-$/, '') + suffix
    if (slug !== 'index' && !occupied.has(slug)) return slug
  }
}

function validDate(value) {
  if (!/^\d{4}-\d\d-\d\d$/.test(value)) return false
  const date = new Date(value)
  return Number.isFinite(+date) && date.toISOString().startsWith(value)
}

function validField(key, value) {
  if (key === 'tags') return Array.isArray(value) && value.every((v) => typeof v === 'string')
  // Keep temporary numeric input in autosaves. Preview and release require a positive integer.
  if (key === 'seriesOrder') return value === null || Number.isFinite(value)
  return typeof value === 'string'
}

function normalizeSeries(article) {
  article.series = article.series.trim()
  if (!article.series) article.seriesOrder = null
}

function split(raw) {
  const match = /^---[ \t]*(\r?\n)([\s\S]*?)^---[ \t]*(?:\r?\n|$)(?:\r?\n)?/m.exec(raw)
  if (!match || match.index !== 0) throw new Error('找不到以 --- 分隔的文章头部。')
  const [, eol, header] = match
  const doc = parseDocument(header)
  if (doc.errors.length || !Array.isArray(doc.contents?.items) || doc.contents.flow)
    throw new Error('文章头部的 YAML 格式无法安全读取。')
  const fields = doc.toJS({ maxAliasCount: 20 })
  const data = {}
  for (const key of keys) {
    const value = fields[key] ?? (key === 'tags' ? [] : key === 'seriesOrder' ? null : '')
    if (!validField(key, value)) throw new Error(`请检查文章头部的 ${key} 字段。`)
    data[key] = value
  }
  data.body = raw.slice(match[0].length)
  return { data, draft: fields.draft !== false, doc, header, eol, prefix: match[0] }
}

function fieldText(key, value) {
  return ['published', 'updated'].includes(key) && validDate(value) ? value : JSON.stringify(value)
}

// Replace only changed YAML values. In particular, withdrawing an article must
// never rewrite its body, comments, or any unrelated frontmatter.
function serialize(article, draft) {
  const fields = { ...article, draft }
  const managed = [...keys, 'draft']
  const omit = (key) =>
    (key === 'updated' && !fields.updated) || (Object.hasOwn(noSeries, key) && fields[key] === noSeries[key])
  if (!article.raw) {
    const header = managed
      .filter((key) => !omit(key))
      .map((key) => key + ': ' + fieldText(key, fields[key]))
      .join('\n')
    return `---\n${header}\n---\n\n${article.body}`
  }
  const { data, doc, header, eol, prefix } = split(article.raw)
  const changes = []
  let extra = ''
  for (const key of managed) {
    if (key === 'draft' ? doc.get(key) === fields[key] : eq(data[key], fields[key])) continue
    const pair = doc.contents.items.find((item) => item.key.value === key)
    if (!pair) {
      extra += key + ': ' + fieldText(key, fields[key]) + eol
      continue
    }
    if (!pair.value?.range || pair.value.anchor || isAlias(pair.value))
      throw new Error(`请先手动整理 YAML 字段 ${key}，无法安全更新。`)
    const [start, end] = pair.value.range
    if (omit(key)) {
      // Remove the newline only when there is no trailing comment to retain.
      changes.push([pair.key.range[0], header.startsWith(eol, end) ? end + eol.length : end, ''])
      continue
    }
    const old = header.slice(start, end)
    const space = header[start - 1] === ':' ? ' ' : ''
    changes.push([start, end, space + fieldText(key, fields[key]) + (old.endsWith('\n') ? eol : '')])
  }
  let newHeader = header
  for (const [from, to, value] of changes.sort((a, b) => b[0] - a[0]))
    newHeader = newHeader.slice(0, from) + value + newHeader.slice(to)
  const result = prefix.replace(header, () => newHeader + extra) + article.body
  const parsed = split(result)
  if (parsed.draft !== draft || keys.some((key) => !eq(parsed.data[key], fields[key])))
    throw new Error('无法无损更新文章头部，请检查 YAML 格式。')
  return result
}

function edited(current, input) {
  const next = { ...current }
  for (const key of editable) {
    if (Object.hasOwn(noSeries, key) && input[key] === undefined) continue
    const value = input[key]
    if (!validField(key, value)) throw new Error(`请检查 ${key} 字段。`)
    next[key] = value
  }
  normalizeSeries(next)
  if (current.path && current.slug !== input.slug) throw new Error('已发布文章的网址不能修改。')
  if (current.path) {
    const base = split(current.raw).data
    next.modified = Object.keys(base).some((key) => !eq(base[key], next[key]))
  }
  return next
}

function draft() {
  return {
    id: 'd-' + randomUUID(),
    version: 1,
    slug: '',
    path: '',
    raw: '',
    title: '',
    published: today(),
    updated: '',
    description: '',
    image: '',
    tags: [],
    category: '',
    ...noSeries,
    body: '',
    status: 'draft',
    editedAt: stamp(),
    modified: false,
    trashed: false,
  }
}

function fromFile(path, raw, sha, editedAt, source = false) {
  const { data, draft: hidden } = split(raw)
  return {
    id: (source ? 's-' : 'p-') + hash(path).slice(0, 24),
    version: 1,
    path,
    slug: slugOf(path),
    raw,
    baseSha: sha,
    ...data,
    status: source ? 'source' : hidden || data.published > today() ? 'withdrawn' : 'published',
    editedAt,
    modified: false,
    trashed: false,
  }
}

function currentVersion(item, version) {
  if (item.version !== version) conflict()
  if (item.status === 'source') throw new Error('请先导入本机草稿箱。')
}

export function createArticleService({ root, stateDir }) {
  mkdirSync(stateDir, { recursive: true, mode: 0o700 })
  if (!exists(stateDir).isDirectory()) throw new Error('草稿目录不安全。')
  const directory = inside(stateDir, 'articles')
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const images = createImageStore({ root, stateDir })
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 32 * 1024 ** 2,
      encoding: 'utf8',
    })
  const recordPath = (id) => {
    if (!/^[dp]-[a-f0-9-]{24,36}$/.test(id)) throw new Error('草稿编号无效。')
    return inside(stateDir, 'articles/' + id + '.json')
  }
  function readRecord(file) {
    const item = JSON.parse(readFileSync(file, 'utf8'))
    // Older local revisions can already contain hand-authored series fields in their original YAML.
    if (item.series === undefined || item.seriesOrder === undefined) {
      const original = item.raw ? split(item.raw).data : noSeries
      if (item.series === undefined) item.series = original.series
      if (item.seriesOrder === undefined) item.seriesOrder = original.seriesOrder
    }
    return item
  }
  function persist(item) {
    const target = recordPath(item.id)
    const tmp = inside(stateDir, 'articles/' + randomUUID() + '.tmp')
    const { conflict: _, ...record } = item
    writeFileSync(tmp, JSON.stringify(record), { flag: 'wx', mode: 0o600, flush: true })
    renameSync(tmp, target)
    return item
  }
  function trackedFiles(sha) {
    const tree = new Map()
    for (const record of git('ls-tree', '-rz', sha, '--', posts, 'public').split('\0')) {
      const fields = /^100(?:644|755) blob ([a-f0-9]+)\t(.+)$/.exec(record)
      if (fields) tree.set(fields[2], fields[1])
    }
    return tree
  }

  // Read HEAD and the actual working files separately. An untracked/ignored
  // Markdown file can be copied, but is never the target of a new publication.
  function snapshot() {
    const items = new Map()
    const originals = new Map()
    const byPath = new Map()
    for (const name of readdirSync(directory).filter((name) => name.endsWith('.json'))) {
      const item = readRecord(recordPath(name.slice(0, -5)))
      items.set(item.id, item)
      if (item.path) byPath.set(item.path, item)
    }
    const sha = git('rev-parse', 'HEAD').trim()
    const tree = trackedFiles(sha)
    const files = new Set(
      [...tree.keys()].filter((path) => path.startsWith(posts + '/') && path.endsWith('.md'))
    )
    const folder = inside(root, posts)
    if (exists(folder))
      for (const entry of readdirSync(folder, { withFileTypes: true })) {
        if (entry.isFile() && entry.name.endsWith('.md')) files.add(posts + '/' + entry.name)
        if (entry.isDirectory() && exists(inside(root, posts + '/' + entry.name + '/index.md'))?.isFile())
          files.add(posts + '/' + entry.name + '/index.md')
      }
    for (const path of files) {
      const file = inside(root, path)
      const stat = exists(file)
      const working = stat?.isFile() ? readFileSync(file, 'utf8') : null
      const editedAt = stat?.mtime.toISOString() || stamp()
      const blob = tree.get(path)
      const matches = blob && working !== null && matchesBlob(blob, working)
      if (blob) {
        const raw = matches ? working : git('cat-file', 'blob', blob)
        const original = fromFile(path, raw, sha, editedAt)
        originals.set(path, original)
        const saved = byPath.get(path)
        let item = saved || original
        if (saved && saved.raw !== raw && !saved.modified) {
          item = persist({ ...original, id: saved.id, version: saved.version + 1, commits: saved.commits })
        }
        item.conflict = !matches || item.raw !== raw
        items.set(item.id, item)
      }
      if (!matches && working !== null && validSlug(slugOf(path))) {
        try {
          const source = fromFile(path, working, '', editedAt, true)
          items.set(source.id, source)
        } catch {
          // Unrelated, malformed local Markdown must not block access to valid drafts.
        }
      }
    }
    for (const item of byPath.values()) if (!originals.has(item.path)) item.conflict = true
    return { items, originals, tree }
  }

  function lookup(id, data = snapshot()) {
    const item = data.items.get(id)
    if (!item) throw new Error('没有找到这篇文章。')
    return { ...data, item }
  }
  async function view(item, tree) {
    const { raw: _raw, baseSha: _base, commits: _history, ...article } = item
    article.images = (await images.inspect(item, tree)).map((entry) => entry.asset)
    return article
  }
  async function list() {
    const { items, tree } = snapshot()
    return Promise.all([...items.values()].map((item) => view(item, tree)))
  }
  async function get(id) {
    const { item, tree } = lookup(id)
    if (item.path && item.status !== 'source' && !exists(recordPath(id))) persist(item)
    return view(item, tree)
  }
  async function baseline(id) {
    const { item, originals, tree } = lookup(id)
    const original = originals.get(item.path)
    return original ? view({ ...original, id, version: item.version }, tree) : null
  }
  async function save(article) {
    const { item, tree } = lookup(article.id)
    currentVersion(item, article.version)
    if (item.trashed) throw new Error('请先从回收站恢复文章。')
    const next = edited(item, article)
    next.version++
    next.editedAt = stamp()
    return view(persist(next), tree)
  }
  async function create() {
    return view(persist(draft()), new Map())
  }
  async function move(id, version, trashed) {
    const { item, tree } = lookup(id)
    currentVersion(item, version)
    if (item.path) throw new Error('只能在本机回收站中移动未发布的草稿。')
    return view(persist({ ...item, trashed, version: version + 1, editedAt: stamp() }), tree)
  }

  function removalPlan(action, targets) {
    if (!removals.includes(action)) throw new Error('操作无效。')
    if (!Array.isArray(targets) || !targets.length) throw new Error('请先选择文章。')
    const data = snapshot()
    const { tree, originals, items: allItems } = data
    const fromTrash = action === 'restore' || action === 'purge'
    const ids = new Set()
    const selectedPaths = new Set()
    const files = {}
    const items = targets.map((target) => {
      if (typeof target?.id !== 'string' || !Number.isSafeInteger(target.version))
        throw new Error('请核对所选文章及版本。')
      if (ids.has(target.id)) throw new Error('请勿重复选择同一篇文章。')
      ids.add(target.id)
      const { item } = lookup(target.id, data)
      currentVersion(item, target.version)
      recordPath(item.id)
      if (item.conflict) conflict('工作区或仓库已有其他修改，请先比较原文。')
      if (fromTrash !== item.trashed)
        throw new Error(fromTrash ? '请先将文章移入回收站。' : '文章已在回收站。')
      if (action === 'withdraw' && item.status !== 'published') throw new Error('只有已发布的文章可以撤下。')
      // Local drafts can have unfinished or empty slugs. Never derive paths from them.
      if (!item.path) {
        if (item.status !== 'draft') conflict('找不到对应的仓库文章。')
        return item
      }
      if (selectedPaths.has(item.path)) conflict('所选文章存在重复路径，请核对。')
      selectedPaths.add(item.path)
      const base = posts + '/' + item.slug
      const paths = [base + '.md', base + '/index.md']
      const original = originals.get(item.path)
      if (!validSlug(item.slug) || !paths.includes(item.path) || !original || item.raw !== original.raw)
        conflict('无法核对文章路径或原文，请先刷新。')
      const other = paths.find((path) => path !== item.path)
      if (tree.has(other) || exists(inside(root, other))) conflict('文章网址有重复文件，请先核对。')
      if (fromTrash && original.status !== 'withdrawn') conflict('原文仍在发布中，请先核对。')
      if (action === 'purge') files[item.path] = null
      else if (!fromTrash) {
        // A scheduled post can be hidden today but go live tomorrow.
        const hidden = serialize(original, true)
        if (hidden !== original.raw) files[item.path] = Buffer.from(hidden)
      }
      return item
    })
    return { action, items, files, tree, originals, allItems }
  }

  // Apply the private half only after verifying the entire batch. Replaying the
  // same operation after a crash must not overwrite a newer edit or resurrect a draft.
  function finishRemoval({ action, items }, sha) {
    if (!removals.includes(action)) throw new Error('操作无效。')
    if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sha)) throw new Error('提交编号无效。')
    const tree = items.some((item) => item.path) && trackedFiles(sha)
    const changes = []
    for (const item of items) {
      const file = recordPath(item.id)
      const current = exists(file) && readRecord(file)
      const { conflict: _, ...record } = item
      if (action === 'purge') {
        if (item.path && tree.has(item.path)) conflict('原文尚未从本地仓库删除。')
        if (!current) continue
        if (!item.trashed || !eq(current, record)) conflict()
        changes.push(() => unlinkSync(file))
        continue
      }
      const next = { ...record, version: item.version + 1, trashed: action === 'trash', editedAt: stamp() }
      if (item.path) {
        // Only the draft flag changed in Git. Retain all fields of the private revision.
        const original = fromFile(item.path, item.raw, sha, item.editedAt)
        next.raw = action === 'restore' ? item.raw : serialize(original, true)
        const blob = tree.get(item.path)
        if (!blob || !matchesBlob(blob, next.raw)) conflict('提交的文章与确认时的内容不一致。')
        next.status = 'withdrawn'
        next.baseSha = sha
        if (next.raw !== item.raw) next.commits = [...(item.commits || []), sha]
      }
      if (current) {
        if (current.version === next.version && current.trashed === next.trashed && current.raw === next.raw)
          continue
        if (!eq(current, record)) conflict()
      } else if (!item.path || item.version !== 1 || item.trashed || item.modified) conflict()
      changes.push(() => persist(next))
    }
    for (const apply of changes) apply()
  }

  async function duplicate(item, tree, trashed) {
    const copy = { ...draft(), ...split(item.raw).data, raw: item.raw, trashed }
    for (const key of editable) if (key !== 'slug') copy[key] = item[key]
    const destinations = new Map()
    for (const { asset, file, used } of await images.inspect(item, tree)) {
      if (asset.path.startsWith('/') || (!used && !trashed)) continue
      const bytes = readFileSync(file)
      const img = images.put(
        copy,
        asset.local
          ? { data: bytes, ...asset, ext: asset.name.split('.').pop() }
          : await encodeImage(bytes, true)
      )
      destinations.set(asset.path, img.path)
    }
    await relocateImages(copy, destinations)
    return copy
  }
  async function importSource(id) {
    const { item, tree } = lookup(id)
    if (item.status !== 'source') throw new Error('请从手写文件中选择要导入的文章。')
    return view(persist(await duplicate(item, tree, false)), tree)
  }
  async function discard(id, version) {
    const { item, tree } = lookup(id)
    currentVersion(item, version)
    if (item.trashed) throw new Error('请先从回收站恢复文章。')
    if (!item.path || !item.modified) throw new Error('没有可以放弃的本地修订。')
    const copy = await duplicate(item, tree, true)
    const { item: current, originals } = lookup(id)
    currentVersion(current, version)
    const original = originals.get(item.path)
    if (!original) conflict('原文已被移除，请先导出本地修改。')
    persist(copy)
    return view(persist({ ...original, id, version: version + 1, commits: current.commits }), tree)
  }

  function writable(id) {
    const { item } = lookup(id)
    if (item.trashed || item.status === 'source') throw new Error('请先恢复文章或导入本机草稿。')
    return item
  }
  async function upload(id, bytes, lossless) {
    writable(id)
    const processed = await encodeImage(bytes, lossless)
    return images.put(writable(id), processed)
  }
  async function image(id, name) {
    const { item, tree } = lookup(id)
    return images.find(item, tree, name)
  }
  async function asset(id, name) {
    return readFileSync((await image(id, name)).file)
  }
  async function copyImage(id, sourceId, name) {
    const { asset, file } = await image(sourceId, name)
    writable(id)
    if (id === sourceId) return asset
    const data = readFileSync(file)
    const encoded = asset.local
      ? { data, ...asset, ext: asset.name.split('.').pop() }
      : await encodeImage(data, false)
    return images.put(writable(id), encoded)
  }
  async function deleteImage(id, name) {
    const before = writable(id)
    const entry = await image(id, name)
    currentVersion(writable(id), before.version)
    images.remove(before, entry)
  }

  async function exportFiles(id, version, unsaved) {
    const { item, tree } = lookup(id)
    if (!unsaved) currentVersion(item, version)
    const copy = unsaved ? edited(item, unsaved) : item
    const files = { [basename(copy.path || 'index.md')]: Buffer.from(serialize(copy, true)) }
    for (const { asset, file, used } of await images.inspect(copy, tree))
      if (used && !asset.path.startsWith('/')) files[asset.path] = readFileSync(file)
    return files
  }

  function automaticSlug(article, items, tree) {
    const occupied = new Set()
    for (const other of items.values()) {
      if (!other.trashed && other.slug) occupied.add(other.slug)
    }
    // Reserve names even for ignored files, links, malformed posts and locally deleted HEAD files.
    const reserve = (name) => occupied.add(name.toLowerCase().replace(/\.md$/, ''))
    for (const path of tree.keys()) {
      if (path.startsWith(posts + '/')) reserve(path.slice(posts.length + 1).split('/')[0])
    }
    const folder = inside(root, posts)
    if (exists(folder)) readdirSync(folder).forEach(reserve)
    return titleSlug(article, occupied)
  }

  async function plan(id, version, action) {
    const { item, originals, items, tree } = lookup(id)
    currentVersion(item, version)
    if (item.trashed || !['publish', 'update', 'withdraw', 'preview'].includes(action))
      throw new Error('当前草稿状态不允许此操作。')
    const preview = action === 'preview'
    const withdraw = action === 'withdraw'
    if (!preview && item.conflict) conflict('工作区或仓库已有其他修改，请先比较原文。')
    if (withdraw && item.status !== 'published') throw new Error('只有已发布的文章可以撤下。')
    if (action === 'update' && !item.path) throw new Error('请选择首次发布。')
    // Withdrawal uses the actual repository version, never fields from a private revision.
    const article = { ...(withdraw ? originals.get(item.path) : item) }
    if (!withdraw) {
      normalizeSeries(article)
      if (article.seriesOrder !== null && (!Number.isSafeInteger(article.seriesOrder) || article.seriesOrder < 1))
        throw new Error('请将专栏顺序设为正整数，或留空自动排序。')
    }
    if (preview) {
      if (!item.path && !validSlug(article.slug)) article.slug = 'local-draft-' + hash(id).slice(0, 10)
      if (!article.title.trim()) article.title = '未命名文章'
      if (!validDate(article.published) || article.published > today()) article.published = today()
    }
    if (!article.title.trim()) throw new Error('请填写文章标题。')
    if (!validDate(article.published) || (article.updated && !validDate(article.updated)))
      throw new Error('请检查发布日期和更新日期，格式为 YYYY-MM-DD。')
    if (!preview && article.published > today())
      throw new Error(`请在北京时间 ${article.published} 或之后发布。`)
    if (article.tags.some((tag) => !tag.trim())) throw new Error('请删除空白标签。')
    // Review and confirmation rebuild the same plan. Only onCommitted fixes the URL in the draft.
    if (action === 'publish' && !item.path && !article.slug.trim())
      article.slug = automaticSlug(article, items, tree)
    const slug = article.slug
    if (!validSlug(slug))
      throw new Error('网址标识仅支持小写英文和数字，单词间可用单个短横线连接，最多 120 个字符，不能使用 index。新文章可留空自动生成。')
    const base = posts + '/' + slug
    const path = article.path || base + '/index.md'
    for (const candidate of [base + '.md', base + '/index.md']) {
      const file = inside(root, candidate)
      if (candidate !== item.path && (tree.has(candidate) || exists(file)))
        throw new Error('这个网址已有文章或本地文件，请换一个网址标识。')
    }
    if (
      !item.path &&
      !preview &&
      [...items.values()].some((other) => other.id !== id && !other.trashed && other.slug === slug)
    )
      throw new Error('这个网址与另一篇文章重复，请修改网址标识。')
    const files = { [path]: Buffer.from(serialize(article, withdraw)) }
    if (!withdraw) {
      const referenced = await images.inspect(article, tree, { strict: true, library: false })
      for (const { asset, file } of referenced) {
        if (!asset.local) continue
        const dest = dirname(path) + '/' + asset.path
        if (exists(inside(root, dest))) throw new Error(`目标图片「${asset.name}」已存在，不能覆盖。`)
        files[dest] = readFileSync(file)
      }
    }
    return {
      id,
      version,
      title: article.title,
      route: '/posts/' + slug + '/',
      files,
      action: preview ? (item.path ? 'update' : 'publish') : action,
    }
  }

  async function onCommitted(id, version, action, sha) {
    if (!/^[a-f0-9]{40,64}$/.test(sha)) throw new Error('提交编号无效。')
    const file = recordPath(id)
    if (!exists(file)) return
    const item = readRecord(file)
    if (item.commits?.includes(sha)) return
    const changed = git('diff-tree', '--root', '--no-commit-id', '--name-only', '-r', '-z', sha, '--', posts)
      .split('\0')
      .filter((path) => path.endsWith('.md'))
    if (changed.length !== 1 || (item.path && changed[0] !== item.path))
      throw new Error('提交中的文章路径不一致，请核对发布记录。')
    const [path] = changed
    const raw = git('show', sha + ':' + path)
    const original = fromFile(path, raw, sha, item.editedAt)
    const next = { ...original, version: item.version, id, commits: [...(item.commits || []), sha] }
    // A new revision might have been saved while Git was committing the snapshot.
    if (item.version !== version || action === 'withdraw') persist(edited(next, { ...item, slug: next.slug }))
    else persist(next)
  }

  return {
    list,
    get,
    create,
    save,
    baseline,
    importSource,
    discard,
    upload,
    copyImage,
    deleteImage,
    asset,
    plan,
    removalPlan,
    finishRemoval,
    exportFiles,
    onCommitted,
    trash: (id, version) => move(id, version, true),
    restore: (id, version) => move(id, version, false),
  }
}
