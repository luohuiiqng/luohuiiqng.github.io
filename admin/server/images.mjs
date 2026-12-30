import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import MarkdownIt from 'markdown-it'
import sharp from 'sharp'

const maxBytes = 20 * 1024 * 1024
const maxPixels = 40_000_000
const picture = /\.(png|webp|jpe?g|gif|avif)$/i
export const imported = /^img-[a-f0-9]{24}\.(webp|png)$/
const unsafe = /[\\:\p{Cc}]/u
const markdown = new MarkdownIt({ html: true })
// Parse unsafe protocols as tokens too, so validation can flag them instead of dropping them.
markdown.validateLink = () => true

// The caller owns the root. Check *each* component, including dangling links at the leaf.
export function inside(root, relative) {
  if (!lstatSync(root).isDirectory()) throw new Error('不能通过符号链接访问工作目录。')
  let target = root
  for (const part of relative.split('/')) {
    if (!part || part === '.' || part === '..' || unsafe.test(part)) throw new Error('路径不在允许的目录内。')
    target = join(target, part)
    if (lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink())
      throw new Error('不能通过符号链接读取或写入文件。')
  }
  return target
}

export function matchesBlob(blob, contents) {
  return (
    createHash(blob.length === 40 ? 'sha1' : 'sha256')
      .update('blob ' + Buffer.byteLength(contents) + '\0')
      .update(contents)
      .digest('hex') === blob
  )
}

function animatedPng(bytes) {
  for (let i = 8; i + 12 <= bytes.length; i += bytes.readUInt32BE(i) + 12) {
    const tag = bytes.toString('ascii', i + 4, i + 8)
    if (tag === 'acTL') return true
    if (tag === 'IDAT') break
  }
  return false
}

export async function encodeImage(bytes, lossless = false) {
  if (!Buffer.isBuffer(bytes) || bytes.length > maxBytes)
    throw new Error('每张图片不能超过 20 MiB，请先缩小图片。')
  const magic = bytes.toString('hex', 0, 8)
  if (
    !(
      magic.startsWith('ffd8ff') ||
      magic === '89504e470d0a1a0a' ||
      (magic.startsWith('52494646') && bytes.toString('ascii', 8, 12) === 'WEBP')
    )
  )
    throw new Error('仅支持静态 PNG、JPEG 和 WebP，请先转换图片格式。')
  const decoder = sharp(bytes, { limitInputPixels: maxPixels, failOn: 'error' })
  const meta = await decoder.metadata().catch((err) => {
    if (/pixel limit/i.test(err.message)) throw new Error('单图不能超过 4000 万像素，请先缩小图片。')
    throw new Error('图片已损坏或无法解码。')
  })
  if (
    !['png', 'jpeg', 'webp'].includes(meta.format) ||
    meta.pages > 1 ||
    (meta.format === 'png' && animatedPng(bytes))
  )
    throw new Error('请先将动图转换为静态 PNG、JPEG 或 WebP。')
  if (!meta.width || !meta.height || meta.width * meta.height > maxPixels)
    throw new Error('图片尺寸无效或超过 4000 万像素。')
  // Sharp auto-orients and strips EXIF/XMP by default when re-encoding.
  decoder.rotate()
  if (lossless || meta.hasAlpha) decoder.png()
  else decoder.resize(2560, 2560, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 85 })
  const { data, info } = await decoder.toBuffer({ resolveWithObject: true }).catch(() => {
    throw new Error('图片解码失败，请换一张完整的图片。')
  })
  return { data, width: info.width, height: info.height, ext: info.format, originalSize: bytes.length }
}

function localPath(src) {
  if (/^https?:\/\//i.test(src)) return ''
  let path
  try {
    path = decodeURIComponent(src.split(/[?#]/)[0]).replace(/^(\.\/)+/, '')
  } catch {
    throw new Error('图片地址的编码不正确')
  }
  if (
    !picture.test(path) ||
    path.startsWith('//') ||
    unsafe.test(path) ||
    path
      .replace(/^\//, '')
      .split('/')
      .some((part) => !part || part.startsWith('.'))
  )
    throw new Error('请使用文章目录下的图片，或完整的 https 图片网址')
  return path
}

// The editor's parser provides exact URL spans, including reference-style
// definitions. Rehoming a copy must leave code examples and prose intact.
export async function relocateImages(article, destinations) {
  if (!destinations.size) return
  const { markdownLanguage } = await import('@codemirror/lang-markdown')
  const replacement = (src) => {
    try {
      return destinations.get(localPath(src))
    } catch {
      return undefined
    }
  }
  if (article.image) article.image = replacement(article.image) || article.image
  const edits = []
  markdownLanguage.parser.parse(article.body).iterate({
    enter({ node, name }) {
      if (name !== 'Image' && name !== 'LinkReference') return
      const url = node.getChild('URL')
      if (!url) return
      const src = article.body.slice(url.from, url.to).replace(/^<|>$/g, '')
      const next = replacement(src)
      if (next) edits.push({ from: url.from, to: url.to, next })
    },
  })
  for (const { from, to, next } of edits.reverse())
    article.body = article.body.slice(0, from) + './' + next + article.body.slice(to)
}

export function references(article, strict) {
  const result = new Map()
  function add(src, line) {
    try {
      const path = localPath(src)
      if (!path) return
      const entry = result.get(path) || { count: 0, location: line ? `第 ${line} 行` : '封面' }
      if (line) entry.count++
      result.set(path, entry)
    } catch (error) {
      if (strict) throw new Error(`${line ? '第 ' + line + ' 行' : '封面'}图片地址无效：${error.message}。`)
    }
  }
  if (article.image) add(article.image, 0)
  function scan(tokens, start) {
    let line = start
    for (const token of tokens) {
      if (token.map) line = token.map[0] + 1
      if (token.type === 'image') add(token.attrGet('src'), line)
      else if (token.children) scan(token.children, line)
      if (token.type === 'softbreak' || token.type === 'hardbreak') line++
      if (strict && token.type.startsWith('html') && /<(?:img|picture|source)\b/i.test(token.content))
        throw new Error(`第 ${line} 行含 HTML 图片，请换用 Markdown 插图以核对引用。`)
    }
  }
  scan(markdown.parse(article.body, {}), 1)
  return result
}

const folder = (article) =>
  article.path && !article.path.endsWith('/index.md') ? article.slug + '/images/' : 'images/'

export function createImageStore({ root, stateDir }) {
  const assets = inside(stateDir, 'assets')
  mkdirSync(assets, { recursive: true, mode: 0o700 })
  const location = (id, name) => inside(stateDir, `assets/${id}/${name}`)

  function put(article, { data, width, height, ext, originalSize }) {
    const name = 'img-' + randomUUID().replaceAll('-', '').slice(0, 24) + '.' + ext
    const target = location(article.id, name)
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 })
    const opts = { flag: 'wx', mode: 0o600 }
    writeFileSync(target, data, opts)
    writeFileSync(target + '.json', JSON.stringify({ width, height, originalSize }), opts)
    return {
      name,
      path: folder(article) + name,
      width,
      height,
      size: data.length,
      originalSize,
      local: true,
      count: 0,
    }
  }

  // Only the files referenced by this exact snapshot are publishable. The library
  // additionally contains unused local copies, never arbitrary files under posts/.
  async function inspect(article, tree, { strict = false, library = true } = {}) {
    const refs = references(article, strict)
    const dir = inside(stateDir, 'assets/' + article.id)
    const entries = new Map()
    if (library && lstatSync(dir, { throwIfNoEntry: false })) {
      for (const name of readdirSync(dir).filter((name) => imported.test(name))) {
        const path = folder(article) + name
        if (!refs.has(path)) refs.set(path, { count: 0 })
      }
    }
    for (const [path, { count, location: label }] of refs) {
      const name = basename(path)
      const privateFile =
        imported.test(name) && path === folder(article) + name ? location(article.id, name) : null
      const isImported = privateFile && lstatSync(privateFile, { throwIfNoEntry: false })?.isFile()
      const repoPath = path.startsWith('/')
        ? 'public' + path
        : article.path
          ? dirname(article.path) + '/' + path
          : ''
      const tracked = repoPath && tree.has(repoPath)
      const original = repoPath && (tracked || article.status === 'source') ? inside(root, repoPath) : null
      const file = isImported ? privateFile : original
      const stat = file && lstatSync(file, { throwIfNoEntry: false })
      if (!stat?.isFile() || (!isImported && !tracked && article.status !== 'source')) {
        if (strict) throw new Error(`${label}找不到图片「${path}」，请重新插入或移除引用。`)
        continue
      }
      let meta
      if (isImported && lstatSync(location(article.id, name + '.json'), { throwIfNoEntry: false })) {
        meta = JSON.parse(readFileSync(location(article.id, name + '.json'), 'utf8'))
      } else {
        meta = await sharp(file, { limitInputPixels: maxPixels })
          .metadata()
          .catch(() => null)
      }
      if (!meta?.width || !meta?.height) {
        if (strict) throw new Error(`${label}图片「${name}」损坏，请重新插入。`)
        continue
      }
      if (strict && tracked) {
        const bytes = lstatSync(original, { throwIfNoEntry: false })?.isFile() && readFileSync(original)
        if (
          !bytes ||
          !matchesBlob(tree.get(repoPath), bytes) ||
          (isImported && !readFileSync(file).equals(bytes))
        )
          throw new Error(`图片「${name}」与仓库中的同名文件不同，请先核对。`)
      }
      const asset = {
        name,
        path,
        width: meta.width,
        height: meta.height,
        size: stat.size,
        originalSize: meta.originalSize,
        count,
        local: Boolean(isImported && !tracked),
      }
      entries.set(path, { asset, file, used: Boolean(label) })
    }
    return [...entries.values()]
  }

  async function find(article, tree, name) {
    const entries = await inspect(article, tree)
    const match =
      entries.find((item) => item.asset.path === name) ?? entries.find((item) => item.asset.name === name)
    if (!match) throw new Error('没有找到这张图片。')
    return match
  }

  function remove(article, item) {
    if (!item.asset.local) throw new Error('不能删除已发布的图片。')
    if (item.used) throw new Error('这张图片仍用在正文或封面中，请先移除引用并保存。')
    unlinkSync(location(article.id, item.asset.name))
    const meta = location(article.id, item.asset.name + '.json')
    if (lstatSync(meta, { throwIfNoEntry: false })) unlinkSync(meta)
  }
  return { put, inspect, find, remove }
}
