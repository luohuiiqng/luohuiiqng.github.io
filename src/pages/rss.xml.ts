import rss from "@astrojs/rss";
import { getSortedPosts } from "@utils/content-utils";
import { getPostUrlBySlug, url } from "@utils/url-utils";
import type { APIContext } from "astro";
import { siteConfig } from "@/config";

export async function GET({ site }: APIContext) {
	const posts = await getSortedPosts();
	return rss({
		title: siteConfig.title,
		description: siteConfig.subtitle,
		site: new URL(url("/"), site),
		items: posts.slice(0, 20).map(({ data, slug }) => ({
			title: data.title,
			pubDate: data.published,
			description: data.description,
			link: new URL(getPostUrlBySlug(slug), site).href,
		})),
		customData: `<language>${siteConfig.lang.replace("_", "-")}</language>`,
	});
}
