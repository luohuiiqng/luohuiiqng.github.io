import {
	existsSync,
	lstatSync,
	mkdirSync,
	realpathSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

function fail(message) {
	console.error(message);
	process.exit(1);
}

const [input, ...rest] = process.argv.slice(2);
const match = /^([a-z0-9]+(?:-[a-z0-9]+)*)(\/index)?(?:\.md)?$/.exec(
	input ?? "",
);
if (!match || rest.length || match[1] === "index") {
	fail(
		"请使用小写英文、数字和连字符，例如 pnpm new-post my-note 或 pnpm new-post my-note/index.md",
	);
}

const [, slug, asDirectory] = match;
const content = fileURLToPath(new URL("../src/content", import.meta.url));
const root = join(content, "posts");
const directory = join(root, slug);
const file = join(root, `${slug}.md`);
const index = join(directory, "index.md");

// The two supported layouts have the same public URL. Never follow links or overwrite posts.
if (
	realpathSync(content) !== content ||
	lstatSync(root, { throwIfNoEntry: false })?.isSymbolicLink() ||
	lstatSync(directory, { throwIfNoEntry: false })?.isSymbolicLink()
) {
	fail("文章目录必须是项目内的真实目录。");
}
if (existsSync(file) || existsSync(index)) {
	fail(`文章地址 posts/${slug}/ 已存在，请换一个名字。`);
}

const published = new Intl.DateTimeFormat("sv-SE", {
	timeZone: "Asia/Shanghai",
}).format(new Date());
const draft = `---
title: "${slug}"
published: ${published}
description: ""
image: ""
tags: []
category: ""
draft: true
lang: ""
---

`;

mkdirSync(asDirectory ? directory : root, { recursive: true });
const target = asDirectory ? index : file;
writeFileSync(target, draft, { flag: "wx" });
console.log(`已创建草稿 ${target}`);
