import { type CollectionEntry, getCollection } from "astro:content";
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import { formatDateToYYYYMMDD } from "@utils/date-utils";
import { getCategoryUrl, getDir } from "@utils/url-utils";
import { getImage } from "astro:assets";
import { imageSource } from "./image-source";
import { storyImage } from "./series";

const buildDay = formatDateToYYYYMMDD(new Date());

export function getVisiblePosts() {
	return getCollection(
		"posts",
		({ data }) =>
			import.meta.env.DEV ||
			(data.draft === false &&
				formatDateToYYYYMMDD(data.published) <= buildDay),
	);
}

async function getRawSortedPosts() {
	const posts = await getVisiblePosts();
	return posts.sort((a, b) => {
		const dateA = formatDateToYYYYMMDD(a.data.published);
		const dateB = formatDateToYYYYMMDD(b.data.published);
		if (dateA !== dateB) return dateA > dateB ? -1 : 1;
		return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
	});
}

export async function getSortedPosts() {
	const sorted = await getRawSortedPosts();
	return sorted.map((post, index) => {
		const newer = sorted[index - 1];
		const older = sorted[index + 1];
		return {
			...post,
			data: {
				...post.data,
				nextSlug: newer?.slug ?? "",
				nextTitle: newer?.data.title ?? "",
				prevSlug: older?.slug ?? "",
				prevTitle: older?.data.title ?? "",
			},
		};
	});
}

export type PostForList = {
	slug: string;
	data: Pick<CollectionEntry<"posts">["data"], "title" | "category" | "published" | "tags" | "description">;
	cover: string;
};

export async function getSortedPostsList(): Promise<PostForList[]> {
	const posts = await getRawSortedPosts();
	return Promise.all(posts.map(async ({ id, slug, data }) => {
		const { title, category, published, tags, description, image } = data;
		const src = image && await imageSource(storyImage(image), "content/posts/" + getDir(id));
		const cover = typeof src === "string" ? src :
			(await getImage({ src, width: Math.min(src.width, 360), quality: 82 })).src;
		return { slug, data: { title, category, published, tags, description }, cover };
	}));
}

export type Tag = {
	name: string;
	count: number;
};

function countNames(names: string[]): Tag[] {
	const counts = new Map<string, number>();
	for (const name of names) {
		counts.set(name, (counts.get(name) ?? 0) + 1);
	}
	return Array.from(counts, ([name, count]) => ({ name, count })).sort((a, b) =>
		a.name.localeCompare(b.name, "zh-CN"),
	);
}

export async function getTagList(): Promise<Tag[]> {
	const posts = await getVisiblePosts();
	return countNames(posts.flatMap(({ data }) => [...new Set(data.tags)]));
}

export type Category = {
	name: string;
	count: number;
	url: string;
};

export async function getCategoryList(): Promise<Category[]> {
	const posts = await getVisiblePosts();
	const names = posts.map(
		({ data }) => data.category || i18n(I18nKey.uncategorized),
	);
	return countNames(names).map((item) => ({
		...item,
		url: getCategoryUrl(item.name),
	}));
}
