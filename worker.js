// 静态资源由 Cloudflare 发送（免费不限量）；www 跳转由 Cloudflare 跳转规则处理。
// ocean.xingjunyue.top 是「深海作品集」分站，把请求映射到 /ocean/ 下的静态文件。
// 主站 xingjunyue.top、www 与 workers.dev 直接交给 ASSETS，行为不变。
const OCEAN_HOST = "ocean.xingjunyue.top";
const OCEAN_PREFIX = "/ocean";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.hostname === OCEAN_HOST) {
      let pathname = url.pathname;
      if (pathname !== OCEAN_PREFIX && !pathname.startsWith(OCEAN_PREFIX + "/")) {
        pathname = OCEAN_PREFIX + pathname;
      }
      const assetUrl = new URL(url);
      assetUrl.pathname = pathname;
      return env.ASSETS.fetch(new Request(assetUrl.toString(), request));
    }

    return env.ASSETS.fetch(request);
  }
};
