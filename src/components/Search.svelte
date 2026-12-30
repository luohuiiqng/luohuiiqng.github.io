<script lang="ts">
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import Icon, { type IconifyIcon } from "@iconify/svelte";
import { url } from "@utils/url-utils.ts";
import type { SearchResult } from "@/global";

export let searchIcon: IconifyIcon;
export let arrowIcon: IconifyIcon;
let keywordDesktop = "";
let result: SearchResult[] = [];
let status = "";
let request = 0;

const togglePanel = () => {
	const panel = document.getElementById("search-panel");
	if (panel?.classList.toggle("float-panel-closed") === false) {
		document.querySelector<HTMLInputElement>("#search-bar-inside input")?.focus();
	}
};

type Pagefind = {
	search: (term: string) => Promise<{ results: { data: () => Promise<SearchResult> }[] }>;
};

async function loadIndex(): Promise<Pagefind> {
	const script = url("/pagefind/pagefind.js");
	const pagefind = await import(/* @vite-ignore */ script);
	await pagefind.options({
		baseUrl: url("/"),
		bundlePath: url("/pagefind/"),
		excerptLength: 20,
	});
	return pagefind;
}

let index: Promise<Pagefind> | undefined;
async function search(keyword: string, desktop: boolean) {
	const id = ++request;
	const term = keyword.trim();
	result = [];
	status = "";
	if (desktop) {
		document.getElementById("search-panel")?.classList.toggle("float-panel-closed", !term);
	}
	if (!term) return;
	if (import.meta.env.DEV) {
		status = "开发预览没有搜索索引，请在构建后用 pnpm preview 测试。";
		return;
	}

	status = "正在搜索…";
	try {
		index ??= loadIndex();
		const response = await (await index).search(term);
		if (id !== request) return;
		const hits = await Promise.all(response.results.map(hit => hit.data()));
		if (id !== request) return;
		result = hits;
		status = hits.length ? "" : "没有找到相关文章，试试其他关键词。";
	} catch {
		if (id !== request) return;
		index = undefined;
		status = "搜索暂时不可用，请重试或查看归档。";
	}
}

function onInput(event: Event, desktop: boolean) {
	if (!(event as InputEvent).isComposing) {
		search((event.target as HTMLInputElement).value, desktop);
	}
}
</script>

<!-- search bar for desktop view -->
<div id="search-bar" class="hidden lg:flex transition-all items-center h-11 mr-2 rounded-lg
      bg-black/[0.04] hover:bg-black/[0.06] focus-within:bg-black/[0.06]
      dark:bg-white/5 dark:hover:bg-white/10 dark:focus-within:bg-white/10
">
    <Icon icon={searchIcon} class="absolute text-[1.25rem] pointer-events-none ml-3 transition my-auto text-black/30 dark:text-white/30"></Icon>
    <input placeholder="搜索文章" aria-label="搜索文章" bind:value={keywordDesktop} on:input={(e) => onInput(e, true)} on:compositionend={(e) => onInput(e, true)} on:focus={() => search(keywordDesktop, true)}
           class="transition-all pl-10 text-sm bg-transparent outline-0
         h-full w-40 active:w-60 focus:w-60 text-black/75 dark:text-white/75"
    >
    <kbd>{navigator.platform.includes('Mac') ? '⌘ K' : 'Ctrl K'}</kbd>
</div>

<!-- toggle btn for phone/tablet view -->
<button on:click={togglePanel} aria-label="搜索文章" id="search-switch"
        class="btn-plain scale-animation lg:!hidden rounded-lg w-11 h-11 active:scale-90">
    <Icon icon={searchIcon} class="text-[1.25rem]"></Icon>
</button>

<!-- search panel -->
<div id="search-panel" class="float-panel float-panel-closed search-panel absolute md:w-[30rem]
top-20 left-4 md:left-[unset] right-4 shadow-2xl rounded-2xl p-2">

    <!-- search bar inside panel for phone/tablet -->
    <div id="search-bar-inside" class="flex relative lg:hidden transition-all items-center h-11 rounded-xl
      bg-black/[0.04] hover:bg-black/[0.06] focus-within:bg-black/[0.06]
      dark:bg-white/5 dark:hover:bg-white/10 dark:focus-within:bg-white/10
  ">
        <Icon icon={searchIcon} class="absolute text-[1.25rem] pointer-events-none ml-3 transition my-auto text-black/30 dark:text-white/30"></Icon>
        <input aria-label="搜索文章" placeholder={i18n(I18nKey.search)} on:input={(e) => onInput(e, false)} on:compositionend={(e) => onInput(e, false)}
               class="pl-10 absolute inset-0 text-sm bg-transparent outline-0
               focus:w-60 text-black/75 dark:text-white/75"
        >
    </div>

    {#if status}
        <p class="p-3 text-sm text-75" role="status">
            {status} <a class="underline" href={url("/archive/")}>查看归档</a>
        </p>
    {/if}
    {#each result as item}
        <a href={item.url}
           class="transition first-of-type:mt-2 lg:first-of-type:mt-0 group block
       rounded-xl text-lg px-3 py-2 hover:bg-[var(--btn-plain-bg-hover)] active:bg-[var(--btn-plain-bg-active)]">
            <div class="transition text-90 inline-flex font-bold group-hover:text-[var(--primary)]">
                {item.meta.title}<Icon icon={arrowIcon} class="transition text-[0.75rem] translate-x-1 my-auto text-[var(--primary)]"></Icon>
            </div>
            <div class="transition text-sm text-50">
                {@html item.excerpt}
            </div>
        </a>
    {/each}
</div>

<style>
  input:focus {
    outline: 0;
  }
  .search-panel {
    max-height: calc(100vh - 100px);
    overflow-y: auto;
  }
</style>
