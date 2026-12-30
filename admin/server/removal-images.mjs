import { lstatSync, readdirSync, readFileSync, unlinkSync } from 'node:fs'
import { basename, dirname } from 'node:path'
import { imported, inside, matchesBlob, references } from './images.mjs'

const picture = /^[a-z0-9][a-z0-9._-]*\.(?:png|webp|jpe?g|gif|avif)$/i
const record = /^[dp]-[a-f0-9-]{24,36}$/
const stat = (file) => lstatSync(file, { throwIfNoEntry: false })

// Each private library is separate, even after a picture was copied or published.
// Only remove the editor's own file pairs. Never recursively delete a directory.
function privateFiles(stateDir, paths) {
  const files = []
  for (const path of new Set(paths)) {
    const [folder, id, name, ...extra] = path.split('/')
    if (folder !== 'assets' || !record.test(id) || !imported.test(name) || extra.length)
      throw new Error('本机附件路径无效。')
    for (const relative of [path, path + '.json']) {
      const file = inside(stateDir, relative)
      const current = stat(file)
      if (!current) continue
      if (!current.isFile()) throw new Error('本机附件类型异常，请先核对。')
      files.push(file)
    }
  }
  return files
}

export function finishRemovalImages({ stateDir }, local) {
  for (const file of privateFiles(stateDir, local)) unlinkSync(file)
}

// Ownership needs a positive match. Restrict it to the original repository
// version's own image folder, never a path supplied by an unsaved revision.
function candidates(plan) {
  const folders = new Set()
  const used = new Set()
  for (const item of plan.items) {
    if (!item.path) continue
    const original = plan.originals.get(item.path)
    const base = 'src/content/posts/' + original.slug
    folders.add(base + '/images')
    for (const path of references(original, false).keys()) {
      if (!path.startsWith('/')) used.add(dirname(original.path) + '/' + path)
    }
  }
  const remove = new Set()
  const kept = new Set()
  for (const path of plan.tree.keys()) {
    const name = basename(path)
    if (!folders.has(dirname(path)) || !picture.test(name)) continue
    // Old uploads may no longer be in the latest revision.
    if (used.has(path) || imported.test(name)) remove.add(path)
    else kept.add(path)
  }
  return { remove, kept }
}

// For *retaining* images err on the side of false matches. Search filenames
// even in HTML, reference definitions, and files the editor can't import.
function protectShared(root, plan, remove, kept) {
  const selected = new Set(plan.items.map((item) => item.id))
  const deleted = new Set(plan.items.map((item) => item.path).filter(Boolean))
  function protect(text) {
    const normalized = text
      .replace(/%([\da-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\([._-])/g, '$1')
      .toLowerCase()
    for (const path of remove) {
      if (!normalized.includes(basename(path).toLowerCase())) continue
      remove.delete(path)
      kept.add(path)
    }
  }
  for (const article of plan.originals.values()) {
    if (!deleted.has(article.path)) protect(article.raw + '\n' + article.image)
  }
  for (const article of plan.allItems.values()) {
    if (!selected.has(article.id)) protect([article.raw, article.image, article.body].join('\n'))
  }
  function scan(dir) {
    if (!remove.size) return
    for (const entry of readdirSync(inside(root, dir), { withFileTypes: true })) {
      const path = dir + '/' + entry.name
      if (entry.isDirectory()) scan(path)
      else if (
        !deleted.has(path) &&
        /\.(?:mdx?|mdoc|astro|svelte|html?|[cm]?[jt]sx?|css|json|ya?ml)$/i.test(path)
      ) {
        if (!entry.isFile()) throw new Error('无法安全检查引用，请先核对文件 ' + path)
        protect(readFileSync(inside(root, path), 'utf8'))
      }
    }
  }
  scan('src')
}

export function planRemovalImages({ root, stateDir }, plan) {
  const local = []
  if (plan.action !== 'purge') return { remove: [], kept: [], local }
  for (const { id } of plan.items) {
    if (!record.test(id)) throw new Error('文章编号无效。')
    const folder = 'assets/' + id
    const dir = inside(stateDir, folder)
    if (stat(dir)) {
      for (const name of readdirSync(dir)) {
        if (imported.test(name)) local.push(folder + '/' + name)
      }
    }
  }
  privateFiles(stateDir, local)
  const { remove, kept } = candidates(plan)
  if (remove.size) protectShared(root, plan, remove, kept)
  for (const path of remove) {
    try {
      const file = inside(root, path)
      if (stat(file)?.isFile() && matchesBlob(plan.tree.get(path), readFileSync(file))) continue
    } catch {
      // A link, missing file or unexpected file type must never be a deletion target.
    }
    remove.delete(path)
    kept.add(path)
  }
  return { remove: [...remove].sort(), kept: [...kept].sort(), local: local.sort() }
}
