import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import sharp from 'sharp'
import { createArticleService } from '../server/articles.mjs'
import { finishRemovalImages, planRemovalImages } from '../server/removal-images.mjs'

const posts = 'src/content/posts/'
const folder = posts + 'note/images/'
const raw = (body, image = '') =>
  '---\ntitle: 示例\npublished: 2020-01-01\ndraft: true\nimage: "' + image + '"\n---\n\n' + body
const picture = await sharp({ create: { width: 8, height: 8, channels: 3, background: 'red' } })
  .webp()
  .toBuffer()

function fixture(t, files) {
  const dir = mkdtempSync(join(tmpdir(), 'admin pictures '))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const root = join(dir, 'repo')
  const stateDir = join(dir, 'private')
  function put(path, contents) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), contents)
  }
  for (const [path, contents] of Object.entries(files)) put(path, contents)
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Author')
  git('config', 'user.email', 'testing@example.invalid')
  git('add', '--', ...Object.keys(files))
  git('commit', '--no-gpg-sign', '-qm', 'fixture')
  const service = createArticleService({ root, stateDir })
  function purge(...items) {
    const trash = service.removalPlan('trash', items)
    service.finishRemoval(trash, git('rev-parse', 'HEAD'))
    return service.removalPlan(
      'purge',
      items.map(({ id, version }) => ({ id, version: version + 1 }))
    )
  }
  return { root, stateDir, service, put, purge }
}

test('only original article images and editor uploads in the selected folders can be removed', async (t) => {
  const cover = folder + 'cover-note.webp'
  const upload = folder + 'img-' + 'a'.repeat(24) + '.png'
  const second = posts + 'other/images/other.webp'
  const f = fixture(t, {
    [posts + 'note.md']: raw('![](/images/header.webp)\n![](./shared.webp)', 'note/images/cover-note.webp'),
    [posts + 'other/index.md']: raw('![正文][n]\n\n[n]: ./images/other.webp'),
    [cover]: picture,
    [second]: picture,
    [upload]: picture,
    [folder + 'untouched.webp']: picture,
    [folder + 'untouched.txt']: 'keep',
    [posts + 'shared.webp']: picture,
    'public/images/header.webp': picture,
  })
  const articles = await f.service.list()
  const note = articles.find((post) => post.slug === 'note')
  const revised = await f.service.save({ ...note, image: 'note/images/untouched.webp', body: '' })
  const plan = f.purge(
    revised,
    articles.find((post) => post.slug === 'other')
  )
  assert.deepEqual(planRemovalImages(f, plan), {
    remove: [cover, upload, second].sort(),
    kept: [folder + 'untouched.webp'],
    local: [],
  })
  assert.equal(existsSync(join(f.root, cover)), true)
  assert.deepEqual(planRemovalImages(f, { ...plan, action: 'trash' }), { remove: [], kept: [], local: [] })
})

test('retains shared pictures, including originals, revisions, trashed drafts and unimportable files', async (t) => {
  const names = ['old', 'new', 'draft', 'work', 'about', 'free']
  const f = fixture(t, {
    [posts + 'note.md']: raw(names.map((n) => '![](./note/images/' + n + '.webp)').join('\n')),
    [posts + 'other.md']: raw('![](./note/images/old.webp)'),
    ...Object.fromEntries(names.map((name) => [folder + name + '.webp', picture])),
  })
  const [note, other] = await f.service.list()
  await f.service.save({ ...other, body: '', image: 'note/images/new.webp' })
  const draft = await f.service.save({
    ...(await f.service.create()),
    body: '![图](note/images/%64raft.webp)',
  })
  await f.service.trash(draft.id, draft.version)
  f.put(posts + 'bad.md', '<img src="./note/images/work.webp">')
  f.put('src/content/spec/about.md', '![图](../posts/note/images/about.webp)')
  const result = planRemovalImages(f, f.purge(note))
  assert.deepEqual(result.remove, [folder + 'free.webp'])
  assert.deepEqual(
    result.kept,
    names
      .slice(0, -1)
      .map((n) => folder + n + '.webp')
      .sort()
  )
})

test('changed, missing or symlinked tracked files never become deletion targets', async (t) => {
  const names = ['changed.webp', 'missing.webp', 'link.webp']
  const paths = names.map((name) => folder + name)
  const f = fixture(t, {
    [posts + 'note.md']: raw(names.map((n) => '![](./note/images/' + n + ')').join('\n')),
    ...Object.fromEntries(paths.map((path) => [path, picture])),
  })
  const plan = f.purge(...(await f.service.list()))
  f.put(paths[0], 'changed')
  unlinkSync(join(f.root, paths[1]))
  unlinkSync(join(f.root, paths[2]))
  symlinkSync(join(f.root, paths[0]), join(f.root, paths[2]))
  assert.deepEqual(planRemovalImages(f, plan), { remove: [], kept: paths.sort(), local: [] })
})

test('cleanup validates the entire local list and removes only the selected file pairs, repeatedly', async (t) => {
  const f = fixture(t, { [posts + 'note.md']: raw('') })
  const draft = await f.service.create()
  const other = await f.service.create()
  const { name } = await f.service.upload(draft.id, picture, false)
  const copy = await f.service.copyImage(other.id, draft.id, name)
  const relative = 'assets/' + draft.id + '/' + name
  const file = join(f.stateDir, relative)
  const keep = join(dirname(file), 'extra.txt')
  writeFileSync(keep, 'keep')
  const { local } = planRemovalImages(f, f.purge(draft))
  assert.deepEqual(local, [relative])
  assert.throws(() => finishRemovalImages(f, [...local, '../other']), /无效/)
  unlinkSync(file + '.json')
  symlinkSync(keep, file + '.json')
  assert.throws(() => finishRemovalImages(f, local), /符号链接/)
  assert.equal(existsSync(file), true)
  unlinkSync(file + '.json')
  writeFileSync(file + '.json', '{}')
  finishRemovalImages(f, local)
  finishRemovalImages(f, local)
  for (const path of [file, file + '.json']) assert.equal(existsSync(path), false)
  assert.equal(existsSync(keep), true)
  assert.equal(existsSync(join(f.stateDir, 'assets', other.id, copy.name)), true)
})
