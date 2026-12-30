import path from "node:path";
import { url } from "./url-utils";

const files = import.meta.glob<ImageMetadata>(
	"../**/*.{avif,gif,jpeg,jpg,png,tiff,webp,svg}",
	{ import: "default" },
);

// Astro optimizes files under src. Public and remote assets already have URLs.
export async function imageSource(src: string, basePath: string) {
	if (src.startsWith("/")) return url(src);
	if (/^(https?:|data:)/i.test(src)) return src;
	const key = path.join("../", basePath, src).replace(/\\/g, "/");
	const load = files[key];
	if (!load) throw new Error("找不到图片 " + key.replace("../", "src/"));
	return load();
}
