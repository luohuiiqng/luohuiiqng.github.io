<script lang="ts">
  import { CircleAlert, CloudUpload, Eye, LoaderCircle } from 'lucide-svelte'
  import { call, message, type Job, type Preview } from './shared'
  let { jobs, ondone }: { jobs: Job[]; ondone: (text: string) => void } = $props()
  type Review = { token:string; repository:string; head:string; sha:string; routes:string[]; files:string[]; count:number }
  let review = $state<Review>()
  let busy = $state('')
  let error = $state('')
  let preview = $state<Preview>()
  let pending = $derived(jobs.filter(j => j.localOnly && j.status === 'local'))

  async function run(action:'preview'|'check'|'sync') {
    if (busy) return
    error = ''
    busy = { preview:'正在构建预览…', check:'正在核对提交与构建结果…', sync:'正在同步…' }[action]
    try {
      if (action === 'preview') preview = await call<Preview>('previewSite')
      else if (action === 'check') review = await call<Review>('prepareRemovalSync')
      else if (review) {
        const job = await call<Job>('syncRemovals', {token:review.token,confirm:true})
        review = undefined
        await ondone(job.message)
      }
    } catch (e) {
      review = undefined
      error = message(e)
    } finally {
      busy = ''
    }
  }
</script>
{#if pending.length}
  <section class="panel pad pending" aria-label="同步本机更改">
    <h2>同步撤下与删除</h2>
    <p>先核对本机提交。只有待推送的全部提交都来自后台的撤下或删除操作，才能一起同步。</p>
    {#if review}
      <strong>{review.repository} · main</strong>
      <p>{review.head.slice(0,8)} → {review.sha.slice(0,8)}　共 {review.count} 个提交，以下 {review.routes.length} 个网址将从公开博客移除。</p>
      {#each review.routes as route}<code>{route}</code>{/each}
      <details><summary>查看 {review.files.length} 个文件</summary>
        {#each review.files as file}<code>{file}</code>{/each}
      </details>
      <p>确认后推送到远端，Git 历史中的文章和配图仍可能公开。</p>
      <div class="controls">
        <button class="btn" disabled={!!busy} onclick={()=>review=undefined}>取消</button>
        <button class="btn primary" disabled={!!busy} onclick={()=>run('sync')}>确认推送到 main</button>
      </div>
    {:else}
      <div class="controls">
        <button class="btn" disabled={!!busy} onclick={()=>run('preview')}><Eye size={16}/>生成本机预览</button>
        {#if preview}<a href={preview.url} target="_blank" rel="noreferrer">打开本机预览 ↗</a>{/if}
        <button class="btn primary" disabled={!!busy} onclick={()=>run('check')}><CloudUpload size={16}/>检查并同步</button>
      </div>
    {/if}
    {#if busy}<div role="status" class="row"><LoaderCircle size={17} class="spin"/>{busy}</div>{/if}
    {#if error}<div role="alert" class="warning"><CircleAlert size={17}/>{error}</div>{/if}
  </section>
{/if}
<style>
  .pending { margin-bottom: 18px; overflow-wrap: anywhere; }
  .controls { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; margin: 16px 0 0; }
  .pending :is(code,details,strong,.row,.warning) { display: block; margin: 10px 0 0; }
  .pending :is(.row,.warning) { display: flex; justify-content: flex-start; }
  .pending summary { color: var(--green); }
</style>
