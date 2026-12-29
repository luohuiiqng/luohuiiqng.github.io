import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import sharp from 'sharp'
import { createSettingsService, parseSettings } from '../server/settings.mjs'

const config = `export const siteConfig = {
  title: '站名', subtitle: '副标题', themeColor: {hue: 168, fixed: false},
  banner: {enable: flag()}, // 保留表达式和注释
}
export const profileConfig = {
  name: "作者", avatar: "/images/lake.svg", bio: "", links: []
}`
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'admin settings '))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  const root = join(dir, 'site'),
    stateDir = join(dir, 'local')
  mkdirSync(join(root, 'src/content/spec'), { recursive: true })
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.invalid')
  git('config', 'commit.gpgSign', 'false')
  writeFileSync(join(root, 'src/config.ts'), config)
  writeFileSync(join(root, 'src/content/spec/about.md'), '# 这里')
  git('add', '--', 'src/config.ts', 'src/content/spec/about.md')
  git('commit', '-qm', 'original')
  const open = () => createSettingsService({ root, stateDir })
  return { open, git, root, stateDir }
}

test('literal patches preserve unrelated expressions and reject computed fields', () => {
  const tpl = parseSettings(config)
  assert.equal(tpl.render(tpl.values), config)
  const next = tpl.render({ ...tpl.values, title: '改"名', hue: 225 })
  assert.equal(next, config.replace("'站名'", JSON.stringify('改"名')).replace('168', '225'))
  assert.throws(() => parseSettings(config.replace("'站名'", 'getTitle()')), /无法安全/)
})
test('site and about revisions survive restarts, remain separate and refuse stale writes', async (t) => {
  const { open, git, root } = fixture(t)
  const store = open(),
    original = store.get('site')
  const avatar = await store.upload(
    await sharp({ create: { width: 32, height: 30, channels: 3, background: '#085040' } })
      .png()
      .toBuffer()
  )
  const next = store.save({ ...original, title: '本地站名', avatar })
  const about = store.save({ ...store.get('about'), about: '# 本地介绍' })
  assert.equal(open().get('site').title, '本地站名')
  assert.throws(() => store.save(original), { status: 409 })
  assert.deepEqual(Object.keys(store.plan('about', about.version).files), ['src/content/spec/about.md'])
  const plan = store.plan('site', next.version)
  assert.deepEqual(Object.keys(plan.files), ['src/config.ts', 'public' + avatar])
  assert.equal(git('status', '--porcelain'), '')
  assert.throws(() => store.save({ ...next, avatar: '/images/../../secret.png' }), /头像/)
  assert.throws(() => store.avatar('/images/../../etc/passwd'), /头像/)
  writeFileSync(join(root, 'src/config.ts'), plan.files['src/config.ts'])
  git('commit', '-qm', 'updated', '--', 'src/config.ts')
  const sha = git('rev-parse', 'HEAD')
  store.onCommitted('site', next.version, sha)
  store.onCommitted('site', next.version, sha)
  assert.equal(store.get('site').modified, false)
  assert.equal(store.get('about').modified, true)
})
test('conflicting source edits and unsafe links cannot be published', (t) => {
  const { open, git, root } = fixture(t)
  const store = open()
  const site = store.save({
    ...store.get('site'),
    links: [{ name: 'bad', url: 'javascript:alert(1)', icon: 'fa6-solid:link' }],
  })
  assert.throws(() => store.plan('site', site.version), /链接/)
  const about = store.save({ ...store.get('about'), about: 'local' })
  writeFileSync(join(root, 'src/content/spec/about.md'), 'other')
  git('commit', '-qm', 'other version', '--', 'src/content/spec/about.md')
  assert.throws(() => store.plan('about', about.version), /仓库/)
  assert.equal(store.save(about, true).about, 'other')
})
