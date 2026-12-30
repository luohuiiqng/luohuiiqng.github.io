<script lang="ts">
  import { onMount } from 'svelte'
  import { CircleAlert, EyeOff, LoaderCircle, Trash2, Undo2, X } from 'lucide-svelte'
  import { call, message } from './shared'
  import type { Article, RemovalAction, RemovalReview } from './shared'

  let { action, targets, onback, onapplied }: {
    action: RemovalAction
    targets: Article[]
    onback: (refresh: boolean) => void
    onapplied: (text: string) => void
  } = $props()
  const labels = { withdraw: '本地撤下', trash: '移入回收站', restore: '恢复', purge: '永久删除' }
  let box: HTMLDialogElement
  let review = $state<RemovalReview>()
  let confirmation = $state('')
  let working = $state(false)
  let error = $state('')
  let purge = $derived(action === 'purge')
  let hasPosts = $derived(targets.some(a=>a.path))
  let hasDrafts = $derived(targets.some(a=>!a.path))
  let pictures = $derived(review?.files.filter(path=>!path.endsWith('.md')).length ?? 0)
  let canApply = $derived(!!review && !working && !error &&
    (!purge || (!!review.confirmation && confirmation === review.confirmation)))

  onMount(() => {
    const dialog = box
    dialog.showModal()
    void prepare()
    return () => dialog.close()
  })
  async function prepare() {
    try {
      review = await call<RemovalReview>('prepareRemoval', {
        action, targets: targets.map(({id,version})=>({id,version})),
      })
    } catch (e) {
      error = message(e)
    }
  }
  function close() {
    if (!working) onback(!!error)
  }
  async function apply() {
    if (!review || !canApply) return
    working = true
    try {
      const result = await call<{message:string}>('applyRemoval', { token: review.token, confirmation })
      onapplied(result.message)
    } catch (e) {
      error = message(e)
      working = false
    }
  }
</script>

<dialog class="desk removal" bind:this={box} aria-labelledby="removal-title"
  oncancel={e=>{e.preventDefault();close()}}>
  <header>
    <span class={{destructive:purge}}>
      {#if action==='withdraw'}<EyeOff size={20}/>
      {:else if action==='restore'}<Undo2 size={20}/>
      {:else}<Trash2 size={20}/>{/if}
    </span>
    <h2 id="removal-title">{labels[action]} · {targets.length} 篇</h2>
    <button class="plain" aria-label="关闭" disabled={working} onclick={close}><X size={18}/></button>
  </header>
  <div class="content">
    {#if error}
      <div role="alert" class="warning"><CircleAlert size={18}/>{error}</div>
    {:else if !review}
      <div role="status" class="row"><LoaderCircle class="spin" size={18}/>正在核对文章和配图…</div>
    {:else}
      {#if purge}
        <div class="warning"><CircleAlert size={17}/><span>删除后无法从回收站恢复。{#if hasPosts}文章的本地修订也会删除，已有 Git 历史会保留。{/if}</span></div>
      {:else if action==='restore'}
        <p>{#if hasDrafts}本地草稿会回到草稿箱。{/if}{#if hasPosts}仓库文章会回到「文章管理」并保持撤下状态。{/if}恢复不会自动发布。</p>
      {:else if action==='trash'}
        <p>文章和配图会保留在本机，可随时从回收站恢复。{#if hasPosts}下次构建博客时，这些仓库文章将隐藏。{/if}</p>
      {:else}
        <p>文章会从下一次构建中隐藏。源文件、配图和本地修订都会保留，可在「文章管理」中继续编辑。</p>
      {/if}
      <ul>
        {#each review.items as item}
          <li>
            <strong>{item.title.trim()||'未命名文章'}</strong>
            <small>{item.path || '本地草稿'}</small>
          </li>
        {/each}
      </ul>
      {#if purge}
        {#if pictures || review.localImages}
          <p>一并删除{#if pictures} {pictures} 张独占的仓库配图{/if}{#if pictures && review.localImages}和{/if}{#if review.localImages} {review.localImages} 张本机配图{/if}。</p>
        {/if}
        {#if review.kept.length}
          <details><summary>保留共享或无法确认归属的配图 · {review.kept.length}</summary>
            {#each review.kept as path}<code>{path}</code>{/each}
          </details>
        {/if}
      {/if}
      {#if review.files.length}
        <details><summary>本地 Git 将{purge?'删除':'更新'} {review.files.length} 个文件</summary>
          {#each review.files as path}<code>{path}</code>{/each}
        </details>
        <p class="scope">只提交到本机，线上页面不变。需要同步时，请到「发布记录」检查。如有其他未推送的提交，后台会停止同步。</p>
      {:else}
        <p class="scope">此次操作仅更改本机记录，不会修改仓库或线上页面。</p>
      {/if}
      {#if purge}
        <label>输入 <strong>{review.confirmation}</strong> 以确认
          <input aria-label="输入确认短语" autocomplete="off" spellcheck="false"
            bind:value={confirmation} disabled={working}/>
        </label>
      {/if}
    {/if}
  </div>
  <footer>
    <button class="btn" disabled={working} onclick={close}>{error?'返回列表':'取消'}</button>
    {#if !error}
      <button class={['btn',purge?'red':'primary']} disabled={!canApply} onclick={apply}>
        {#if working}<LoaderCircle class="spin" size={16}/>正在处理…{:else}确认{labels[action]}{/if}
      </button>
    {/if}
  </footer>
</dialog>

<style>
  dialog.removal {
    width: min(510px, 94vw);
    min-height: 0;
    max-height: 92dvh;
    padding: 0;
    color: var(--ink);
    font-size: 14px;
    border: 0;
    border-radius: 16px;
    box-shadow: 0 24px 80px #001c1733;
    --space: clamp(16px, 3vw, 26px);
  }
  dialog[open] {
    display: flex;
    flex-direction: column;
  }
  dialog::backdrop {
    background: #122c2669;
  }
  header, footer {
    display: flex;
    gap: 12px;
    padding: 18px var(--space);
    align-items: center;
  }
  header span {
    display: grid;
    place-items: center;
    width: 38px;
    height: 38px;
    color: var(--green);
    background: var(--mint);
    border-radius: 12px;
  }
  header .destructive {
    color: #a23a1f;
    background: #ffefe8;
  }
  header button { margin-left: auto; }
  footer {
    border-top: 1px solid var(--line);
    justify-content: flex-end;
  }
  .content {
    display: grid;
    grid-auto-rows: max-content;
    overflow: auto;
    overflow-wrap: anywhere;
    gap: 14px;
    padding: 0 var(--space) var(--space);
  }
  .content p, .content .warning { margin: 0; }
  ul {
    max-height: 22dvh;
    overflow: auto;
    list-style: none;
    margin: 0;
    padding: 0 15px;
    border: 1px solid var(--line);
    border-radius: 10px;
  }
  li { padding-block: 11px; }
  li+li { border-top: 1px solid var(--line); }
  li small, code { display: block; }
  summary { color: var(--green); }
  code, input { margin-top: 7px; }
  .scope {
    padding: 10px 14px;
    background: #f3f7f5;
    border-radius: 9px;
    font-size: 13px;
  }
  label strong { user-select: all; }
  .btn.red:not(:disabled):hover { background: #91301b; border-color: #91301b; color: white; }
  @media (max-height: 800px) {
    header, footer { padding-block: 12px; }
    .content { gap: 10px; padding-bottom: 14px; }
    li { padding-block: 8px; }
    ul { max-height: 19dvh; }
  }
</style>
