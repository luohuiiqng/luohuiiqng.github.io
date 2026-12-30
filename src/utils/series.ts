import { createHash } from "node:crypto";
import type { CollectionEntry } from "astro:content";
import { formatDateToYYYYMMDD } from "./date-utils";
import { getDir, url } from "./url-utils";

type Post = CollectionEntry<"posts">;

export type SeriesBook = {
	name: string;
	slug: string;
	chapters: Pick<Post, "slug" | "data" | "id">[];
	updated: string;
};

// Keep the Chinese label readable. Reserve a disjoint, bounded namespace for
// mixed case, punctuation and long titles that can't safely name a directory.
export function seriesSlug(name: string) {
	if (/^[\p{Script=Han}a-z0-9][\p{Script=Han}a-z0-9-]{0,63}$/u.test(name)) {
		return name;
	}
	return "s_" + createHash("sha256").update(name).digest("hex").slice(0, 20);
}

export function seriesUrl(name: string) {
	return url("/series/" + encodeURIComponent(seriesSlug(name)) + "/");
}

// Only the caller's visible posts are included. Don't read unfiltered Markdown.
export function groupSeries(posts: Post[]) {
	const books = new Map<string, SeriesBook>();
	for (const { id, slug, data } of posts) {
		const name = data.series;
		if (!name) continue;
		let book = books.get(name);
		if (!book) {
			book = { name, slug: seriesSlug(name), chapters: [], updated: "" };
			books.set(name, book);
		}
		book.chapters.push({ id, slug, data });
		const date = formatDateToYYYYMMDD(data.updated ?? data.published);
		if (date > book.updated) book.updated = date;
	}
	for (const book of books.values()) {
		book.chapters.sort((a, b) => {
			const x = a.data.seriesOrder ?? Infinity;
			const y = b.data.seriesOrder ?? Infinity;
			if (x !== y) return x - y;
			const first = formatDateToYYYYMMDD(a.data.published);
			const second = formatDateToYYYYMMDD(b.data.published);
			if (first !== second) return first < second ? -1 : 1;
			return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
		});
	}
	return books;
}

export function chapterNumber(index: number) {
	return String(index + 1).padStart(2, "0");
}

export function bookArt(book: SeriesBook) {
	const cover = book.chapters.find((post) => post.data.image);
	return cover && {
		src: storyImage(cover.data.image),
		basePath: "content/posts/" + getDir(cover.id),
	};
}

// A new cover chosen in the admin always takes precedence over the journal artwork.
const storyImages = new Map(
	["notes-for-later", "stable-links", "along-the-river"].map((name) => [
		name + "/images/cover-" + name + ".webp",
		"/images/stories/" + name + ".webp",
	]),
);

export function storyImage(image: string) {
	return storyImages.get(image) ?? image;
}
