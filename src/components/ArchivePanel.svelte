<script lang="ts">
import { onMount } from "svelte";
import I18nKey from "../i18n/i18nKey";
import { i18n } from "../i18n/translation";
import type { PostForList } from "../utils/content-utils";
import { formatDateToYYYYMMDD } from "../utils/date-utils";
import { getCategoryUrl, getPostUrlBySlug, getTagUrl, url } from "../utils/url-utils";

export let sortedPosts: PostForList[] = [];

const archive = url("/archive/");
const other = i18n(I18nKey.uncategorized);
const categories = [...new Set(sortedPosts.map(({ data }) => data.category || other))];
const allTags = [...new Set(sortedPosts.flatMap(({ data }) => data.tags))];
let params = new URLSearchParams();

// Render the full archive statically. GitHub Pages serves one HTML file for all filters.
onMount(() => {
	params = new URLSearchParams(window.location.search);
});

$: tags = params.getAll("tag");
$: selected = params.getAll("category");
$: uncategorized = !!params.get("uncategorized");
$: isFiltered = !!(tags.length || selected.length || uncategorized);
$: entries = sortedPosts.filter(({ data }) =>
	(!tags.length || data.tags.some((t) => tags.includes(t))) &&
	(!selected.length || (data.category && selected.includes(data.category))) &&
	(!uncategorized || !data.category)
);
$: years = byYear(entries);

function byYear(posts: PostForList[]) {
	const groups = new Map<string, PostForList[]>();
	for (const post of posts) {
		const year = formatDateToYYYYMMDD(post.data.published).slice(0, 4);
		if (!groups.has(year)) groups.set(year, []);
		groups.get(year)?.push(post);
	}
	return Array.from(groups);
}
</script>

<div class="archive">
	<header>
		<h1>文章归档</h1>
		<p aria-live="polite">共 {entries.length} 篇文章</p>
	</header>
	<div class="filters">
		<nav aria-label="按分类浏览">
			<a href={archive} aria-current={!isFiltered ? 'page' : undefined}>全部</a>
			{#each categories as name}
				<a href={getCategoryUrl(name)}
					aria-current={selected.includes(name) || (uncategorized && name === other) ? 'page' : undefined}>{name}</a>
			{/each}
		</nav>
		{#if allTags.length}
			<details open={tags.length > 0}>
				<summary>
					<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
						<path d="M8 2 5 18M15 2l-3 16M3 7h15M2 13h15" />
					</svg>
					标签
					<svg class="chevron" width="14" height="14" viewBox="0 0 20 20" aria-hidden="true"><path d="m4 7 6 6 6-6" /></svg>
				</summary>
				<nav aria-label="按标签浏览">
					{#each allTags as tag}
						<a href={getTagUrl(tag)} aria-current={tags.includes(tag) ? 'page' : undefined}>#{tag}</a>
					{/each}
				</nav>
			</details>
		{/if}
	</div>
	{#each years as [year, posts]}
		<section aria-label={year + ' 年'}>
			<h2>{year}</h2>
			<ol>
				{#each posts as post}
					{@const date = formatDateToYYYYMMDD(post.data.published)}
					<li>
						<a class="entry" href={getPostUrlBySlug(post.slug)} aria-label={post.data.title}>
							<time datetime={date}>{date.slice(5).replace("-", ".")}</time>
							<span>{post.data.title}</span>
							<small>{post.data.category || other}</small>
							<svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10h14m-6-6 6 6-6 6" /></svg>
						</a>
					</li>
				{/each}
			</ol>
		</section>
	{:else}
		<p class="empty">
			{#if isFiltered}
				没有符合条件的文章。<a href={archive}>查看全部</a>
			{:else}
				还没有公开文章。
			{/if}
		</p>
	{/each}
</div>

<style>
	.archive { max-width: 56rem; margin: clamp(2rem, 6vw, 5rem) auto 6rem; color: var(--ink); }
	header { display: flex; align-items: baseline; gap: 1.15rem; }
	h1, h2 { font-family: var(--serif); font-weight: 600; line-height: 1.25; }
	h1 { font-size: clamp(2rem, 3.2vw, 2.65rem); letter-spacing: .06em; }
	header p, .filters, small { font-size: .9rem; color: var(--muted); }
	.filters { position: relative; margin-top: 2.2rem; padding-bottom: 1rem; border-bottom: 1px solid var(--rule); }
	nav, summary { display: flex; align-items: center; gap: .45rem; }
	nav { flex-wrap: wrap; padding-right: 5.4rem; }
	nav a, summary { padding: .5rem .95rem; border-radius: 1.4rem; line-height: 1.4; overflow-wrap: anywhere; }
	nav a:hover, nav a[aria-current="page"] { background: var(--tint); color: var(--accent); }
	nav a[aria-current="page"] { font-weight: 600; }
	summary { cursor: pointer; position: absolute; right: 0; top: 0; padding-inline: .2rem; list-style: none; }
	summary::-webkit-details-marker { display: none; }
	summary:hover, details[open] summary, .empty a { color: var(--accent); }
	svg { fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
	details[open] .chevron { transform: rotate(180deg); }
	details nav { margin-top: .8rem; padding: 0; gap: .2rem; font-size: .86rem; }
	section { display: grid; grid-template-columns: 20% minmax(0, 1fr); margin-top: 2.25rem; }
	h2 { padding-top: .82rem; font-size: 2.15rem; color: var(--accent); }
	li + li { border-top: 1px solid var(--rule); }
	.entry { display: grid; align-items: center; gap: 1rem; grid-template-columns: 4rem 1fr auto auto; padding: 1.28rem 0; }
	.entry span { color: var(--ink); font-size: 1.12rem; font-weight: 550; line-height: 1.7; }
	.entry span, small { overflow-wrap: anywhere; }
	time, .entry svg { color: var(--muted); }
	time { font-size: .95rem; letter-spacing: .04em; font-variant-numeric: tabular-nums; }
	.entry svg { transition: transform .2s; }
	.entry:hover span, .entry:focus-visible span, .entry:hover svg { color: var(--accent); }
	.entry:hover svg { transform: translateX(.2rem); }
	.empty { color: var(--muted); margin-top: 3rem; }
	@media (max-width: 680px) {
		.filters { margin-top: 1.5rem; font-size: .86rem; }
		nav { padding-right: 4.45rem; gap: .15rem; }
		nav a { padding-inline: .65rem; }
		section { display: block; margin-top: 1.45rem; }
		h2 { font-size: 1.8rem; padding: 0 0 .3rem; }
		.entry { grid-template-columns: 3.25rem 1fr auto; gap: .65rem; padding: 1rem 0; }
		.entry span { font-size: 1.08rem; }
		.entry small { display: none; }
	}
</style>
