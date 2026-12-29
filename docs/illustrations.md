# 页边集 · 荷叶少女系列插画

[项目首页](../README.md) · [页面设计](design.md) · [模板与配置](themes.md)

这组插画以博主提供的人物图为参考，使用内置图像生成工具 `image_gen` 绘制。第一张横幅从荷叶下的女孩向两侧展开，画出雨中的池塘。第二、三张把同一位栗发、酒红色眼睛的女孩带到春日小镇和星夜湖畔。参考原图未收录在仓库中。

| 用途与画面 | 网页原图尺寸（像素） |
| --- | --- |
| [横幅 · 荷塘听雨](../public/images/lotus-rain.webp) | 2172 × 724 |
| [横幅 · 樱花来信](../public/images/spring-letter.webp) | 2172 × 724 |
| [横幅 · 湖畔流萤](../public/images/starry-water.webp) | 2172 × 724 |
| [头像 · 荷叶下的微笑](../public/images/lotus-portrait.webp) | 1254 × 1254 |
| [给半年后的自己写笔记 · 窗边手记](../src/content/posts/notes-for-later/images/cover-notes-for-later.webp) | 1672 × 941 |
| [让旧链接在搬家后依然有效 · 灯下夜读](../src/content/posts/stable-links/images/cover-stable-links.webp) | 1672 × 941 |
| [沿河走到天黑 · 黄昏列车](../src/content/posts/along-the-river/images/cover-along-the-river.webp) | 1672 × 941 |

## 轮播与取景

- 首页每 8 秒淡入下一幅。读者可以点击箭头或圆点、在横幅上左右滑动，或选中控件后按方向键。点暂停后，进入文章再返回首页仍然停在选中的一幅。
- 切到其他标签页、滚出横幅或离开首页时停止计时。系统开启「减少动态效果」时默认暂停，可手动播放。未运行脚本时保留第一幅静态图。
- 在[站点配置](../src/config.ts)的 `siteConfig.banner` 中设置首图，后续画面按 `slides` 的顺序显示。每张图的 `src` 指定路径，`alt` 描述画面，`position` 设置裁切对齐位置。夜景人物偏左，使用 `36% 39%` 以便在手机上同时保留人物与萤火虫。留空 `slides` 数组即可使用单幅横图。
- 头像由 `profileConfig.avatar` 指定。封面来自每篇文章的 `image` 字段，可在本地后台更换。网页使用 WebP 格式，文章卡片由 Astro 生成缩略图。

## 生成提示词

每幅画使用同一张人物参考图。将下方各场景的 `[角色设定]` 替换为这段共用提示词即可得到该幅的完整提示词。

Image 1 is the user's character and art-style reference. Draw THIS SAME heroine and keep her identity immediately recognizable. Match the distinctive soft luminous early-2000s Japanese visual-novel anime CG drawing style of the reference, with the same facial proportions: very large deep burgundy-red eyes shaped exactly as in the source, almost black at top with a rose crescent reflection at bottom and two white catchlights, small delicate pointed chin, tiny nose and mouth, pale blush, very long straight silky chestnut-brown hair with soft fine separated bangs and the characteristic central V shaped bang, subtle warm rim light. No changes of hair colour or age, no additional characters. Gentle, innocent, fully clothed with an opaque white collared blouse buttoned to the neck and a small pink ribbon bow at the collar. Delicate ink lines, glowy soft cel shading, carefully painted light and detail. Keep the vintage anime aesthetic of the supplied picture. No realism, no 3D, no fashionable adult makeover. Full bleed artwork, no text, no typography, no watermark, no border, no UI, no montage.

<details>
<summary>横幅 · 荷塘听雨</summary>

Extend the very scene in Image 1 into a breathtaking panoramic summer rain illustration, matching the original face and face-on pose as closely as possible. Make an outpainting to the left, the right and above, creating a wider sense of place. Deliver a single ULTRA WIDE panoramic 3:1 landscape image for a rotating masthead. Use a slightly pulled-back medium bust portrait with the entire face safely in the central horizontal strip between 32% and 63% of the image height, eyes about 47% down, horizontally near the middle. Leave some sky above the head and ample detailed scenery on both sides. Keep the head height about 38% of the picture height to survive panoramic cropping. [角色设定] The same girl looks at the viewer with a quiet, surprised, gentle expression from under the enormous curved jade-green lotus leaf held over her like an umbrella. Its continuous broad green surface curves around her just as in the picture; its edge, translucent veins and large crystalline droplets arch across the image over her bangs without obscuring the eyes. Place her face at 51% across. Luminous shafts of mint-aqua light break through a rain-soaked summer forest behind her. Extend to a still teal pond, reflection ripples, emerald lotus pads, tall elegant blush-pink lotus blossoms framing either side in soft focus, suspended beads of rain and distant hazy tree silhouettes. A few exquisite bright drops falling from the leaf. Make the same magical turquoise and white backlight of the reference the dominant color impression, with deep cool teal shadows and soft highlights. Dreamlike, quiet and tender.

</details>

<details>
<summary>横幅 · 樱花来信</summary>

Draw a second scene in the story of the EXACT girl from Image 1, this time under flowering cherry trees on a sunlit afternoon in spring. Deliver a single ULTRA WIDE panoramic 3:1 landscape image for a rotating masthead. Use a slightly pulled-back medium bust portrait with the entire face safely in the central horizontal strip between 32% and 63% of the image height, eyes about 47% down, horizontally near the middle. Leave some sky above the head and ample detailed scenery on both sides. Keep the head height about 38% of the picture height to survive panoramic cropping. [角色设定] The same long brown haired heroine is outdoors, looking back over her shoulder toward us in three-quarter view, with a small gentle closed-mouth smile, holding an ivory envelope with a small pink wax seal in both hands just below her collar. A thin pink ribbon in her flowing hair. Her face is at 55% across, with long chestnut hair gently sweeping out to the right in the breeze. Pale pink blossoms and a few individual drifting petals, sunlight filtering between flowering trees, a charming distant pastel town, a small stone bridge and a sunlit river winding through the valley. The atmosphere has beautiful peach, pale sky blue, rose and soft light green colours with the same dreamy luminous painted finish as the reference. No lotus leaf or umbrella here. Strong resemblance to the original is crucial.

</details>

<details>
<summary>横幅 · 湖畔流萤</summary>

Create a new late-summer night scene of the EXACT girl from Image 1, at a lake lit by fireflies, in the same soft classic anime style. Deliver a single ULTRA WIDE panoramic 3:1 landscape image for a rotating masthead. Use a slightly pulled-back medium bust portrait with the entire face safely in the central horizontal strip between 32% and 63% of the image height, eyes about 47% down, horizontally near the middle. Leave some sky above the head and ample detailed scenery on both sides. Keep the head height about 38% of the picture height to survive panoramic cropping. [角色设定] The same heroine wears a simple pale periwinkle knit cardigan over her blouse. She is in three-quarter view turning slightly toward the right, looking up with wide burgundy eyes full of wonder at a single glowing firefly hovering near her face. She stands slightly to the left of center, her face 46% across the canvas. Gentle breeze lifts the ends of her long chestnut hair. Tiny golden lights floating over the blue wildflowers and softly rippling lake. An enchanting indigo star-filled sky reflected in a shimmering lake, hazy blue mountains, distant tiny houses with warm yellow lights on the far shore, a delicate crescent moon, a subtle cyan band of stardust. A willow branch falls into the picture at the edge. Soft luminous blue-violet film lighting contrasted with warm honey gold light on her face. Quiet, intimate, magical. No lotus leaf or umbrella, no other people.

</details>

<details>
<summary>头像 · 荷叶下的微笑</summary>

Draw a fresh square 1:1 portrait for the blog avatar based on this picture. [角色设定] Very close front-facing head and shoulders portrait, a tiny friendly smile and happy open eyes. Center her whole face so it will be perfect in a circular crop. Her head fills 78% of the picture. A big jade green lotus leaf with a few crystal droplets extends over the top edge of her hair like the original. A soft-focus pink lotus blossom next to her left shoulder, mint green sunbeams and translucent dewy blue-green pond in the background. Keep the quiet wonder of the reference. No hands in frame.

</details>

<details>
<summary>给半年后的自己写笔记 · 窗边手记</summary>

One beautiful 16:9 landscape illustration for a personal blog post cover, cinematic medium close-up with her face centered at x=50%, eyes at y=40%, crown of head and shoulders in frame. The central square crop should still show her face clearly. [角色设定] Create a different, personal scene of this girl writing at a sunlit wooden desk beside a wide open window. She wears a pale honey knit cardigan over her blouse. She looks down with open eyes and a gentle intent expression as she writes in a cream journal with a blue fountain pen. Natural slightly high camera angle toward the desktop, three-quarter portrait. Small pressed pink wildflower, a stack of well loved books, and a little glass bottle of daisies. Mint green curtains, green leaves casting dappled shadows and warm butter yellow shafts of afternoon light. A sunny intimate place full of handwritten memories. No giant leaf or rain, no legible writing.

</details>

<details>
<summary>让旧链接在搬家后依然有效 · 灯下夜读</summary>

One beautiful 16:9 landscape illustration for a personal blog post cover, cinematic medium close-up with her face centered at x=50%, eyes at y=40%, crown of head and shoulders in frame. The central square crop should still show her face clearly. [角色设定] A fresh scene in her room: she is wearing large pale blue over-ear headphones over her chestnut hair, in a three-quarter view looking attentively at the screen of her laptop on the right in the foreground, face lit softly in pale blue. We see the laptop lid without logo. A few books, warm orange reading lamp, plant, ceramic cup. Through the wide window a twilight cityscape in indigo and periwinkle, a few distant pink-lit windows and a crescent moon. Cool purple-blue shadows and contrasting golden rim light, quiet and focused. No giant leaf, no rain. Keep her eyes and expression true to the reference.

</details>

<details>
<summary>沿河走到天黑 · 黄昏列车</summary>

One beautiful 16:9 landscape illustration for a personal blog post cover, cinematic medium close-up with her face centered at x=50%, eyes at y=40%, crown of head and shoulders in frame. The central square crop should still show her face clearly. [角色设定] Draw her enjoying a golden evening walk along a river embankment, looking back at us over her shoulder with a gentle closed-mouth smile. Her chestnut hair sweeps left in a breeze, one thin brown satchel strap over the shoulder. Emphasize the river's silver-and-peach reflections in the background, creamy tall swaying grass plumes, distant graceful steel railway bridge with a little commuter train, orange sun melting into the horizon, streaks of dusty pink sunset cloud in a lavender sky. Make the sunset light shine warmly through her hair, wistful and peaceful. No umbrella, leaf or rain.

</details>
