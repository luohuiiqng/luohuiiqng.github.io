import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import sharp from 'sharp'
import { createArticleService } from '../server/articles.mjs'
import { createReleaseService } from '../server/release.mjs'

const posts = 'src/content/posts/'
const post = posts + 'one.md'
const second = posts + 'two/index.md'
const image = posts + 'one/images/cover-one.webp'
const source = posts + 'private.md'
const content =
  '---\ntitle: Original\npublished: 2020-01-02\ndraft: false\nimage: one/images/cover-one.webp\n---\n\nPublic copy.\n'

function fixture(t) {
  const temp = mkdtempSync(join(tmpdir(), 'removal test-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const root = join(temp, 'blog')
  const stateDir = join(temp, 'state')
  const bare = join(temp, 'origin.git')
  const write = (path, data, opts) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), data, opts)
  }
  const read = (path) => readFileSync(join(root, path), 'utf8')
  const git = (...args) =>
    execFileSync('git', args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' }).trim()
  write(post, content)
  write(second, content.replace('image: one/images/cover-one.webp', ''))
  write(image, 'original image')
  write('public/images/shared.png', 'shared')
  write('unrelated', 'before')
  write('.gitignore', '/' + source + '\n')
  write(
    'package.json',
    JSON.stringify({ private: true, scripts: { check: 'node --check build.mjs', build: 'node build.mjs' } })
  )
  write(
    'build.mjs',
    "import * as fs from 'node:fs'\n" +
      "if (fs.existsSync('" +
      source +
      "') || fs.readFileSync('unrelated','utf8') !== 'before') process.exit(1)\n" +
      "fs.mkdirSync('dist'); fs.writeFileSync('dist/index.html','home')\n" +
      "for (const [slug, file] of [['one','" +
      post +
      "'],['two','" +
      second +
      "']]) {\n" +
      "  if (!fs.existsSync(file) || fs.readFileSync(file,'utf8').includes('draft: true')) continue\n" +
      "  fs.mkdirSync('dist/posts/'+slug,{recursive:true}); fs.writeFileSync('dist/posts/'+slug+'/index.html',slug)\n" +
      '}\n'
  )
  git('init', '-b', 'main')
  git('config', 'user.name', 'Removal tests')
  git('config', 'user.email', 'test@example.invalid')
  git('config', 'commit.gpgSign', 'false')
  git('add', '--', 'src', 'public', '.gitignore', 'unrelated', 'package.json', 'build.mjs')
  git('commit', '-m', 'Fixture')
  git('init', '--bare', '-b', 'main', bare)
  git('remote', 'add', 'origin', bare)
  git('push', '-u', 'origin', 'main')
  write(
    source,
    content
      .replace('Public copy.', 'Private source.')
      .replace('draft: false', 'draft: true')
      .replace('image: one/images/cover-one.webp', '')
  )
  write('unrelated', 'already staged')
  git('add', '--', 'unrelated')
  write('unrelated', 'unsaved changes')
  const start = () => {
    const articles = createArticleService({ root, stateDir })
    const service = createReleaseService({ root, stateDir, articles, siteUrl: 'https://test.invalid/' })
    return { articles, service }
  }
  const head = () => git('rev-parse', 'HEAD')
  const remote = () => git('--git-dir=' + bare, 'rev-parse', 'main')
  return { root, stateDir, git, write, read, head, remote, start, ...start() }
}

test('mixed batch, revision, recovery and purge never stage private files or sync implicitly', async (t) => {
  const { articles, service, git, read, head, remote, stateDir, start } = fixture(t)
  const original = head()
  const postOne = (await articles.list()).find((item) => item.path === post)
  const revision = await articles.save({ ...postOne, title: 'private edit', body: 'private revision' })
  const draft = await articles.save({ ...(await articles.create()), title: 'private draft' })
  const photo = await articles.upload(
    draft.id,
    await sharp({ create: { width: 4, height: 4, channels: 3, background: '#fff' } })
      .png()
      .toBuffer()
  )
  const asset = join(stateDir, 'assets', draft.id, photo.name)
  const prepare = (action, targets) => service.prepareRemoval({ action, targets })
  const trash = await prepare('trash', [revision, draft])
  assert.deepEqual(trash.files, [post])
  assert.equal(head(), original)
  await service.applyRemoval(trash)
  await assert.rejects(service.applyRemoval(trash), /过期/)
  const [job] = await service.history()
  assert.equal(job.localOnly, true)
  assert.equal(job.retryable, false)
  assert.equal((await service.retry(job.id)).status, 'local')
  assert.equal(git('diff', '--name-only', 'HEAD^', 'HEAD'), post)
  assert.equal(read(post), content.replace('draft: false', 'draft: true'))
  assert.doesNotMatch(git('log', '-1', '-p'), /private/)
  assert.doesNotMatch(JSON.stringify(job), /private/)
  assert.equal(remote(), original)
  assert.equal(existsSync(asset), true)
  const [trashed, privateDraft] = await Promise.all([revision, draft].map((a) => start().articles.get(a.id)))
  assert.equal(trashed.trashed, true)
  assert.equal(privateDraft.trashed, true)
  const restore = await prepare('restore', [trashed])
  await service.applyRemoval(restore)
  const restored = await articles.get(revision.id)
  assert.equal(restored.status, 'withdrawn')
  assert.equal(restored.body, revision.body)
  assert.equal(restored.modified, true)
  await service.applyRemoval(await prepare('trash', [restored]))
  const purge = await prepare('purge', [await articles.get(revision.id), privateDraft])
  assert.deepEqual(purge.files, [post, image])
  assert.equal(purge.localImages, 1)
  assert.equal(purge.confirmation, '永久删除 2 篇')
  for (const confirmation of [undefined, '永久删除 1 篇']) {
    await assert.rejects(service.applyRemoval({ token: purge.token, confirmation }), /确认短语/)
    assert.equal(read(image), 'original image')
    assert.equal(existsSync(asset), true)
  }
  await service.applyRemoval(purge)
  assert.equal(existsSync(asset), false)
  assert.equal(existsSync(asset + '.json'), false)
  assert.equal(existsSync(join(stateDir, 'releases', 'removal-in-progress.json')), false)
  assert.deepEqual(git('diff', '--name-only', 'HEAD^', 'HEAD').split('\n'), purge.files)
  assert.equal(read('public/images/shared.png'), 'shared')
  assert.equal(read('unrelated'), 'unsaved changes')
  assert.equal(git('show', ':unrelated'), 'already staged')
  assert.match(read(source), /Private source/)
  assert.equal(remote(), original)
  await assert.rejects(articles.get(draft.id), /没有找到/)
})

test('a stale version, changed references or altered staging block the entire batch', async (t) => {
  const { articles, service, git, head, remote, write } = fixture(t)
  const selected = (await articles.list()).filter((a) => a.status === 'published')
  const first = await service.prepareRemoval({ action: 'trash', targets: selected })
  const draft = await articles.save({ ...selected[0], title: 'unpublished' })
  await assert.rejects(service.applyRemoval(first), /版本/)
  assert.equal(head(), remote())
  const next = await service.prepareRemoval({ action: 'trash', targets: [draft, selected[1]] })
  write(post, 'staged')
  git('add', '--', post)
  write(post, content)
  await assert.rejects(service.applyRemoval(next), /未提交/)
  assert.equal(git('show', ':' + post), 'staged')
  git('restore', '--staged', '--', post)
  await service.applyRemoval(next)
  const targets = (await articles.list()).filter((a) => a.trashed)
  const purge = await service.prepareRemoval({ action: 'purge', targets })
  write('src/another.md', '![shared](./content/posts/one/images/cover-one.webp)')
  await assert.rejects(service.applyRemoval(purge), /变化/)
  const safe = await service.prepareRemoval({ action: 'purge', targets })
  assert.deepEqual(safe.kept, [image])
  assert.deepEqual(safe.files, [post, second])
})

test('failed deletion commit restores Markdown, pictures and recycle records', async (t) => {
  const { articles, service, git, head, read, write } = fixture(t)
  const first = (await articles.list()).find((a) => a.path === post)
  await service.applyRemoval(await service.prepareRemoval({ action: 'trash', targets: [first] }))
  const before = head()
  const trash = await articles.get(first.id)
  const purge = await service.prepareRemoval({ action: 'purge', targets: [trash] })
  write('.git/hooks/pre-commit', '#!/bin/sh\nexit 1\n', { mode: 0o755 })
  await assert.rejects(service.applyRemoval(purge), /失败/)
  assert.equal(read(image), 'original image')
  assert.equal(read(post), content.replace('draft: false', 'draft: true'))
  assert.equal(head(), before)
  assert.equal(git('show', ':unrelated'), 'already staged')
  assert.equal((await articles.get(first.id)).trashed, true)
  assert.equal((await service.history())[0].retryable, false)
})

test('restart after commit can finish reconciling private records without another commit', async (t) => {
  const { articles, service, head, start } = fixture(t)
  const first = (await articles.list()).find((a) => a.path === post)
  articles.finishRemoval = () => {
    throw new Error('simulated interruption')
  }
  const trash = await service.prepareRemoval({ action: 'trash', targets: [first] })
  await assert.rejects(service.applyRemoval(trash), /interruption/)
  const before = head()
  const restarted = start()
  await restarted.service.recoverRemovals()
  assert.equal((await restarted.articles.get(first.id)).trashed, true)
  await restarted.service.recoverRemovals()
  assert.equal(head(), before)
  assert.equal((await restarted.service.history())[0].status, 'local')
})

test('offline operations work with other commits ahead, sync is blocked even for an empty unrelated commit', async (t) => {
  const { git, articles, service, remote, start } = fixture(t)
  const initial = remote()
  git('commit', '--allow-empty', '--only', '-m', 'Unrelated work')
  const targets = (await articles.list()).filter((a) => a.status === 'published')
  await service.applyRemoval(await service.prepareRemoval({ action: 'withdraw', targets }))
  await assert.rejects(service.prepareRemovalSync(), /其他未推送/)
  git('remote', 'remove', 'origin')
  const offline = start()
  await offline.service.applyRemoval(
    await offline.service.prepareRemoval({
      action: 'trash',
      targets: (await offline.articles.list()).filter((a) => a.status === 'withdrawn'),
    })
  )
  assert.equal((await articles.list()).filter((a) => a.trashed).length, 2)
  assert.equal(remote(), initial)
})

test('confirmed sync publishes an exact removal-only chain and checks for changes after review', async (t) => {
  const { git, articles, service, head, remote, start } = fixture(t)
  const initial = remote()
  const targets = (await articles.list()).filter((a) => a.status === 'published')
  await service.applyRemoval(await service.prepareRemoval({ action: 'trash', targets }))
  const stale = await service.prepareRemovalSync()
  const purge = await service.prepareRemoval({
    action: 'purge',
    targets: [await articles.get(targets[0].id)],
  })
  await service.applyRemoval(purge)
  await assert.rejects(service.syncRemovals({ token: stale.token, confirm: true }), /变化/)
  const fresh = start().service
  const sync = await fresh.prepareRemovalSync()
  assert.equal(sync.count, 2)
  assert.deepEqual([...sync.routes].sort(), ['/posts/one/', '/posts/two/'])
  await assert.rejects(fresh.syncRemovals({ token: sync.token }), /确认/)
  assert.equal(remote(), initial)
  const result = await fresh.syncRemovals({ token: sync.token, confirm: true })
  assert.equal(result.status, 'pushed', result.message)
  assert.equal(remote(), head())
  assert.equal(git('show', 'HEAD:unrelated'), 'before')
  assert.equal(git('show', ':unrelated'), 'already staged')
  assert.equal((await fresh.history()).filter((job) => job.status === 'synced').length, 2)
  await assert.rejects(fresh.syncRemovals({ token: sync.token, confirm: true }), /确认/)
})
