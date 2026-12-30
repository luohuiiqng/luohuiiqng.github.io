# 行远集 · Fuwari 个人博客

基于 [Fuwari](https://github.com/saicaca/fuwari) 和 Astro 的中文静态博客。桌面端左侧常驻导航、搜索和分类，右侧展示内容。手机端采用折叠菜单。首页可以切换网格和列表，读者可在「专栏」按顺序读完一个主题。访客可以切换明暗模式和主题色，按年份浏览归档，或用 Pagefind 搜索文章。

[访问博客](https://luohuiiqng.github.io/) · [订阅 RSS](https://luohuiiqng.github.io/rss.xml) · [文章归档](https://luohuiiqng.github.io/archive/)

「行远集」采用[荷叶少女系列插画](docs/illustrations.md)。首页轮播「荷塘听雨」「樱花来信」和「湖畔流萤」，头像也使用同一位女孩的形象。专栏页使用[窗前手记插画](docs/journal-artwork.md)。

以下截图使用示例文章展示排版。站点没有公开文章时，首页和归档会显示空列表提示。

[![Fuwari 中文版桌面首页](docs/preview/home.png)](docs/preview/home.png)

[手机首页](docs/preview/mobile.png) · [归档时间线](docs/preview/archive.png) · [桌面阅读页](docs/preview/reading.png) · [手机深色阅读](docs/preview/reading-dark.png)

## 本地运行

使用 Node.js 22 和 pnpm 9.15.4。版本见 [package.json](package.json)。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

按终端给出的地址预览文章。开发模式会显示草稿。需要检查正式内容或测试搜索时，使用生产预览。

```sh
pnpm check
pnpm build
pnpm preview
```

### 本地可视化管理

首次使用先在项目根目录运行 `pnpm --dir admin install --frozen-lockfile`。以后运行 `pnpm admin`，打开[本机后台](http://127.0.0.1:4310/)。博客和后台使用不同端口，写作时只需启动后台。

新建文章后可以拖放图片、粘贴截图，用 `⌘S` 保存，或等待约一秒自动保存。整页预览和发布前检查均使用临时副本。撤下和移入回收站可以在本机完成，确认发布或同步后才会推送到 GitHub。换机前请在更多菜单中导出草稿和图片。

在「专栏管理」输入主题名，点「写第一篇」。下次点「续写下一篇」即可沿用专栏。已有文章也可以在「文章设置」里加入。详见[专栏写作说明](docs/publishing.md#专栏写作)。

## 常用入口

| 任务 | 入口 |
| --- | --- |
| 修改站名、作者、头像和菜单 | [站点配置](src/config.ts) · [模板与配置说明](docs/themes.md) |
| 修改关于页 | [关于页原文](src/content/spec/about.md) |
| 新建文章 | `pnpm new-post my-first-post` 在 [文章目录](src/content/posts/) 生成草稿，详见[写作指南](docs/publishing.md) |
| 查看首页布局、阅读体验和移动端要求 | [页面与交互设计](docs/design.md) |
| 在本机写作、预览和发布 | [后台使用指南](docs/admin/README.md) · [正文插图与封面](docs/admin/images.md) · [发布与恢复](docs/admin/architecture.md) |
| 配置部署与检查链接 | [技术设计与验收](docs/architecture.md) · [GitHub Actions 工作流](.github/workflows/pages.yml) |

## 发布更新

1. 确认署名、文章和配图均可公开。草稿不会进入生产网站，但提交到公开仓库的原文和历史仍可被查看。
2. 当前仓库 `luohuiiqng/luohuiiqng.github.io` 使用 GitHub Pages 个人主页根路径，发布源为 GitHub Actions。
3. 推送到 `main` 或在该分支手动触发工作流。流程读取实际站点地址，检查、构建并发布 `dist/`。拉取请求只做检查和构建。

模板采用 [MIT 许可](LICENSE)。文章许可显示默认关闭，作者可以自行决定文章的授权方式。
