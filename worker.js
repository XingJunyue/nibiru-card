const OCEAN_HOST = "ocean.xingjunyue.top";
const MAIN_HOST = "xingjunyue.top";
const WWW_HOST = "www.xingjunyue.top";
const OCEAN_PREFIX = "/ocean";

async function handle(request, env) {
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

  if (url.hostname !== MAIN_HOST && url.hostname !== WWW_HOST) {
    const canonical = new URL(url);
    canonical.hostname = MAIN_HOST;
    canonical.port = "";
    return env.ASSETS.fetch(new Request(canonical.toString(), request));
  }

  return env.ASSETS.fetch(request);
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env);
    } catch (err) {
      return new Response("DEBUG worker error: " + String(err && err.stack || err) + " | env keys: " + Object.keys(env || {}).join(",") + " | has ASSETS: " + !!(env && env.ASSETS), { status: 500 });
    }
  }
};
