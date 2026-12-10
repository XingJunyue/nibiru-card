# 来自尼比鲁 · 个人名片

个人名片网站，线上地址：https://xingjunyue.top

- `src/`：网站静态文件（index.html、css、js、assets、Service Worker）
- `worker.js`：Cloudflare Worker，从 KV 命名空间 `nibiru-card-site` 读取 `src/` 中的文件并返回，`www` 自动 308 跳转到主域名
