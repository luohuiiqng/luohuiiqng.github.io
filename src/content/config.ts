import { defineCollection, z } from "astro:content";

// YAML parses unquoted dates as Date objects and quoted dates as strings.
const calendarDate = z.union([
	z.date(),
	z
		.string()
		.date()
		.transform((value) => new Date(value)),
]);

const postsCollection = defineCollection({
	schema: z.object({
		title: z.string().trim().min(1),
		published: calendarDate,
		updated: calendarDate.optional(),
		draft: z.boolean().default(true),
		description: z.string().optional().default(""),
		image: z.string().optional().default(""),
		tags: z.array(z.string().trim().min(1)).default([]),
		category: z.string().trim().nullable().default(""),
		series: z.string().trim().nullish().transform((name) => name ?? ""),
		seriesOrder: z.number().int().positive().safe().nullish(),
		lang: z.string().optional().default(""),

		/* For internal use */
		prevTitle: z.string().default(""),
		prevSlug: z.string().default(""),
		nextTitle: z.string().default(""),
		nextSlug: z.string().default(""),
	}),
});
const specCollection = defineCollection({
	schema: z.object({}),
});
export const collections = {
	posts: postsCollection,
	spec: specCollection,
};
