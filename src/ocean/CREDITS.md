# 实拍素材来源与授权 / Footage credits

本页背景使用两段真实摄影视频（非程序生成）。两段素材均来自 Pexels，适用
[Pexels License](https://www.pexels.com/license/)：可免费用于个人与商业项目，无需署名，无水印。

| 用途 | 标题 | 作者 | 原始素材 | 本地文件 |
| --- | --- | --- | --- | --- |
| 海面（日落 / 海平线） | [Waves in Sea Under Moody Sky at Sunset](https://www.pexels.com/video/waves-in-sea-under-moody-sky-at-sunset-9831829/) | Glenn Langhorst | 3840×2160 · 30 fps · 20.6 s | `assets/media/surface.mp4` · `assets/media/surface-poster.jpg` |
| 水下（日落余光照进水里 / 上升气泡 / 头顶水面波纹） | [Underwater Footage Of Rising Bubbles](https://www.pexels.com/video/underwater-footage-of-rising-bubbles-2632737/) | James Cheney | 1920×1080 · 23.976 fps · 13.9 s | `assets/media/under.mp4` · `assets/media/under-poster.jpg` |

## 处理说明

- 两段视频均转码为 1920×1080、30 fps、H.264（Main@4.0）、`yuv420p`、无音轨、`-movflags +faststart`。
- 海面 `surface.mp4`：CRF 30，4.7 MiB，19.4 s；首尾 1.2 s 交叉淡化（`xfade`）无缝循环。
- 水下 `under.mp4`：截取原片 3.0–10.5 s（阳光光束、上升气泡与头顶水面波纹段），用 `curves` 调色——高光保留暖金色、中间调与暗部压成墨蓝 / 蓝宝石色，模拟「日落余光照进海水」，以衔接海面的日落色调；叠加轻微 `noise` 抑制深色渐变色带。CRF 27，1.3 MiB，6.1 s；首尾 1.4 s 交叉淡化（`xfade`）无缝循环。
- 页面中的暖色水下散射光（`#bridge-veil`）、入水暗青暗角（`#submerge-vignette`）、波峰与气泡画布（`#waterline`）、随波线移动的 `backdrop-filter` 模糊带（`#entry-blur`）均为 CSS / Canvas 程序生成效果，不属于摄影素材。
- `-poster.jpg` 为同一视频的 1920×1080 帧截图，作为首次绘制与视频不可用时的降级画面。
