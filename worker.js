// 静态资源由 Cloudflare 发送（免费不限量）；www 跳转由 Cloudflare 跳转规则处理。
// ocean.xingjunyue.top 是「深海作品集」分站，把请求映射到 /ocean/ 下的静态文件。
// 主站 xingjunyue.top、www 与 workers.dev 直接交给 ASSETS，行为不变。
//
// 注意：Cloudflare Workers Static Assets 会忽略 Range 请求头（返回整文件 200），
// 而 Safari / iOS 播放 <video> 需要 206 分片响应。因此分站媒体（/ocean/assets/media/*）
// 的 Range 请求在这里用 ASSETS.fetch 取回完整文件后自行切片返回 206 / 416。
const OCEAN_HOST = "ocean.xingjunyue.top";
const OCEAN_PREFIX = "/ocean";
const MEDIA_PREFIX = "/ocean/assets/media/";

function parseRange(header, size) {
  // 仅处理单区间：bytes=start-end / bytes=start- / bytes=-suffix
  const m = /^bytes=(\d*)-(\d*)$/.exec((header || "").trim());
  if (!m || (m[1] === "" && m[2] === "")) return null; // 多区间或格式不明：忽略，返回整文件
  let start, end;
  if (m[1] === "") {
    const suffix = parseInt(m[2], 10);
    if (!(suffix > 0)) return "unsatisfiable";
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = parseInt(m[1], 10);
    end = m[2] === "" ? size - 1 : Math.min(parseInt(m[2], 10), size - 1);
  }
  if (start >= size || start > end) return "unsatisfiable";
  return { start, end };
}

async function serveMediaRange(request, env, assetUrl) {
  const head = request.method === "HEAD";
  // 向 ASSETS 要完整文件（不带 Range / 条件头），再按需切片。
  const upstream = await env.ASSETS.fetch(new Request(assetUrl.toString(), { method: "GET" }));
  if (!upstream.ok) return upstream;

  const headers = new Headers(upstream.headers);
  headers.set("accept-ranges", "bytes");
  const body = await upstream.arrayBuffer();
  const size = body.byteLength;
  const rangeHeader = request.headers.get("range");
  const ifRange = request.headers.get("if-range");
  const etag = headers.get("etag");
  // 客户端带 If-Range 且与当前 ETag 不符时，按规范返回完整 200。
  const range = ifRange && etag && ifRange.trim() !== etag ? null : parseRange(rangeHeader, size);

  if (range === "unsatisfiable") {
    return new Response(null, {
      status: 416,
      headers: { "accept-ranges": "bytes", "content-range": `bytes */${size}` }
    });
  }
  if (!range) {
    headers.set("content-length", String(size));
    return new Response(head ? null : body, { status: 200, headers });
  }
  headers.set("content-range", `bytes ${range.start}-${range.end}/${size}`);
  headers.set("content-length", String(range.end - range.start + 1));
  return new Response(head ? null : body.slice(range.start, range.end + 1), { status: 206, headers });
}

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

      const wantsRange = (request.method === "GET" || request.method === "HEAD") && request.headers.has("range");
      if (pathname.startsWith(MEDIA_PREFIX)) {
        if (wantsRange) return serveMediaRange(request, env, assetUrl);
        // 普通请求照常交给 ASSETS，只补上 Accept-Ranges 便于播放器/浏览器识别支持分片。
        const res = await env.ASSETS.fetch(new Request(assetUrl.toString(), request));
        const h = new Headers(res.headers);
        h.set("accept-ranges", "bytes");
        return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
      }
      return env.ASSETS.fetch(new Request(assetUrl.toString(), request));
    }

    return env.ASSETS.fetch(request);
  }
};
