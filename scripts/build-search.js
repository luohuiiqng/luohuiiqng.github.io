import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

// Pagefind exits with an error on an empty collection. Never index the rest of
// the site as a substitute, even when all of the author's posts are drafts.
if (existsSync("dist/posts")) {
	execFileSync("pagefind", ["--site", "dist"], {
		stdio: "inherit",
		shell: process.platform === "win32",
	});
} else {
	console.log("暂无公开文章，跳过搜索索引。");
}
