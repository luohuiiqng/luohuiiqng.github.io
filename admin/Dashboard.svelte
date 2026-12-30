<script lang="ts">
  import {
    ArrowUpRight,
    BookOpenText,
    CheckCircle2,
    ChevronDown,
    FileText,
    FolderOpen,
    History,
    Image as Picture,
    LibraryBig,
    Ellipsis,
    LockKeyhole,
    Plus,
    RefreshCw,
    Search,
    SlidersHorizontal,
    SquarePen,
    Tags,
    Trash2,
    X,
    ArrowDownWideNarrow,
    CircleAlert,
    FileInput,
    ScrollText,
    ChevronRight,
    PenLine,
    Images,
    EyeOff,
    Undo2,
  } from 'lucide-svelte'
  import { assetUrl, siteUrl, articleUrl, formatSize, formatTime, seriesIndex, seriesLabel } from './shared'
  import type { Article, Job, Overview, RemovalAction } from './shared'
  import RemovalDialog from './RemovalDialog.svelte'
  import SyncRemovals from './SyncRemovals.svelte'
  interface Props {
    page: string
    articles: Article[]
    overview: Overview | undefined
    jobs: Job[]
    checking: boolean
    tracking: boolean
    act: (kind: string, article?: Article) => void
    retry: (job: Job) => void
    writeInSeries: (name: string) => void
    reloadAfterChange: (text: string, sync?: boolean) => Promise<void>
  }

  let { page = $bindable(), articles, overview, jobs, checking, tracking, act, retry, writeInSeries, reloadAfterChange }: Props = $props()
  const nav = [
    ['文章管理', ScrollText],
    ['草稿箱', PenLine],
    ['专栏管理', LibraryBig],
    ['图片库', Picture],
    ['分类与标签', Tags],
    ['回收站', Trash2],
    ['发布记录', History],
    ['网站设置', SlidersHorizontal],
  ] as const
  const status: Record<string, string> = {
    local: '仅本机',
    synced: '已同步',
    writing: '写入中',
    committed: '已提交',
    pushing: '推送中',
    pushed: '已推送',
    deploying: '部署中',
    verifying: '线上待核验',
    online: '已上线',
    withdrawn: '已撤下',
    failed: '发布未完成',
  }
  const info: Record<string, string> = {
    草稿箱: '未发布的新稿保存在这台 Mac 上，可导出文章和配图。',
    回收站: '恢复后可继续编辑，文章不会自动发布。本地操作不会更改线上页面。',
    专栏管理: '把同一主题的文章排成一组。在文章设置中可以调整篇序、加入或移出专栏。',
    图片库: '按文章查看配图。写作时可以从图库选图，复制到当前草稿。',
    分类与标签: '点击分类或标签查看文章，在文章设置里修改归类。',
    发布记录: '跟踪每次提交、推送和 GitHub Pages 的部署结果。',
  }
  let filter = $state('全部'),
    q = $state(''),
    category = $state(''),
    series = $state(''),
    newSeries = $state(''),
    tag = $state(''),
    sort = $state('最近编辑'),
    gallery = $state(''),
    menu = $state(''),
    drawer = $state(false)
  let zoom = $state(''),
    zoomName = $state('')
  function counts(items: string[]) {
    const map = new Map<string, number>()
    for (const item of items) map.set(item, (map.get(item) || 0) + 1)
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b, 'zh-CN'))
  }
  function go(name: string) {
    drawer = false
    menu = ''
    if (name === '网站设置') return act('settings')
    page = name
    filter = '全部'
    q = tag = category = series = newSeries = gallery = ''
    if (name === '发布记录') act('history')
    else act('refresh')
  }
  function closeMenu(e: MouseEvent) {
    if (!(e.target as HTMLElement).closest('.more')) menu = ''
  }
  function action(name: string, a: Article) {
    menu = ''
    act(name, a)
  }
  function cover(a: Article) {
    return a.images.find((img) => img.path === a.image.replace(/^\.\//, ''))
  }
  const titleOf = (a: Article) => a.title.trim() || '未命名文章'
  function statusOf(a: Article) {
    if (a.trashed) return a.path ? '仓库文章' : '本地草稿'
    if (a.status === 'draft') return '本地草稿'
    if (a.status === 'withdrawn') return verified ? '已撤下' : '本地撤下'
    return verified ? '已上线' : '待核验'
  }
  let trash = $derived(page === '回收站')
  let all = $derived(articles.filter((a) => a.status !== 'source' && !a.trashed))
  let groups = $derived(seriesIndex(all))
  let drafts = $derived(all.filter((a) => a.status === 'draft'))
  let sources = $derived(articles.filter((a) => a.status === 'source'))
  let archived = $derived(articles.filter((a) => a.trashed))
  let online = $derived(all.filter((a) => a.status === 'published'))
  let changed = $derived(all.filter((a) => a.modified && a.path))
  let withdrawn = $derived(all.filter((a) => a.status === 'withdrawn'))
  let tabs = $derived([
    ['全部', all],
    ['草稿', drafts],
    ['已上线', online],
    ['有修改', changed],
    ['已撤下', withdrawn],
  ] as const)
  let categories = $derived(counts((trash ? archived : all).map((a) => a.category || '未分类')))
  let tags = $derived(counts(all.flatMap((a) => [...new Set(a.tags)])))
  let pool = $derived(
    trash ? archived : page === '草稿箱' ? drafts : tabs.find(([name]) => name === filter)?.[1] || all
  )
  let seriesNames = $derived(trash ? counts(archived.map(a=>a.series.trim()).filter(Boolean)).map(([name])=>name) : [...groups.keys()])
  let rows = $derived(
    pool
      .filter(
        (a) =>
          (!category || (a.category || '未分类') === category) &&
          (!series || a.series.trim() === series) &&
          (!tag || a.tags.includes(tag)) &&
          [a.title, a.body, a.series, ...a.tags].join(' ').toLowerCase().includes(q.trim().toLowerCase())
      )
      .sort((a, b) =>
        sort === '发布时间'
          ? b.published.localeCompare(a.published)
          : b.editedAt.slice(0, 16).localeCompare(a.editedAt.slice(0, 16)) ||
            b.published.localeCompare(a.published)
      )
  )
  let images = $derived(
    all.filter((a) => !gallery || a.id === gallery).flatMap((a) => a.images.map((img) => ({ a, img })))
  )
  let awaiting = $derived(
    jobs.find((job) => job.sha && job.sha === overview?.head && !['local', 'synced', 'online', 'withdrawn'].includes(job.status))
  )
  let pending = $derived(jobs.some(job=>job.localOnly && job.status==='local'))
  let verified = $derived(overview?.verified && !awaiting)
  // Bind selection to one result set so that changing filters or reloading never targets hidden rows.
  let selection = $state.raw<{ rows: Article[]; ids: Set<string> }>()
  let selected = $derived(selection?.rows === rows ? selection.ids : new Set<string>())
  let eligible = $derived(rows.filter((a) => !a.conflict))
  let chosen = $derived(eligible.filter((a) => selected.has(a.id)))
  let manage = $state.raw<{action: RemovalAction; targets: Article[]} | null>(null)
  function toggle(id: string) {
    const ids = new Set(selected)
    if (!ids.delete(id)) ids.add(id)
    selection = { rows, ids }
  }
  function review(action: RemovalAction, targets: Article[]) {
    menu = ''
    manage = { action, targets }
  }
</script>
<svelte:window onclick={closeMenu} onkeydown={e=>{if(e.key==='Escape'){menu=zoom='';drawer=false}}}/>
<div class="desk layout">
  {#if drawer}<button class="scrim" onclick={()=>drawer=false} aria-label="关闭导航"></button>{/if}
  <aside class={[{drawer}]}>
    <button class="brand" onclick={()=>go('文章管理')}><img src="/lotus-portrait.webp" alt="" width="40" height="40"/>行远集</button>
    <div class="caption">本地博客管理</div>
    <button class="btn primary new" onclick={()=>act('new')}><Plus size={19}/>新建文章</button>
    <nav>
      {#each nav as [name,Icon],i}
        {#if i===0||name==='发布记录'}<div class={["section",{divided:name==='发布记录'}]}>{i===0?'内容':'站点'}</div>{/if}
        <button class={[{active:page===name}]} aria-current={page===name?'page':undefined} onclick={()=>go(name)}>
          <Icon size={18}/>{name}
          {#if i<2}<span>{i===0?all.length:drafts.length}</span>
          {:else if name==='回收站'}<span>{archived.length}</span>{/if}
        </button>
      {/each}
    </nav>
    <footer><strong><i></i>本机已连接</strong><small>{location.hostname} · {location.port}</small></footer>
  </aside>
  <div class="workspace">
    <header class="bar">
      <button class="mobile plain" onclick={()=>drawer=true} aria-label="展开导航"><BookOpenText size={22}/></button>
      <strong>行远集</strong><span class="slash">/</span><span class="muted">{page}</span>
      <a class="visit" href={siteUrl} target="_blank" rel="noreferrer">访问博客 <ArrowUpRight size={18}/></a>
    </header>
    <main>
      <div class="intro">
        <div>
          <h1>{page}</h1>
          {#if page==='文章管理'}
            <p>{verified?online.length+' 篇已上线':online.length+' 篇待核验'}，{drafts.length} 篇草稿{#if withdrawn.length}，{withdrawn.length} 篇{verified?'已撤下':'本地撤下'}{/if}。{#if changed.length}另有 {changed.length} 篇文章在本机修改过。{/if}</p>
          {:else}<p>{info[page]}</p>{/if}
        </div>
        {#if page==='文章管理'}
          <button class="plain sync" disabled={checking} onclick={()=>act('verify')} title={overview?.message}>
            <RefreshCw class={checking?'spin':''} size={15}/>
            {checking?'核对线上状态中…':verified?formatTime(overview?.checkedAt)+'核对过线上状态':'重新核对线上状态'}
          </button>
        {:else if page==='图片库'}
          <select aria-label="按文章筛选图片" bind:value={gallery}><option value="">所有文章</option>{#each all as a}<option value={a.id}>{titleOf(a)}</option>{/each}</select>
        {:else if page==='发布记录'}
          <button class="btn" disabled={tracking} onclick={()=>act('history')}><RefreshCw class={tracking?'spin':''} size={16}/>刷新进度</button>
        {/if}
      </div>
      {#if page==='文章管理' && !checking && overview && !verified}
        <div class="warning"><CircleAlert size={17}/><div>
          {awaiting?.message||overview.message} 仍可在本机编辑、撤下或移入回收站。
          {#if pending}<button class="link" onclick={()=>go('发布记录')}>检查待同步的更改 <ChevronRight size={14}/></button>{/if}
        </div></div>
      {/if}

      {#if page==='文章管理'||page==='草稿箱'||trash}
        <section class="panel listing">
          <div class="tools">
            {#if page==='文章管理'}
              <div class="tabs">{#each tabs as [name,items]}
                <button class={[{selected:filter===name}]} onclick={()=>filter=name}>{!verified&&name==='已上线'?'待核验':!verified&&name==='已撤下'?'本地撤下':name} {items.length}</button>
              {/each}</div>
            {:else}<strong>{trash?'本机回收站':'本地草稿'}　{pool.length}</strong>{/if}
            <div class="filters">
              <label class="search"><Search size={17}/><input aria-label="搜索文章" placeholder="搜索文章、标签或专栏" bind:value={q}/>
                {#if q}<button aria-label="清空搜索" onclick={()=>q=''}><X size={15}/></button>{/if}
              </label>
              <label class="pick"><select aria-label="筛选分类" bind:value={category}><option value="">全部分类</option>{#each categories as [c]}<option>{c}</option>{/each}{#if category && !categories.some(([c])=>c===category)}<option>{category}</option>{/if}</select><ChevronDown size={15}/></label>
              {#if seriesNames.length || series}
                <label class="pick"><select aria-label="筛选专栏" bind:value={series}>
                  <option value="">全部专栏</option>
                  {#each seriesNames as name}<option value={name}>{name}</option>{/each}
                  {#if series && !seriesNames.includes(series)}<option>{series}</option>{/if}
                </select><ChevronDown size={15}/></label>
              {/if}
            </div>
          </div>
          {#if tag}<button class="tag" onclick={()=>tag=''}>标签 · {tag}<X size={14}/></button>{/if}
          <div class={['table-row heading',{selecting:chosen.length>0}]}>
            <input class="check" type="checkbox" aria-label="全选当前筛选结果" title="全选当前筛选结果，跳过有冲突的文章"
              disabled={!eligible.length} checked={chosen.length>0 && chosen.length===eligible.length}
              indeterminate={chosen.length>0 && chosen.length<eligible.length}
              onchange={(e)=>selection=e.currentTarget.checked ? {rows,ids:new Set(eligible.map(a=>a.id))} : undefined}/>
            {#if chosen.length}
              <div class="batch">
                <strong aria-live="polite">已选 {chosen.length} 篇</strong>
                <button class="clear" onclick={()=>selection=undefined}>取消选择</button>
                <div class="batch-actions">
                  {#if trash}
                    <button onclick={()=>review('restore',chosen)}><Undo2 size={15}/>恢复</button>
                    <button class="danger" onclick={()=>review('purge',chosen)}><Trash2 size={15}/>永久删除</button>
                  {:else}
                    {#if chosen.every(a=>a.status==='published')}
                      <button onclick={()=>review('withdraw',chosen)}><EyeOff size={15}/>本地撤下</button>
                    {/if}
                    <button class="danger" onclick={()=>review('trash',chosen)}><Trash2 size={15}/>移入回收站</button>
                  {/if}
                </div>
              </div>
            {:else}
              <span>文章</span><span class="category">分类</span><span>{trash?'来源':'状态'}</span>
              <button class="sorting" title="切换排序方式" onclick={()=>sort=sort==='最近编辑'?'发布时间':'最近编辑'}>{sort}<ArrowDownWideNarrow size={14}/></button>
              <span>操作</span>
            {/if}
          </div>
          {#each rows as a (a.id)}
            {const img=$derived(cover(a))}
            <div class={['table-row entry',{chosen:selected.has(a.id)}]}>
              <input type="checkbox" class="check" aria-label={'选择 · '+titleOf(a)}
                disabled={a.conflict} title={a.conflict?'请先处理原文冲突':undefined}
                checked={selected.has(a.id)} onchange={()=>toggle(a.id)}/>
              <button class="article" disabled={trash&&a.conflict} onclick={()=>trash?review('restore',[a]):action('edit',a)}>
                <span class="thumb">{#if img}<img src={assetUrl(a.id,img.path)} alt=""/>{:else}<FileText size={21} strokeWidth={1.6}/>{/if}</span>
                <span class="text"><strong>{titleOf(a)}</strong><small>
                  {#if a.series}<span class="series-label">{seriesLabel(a)}</span>{/if}
                  {a.tags.join(' · ') || (a.series ? '' : a.description || '暂无标签')}
                </small></span>
              </button>
              <span class="category">{a.category||'未分类'}</span>
              <div class="state">
                <span class={["pill",{live:!trash&&verified&&a.status==='published'}]}>
                  {statusOf(a)}
                </span>
                {#if a.conflict}<small>原文有变化</small>{:else if a.modified&&a.path}<small>有本地修改</small>{/if}
              </div>
              <span class="when">{sort==='最近编辑'?formatTime(a.editedAt):a.published||'未设置'}</span>
              <div class="actions">
                <button class="link" disabled={trash&&a.conflict} onclick={()=>trash?review('restore',[a]):action('edit',a)}>{trash?'恢复':a.path?'编辑':'继续写'}</button>
                <div class="more">
                  <button class="plain" aria-label={'更多操作 · '+titleOf(a)} aria-expanded={menu===a.id} onclick={()=>menu=menu===a.id?'':a.id}><Ellipsis size={22}/></button>
                  {#if menu===a.id}
                    <div class="popup">
                      {#if a.status==='published'}<a href={articleUrl(a)} target="_blank" rel="noreferrer">查看线上原文 <ArrowUpRight size={15}/></a>{/if}
                      {#if a.path&&a.modified}<button onclick={()=>action('compare',a)}>比较版本</button>{/if}
                      <button onclick={()=>action('export',a)}>导出 Markdown 和图片</button>
                      {#if trash}
                        <button class="danger" disabled={a.conflict} onclick={()=>review('purge',[a])}>永久删除</button>
                      {:else}
                        {#if a.path&&a.modified}<button onclick={()=>action('discard',a)}>放弃本地修改</button>{/if}
                        {#if a.status==='published'}
                          <button disabled={a.conflict} onclick={()=>action('withdraw',a)}>检查并撤下线上文章</button>
                          <button disabled={a.conflict} onclick={()=>review('withdraw',[a])}>本地撤下</button>
                        {/if}
                        <button class="danger" disabled={a.conflict} onclick={()=>review('trash',[a])}>移入回收站</button>
                      {/if}
                    </div>
                  {/if}
                </div>
              </div>
            </div>
          {:else}
            <div class="empty"><FolderOpen size={30}/>{q||category||tag||series?'没有匹配的文章':trash?'回收站里还没有文章':'这里还没有文章'}
              {#if !trash}<button class="link" onclick={()=>act('new')}>新建文章</button>{/if}
            </div>
          {/each}
        </section>
        {#if sources.length&&!trash}
          {#each sources as source}
            <div class="source">
              <FileInput size={17}/><span>发现本机文件 <code>{source.path.split('/').pop()}</code>，尚未导入。</span>
              <button class="link" title={source.path} onclick={()=>act('import',source)}>复制到草稿箱 <ChevronRight size={14}/></button>
            </div>
          {/each}
        {/if}
        <div class="privacy"><LockKeyhole size={14}/>本地草稿和未发布的修改只保存在这台 Mac 上。</div>
      {:else if page==='专栏管理'}
        <form class="panel series-create" onsubmit={e=>{e.preventDefault();writeInSeries(newSeries)}}>
          <label for="new-series">新建专栏</label>
          <input id="new-series" aria-label="新专栏名称" placeholder="输入专栏名称，例如「学习笔记」" bind:value={newSeries}/>
          <button class="btn primary" disabled={!newSeries.trim()}><Plus size={17}/>{groups.has(newSeries.trim())?'续写下一篇':'写第一篇'}</button>
        </form>
        {#each groups as [name,chapters],i (name)}
          <section class="panel series-panel">
            <div class="series-actions">
              <button class="link" onclick={()=>{go('文章管理');series=name}}>筛选文章</button>
              <button class="btn" onclick={()=>writeInSeries(name)}><PenLine size={16}/>续写下一篇</button>
            </div>
            <details open={i===0}>
              <summary>
                <ChevronRight size={18}/><strong>{name}</strong><span>{chapters.length} 篇</span>
              </summary>
              <ol>
                {#each chapters as a (a.id)}
                  <li>
                    <button onclick={()=>act('edit',a)}>
                      <span class="series-order">{a.seriesOrder ?? '自动'}</span>
                      <span class="series-title">{titleOf(a)}</span>
                      <small>{a.published||'未定日期'}</small>
                      <span class={['pill',{live:verified&&a.status==='published'}]}>{statusOf(a)}</span>
                      <SquarePen size={16}/>
                    </button>
                  </li>
                {/each}
              </ol>
            </details>
          </section>
        {:else}
          <section class="panel empty"><LibraryBig size={32}/>暂无专栏。可在上方写第一篇，或给已有文章设置专栏名称。</section>
        {/each}
        <div class="privacy"><LockKeyhole size={14}/>这里包含本地草稿。博客目录只展示已公开的文章。</div>
      {:else if page==='分类与标签'}
        <div class="halves">
          {#each [categories,tags] as items,i}
            <section class="panel pad"><h2>{i?'标签':'分类'}　{items.length}</h2>
              {#each items as [name,count]}
                <button class="taxon" onclick={()=>{go('文章管理');if(i)tag=name;else category=name}}>
                  {i?'# ':''}{name}<span class="stretch"></span>{count} 篇 <ChevronRight size={15}/>
                </button>
              {:else}<div class="empty">文章设置中可添加{i?'标签':'分类'}</div>{/each}
            </section>
          {/each}
        </div>
      {:else if page==='图片库'}
        {#if images.length}
          <div class="gallery">
            {#each images as {a,img}}
              <article class="panel">
                <button class="photo" onclick={()=>{zoom=assetUrl(a.id,img.name);zoomName=img.name}}><img src={assetUrl(a.id,img.name)} alt={img.name}/></button>
                <div class="details"><button class="link" onclick={()=>act('edit',a)}><SquarePen size={15}/>{titleOf(a)}</button>
                  <p>{img.width} × {img.height} · {formatSize(img.size)}</p>
                  <small>{img.local?'本地副本':'仓库图片'} · 正文 {img.count} 处 {cover(a)?.name===img.name?'· 封面':''}</small>
                </div>
              </article>
            {/each}
          </div>
        {:else}
          <section class="panel empty"><Images size={32}/>这{gallery?'篇文章':'里'}还没有图片。编辑文章时可以拖放照片或粘贴截图。</section>
        {/if}
      {:else if page==='发布记录'}
        <SyncRemovals {jobs} ondone={(text:string)=>reloadAfterChange(text,true)}/>
        {#each jobs as job}
          <section class="panel pad job">
            <div class="row">
              <h2>{job.title}</h2>
              <span class={["pill",{live:job.status==='online'}]}>{status[job.status]||job.status}</span>
              <small>{new Date(job.updatedAt).toLocaleString('zh-CN')}</small>
            </div>
            <p>{job.message}</p>
            <div class="row">
              {#if job.sha}<code>{job.sha.slice(0,8)}</code>{/if}
              <details><summary>查看 {job.files.length} 个文件</summary>{#each job.files as file}<pre>{file}</pre>{/each}</details>
              <div class="stretch"></div>
              {#if job.runUrl}<a target="_blank" rel="noreferrer" href={job.runUrl}>工作流日志 ↗</a>{/if}
              {#if job.status==='online'}<a href={job.url} target="_blank" rel="noreferrer"><CheckCircle2 size={16}/>打开页面</a>{/if}
              {#if job.retryable}<button class="btn" onclick={()=>retry(job)}>继续核对 / 重试</button>{/if}
            </div>
          </section>
        {:else}
          <section class="panel empty"><History size={32}/>还没有从这台 Mac 发起的发布。确认发布后，可以在这里查看部署进度。</section>
        {/each}
      {/if}
    </main>
  </div>
  {#if zoom}<button class="lightbox" onclick={()=>zoom=''}><img src={zoom} alt={zoomName}/><X size={24}/></button>{/if}
</div>
{#if manage}
  <RemovalDialog {...manage} onback={refresh=>{manage=null;if(refresh)act('refresh')}}
    onapplied={text=>{manage=null;selection=undefined;void reloadAfterChange(text)}}/>
{/if}
