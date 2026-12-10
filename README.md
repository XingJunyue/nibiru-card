# 来自尼比鲁 · 个人名片

线上地址：https://xingjunyue.top

- `src/`：网站静态文件（index.html、css、js、assets、Service Worker），响应头写在 `src/_headers`
- `worker.js`：Cloudflare Worker 入口，`www` 308 跳转到主域名，其余直接返回 `src/` 中的文件
- `wrangler.jsonc`：Worker 配置，绑定 xingjunyue.top 和 www.xingjunyue.top

## 自动部署

推送到 `main` 后，GitHub Actions（`.github/workflows/deploy.yml`）会运行 `wrangler deploy` 发布到 Cloudflare。
也可以在 Actions 页面手动运行 “Deploy to Cloudflare”。
