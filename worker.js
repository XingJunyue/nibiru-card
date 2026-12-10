const T={html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8',json:'application/json',webmanifest:'application/manifest+json',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif',svg:'image/svg+xml',ico:'image/x-icon',glb:'model/gltf-binary',gltf:'model/gltf+json',txt:'text/plain; charset=utf-8',woff2:'font/woff2',woff:'font/woff',ttf:'font/ttf',mp3:'audio/mpeg',mp4:'video/mp4',wasm:'application/wasm',hdr:'application/octet-stream',ktx2:'image/ktx2',bin:'application/octet-stream'};
const NOCACHE=new Set(['/','/index.html','/sw.js','/manifest.webmanifest']);
export default {
  async fetch(req, env, ctx) {
    const url=new URL(req.url);
    if (url.hostname.startsWith('www.')) { url.hostname=url.hostname.slice(4); return Response.redirect(url.toString(),308); }
    if (req.method!=='GET' && req.method!=='HEAD') return new Response('Method Not Allowed',{status:405});
    let p=decodeURIComponent(url.pathname);
    const cands = p.endsWith('/') ? [p+'index.html'] : [p, p+'.html', p+'/index.html'];
    let key=null, buf=null;
    for (const c of cands){ buf=await env.SITE.get(c,{type:'arrayBuffer',cacheTtl:3600}); if(buf){key=c;break;} }
    if(!buf){ const nf=await env.SITE.get('/404.html',{type:'arrayBuffer'}); return new Response(nf||'Not Found',{status:404,headers:{'content-type':'text/html; charset=utf-8'}}); }
    const ext=key.split('.').pop().toLowerCase();
    const h=new Headers({'content-type':T[ext]||'application/octet-stream'});
    if (NOCACHE.has(p)||NOCACHE.has(key)) h.set('cache-control','no-cache, must-revalidate'); else h.set('cache-control','public, max-age=86400');
    if (key==='/sw.js') h.set('Service-Worker-Allowed','/');
    return new Response(req.method==='HEAD'?null:buf,{headers:h});
  }
};
