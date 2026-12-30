# Fuwari 模板与配置

[项目总览](../README.md) · [页面与交互](design.md) · [写作与发布](publishing.md) · [技术与验收](architecture.md)

本站基于 [saicaca/fuwari 的固定版本 `6d39b0d`](https://github.com/saicaca/fuwari/tree/6d39b0dec41282e7852e23e032998a5789abee28)。保留上游目录结构、内容格式和主要组件。日常写作只需维护文章和图片，改站名、作者信息或导航时优先编辑配置。

## 首版取舍

- **中文与身份**　使用简体中文（`zh_CN`），站名为「行远集」。个人资料卡采用[荷叶少女系列](illustrations.md)的方形头像。
- **页面与功能**　首页启用插画轮播，提供文章网格与列表、专栏、分类、标签、按年归档、分页、原版目录、Pagefind 搜索、明暗模式和 RSS。文章封面可独立更换或留空。
- **维护范围**　首版不额外开发独立标签页、搜索页或手机目录。评论、统计与更多栏目等有实际需求时再评估。

## 修改入口

| 要改的内容 | 位置 | 维护要点 |
| --- | --- | --- |
| 站名、语言、主题、横幅、目录与站点图标 | [src/config.ts](../src/config.ts) 的 `siteConfig` 和 `siteLogo` | 页眉和浏览器标签共用作者头像，在后台「网站设置」中更换。站名和副标题也用于 RSS。横幅由 `banner.enable` 控制，目录由 `toc` 控制。 |
| 导航、头像、署名、简介与外链 | [src/config.ts](../src/config.ts) 的 `navBarConfig`、`profileConfig` | 站内导航使用模板预设或站内路径，避免手写仓库前缀。署名也会出现在页脚。 |
| 文章许可与代码主题 | [src/config.ts](../src/config.ts) 的 `licenseConfig`、`expressiveCodeConfig` | 公开文章的授权方式由作者决定。 |
| 中文界面文案 | [src/i18n/languages/zh_CN.ts](../src/i18n/languages/zh_CN.ts) | 同时检查手机菜单、搜索框和图标的辅助文字。 |
| 首页篇数 | [src/constants/constants.ts](../src/constants/constants.ts) 的 `PAGE_SIZE` | 上游默认 8。改动后用跨页的文章数量验证分页。 |
| 文章与关于页 | `src/content/posts/`、`src/content/spec/about.md` | 字段定义见 [src/content/config.ts](../src/content/config.ts)。分类用 `category`，标签用 `tags`，专栏用 `series` 和 `seriesOrder`。 |
| 页面布局与目录 | [MainGridLayout.astro](../src/layouts/MainGridLayout.astro)、[TOC.astro](../src/components/widget/TOC.astro) | 保留文章网格与目录断点，检查不同宽度下的阅读体验。 |
| 站点地址与链接 | [astro.config.mjs](../astro.config.mjs)、[url-utils.ts](../src/utils/url-utils.ts) | 切换仓库名或域名后，复查文章、筛选、静态资源、搜索结果和订阅地址。 |

## 授权与升级

[根目录的 MIT 许可](../LICENSE)保留上游作者 saicaca 的版权声明。文章、图片和其他素材的授权另行确认。不要把主题的代码许可直接套用到博客内容。

升级时先与上面的固定版本比较，重点检查配置字段、文章字段、路由和构建脚本。保留本地内容与自制素材，将依赖变更和锁文件一起核对。运行 `pnpm check`、`pnpm build`、`pnpm preview`，按[页面走查清单](design.md#发布前走查)复查。构建脚本已包含 Pagefind 索引步骤。验证通过后，更新本页的上游版本记录。
