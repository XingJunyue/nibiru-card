# 来自尼比鲁 · 个人名片

线上地址：https://xingjunyue.top
深海作品集分站：https://ocean.xingjunyue.top

- `src/`：网站静态文件（index.html、css、js、assets、Service Worker），响应头写在 `src/_headers`
- `src/ocean/`：ocean.xingjunyue.top 分站（Pexels 实拍日落海面 / 水下光束视频作背景 + GSAP 滚动驱动下潜转场，展示安卓应用与长篇小说；素材来源见 `src/ocean/CREDITS.md`）
- `worker.js`：Cloudflare Worker 入口，`www` 308 跳转到主域名；`ocean.xingjunyue.top` 的请求映射到 `/ocean/` 下的静态文件；其余直接返回 `src/` 中的文件
- `wrangler.jsonc`：Worker 配置，绑定 xingjunyue.top、www.xingjunyue.top 和 ocean.xingjunyue.top

## 自动部署

推送到 `main` 后，GitHub Actions（`.github/workflows/deploy.yml`）会运行 `wrangler deploy` 发布到 Cloudflare。
也可以在 Actions 页面手动运行 “Deploy to Cloudflare”。
