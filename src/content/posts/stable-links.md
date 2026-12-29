---
title: 让旧链接在搬家后依然有效
published: 2026-10-16
image: "stable-links/images/cover-stable-links.webp"
description: 整理博客时先保存一份旧网址清单。用一篇文章，看看目录、标题和网址如何各自变化。
tags: [Astro, GitHub Pages]
category: 技术笔记
draft: false
---

改标题是常有的事。昨天叫「一次图片加载优化」的文章，今天可能改叫「手机为什么还在下载原图」。读者收藏的地址最好始终有效。

## 给文章取一个稳定的名字

在这个 Astro 博客中，把短名称放在文件名里，把读者看到的标题写在文章头部。例如，下面两种组织方式都适合一篇名为 `image-size` 的文章，选其中一种即可。

```text
posts/image-size.md
posts/image-size/index.md
```

第二种写法可以把配图放在文章旁边，以后迁移时一起带走。

## 从旧入口走一次

保存新文章后，先在浏览器里打开旧书签，再试一次刷新。接着去文章归档、搜索结果和 RSS 各点一次。四条路都能走到同一篇文章，才算搬完家。
