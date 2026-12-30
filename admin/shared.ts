export type Asset = {
  name: string
  path: string
  width: number
  height: number
  size: number
  originalSize?: number
  count: number
  local: boolean
}
export type Article = {
  id: string
  version: number
  title: string
  body: string
  slug: string
  description: string
  published: string
  updated: string
  category: string
  series: string
  seriesOrder: number | null
  tags: string[]
  image: string
  path: string
  status: 'draft' | 'published' | 'withdrawn' | 'source'
  modified: boolean
  trashed: boolean
  editedAt: string
  images: Asset[]
  conflict?: boolean
}

export function seriesLabel(a: Article) {
  const name = a.series.trim()
  return name ? name + (a.seriesOrder == null ? '' : ' · 篇序 ' + a.seriesOrder) : ''
}

export function seriesIndex(articles: Article[]) {
  const groups = new Map<string, Article[]>()
  for (const a of articles) {
    const name = a.series.trim()
    if (!name || a.status === 'source' || a.trashed) continue
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name)!.push(a)
  }
  for (const group of groups.values()) {
    group.sort((a, b) =>
      (a.seriesOrder ?? Infinity) - (b.seriesOrder ?? Infinity) ||
      a.published.localeCompare(b.published) ||
      (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0)
    )
  }
  return new Map([...groups].sort(([a], [b]) => a.localeCompare(b, 'zh-CN')))
}

// If any previous entries are unnumbered, a number would insert this draft before them.
export function nextSeriesOrder(group: Article[] = []) {
  if (!group.length) return 1
  const last = group.at(-1)?.seriesOrder
  return last != null && last > 0 && Number.isSafeInteger(last + 1) ? last + 1 : null
}

export type ProfileLink = { name: string; url: string; icon: string }
export type Settings = {
  id: 'site' | 'about'
  version: number
  title: string
  subtitle: string
  hue: number
  name: string
  bio: string
  avatar: string
  links: ProfileLink[]
  about: string
  modified: boolean
  conflict: boolean
}
export type Overview = {
  repository: string
  branch: string
  head: string
  siteUrl: string
  verified: boolean
  checkedAt?: string
  message: string
}
export type Action = 'publish' | 'update' | 'withdraw' | 'settings'
export type RemovalAction = 'withdraw' | 'trash' | 'restore' | 'purge'
export type RemovalReview = {
  token: string
  action: RemovalAction
  items: Pick<Article, 'id' | 'title' | 'path' | 'slug' | 'version'>[]
  files: string[]
  kept: string[]
  localImages: number
  confirmation: string
}
export type Target = { id: string; version: number; action: Action }
export type Job = {
  id: string
  planId: string
  version: number
  action: Action | 'trash' | 'purge'
  localOnly?: boolean
  title: string
  route: string
  files: string[]
  repository: string
  branch: string
  siteUrl: string
  url: string
  createdAt: string
  updatedAt: string
  status: string
  message: string
  sha?: string
  runUrl?: string
  runId?: number
  retryable: boolean
}
export type Review = {
  token: string
  repository: string
  branch: string
  url: string
  head: string
  title: string
  entries: { path: string; size: number; diff?: string; image?: string }[]
}
export type Preview = { id: string; url: string; route: string; version: number }
export const siteUrl = 'https://luohuiiqng.github.io/'
const session = document.querySelector<HTMLMetaElement>('meta[name=session]')?.content || ''
export const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message)
  }
}
export async function call<T>(method: string, data: unknown = {}, file?: File): Promise<T> {
  const query = file ? '?' + new URLSearchParams(data as Record<string, string>) : ''
  const r = await fetch('/api/' + method + query, {
    method: 'POST',
    headers: {
      'Content-Type': file ? 'application/octet-stream' : 'application/json',
      'X-Admin-Session': session,
    },
    body: file || JSON.stringify(data),
  }).catch(() => {
    throw new Error('连接已断开，请检查本机后台是否仍在运行。')
  })
  if (!r.ok) throw new ApiError((await r.json()).message || '操作失败，请重试。', r.status)
  if (method === 'export') return (await r.blob()) as T
  return await r.json()
}
export const assetUrl = (id: string, name: string) =>
  '/api/image?' + new URLSearchParams({ id, name, s: session })
export const upload = (id: string, file: File, lossless: boolean) =>
  call<Asset>('upload', { id, lossless: String(lossless) }, file)
export const copyImage = (id: string, sourceId: string, name: string) =>
  call<Asset>('copy', { id, sourceId, name })
export const deleteImage = (id: string, name: string) => call<void>('deleteImage', { id, name })
export const formatSize = (bytes: number) =>
  bytes < 1024
    ? bytes + ' B'
    : bytes < 1048576
      ? Math.ceil(bytes / 1024) + ' KB'
      : (bytes / 1048576).toFixed(1) + ' MB'
export const formatTime = (time?: string) => {
  if (!time) return '—'
  const date = new Date(time)
  if (isNaN(+date)) return time
  if (Date.now() - date.getTime() < 60_000) return '刚刚'
  return date.toDateString() === new Date().toDateString()
    ? '今天 ' + date.toTimeString().slice(0, 5)
    : date.toLocaleDateString('sv-SE')
}
export const articleUrl = (a: Article) => siteUrl + 'posts/' + a.slug + '/'
export function download(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
