# 技术设计与验收

[项目总览](../README.md) · [模板与配置](themes.md) · [页面与交互](design.md) · [写作与发布](publishing.md)

本站采用 **Fuwari + Astro 静态构建**，GitHub Pages 只接收 `dist/`。简体中文界面提供文章网格、列表、专栏、分页和明暗模式，并使用响应式横幅。主页和文章由 Astro 生成 HTML，归档筛选和搜索由浏览器执行，无需常驻服务端或数据库。

## 1. 内容如何生成网站

| 环节 | 代码入口 | 行为 |
| --- | --- | --- |
| 读取 | [内容集合](../src/content/config.ts) | 从 `src/content/posts/` 读取 Markdown 文章，校验标题、日期等字段。关于页单独读取 `src/content/spec/about.md`。 |
| 筛选与排序 | [文章工具](../src/utils/content-utils.ts) · [日期工具](../src/utils/date-utils.ts) | 生产构建只选取明确写了 `draft: false` 且 `published` 不晚于构建当天的文章，按北京时间判断。发布日期降序，同日按 slug 升序。 |
| 生成页面 | [页面路由](../src/pages/) · [分页设置](../src/constants/constants.ts) | 主页每页 8 篇。文章详情、相邻文章、专栏、归档、分类和标签使用相同的可见范围。文章网址采用 `/posts/{slug}/`，分类和标签通过归档页的查询参数筛选。 |
| 专栏 | [分组和排序](../src/utils/series.ts) · [专栏页面](../src/pages/series/) | 构建时在分页前读取可见文章，按 `series` 汇总。简短中文名称和小写短名称可直接作为目录名，其他名称映射到稳定的短路径。 |
| 订阅与索引 | [RSS](../src/pages/rss.xml.ts) · [Astro 配置](../astro.config.mjs) · [Pagefind 配置](../pagefind.yml) | Astro 生成摘要订阅和站点地图，再由 Pagefind 读取生成的 HTML，在 `dist/pagefind/` 写入搜索索引。 |

`pnpm dev` 便于预览草稿。检查实际公开范围和中文搜索时，需先执行 `pnpm build`，再用 `pnpm preview` 预览。未来日期的文章要到日期后再次构建才会上线，工作流未设置定时任务。若没有公开文章，[索引脚本](../scripts/build-search.js)会跳过搜索，站点隐藏搜索入口并保留空首页。

**公开范围**　草稿标记仅控制站点输出。公开仓库的源文件与提交历史仍可被读取，`public/` 中的文件也会直接复制到构建产物。私密内容、附件和密钥请保留在仓库之外。

<a id="urls"></a>

## 2. 根地址与项目路径

[部署工作流](../.github/workflows/pages.yml) 读取 [GitHub Pages 的实际地址](https://github.com/actions/configure-pages/blob/v6/action.yml)。`origin` 传给 `SITE_URL`，只含协议和主机。`base_path` 补上末尾斜杠后传给 `BASE_PATH`。个人站与项目站共用同一份代码。下表中的账号、仓库和文章名仅为示例。

| 仓库 | `SITE_URL` | `BASE_PATH` | 文章地址 |
| --- | --- | --- | --- |
| `owner.github.io` | `https://owner.github.io` | `/` | `https://owner.github.io/posts/note/` |
| `blog` | `https://owner.github.io` | `/blog/` | `https://owner.github.io/blog/posts/note/` |

[站内链接工具](../src/utils/url-utils.ts) 负责加部署前缀。传给它的路径无需写仓库名。已由 Astro 处理的资源地址直接使用。发布后尤其要检查深层页面、搜索结果、RSS 和站点地图，防止前缀遗漏或重复。详见 [Astro 的 GitHub Pages 指南](https://docs.astro.build/en/guides/deploy/github/)。

<a id="plan"></a>

## 3. 首次发布与后续更新

1. 确认站点署名、文章和仓库可见性。使用 GitHub Free 时，Pages 需要[公开仓库](https://docs.github.com/zh/pages/getting-started-with-github-pages/what-is-github-pages)。在仓库 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。
2. 推送到 `main` 即可触发发布。若首次推送早于 Pages 配置，在 **Actions → GitHub Pages → Run workflow** 选择 `main` 手动重跑。其他分支的手动触发会跳过发布流程。
3. 在 `deploy` 任务的 `github-pages` 环境中打开实际网址，执行下方验收。若线上出现回归，撤销引入问题的变更并重新发布，核对部署的提交版本。

工作流使用 Node.js 22 和 [package.json](../package.json) 的 `packageManager` 指定的 pnpm。构建顺序为 `pnpm install --frozen-lockfile` → `pnpm check` → `pnpm build`。最后一步已包含 Pagefind。

| 触发方式 | 工作流行为与权限 |
| --- | --- |
| 拉取请求（PR） | 只读源码，用示例地址 `https://example.com/blog/` 检查和构建，无需启用 Pages，不上传或部署。 |
| 推送到 `main` 或在该分支手动运行 | `pages` 任务只读 Pages 配置。`build` 任务只读源码，成功后上传 `dist/`。仅 `deploy` 任务获得 `pages: write` 和 `id-token: write`，发布同一份产物。 |

同一分支的发布串行执行。配置读取、安装、检查、构建或上传失败都会阻止部署。流程使用 GitHub 提供的令牌，无需额外配置个人访问令牌。参见 [GitHub Pages 自定义工作流](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)。

<a id="checks"></a>

## 4. 上线前验收

以下为人工走查项。要在本地模拟项目站，在项目根目录使用同一组参数构建和预览。将 `/blog/` 改为 `/` 即可检查个人站。

```sh
SITE_URL=https://example.com BASE_PATH=/blog/ pnpm build
SITE_URL=https://example.com BASE_PATH=/blog/ pnpm preview
```

- **路径**　按预览命令提示打开对应路径，直接刷新文章。检查样式、图片、导航和 RSS。检查 `rss.xml` 与 `sitemap-index.xml` 中的完整网址。线上访问不存在的多级路径，确认出现 404 且能回到主页。
- **发布边界**　用不同标题测试草稿、缺少 `draft`、未来日期及已到日期的公开文章。前三者不应出现在生产详情、归档、分类与标签计数、相邻链接、搜索、RSS 或站点地图中。
- **阅读与检索**　有 9 篇公开文章时，第 9 篇应在第二页。点击中文分类和标签，搜索正文中的特有词，验证结果能打开原文。用手机和桌面宽度检查长标题、代码和明暗模式，详见[页面走查](design.md#发布前走查)。
- **实际工作流**　确认 PR 只有检查和构建，`main` 发布成功后核对线上首页、文章和订阅地址。
