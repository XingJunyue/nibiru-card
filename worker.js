// 静态资源由 Cloudflare 直接发送（免费不限量）；www 跳转由 Cloudflare 跳转规则处理。
// 只有找不到静态文件时才会走到这里。
export default {
  async fetch(request, env) {
    return env.ASSETS.fetch(request);
  }
};
