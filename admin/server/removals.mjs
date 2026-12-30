import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { rm, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { inside, matchesBlob } from './images.mjs'
import { finishRemovalImages, planRemovalImages } from './removal-images.mjs'

const names = { trash: '移入回收站', restore: '恢复', purge: '永久删除', withdraw: '本地撤下' }
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const check = (ok, message) => {
  if (!ok) throw new Error(message)
}

// The request supplies only article ids and versions. Recompute the exact paths
// and bytes server-side on both sides of the confirmation dialog.
export function createRemovalManager({
  root,
  stateDir,
  articles,
  dir,
  ready,
  head,
  ensureMain,
  git,
  atomic,
  readJSON,
  save,
  load,
  commit,
  recover,
}) {
  const pending = new Map()
  const journal = join(dir, 'removal-in-progress.json')
  const storage = { root, stateDir }
  async function inspect(action, targets) {
    const base = await head()
    const plan = articles.removalPlan(action, targets)
    const { items, files, tree } = plan
    const { remove, kept, local } =
      action === 'purge' ? planRemovalImages(storage, plan) : { remove: [], kept: [], local: [] }
    for (const path of remove) files[path] = null
    const list = Object.keys(files).sort()
    const posts = items.filter((a) => a.path)
    const before = {},
      digests = {}
    if (posts.length) {
      await ensureMain(base)
      const paths = posts.flatMap(({ slug }) => [
        'src/content/posts/' + slug + '.md',
        'src/content/posts/' + slug + '/index.md',
      ])
      const dirty = await git(
        'status',
        '--porcelain=v1',
        '--untracked-files=all',
        '--ignored',
        '--',
        ...paths,
        ...remove
      )
      check(!dirty, '目标文章或配图有未提交的修改，请先核对，整批操作已暂停。')
    }
    for (const path of list) {
      const source = posts.some((a) => a.path === path)
      const image = posts.some((a) => {
        const folder = 'src/content/posts/' + a.slug + '/images/'
        return (
          path.startsWith(folder) &&
          /^[a-z0-9][a-z0-9._-]*\.(?:png|webp|jpe?g|gif|avif)$/i.test(path.slice(folder.length))
        )
      })
      const allowed =
        action === 'purge'
          ? (source || image) && files[path] === null
          : source && Buffer.isBuffer(files[path])
      check(allowed && tree.has(path), '清单中有不属于所选文章的文件。')
      const current = readFileSync(inside(root, path))
      check(matchesBlob(tree.get(path), current), '文件有改动，请先核对。')
      before[path] = digest(current)
      digests[path] = files[path] === null ? null : digest(files[path])
    }
    const assets = local.map((path) => [path, digest(readFileSync(inside(stateDir, path)))])
    const fingerprint = digest(JSON.stringify([base, action, items, before, digests, kept, assets]))
    const confirmation = action === 'purge' ? '永久删除 ' + items.length + ' 篇' : ''
    return { base, action, items, files, list, local, kept, before, digests, fingerprint, confirmation }
  }

  async function prepare({ action, targets }) {
    const plan = await inspect(action, targets)
    const token = randomUUID()
    for (const [id, ticket] of pending) if (ticket.expires < Date.now()) pending.delete(id)
    const items = plan.items.map(({ id, version, title, path, slug }) => ({ id, version, title, path, slug }))
    pending.set(token, {
      action,
      targets: items.map(({ id, version }) => ({ id, version })),
      fingerprint: plan.fingerprint,
      expires: Date.now() + 15 * 60_000,
    })
    return {
      token,
      action,
      items,
      files: plan.list,
      kept: plan.kept,
      localImages: plan.local.length,
      confirmation: plan.confirmation,
    }
  }

  // The journal lives outside Git and is removed after reconciliation. In
  // particular a private revision must never become part of a release record.
  async function finish() {
    await ready()
    const entry = await readJSON(journal)
    if (!entry) return
    const task = entry.id ? await load(entry.id) : null
    let sha = entry.base
    let committed = !entry.id
    if (task) {
      check(task.localOnly && task.id === entry.id, '本机操作记录不匹配。')
      committed = task.stage === 'local' || (await recover(task))
      if (committed) sha = task.sha
      else await save(task, 'failed', '本地提交未完成，已恢复本次写入。请核对工作区。')
    }
    if (committed) {
      articles.finishRemoval(entry, sha)
      finishRemovalImages(storage, entry.local)
      if (task) {
        task.stage = 'local'
        await save(task, 'local', '已在本机提交。线上站点尚未同步。')
      }
    }
    if (task) await rm(join(dir, task.id), { recursive: true, force: true })
    await unlink(journal)
    return committed
  }

  async function apply({ token, confirmation }) {
    const ticket = pending.get(token)
    check(ticket && ticket.expires > Date.now(), '确认已过期，请重新选择文章。')
    const plan = await inspect(ticket.action, ticket.targets)
    check(plan.fingerprint === ticket.fingerprint, '文章、配图或本机版本已变化，请重新检查。')
    check(!plan.confirmation || plan.confirmation === confirmation, '请完整输入永久删除确认短语。')
    pending.delete(token)
    await ready()
    check(!(await readJSON(journal)), '上次操作尚未完成，请先重启后台核对。')
    const { items, action, base, list, before, digests, local } = plan
    const tracked = items.filter((item) => list.includes(item.path))
    const routes = tracked.map((a) => '/posts/' + a.slug + '/')
    const id = list.length ? token : null
    await atomic(journal, JSON.stringify({ action, items, local, base, id }))
    let error
    if (id) {
      // Only public repository data (never a private title or draft path) goes in Git.
      const task = {
        id,
        action,
        localOnly: true,
        title: names[action] + ' · ' + tracked.length + ' 篇文章',
        routes,
        route: routes[0],
        files: list,
        head: base,
        before,
        spec: { digests },
        written: [],
        createdAt: new Date().toISOString(),
        stage: 'commit',
      }
      try {
        await save(task, 'writing', '正在处理本机文件。')
        await commit(task, plan)
        await save(task, 'committed', '正在更新本地文章记录。')
      } catch (e) {
        error = e
      }
    }
    if (!(await finish())) throw error || new Error('本地操作中断，请核对文件后重试。')
    const result = { trash: '已移入回收站', restore: '已恢复', purge: '已永久删除', withdraw: '已在本机撤下' }
    return {
      message:
        result[action] +
        ' ' +
        items.length +
        ' 篇。' +
        (id ? '仅在本机生效，可到发布记录检查同步。' : '未推送。'),
    }
  }

  return { prepare, apply, finish }
}
