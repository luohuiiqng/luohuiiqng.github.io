# 页边集 · Fuwari 个人博客

基于 [Fuwari](https://github.com/saicaca/fuwari) 和 Astro 的中文静态博客。首页保留模板的个人资料卡、文章列表、分类和标签。访客可以切换明暗模式和主题色，按年份浏览归档，或用 Pagefind 搜索文章。

[访问博客](https://luohuiiqng.github.io/) · [订阅 RSS](https://luohuiiqng.github.io/rss.xml) · [文章归档](https://luohuiiqng.github.io/archive/)

初始版本以「页边集」为站名，使用山景头像和三篇示例文章展示主题。站名、文章和个人资料均可替换。

[![Fuwari 中文版桌面首页](docs/preview/home.png)](docs/preview/home.png)

[手机首页](docs/preview/mobile.png) · [桌面阅读页](docs/preview/reading.png) · [手机深色阅读](docs/preview/reading-dark.png)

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

## 常用入口

| 任务 | 入口 |
| --- | --- |
| 修改站名、作者、头像和菜单 | [站点配置](src/config.ts) · [模板与配置说明](docs/themes.md) |
| 修改关于页 | [关于页原文](src/content/spec/about.md) |
| 新建文章 | `pnpm new-post my-first-post` 在 [文章目录](src/content/posts/) 生成草稿，详见[写作指南](docs/publishing.md) |
| 查看首页布局、阅读体验和移动端要求 | [页面与交互设计](docs/design.md) |
| 配置部署与检查链接 | [技术设计与验收](docs/architecture.md) · [GitHub Actions 工作流](.github/workflows/pages.yml) |

## 发布更新

1. 确认署名、文章和配图均可公开。草稿不会进入生产网站，但提交到公开仓库的原文和历史仍可被查看。
2. 当前仓库 `luohuiiqng/luohuiiqng.github.io` 使用 GitHub Pages 个人主页根路径，发布源为 GitHub Actions。
3. 推送到 `main` 或在该分支手动触发工作流。流程读取实际站点地址，检查、构建并发布 `dist/`。拉取请求只做检查和构建。

模板采用 [MIT 许可](LICENSE)。文章许可显示默认关闭，作者可以自行决定文章的授权方式。
