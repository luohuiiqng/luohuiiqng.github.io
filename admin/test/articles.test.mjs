import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import sharp from 'sharp'
import { createArticleService } from '../server/articles.mjs'

const posts = 'src/content/posts/'
const old = posts + 'old.md'
const markdown =
  '---\ntitle: 旧标题\npublished: 2020-01-01\ntags: [one, two]\n' +
  "custom: 'untouched' # keep\ndraft: false # live\n---\n\n原文。\n"
const sample = (width = 60, alpha = false) =>
  sharp({
    create: { width, height: 20, channels: alpha ? 4 : 3, background: '#22885588' },
  })
    .png()
    .withMetadata({ orientation: 1 })
    .toBuffer()

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'admin articles '))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const root = join(dir, 'repo')
  const stateDir = join(dir, 'private')
  mkdirSync(join(root, posts), { recursive: true })
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Author')
  git('config', 'user.email', 'testing@example.invalid')
  git('config', 'commit.gpgSign', 'false')
  function commit(files) {
    for (const [path, bytes] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true })
      if (bytes === null) rmSync(join(root, path))
      else writeFileSync(join(root, path), bytes)
    }
    git('add', '--', ...Object.keys(files))
    git('commit', '-qm', 'fixture', '--', ...Object.keys(files))
    return git('rev-parse', 'HEAD')
  }
  commit({ [old]: markdown, '.gitignore': '/' + posts + 'private.md\n' })
  writeFileSync(join(root, posts + 'private.md'), markdown.replace('draft: false', 'draft: true'))
  const open = () => createArticleService({ root, stateDir })
  return { root, stateDir, git, commit, open, service: open() }
}

test('isolated drafts survive restart, reject stale saves and preserve ignored source files', async (t) => {
  const { open, service, root, git } = fixture(t)
  const [post, source] = await service.list()
  assert.equal(post.status, 'published')
  assert.equal(source.status, 'source')
  await assert.rejects(service.save(source), /导入/)
  const draft = await service.importSource(source.id)
  assert.equal(draft.slug, '')
  assert.equal(draft.path, '')
  const saved = await service.save({ ...draft, body: '文字\n\n$$x^2$$\n\n:::note\nabc\n:::' })
  assert.equal((await open().get(saved.id)).body, saved.body)
  await assert.rejects(service.save(draft), { status: 409 })
  const exported = await service.exportFiles(saved.id, 1, { ...draft, body: '未保存' })
  assert.match(exported['index.md'].toString(), /draft: true.*未保存/s)
  const trashed = await service.trash(saved.id, saved.version)
  assert.equal(trashed.trashed, true)
  await assert.rejects(service.plan(saved.id, trashed.version, 'publish'), /不允许/)
  assert.equal((await open().restore(saved.id, trashed.version)).body, saved.body)
  assert.equal(git('status', '--porcelain'), '')
  assert.match(readFileSync(join(root, source.path), 'utf8'), /原文。/)
})

test('preview without a slug or current date is private; publishing rejects unsafe or colliding destinations', async (t) => {
  const { service, git, root } = fixture(t)
  let post = await service.create()
  post = await service.save({ ...post, title: '草稿', published: '2999-01-01' })
  const preview = await service.plan(post.id, post.version, 'preview')
  assert.match(preview.route, /^\/posts\/local-draft-/)
  assert.match(Object.values(preview.files)[0].toString(), /draft: false/)
  assert.doesNotMatch(Object.values(preview.files)[0].toString(), /2999/)
  await assert.rejects(service.plan(post.id, post.version, 'publish'), /北京时间/)
  symlinkSync(tmpdir(), join(root, posts + 'symlink'))
  for (const slug of ['old', 'private', 'index', 'symlink', '../outside', 'a/b', 'Bad--Slug']) {
    post = await service.save({ ...post, slug, published: '2020-02-29' })
    await assert.rejects(service.plan(post.id, post.version, 'publish'), /网址|符号链接/)
  }
  assert.equal(git('status', '--porcelain', '--untracked-files=no'), '')
})

test('first publication derives a stable URL from the title without editing the draft during review', async (t) => {
  const { service, open, commit, git } = fixture(t)
  const draft = await service.save({ ...(await service.create()), title: '学习笔记 Astro 2026' })
  const slug = 'xue-xi-bi-ji-astro-2026'
  const plan = await service.plan(draft.id, draft.version, 'publish')
  assert.equal(plan.route, '/posts/' + slug + '/')
  assert.deepEqual(Object.keys(plan.files), [posts + slug + '/index.md'])
  assert.deepEqual(await open().get(draft.id), draft)
  assert.deepEqual(await open().plan(draft.id, draft.version, 'publish'), plan)
  assert.equal(git('status', '--porcelain'), '')

  await service.onCommitted(draft.id, draft.version, 'publish', commit(plan.files))
  const published = await open().get(draft.id)
  assert.equal(published.slug, slug)
  assert.equal(published.path, posts + slug + '/index.md')
  const revised = await service.save({ ...published, title: '修改后的标题' })
  assert.equal((await service.plan(revised.id, revised.version, 'update')).route, plan.route)
  await assert.rejects(service.save({ ...revised, slug: 'different' }), /网址/)
})

test('automatic URLs skip occupied files and custom draft URLs, while explicit collisions still fail', async (t) => {
  const { service, root } = fixture(t)
  let draft = await service.save({ ...(await service.create()), title: 'OLD', slug: '   ' })
  const plan = () => service.plan(draft.id, draft.version, 'publish')
  assert.equal((await plan()).route, '/posts/old-2/')
  const local = join(root, posts + 'old-2/index.md')
  mkdirSync(dirname(local))
  writeFileSync(local, 'untracked file without frontmatter')
  assert.equal((await plan()).route, '/posts/old-3/')
  const other = await service.save({ ...(await service.create()), title: 'Other', slug: 'old-3' })
  assert.equal((await plan()).route, '/posts/old-4/')
  draft = await service.save({ ...draft, slug: other.slug })
  await assert.rejects(plan(), /网址/)
  draft = await service.save({ ...draft, slug: 'my-choice' })
  assert.equal((await plan()).route, '/posts/my-choice/')
  assert.equal(readFileSync(local, 'utf8'), 'untracked file without frontmatter')
})

test('reserved, symbol-only and very long titles produce valid, bounded URLs even with a suffix', async (t) => {
  const { service } = fixture(t)
  let draft = await service.create()
  const plan = () => service.plan(draft.id, draft.version, 'publish')
  await assert.rejects(plan(), /标题/)
  for (const title of ['index', '🌱✨', 'a'.repeat(150)]) {
    draft = await service.save({ ...draft, title })
    const slug = (await plan()).route.split('/')[2]
    assert.match(slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    assert.notEqual(slug, 'index')
    assert.ok(slug.length <= 120)
    if (title.length > 120) {
      await service.save({ ...(await service.create()), slug, title: 'Reserved' })
      const next = (await plan()).route.split('/')[2]
      assert.match(next, /^[a-z0-9]+(?:-[a-z0-9]+)*-2$/)
      assert.ok(next.length <= 120)
    }
  }
})

test('only referenced images publish, relative paths and source survive switching layouts', async (t) => {
  const { service, open, commit } = fixture(t)
  const [original] = await service.list()
  const fresh = await service.create()
  const bytes = await sample(3000)
  const photo = await service.upload(fresh.id, bytes, false)
  const unused = await service.upload(fresh.id, bytes, true)
  assert.equal(unused.width, 3000)
  assert.equal(photo.width, 2560)
  assert.match(photo.path, /^images\/img-[a-f0-9]+\.webp$/)
  const result = await service.asset(fresh.id, photo.name)
  assert.equal((await sharp(result).metadata()).exif, undefined)
  const copy = await service.copyImage(original.id, fresh.id, photo.name)
  assert.notEqual(copy.name, photo.name)
  assert.equal(copy.path, 'old/images/' + copy.name)
  assert.deepEqual(await service.copyImage(original.id, original.id, copy.name), copy)
  const body =
    `![图](./${photo.path})\n\n![另一处][x]\n\n[x]: ./${photo.path}\n\n` +
    `\x60![代码](./${unused.path})\x60\n\n~~~\n![](./missing.png)\n~~~`
  const first = await service.save({ ...fresh, slug: 'new', title: '春', image: photo.path, body })
  assert.equal(first.images.find((i) => i.name === photo.name).count, 2)
  await assert.rejects(service.deleteImage(first.id, photo.name), /正文或封面/)
  const plan = await service.plan(first.id, first.version, 'publish')
  assert.deepEqual(Object.keys(plan.files), [posts + 'new/index.md', posts + 'new/' + photo.path])
  await open().deleteImage(first.id, unused.name)
  await assert.rejects(service.asset(first.id, unused.name))
  const sha = commit(plan.files)
  await service.onCommitted(first.id, first.version, 'publish', sha)
  await service.onCommitted(first.id, first.version, 'publish', sha)
  assert.equal((await open().list()).filter((a) => a.slug === 'new').length, 1)
  const published = await service.get(first.id)
  assert.equal(published.images[0].local, false)
  await assert.rejects(service.deleteImage(published.id, photo.name), /已发布/)
  const changed = await service.save({ ...original, title: '旧文修订', body: '![旧文](./' + copy.path + ')' })
  const update = await service.plan(original.id, changed.version, 'update')
  assert.deepEqual(Object.keys(update.files), [old, posts + copy.path])
  assert.match(update.files[old].toString(), /tags: \[one, two\]\ncustom: 'untouched' # keep/)
  const reverted = await service.discard(original.id, changed.version)
  assert.equal(reverted.body, '原文。\n')
  const trash = (await service.list()).find((a) => a.trashed)
  assert.equal(trash.images[0].count, 1)
  assert.match(trash.body, /\.\/images\/img-/)
})

test('withdrawal changes only the public draft flag; newer private revisions survive commits', async (t) => {
  const { commit, service, open } = fixture(t)
  const [original] = await service.list()
  const saved = await service.save({ ...original, title: '未公开', body: '请勿上传' })
  const release = await service.plan(saved.id, saved.version, 'withdraw')
  assert.equal(release.files[old].toString(), markdown.replace('draft: false', 'draft: true'))
  const sha = commit(release.files)
  await service.onCommitted(saved.id, saved.version, 'withdraw', sha)
  const local = await open().get(saved.id)
  assert.equal(local.status, 'withdrawn')
  assert.equal(local.modified, true)
  assert.equal(local.body, '请勿上传')
  const update = await service.plan(saved.id, local.version, 'publish')
  const later = await service.save({ ...local, body: '又改了一次' })
  await service.onCommitted(saved.id, local.version, 'publish', commit(update.files))
  assert.equal((await open().get(saved.id)).body, later.body)
  assert.equal((await service.baseline(saved.id)).body, '请勿上传')
  commit({ [old]: markdown.replace('原文', '外部修改') })
  assert.equal((await service.get(saved.id)).conflict, true)
  await assert.rejects(service.plan(saved.id, later.version, 'update'), { status: 409 })
})

test('batch trash and restore keep unpublished revisions private, including scheduled and local drafts', async (t) => {
  const { commit, service, open, git, root } = fixture(t)
  const scheduled = posts + 'scheduled/index.md'
  const hidden = posts + 'hidden.md'
  const later = markdown.replace('2020-01-01', '2999-01-01').replaceAll('\n', '\r\n')
  const withdrawn = markdown.replace('draft: false', 'draft: true')
  commit({ [scheduled]: later, [hidden]: withdrawn })
  const articles = await service.list()
  const find = (slug) => articles.find((a) => a.slug === slug)
  const revision = await service.save({ ...find('old'), title: '未公开的标题', body: '这段只在本机' })
  const draft = await service.save({ ...(await service.create()), slug: '../not-ready', body: '私人草稿' })
  const selected = [revision, find('scheduled'), find('hidden'), draft]
  const plan = service.removalPlan('trash', selected)
  assert.deepEqual(plan.files, {
    [old]: Buffer.from(withdrawn),
    [scheduled]: Buffer.from(later.replace('draft: false', 'draft: true')),
  })
  assert.throws(() => service.finishRemoval(plan, git('rev-parse', 'HEAD')), { status: 409 })
  const sha = commit(plan.files)
  service.finishRemoval(plan, sha)
  const replay = JSON.parse(JSON.stringify({ action: plan.action, items: plan.items }))
  open().finishRemoval(replay, sha)
  const trash = await Promise.all(selected.map((a) => open().get(a.id)))
  for (const [i, item] of trash.entries()) {
    assert.equal(item.trashed, true)
    assert.equal(item.version, selected[i].version + 1)
    assert.equal(item.body, selected[i].body)
    assert.equal(item.status, item.path ? 'withdrawn' : 'draft')
  }
  await assert.rejects(service.save(trash[0]), /回收站/)
  await assert.rejects(service.discard(trash[0].id, trash[0].version), /回收站/)
  await assert.rejects(service.plan(trash[0].id, trash[0].version, 'publish'), /不允许/)
  assert.throws(() => service.removalPlan('trash', trash), /回收站/)
  const restore = service.removalPlan('restore', trash)
  assert.deepEqual(restore.files, {})
  service.finishRemoval(restore, sha)
  open().finishRemoval(restore, sha)
  const recovered = await open().get(revision.id)
  assert.equal(recovered.status, 'withdrawn')
  assert.equal(recovered.trashed, false)
  assert.equal(recovered.modified, true)
  assert.equal(recovered.body, revision.body)
  assert.equal(recovered.version, revision.version + 2)
  assert.equal((await service.baseline(revision.id)).body, '原文。\n')
  assert.equal((await open().get(draft.id)).body, draft.body)
  assert.equal(readFileSync(join(root, old), 'utf8'), withdrawn)
  assert.equal(git('status', '--porcelain'), '')
})

test('withdraw then purge only selected recycled records, leaving untracked files intact', async (t) => {
  const { service, open, commit, root, git } = fixture(t)
  const [published, source] = await service.list()
  const draft = await service.create()
  const untouched = await service.create()
  const withdraw = service.removalPlan('withdraw', [published])
  const sha = commit(withdraw.files)
  open().finishRemoval(withdraw, sha)
  const item = await service.get(published.id)
  assert.equal(item.status, 'withdrawn')
  assert.equal(item.trashed, false)
  assert.throws(() => service.removalPlan('withdraw', [item]), /已发布/)
  assert.throws(() => service.removalPlan('purge', [item]), /回收站/)
  const move = service.removalPlan('trash', [draft, item])
  assert.deepEqual(move.files, {})
  service.finishRemoval(move, sha)
  const selected = (await open().list()).filter((a) => a.trashed)
  const purge = service.removalPlan('purge', selected)
  assert.deepEqual(purge.files, { [old]: null })
  assert.throws(() => service.finishRemoval(purge, sha), { status: 409 })
  assert.equal((await service.get(draft.id)).trashed, true)
  const deleted = commit(purge.files)
  service.finishRemoval(purge, deleted)
  open().finishRemoval(purge, deleted)
  assert.deepEqual((await service.list()).map((a) => a.id).sort(), [untouched.id, source.id].sort())
  assert.throws(() => service.finishRemoval(move, sha), { status: 409 })
  assert.equal(readFileSync(join(root, source.path), 'utf8'), markdown.replace('draft: false', 'draft: true'))
  assert.equal(git('status', '--porcelain'), '')
})

test('batch removal rejects stale, malformed, ambiguous and conflicted selections together', async (t) => {
  const { service, commit, root, git } = fixture(t)
  const [post, source] = await service.list()
  const draft = await service.create()
  assert.throws(() => service.removalPlan('unknown', [post]), /无效/)
  for (const bad of [null, [], [null], [{}], [post, post], [draft, source]])
    assert.throws(() => service.removalPlan('trash', bad))
  assert.throws(() => service.removalPlan('restore', [post]), /回收站/)
  assert.throws(() => service.removalPlan('withdraw', [post, draft]), /已发布/)
  assert.throws(() => service.removalPlan('trash', [draft, { ...post, version: 3 }]), { status: 409 })
  const other = await service.create()
  const plan = service.removalPlan('trash', [draft, other])
  await service.save({ ...other, body: '更新内容' })
  assert.throws(() => service.finishRemoval(plan, git('rev-parse', 'HEAD')), { status: 409 })
  assert.equal((await service.get(draft.id)).trashed, false)
  assert.equal((await service.get(other.id)).body, '更新内容')
  writeFileSync(join(root, old), markdown + '手改内容')
  assert.throws(() => service.removalPlan('trash', [draft, post]), { status: 409 })
  writeFileSync(join(root, old), markdown)
  commit({ [posts + 'old/index.md']: markdown, [posts + 'bad_slug.md']: markdown })
  const invalid = (await service.list()).find((a) => a.slug === 'bad_slug')
  assert.throws(() => service.removalPlan('trash', [invalid]), { status: 409 })
  assert.throws(() => service.removalPlan('trash', [draft, post]), /重复文件/)
  assert.equal((await service.get(draft.id)).trashed, false)
})

test('invalid uploads, escaping image paths, missing files and symlinks do not pass review', async (t) => {
  const { service, stateDir } = fixture(t)
  const fresh = await service.create()
  const png = await service.upload(fresh.id, await sample(70, true), false)
  assert.match(png.name, /\.png$/)
  await assert.rejects(service.upload(fresh.id, Buffer.from('<svg/>'), false), /静态/)
  await assert.rejects(service.upload(fresh.id, Buffer.alloc(20 * 1024 ** 2 + 1), false), /20 MiB/)
  await assert.rejects(service.asset(fresh.id, '../articles/' + fresh.id + '.json'))
  let post = { ...fresh, title: '检查', slug: 'check' }
  for (const path of [
    'images/missing.webp',
    '../file.png',
    '%2e%2e/file.png',
    'file:///Users/me/image.png',
  ]) {
    post = await service.save({ ...post, body: '文字\n\n![图片](' + path + ')' })
    await assert.rejects(service.plan(post.id, post.version, 'publish'), /第 3 行/)
  }
  const target = join(stateDir, 'assets', fresh.id, png.name)
  rmSync(target)
  symlinkSync(join(stateDir, 'articles', fresh.id + '.json'), target)
  await assert.rejects(service.asset(fresh.id, png.name), /符号链接/)
})

test('import remaps only actual image references; code samples and YAML comments survive', async (t) => {
  const { root, service } = fixture(t)
  const path = join(root, posts + 'private.md')
  const raw =
    markdown.replace('draft: false', 'image: scenery.png\ndraft: true') +
    '\n![A](./scenery.png)\n\n![B][cite]\n\n[cite]: ./scenery.png\n\n' +
    '\x60![code](./scenery.png)\x60\n\n~~~md\n![also code](./scenery.png)\n~~~\n'
  writeFileSync(path, raw)
  writeFileSync(join(root, posts + 'scenery.png'), await sample())
  const source = (await service.list()).find((a) => a.status === 'source')
  const copy = await service.importSource(source.id)
  assert.equal(copy.images.length, 1)
  assert.equal(copy.images[0].count, 2)
  assert.equal(copy.image, copy.images[0].path)
  assert.match(copy.body, /\x60!\[code\]\(\.\/scenery\.png\)\x60/)
  assert.match(copy.body, /!\[also code\]\(\.\/scenery\.png\)/)
  const saved = await service.save({ ...copy, slug: 'seaside' })
  const plan = await service.plan(saved.id, saved.version, 'publish')
  assert.match(plan.files[posts + 'seaside/index.md'].toString(), /custom: 'untouched' # keep/)
  assert.equal(readFileSync(path, 'utf8'), raw)
})

test('edits to tracked pictures cannot silently change the review', async (t) => {
  const { root, service, commit } = fixture(t)
  const path = posts + 'cover.png'
  commit({
    [old]: markdown.replace('draft: false', 'image: cover.png\ndraft: false'),
    [path]: await sample(),
  })
  const article = (await service.list()).find((a) => a.slug === 'old')
  assert.equal(article.images[0].local, false)
  writeFileSync(join(root, path), await sample(90))
  await assert.rejects(service.plan(article.id, article.version, 'update'), /同名文件不同/)
})

test('legacy drafts and articles gain optional series fields without rewriting stored drafts or unrelated YAML', async (t) => {
  const { service, open, stateDir } = fixture(t)
  const [oldPost] = await service.list()
  const fresh = await service.create()
  const record = join(stateDir, 'articles', fresh.id + '.json')
  const legacy = JSON.parse(readFileSync(record, 'utf8'))
  delete legacy.series
  delete legacy.seriesOrder
  writeFileSync(record, JSON.stringify(legacy))
  const draft = await open().get(fresh.id)
  assert.equal(draft.series, '')
  assert.equal(draft.seriesOrder, null)
  assert.deepEqual(JSON.parse(readFileSync(record, 'utf8')), legacy)
  const saved = await service.save({ ...legacy, title: '普通文章', slug: 'plain-note' })
  const plan = await service.plan(saved.id, saved.version, 'publish')
  assert.doesNotMatch(plan.files[posts + 'plain-note/index.md'].toString(), /series/)
  const revised = await service.save({ ...oldPost, title: '改一个标题' })
  const update = await service.plan(revised.id, revised.version, 'update')
  assert.equal(update.files[old].toString(), markdown.replace('旧标题', '"改一个标题"'))
})

test('save, export, preview, publish and remove series metadata without changing the article URL', async (t) => {
  const { service, open, commit } = fixture(t)
  const draft = await service.create()
  const saved = await service.save({
    ...draft,
    title: '如何阅读',
    slug: 'reading',
    series: '  学习笔记: #1  ',
    seriesOrder: 12,
  })
  assert.equal(saved.series, '学习笔记: #1')
  assert.equal((await open().get(saved.id)).seriesOrder, 12)
  const seriesYaml = 'series: "学习笔记: #1"\nseriesOrder: 12\n'
  const exported = await service.exportFiles(saved.id, saved.version)
  assert.ok(exported['index.md'].toString().includes(seriesYaml + 'draft: true'))
  const preview = await service.plan(saved.id, saved.version, 'preview')
  const release = await service.plan(saved.id, saved.version, 'publish')
  assert.equal(release.route, '/posts/reading/')
  const file = posts + 'reading/index.md'
  const raw = release.files[file].toString()
  assert.ok(raw.includes(seriesYaml + 'draft: false'))
  assert.deepEqual(preview.files, release.files)
  await service.onCommitted(saved.id, saved.version, 'publish', commit(release.files))
  const article = await service.get(saved.id)
  assert.equal(article.seriesOrder, 12)
  assert.equal(article.modified, false)
  const auto = await service.save({ ...article, seriesOrder: null })
  assert.equal(auto.modified, true)
  const changed = await service.plan(auto.id, auto.version, 'update')
  assert.equal(changed.files[file].toString(), raw.replace('seriesOrder: 12\n', ''))
  const removed = await service.save({ ...auto, series: '  ', seriesOrder: 12 })
  assert.equal(removed.seriesOrder, null)
  const detached = await service.plan(removed.id, removed.version, 'update')
  assert.equal(detached.route, release.route)
  assert.equal(detached.files[file].toString(), raw.replace(seriesYaml, ''))
})

test('series order is optional, temporary numbers autosave and invalid values cannot be published or previewed', async (t) => {
  const { service } = fixture(t)
  const [original] = await service.list()
  let note = await service.save({ ...original, series: '学习笔记' })
  const initial = await service.plan(note.id, note.version, 'update')
  assert.doesNotMatch(initial.files[old].toString(), /seriesOrder/)
  await assert.rejects(service.save({ ...note, seriesOrder: 'x' }), /seriesOrder/)
  for (const seriesOrder of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    note = await service.save({ ...note, seriesOrder })
    for (const action of ['preview', 'update'])
      await assert.rejects(service.plan(note.id, note.version, action), /专栏顺序/)
  }
  const hidden = await service.plan(note.id, note.version, 'withdraw')
  assert.equal(hidden.files[old].toString(), markdown.replace('draft: false', 'draft: true'))
})

test('import and withdrawal keep hand-authored series, private changes and inline comments separate', async (t) => {
  const { root, commit, service, open, stateDir } = fixture(t)
  const raw = markdown
    .replace('tags:', 'series: 原专栏 # keep series\nseriesOrder: 8 # keep order\ntags:')
    .replaceAll('\n', '\r\n')
  commit({ [old]: raw })
  writeFileSync(join(root, posts + 'private.md'), raw.replace('draft: false', 'draft: true'))
  const [article, source] = await service.list()
  const copy = await service.importSource(source.id)
  assert.equal(copy.series, '原专栏')
  assert.equal(copy.seriesOrder, 8)
  const reset = await service.save({ ...copy, series: '' })
  const exported = await service.exportFiles(reset.id, reset.version)
  assert.equal(
    exported['index.md'].toString(),
    raw.replace('draft: false', 'draft: true').replace('series: 原专栏', '').replace('seriesOrder: 8', '')
  )
  await service.get(article.id)
  const file = join(stateDir, 'articles', article.id + '.json')
  const record = JSON.parse(readFileSync(file, 'utf8'))
  delete record.series
  delete record.seriesOrder
  writeFileSync(file, JSON.stringify(record))
  const recovered = await open().get(article.id)
  assert.equal(recovered.series, '原专栏')
  assert.equal(recovered.seriesOrder, 8)
  const legacyEdit = await service.save({ ...record, body: '本地修订' })
  assert.equal(legacyEdit.series, '原专栏')
  assert.equal(legacyEdit.seriesOrder, 8)
  const revision = await service.save({ ...legacyEdit, series: '本机修改', seriesOrder: 2 })
  const withdrawal = await service.plan(revision.id, revision.version, 'withdraw')
  assert.equal(withdrawal.files[old].toString(), raw.replace('draft: false', 'draft: true'))
  await service.onCommitted(revision.id, revision.version, 'withdraw', commit(withdrawal.files))
  assert.equal((await open().get(revision.id)).series, '本机修改')
  assert.equal((await open().get(revision.id)).seriesOrder, 2)
  assert.equal((await service.baseline(revision.id)).seriesOrder, 8)
})
