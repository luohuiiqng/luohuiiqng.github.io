<script lang="ts">
  import { onMount } from 'svelte'
  import { ArrowLeft, Download, RefreshCw, X, AlertTriangle, LoaderCircle } from 'lucide-svelte'
  import { ApiError, call, download, message, nextSeriesOrder, seriesIndex, seriesLabel } from './shared'
  import type { Article, Overview, Job, Target } from './shared'
  import Editor from './Editor.svelte'
  import Dashboard from './Dashboard.svelte'
  import SettingsPage from './SettingsPage.svelte'
  import Inspect from './Inspect.svelte'

  let page = $state('文章管理')
  let articles: Article[] = $state([])
  let jobs: Job[] = $state([])
  let article: Article | null = $state(null)
  let settings = $state(false)
  let overview: Overview | undefined = $state()
  let operation: { mode: 'preview' | 'publish'; target: Target } | null = $state(null)
  let compare: { current: Article; original: Article; conflict: boolean } | null = $state(null)
  let saveState = $state('已保存到本机')
  let dirty = false,
    ready = $state(false),
    busy = $state(false),
    checking = $state(false),
    tracking = $state(false)
  let notification = $state(''),
    failure = $state(false)
  let timer: ReturnType<typeof setTimeout>, dismiss: ReturnType<typeof setTimeout>
  let saving: Promise<boolean> | null = null

  function notify(text: string, error = false) {
    clearTimeout(dismiss)
    notification = text
    failure = error
    if (!failure) dismiss = setTimeout(() => (notification = ''), 3300)
  }
  async function run(task: () => Promise<void>) {
    if (busy) return
    busy = true
    notification = ''
    try {
      await task()
    } catch (e) {
      notify(message(e), true)
    } finally {
      busy = false
    }
  }
  async function load() {
    articles = await call<Article[]>('list')
    jobs = await call<Job[]>('history')
    overview = await call<Overview>('overview')
    ready = true
  }
  async function verify() {
    if (checking) return
    checking = true
    try {
      const previous = overview
      const result = await call<Overview>('overview', { refresh: true })
      if (overview === previous) overview = result
    } catch (e) {
      notify(message(e), true)
    } finally {
      checking = false
    }
  }
  async function refreshJobs() {
    if (tracking) return
    tracking = true
    try {
      jobs = await call<Job[]>('history', { refresh: true })
      if (!jobs.some((j) => ['deploying', 'pushed', 'verifying'].includes(j.status))) void verify()
    } catch (e) {
      notify(message(e), true)
    } finally {
      tracking = false
    }
  }
  function start() {
    void run(async () => {
      await load()
      void verify()
    })
  }
  onMount(() => {
    start()
    const poll = setInterval(() => {
      if (!document.hidden && jobs.some((j) => ['deploying', 'pushed', 'verifying'].includes(j.status)))
        void refreshJobs()
    }, 15000)
    return () => clearInterval(poll)
  })
  function beforeLeave(e: BeforeUnloadEvent) {
    if (dirty || saving) {
      e.preventDefault()
      e.returnValue = true
    }
  }
  function changed() {
    dirty = true
    saveState = '等待保存'
    clearTimeout(timer)
    timer = setTimeout(save, 950)
  }
  async function save(): Promise<boolean> {
    clearTimeout(timer)
    if (saving) return saving
    saving = flush()
    try {
      return await saving
    } finally {
      saving = null
    }
  }
  async function flush() {
    while (article && dirty) {
      dirty = false
      saveState = '保存中…'
      try {
        const saved = await call<Article>('save', article)
        article.version = saved.version
        article.modified = saved.modified
        if (!dirty) {
          article.images = saved.images
          saveState = '已保存到本机'
        }
      } catch (e) {
        dirty = true
        if (e instanceof ApiError && e.status === 409) {
          saveState = '版本冲突'
          const current = await call<Article>('get', { id: article.id }).catch(() => null)
          if (current) compare = { current: article, original: current, conflict: true }
        } else saveState = '保存失败'
        notify(message(e), true)
        return false
      }
    }
    return true
  }
  async function back() {
    if (!(await save())) return
    await run(async () => {
      await load()
      article = null
      settings = false
    })
  }
  async function exportDraft(a: Article) {
    try {
      const blob = await call<Blob>('export', { id: a.id, version: a.version, article: dirty ? a : undefined })
      download(blob, (a.slug || 'draft') + '.zip')
    } catch (e) {
      download(new Blob([JSON.stringify(a, null, 2)], { type: 'application/json' }), 'draft-backup.json')
      notify('配图导出失败，已单独备份文字和字段。' + message(e), true)
    }
  }
  let editorId = $state(0)
  function open(a: Article) {
    editorId++
    article = a
    saveState = a.path && !a.modified ? '与仓库一致' : '已保存到本机'
    dirty = false
  }
  function writeInSeries(name: string) {
    const series = name.trim()
    if (!series) return
    void run(async () => {
      const draft = await call<Article>('create')
      draft.series = series
      draft.seriesOrder = nextSeriesOrder(seriesIndex(articles).get(series))
      open(draft)
      changed()
      await save()
    })
  }
  function act(kind: string, a?: Article) {
    if (kind === 'verify') return void verify()
    if (kind === 'history') return void refreshJobs()
    if (kind === 'refresh') {
      const previous = articles
      void call<Article[]>('list')
        .then((next) => {
          if (!busy && articles === previous) articles = next
        })
        .catch((e) => notify(message(e), true))
      return
    }
    void run(async () => {
      if (kind === 'new') return open(await call<Article>('create'))
      if (kind === 'settings') {
        settings = true
        return
      }
      if (!a) return
      const { id, version } = a
      if (kind === 'edit' || kind === 'import')
        return open(await call<Article>(kind === 'edit' ? 'get' : 'import', { id }))
      if (kind === 'export') return exportDraft(a)
      if (kind === 'compare') {
        const original = await call<Article>('baseline', { id })
        if (!original) throw new Error('仓库中没有找到原文。')
        compare = { current: a, original, conflict: false }
        return
      }
      if (kind === 'withdraw') {
        operation = { mode: 'publish', target: { id, version, action: 'withdraw' } }
        return
      }
      if (kind === 'discard' &&
        confirm('确定放弃「' + (a.title || '未命名文章') + '」的本地修改吗？修改会备份到回收站，线上页面不受影响。')) {
        await call(kind, { id, version })
        await load()
        notify('已放弃本地修改，备份可在回收站恢复。')
      }
    })
  }
  async function reloadAfterChange(text: string, sync = false) {
    await run(async () => {
      await load()
      if (sync) void verify()
      notify(text)
    })
  }
  async function inspect(mode: 'preview' | 'publish') {
    if (!(await save()) || !article) return
    const { id, version, path } = article
    notification = ''
    operation = { mode, target: { id, version, action: path ? 'update' : 'publish' } }
  }
  function retry(job: Job) {
    if (!confirm('继续核对「' + job.title + '」的发布进度？若尚未推送，可能会推送已确认的提交或重试部署。'))
      return
    void run(async () => {
      await call('retry', { id: job.id })
      await load()
      void verify()
    })
  }
  function published(job: Job) {
    settings = false
    article = null
    operation = null
    page = '发布记录'
    jobs = [job, ...jobs.filter((j) => j.id !== job.id)]
    void run(async () => {
      await load()
      void verify()
    })
  }
  function chooseNewer() {
    if (!compare || !confirm('载入最新版本会覆盖本窗口的输入。请确保已导出需要保留的内容。')) return
    const original = compare.original
    compare = null
    notification = ''
    clearTimeout(timer)
    open(original)
  }
  function asText(a: Article) {
    return [
      a.title,
      a.slug,
      a.category,
      '所属专栏　' + (seriesLabel(a) || '无'),
      a.tags.join(' · '),
      a.published,
      a.updated,
      a.description,
      a.image,
      '',
      a.body,
    ]
      .filter((v) => v != null)
      .join('\n')
  }
</script>

<svelte:window onbeforeunload={beforeLeave}/>
{#if !ready}
  <main class="desk center-screen">
    {#if busy}<LoaderCircle class="spin"/> 正在读取本地文章…
    {:else}<button class="btn" onclick={start}><RefreshCw size={16}/>重新载入</button>{/if}
  </main>
{:else}
  <div hidden={!!operation || !!compare}>
    {#if article}
      {#key editorId}
        <Editor bind:article {articles} {saveState} onchange={changed} onsave={save} onback={back}
          onpreview={()=>inspect('preview')} onpublish={()=>inspect('publish')} onexport={()=>article&&exportDraft(article)}/>
      {/key}
    {:else if settings}
      <SettingsPage onback={back} oninspect={(mode,target)=>operation={mode,target}} {notify}/>
    {:else}
      <Dashboard bind:page {articles} {jobs} {overview} {checking} {tracking} {act} {retry} {writeInSeries} {reloadAfterChange}/>
    {/if}
  </div>
  {#if operation}
    <Inspect {...operation} article={article||articles.find(a=>a.id===operation?.target.id)}
      onback={()=>operation=null} onpublished={published}/>
  {/if}
  {#if compare}
    {const c=$derived(compare)}
    <div class="desk">
      <header class="bar">
        <button class="plain" onclick={()=>compare=null}><ArrowLeft size={17}/>返回</button>
        <strong>{c.conflict?'检测到版本冲突':'比较本地修改'}</strong>
        <span class="stretch"></span>
        <button class="btn" onclick={()=>exportDraft(c.current)}><Download size={16}/>导出本地版本</button>
        {#if c.conflict}<button class="btn primary" onclick={chooseNewer}>载入最新版本</button>{/if}
      </header>
      <main class="interior">
        <div class="halves">
          {#each [c.original,c.current] as item,i}
            <section class="panel pad"><h2>{i?'当前输入':c.conflict?'本机最新版本':'仓库原文'}</h2><pre>{asText(item)}</pre></section>
          {/each}
        </div>
      </main>
    </div>
  {/if}
{/if}
{#if notification}
  <div role="status" class={["notice",{failure}]}>
    {#if failure}<AlertTriangle size={19}/>{/if}
    <span>{notification}</span><button aria-label="关闭提示" onclick={()=>notification=''}><X size={17}/></button>
  </div>
{/if}
{#if busy&&ready}<div class="waiting"><LoaderCircle class="spin" size={17}/>正在处理…</div>{/if}
