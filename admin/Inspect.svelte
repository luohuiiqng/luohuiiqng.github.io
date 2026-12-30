<script lang="ts">
  import { onMount, onDestroy } from 'svelte'
  import {
    ArrowLeft,
    ArrowRight,
    Monitor,
    Smartphone,
    Sun,
    Moon,
    LoaderCircle,
    CircleAlert,
    CheckCircle2,
    LockKeyhole,
    FileText,
    Copy,
    RefreshCw,
    X,
    Check,
  } from 'lucide-svelte'
  import { call, formatSize, message, seriesLabel } from './shared'
  import type { Target, Article, Review, Preview, Job } from './shared'
  interface Props {
    mode: 'preview' | 'publish'
    target: Target
    article: Article | undefined
    onback: () => void
    onpublished: (job: Job) => void
  }

  let { mode, target, article, onback, onpublished }: Props = $props()
  let preview: Preview | undefined = $state()
  let review: Review | undefined = $state()
  let mobile = $state(false),
    dark = $state(false),
    view = $state('page'),
    copied = $state(false),
    working = $state(false),
    sending = $state(false),
    destroyed = false,
    stale = $state(false)
  let error = $state(''),
    zoom = $state(''),
    zoomName = $state(''),
    diff = $state('')
  let interval: ReturnType<typeof setInterval>
  let progress = $state('')
  const withdraw = $derived(target.action === 'withdraw')
  const settings = $derived(target.action === 'settings')
  const label = $derived(withdraw ? '撤下' : target.action === 'update' ? '发布更新' : '发布')
  function frameUrl(p: Preview, dark: boolean, view: string) {
    const url = new URL(p.url)
    url.pathname = view === 'page' ? p.route : view === 'series' ? '/series/' : '/'
    url.searchParams.set('theme', dark ? 'dark' : 'light')
    return url.href
  }
  async function load() {
    error = ''
    working = true
    try {
      if (mode === 'preview') {
        const p = await call<Preview>('preview', target)
        if (destroyed) void close(p.id)
        else preview = p
      } else review = await call<Review>('prepare', target)
    } catch (e) {
      error = message(e)
    } finally {
      working = false
    }
  }
  async function close(id: string) {
    await call('closePreview', { id }).catch(() => {})
  }
  async function check() {
    if (sending || working || stale || document.hidden) return
    const obj = await call<{ version: number }>(settings ? 'settings' : 'get', { id: target.id }).catch(
      () => null
    )
    stale = !!obj && obj.version !== target.version
  }
  onMount(() => {
    void load()
    interval = setInterval(check, 5000)
  })
  onDestroy(() => {
    destroyed = true
    clearInterval(interval)
    if (preview) void close(preview.id)
  })
  async function confirmRelease() {
    if (!review || sending || stale) return
    sending = true
    progress = '再次核对本机和远端版本…'
    const token = review.token
    const poll = setInterval(async () => {
      const jobs = await call<Job[]>('history').catch(() => [])
      const current = jobs.find((job) => job.id === token)
      if (current) progress = current.message
    }, 1200)
    try {
      const job = await call<Job>('publish', { ...target, token, confirm: true })
      onpublished(job)
    } catch (e) {
      error = message(e)
      review = undefined
    } finally {
      clearInterval(poll)
      sending = false
    }
  }
  async function copy(url: string) {
    await navigator.clipboard.writeText(url)
    copied = true
    setTimeout(() => (copied = false), 2000)
  }
  let photos = $derived(review?.entries.filter((item) => item.image).length || 0)
  let src = $derived(preview ? frameUrl(preview, dark, view) : '')
</script>
<svelte:window onkeydown={e=>{if(e.key==='Escape'){if(zoom)zoom='';else if(!sending)onback()}}}/>
<div class={["desk",{previewing:mode==='preview'}]}>
  <header class="bar">
    <button class="plain" disabled={sending} onclick={onback}><ArrowLeft size={18}/>{withdraw?'返回文章':'返回编辑'}</button>
    <span class="divider"></span>
    <strong>{mode==='preview'?'整页预览':label+'前检查'}</strong>
    {#if mode==='preview' && preview}
      <small>本机版本 {preview.version}</small>
      <span class="stretch"></span>
      {#if preview.route!=='/'}
        <div class="switch">
          <button class={[{chosen:view==='page'}]} onclick={()=>view='page'}>{settings?'关于页':'文章'}</button>
          {#if article?.series.trim()}
            <button class={[{chosen:view==='series'}]} onclick={()=>view='series'}>专栏</button>
          {/if}
          <button class={[{chosen:view==='home'}]} onclick={()=>view='home'}>首页</button>
        </div>
      {/if}
      <div class="switch">
        <button class={[{chosen:!mobile}]} onclick={()=>mobile=false}><Monitor size={16}/>桌面</button>
        <button class={[{chosen:mobile}]} onclick={()=>mobile=true}><Smartphone size={16}/>手机</button>
      </div>
      <button class="plain" onclick={()=>dark=!dark}>{#if dark}<Sun size={17}/>浅色{:else}<Moon size={17}/>深色{/if}</button>
    {:else}
      <span class="stretch"></span><span class="pill">{sending?'正在发布':'尚未推送'}</span>
    {/if}
  </header>
  {#if stale}<div class="warning"><CircleAlert size={18}/>本地版本已更新，请返回重新载入后再{mode==='preview'?'预览':'检查'}。</div>{/if}
  {#if working}
    <div class="empty"><LoaderCircle class="spin" size={30}/>
      <h2>{mode==='preview'?'正在用 Fuwari 生成预览…':'正在核对文件和远端，试构建博客…'}</h2>
      仅在隔离副本中构建，不会写入博客或推送。
    </div>
  {:else if error}
    <main class="interior">
      <section class="panel pad">
        <h2>{mode==='preview'?'无法生成本次预览':'本次检查或发布未完成'}</h2>
        <pre>{error}</pre>
        <div class="row buttons">
          <button class="btn primary" onclick={onback}><ArrowLeft size={16}/>{withdraw?'返回文章':'返回编辑'}</button>
          <button class="btn" onclick={load}><RefreshCw size={16}/>重试检查</button>
        </div>
      </section>
    </main>
  {:else if preview}
    {#if article && (!article.slug||!article.title||!article.published||article.published>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'}))}
      <div class="hint">未定标题、网址或未到期的日期仅在预览中临时补齐或调整。草稿保持原样。</div>
    {/if}
    {#if article?.image && article.body.includes(article.image)}
      <div class="hint">封面也出现在正文中，阅读页会显示两次。</div>
    {/if}
    <div class={["frame",{mobile}]}><iframe title="本机 Fuwari 预览" sandbox="allow-scripts allow-same-origin" {src}></iframe></div>
  {:else if review}
    {const r=$derived(review)}
    <main class="interior review">
      <div class="intro">
        <div><h1>确认{withdraw?'撤下':'发布'}内容</h1>
        <p>{withdraw?'只撤下仓库中的版本，尚未发布的本地修改会保留。':settings?'仅发布本次选中的设置。文章及其他本地修改保持原样。':'只发布这篇文章和它引用的新图片。其他草稿、未用图片和网站设置留在本机。'}</p></div>
      </div>
      <div class="columns">
        <div>
          <section class="panel pad">
            <div class="row"><h2>{r.title}</h2><span class="pill live">{settings?'网站设置':withdraw?'撤下文章':article?.path?'更新文章':'新文章'}</span></div>
            {#if article&&!withdraw}
              <div class="row meta">
                <span>{article.category||'未分类'}　{article.tags.join('、')}</span>
                {#if article.series.trim()}<span>专栏 · {seriesLabel(article)}</span>{/if}
                <span>首次发布 {article.published}</span>
              </div>
            {/if}
            <div class="row summary"><h3>将{withdraw?'修改':'公开'}的文件</h3>
              <span>{r.entries.length} 个文件 · {formatSize(r.entries.reduce((total,item)=>total+item.size,0))}</span>
            </div>
            {#each r.entries as entry}
              <div class="file">
                {#if entry.image}
                  <img src={entry.image} alt={entry.path}/>
                {:else}<span class="icon"><FileText size={19}/></span>{/if}
                <div class="name"><strong>{entry.path.split('/').pop()}</strong><small>{entry.path}</small></div>
                <span>{formatSize(entry.size)}</span>
                {#if entry.image}
                  <button class="link" onclick={()=>{zoom=entry.image||'';zoomName=entry.path}}>看大图</button>
                {:else}
                  <button class="link" onclick={()=>diff=diff===entry.path?'':entry.path}>{diff===entry.path?'收起':'看差异'}</button>
                {/if}
              </div>
              {#if diff===entry.path}
                <div class="diff">{#each entry.diff?.split('\n')||[] as line}<div class={{add:line.startsWith('+'),remove:line.startsWith('-')}}>{line||' '}</div>{/each}</div>
              {/if}
            {/each}
          </section>
          <section class="panel pad destination">
            <div class="row"><strong>发布到</strong>{r.repository}<code>{r.branch}</code></div>
            <div class="row"><span>目标网址</span><span class="url">{r.url}</span><button class="plain" aria-label="复制网址" onclick={()=>copy(r.url)}>{#if copied}<Check size={16}/>{:else}<Copy size={16}/>{/if}</button></div>
            {#if article && !article.path && !article.slug.trim()}
              <small>网址已根据标题自动生成。如需自定义，请返回编辑，在「文章设置」中填写网址标识。</small>
            {/if}
          </section>
        </div>
        <section class="panel pad checks">
          <h2>本地检查通过</h2>
          <ul>
            {#each [settings?'设置格式可构建':withdraw?'已核实当前部署':'标题、网址和发布日期有效',photos?photos+' 张新图片将一同提交':'无需上传新图片',withdraw?'原页面已从构建结果移除':'站点构建和目标页面检查通过','目标分支与文件版本已核对'] as item}
              <li><CheckCircle2 size={17}/>{item}</li>
            {/each}
          </ul>
          <div class="warning"><CircleAlert size={17}/>{withdraw?'撤下仅移除网页，公开仓库、提交历史、已发送的订阅和缓存仍可能保留原文与图片。':'仓库是公开的。推送后即可查看原文和图片，即使网页仍在部署中。请再检查是否含有隐私信息。'}</div>
          <button class={["btn primary",{red:withdraw}]} disabled={stale||sending} onclick={confirmRelease}>
            {#if sending}<LoaderCircle class="spin" size={17}/>正在提交并推送…{:else}<ArrowRight size={17}/>确认{label}{/if}
          </button>
          {#if sending}<p aria-live="polite">{progress}</p>{/if}
          <button class="btn" disabled={sending} onclick={onback}>{withdraw?'取消撤下':'返回编辑'}</button>
        </section>
      </div>
      <div class="privacy"><LockKeyhole size={15}/>确认后才写入仓库、推送、部署和线上核验。检查结果 30 分钟内有效。</div>
    </main>
  {/if}
  {#if zoom}<button class="lightbox" onclick={()=>zoom=''}><img src={zoom} alt={zoomName}/><X size={24}/></button>{/if}
</div>
<style>
  .previewing {
    height: 100dvh;
    display: flex;
    flex-direction: column;
  }
  header {
    flex-shrink: 0;
  }
  .divider {
    height: 21px;
    border-left: 1px solid var(--line);
  }
  .switch {
    display: flex;
    padding: 3px;
    background: #f2f5f3;
    border-radius: 8px;
  }
  .switch button {
    padding: 6px 11px;
    display: flex;
    align-items: center;
    gap: 6px;
    border-radius: 6px;
    color: var(--secondary);
    font-size: 14px;
  }
  .switch .chosen {
    background: white;
    color: var(--green);
    box-shadow: 0 1px 4px #143f301a;
  }
  .hint {
    padding: 6px 12px;
    color: #88522a;
    background: #fff4df;
    text-align: center;
    font-size: 13px;
  }
  .frame {
    display: flex;
    justify-content: center;
    align-items: center;
    flex: 1;
    min-height: 0;
    background: #e6ede9;
  }
  iframe {
    background: white;
    width: 100%;
    height: 100%;
    border: none;
  }
  .mobile iframe {
    width: min(390px, 100%);
    height: min(844px, 100% - 26px);
    border-radius: 16px;
    box-shadow: 0 5px 20px #143f3020;
  }
  .columns {
    display: grid;
    grid-template-columns: minmax(0, 1.78fr) minmax(310px, 1fr);
    gap: 25px;
    align-items: start;
  }
  .columns > div {
    min-width: 0;
  }
  .columns .row {
    width: 100%;
  }
  .review .meta,
  .review .summary {
    justify-content: space-between;
    font-size: 14px;
    color: var(--secondary);
  }
  .review .meta {
    margin-top: 16px;
  }
  .summary {
    margin-top: 21px;
    padding-top: 21px;
    border-top: 1px solid var(--line);
  }
  .summary h3,
  .file strong {
    color: var(--ink);
  }
  .file {
    display: flex;
    align-items: center;
    gap: 20px;
    border-bottom: 1px solid var(--line);
    padding: 18px 0;
    font-size: 14px;
    color: var(--secondary);
  }
  .file:last-child {
    border-bottom: none;
    padding-bottom: 0;
  }
  .file img,
  .icon {
    width: 63px;
    height: 50px;
    object-fit: cover;
    display: grid;
    place-items: center;
    background: #eff4f1;
    border-radius: 7px;
  }
  .file .name {
    display: grid;
    gap: 4px;
    flex: 1;
    overflow-wrap: anywhere;
  }
  .destination,
  .buttons {
    margin-top: 22px;
  }
  .destination .row + .row {
    margin-top: 12px;
  }
  .url {
    color: var(--green);
    overflow-wrap: anywhere;
  }
  .checks h2 {
    border-bottom: 1px solid var(--line);
    padding-bottom: 18px;
  }
  ul {
    list-style: none;
    padding: 0;
    margin: 24px 0 29px;
    display: grid;
    gap: 20px;
  }
  li {
    display: flex;
    align-items: center;
    gap: 12px;
    color: var(--secondary);
    font-size: 14px;
  }
  li :global(svg) {
    color: var(--green);
  }
  .checks .btn {
    margin-top: 10px;
    width: 100%;
    height: 45px;
  }
  .diff {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font:
      13px/1.85 ui-monospace,
      monospace;
    max-height: 50vh;
    overflow: auto;
    background: #f5f7f5;
  }
  .diff div {
    padding: 1px 9px;
  }
  .add {
    color: #086442;
    background: #dff7e9;
  }
  .remove {
    color: #933822;
    background: #ffece2;
  }
  @media (max-width: 900px) {
    .columns {
      grid-template-columns: 1fr;
    }
    .file {
      gap: 12px;
    }
  }
</style>
