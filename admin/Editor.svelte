<script lang="ts">
  import { onMount, tick } from 'svelte'
  import {
    ArrowLeft,
    ArrowRight,
    Bold,
    CheckCircle2,
    ChevronDown,
    CircleAlert,
    CodeXml,
    Eye,
    Heading2,
    Image as Photo,
    Images,
    ImagePlus,
    Italic,
    Link,
    List,
    LoaderCircle,
    LockKeyhole,
    PanelRight,
    Plus,
    Redo2,
    Search,
    Trash2,
    Undo2,
    X,
    ZoomIn,
  } from 'lucide-svelte'
  import {
    assetUrl,
    upload,
    copyImage,
    deleteImage,
    formatSize,
    seriesIndex,
    siteUrl,
    message,
    type Article,
    type Asset,
  } from './shared'
  import { createWriter, type Pending, type Purpose } from './editor/writer'
  import { canonical, type Picture } from './editor/markdown'
  import './editor/editor.css'

  interface Props {
    article: Article
    articles: Article[]
    saveState: string
    onchange: () => void
    onsave: () => Promise<boolean>
    onback: () => void
    onpreview: () => void
    onpublish: () => void
    onexport: () => void
  }

  let {
    article = $bindable(),
    articles,
    saveState,
    onchange,
    onsave,
    onback,
    onpreview,
    onpublish,
    onexport,
  }: Props = $props()

  let host: HTMLDivElement
  let root: HTMLDivElement
  let title: HTMLTextAreaElement
  let picker: HTMLInputElement
  let properties = $state<HTMLElement>()
  let writer: ReturnType<typeof createWriter>
  let narrow = $state(window.innerWidth < 1100)
  let open = $state(window.innerWidth >= 1100)
  let tab: 'settings' | 'pictures' = $state('settings')
  let source = $state(false)
  let lossless = $state(false)
  let showUnused = $state(false)
  let selected: Picture | undefined = $state.raw()
  let pictures: Picture[] = $state.raw([])
  let selectedPath = $state('')
  let jobs: Pending[] = $state.raw([])
  let importId = 0
  let importing: Promise<void> = Promise.resolve()
  const tasks = new Map<number, () => Promise<Asset>>()
  let dialog: HTMLDialogElement
  let mode: 'library' | 'zoom' | 'link' | 'delete' = $state('library')
  let fullSize = $state(false)
  let purpose: Purpose = $state('insert')
  let link = $state('')
  let query = $state('')
  let toDelete: Asset | undefined = $state()
  let busy = $state(false)
  let tip = $state('')
  let tags = $state('')
  let detail: { path: string; at: number; before: string } | undefined = $state()

  const stateNames = { draft: '本地草稿', published: '已发布', withdrawn: '已撤下', source: '本地原文' }

  function countCharacters(body: string, images: Picture[]) {
    let text = body.replace(/\r\n/g, '\n')
    for (const pic of [...images].reverse()) text = text.slice(0, pic.from) + text.slice(pic.to)
    return [...text.replace(/[\s*_#>`~]/gu, '')].length
  }
  function fitTitle() {
    if (!title?.clientWidth) return
    title.style.height = 'auto'
    title.style.height = title.scrollHeight + 'px'
  }
  function setView(isSource: boolean) {
    source = isSource
    writer.source(source)
  }
  function expose(name: typeof tab) {
    tab = name
    open = true
    if (properties) properties.scrollTop = 0
  }
  function choose(path: string) {
    selectedPath = path
    expose('pictures')
  }
  function browse(asset: Asset) {
    selectedPath = asset.path
    writer.show(
      pictures.find((p) => p.path === asset.path),
      false
    )
    if (properties) properties.scrollTop = 0
  }
  function locate(pic: Picture) {
    writer.show(pic)
    if (narrow) open = false
  }
  function setCover(path: string) {
    writer.setCover(article.image, path)
  }
  function setSeries(value: string) {
    article.series = value
    if (!value.trim()) article.seriesOrder = null
    onchange()
  }
  function setOrder(input: HTMLInputElement) {
    article.seriesOrder = input.value === '' ? null : input.valueAsNumber
    onchange()
  }
  function adjustAlt(pic: Picture, value: string) {
    if (pic.alt !== value) writer.editAlt(pic, value)
  }
  function toggleDecoration(pic: Picture, checked: boolean) {
    const alt = checked ? '' : detail?.before || ''
    detail = checked ? { path: pic.path, at: pic.from, before: pic.alt } : undefined
    adjustAlt(pic, alt)
  }
  function openDialog(next: typeof mode) {
    mode = next
    fullSize = false
    link = ''
    query = ''
    tick().then(() => {
      if (!dialog.open) dialog.showModal()
    })
  }
  function addLink() {
    const url = link.trim()
    if (!url || !/^(https?:\/\/|mailto:|#|\.?\.?\/)/i.test(url)) return
    dialog.close()
    writer.format('link', url.replaceAll(' ', '%20').replaceAll('(', '%28').replaceAll(')', '%29'))
  }
  function requestFile(next: Purpose) {
    purpose = next
    picker.value = ''
    picker.multiple = next === 'insert'
    picker.click()
  }
  function pickFile() {
    if (picker.files?.length) files(Array.from(picker.files), writer.at(), purpose)
  }
  function addJob(label: string, at: number, role: Purpose, load: () => Promise<Asset>) {
    const target = role === 'replace' ? selected : undefined
    if (role === 'replace' && !target) return
    const id = ++importId
    tasks.set(id, load)
    writer.sendJobs([...jobs, { id, label, at: target?.from ?? at, purpose: role, replacePath: target?.path }])
    runJob(id)
  }
  function files(list: File[], at: number, role: Purpose = 'insert') {
    tip = ''
    if (list.length > 10) {
      tip = '一次最多导入 10 张图片，请分批选择。'
      return
    }
    const id = article.id
    const keep = lossless
    for (const file of list)
      addJob(file.name || '剪贴板图片', at, role, () => {
        if (file.size > 20 * 1024 * 1024) throw new Error('图片超过 20 MiB，请缩小后重试')
        return upload(id, file, keep)
      })
  }
  function runJob(id: number) {
    const load = tasks.get(id)
    if (!load) return
    tip = ''
    writer.sendJobs(jobs.map((j) => (j.id === id ? { ...j, error: undefined } : j)))
    const owner = article.id
    // Sequentially decode large photos. The editor maps every remaining anchor through
    // user changes and earlier inserts, so typing during a batch cannot reorder the photos.
    importing = importing.then(async () => {
      if (article.id !== owner || !tasks.has(id) || !writer.job(id)) return
      try {
        const asset = await load()
        if (article.id !== owner || !tasks.has(id)) return
        const job = writer.job(id)
        if (!job) return
        if (!article.images.some((a) => a.path === asset.path)) {
          article.images = [...article.images, asset]
          onchange()
        }
        if (job.purpose === 'cover') {
          writer.cancel(id)
          setCover(asset.path)
        } else {
          const target = job.purpose === 'replace' ? writer.replaceTarget(job) : undefined
          if (job.purpose === 'replace' && !target) {
            writer.cancel(id)
            tip = '原来的图片位置已改变，导入结果保留在「本文图片」。'
            return
          }
          writer.insert(job.at, asset.path, target?.alt || '', target, id)
        }
      } catch (err) {
        if (article.id !== owner || !tasks.has(id)) return
        writer.sendJobs(jobs.map((job) => (job.id === id ? { ...job, error: message(err) } : job)))
      }
    })
  }
  function reuse(owner: Article, asset: Asset) {
    dialog.close()
    const id = article.id
    addJob(asset.name, writer.at(), purpose, () => copyImage(id, owner.id, asset.path))
  }
  function openLibrary(role: Purpose) {
    purpose = role
    openDialog('library')
  }
  async function removeFile() {
    const asset = toDelete
    if (busy || !asset || !asset.local || !unused.some((a) => a.path === asset.path)) return
    busy = true
    try {
      if (!(await onsave())) return
      if (!unused.some((item) => item.path === asset.path)) return
      await deleteImage(article.id, asset.path)
      article.images = article.images.filter((a) => a.path !== asset.path)
      selectedPath = ''
      onchange()
    } catch (err) {
      tip = message(err)
    } finally {
      busy = false
      dialog.close()
    }
  }
  function proceed(action: () => void) {
    if (jobs.length) {
      tip = jobs.some((j) => j.error)
        ? '有图片未能导入，请先重试或移除。'
        : '图片还在导入中，请稍候或取消导入。'
      return
    }
    if (action !== onback) {
      if (badOrder) {
        expose('settings')
        tick().then(() => properties?.querySelector<HTMLInputElement>('#ed-order')?.focus())
        return
      }
      const missing = pictures.find(
        (pic) => !/^https?:\/\//i.test(pic.path) && !article.images.some((asset) => asset.path === pic.path)
      )
      if (missing && saveState !== '等待保存' && !saveState.includes('保存中')) {
        writer.show(missing)
        choose(missing.path)
        tip = '找不到这张图片，请重新插入或移除这处引用。'
        return
      }
    }
    tip = ''
    action()
  }
  function beforeLeave(event: BeforeUnloadEvent) {
    if (!jobs.length) return
    event.preventDefault()
    event.returnValue = true
  }
  function drag(event: DragEvent) {
    if (!root?.getClientRects().length || !event.dataTransfer?.types.includes('Files')) return
    if (event.defaultPrevented) return
    event.preventDefault()
    if (event.type === 'drop' && !dialog.open) files(Array.from(event.dataTransfer.files), writer.at())
  }
  function paste(event: ClipboardEvent) {
    if (
      !root?.getClientRects().length ||
      dialog.open ||
      event.defaultPrevented ||
      !event.clipboardData?.files.length
    )
      return
    event.preventDefault()
    files(Array.from(event.clipboardData.files), writer.at())
  }
  function keys(event: KeyboardEvent) {
    if (!root?.getClientRects().length || dialog.open) return
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault()
      void onsave()
    } else if (event.key === 'Escape' && narrow) open = false
  }
  onMount(() => {
    tags = article.tags.join('，')
    writer = createWriter(host, article.body, {
      body(value) {
        article.body = value
        onchange()
      },
      cover(value) {
        article.image = value
        onchange()
      },
      choose,
      files,
      retry: runJob,
      link: () => openDialog('link'),
      url(path) {
        const asset = article.images.find((a) => a.path === path)
        return asset ? assetUrl(article.id, asset.path) : ''
      },
      inspect(notes) {
        pictures = notes.pictures
        selected = notes.selected
        if (selected) selectedPath = selected.path
        if (jobs.length && !notes.jobs.length) tip = ''
        jobs = notes.jobs
        for (const id of tasks.keys()) if (!jobs.some((job) => job.id === id)) tasks.delete(id)
      },
    })
    const media = matchMedia('(max-width: 1099px)')
    const resize = () => {
      narrow = media.matches
      open = !narrow
    }
    media.addEventListener('change', resize)
    const ro = new ResizeObserver(fitTitle)
    ro.observe(title.parentElement!)
    if (!article.title) title.focus()
    return () => {
      tasks.clear()
      media.removeEventListener('change', resize)
      ro.disconnect()
      writer.destroy()
    }
  })
  $effect(() => {
    writer.sync(article.body, article.images)
  })
  let failure = $derived(saveState.includes('失败') || saveState.includes('冲突'))
  let image = $derived(article.images.find((asset) => asset.path === selectedPath))
  let cover = $derived(article.images.find((asset) => asset.path === canonical(article.image)))
  let locations = $derived(pictures.filter((pic) => pic.path === selectedPath))
  let unused = $derived(
    article.images.filter(
      (asset) => !pictures.some((pic) => pic.path === asset.path) && asset.path !== canonical(article.image)
    )
  )
  let shown = $derived(showUnused ? unused : article.images)
  let categories = $derived([...new Set(articles.flatMap((a) => (a.category ? [a.category] : [])))])
  let series = $derived(article.series.trim())
  let groups = $derived(seriesIndex(articles))
  let chapters = $derived(
    series ? seriesIndex([...articles.filter(a=>a.id!==article.id), article]).get(series) || [] : []
  )
  let badOrder = $derived(
    article.seriesOrder != null && (!Number.isSafeInteger(article.seriesOrder) || article.seriesOrder < 1)
  )
  let sameOrder = $derived(
    article.seriesOrder != null && chapters.some(a=>a.id!==article.id && a.seriesOrder===article.seriesOrder)
  )
  let library = $derived(
    articles
      .filter((a) => a.id !== article.id && a.status !== 'source' && !a.trashed && a.images.length)
      .flatMap((a) => a.images.map((asset) => ({ asset, owner: a })))
      .filter((item) =>
        (item.owner.title + ' ' + item.asset.name).toLowerCase().includes(query.trim().toLowerCase())
      )
  )
  let words = $derived(countCharacters(article.body, pictures))
  let decorative = $derived(
    detail && selected && selected.from === detail.at && selected.path === detail.path && !selected.alt
  )
  $effect(() => {
    if (title && article.title !== undefined) fitTitle()
  })
</script>

<svelte:window onkeydown={keys} onbeforeunload={beforeLeave} ondragover={drag} ondrop={drag} onpaste={paste} />
<div class="ed" bind:this={root}>
  <header class="ed-top">
    <button class="ed-back" onclick={() => proceed(onback)} aria-label="返回文章管理"><ArrowLeft size={20} /><span>文章管理</span></button>
    <div class="ed-id">
      <strong title={article.title}>{article.title || '未命名文章'}</strong>
      <span class="ed-state">{stateNames[article.status]}</span>
    </div>
    <div class="ed-actions">
      <span class={['ed-status', {failure}]} aria-live="polite">
        {#if failure}<CircleAlert size={17}/>{:else if saveState.includes('保存中')}<LoaderCircle size={17} class="ed-spin"/>{:else if saveState.includes('已保存')}<CheckCircle2 size={17}/>{/if}
        {saveState}
      </span>
      {#if failure}<button class="ed-btn" onclick={onexport}>导出</button>{/if}
      <button class="ed-btn" title="保存草稿 ⌘S" onclick={() => onsave()}>{failure ? '重试保存' : '保存草稿'}</button>
      <button class="ed-btn" onclick={() => proceed(onpreview)}><Eye size={18}/>整页预览</button>
      <button class="ed-btn primary" onclick={() => proceed(onpublish)}><ArrowRight size={18}/>{article.status === 'published' ? '发布更新' : '检查并发布'}</button>
    </div>
  </header>
  {#if tip}
    <div class="ed-tip" role="alert"><CircleAlert size={18}/>{tip}<button onclick={() => tip = ''} aria-label="关闭提示"><X size={16}/></button></div>
  {/if}
  <input hidden multiple type="file" accept="image/png,image/jpeg,image/webp" bind:this={picker} onchange={pickFile} />
  <div class="ed-layout">
    <section class="ed-paper">
      <div class="ed-toolbar">
        <div class="ed-tools">
          <button class={['ed-tab', {current: !source}]} aria-pressed={!source} onclick={() => setView(false)}>图文编辑</button>
          <button class={['ed-tab', {current: source}]} aria-pressed={source} onclick={() => setView(true)}>Markdown</button>
          <i></i>
          <button class="ed-icon" title="撤销 ⌘Z" aria-label="撤销" onclick={() => writer.undo()}><Undo2 size={19}/></button>
          <button class="ed-icon" title="重做 ⇧⌘Z" aria-label="重做" onclick={() => writer.redo()}><Redo2 size={19}/></button>
          <i></i>
          <button class="ed-icon" title="二级标题" aria-label="二级标题" onclick={() => writer.format('heading')}><Heading2 size={21}/></button>
          <button class="ed-icon" title="加粗 ⌘B" aria-label="加粗" onclick={() => writer.format('bold')}><Bold size={19}/></button>
          <button class="ed-icon" title="斜体 ⌘I" aria-label="斜体" onclick={() => writer.format('italic')}><Italic size={19}/></button>
          <button class="ed-icon" title="无序列表" aria-label="无序列表" onclick={() => writer.format('list')}><List size={20}/></button>
          <button class="ed-icon" title="插入链接 ⌘K" aria-label="插入链接" onclick={() => openDialog('link')}><Link size={18}/></button>
          <button class="ed-icon" title="代码" aria-label="代码" onclick={() => writer.format('code')}><CodeXml size={20}/></button>
          <div class="ed-insert">
            <button onclick={() => requestFile('insert')}><Photo size={17}/>插入图片</button>
            <button title="从图片库选择" aria-label="从图片库选择" onclick={() => openLibrary('insert')}><ChevronDown size={16}/></button>
          </div>
        </div>
        <button class="ed-icon" title="文章设置与本文图片" aria-label="文章设置与本文图片" aria-expanded={open} onclick={() => open = !open}><PanelRight size={20}/></button>
      </div>
      <div class="ed-scroll">
        <div class="ed-page">
          <textarea rows="1" class="ed-title" aria-label="文章标题" placeholder="输入文章标题" bind:this={title} value={article.title}
            oninput={event => { article.title = event.currentTarget.value.replace(/[\r\n]+/g, ' '); onchange(); fitTitle() }}
            onkeydown={event => {if (event.key === 'Enter' && !event.isComposing) {event.preventDefault(); writer.focus()} }}></textarea>
          <div class={['ed-host', {source, empty: !article.body && !jobs.length}]} bind:this={host}></div>
        </div>
      </div>
      <footer class="ed-foot">
        <span>正文 {words} 字　·　{pictures.length} 张图片</span>
        {#if jobs.length}<button class="ed-link" onclick={() => expose('pictures')}>{jobs.length} 张待处理</button>
        {:else}<span><LockKeyhole size={15}/>保存草稿不会上传图片</span>{/if}
      </footer>
    </section>
    {#if narrow && open}<button class="ed-shade" aria-label="收起面板" onclick={() => open = false}></button>{/if}
    {#if open}
      <aside class="ed-aside">
        <div class="ed-tabs">
          <button class={['ed-tab', {current: tab === 'settings'}]} onclick={() => expose('settings')}>文章设置</button>
          <button class={['ed-tab', {current: tab === 'pictures'}]} onclick={() => expose('pictures')}>本文图片 <small>{article.images.length}</small></button>
          <button class="ed-icon" aria-label="关闭侧栏" onclick={() => open = false}><X size={18}/></button>
        </div>
        <div class="ed-fields" bind:this={properties}>
          {#if tab === 'settings'}
            <label>摘要
              <textarea rows="3" placeholder="用一两句话介绍文章…" bind:value={article.description} oninput={onchange}></textarea>
            </label>
            <label>网址标识{article.path ? '' : '（选填）'}
              <input type="text" placeholder="留空时根据标题自动生成" disabled={!!article.path} bind:value={article.slug} oninput={onchange} spellcheck="false" />
              <span class="ed-hint">
                {#if article.slug.trim()}
                  {siteUrl}posts/{article.slug}/
                {:else}
                  发布时将中文转为拼音，重名自动加序号。确认发布前可查看完整网址。
                {/if}
              </span>
            </label>
            <label>分类
              <input type="text" list="ed-categories" placeholder="输入或选择分类" bind:value={article.category} oninput={onchange} />
              <datalist id="ed-categories">{#each categories as category}<option value={category}></option>{/each}</datalist>
            </label>
            <div class="ed-series">
              <div class="ed-series-inputs">
                <label>专栏名称
                  <input type="text" list="ed-series" aria-label="专栏名称" placeholder="输入或选择专栏" value={article.series}
                    oninput={event=>setSeries(event.currentTarget.value)} onblur={()=>article.series=series} />
                  <datalist id="ed-series">{#each [...groups.keys()] as name}<option value={name}></option>{/each}</datalist>
                </label>
                <label>篇序
                  <input id="ed-order" type="number" aria-label="专栏篇序" aria-invalid={badOrder}
                    placeholder="自动" min="1" step="1" disabled={!series} value={article.seriesOrder}
                    oninput={event=>setOrder(event.currentTarget)} />
                </label>
              </div>
              {#if series}
                {#if badOrder}
                  <span class="ed-hint invalid" role="alert">篇序请填写正整数，或留空自动排序。</span>
                {:else}
                  <span class="ed-hint">{sameOrder?'已有相同篇序，将按发布日期从早到晚排列。':'篇序小的在前，留空排在最后，按发布日期排序。'}</span>
                {/if}
                <div class="ed-row">
                  <strong>本机目录 · {chapters.length} 篇</strong>
                  <button class="ed-link" aria-label="移出专栏" onclick={()=>setSeries('')}>移出专栏</button>
                </div>
                <ol>
                  {#each chapters as a (a.id)}
                    <li class={{current:a.id===article.id}}>
                      <span>{a.seriesOrder ?? '自动'}</span>
                      <span title={a.title}>{a.title || '未命名文章'}</span>
                      <small>{a.id===article.id?'本文':a.status==='draft'?'草稿':a.status==='withdrawn'?'已撤下':''}</small>
                    </li>
                  {/each}
                </ol>
              {/if}
            </div>
            <label>标签
              <input type="text" placeholder="多个标签用逗号分隔" bind:value={tags}
                oninput={event => {article.tags = [...new Set(event.currentTarget.value.split(/[,，]/).map(t => t.trim()).filter(Boolean))]; onchange()}} />
            </label>
            <div class="ed-pair">
              <label>首次发布<input type="date" bind:value={article.published} oninput={onchange}/></label>
              <label>更新日期<input type="date" bind:value={article.updated} oninput={onchange}/></label>
            </div>
            <h3>文章封面</h3>
            {#if article.image}
              {#if cover}
                <button class="ed-cover" title="查看封面" onclick={() => {if (cover) {browse(cover); expose('pictures')}}}>
                  <img src={assetUrl(article.id, cover.path)} alt="文章封面" />
                </button>
                {#if pictures.some(p => p.path === cover?.path)}<p class="ed-hint">这张图也在正文中，文章开头会再显示一次。</p>{/if}
              {:else}<p class="ed-hint">当前封面路径　{article.image}</p>{/if}
              <button class="ed-link" onclick={() => setCover('')}>取消封面</button>
            {/if}
            <div class="ed-pair">
              <button class="ed-btn" onclick={() => requestFile('cover')}><ImagePlus size={16}/>{cover ? '更换封面' : '选择封面'}</button>
              <button class="ed-btn" onclick={() => openLibrary('cover')}><Images size={16}/>从图片库选</button>
            </div>
            <p class="ed-hint">已有插图可在「本文图片」中设为封面。</p>
          {:else}
            {#each jobs as job (job.id)}
              <div class="ed-job">
                <span>{job.error || '正在导入'} · {job.label}</span>
                {#if job.error}<button class="ed-link" onclick={() => runJob(job.id)}>重试</button>{/if}
                <button class="ed-link" onclick={() => writer.cancel(job.id)}>{job.error ? '移除' : '取消'}</button>
              </div>
            {/each}
            {#if selectedPath && (image || selected)}
              <h2>图片信息</h2>
              <div class="ed-file">
                {#if image}
                  <button aria-label="放大图片" onclick={() => openDialog('zoom')}>
                    <img src={assetUrl(article.id, image.path)} alt={selected?.alt || ''} /><ZoomIn size={17}/>
                  </button>
                  <div><strong>{image.name}</strong>
                    <span>{image.width} × {image.height}　·　{formatSize(image.size)}</span>
                    {#if image.originalSize && image.originalSize !== image.size}<span>原图 {formatSize(image.originalSize)}</span>{/if}
                  </div>
                {:else}<span>无法在本地预览　{selectedPath}</span>{/if}
              </div>
              {#if selected}
                <label>替代文字
                  <textarea rows="3" value={selected.alt} placeholder="用一句话描述图片内容" disabled={!!decorative}
                    oninput={e => selected && adjustAlt(selected,e.currentTarget.value)}></textarea>
                </label>
                <label class="ed-check"><input type="checkbox" checked={!!decorative}
                  onchange={e => selected && toggleDecoration(selected,e.currentTarget.checked)} />这是一张装饰图</label>
              {/if}
              <hr/>
              <h3>使用位置</h3>
              <div class="ed-row">
                <span>正文 {locations.length} 处</span>
                {#if locations.length === 1}
                  <button class="ed-link" onclick={() => locate(locations[0])}>定位到正文</button>
                {:else if locations.length > 1}
                  <span class="ed-positions">{#each locations as pic,i}
                    <button class={{active: pic === selected}} title={'定位到第 ' + (i+1) + ' 处'} onclick={() => locate(pic)}>{i+1}</button>
                  {/each}</span>
                {/if}
              </div>
              {#if image}
                <div class="ed-row">
                  <span>{image === cover ? '已用作封面' : '未设为封面'}</span>
                  <button class="ed-link" onclick={() => setCover(image === cover ? '' : selectedPath)}>{image === cover ? '取消封面' : '设为封面'}</button>
                </div>
                {#if image === cover && locations.length}
                  <p class="ed-hint">图文中已有这张图，文章开头会再显示一次。</p>
                {/if}
              {/if}
              <div class="ed-pair">
                {#if selected}<button class="ed-btn" onclick={() => requestFile('replace')}><Photo size={17}/>替换此图</button>{/if}
                {#if image}<button class="ed-btn" onclick={() => writer.insert(writer.at(), selectedPath, selected?.alt || '')}><Plus size={18}/>{locations.length ? '再次插入' : '插入正文'}</button>{/if}
              </div>
              {#if image?.local}
                <div class="ed-note"><LockKeyhole size={17}/><span>这张图片保存在本机。<br/>{locations.length || image === cover ? '发布时会随文章一起公开。' : '没有引用时不会随文章发布。'}</span></div>
              {/if}
              {#if selected}
                <button class="ed-danger" onclick={() => selected && writer.remove(selected)}>从正文移除</button>
              {:else if image?.local && image !== cover && !locations.length}
                <button class="ed-danger" onclick={() => {toDelete = image; openDialog('delete')}}><Trash2 size={16}/>删除未使用的本地图片</button>
              {/if}
              <hr/>
            {/if}
            <div class="ed-row">
              <h3>本文图片</h3>
              <label class="ed-check"><input type="checkbox" bind:checked={showUnused}/>未使用 ({unused.length})</label>
            </div>
            <div class="ed-thumbs">
              {#each shown as asset (asset.path)}
                <button title={asset.name} class={{active: selectedPath === asset.path}} onclick={() => browse(asset)}>
                  <img loading="lazy" alt={asset.name} src={assetUrl(article.id, asset.path)}/>
                  <span>{cover === asset ? '封面 · ' : ''}正文 {pictures.filter(pic => pic.path === asset.path).length} 处</span>
                </button>
              {:else}
                <div class="ed-empty"><Images size={26}/>{showUnused ? '没有未使用的图片' : '可拖入照片，或用 ⌘V 粘贴截图'}</div>
              {/each}
            </div>
            <div class="ed-pair">
              <button class="ed-btn" onclick={() => requestFile('insert')}><ImagePlus size={16}/>本机选图</button>
              <button class="ed-btn" onclick={() => openLibrary('insert')}><Images size={16}/>图片库</button>
            </div>
            <label class="ed-check"><input type="checkbox" bind:checked={lossless}/>导入时保留细节</label>
            <p class="ed-hint">适合截图和小字。仅影响接下来导入的副本，最终画质请查看整页预览。</p>
          {/if}
        </div>
      </aside>
    {/if}
  </div>
  <dialog class={['ed-dialog', {wide: mode === 'library' || mode === 'zoom'}]} bind:this={dialog}>
    <div class="ed-row">
      <h2>{mode === 'library' ? '从图片库选择' : mode === 'zoom' ? '查看原图' : mode === 'link' ? '插入链接' : '删除本地图片'}</h2>
      <button class="ed-icon" aria-label="关闭" onclick={() => dialog.close()}><X size={18}/></button>
    </div>
    {#if mode === 'library'}
      <label class="ed-search"><Search size={18}/><input type="text" aria-label="搜索图片库" placeholder="搜索文章标题或图片文件名" bind:value={query} /></label>
      <p class="ed-hint">其他文章中的图片将复制到当前草稿，各自独立保存。</p>
      <div class="ed-library">
        {#each library as entry}
          <button onclick={() => reuse(entry.owner, entry.asset)} title={entry.asset.name}>
            <img loading="lazy" src={assetUrl(entry.owner.id, entry.asset.path)} alt={entry.asset.name} />
            <strong>{entry.owner.title || '未命名文章'}</strong>
            <small>{entry.asset.width} × {entry.asset.height}　·　{formatSize(entry.asset.size)}</small>
          </button>
        {:else}
          <div class="ed-empty"><Images size={28}/>{query ? '没有匹配的图片' : '其他文章还没有图片'}</div>
        {/each}
      </div>
      <button class="ed-btn" onclick={() => {dialog.close(); requestFile(purpose)}}><ImagePlus size={17}/>从本机选择</button>
    {:else if mode === 'zoom' && image}
      <div class="ed-zoom">
        <button class={{ fullSize }} onclick={() => fullSize = !fullSize} aria-label={fullSize ? '缩小到窗口' : '按原尺寸查看'}>
          <img src={assetUrl(article.id,image.path)} alt={selected?.alt || image.name} />
        </button>
      </div>
    {:else if mode === 'link'}
      <form onsubmit={event => {event.preventDefault(); addLink()}}>
        <label>链接地址<input type="text" required placeholder="https://" bind:value={link} /></label>
        <p class="ed-hint">支持 http、https、mailto、段落锚点和站内相对地址。</p>
        <button class="ed-btn primary" disabled={!/^(https?:\/\/|mailto:|#|\.?\.?\/)/i.test(link.trim())}>插入链接</button>
      </form>
    {:else if mode === 'delete'}
      <p>从当前草稿删除「{toDelete?.name}」？原文件将保留。删除后，无法通过编辑器撤销找回本地副本。</p>
      <div class="ed-pair">
        <button class="ed-btn" onclick={() => dialog.close()}>取消</button>
        <button class="ed-btn danger" disabled={busy} onclick={removeFile}>确认删除</button>
      </div>
    {/if}
  </dialog>
</div>
