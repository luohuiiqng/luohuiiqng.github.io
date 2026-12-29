<script lang="ts">
  import {
    ArrowLeft,
    Plus,
    Trash2,
    Eye,
    ArrowRight,
    LoaderCircle,
    Camera,
    Save,
    Undo2,
    Download,
  } from 'lucide-svelte'
  import { onMount, onDestroy } from 'svelte'
  import { assetUrl, call, download, message } from './shared'
  import type { Settings, Target } from './shared'
  interface Props {
    onback: () => void
    oninspect: (mode: 'publish' | 'preview', target: Target) => void
    notify: (text: string, error?: boolean) => void
  }

  let { onback, oninspect, notify }: Props = $props()
  let section: Settings['id'] = $state('site')
  let form: Settings | undefined = $state()
  let dirty = $state(false),
    busy = $state(false),
    failed = $state(false)
  let timer: ReturnType<typeof setTimeout>
  let input = $state<HTMLInputElement>()
  const icons = [
    ['fa6-solid:link', '网址'],
    ['fa6-brands:github', 'GitHub'],
    ['fa6-brands:x-twitter', 'X'],
    ['fa6-brands:bilibili', '哔哩哔哩'],
    ['fa6-brands:weibo', '微博'],
    ['fa6-brands:instagram', 'Instagram'],
    ['fa6-brands:youtube', 'YouTube'],
  ]
  onMount(() => {
    void load('site')
  })
  onDestroy(() => clearTimeout(timer))
  function changed() {
    dirty = true
    clearTimeout(timer)
    timer = setTimeout(() => void save(), 1000)
  }
  async function load(id: Settings['id']) {
    if (!(await save())) return
    try {
      form = await call<Settings>('settings', { id })
      section = id
    } catch (e) {
      notify(message(e), true)
    }
  }
  async function save(discard = false) {
    clearTimeout(timer)
    if (busy) return false
    if (!form || (!dirty && !discard)) return true
    busy = true
    try {
      do {
        dirty = false
        const result: Settings = await call(discard ? 'discardSettings' : 'saveSettings', form)
        if (!dirty) form = result
        else form.version = result.version
        failed = false
        discard = false
      } while (dirty)
      return true
    } catch (e) {
      dirty = true
      failed = true
      notify(message(e), true)
      return false
    } finally {
      busy = false
    }
  }
  async function avatar() {
    if (!input) return
    const file = input.files?.[0]
    if (!file || !form) return
    busy = true
    try {
      form.avatar = await call<string>('avatar', {}, file)
      changed()
    } catch (e) {
      notify(message(e), true)
    } finally {
      busy = false
      input.value = ''
    }
  }
  async function inspect(mode: 'preview' | 'publish') {
    if ((await save()) && form) oninspect(mode, { id: form.id, version: form.version, action: 'settings' })
  }
  function backup() {
    download(new Blob([JSON.stringify(form, null, 2)], { type: 'application/json' }), section + '.json')
  }
  async function revert() {
    if (failed) {
      if (!confirm('载入另一窗口保存的最新设置？当前输入将丢失，请先导出需要保留的内容。')) return
      try {
        const latest = await call<Settings>('settings', { id: section })
        clearTimeout(timer)
        form = latest
        dirty = failed = false
      } catch (e) {
        notify(message(e), true)
      }
      return
    }
    if (!confirm('放弃当前页的本地设置，恢复到仓库版本？')) return
    await save(true)
  }
  function shortcut(e: KeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault()
      void save()
    }
  }
  function leave(e: BeforeUnloadEvent) {
    if (dirty || busy) {
      e.preventDefault()
      e.returnValue = true
    }
  }
</script>
<svelte:window onkeydown={shortcut} onbeforeunload={leave}/>
<div class="desk">
  <header class="bar">
    <button class="plain" disabled={busy} onclick={async()=>{if(await save())onback()}}><ArrowLeft size={18}/>返回管理</button>
    <strong>网站设置</strong>
    <span class="stretch"></span>
    <small>{busy?'处理中…':failed?'保存失败':dirty?'等待保存':form?.modified?'已保存到本机':'与仓库一致'}</small>
    <button class="btn" disabled={busy} onclick={()=>save()}><Save size={16}/>保存</button>
    <button class="btn" disabled={busy||!form} onclick={()=>inspect('preview')}><Eye size={17}/>整页预览</button>
    <button class="btn primary" disabled={busy||!form} onclick={()=>inspect('publish')}><ArrowRight size={17}/>检查并发布</button>
  </header>
  <main class="interior">
    <div class="intro">
      <div><h1>网站设置</h1><p>站点资料和关于页分开保存、预览和发布。修改仅在确认发布后公开。</p></div>
    </div>
    <div class="row tabs">
      <button class={["btn",{primary:section==='site'}]} disabled={busy} onclick={()=>load('site')}>站点与作者</button>
      <button class={["btn",{primary:section==='about'}]} disabled={busy} onclick={()=>load('about')}>关于页</button>
      <span class="stretch"></span>
      {#if failed||form?.modified||dirty||form?.conflict}
        <button class="plain" onclick={backup}><Download size={16}/>导出设置</button>
        <button class="plain" disabled={busy} onclick={revert}><Undo2 size={16}/>{failed?'载入最新设置':'放弃本页修改'}</button>
      {/if}
    </div>
    {#if form}
      {#if form.conflict}<div class="warning">仓库的设置已变化。请导出备份，再载入仓库版本。</div>{/if}
      {#if section==='site'}
        <div class="halves">
          <section class="panel pad">
            <h2>网站信息</h2>
            <label>站名<input bind:value={form.title} oninput={changed}/></label>
            <label>副标题<input bind:value={form.subtitle} oninput={changed}/></label>
            <label>主题色　{form.hue}°
              <input type="range" min="0" max="360" bind:value={form.hue} oninput={changed} style:accent-color={'hsl('+form.hue+',62%,33%)'}/>
            </label>
            <div class="swatches" style:--hue={form.hue}><span></span><span></span><span></span></div>
          </section>
          <section class="panel pad">
            <h2>作者资料</h2>
            <div class="row avatar">
              <img alt="当前头像" src={assetUrl('avatar',form.avatar)}/>
              <button class="btn" disabled={busy} onclick={()=>input?.click()}><Camera size={17}/>更换头像</button>
              <input class="hidden" type="file" accept="image/png,image/webp,image/jpeg" onchange={avatar} bind:this={input}/>
            </div>
            <label>署名<input bind:value={form.name} oninput={changed}/></label>
            <label>简介<textarea rows="3" bind:value={form.bio} oninput={changed}></textarea></label>
          </section>
        </div>
        <section class="panel pad links">
          <div class="row"><h2>个人链接</h2><span class="stretch"></span>
            <button class="btn" onclick={()=>{if(form){form.links=[...form.links,{name:'',url:'',icon:'fa6-solid:link'}];changed()}}}><Plus size={16}/>添加链接</button>
          </div>
          {#each form.links as link,i}
            <div class="link-row">
              <input aria-label="名称" placeholder="名称" bind:value={link.name} oninput={changed}/>
              <input aria-label="链接" placeholder="https://" bind:value={link.url} oninput={changed}/>
              <select aria-label="图标" bind:value={link.icon} onchange={changed}>{#each icons as [icon,name]}<option value={icon}>{name}</option>{/each}</select>
              <button class="plain" aria-label="移除链接" onclick={()=>{if(form){form.links=form.links.filter((_,j)=>i!==j);changed()}}}><Trash2 size={17}/></button>
            </div>
          {:else}<p>可添加 GitHub、个人网站等公开链接，显示在博客头像下方。</p>{/each}
        </section>
      {:else}
        <section class="panel pad">
          <h2>关于页</h2>
          <label>Markdown 正文<textarea class="about" rows="17" bind:value={form.about} oninput={changed}></textarea></label>
        </section>
      {/if}
    {:else}<div class="empty"><LoaderCircle class="spin"/></div>{/if}
  </main>
</div>
<style>
  .interior {
    max-width: 1120px;
  }
  .tabs,
  .links .row {
    width: 100%;
  }
  .tabs {
    margin-bottom: 23px;
  }
  label {
    display: grid;
    gap: 8px;
    margin-top: 20px;
    font-size: 14px;
    font-weight: 550;
  }
  label :is(:global(input, textarea)) {
    font-weight: 400;
  }
  label .about {
    font:
      15px/1.9 ui-monospace,
      monospace;
  }
  .swatches {
    display: flex;
    border-radius: 8px;
    overflow: hidden;
    margin-top: 12px;
  }
  .swatches span {
    flex: 1;
    height: 52px;
    background: oklch(0.5 0.11 var(--hue));
  }
  .swatches span:nth-child(2) {
    background: oklch(0.77 0.1 var(--hue));
  }
  .swatches span:nth-child(3) {
    background: oklch(0.95 0.033 var(--hue));
  }
  .avatar,
  .links {
    margin-top: 21px;
  }
  .avatar img {
    width: 64px;
    height: 64px;
    object-fit: cover;
    border-radius: 50%;
  }
  .desk input.hidden {
    display: none;
  }
  .link-row {
    display: grid;
    grid-template-columns: 1fr 2fr auto auto;
    gap: 10px;
    margin-top: 15px;
  }
  @media (max-width: 700px) {
    .link-row {
      grid-template-columns: 1fr 1fr;
    }
  }
</style>
