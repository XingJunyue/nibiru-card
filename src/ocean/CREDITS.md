# 实拍素材来源与授权 / Footage credits

本页背景使用两段真实摄影视频（非程序生成）。两段素材均来自 Pexels，适用
[Pexels License](https://www.pexels.com/license/)：可免费用于个人与商业项目，无需署名，无水印。

| 用途 | 标题 | 作者 | 原始素材 | 本地文件 |
| --- | --- | --- | --- | --- |
| 海面（日落 / 海平线） | [Waves in Sea Under Moody Sky at Sunset](https://www.pexels.com/video/waves-in-sea-under-moody-sky-at-sunset-9831829/) | Glenn Langhorst | 3840×2160 · 30 fps · 20.6 s | `assets/media/surface.mp4` · `assets/media/surface-poster.jpg` |
| 水下（日光光束 / 水面折光） | [Mesmerizing Underwater Ocean Scene with Sunrays](https://www.pexels.com/video/mesmerizing-underwater-ocean-scene-with-sunrays-34319167/) | JUN HO LEE | 3840×2160 · 60 fps · 10.0 s | `assets/media/under.mp4` · `assets/media/under-poster.jpg` |

## 处理说明

- 缩放至 1920×1080、30 fps，H.264（Main@4.0）、`yuv420p`、无音轨、`-movflags +faststart`，CRF 30 / 31，单文件 4.7 MiB / 4.3 MiB。
- 为无缝循环，两段视频的首尾做了 1.2 s / 1.0 s 的交叉淡化（`xfade`），成片时长 19.4 s / 9.0 s。
- `-poster.jpg` 为同一视频的 1920×1080 帧截图，作为首次绘制与视频不可用时的降级画面。
