import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createReleaseService } from '../server/release.mjs'

const post = 'src/content/posts/note/index.md'
const picture = 'src/content/posts/note/images/img-abc123.png'
const content = (title = '湖边笔记', draft = false) =>
  Buffer.from('---\ntitle: ' + title + '\npublished: 2025-01-01\ndraft: ' + draft + '\n---\n\n正文')
const plan = () => ({
  id: 'draft-1',
  title: '湖边笔记',
  action: 'publish',
  route: '/posts/note/',
  version: 1,
  files: { [post]: content(), [picture]: Buffer.from('test-picture') },
})

// A local bare remote and small fixture build run the real Git + pnpm commands offline.
async function fixture(t) {
  const temp = await fs.mkdtemp(join(tmpdir(), 'release test-'))
  t.after(() => fs.rm(temp, { recursive: true, force: true }))
  const root = join(temp, 'blog')
  const stateDir = join(temp, 'state')
  const bare = join(temp, 'origin.git')
  await fs.mkdir(root)
  const git = (...args) =>
    execFileSync('git', args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' }).trim()
  const write = async (path, data) => fs.writeFile(join(root, path), data)
  git('init', '--initial-branch=main')
  git('init', '--bare', '--initial-branch=main', bare)
  git('config', 'user.name', 'Local fixture')
  git('config', 'user.email', 'test@example.invalid')
  git('config', 'commit.gpgSign', 'false')
  git('remote', 'add', 'origin', bare)
  await write(
    'package.json',
    JSON.stringify({
      name: 'fixture',
      private: true,
      scripts: { check: 'node --check build.mjs', build: 'node build.mjs' },
    })
  )
  await write(
    'build.mjs',
    `
    import * as fs from 'node:fs'
    if (fs.existsSync('private.txt') || fs.readFileSync('untouched.txt','utf8') !== 'baseline') process.exit(9)
    fs.mkdirSync('dist/posts/note', {recursive:true})
    fs.mkdirSync('dist/about')
    if (fs.existsSync('src/config.ts')) fs.copyFileSync('src/config.ts','dist/index.html')
    if (fs.existsSync('src/content/spec/about.md')) fs.copyFileSync('src/content/spec/about.md','dist/about/index.html')
    const post = fs.existsSync('${post}') ? fs.readFileSync('${post}', 'utf8') : ''
    if (post.includes('invalid-build')) process.exit(1)
    if (!post.includes('draft: true')) fs.writeFileSync('dist/posts/note/index.html', post)
  `
  )
  await write('untouched.txt', 'baseline')
  await write('.gitignore', 'private.txt\n')
  git('add', '--', 'package.json', 'build.mjs', 'untouched.txt', '.gitignore')
  git('commit', '-m', 'Initial fixture')
  git('push', '-u', 'origin', 'main')
  await write('private.txt', 'ignored')
  await write('untouched.txt', 'staged by author')
  git('add', '--', 'untouched.txt')
  await write('untouched.txt', 'newer unstaged work')
  const events = []
  const start = () =>
    createReleaseService({
      root,
      stateDir,
      siteUrl: 'https://example.invalid/',
      onCommitted: async (info) => events.push(info),
    })
  return { root, stateDir, bare, git, write, start, events, service: start() }
}

test('isolated preview, exact commit, repeat click, update and withdrawal', async (t) => {
  const { root, bare, git, start, events, service } = await fixture(t)
  const staged = git('status', '--porcelain')
  const draft = plan()
  const { dir, route } = await service.preview(draft)
  assert.equal(route, draft.route)
  assert.deepEqual(await fs.readFile(join(dir, route, 'index.html')), draft.files[post])
  assert.equal(git('status', '--porcelain'), staged)
  const { token, files } = await service.prepare(draft)
  assert.deepEqual(files, Object.keys(draft.files).sort())
  assert.equal(git('status', '--porcelain'), staged)
  const [result, again] = await Promise.all([service.publish(token, draft), service.publish(token, draft)])
  assert.equal(result.status, 'pushed', result.message)
  assert.deepEqual(result, again)
  assert.equal(git('--git-dir=' + bare, 'rev-parse', 'main'), result.sha)
  assert.equal(git('rev-parse', 'HEAD'), result.sha)
  assert.deepEqual(git('diff', '--name-only', 'HEAD^', 'HEAD').split('\n'), files)
  assert.equal(git('status', '--porcelain'), staged)
  assert.equal(git('show', ':untouched.txt'), 'staged by author')
  assert.equal(await fs.readFile(join(root, 'untouched.txt'), 'utf8'), 'newer unstaged work')
  assert.deepEqual(events, [{ planId: draft.id, version: 1, action: 'publish', sha: result.sha }])
  assert.equal((await start().history())[0].sha, result.sha)
  assert.equal((await start().overview({ refresh: true })).verified, false)
  for (const [version, action] of [
    [2, 'update'],
    [3, 'withdraw'],
  ]) {
    const edit = { ...draft, version, action, files: { [post]: content('已更新', version === 3) } }
    const prep = await service.prepare(edit)
    const task = await service.publish(prep.token, edit)
    assert.equal(task.status, 'pushed', task.message)
    assert.equal(git('diff', '--name-only', 'HEAD^', 'HEAD'), post)
    assert.equal(git('show', 'HEAD:' + picture), 'test-picture')
    assert.equal(git('status', '--porcelain'), staged)
  }
})

test('recheck scope, content, working tree and remote before writing', async (t) => {
  const { root, bare, git, service } = await fixture(t)
  const draft = plan()
  await assert.rejects(
    service.prepare({ ...draft, files: { ...draft.files, '.git/config': content() } }),
    /不允许/
  )
  await assert.rejects(
    service.prepare({ ...draft, files: { [post]: content('invalid-build') } }),
    /build 失败/
  )
  await assert.rejects(
    service.prepare({ ...draft, files: { [post]: content('尚未公开', true) } }),
    /未生成目标页面/
  )
  const { token } = await service.prepare(draft)
  await assert.rejects(service.publish(token, { ...draft, version: 2 }), /变化/)
  await assert.rejects(service.publish(token, { ...draft, files: { [post]: content('修改') } }), /变化/)
  await fs.symlink(tmpdir(), join(root, 'src'))
  await assert.rejects(service.publish(token, draft), /符号链接/)
  await fs.unlink(join(root, 'src'))
  const previous = git('rev-parse', 'HEAD')
  const other = git('commit-tree', 'HEAD^{tree}', '-p', previous, '-m', 'External change')
  git('push', bare, other + ':refs/heads/main')
  await assert.rejects(service.publish(token, draft), /远端 main 不一致/)
  assert.equal(git('rev-parse', 'HEAD'), previous)
  assert.deepEqual(await service.history(), [])
})

test('site settings and about updates each preview and publish only their own files', async (t) => {
  const { git, service } = await fixture(t)
  const site = {
    id: 'site',
    action: 'settings',
    title: '站点与作者',
    version: 1,
    route: '/',
    files: {
      'src/config.ts': Buffer.from('new settings'),
      'public/images/avatar-test.webp': Buffer.from('image'),
    },
  }
  const about = {
    id: 'about',
    action: 'settings',
    title: '关于页',
    version: 2,
    route: '/about/',
    files: { 'src/content/spec/about.md': Buffer.from('new about page') },
  }
  await assert.rejects(service.prepare({ ...site, files: { ...site.files, ...about.files } }), /不允许/)
  for (const edit of [site, about]) {
    const preview = await service.preview(edit)
    assert.equal(preview.route, edit.route)
    const { token } = await service.prepare(edit)
    const task = await service.publish(token, edit)
    assert.equal(task.status, 'pushed', task.message)
    assert.deepEqual(git('diff', '--name-only', 'HEAD^', 'HEAD').split('\n'), Object.keys(edit.files).sort())
  }
})

test('failed commit restores existing files, preserves unrelated index, leaves no new image', async (t) => {
  const { root, git, service } = await fixture(t)
  const draft = plan()
  const first = await service.prepare(draft)
  await service.publish(first.token, draft)
  const base = git('rev-parse', 'HEAD')
  const old = git('status', '--porcelain')
  const next = picture.replace('abc123', 'replacement')
  const edit = {
    ...draft,
    action: 'update',
    version: 2,
    files: { [post]: content('修改'), [next]: Buffer.from('new') },
  }
  const { token } = await service.prepare(edit)
  await fs.writeFile(join(root, '.git/hooks/pre-commit'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
  const task = await service.publish(token, edit)
  assert.equal(task.status, 'failed')
  assert.equal(git('rev-parse', 'HEAD'), base)
  assert.deepEqual(await fs.readFile(join(root, post)), content())
  await assert.rejects(fs.stat(join(root, next)), { code: 'ENOENT' })
  assert.equal(git('status', '--porcelain'), old)
})

test('a rejected push resumes from the original commit after restart', async (t) => {
  const { git, bare, service, start, events } = await fixture(t)
  const draft = plan()
  const { token } = await service.prepare(draft)
  const hook = join(bare, 'hooks/pre-receive')
  await fs.writeFile(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 })
  const task = await service.publish(token, draft)
  assert.equal(task.status, 'failed')
  assert.equal(task.sha, git('rev-parse', 'HEAD'))
  await fs.unlink(hook)
  const done = await start().retry(task.id)
  assert.equal(done.status, 'pushed', done.message)
  assert.equal(git('--git-dir=' + bare, 'rev-parse', 'main'), task.sha)
  assert.equal(git('rev-list', '--count', 'HEAD'), '2')
  assert.equal(events.length, 1)
})

test('a lost push response and stale CDN never trigger duplicate commits or an unverified online status', async (t) => {
  const { root, git, stateDir, service, start } = await fixture(t)
  const draft = plan()
  const { token } = await service.prepare(draft)
  const result = await service.publish(token, draft)
  assert.equal(result.status, 'pushed')
  const file = join(stateDir, 'releases', token + '.json')
  const snapshot = JSON.parse(await fs.readFile(file, 'utf8'))
  await fs.writeFile(file, JSON.stringify({ ...snapshot, stage: 'commit', status: 'pushing' }))
  assert.equal((await start().retry(token)).sha, result.sha)
  assert.equal(git('rev-list', '--count', 'HEAD'), '2')

  // Only the status reader sees this simulated remote. No real gh, network or push is used.
  await fs.writeFile(file, JSON.stringify({ ...snapshot, github: true, repository: 'example/test' }))
  const bin = join(root, 'mock-bin')
  await fs.mkdir(bin)
  const fixtureState = join(bin, 'status')
  await fs.writeFile(fixtureState, 'auth')
  await fs.writeFile(
    join(bin, 'gh'),
    `#!/usr/bin/env node
const fs = require('node:fs')
const state = fs.readFileSync(__dirname+'/status','utf8')
const [cmd, sub] = process.argv.slice(2)
const sha = '${result.sha}'
if (state === 'auth') { console.error('Please run gh auth login'); process.exit(1) }
if (cmd === 'run' && sub === 'rerun') { fs.appendFileSync(__dirname+'/requests', '1'); fs.writeFileSync(__dirname+'/status', 'success') }
else if (cmd === 'run' && sub === 'list') console.log(JSON.stringify([{ headSha: sha, databaseId: 42, status: 'completed', conclusion: state }]))
else if (cmd === 'run' && sub === 'view') console.log(JSON.stringify({jobs:[{name:'deploy',conclusion:'success'}]}))
else if (cmd === 'api' && sub.includes('/statuses')) console.log('[{"state":"success"}]')
else if (cmd === 'api') console.log(JSON.stringify([{sha,id:73}]))
else process.exit(2)
`,
    { mode: 0o755 }
  )
  const path = process.env.PATH
  process.env.PATH = bin + ':' + path
  t.after(() => {
    process.env.PATH = path
  })
  let live = 'old version'
  t.mock.method(globalThis, 'fetch', async () => new Response(live))
  const tracker = start()
  const [unknown] = await tracker.history({ refresh: true })
  assert.equal(unknown.status, 'pushed')
  assert.match(unknown.message, /认证/)
  await fs.writeFile(fixtureState, 'failure')
  const [failed] = await tracker.history({ refresh: true })
  assert.equal(failed.status, 'failed')
  const [first, second] = await Promise.all([tracker.retry(token), tracker.retry(token)])
  assert.equal(first.status, 'deploying', first.message)
  assert.deepEqual(first, second)
  assert.equal(await fs.readFile(join(bin, 'requests'), 'utf8'), '1')
  const [waiting] = await start().history({ refresh: true })
  assert.equal(waiting.status, 'verifying', waiting.message)
  live = draft.files[post].toString()
  const verified = await start().retry(token)
  assert.equal(verified.status, 'online', verified.message)
  assert.equal(verified.runId, 42)
})
