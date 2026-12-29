import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, existsSync, renameSync, writeFileSync, mkdirSync } from 'node:fs'
import { inside, encodeImage } from './images.mjs'
import ts from 'typescript'
import sharp from 'sharp'

const configPath = 'src/config.ts',
  aboutPath = 'src/content/spec/about.md'
const avatarPattern = /^\/images\/avatar-[0-9a-f-]{36}\.webp$/
const invalid = () => {
  throw new Error('配置包含无法安全修改的表达式，请直接编辑 src/config.ts。')
}
const property = (obj, name) => {
  if (!obj || !ts.isObjectLiteralExpression(obj) || obj.properties.some((p) => ts.isSpreadAssignment(p)))
    invalid()
  const matches = obj.properties.filter((p) => p.name?.text === name)
  if (matches.length !== 1 || !ts.isPropertyAssignment(matches[0])) invalid()
  return matches[0].initializer
}
function literal(node) {
  if (ts.isStringLiteral(node)) return node.text
  if (ts.isNumericLiteral(node)) return Number(node.text)
  if (ts.isArrayLiteralExpression(node))
    return node.elements.map((element) => {
      if (!ts.isObjectLiteralExpression(element) || element.properties.length !== 3) invalid()
      return Object.fromEntries(['name', 'url', 'icon'].map((key) => [key, literal(property(element, key))]))
    })
  invalid()
}

// Patch literal spans only. Reprinting the whole AST would rewrite unrelated code.
export function parseSettings(text) {
  const source = ts.createSourceFile(configPath, text, ts.ScriptTarget.Latest, true)
  const objects = new Map(
    source.statements
      .filter(ts.isVariableStatement)
      .flatMap((s) => s.declarationList.declarations.map((d) => [d.name.getText(source), d.initializer]))
  )
  const site = objects.get('siteConfig'),
    profile = objects.get('profileConfig')
  const nodes = {
    title: property(site, 'title'),
    subtitle: property(site, 'subtitle'),
    hue: property(property(site, 'themeColor'), 'hue'),
    name: property(profile, 'name'),
    avatar: property(profile, 'avatar'),
    bio: property(profile, 'bio'),
    links: property(profile, 'links'),
  }
  const values = Object.fromEntries(Object.entries(nodes).map(([k, node]) => [k, literal(node)]))
  function render(fields) {
    let result = text
    const changes = Object.entries(nodes).filter(
      ([key]) => JSON.stringify(fields[key]) !== JSON.stringify(values[key])
    )
    for (const [key, node] of changes.sort((a, b) => b[1].pos - a[1].pos)) {
      if (key === 'links' && ts.getLeadingCommentRanges(text, node.pos)?.length) invalid()
      if (
        key === 'links' &&
        node
          .getText(source)
          .split('\n')
          .some((line) => /^\s*\/[/\*]/.test(line))
      )
        invalid()
      result = result.slice(0, node.getStart(source)) + JSON.stringify(fields[key]) + result.slice(node.end)
    }
    return result
  }
  return { values, render }
}
function validate(id, fields, base, final) {
  const result = {}
  for (const key of Object.keys(base)) {
    const value = fields[key]
    if (typeof value !== typeof base[key]) invalid()
    if (key === 'hue' && (!Number.isInteger(value) || value < 0 || value > 360))
      throw new Error('主题色应在 0 到 360 之间。')
    if (key === 'avatar' && value !== base.avatar && !avatarPattern.test(value))
      throw new Error('请重新选择头像文件。')
    if (key === 'links') {
      if (!Array.isArray(value) || value.length > 30) invalid()
      for (const link of value) {
        if (
          !link ||
          Object.keys(link).length !== 3 ||
          ['name', 'url', 'icon'].some((k) => typeof link[k] !== 'string')
        )
          invalid()
        if (
          final &&
          (!link.name.trim() ||
            !URL.canParse(link.url) ||
            !['http:', 'https:'].includes(new URL(link.url).protocol) ||
            !/^(fa6-brands|fa6-solid|fa6-regular|material-symbols):[a-z0-9-]+$/.test(link.icon))
        )
          throw new Error('请填写链接名称、完整的 HTTP(S) 地址并选择图标。')
      }
    }
    result[key] = value
  }
  if (final && id === 'site' && (!result.title.trim() || !result.name.trim()))
    throw new Error('请填写站名和署名。')
  return result
}
const hash = (text) => createHash('sha256').update(text).digest('hex')
const checkVersion = (a, b) => {
  if (a !== b)
    throw Object.assign(new Error('设置已在其他窗口更改，请备份当前输入后重新载入。'), { status: 409 })
}
export function createSettingsService({ root, stateDir }) {
  mkdirSync(stateDir, { recursive: true, mode: 0o700 })
  const folder = inside(stateDir, 'preferences')
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  function local(name) {
    return inside(folder, name)
  }
  const read = (file, ref = 'HEAD') =>
    execFileSync('git', ['show', ref + ':' + file], { cwd: root, maxBuffer: 20 * 1024 * 1024 })
  function load(id, ref = 'HEAD') {
    if (id !== 'site' && id !== 'about') throw new Error('未知设置项。')
    const path = id === 'site' ? configPath : aboutPath,
      text = read(path, ref).toString()
    const { values, render } =
      id === 'site' ? parseSettings(text) : { values: { about: text }, render: (d) => d.about }
    const file = local(id + '.json')
    const saved = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
    const base = hash(text)
    const version = saved?.version ?? parseInt(base.slice(0, 10), 16)
    const data = saved?.data ?? values
    const conflict = !!saved?.data && saved.base !== base
    return {
      path,
      file,
      saved,
      render,
      values,
      base,
      current: { ...data, id, version, modified: !!saved?.data, conflict },
    }
  }
  function write(row, version, data, base = row.base) {
    const tmp = local(randomUUID())
    writeFileSync(tmp, JSON.stringify({ base, version: version + 1, data }), { flag: 'wx', mode: 0o600 })
    renameSync(tmp, row.file)
  }
  function get(id) {
    return load(id).current
  }
  function save(fields, discard = false) {
    const row = load(fields.id)
    checkVersion(fields.version, row.current.version)
    const data = discard ? null : validate(fields.id, fields, row.values, false)
    write(
      row,
      fields.version,
      data && row.render(data) !== row.render(row.values) ? data : null,
      discard ? row.base : row.saved?.data ? row.saved.base : row.base
    )
    return get(fields.id)
  }
  async function upload(buffer) {
    const { data } = await encodeImage(buffer, true)
    const image = sharp(data)
    const name = 'avatar-' + randomUUID() + '.webp'
    writeFileSync(
      local(name),
      await image
        .rotate()
        .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 90 })
        .toBuffer(),
      { flag: 'wx', mode: 0o600 }
    )
    return '/images/' + name
  }
  function avatar(name) {
    if (avatarPattern.test(name) && existsSync(local(name.slice(8))))
      return readFileSync(local(name.slice(8)))
    if (name !== load('site').values.avatar || !/^\/images\/[\w.-]+\.(svg|png|jpe?g|webp)$/.test(name))
      throw new Error('找不到头像。')
    return read('public' + name)
  }
  function plan(id, version, preview) {
    const row = load(id)
    checkVersion(version, row.current.version)
    if (!preview && row.current.conflict)
      throw new Error('仓库中的设置已有更改。请导出本地设置，并重新载入仓库版本。')
    if (!preview && !row.current.modified) throw new Error('没有需要发布的设置修改。')
    const data = validate(id, row.current, row.values, true)
    const files = { [row.path]: Buffer.from(row.render(data)) }
    if (id === 'site' && data.avatar !== row.values.avatar)
      files['public' + data.avatar] = avatar(data.avatar)
    return {
      id,
      version,
      files,
      title: id === 'site' ? '站点与作者' : '关于页',
      action: 'settings',
      route: id === 'site' ? '/' : '/about/',
    }
  }
  function onCommitted(id, version, sha) {
    const row = load(id, sha)
    if (row.saved?.data && row.saved.base !== row.base && row.current.version >= version)
      write(row, row.current.version, row.current.version === version ? null : row.saved.data)
  }
  return { get, save, upload, avatar, plan, onCommitted }
}
