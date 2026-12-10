/* 3D 展台场景 v2（原「书库」，v5 改名展台：清空书架、台子可交互）：离线烘焙全局光照（Blender Cycles 光照图 + 顶点色）+ 盒投影反射探针 + 2K 扫描 PBR + 后期
   布局：主厅（下沉玻璃槽 + 中央台 + 台阶 + 白色模块化书格墙）/ 左侧资料室 / 右侧 EXHIBITION HALL 展厅
   静态几何全部来自 lib/scene.glb（meshopt 压缩）；本文件只负责材质、光照图、探针、后期、行走碰撞 */
import * as THREE from 'three';
import {
  GLTFLoader, MeshoptDecoder, EffectComposer, RenderPass, UnrealBloomPass,
  GTAOPass, SMAAPass, ShaderPass, Pass, FullScreenQuad, RoundedBoxGeometry,
  FXAAShader, mergeGeometries
} from 'three';

const HERO_LAYER = 3;
const BASE = new URL('../assets/lib/', import.meta.url).href;
const VER = 'v7a';

let mipBiasApplied = null;
function applyMipBias(b) {
  if (mipBiasApplied === b) return;
  const C = THREE.ShaderChunk;
  const lit = (b === 0 ? '' : ', ' + b.toFixed(2));
  /* 先还原到原始 chunk，再按当前偏移重写，保证重复进入展台时不会叠加 */
  if (!applyMipBias.orig) applyMipBias.orig = {};
  const pairs = {
    map_fragment: [/texture2D\(\s*map,\s*vMapUv\s*\)/g, 'texture2D( map, vMapUv@ )'],
    normal_fragment_maps: [/texture2D\(\s*normalMap,\s*vNormalMapUv\s*\)/g, 'texture2D( normalMap, vNormalMapUv@ )'],
    roughnessmap_fragment: [/texture2D\(\s*roughnessMap,\s*vRoughnessMapUv\s*\)/g, 'texture2D( roughnessMap, vRoughnessMapUv@ )'],
    metalnessmap_fragment: [/texture2D\(\s*metalnessMap,\s*vMetalnessMapUv\s*\)/g, 'texture2D( metalnessMap, vMetalnessMapUv@ )'],
    aomap_fragment: [/texture2D\(\s*aoMap,\s*vAoMapUv\s*\)/g, 'texture2D( aoMap, vAoMapUv@ )'],
    alphamap_fragment: [/texture2D\(\s*alphaMap,\s*vAlphaMapUv\s*\)/g, 'texture2D( alphaMap, vAlphaMapUv@ )']
  };
  Object.keys(pairs).forEach(k => {
    if (C[k] == null) return;
    if (applyMipBias.orig[k] == null) applyMipBias.orig[k] = C[k];
    C[k] = applyMipBias.orig[k].replace(pairs[k][0], pairs[k][1].replace('@', lit));
  });
  mipBiasApplied = b;
}

export async function createLibrary(opts) {
  const host = opts.host;
  const tier = opts.tier || 'high';
  const HIGH = tier === 'high', LOW = tier === 'low';
  const onProgress = opts.onProgress || function () {};
  /* v6k：场景状态变了（贴图到达、尺寸、墙面数据、探针重拍）→ 外层主循环下一帧立刻画，不等静止时的低频节拍 */
  let sceneDirty = true, sceneActive = true;
  const markDirty = () => { sceneDirty = true; };
  const yieldMain = () => new Promise(r => setTimeout(r, 0));

  /* ---------- 渲染器 ---------- */
  const renderer = new THREE.WebGLRenderer({antialias: false, powerPreference: 'high-performance', stencil: false, alpha: true});   /* v5aa：alpha 给资料室显示屏墙「开洞」用，平时最后一道 pass 把 alpha 写回 1 */
  if (!renderer.getContext()) throw new Error('WebGL 不可用');
  /* v4：手机档不再压到 1.35（远处发糊的主因），用 min(DPR, 2)；掉帧时再由下面的动态分辨率逐级降 */
  const DPR_CAP = HIGH ? 1.75 : (LOW ? 1 : 2);
  /* v5q：按像素预算封顶（≈ 手机的渲染量 240 万像素）——电脑大屏 / 高 DPI 不再按整屏 2× 去渲染，避免卡顿；手机屏幕本身在预算内，不受影响 */
  /* v5r：用户要求不压画质——去掉像素预算和任何降分辨率，始终按屏幕原生 DPR（上限同 v5n） */
  const DPR_MAX = Math.min(window.devicePixelRatio || 1, DPR_CAP), DPR_MIN = DPR_MAX;   /* v5：高档最低不再降到 0.85（整体发糊），先关 GTAO/bloom 保帧率 */
  let dpr = DPR_MAX;
  renderer.setPixelRatio(dpr);
  renderer.setSize(opts.width, opts.height, false);   /* v6o：不写 inline px，画布由 CSS 100% 铺满——转屏到重设尺寸之间最多拉伸一帧，不会露出半边底色 */
  renderer.domElement.addEventListener('webglcontextlost', e => { e.preventDefault(); window.__libLost = true; console.warn('WebGL 上下文丢失'); }, false);
  renderer.domElement.addEventListener('webglcontextrestored', () => { window.__libLost = false; try { reflForce = true; } catch (e) {} markDirty(); }, false);   /* v6o：恢复后立刻重画 */
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.85;
  host.appendChild(renderer.domElement);
  const maxAniso = Math.max(1, renderer.capabilities.getMaxAnisotropy());
  /* v5：远处发糊修正——给所有表面贴图（颜色 / 法线 / 粗糙度 / 金属度 / AO / 透明度）加负的 mip LOD 偏移，
     让 GPU 在远处多保留一级细节；配合最大各向异性，地面、书脊、墙面在远处不再被 mipmap 抹平。
     ?libbias=-0.8 可现场调（0 = 关闭）。偏移太大会闪烁，-0.5 左右是清晰度和稳定性的平衡点。 */
  const biasQ = (location.search.match(/[?&]libbias=(-?[0-9.]+)/) || [])[1];
  /* v5r 防摩尔纹：电脑屏渲染像素密度低（DPR≈1），负的 mip 偏移会让地面 / 格栅 / 书脊这类细纹闪烁成摩尔纹，所以只在高密度屏（手机）上用负偏移 */
  const DENSE = DPR_MAX >= 1.6;
  const MIP_BIAS = biasQ != null ? Math.max(-2, Math.min(1, parseFloat(biasQ) || 0)) : (DENSE ? (LOW ? -0.25 : -0.5) : 0);
  applyMipBias(MIP_BIAS);   /* v4：所有档位都用硬件最大各向异性 */

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x07080a);
  scene.fog = new THREE.FogExp2(0x0c0f13, 0.006);
  const camera = new THREE.PerspectiveCamera(70, opts.width / opts.height, 0.08, 140);

  /* ---------- 加载（带进度） ---------- */
  const texLoader = new THREE.TextureLoader();
  const RES = HIGH ? '2k' : '1k';
  const SETS = ['floor', 'conc', 'conc2', 'rock', 'metal', 'corr', 'shutter', 'wood', 'grate', 'steel', 'cork'];
  const jobs = [];
  let doneW = 0, totalW = 0;
  function track(p, w) { totalW += w; const q = p.then(r => { doneW += w; onProgress(Math.min(1, doneW / totalW)); return r; }); q.catch(() => {}); jobs.push(q); return p; }   /* v6o：失败由 Promise.all(jobs) 统一抛出，不再先报「未处理的拒绝」 */
  /* v6c：手机首进时 33 张贴图 + 模型同时下载 / 解码 / 上传显存，内存峰值过高会让浏览器页面崩溃（白屏一下回主页）。
     触屏设备限制同时加载数（上次进入崩过时更保守），每张贴图到手就先上传显存，峰值摊开。 */
  const TOUCH = (window.matchMedia && matchMedia('(pointer: coarse)').matches) || navigator.maxTouchPoints > 0;
  const SAFE = (() => { try { return sessionStorage.getItem('nibiru-lib-safe') === '1'; } catch (e) { return false; } })();
  const TEX_MAX = SAFE ? 2 : (TOUCH ? 4 : 12);
  let texActive = 0; const texQueue = [];
  function texSlot() { return new Promise(r => { if (texActive < TEX_MAX) { texActive++; r(); } else texQueue.push(r); }); }
  function texFree() { const n = texQueue.shift(); if (n) n(); else texActive--; }
  function loadTex(url, srgb) {
    return texSlot().then(() => new Promise((res, rej) => texLoader.load(url, t => {
      t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = maxAniso;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      if (TOUCH) { try { renderer.initTexture(t); } catch (e) {} }
      texFree(); markDirty(); res(t);
    }, undefined, () => { texFree(); rej(new Error('贴图加载失败：' + url)); })));
  }
  const T = {};
  const MARBLE = !/[?&]libmarble=0/.test(location.search);
  /* v7a：MARBLE 模式下 concrete / concreteLight / rock 贴图会被着色器覆盖，不再白白下载；cork 贴图推迟到接近资料室再加载 */
  const INIT_SETS = MARBLE
    ? ['floor', 'metal', 'corr', 'shutter', 'wood', 'grate', 'steel']
    : ['floor', 'conc', 'conc2', 'rock', 'metal', 'corr', 'shutter', 'wood', 'grate', 'steel'];
  INIT_SETS.forEach(s => ['col', 'nrm', 'arm'].forEach(k => track(loadTex(BASE + s + '_' + k + '_1k.webp?' + VER, k === 'col').then(t => { T[s + '_' + k] = t; }), 1)));
  if (MARBLE) track(loadTex(BASE + 'conc2_nrm_1k.webp?' + VER, false).then(t => { T.conc2_nrm = t; }), 0.3);
  track(loadTex(BASE + 'grate_opa_1k.webp?' + VER, false).then(t => { T.grate_opa = t; }), 0.3);
  /* v6h：水泥墙 → 彩色大理石云纹（流动）。v7a：噪声图 128×128 足够双线性平滑采样，首进 CPU 耗时降为 1/4 */
  const mbNz = (function () {
    const N = 128, d = new Uint8Array(N * N * 4);
    const lat = (g, seed) => { const a = new Float32Array(g * g); let x = seed; for (let i = 0; i < a.length; i++) { x = (x * 16807) % 2147483647; a[i] = x / 2147483647; } return a; };
    const oct = [[4, 0.5], [8, 0.25], [16, 0.125], [32, 0.0625]];
    const L = [0, 1, 2, 3].map(c => oct.map(([g], k) => lat(g, 1234 + c * 97 + k * 13)));
    const sm = t => t * t * (3 - 2 * t);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      for (let c = 0; c < 4; c++) {
        let v = 0;
        oct.forEach(([g, a], k) => {
          const fx = x / N * g, fy = y / N * g, ix = Math.floor(fx), iy = Math.floor(fy), tx = sm(fx - ix), ty = sm(fy - iy);
          const A = L[c][k], q = (i, j) => A[((j % g + g) % g) * g + ((i % g + g) % g)];
          v += a * ((q(ix, iy) * (1 - tx) + q(ix + 1, iy) * tx) * (1 - ty) + (q(ix, iy + 1) * (1 - tx) + q(ix + 1, iy + 1) * tx) * ty);
        });
        d[(y * N + x) * 4 + c] = Math.max(0, Math.min(255, Math.round((v / 0.9375) * 255)));
      }
    }
    const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
    return t;
  })();
  const mbTexU = {value: null}, jdTexU = {value: null};
  /* v6i：岩石墙 → 汉白玉（白底、冷灰细脉带一点淡紫，呼应彩色云纹），静态，世界坐标投影 */
  if (MARBLE) track(loadTex(BASE + 'jade_wall.webp?v6i', true).then(t => { jdTexU.value = t; }), 0.2);
  if (MARBLE) track(loadTex(BASE + (HIGH && !TOUCH ? 'marble_wall' : 'marble_wall_1k') + '.webp?v6h', true).then(t => { t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; mbTexU.value = t; }), 0.5);
  const LM = {};
  track(loadTex(BASE + (LOW ? 'lm_lo' : 'lm_hi') + '.webp?v5ae', true).then(t => {
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.anisotropy = 1; t.channel = 1; LM.tex = t;
  }), 3);
  /* v6o：最大的 scene.glb（5 MB）不再排在两个 json 后面串行等——模型、木箱和两个 json 同时开始下载；
     下载过程中按字节报进度（外层 60 s 无进展才算卡住，慢网下大模型不会被误判超时） */
  const alive = () => onProgress(Math.min(1, doneW / totalW));
  let aliveT = 0;
  const onBytes = () => { const n = performance.now(); if (n - aliveT > 500) { aliveT = n; alive(); } };
  const gltfLoader = new GLTFLoader();
  gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  let gltf;
  track(new Promise((res, rej) => gltfLoader.load(BASE + 'scene.glb?' + VER, g => { gltf = g; res(); }, onBytes, e => rej(new Error('场景加载失败')))), 8);
  /* v5n：真实木托盘贴图（Poly Haven raw_plank_wall，CC0）+ 木箱模型（Poly Haven wooden_crate_02，CC0） */
  const PROP = BASE + 'props/';
  let crateGltf = null;
  track(new Promise(res => gltfLoader.load(PROP + 'crate.glb?v5n', g => { crateGltf = g; res(); }, onBytes, () => res())), 0.6);
  ['col', 'nrm', 'arm'].forEach(k => track(loadTex(PROP + 'pallet_' + k + '.webp?v5n', k === 'col').then(t => { T['pallet_' + k] = t; }).catch(() => {}), 0.3));
  /* v5 展台：书架格子坐标 + 要清空的书籍/摆件三角形区间（离线从 scene.glb 算出） */
  const [meta, xmeta] = await Promise.all([
    fetch(BASE + 'scene_meta.json?v5i').then(r => r.json()),
    fetch(BASE + 'exhibit_meta.json?v5').then(r => r.json()).catch(() => ({cells: [], strip: {}}))
  ]);
  await Promise.all(jobs);
  await yieldMain();

  /* ---------- 画布贴图（屏幕 / 标识 / 软木板等，含中文） ---------- */
  function canvasTex(w, h, draw, srgb) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.flipY = false;
    if (srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = maxAniso;
    return t;
  }
  let seed = 4242;
  function rnd() { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }
  const F = '"Noto Sans CJK SC","PingFang SC","Microsoft YaHei",Arial,sans-serif';
  function screenTex(kind, sc) {
    sc = sc || 1;
    return canvasTex(768 * sc, 432 * sc, function (g, w, h) {
      g.scale(sc, sc); w = 768; h = 432;
      g.fillStyle = '#04121a'; g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(80,220,255,0.10)'; g.lineWidth = 1;
      for (let x = 0; x < w; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
      for (let y = 0; y < h; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
      g.strokeStyle = '#4fe3ff'; g.lineWidth = 3; g.strokeRect(14, 14, w - 28, h - 28);
      g.fillStyle = '#bff3ff'; g.textAlign = 'left';
      if (kind === 0) {
        g.font = 'bold 54px ' + F; g.fillText('来自尼比鲁', 40, 96);
        g.font = '26px ' + F; g.fillStyle = 'rgba(191,243,255,0.75)'; g.fillText('个人名片 · NIBIRU ARCHIVE', 42, 140);
        g.fillStyle = '#4fe3ff'; g.fillRect(40, 166, 300, 3);
        g.font = '30px ' + F; g.fillStyle = '#e6fbff';
        ['记录看到的东西', '做点能用的东西', '慢慢来，不着急'].forEach((t, i) => g.fillText('› ' + t, 44, 226 + i * 52));
        g.font = '22px ' + F; g.fillStyle = 'rgba(159,234,255,0.7)'; g.fillText('STATUS: ONLINE', 44, h - 40);
      } else if (kind === 1) {
        g.font = 'bold 34px ' + F; g.fillText('作品 / WORKS', 40, 80);
        for (let j = 0; j < 16; j++) { const bh = 30 + ((j * 53) % 170); g.fillStyle = 'rgba(79,227,255,0.75)'; g.fillRect(44 + j * 42, h - 60 - bh, 26, bh); }
        g.font = '24px ' + F; g.fillStyle = 'rgba(191,243,255,0.8)'; g.fillText('件作品，慢慢累积', 44, 124);
      } else if (kind === 2) {
        g.font = 'bold 34px ' + F; g.fillText('CONTACT', 40, 80);
        g.font = '26px ' + F; g.fillStyle = '#e6fbff'; g.fillText('邮箱', 44, 150);
        g.font = '28px ' + F; g.fillStyle = '#4fe3ff'; g.fillText('422537976xingjunyue', 44, 196); g.fillText('@gmail.com', 44, 236);
        g.font = '26px ' + F; g.fillStyle = '#e6fbff'; g.fillText('抖音 · 扫码关注', 44, 310);
        g.strokeStyle = '#4fe3ff'; g.lineWidth = 2; g.beginPath();
        for (let i = 0; i <= w - 80; i += 6) { const yy = 380 + Math.sin(i * 0.05) * 14 * Math.sin(i * 0.013); if (i === 0) g.moveTo(40 + i, yy); else g.lineTo(40 + i, yy); } g.stroke();
      } else if (kind === 3) {
        g.font = 'bold 30px ' + F; g.fillText('LIBRARY // FLOOR PLAN', 36, 64);
        g.strokeStyle = '#4fe3ff'; g.lineWidth = 3;
        g.strokeRect(300, 90, 240, 300); g.strokeRect(120, 190, 180, 130); g.strokeRect(540, 170, 170, 160);
        g.fillStyle = 'rgba(79,227,255,0.25)'; g.fillRect(410, 180, 20, 190); g.fillRect(320, 100, 200, 30);
        g.font = '22px ' + F; g.fillStyle = '#e6fbff';
        g.fillText('主厅', 395, 300); g.fillText('资料室', 160, 262); g.fillText('展厅', 600, 256); g.fillText('书格墙', 380, 122);
        g.fillStyle = '#ff6a3a'; g.beginPath(); g.arc(170, 290, 8, 0, Math.PI * 2); g.fill();
        g.fillStyle = 'rgba(255,106,58,0.9)'; g.font = '18px ' + F; g.fillText('YOU ARE HERE', 184, 296);
      } else {
        g.font = 'bold 40px ' + F; g.fillText('EXHIBIT', 40, 90);
        g.fillStyle = '#4fe3ff'; g.fillRect(40, 110, 200, 4);
        g.font = '26px ' + F; g.fillStyle = '#e6fbff'; g.fillText('展台终端 · 轻触查看展品', 40, 170);
        for (let i = 0; i < 6; i++) { g.fillStyle = 'rgba(79,227,255,' + (0.3 + i * 0.1) + ')'; g.fillRect(40, 210 + i * 30, 120 + ((i * 97) % 380), 14); }
      }
    });
  }
  const C = {};
  for (let i = 0; i < 5; i++) C['screen' + i] = screenTex(i);
  C.signExh = canvasTex(1024, 160, function (g, w, h) {
    g.clearRect(0, 0, w, h); g.fillStyle = '#f4f4f2'; g.textAlign = 'center';
    g.font = 'bold 92px "Arial Narrow",Arial,sans-serif'; g.fillText('EXHIBITION HALL', w / 2 - 50, 114);
    const tw = g.measureText('EXHIBITION HALL').width; const ax = w / 2 - 50 + tw / 2 + 40;
    g.strokeStyle = '#f4f4f2'; g.lineWidth = 9; g.beginPath(); g.moveTo(ax, 46); g.lineTo(ax + 38, 80); g.lineTo(ax, 114); g.stroke();
  });
  C.signArch = canvasTex(1024, 160, function (g, w, h) { g.clearRect(0, 0, w, h); g.fillStyle = '#e8ece9'; g.font = '600 76px Arial,' + F; g.textAlign = 'center'; g.fillText('ARCHIVE ROOM · 资料室', w / 2, 104); });
  C.floorText = canvasTex(1024, 256, function (g, w, h) {
    g.clearRect(0, 0, w, h); g.fillStyle = '#2fe8a0'; g.font = 'bold 120px "Arial Narrow",Arial,sans-serif'; g.textAlign = 'center';
    g.fillText('COLLECTION AREA', w / 2, 150); g.fillRect(40, 190, 944, 8);
  });
  function winText(big, lines) {
    return canvasTex(1024, 512, function (g, w, h) {
      g.clearRect(0, 0, w, h);
      g.fillStyle = 'rgba(230,236,240,0.92)'; g.font = 'bold 54px "Arial Narrow",Arial,' + F; g.fillText(big, 60, 250);
      g.font = '34px Arial,' + F; g.fillStyle = 'rgba(230,236,240,0.75)';
      lines.forEach((t, i) => g.fillText(t, 62, 304 + i * 44));
      g.strokeStyle = 'rgba(230,236,240,0.6)'; g.lineWidth = 3; g.strokeRect(60, 90, 46, 46);
      g.fillRect(60, 214, 320, 3); g.font = '24px Arial'; g.fillText('◦◦◦', w - 120, 70);
    });
  }
  C.winText0 = winText('EXHIBIT ARCHIVE · 我的空间', ['CURATED BY 来自尼比鲁', '记录看到的东西 / 做点能用的东西']);
  C.winText1 = winText('EXHIBITION // 07', ['慢慢来，不着急', 'OPEN ALL HOURS · 欢迎参观']);
  [['01', '藏书 · 记录'], ['02', '手作 · 能用'], ['03', '慢慢来']].forEach((p, i) => {
    C['board' + i] = canvasTex(512, 512, function (g, w, h) {
      g.fillStyle = '#16181b'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#e8ecef'; g.font = 'bold 120px "Arial Narrow",Arial,sans-serif'; g.fillText(p[0], 40, 170);
      g.fillStyle = '#2fe8c8'; g.fillRect(40, 200, 140, 6);
      g.font = '46px ' + F; g.fillStyle = '#e8ecef'; g.fillText(p[1], 40, 290);
      g.font = '24px Arial'; g.fillStyle = 'rgba(232,236,239,0.6)';
      ['NIBIRU ARCHIVE', 'COLLECTION SERIES', 'EXHIBIT ' + p[0] + ' / 03'].forEach((s, k) => g.fillText(s, 42, 360 + k * 36));
    });
  });
  /* 软木板贴图推迟到接近资料室时再合成（避免首进时同步绘制 2048×1024 + ctx.filter 阻塞主线程） */
  function buildCorkTex() {
    if (C.cork) return C.cork;
    C.cork = canvasTex(2048, 1024, function (g, w, h) {
      if (T.cork_col && T.cork_col.image) {
        const img = T.cork_col.image;
        for (let x = 0; x < w; x += 1024) g.drawImage(img, x, 0, 1024, 1024);
      } else {
        g.fillStyle = '#5c4632'; g.fillRect(0, 0, w, h);
      }
      g.fillStyle = 'rgba(30,22,14,0.45)'; g.fillRect(0, 0, w, h);
      g.save(); g.beginPath(); g.rect(90, 50, 1868, 924); g.clip();
      if (T.rock_col && T.rock_col.image) {
        g.filter = 'grayscale(1) contrast(1.15) brightness(0.8)';
        const rimg = T.rock_col.image;
        for (let x = 90; x < 1960; x += 700) for (let y = 50; y < 980; y += 700) g.drawImage(rimg, x, y, 700, 700);
        g.filter = 'none';
      }
      g.fillStyle = 'rgba(70,76,80,0.35)'; g.fillRect(90, 50, 1868, 924);
      g.strokeStyle = 'rgba(230,230,220,0.18)'; g.lineWidth = 2;
      for (let k = 0; k < 22; k++) { g.beginPath(); const cx = 90 + rnd() * 1868, cy = 50 + rnd() * 924, r0 = 30 + rnd() * 120; for (let a = 0; a <= 6.3; a += 0.2) { const r = r0 * (1 + 0.25 * Math.sin(a * 3 + k)); const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r * 0.7; if (a === 0) g.moveTo(px, py); else g.lineTo(px, py); } g.stroke(); }
      g.restore();
      g.strokeStyle = '#1a1a1a'; g.lineWidth = 6; g.strokeRect(90, 50, 1868, 924);
      g.strokeStyle = 'rgba(20,20,20,0.45)'; g.lineWidth = 3;
      for (let k = 0; k < 40; k++) { g.beginPath(); let x = 240 + rnd() * 1560, y = 80 + rnd() * 860; g.moveTo(x, y); for (let s = 0; s < 10; s++) { x += (rnd() - 0.5) * 140; y += (rnd() - 0.5) * 90; g.lineTo(Math.max(240, Math.min(1800, x)), Math.max(80, Math.min(940, y))); } g.stroke(); }
    });
    return C.cork;
  }
  C.blueprint = canvasTex(1024, 640, function (g, w, h) {
    g.fillStyle = '#d8dcdf'; g.fillRect(0, 0, w, h); g.strokeStyle = 'rgba(40,50,60,0.25)'; g.lineWidth = 1;
    for (let x = 0; x < w; x += 24) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); } for (let y = 0; y < h; y += 24) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    g.strokeStyle = '#2a3036'; g.lineWidth = 3;
    g.strokeRect(80, 90, 860, 380); g.strokeRect(140, 150, 300, 260); g.strokeRect(500, 150, 380, 110); g.strokeRect(500, 300, 380, 110);
    for (let i = 0; i < 12; i++) { g.beginPath(); g.moveTo(160 + i * 23, 170); g.lineTo(160 + i * 23, 390); g.stroke(); }
    g.font = 'bold 34px Arial'; g.fillStyle = '#2a3036'; g.fillText('SHELF MODULE  A-07', 80, 60);
    g.font = '22px Arial'; g.fillText('SCALE 1:20   SHEET 03/12', 80, 540); g.fillText('NIBIRU ARCHIVE · 我的空间', 620, 540);
  });
  C.hazard = canvasTex(256, 256, function (g, w, h) { g.fillStyle = '#d6a419'; g.fillRect(0, 0, w, h); g.fillStyle = '#1a1a1a'; for (let i = -4; i < 8; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64 + 32, 0); g.lineTo(i * 64 + 32 + 256, 256); g.lineTo(i * 64 + 256, 256); g.fill(); } });
  C.hazard.wrapS = C.hazard.wrapT = THREE.RepeatWrapping;
  C.stencil = canvasTex(512, 256, function (g, w, h) { g.clearRect(0, 0, w, h); g.fillStyle = 'rgba(20,20,20,0.85)'; g.font = 'bold 110px "Arial Narrow",Arial'; g.textAlign = 'center'; g.fillText('NB-07', w / 2, 140); g.font = 'bold 40px Arial'; g.fillText('THIS SIDE UP ↑', w / 2, 210); });
  C.rackLeds = canvasTex(128, 256, function (g, w, h) {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    for (let y = 8; y < h; y += 10) for (let x = 10; x < w - 10; x += 7) if (rnd() < 0.5) { g.fillStyle = rnd() < 0.85 ? '#3aa8ff' : '#9effd8'; g.fillRect(x, y, 3, 2); }
  });
  await yieldMain();

  /* ---------- 反射探针 + 烘焙光照的着色器补丁 ---------- */
  const pmrem = new THREE.PMREMGenerator(renderer);
  const _envScene = new THREE.Scene();
  _envScene.background = new THREE.Color(0x181c22);
  const _envLight = new THREE.HemisphereLight(0xdce8f8, 0x24201c, 1.4);
  _envScene.add(_envLight);
  const roomEnv = pmrem.fromScene(_envScene, 0.04).texture;   /* 轻量中性占位环境，首帧立即可用，真实探针首帧后异步替换 */
  let probeEnv = roomEnv;   /* 探针捕获后的主厅反射，给后加的展品玻璃用 */
  const PROBES = [
    {pos: new THREE.Vector3(0, 2.6, -4), min: new THREE.Vector3(-15.2, -1.0, -28.3), max: new THREE.Vector3(15.2, 10, 14.1)},
    {pos: new THREE.Vector3(-21, 1.9, -1.5), min: new THREE.Vector3(-27.4, 0, -9.1), max: new THREE.Vector3(-15.0, 4.6, 6.1)},
    {pos: new THREE.Vector3(22.5, 2.6, -4.5), min: new THREE.Vector3(15.2, 0.8, -12.1), max: new THREE.Vector3(29.2, 6.4, 3.5)}
  ];
  const U = {
    envMapB: {value: roomEnv}, envMapC: {value: roomEnv},
    pPosA: {value: PROBES[0].pos}, pMinA: {value: PROBES[0].min}, pMaxA: {value: PROBES[0].max},
    pPosB: {value: PROBES[1].pos}, pMinB: {value: PROBES[1].min}, pMaxB: {value: PROBES[1].max},
    pPosC: {value: PROBES[2].pos}, pMinC: {value: PROBES[2].min}, pMaxC: {value: PROBES[2].max},
    bakeVC: {value: meta.VMAX * Math.PI}, bakeBump: {value: 0.9}, specRef: {value: 1.0 / (Math.PI * 1.2)},
    /* v5n 角色反射（只渲染角色的平面反射，叠加在现有玻璃 / 抛光地面上） */
    rTex: {value: null}, rMat: {value: new THREE.Matrix4()}, rOn: {value: 0}, rN: {value: new THREE.Vector3(1, 0, 0)}, rP: {value: new THREE.Vector3()},
    rMin: {value: new THREE.Vector3()}, rMax: {value: new THREE.Vector3()}, rHero: {value: new THREE.Vector3()},
    rGain: {value: parseFloat((location.search.match(/[?&]librg=([0-9.]+)/) || [])[1] || '1')},
    fTex: {value: null}, fMat: {value: new THREE.Matrix4()}, fOn: {value: 0}, fY: {value: 0},
    mbTex: mbTexU, jdTex: jdTexU, mbNz: {value: mbNz}, mbT: {value: 0}
  };
  const LMAX = meta.LMAX;
  function patch(m) {
    m.onBeforeCompile = function (sh) {
      Object.assign(sh.uniforms, U);
      sh.uniforms.mbK = {value: m.userData.mbK || 1};
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vBakeW;\n#ifdef BAKE_VC\nattribute vec3 bakeCol;\nvarying vec3 vBakeCol;\n#endif')
        .replace('#include <fog_vertex>', '#include <fog_vertex>\n#ifdef USE_INSTANCING\nvBakeW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;\n#else\nvBakeW = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#endif\n#ifdef BAKE_VC\nvBakeCol = bakeCol;\n#endif');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vBakeW;
#ifdef BAKE_VC
varying vec3 vBakeCol;
uniform float bakeVC;
#endif
uniform float bakeBump; uniform float specRef;
uniform sampler2D envMapB; uniform sampler2D envMapC;
uniform vec3 pPosA, pMinA, pMaxA, pPosB, pMinB, pMaxB, pPosC, pMinC, pMaxC;
#ifdef MARBLE
uniform sampler2D mbTex, mbNz; uniform float mbT; uniform float mbK;
#endif
#ifdef JADE
uniform sampler2D jdTex; uniform float mbK;
#endif
#if defined(REFL_FLOOR) || defined(REFL_GLASS)
uniform sampler2D rTex, fTex; uniform mat4 rMat, fMat; uniform float rOn, fOn, fY, rGain; uniform vec3 rN, rP, rMin, rMax, rHero;
#endif`)
        .replace('#include <map_fragment>', `#include <map_fragment>
#ifdef MARBLE
  {
    vec3 mgN = abs(inverseTransformDirection(normalize(vNormal), viewMatrix));
    vec2 mp = mgN.x > mgN.z ? (mgN.x > mgN.y ? vBakeW.zy : vBakeW.xz) : (mgN.z > mgN.y ? vBakeW.xy : vBakeW.xz);
    mp *= 0.11;
    vec2 mw = texture2D(mbNz, mp * 0.55 + vec2(0.0, mbT * 0.0075)).rg - 0.5;
    vec2 mw2 = texture2D(mbNz, mp * 0.95 + mw * 0.9 + vec2(mbT * 0.0035, -mbT * 0.005)).ba - 0.5;
    vec2 muv = mp * vec2(0.62, 1.1) + mw2 * 0.32 + vec2(mbT * 0.0012, mbT * 0.0006);
    diffuseColor.rgb *= texture2D(mbTex, muv).rgb * mbK;
  }
#endif
#ifdef JADE
  {
    vec3 jgN = abs(inverseTransformDirection(normalize(vNormal), viewMatrix));
    vec3 jw = pow(jgN, vec3(6.0)); jw /= (jw.x + jw.y + jw.z);
    vec3 jc = texture2D(jdTex, vBakeW.zy * 0.22).rgb * jw.x + texture2D(jdTex, vBakeW.xz * 0.22).rgb * jw.y + texture2D(jdTex, vBakeW.xy * 0.22).rgb * jw.z;
    diffuseColor.rgb *= jc * mbK;
  }
#endif`)
        .replace('#include <envmap_physical_pars_fragment>', `#include <envmap_physical_pars_fragment>
#ifdef USE_ENVMAP
vec3 bpDir(vec3 v, vec3 wp, vec3 mn, vec3 mx, vec3 pp) {
  vec3 a = (mx - wp) / v; vec3 b = (mn - wp) / v; vec3 f = max(a, b);
  float d = min(min(f.x, f.y), f.z);
  return normalize(wp + v * d - pp);
}
vec3 probeRadiance(vec3 viewDir, vec3 n, float rough) {
  vec3 r = reflect(-viewDir, n);
  r = normalize(mix(r, n, rough * rough));
  r = inverseTransformDirection(r, viewMatrix);
  vec3 wp = vBakeW;
  if (wp.x < -15.25) return textureCubeUV(envMapB, bpDir(r, wp, pMinB, pMaxB, pPosB), rough).rgb * envMapIntensity;
  if (wp.x > 15.45 && wp.y > 0.7 && wp.z < 3.45) return textureCubeUV(envMapC, bpDir(r, wp, pMinC, pMaxC, pPosC), rough).rgb * envMapIntensity;
  return textureCubeUV(envMap, bpDir(r, wp, pMinA, pMaxA, pPosA), rough).rgb * envMapIntensity;
}
#endif`)
        .replace('#include <lights_fragment_maps>', `
#if defined( RE_IndirectDiffuse )
  vec3 bakeE = vec3(0.0);
  #ifdef USE_LIGHTMAP
    #ifdef JADE
      /* 汉白玉：岩石凹凸烘出来的碎块阴影太花。取周围 8 点的最亮值做参照，把暗部往上压（相对亮度开 0.3 次方） */
      bakeE = texture2D(lightMap, vLightMapUv).rgb;
      float jL = dot(bakeE, vec3(0.299, 0.587, 0.114)) + 1e-4, jM = jL;
      for (int i = 0; i < 8; i++) {
        float a = float(i) * 0.785398;
        vec2 o = vec2(cos(a), sin(a)) * (i < 4 ? 0.004 : 0.009);
        jM = max(jM, dot(texture2D(lightMap, vLightMapUv + o).rgb, vec3(0.299, 0.587, 0.114)));
      }
      bakeE *= jM * pow(jL / jM, 0.3) / jL * 0.85 * lightMapIntensity;
    #else
      bakeE = texture2D(lightMap, vLightMapUv).rgb * lightMapIntensity;
    #endif
  #endif
  #ifdef BAKE_VC
    bakeE = vBakeCol * bakeVC;
  #endif
  #if defined(USE_LIGHTMAP) || defined(BAKE_VC)
    vec3 nW = inverseTransformDirection(normal, viewMatrix);
    vec3 gW = inverseTransformDirection(normalize(vNormal), viewMatrix);
    float bf = clamp(1.0 + bakeBump * (nW.y - gW.y) + 0.35 * bakeBump * (dot(nW, normalize(vec3(0.3, 0.2, 0.6))) - dot(gW, normalize(vec3(0.3, 0.2, 0.6)))), 0.45, 1.7);
    iblIrradiance += bakeE * bf;
  #else
    #if defined( USE_ENVMAP ) && defined( STANDARD ) && defined( ENVMAP_TYPE_CUBE_UV )
      iblIrradiance += getIBLIrradiance( geometryNormal );
    #endif
  #endif
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
  float specOcc = 1.0;
  #if defined(USE_LIGHTMAP) || defined(BAKE_VC)
    specOcc = clamp(dot(bakeE, vec3(0.3, 0.59, 0.11)) * specRef, 0.12, 1.0);
  #endif
  radiance += probeRadiance( geometryViewDir, geometryNormal, material.roughness ) * specOcc;
#endif`)
        .replace('#include <opaque_fragment>', `
#ifdef REFL_FLOOR
  /* 抛光地面：菲涅尔（掠射角才明显）× 粗糙度贴图（只有光滑处清晰，粗糙处模糊变淡）× 离角色的距离衰减；角色挡住原本的环境反射 */
  if (fOn > 0.5 && abs(vBakeW.y - fY) < 0.06) {
    float fade = 1.0 - smoothstep(0.4, 2.8, length(vBakeW.xz - rHero.xz));
    float rgh = clamp(material.roughness, 0.03, 1.0);
    float gloss = 1.0 - smoothstep(0.18, 0.62, rgh);
    if (fade * gloss > 0.001) {
      vec4 pc = fMat * vec4(vBakeW, 1.0);
      vec3 nW = inverseTransformDirection(normal, viewMatrix);
      vec2 ruv = pc.xy / pc.w + nW.xz * 0.035 * rgh;
      vec4 rc = textureLod(fTex, ruv, rgh * 7.0);
      float cosT = clamp(dot(normal, geometryViewDir), 0.0, 1.0);
      float Fr = 0.04 + 0.96 * pow(1.0 - cosT, 5.0);
      float k = gloss * fade;
      outgoingLight = max(outgoingLight - reflectedLight.indirectSpecular * rc.a * k, 0.0) + rc.rgb * Fr * k * rGain;
    }
  }
#endif
#ifdef REFL_GLASS
  /* 玻璃：菲涅尔反射 + 透射按 (1 − F) 减弱 → 背后暗时倒影清楚，背后亮时被盖住 */
  if (rOn > 0.5 && abs(dot(vBakeW - rP, rN)) < 0.06 && all(greaterThan(vBakeW, rMin)) && all(lessThan(vBakeW, rMax))) {
    vec4 pc = rMat * vec4(vBakeW, 1.0);
    vec4 rc = texture2D(rTex, pc.xy / pc.w);
    float cosT = abs(dot(normal, geometryViewDir));
    float Fr = 0.1 + 0.9 * pow(1.0 - cosT, 5.0);   /* 镀膜深色玻璃 F0 ≈ 0.1 */
    float k = clamp(Fr * rGain, 0.0, 1.0);
    float a0 = diffuseColor.a;
    vec3 lo = max(outgoingLight - reflectedLight.indirectSpecular * rc.a, 0.0);
    float aN = a0 + (1.0 - a0) * k * rc.a;
    outgoingLight = (lo * a0 + rc.rgb * k) / max(aN, 1e-4);
    diffuseColor.a = aN;
  }
#endif
#include <opaque_fragment>`)
        .replace('#include <lights_fragment_end>', `
#if defined(USE_LIGHTMAP) || defined(BAKE_VC)
  reflectedLight.directDiffuse = vec3(0.0);
#endif
#include <lights_fragment_end>`);
    };
  }

  /* ---------- 材质表 ---------- */
  const N1 = (s) => new THREE.Vector2(s, -s);
  function pbr(set, p) {
    const ns = p.ns != null ? p.ns : 1; p = Object.assign({}, p); delete p.ns;
    const m = new THREE.MeshStandardMaterial(Object.assign({
      map: T[set + '_col'], normalMap: T[set + '_nrm'], roughnessMap: T[set + '_arm'], metalnessMap: T[set + '_arm'], aoMap: T[set + '_arm'],
      aoMapIntensity: 0.8, envMap: roomEnv, envMapIntensity: 1.0
    }, p));
    m.normalScale = N1(ns);
    m.userData.set = set;
    return m;
  }
  function flat(color, rough, metal, extra) { return new THREE.MeshStandardMaterial(Object.assign({color, roughness: rough, metalness: metal, envMap: roomEnv}, extra || {})); }
  function emit(color, k, map, extra) {
    const c = new THREE.Color(color).multiplyScalar(k);
    return new THREE.MeshBasicMaterial(Object.assign({color: c, map: map || null, fog: false}, extra || {}));
  }
  const MAT = {
    floor: pbr('floor', {color: 0x7c7e84, roughness: 0.48, metalness: 0, ns: 1.0}),
    floorB: pbr('floor', {color: 0x6c6e72, roughness: 0.42, metalness: 0, ns: 1.0}),
    floorDark: pbr('floor', {color: 0x3a3b3d, roughness: 0.9, metalness: 0}),
    step: pbr('floor', {color: 0x6e7074, roughness: 0.8, metalness: 0}),
    concrete: pbr('conc', {color: 0xc8c8c6, roughness: 1.0, metalness: 0, ns: 1.2}),
    concreteLight: pbr('conc2', {color: 0xe2e2e0, roughness: 1.0, metalness: 0, ns: 1.0}),
    concreteDark: pbr('conc', {color: 0x404143, roughness: 1.0, metalness: 0}),
    rock: pbr('rock', {color: 0x9a9088, roughness: 1.0, metalness: 0, ns: 1.0, aoMapIntensity: 1.0}),
    ceiling: pbr('corr', {color: 0x66686c, roughness: 0.85, metalness: 0.5, ns: 1.0}),
    metal: pbr('metal', {color: 0x8c9094, roughness: 0.9, metalness: 0.7, ns: 1.0}),
    metalDark: pbr('metal', {color: 0x4a4d52, roughness: 0.8, metalness: 0.6, ns: 0.8}),
    beam: pbr('metal', {color: 0x3a3c40, roughness: 0.75, metalness: 0.65, ns: 0.8}),
    black: pbr('metal', {color: 0x232427, roughness: 0.6, metalness: 0.4, ns: 0.4}),
    stage: pbr('metal', {color: 0x2c2e31, roughness: 0.45, metalness: 0.5, ns: 0.3}),
    white: flat(0xa9a8a5, 0.7, 0, {normalMap: T.conc2_nrm, normalScale: N1(0.15)}),
    whiteBox: flat(0xa6a5a1, 0.55, 0),
    panel: pbr('shutter', {color: 0x707276, roughness: 0.8, metalness: 0.2, ns: 0.7}),
    nosing: pbr('steel', {color: 0xc8ccd0, roughness: 0.55, metalness: 1.0, ns: 0.5}),
    steel: pbr('steel', {color: 0xb8bcc0, roughness: 0.5, metalness: 1.0, ns: 0.5}),
    grate: pbr('grate', {color: 0x9a9ea4, roughness: 0.75, metalness: 0.9, alphaMap: T.grate_opa, alphaTest: 0.5, side: THREE.DoubleSide}),
    wood: pbr('wood', {color: 0xd8c8b0, roughness: 0.9, metalness: 0, ns: 0.8}),
    yellow: flat(0xd89c1c, 0.5, 0.2, {normalMap: T.metal_nrm, normalScale: N1(0.5), roughnessMap: T.metal_arm}),
    hazard: flat(0xffffff, 0.6, 0.1, {map: C.hazard}),
    red: flat(0x9a1c18, 0.45, 0.1),
    rubber: flat(0x161616, 0.9, 0),
    cable: flat(0x1c1c1e, 0.55, 0),
    book: flat(0xd6d6d6, 0.78, 0),
    cork: flat(0x4c3c2c, 0.9, 0),
    peg: flat(0x55585c, 0.6, 0.4),
    blueprint: flat(0xffffff, 0.8, 0, {map: C.blueprint}),
    cutmat: flat(0x0f3a36, 0.7, 0),
    board0: flat(0xffffff, 0.5, 0, {map: C.board0}), board1: flat(0xffffff, 0.5, 0, {map: C.board1}), board2: flat(0xffffff, 0.5, 0, {map: C.board2}),
    /* 自发光 */
    lamp: emit(0xf2f6ff, 5.0), lampSoft: emit(0xeef4ff, 2.4), skylight: emit(0xe8eef8, 2.2),
    teal: emit(0x19e0c8, 2.4), green: emit(0x2fe8a0, 1.6), orange: emit(0xff7a1a, 4), warmLamp: emit(0xffc27a, 4),
    rackLeds: emit(0xffffff, 2.0, C.rackLeds),
    screen0: emit(0xffffff, 1.5, C.screen0), screen1: emit(0xffffff, 1.5, C.screen1), screen2: emit(0xffffff, 1.5, C.screen2), screen3: emit(0xffffff, 1.4, C.screen3), screen4: emit(0xffffff, 1.6, C.screen4),
    /* 玻璃（反射来自探针） */
    glass: flat(0x0e1418, 0.04, 0.0, {transparent: true, opacity: 0.18, depthWrite: false, envMapIntensity: 1.6}),
    glassDark: flat(0x05070a, 0.06, 0.2, {transparent: true, opacity: 0.78, envMapIntensity: 1.4}),
    glassTeal: flat(0x0a2a2c, 0.05, 0.0, {transparent: true, opacity: 0.5, depthWrite: false, emissive: 0x0b5f58, emissiveIntensity: 0.12, envMapIntensity: 1.6}),
    /* 贴花 */
    signExh: emit(0xffffff, 1.3, C.signExh, {transparent: true, depthWrite: false}),
    signArch: emit(0xffffff, 1.0, C.signArch, {transparent: true, depthWrite: false}),
    floorText: emit(0x2fe8a0, 1.4, C.floorText, {transparent: true, depthWrite: false, alphaMap: C.floorText}),
    winText0: emit(0xffffff, 0.95, C.winText0, {transparent: true, depthWrite: false}),
    winText1: emit(0xffffff, 0.95, C.winText1, {transparent: true, depthWrite: false}),
    stencil: new THREE.MeshBasicMaterial({map: C.stencil, transparent: true, depthWrite: false, color: 0x444444})
  };
  const REFL = !LOW && !/[?&]librefl=0/.test(location.search);
  if (REFL) {
    ['floor', 'floorB'].forEach(k => { MAT[k].defines = Object.assign({}, MAT[k].defines, {REFL_FLOOR: ''}); });
    ['glass', 'glassDark'].forEach(k => { MAT[k].defines = Object.assign({}, MAT[k].defines, {REFL_GLASS: ''}); });
  }
  if (MARBLE) {
    /* 水泥三种：去掉水泥的贴图（含接缝法线），底色交给 marbleCol；深色那种整体压暗。略带光泽，但不做玻璃 */
    [['concrete', 0.42], ['concreteLight', 0.46], ['concreteDark', 0.2]].forEach(([k, kk]) => {
      const m = MAT[k];
      m.map = m.normalMap = m.roughnessMap = m.metalnessMap = m.aoMap = null;
      m.color.setRGB(1, 1, 1); m.roughness = 0.5; m.metalness = 0; m.envMapIntensity = 0.8;
      m.defines = Object.assign({}, m.defines, {MARBLE: ''});
      m.userData.set = null; m.userData.mbK = kk;
    });
    { const m = MAT.rock;
      m.map = m.normalMap = m.roughnessMap = m.metalnessMap = m.aoMap = null;
      m.color.setRGB(1, 1, 1); m.roughness = 0.38; m.metalness = 0; m.envMapIntensity = 0.9;
      m.defines = Object.assign({}, m.defines, {JADE: ''});
      m.userData.set = null; m.userData.mbK = 0.62; }
  }
  Object.values(MAT).forEach(m => { if (m.isMeshStandardMaterial) patch(m); });

  /* ---------- 装配 GLB：按图元材质名换材质，挂光照图 / 顶点色 ---------- */
  const variants = new Map();
  const bakedMats = [];
  function variant(name, group) {
    const key = name + '|' + group;
    if (variants.has(key)) return variants.get(key);
    const base = MAT[name] || MAT.black;
    let m = base;
    if (base.isMeshStandardMaterial && (group === 'LM' || group === 'VC')) {
      m = base.clone(); patch(m);
      m.defines = Object.assign({}, m.defines);
      if (base.defines && base.defines.MARBLE !== undefined) m.defines.MARBLE = '';
      if (base.defines && base.defines.JADE !== undefined) m.defines.JADE = '';   /* MeshStandardMaterial.copy 会把 defines 重置 */
      if (group === 'LM') { m.lightMap = LM.tex; m.lightMapIntensity = LMAX * Math.PI; }
      else m.defines.BAKE_VC = '';
      m.customProgramCacheKey = () => 'bake_' + group + (m.defines.REFL_FLOOR !== undefined ? '_rf' : '') + (m.defines.MARBLE !== undefined ? '_mb' : '') + (m.defines.JADE !== undefined ? '_jd' : '');
      m.userData.mbK = base.userData.mbK;
      m.userData.set = base.userData.set;
      m.userData.matName = name;
      bakedMats.push(m);
    }
    variants.set(key, m);
    return m;
  }
  const root = gltf.scene;
  const statics = [];
  /* v5n：按「组|材质」去掉的三角形区间（三角形序号, 个数），离线从 scene.glb 连通分量算出
     LM|concreteDark：展厅入口两侧 x=16.8 的两块独立深色水泥板（z −11.2…−6.6 / −1.4…2.8，高 3 m，无碰撞可穿过）
     VC|wood：六组方块木箱 / 托盘（资料室角落、主厅两处木箱堆、后平台、楼梯旁、展厅），换成下面的真实托盘 + 木箱模型 */
  const REMOVE = {
    'LM|concreteDark': [[12, 12], [24, 12]],
    'VC|wood': [[4888, 684], [672, 988], [2376, 560], [6600, 652], [1660, 716], [5760, 652]]
  };
  /* v5ah：主厅北墙（z≈14）左侧那块平面图小屏 + 黑框拿掉，换成下面放大的大屏 */
  const WSCR_CUT = new THREE.Box3(new THREE.Vector3(-8.15, 2.0, 13.9), new THREE.Vector3(-4.85, 4.0, 14.035));
  /* v6：拆掉资料室靠后墙（显示屏前）那根天花工字钢梁，z = −7.5 */
  const BEAM_CUT = new THREE.Box3(new THREE.Vector3(-27.3, 4.1, -7.7), new THREE.Vector3(-14.7, 4.8, -7.3));
  const DESK_CUT = new THREE.Box3(new THREE.Vector3(-25.05, 0.03, -8.995), new THREE.Vector3(-16.8, 3.75, -7.95));
  root.traverse(o => {
    if (!o.isMesh) return;
    let p = o.parent, group = o.name;
    while (p && p !== root) { group = p.name || group; p = p.parent; }
    group = (o.name.match(/^(LM|VC|EMIT|GLASS|DECAL)/) || [null, group])[1] || group;
    const g = o.geometry;
    const cut = xmeta.strip && xmeta.strip[o.name];
    const cut2 = REMOVE[group + '|' + ((o.material && o.material.name) || '')];
    if ((cut || cut2) && g.index) {   /* 清空书架：去掉书籍和摆件的三角形；v5n：去掉展厅两块穿模水泥板 + 换掉方块木箱 / 托盘 */
      const src = g.index.array, drop = new Uint8Array(src.length / 3);
      if (cut) cut.forEach(r => { for (let t = r[0] / 3, e = t + r[1]; t < e; t++) drop[t] = 1; });
      if (cut2) cut2.forEach(r => { for (let t = r[0], e = t + r[1]; t < e && t < drop.length; t++) drop[t] = 1; });
      const keep = [];
      for (let t = 0; t < drop.length; t++) if (!drop[t]) keep.push(src[t * 3], src[t * 3 + 1], src[t * 3 + 2]);
      if (keep.length) g.setIndex(keep); else o.visible = false;
    }
    /* v5aa：资料室后墙前的长桌、桌上四块屏幕 + 平面图、桌腿灯带全部拿掉（墙改成显示屏），按世界坐标盒子裁三角形 */
    if (g.index && g.attributes.position) {
      o.updateWorldMatrix(true, false);
      if (!g.boundingBox) g.computeBoundingBox();
      const wb = g.boundingBox.clone().applyMatrix4(o.matrixWorld);
      const mnm = (o.material && o.material.name) || '';
      const wcut = (mnm === 'black' || mnm === 'screen3') && wb.intersectsBox(WSCR_CUT);
      const bcut = mnm === 'beam' && wb.intersectsBox(BEAM_CUT);
      if (wb.intersectsBox(DESK_CUT) || wcut || bcut) {
        const src = g.index.array, pa = g.attributes.position, keep = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
        let dropped = 0;
        for (let t = 0; t < src.length; t += 3) {
          a.fromBufferAttribute(pa, src[t]).applyMatrix4(o.matrixWorld); b.fromBufferAttribute(pa, src[t + 1]).applyMatrix4(o.matrixWorld); c.fromBufferAttribute(pa, src[t + 2]).applyMatrix4(o.matrixWorld);
          a.add(b).add(c).multiplyScalar(1 / 3);
          if (DESK_CUT.containsPoint(a) || (wcut && WSCR_CUT.containsPoint(a)) || (bcut && BEAM_CUT.containsPoint(a))) { dropped++; continue; }
          keep.push(src[t], src[t + 1], src[t + 2]);
        }
        if (dropped) { if (keep.length) { g.setIndex(keep); g.boundingBox = null; g.boundingSphere = null; } else o.visible = false; }
      }
    }
    if (group === 'VC' && g.getAttribute('color')) { g.setAttribute('bakeCol', g.getAttribute('color')); g.deleteAttribute('color'); }
    const mname = (o.material && o.material.name) || 'black';
    o.material = variant(mname, group);
    if (group === 'GLASS' || group === 'DECAL') o.renderOrder = 2;
    o.matrixAutoUpdate = false; o.updateMatrix();
    statics.push(o);
  });
  root.updateMatrixWorld(true);
  /* v5ah：北墙大屏（16:9，6.8 m × 3.825 m，墙左段居中，避开中间的门和左边的木箱），以后放视频用 */
  const bigScreen = (function () {
    const W = 6.8, H = 3.825, CX = -8.2, CY = 2.7625, ZF = 13.94, B = 0.09;
    const grp = new THREE.Group();
    const bez = new THREE.Mesh(new THREE.BoxGeometry(W + B * 2, H + B * 2, 0.06), flat(0x101113, 0.45, 0.35));
    bez.position.set(CX, CY, ZF + 0.03); grp.add(bez);
    const tex = null;   /* v5ai：用户要求去掉平面图内容，默认黑屏，等接视频 */
    const mat = emit(0x07080a, 1.0, null);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mat);
    scr.position.set(CX, CY, ZF - 0.004); scr.rotation.y = Math.PI; grp.add(scr);
    grp.traverse(o => { o.matrixAutoUpdate = false; o.updateMatrix(); });
    scene.add(grp); grp.updateMatrixWorld(true);
    return {group: grp, screen: scr, material: mat, defaultMap: tex, size: [W, H], center: [CX, CY, ZF]};
  })();
  /* ---------- v6p：北墙大屏（v5ah 留给视频的那块黑屏）循环播放用户视频 ----------
     原片是 720×1280 竖屏、画面本身是中间一条 16:9（上下纯黑边，各帧最亮 6/255）→ 转码时裁掉纯黑边成 720×404（H.264 High + AAC，faststart；VP9+Opus 备用）。
     贴图按视频实际宽高比在屏幕里 contain 居中（不拉伸，余下部分露出原屏幕的黑），单独一块平面贴在屏幕前 2 mm，只朝 −z（正面）。
     进空间 2.5 s 后才建 <video> 拉文件；离开空间 / 切后台暂停，回来续播；默认静音（自动播放策略），声音开关由 lib3d.js 调。
     纹理只在新视频帧到达时更新：requestVideoFrameCallback 里标脏（仅屏幕在视野里时），主循环按视频 24 帧补画，不常驻 60 帧。 */
  const screenVideo = (function () {
    const [SW, SH] = bigScreen.size, [CX, CY, ZF] = bigScreen.center;
    const K = 1.0;   /* 亮度：与原片一致（ACES 0.85 曝光下白 ≈ 0.89，不过曝） */
    const mat = new THREE.MeshBasicMaterial({color: new THREE.Color(0xffffff).multiplyScalar(K), fog: false});
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    mesh.position.set(CX, CY, ZF - 0.006); mesh.rotation.y = Math.PI;   /* 正面朝 −z（展品墙那一侧），背面剔除，不从墙后穿出 */
    function fit(aw, ah) {   /* contain：按视频宽高比放进 SW×SH */
      const a = aw / ah; let w = SW, h = SW / a; if (h > SH) { h = SH; w = SH * a; }
      mesh.scale.set(w, h, 1); mesh.updateMatrix(); mesh.updateMatrixWorld(true);
    }
    fit(720, 404);
    mesh.matrixAutoUpdate = false; mesh.visible = false; mesh.renderOrder = 1;
    scene.add(mesh); mesh.updateMatrixWorld(true);
    const box = new THREE.Box3(new THREE.Vector3(CX - SW / 2, CY - SH / 2, ZF - 0.01), new THREE.Vector3(CX + SW / 2, CY + SH / 2, ZF));
    const SRC = [['../video/screen.mp4?v6p', 'video/mp4; codecs="avc1.640028, mp4a.40.2"'], ['../video/screen.webm?v6p', 'video/webm; codecs="vp9, opus"']];
    let outAt = 0, idlePaused = false;
    let vid = null, tex = null, active = false, wantSound = false, inView = false, timer = 0, frames = 0, lastT = -1, rvfc = false, onState = null, err = '';
    const _f = new THREE.Frustum(), _m = new THREE.Matrix4();
    function state() { if (onState) onState(!!vid && !vid.muted); }
    function frame() { frames++; if (inView && tex) markDirty(); if (vid && vid.requestVideoFrameCallback) vid.requestVideoFrameCallback(frame); }
    function tryPlay() {
      if (!vid || !active) return Promise.resolve();
      const p = vid.play();
      if (!p || !p.catch) return Promise.resolve();
      return p.catch(e => {
        if (!vid.muted && e && e.name === 'NotAllowedError') { vid.muted = true; state(); return vid.play().catch(() => {}); }   /* 没有用户手势不让带声音播：先静音播，按钮显示为关 */
      });
    }
    function create() {
      if (vid) return;
      vid = document.createElement('video');
      vid.muted = true; vid.defaultMuted = true; vid.loop = true; vid.playsInline = true; vid.preload = 'auto';
      vid.setAttribute('playsinline', ''); vid.setAttribute('webkit-playsinline', ''); vid.setAttribute('muted', '');
      let src = SRC[0][0];
      for (const s of SRC) { if (vid.canPlayType(s[1])) { src = s[0]; break; } }
      vid.src = new URL(src, BASE).href;
      vid.addEventListener('loadedmetadata', () => { if (vid.videoWidth && vid.videoHeight) fit(vid.videoWidth, vid.videoHeight); });
      vid.addEventListener('loadeddata', () => {
        if (tex) return;
        tex = new THREE.VideoTexture(vid);
        tex.colorSpace = THREE.SRGBColorSpace; tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter;
        mat.map = tex; mat.needsUpdate = true; mesh.visible = true; markDirty();
      });
      vid.addEventListener('error', () => { err = '视频加载失败'; console.warn('大屏视频加载失败：' + vid.currentSrc); });
      if (vid.requestVideoFrameCallback) { rvfc = true; vid.requestVideoFrameCallback(frame); }
      vid.muted = !wantSound;
      tryPlay().then(state); state();
    }
    function tick() {
      camera.updateMatrixWorld(); _m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); _f.setFromProjectionMatrix(_m);
      inView = _f.intersectsBox(box);
      if (!vid) {
        /* v7a：大屏背对出生点，首次进入视野或走近时才创建 <video> 下载视频，避免首进抢占带宽 */
        if (active && sceneActive && inView) create();
        return;
      }
      inView = mesh.visible && inView;
      /* v6s 省电：静音且大屏不在视野里超过 1.5 秒 → 暂停解码；回到视野立刻续播（循环片，看不出断点）。开着声音时照常一直播 */
      const now = performance.now();
      if (inView) outAt = 0; else if (!outAt) outAt = now;
      if (active && vid.muted) {
        if (!inView && outAt && now - outAt > 1500 && !vid.paused) { vid.pause(); idlePaused = true; }
        else if (inView && idlePaused) { idlePaused = false; tryPlay(); }
      } else if (idlePaused && active) { idlePaused = false; tryPlay(); }
      if (!rvfc && tex && !vid.paused && vid.currentTime !== lastT) { lastT = vid.currentTime; frames++; if (inView) markDirty(); }   /* 不支持 rVFC：按主循环帧检查 */
    }
    return {
      mesh, tick,
      setActive(on) {   /* 进空间 / 回到前台 = true；离开空间 / 切后台 = false */
        on = !!on; if (on === active) return; active = on;
        if (on) {
          if (vid) tryPlay().then(state);
        } else { clearTimeout(timer); if (vid) vid.pause(); }
      },
      setSound(on) {   /* 在用户手势里调用：开声音 = unmute 并 play */
        wantSound = !!on;
        if (!vid) { state(); return; }
        vid.muted = !wantSound;
        if (active) tryPlay().then(state);
        state();
      },
      onState(f) { onState = f; },
      dbg: {
        get video() { return vid; },
        state() { return {loaded: !!tex, visible: mesh.visible, active, inView, muted: vid ? vid.muted : null, paused: vid ? vid.paused : null, t: vid ? vid.currentTime : 0, frames, src: vid ? vid.currentSrc : '', rvfc, err, scale: [mesh.scale.x, mesh.scale.y]}; },
        create
      }
    };
  })();
  /* ---------- v6n：动态壁纸墙从展厅尽头石墙（v6m，x≈28.66）挪到展厅里那面灰色竖纹楞板墙（LM0_5，z=3.40 平面，朝 −z） ----------
     全墙覆盖：x 15.58（左端立柱 LM0_19 后面）→ 29.68（右端插进石墙 LM0_15 里，石墙在这个平面上 x≈29.5…29.65），
     y 0.79（地面 0.80 以下一点）→ 6.41（天花板 6.40 以上一点），贴在 z=3.38（墙前 2 cm，不 z-fighting）。
     贴图按这块 14.10 × 5.62 m（≈2.51:1）的比例从原图 cover 裁切重新导出（3072×1224，不拉伸），每张单独设了裁切中心。
     两张贴图在一个 ShaderMaterial 里混合：斜向霓虹光带扫过 + 光带附近的故障切片 / 像素块溶解 / RGB 分离 / 扫描线。
     只常驻「当前 + 下一张」两张贴图；停留时不额外重画，转场期间（且壁纸在视野里）让主循环保持全帧率；页面隐藏时 render 不跑，计时自然暂停。 */
  const wallpaper = (function () {
    const N = 5, X0 = 15.58, X1 = 29.68, Y0 = 0.79, Y1 = 6.41, W = X1 - X0, H = Y1 - Y0, CX = (X0 + X1) / 2, CY = (Y0 + Y1) / 2, CZ = 3.38;
    const DWELL = 7.0, TR = 1.3;
    const urls = []; for (let i = 1; i <= N; i++) urls.push(new URL('../wallpaper/wp' + i + '.webp?v6n', BASE).href);
    const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); blank.needsUpdate = true;
    const U2 = {tA: {value: blank}, tB: {value: blank}, uP: {value: 0}, uT: {value: 0}, uK: {value: 0.74}, uSeed: {value: 0}};
    const mat = new THREE.ShaderMaterial({
      uniforms: U2, fog: false, depthWrite: true,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform sampler2D tA, tB; uniform float uP, uT, uK, uSeed; varying vec2 vUv;
        float hs(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)) + uSeed) * 43758.5453); }
        vec3 tap(sampler2D t, vec2 uv, vec2 gx, vec2 gy, float s){
          if (s < 1e-5) return textureGrad(t, uv, gx, gy).rgb;
          return vec3(textureGrad(t, uv + vec2(s, 0.0), gx, gy).r, textureGrad(t, uv, gx, gy).g, textureGrad(t, uv - vec2(s, 0.0), gx, gy).b);
        }
        void main(){
          vec2 uv = vUv, gx = dFdx(vUv), gy = dFdy(vUv);
          vec3 col;
          if (uP <= 0.0) col = textureGrad(tA, uv, gx, gy).rgb;
          else {
            float k = uv.x + (uv.y - 0.5) * 0.156;             /* 斜向坐标：光带略带倾角（v6n：墙更宽，系数按宽高比缩小，世界里的倾角与 v6m 相同） */
            float f = mix(-0.25, 1.36, uP);                     /* 光带前沿 */
            float dd = k - f;
            float zone = exp(-dd * dd / 0.010);                 /* 故障区（光带两侧） */
            float tt = floor(uT * 24.0);
            float row = floor(uv.y * 42.0);
            float rr = hs(vec2(row, tt));
            float sl = step(0.5, rr) * (rr - 0.5) * 0.18 * zone * sign(hs(vec2(row + 7.0, tt)) - 0.5);
            vec2 u2 = vec2(uv.x + sl, uv.y);
            vec2 cell = floor(uv * vec2(90.0, 36.0));   /* v6n：格子按墙的宽高比加列，像素块仍接近正方形 */
            float nb = hs(cell);
            if (nb * zone > 0.45) u2 = (floor(u2 * vec2(90.0, 36.0)) + 0.5) / vec2(90.0, 36.0);   /* 光带边上的像素块 */
            float m = step(k + (nb - 0.5) * 0.18 * zone, f);   /* 前沿后面 = 新图；前沿是一圈像素块溶解的锯齿 */
            float s = 0.014 * zone;
            col = mix(tap(tA, u2, gx, gy, s), tap(tB, u2, gx, gy, s), m);
            col *= 1.0 - 0.38 * zone * (0.5 + 0.5 * sin(uv.y * 1150.0 - uT * 40.0));
            vec3 neon = mix(vec3(0.55, 0.16, 1.0), vec3(0.12, 0.72, 1.0), clamp(uv.y * 1.15 - 0.05, 0.0, 1.0));
            col += neon * (exp(-dd * dd / 0.0025) * 0.55 + exp(-dd * dd / 0.00006) * 1.6);
            col += neon * 0.05 * sin(3.14159 * uP);
          }
          vec2 e = min(uv, 1.0 - uv) * vec2(22.6, 9.0);   /* v6n：边缘压暗带在两个方向上宽度一致 */
          col *= uK * mix(0.8, 1.0, smoothstep(0.0, 0.3, min(e.x, e.y)));
          gl_FragColor = vec4(col, 1.0);
        }`
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mat);
    mesh.position.set(CX, CY, CZ); mesh.rotation.y = Math.PI;   /* 正面朝 −z（朝展厅里），从展厅看左右不镜像 */
    mesh.matrixAutoUpdate = false; mesh.updateMatrix(); mesh.visible = false; mesh.frustumCulled = true;
    scene.add(mesh); mesh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(mesh);
    let cur = 0, texA = null, texB = null, loadingB = false, started = false, tDwell = 0, tTr = -1, hold = false, inView = false, alive = true;
    function load(i) {
      return new Promise((res, rej) => texLoader.load(urls[i], t => {
        t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
        t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = maxAniso;
        try { renderer.initTexture(t); } catch (e) {}   /* 停留期间就传进显存，转场开始那帧不卡 */
        res(t);
      }, undefined, () => rej(new Error('壁纸加载失败：' + urls[i]))));
    }
    function loadNext() {
      if (loadingB || texB || !alive || !sceneActive) return;
      loadingB = true;
      load((cur + 1) % N).then(t => { loadingB = false; if (!alive) { t.dispose(); return; } texB = t; U2.tB.value = t; }).catch(e => { loadingB = false; console.warn(e.message); });
    }
    function startLoad() {
      if (started || !alive) return;
      started = true;
      load(0).then(t => { if (!alive) { t.dispose(); return; } texA = t; U2.tA.value = t; mesh.visible = true; markDirty(); loadNext(); }).catch(e => { started = false; console.warn(e.message); });
    }
    function finish() {
      if (texA) texA.dispose();
      texA = texB; texB = null; U2.tA.value = texA; U2.tB.value = blank; U2.uP.value = 0;
      cur = (cur + 1) % N; tTr = -1; tDwell = 0;
      loadNext();
    }
    const _f = new THREE.Frustum(), _m = new THREE.Matrix4();
    function tick(dt) {
      if (!started) {
        if (sceneActive && camera.position.x > 9) startLoad();
        return;
      }
      if (!texA) return;
      camera.updateMatrixWorld(); _m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); _f.setFromProjectionMatrix(_m);
      inView = _f.intersectsBox(box);
      if (hold) return;
      if (tTr < 0) {
        tDwell += dt;
        if (tDwell >= DWELL && texB) {
          if (!inView) { finish(); return; }   /* 不在视野里：直接换，不跑转场、不提帧率 */
          tTr = 0; U2.uSeed.value = Math.random() * 100; markDirty();
        }
      }
      if (tTr >= 0) {
        tTr += dt; U2.uT.value += dt;
        const x = Math.min(1, tTr / TR);
        U2.uP.value = x * x * (3 - 2 * x) * 0.9 + x * 0.1;
        if (x >= 1) finish();
      }
    }
    return {
      mesh, tick,
      busy() { return tTr >= 0 && inView && !hold; },
      dbg: {
        state() { return {cur, loaded: !!texA, next: !!texB, tTr, tDwell, inView, p: U2.uP.value, visible: mesh.visible}; },
        hold(b) { hold = !!b; },
        setP(p, t) { if (!texB) return false; tTr = 0.0001; U2.uP.value = p; U2.uT.value = t || 0.5; return true; },
        skip() { if (texB) finish(); return cur; },
        due() { tDwell = DWELL; },
        tick
      },
      dispose() { alive = false; if (texA) texA.dispose(); if (texB) texB.dispose(); }
    };
  })();
  /* v5r：地面上的镂空金属格栅（台阶边缘的排水沟）镂空图案远看会闪 → 换成和正常地面一样的石材，
     抬到地面高度、按地面的 UV 比例重新铺贴图，衔接成一整片；高处的格栅平台（VC 组）不动 */
  {
    const grates = [], floors = [];
    root.traverse(o => {
      if (!o.isMesh) return;
      if (o.material === variant('grate', 'LM')) grates.push(o);
      else if (o.material === variant('floor', 'LM')) floors.push(o);
    });
    /* 从地面网格拟合 uv = a·x + b·z + c（世界坐标），让新石材纹理密度和地面一致 */
    const v = new THREE.Vector3();
    const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], bu = [0, 0, 0], bv = [0, 0, 0];
    floors.forEach(o => {
      const p = o.geometry.attributes.position, uv = o.geometry.attributes.uv; if (!uv) return;
      const step = Math.max(1, Math.floor(p.count / 4000));
      for (let i = 0; i < p.count; i += step) {
        v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
        const r = [v.x, v.z, 1], U = uv.getX(i), V = uv.getY(i);
        for (let a = 0; a < 3; a++) { bu[a] += r[a] * U; bv[a] += r[a] * V; for (let b = 0; b < 3; b++) A[a][b] += r[a] * r[b]; }
      }
    });
    const solve = (M, y) => {
      const m = M.map((r, i) => r.concat([y[i]]));
      for (let c = 0; c < 3; c++) {
        let piv = c; for (let r = c + 1; r < 3; r++) if (Math.abs(m[r][c]) > Math.abs(m[piv][c])) piv = r;
        [m[c], m[piv]] = [m[piv], m[c]]; if (Math.abs(m[c][c]) < 1e-9) return null;
        for (let r = 0; r < 3; r++) if (r !== c) { const f = m[r][c] / m[c][c]; for (let k = c; k < 4; k++) m[r][k] -= f * m[c][k]; }
      }
      return [m[0][3] / m[0][0], m[1][3] / m[1][1], m[2][3] / m[2][2]];
    };
    let cu = solve(A, bu), cv = solve(A, bv);
    if (!cu || !cv) { cu = [0.25, 0, 0]; cv = [0, 0.25, 0]; }
    const inv = new THREE.Matrix4();
    grates.forEach(o => {
      const g = o.geometry.clone();   /* 量化属性 → 转成浮点再改 */
      const p = g.attributes.position, n = p.count;
      const pos = new Float32Array(n * 3), uv = new Float32Array(n * 2);
      inv.copy(o.matrixWorld).invert();
      for (let i = 0; i < n; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
        if (v.y > -0.1 && v.y < 0.05) v.y = 0;   /* 下沉的格栅面抬平到地面 */
        uv[i * 2] = cu[0] * v.x + cu[1] * v.z + cu[2]; uv[i * 2 + 1] = cv[0] * v.x + cv[1] * v.z + cv[2];
        v.applyMatrix4(inv); pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z;
      }
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.computeVertexNormals(); g.computeBoundingBox(); g.computeBoundingSphere();
      o.geometry = g;
      o.material = variant('floor', 'LM');
    });
    window.__libGrateSwap = grates.map(o => { const b = new THREE.Box3().setFromObject(o); return [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z].map(x => +x.toFixed(2)); });
  }
  /* v5t：洞洞板（灰色那块，材质 peg，z = 5.91，x −24…−18，y 0.8…3.6）上的小挂件（工牌 / 挂钩 / 横条）和三只木盒去掉：
     按世界坐标把板前面薄薄一层（z 5.5…5.895）里的三角形剔掉；板本身、黑色边框（z ≥ 5.92）和后面的墙都不动 */
  {
    const cut = new THREE.Box3(new THREE.Vector3(-24.1, 0.75, 5.5), new THREE.Vector3(-17.9, 3.75, 5.895));
    const bb = new THREE.Box3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    let removed = 0;
    root.traverse(o => {
      if (!o.isMesh || !o.geometry.index) return;
      const g = o.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      bb.copy(g.boundingBox).applyMatrix4(o.matrixWorld);
      if (!bb.intersectsBox(cut)) return;
      const p = g.attributes.position, src = g.index.array, keep = [];
      let n = 0;
      for (let t = 0; t < src.length; t += 3) {
        a.fromBufferAttribute(p, src[t]).add(b.fromBufferAttribute(p, src[t + 1])).add(c.fromBufferAttribute(p, src[t + 2])).multiplyScalar(1 / 3).applyMatrix4(o.matrixWorld);
        if (cut.containsPoint(a)) { n++; continue; }
        keep.push(src[t], src[t + 1], src[t + 2]);
      }
      if (n) { removed += n; if (keep.length) g.setIndex(keep); else o.visible = false; }
    });
    window.__libPegCut = removed;
  }
  scene.add(root);
  await yieldMain();

  /* ---------- v5n 木托盘 + 木箱：替换原来的方块木箱（真实板条 / 缝隙 / 倒角 + 扫描木纹 PBR，CC0） ---------- */
  {
    const RBG = RoundedBoxGeometry;
    let sd = 911;
    const rr = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
    const TEXW = 1.87, ROWS = 19;   /* raw_plank_wall：1.87 m 见方，约 19 条板 */
    function palletGeo() {
      const parts = [];
      function board(w, h, d, x, y, z, ax) {
        const g = new RBG(w, h, d, 1, Math.min(0.005, h * 0.3, w * 0.3, d * 0.3));
        const pos = g.attributes.position, uv = g.attributes.uv, n = pos.count;
        const row = Math.floor(rr() * ROWS), u0 = rr(), tint = 0.8 + rr() * 0.32, warm = 0.96 + rr() * 0.08;
        const Lx = ax === 'x' ? w : (ax === 'z' ? d : h), across = ax === 'x' ? d + h : (ax === 'z' ? w + h : w + d);
        const col = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
          const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
          const a = ax === 'x' ? px : (ax === 'z' ? pz : py);
          const b = ax === 'x' ? pz + py : (ax === 'z' ? px + py : px + pz);
          uv.setXY(i, u0 + (a + Lx / 2) / TEXW, (row + 0.12 + 0.76 * (b / across + 0.5)) / ROWS);
          col[i * 3] = tint * warm; col[i * 3 + 1] = tint; col[i * 3 + 2] = tint / warm;
        }
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        g.translate(x, y, z); parts.push(g);
      }
      const L = 1.2, W = 1.0, t = 0.022, bh = 0.078, rows = [-0.4275, 0, 0.4275], cols = [-0.5275, 0, 0.5275];
      rows.forEach(z => board(L, t, 0.145, 0, t / 2, z, 'x'));                                   /* 底板 */
      cols.forEach(x => rows.forEach(z => board(0.145, bh, 0.145, x, t + bh / 2, z, 'y')));     /* 9 个墩 */
      cols.forEach(x => board(0.145, t, W, x, t + bh + t / 2, 0, 'z'));                          /* 横梁板 */
      [-0.4275, -0.285, -0.1425, 0, 0.1425, 0.285, 0.4275].forEach((z, i) => board(L, t, [0.145, 0.1, 0.1, 0.145, 0.1, 0.1, 0.145][i], 0, t * 2 + bh + t / 2, z, 'x'));   /* 面板 */
      return mergeGeometries(parts);
    }
    const PALLET_H = 0.144, CS = 0.94, CRATE_H = 0.465 * CS;
    /* 位置取自被去掉的原木箱（离线连通分量求中心 / 朝向）；obs = 对应碰撞盒，顶高同步改成新模型的高度 */
    const PROPS = [
      /* v5ae：资料室角落那组（-25.9, -7.9）挡显示屏，拿掉；碰撞盒在下面作废，光照图阴影已补 */
      {x: -12.6, z: 11.585, y: 0, yaw: 0.099, pallet: 1, crates: 1, top: 1, obs: 23},    /* 主厅西北 */
      {x: -12.17, z: -11.2, y: 0, yaw: 0, pallet: 0, crates: 1, top: 1, obs: 25},        /* 主厅中央台西侧 */
      {x: 11.3, z: -25.9, y: 0.8, yaw: -0.202, pallet: 1, crates: 0, obs: 47},           /* 后平台 */
      {x: 12.395, z: 11.8, y: 0, yaw: -0.02, pallet: 1, crates: 1, top: 0, obs: 24},     /* 楼梯旁 */
      {x: 17, z: 2.3, y: 0.8, yaw: 0, pallet: 1, crates: 0, obs: 44}                     /* 展厅入口 */
    ];
    if (T.pallet_col) {
      const pm = new THREE.MeshStandardMaterial({map: T.pallet_col, normalMap: T.pallet_nrm, roughnessMap: T.pallet_arm, aoMap: T.pallet_arm, aoMapIntensity: 0.9,
        roughness: 1, metalness: 0, vertexColors: true, envMap: roomEnv, envMapIntensity: 0.9, color: 0xc9bca8});
      pm.normalScale = N1(0.9);
      patch(pm); MAT.pallet = pm;
      const pg = palletGeo();
      const pal = PROPS.filter(q => q.pallet);
      const im = new THREE.InstancedMesh(pg, pm, pal.length);
      const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), V1 = new THREE.Vector3(1, 1, 1);
      pal.forEach((q, i) => { im.setMatrixAt(i, M4.compose(new THREE.Vector3(q.x, q.y, q.z), Q.setFromAxisAngle(Y, q.yaw), V1)); });
      im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); scene.add(im);
    }
    if (crateGltf) {
      const parts = [];
      crateGltf.scene.updateMatrixWorld(true);
      crateGltf.scene.traverse(o => { if (o.isMesh) parts.push(o); });
      const inst = [];
      const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), SC = new THREE.Vector3(CS, CS, CS);
      PROPS.forEach(q => {
        if (!q.crates) return;
        const base = q.y + (q.pallet ? PALLET_H : 0);
        const P = new THREE.Matrix4().compose(new THREE.Vector3(q.x, 0, q.z), Q.setFromAxisAngle(Y, q.yaw), new THREE.Vector3(1, 1, 1));
        [-0.252, 0.252].forEach((lz, k) => {   /* 两只并排，长边沿托盘长边 */
          const j = (rr() - 0.5) * 0.05;
          inst.push(P.clone().multiply(M4.compose(new THREE.Vector3((rr() - 0.5) * 0.03, base, lz), new THREE.Quaternion().setFromAxisAngle(Y, Math.PI / 2 + j + (k ? Math.PI : 0)), SC)));
        });
        if (q.top) inst.push(P.clone().multiply(M4.compose(new THREE.Vector3(0.04, base + CRATE_H, -0.02), new THREE.Quaternion().setFromAxisAngle(Y, 0.18), SC)));
        const top = base + CRATE_H * (q.top ? 2 : 1);
        if (meta.otop && q.obs != null && meta.otop[q.obs]) meta.otop[q.obs] = top;
      });
      parts.forEach(o => {
        const m = o.material; m.envMap = roomEnv; m.envMapIntensity = 0.9; patch(m); MAT['crate_' + o.uuid.slice(0, 6)] = m;
        const im = new THREE.InstancedMesh(o.geometry, m, inst.length);
        inst.forEach((mm, i) => im.setMatrixAt(i, mm.clone().multiply(o.matrixWorld)));
        im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); scene.add(im);
      });
    }
    PROPS.forEach(q => { if (!q.crates && q.pallet && meta.otop && meta.otop[q.obs]) meta.otop[q.obs] = q.y + PALLET_H; });
  }

  /* ---------- 少量实时灯：只给金属 / 玻璃加高光（烘焙材质的漫反射已关掉） ---------- */
  const lights = [];
  if (!LOW) {
    [[0, 7.8, -2, 0xe8f0ff, 30], [0, 7.5, -20, 0xfff2e2, 30], [22.5, 5.6, -4.5, 0xfff0e0, 22], [-21, 4.0, -1.5, 0xe0e8ff, 14]].forEach(a => {
      const l = new THREE.PointLight(a[3], a[4], 18, 1.6); l.position.set(a[0], a[1], a[2]); scene.add(l); lights.push(l);
    });
  }

  /* ================= v5 展台：格位编号 / 展品 / 高亮 / 台子交互 ================= */
  const cells = xmeta.cells || [];
  const cellById = {};
  cells.forEach(c => { cellById[c.id] = c; });
  const exhibitGroup = new THREE.Group(); scene.add(exhibitGroup);
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function cellFrame(c) {   /* 返回格子的局部坐标系：中心、法线(朝房间)、右、上 */
    const n = new THREE.Vector3(c.n[0], 0, c.n[2]).normalize();
    const right = new THREE.Vector3(n.z, 0, -n.x);
    return {ctr: new THREE.Vector3(c.c[0], c.c[1], c.c[2]), n, right, up: new THREE.Vector3(0, 1, 0)};
  }
  /* 格位编号：一张图集 + 一个合并网格，贴在每格背板左下角，弱光，不抢画面 */
  if (cells.length) {
    const CW = 128, CH = 48, perRow = 16, rowsN = Math.ceil(cells.length / perRow);
    const atlas = canvasTex(CW * perRow, CH * rowsN, function (g2, w2, h2) {
      g2.clearRect(0, 0, w2, h2); g2.font = 'bold 30px "Arial Narrow",Arial,sans-serif'; g2.textBaseline = 'middle';
      cells.forEach((c, i) => { const x = (i % perRow) * CW, y = Math.floor(i / perRow) * CH; g2.fillStyle = 'rgba(79,227,255,0.95)'; g2.fillText(c.id, x + 8, y + CH / 2); });
    });
    const pos = [], uv = [], idx = [];
    cells.forEach((c, i) => {
      const f = cellFrame(c), lw = 0.16, lh = lw * CH / CW;
      const o = f.ctr.clone().addScaledVector(f.n, -c.d / 2 + 0.09).addScaledVector(f.right, -c.w / 2 + 0.04).addScaledVector(f.up, -c.h / 2 + 0.03);
      const p = [o, o.clone().addScaledVector(f.right, lw), o.clone().addScaledVector(f.right, lw).addScaledVector(f.up, lh), o.clone().addScaledVector(f.up, lh)];
      const u0 = (i % perRow) / perRow, u1 = u0 + 1 / perRow, v0 = Math.floor(i / perRow) / rowsN, v1 = v0 + 1 / rowsN;
      const b = pos.length / 3;
      p.forEach(q => pos.push(q.x, q.y, q.z));
      uv.push(u0, v1, u1, v1, u1, v0, u0, v0);   /* flipY=false：v 从上往下 */
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    });
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); lg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); lg.setIndex(idx);
    const labels = new THREE.Mesh(lg, new THREE.MeshBasicMaterial({map: atlas, transparent: true, depthWrite: false, fog: false, color: new THREE.Color(0xffffff).multiplyScalar(0.55)}));
    labels.renderOrder = 3; exhibitGroup.add(labels);
  }
  /* 展品与打灯：放了作品的格子打灯高亮；空格子不打灯（深色内衬盖住原来发灰发花的白背板） */
  const exData = (typeof window !== 'undefined' && window.NIBIRU_EXHIBITS) || {};
  const clickables = [];
  const floaters = [];

  const glowTex = canvasTex(256, 256, function (g2, w2, h2) {   /* 格内灯光：顶部灯带往下打的光晕 */
    const gr = g2.createRadialGradient(w2 / 2, -h2 * 0.15, 10, w2 / 2, h2 * 0.2, h2 * 1.05);
    gr.addColorStop(0, 'rgba(255,250,240,1)'); gr.addColorStop(0.35, 'rgba(210,225,240,0.55)'); gr.addColorStop(1, 'rgba(20,24,30,1)');
    g2.fillStyle = gr; g2.fillRect(0, 0, w2, h2);
  });
  const litMat = new THREE.MeshBasicMaterial({map: glowTex, fog: false, color: new THREE.Color(0xffffff).multiplyScalar(0.85)});
  /* 空格子：不发光，做成真实受光的哑光背板——跟着场景灯光和反射走，四角和顶部（上层隔板挡光）略暗，比打灯的格子暗但看得清 */
  const emptyTex = canvasTex(128, 128, function (g2, w2, h2) {
    g2.fillStyle = '#ffffff'; g2.fillRect(0, 0, w2, h2);
    const top = g2.createLinearGradient(0, h2, 0, 0);   /* flipY=false：画布底部 = 格子顶部 */
    top.addColorStop(0, 'rgba(0,0,0,0.45)'); top.addColorStop(0.35, 'rgba(0,0,0,0.08)'); top.addColorStop(0.85, 'rgba(0,0,0,0)'); top.addColorStop(1, 'rgba(0,0,0,0.18)');
    g2.fillStyle = top; g2.fillRect(0, 0, w2, h2);
    const side = g2.createLinearGradient(0, 0, w2, 0);
    side.addColorStop(0, 'rgba(0,0,0,0.3)'); side.addColorStop(0.18, 'rgba(0,0,0,0)'); side.addColorStop(0.82, 'rgba(0,0,0,0)'); side.addColorStop(1, 'rgba(0,0,0,0.3)');
    g2.fillStyle = side; g2.fillRect(0, 0, w2, h2);
  });
  const linerMat = new THREE.MeshStandardMaterial({color: 0x6b6660, map: emptyTex, roughness: 0.82, metalness: 0, envMap: probeEnv, envMapIntensity: 0.6});
  const stripMat = emit(0xf4f8ff, 4.0);
  let exLights = 0;
  cells.forEach(c => {
    const e = exData[c.id];
    const f = cellFrame(c);
    const back = f.ctr.clone().addScaledVector(f.n, -c.d / 2 + 0.075);
    const liner = new THREE.Mesh(new THREE.PlaneGeometry(c.w, c.h), e ? litMat : linerMat);
    liner.position.copy(back); liner.rotation.set(0, c.yaw, 0); exhibitGroup.add(liner);
    if (!e) return;
    /* 顶部灯带 */
    const strip = new THREE.Mesh(new THREE.BoxGeometry(c.w * 0.86, 0.012, 0.02), stripMat);
    strip.position.copy(f.ctr).addScaledVector(f.up, c.h / 2 - 0.02).addScaledVector(f.n, c.d / 2 - 0.05);
    strip.rotation.set(0, c.yaw, 0); exhibitGroup.add(strip);
    if (!LOW && exLights < 3) {   /* 给玻璃/展板一点真实高光 */
      const pl = new THREE.PointLight(0xf6f8ff, 3.2, 2.6, 2);
      pl.position.copy(f.ctr).addScaledVector(f.up, c.h / 2 - 0.08).addScaledVector(f.n, c.d / 2 + 0.25);
      scene.add(pl); lights.push(pl); exLights++;
    }
    if (!e.image) return;
    texLoader.load(e.image, t => {
      t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso;
      const ar = (t.image && t.image.width) ? t.image.width / t.image.height : 1;
      if (e.model === 'glass-cube') {
        /* 液态玻璃方块：圆角立方体（透射玻璃），作品图悬在玻璃中间，轻轻浮动 */
        const sz = Math.min(c.w, c.h) * 0.56;
        const grp = new THREE.Group();
        grp.position.copy(f.ctr).addScaledVector(f.n, 0.02).addScaledVector(f.up, 0.02);
        grp.rotation.set(0, c.yaw, 0);
        const glass = new THREE.MeshPhysicalMaterial({
          color: 0xffffff, roughness: 0.06, metalness: 0, envMap: probeEnv, envMapIntensity: 1.4,
          transmission: LOW ? 0 : 1, thickness: sz * 0.9, ior: 1.42,
          attenuationColor: new THREE.Color(0xb8c8ef), attenuationDistance: sz * 2.2,
          clearcoat: 1, clearcoatRoughness: 0.04,
          iridescence: 0.35, iridescenceIOR: 1.3, iridescenceThicknessRange: [120, 420],
          specularIntensity: 1, transparent: LOW, opacity: LOW ? 0.35 : 1
        });
        const cube = new THREE.Mesh(new RoundedBoxGeometry(sz, sz, sz, 6, sz * 0.2), glass);
        const core = new THREE.Mesh(new THREE.PlaneGeometry(sz * 0.7, sz * 0.7 / ar),
          new THREE.MeshBasicMaterial({map: t, alphaTest: 0.4, fog: false, toneMapped: true, color: new THREE.Color(0xffffff).multiplyScalar(1.05)}));
        grp.add(core); grp.add(cube);
        cube.userData.cell = c.id; core.userData.cell = c.id;
        clickables.push(cube, core);
        floaters.push({o: grp, y: grp.position.y, ph: Math.random() * 6, yaw: c.yaw});
        exhibitGroup.add(grp);
      } else {
        let pw = c.w * 0.82, ph = pw / ar;
        if (ph > c.h * 0.8) { ph = c.h * 0.8; pw = ph * ar; }
        const m = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), new THREE.MeshBasicMaterial({map: t, transparent: true, alphaTest: 0.02, color: new THREE.Color(0xffffff).multiplyScalar(0.95), fog: false}));
        m.position.copy(back).addScaledVector(f.n, 0.02).addScaledVector(f.up, 0.01);
        m.rotation.set(0, c.yaw, 0);
        m.userData.cell = c.id; clickables.push(m);
        exhibitGroup.add(m);
      }
    });
  });
  /* ---------- 资料室软木板上的海报：按需加载（靠近资料室时才拉取 12 张海报原图，限并发 4） ---------- */
  const posterQueue = [];
  const POSTER_ROWS = [
    [['fzd-2.jpg', 1080 / 713], ['p8.jpg', 607 / 1080], ['p5.jpg', 1200 / 957], ['p2.jpg', 1170 / 900]],
    [['fzd-1.jpg', 1200 / 781], ['zjk-1.jpg', 1000 / 1500], ['zjk-2.jpg', 1200 / 753], ['p4.jpg', 1200 / 1431]],
    [['p3.jpg', 826 / 1080], ['p7.jpg', 600 / 351], ['p1.jpg', 1200 / 1619], ['p6.jpg', 1200 / 864]]
  ];
  {
    const BX = -26.5 + 0.012, CY = 2.25, CZ = -1.5, GAP = 0.12, MARGIN = 0.03, ROWGAP = 0.1;
    const INNER_H = 3.2 * 924 / 1024, INNER_W = 6.4 * 1868 / 1024 / 2;
    const n = POSTER_ROWS.length;
    let H = (INNER_H - 0.24 - ROWGAP * (n - 1)) / n - MARGIN * 2;
    POSTER_ROWS.forEach(r => {   /* 若某行太宽，整体再缩 */
      const sumAr = r.reduce((a, q) => a + q[1], 0);
      const maxH = (INNER_W - 0.2 - GAP * (r.length - 1) - MARGIN * 2 * r.length) / sumAr;
      H = Math.min(H, maxH);
    });
    const paperMat = new THREE.MeshBasicMaterial({color: new THREE.Color(0xf2f0ea).multiplyScalar(0.62), fog: false});   /* 场景主要靠烘焙光，海报用不受光材质，亮度压到和墙面协调 */
    const shadowMat = new THREE.MeshBasicMaterial({color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false});
    const pinMat = new THREE.MeshBasicMaterial({color: 0xb0301f});
    const pinGeo = new THREE.SphereGeometry(0.014, 12, 8);
    const posterBase = new URL('../posters/', BASE).href;
    const rowH = H + MARGIN * 2, blockH = rowH * n + ROWGAP * (n - 1);
    let k = 0;
    POSTER_ROWS.forEach((row, ri) => {
      const y = CY + blockH / 2 - rowH / 2 - ri * (rowH + ROWGAP);
      const rowW = row.reduce((a, q) => a + q[1] * H + MARGIN * 2, 0) + GAP * (row.length - 1);
      let zc = CZ + rowW / 2;   /* 观者看去从左到右 = z 从大到小 */
      row.forEach(q => {
        const w = q[1] * H, ww = w + MARGIN * 2, zMid = zc - ww / 2; zc -= ww + GAP;
        const tilt = ((k * 37) % 7 - 3) * 0.003; k++;
        const grp = new THREE.Group(); grp.position.set(BX, y, zMid); grp.rotation.set(0, Math.PI / 2, 0);
        const inner = new THREE.Group(); inner.rotation.z = tilt; grp.add(inner);
        const sh = new THREE.Mesh(new THREE.PlaneGeometry(ww, H + MARGIN * 2), shadowMat); sh.position.set(0.015, -0.022, 0.001); inner.add(sh);
        const paper = new THREE.Mesh(new THREE.PlaneGeometry(ww, H + MARGIN * 2), paperMat); paper.position.z = 0.004; inner.add(paper);
        const img = new THREE.Mesh(new THREE.PlaneGeometry(w, H), new THREE.MeshBasicMaterial({color: 0x555555, fog: false}));
        img.position.z = 0.007; inner.add(img);
        posterQueue.push({img, url: posterBase + q[0] + '?v2'});
        [-1, 1].forEach(c => { const pin = new THREE.Mesh(pinGeo, pinMat); pin.position.set(c * (w / 2 - 0.015), H / 2 + MARGIN - 0.02, 0.018); inner.add(pin); });
        exhibitGroup.add(grp);
      });
    });
  }
  function pickExhibit(nx, ny) {
    if (!clickables.length) return null;
    ndc.set(nx, ny); ray.setFromCamera(ndc, camera); ray.far = 30;
    const hit = ray.intersectObjects(clickables, false)[0];
    return hit ? hit.object.userData.cell : null;
  }
  /* 高亮框：全息窗口翻到哪一页，就把对应格子描一圈青色光框 */
  const ringTex = canvasTex(512, 512, function (g2, w2, h2) {
    g2.clearRect(0, 0, w2, h2);
    g2.strokeStyle = 'rgba(79,227,255,1)'; g2.lineWidth = 10; g2.shadowColor = '#4fe3ff'; g2.shadowBlur = 24;
    g2.strokeRect(20, 20, w2 - 40, h2 - 40);
    g2.lineWidth = 18; const k = 70;
    [[20, 20, 1, 1], [w2 - 20, 20, -1, 1], [w2 - 20, h2 - 20, -1, -1], [20, h2 - 20, 1, -1]].forEach(a => { g2.beginPath(); g2.moveTo(a[0] + a[2] * k, a[1]); g2.lineTo(a[0], a[1]); g2.lineTo(a[0], a[1] + a[3] * k); g2.stroke(); });
  });
  const ringMat = new THREE.MeshBasicMaterial({map: ringTex, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, fog: false, color: new THREE.Color(0x9ff4ff).multiplyScalar(1.6)});
  const ring = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), ringMat);
  ring.visible = false; ring.renderOrder = 10; scene.add(ring);
  function highlight(id) {
    const c = id && cellById[id];
    if (!c) { ring.visible = false; return; }
    const f = cellFrame(c);
    ring.position.copy(f.ctr).addScaledVector(f.n, c.d / 2 + 0.01);
    ring.rotation.set(0, c.yaw, 0); ring.scale.set(c.w + 0.06, c.h + 0.06, 1);
    ring.visible = true;
  }
  /* 台子（终端）交互：位置取自碰撞表，射线用一个不可见的盒子 */
  const LECTERN = {x: 0, z: -11.3, r: 2.6};
  const lecternBox = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.7, 0.8), new THREE.MeshBasicMaterial({visible: false}));
  lecternBox.position.set(LECTERN.x, 0.85, LECTERN.z); lecternBox.updateMatrixWorld(true); scene.add(lecternBox);
  function pickLectern(nx, ny) {
    ndc.set(nx, ny); ray.setFromCamera(ndc, camera); ray.far = 9;
    return ray.intersectObject(lecternBox, false).length > 0;
  }
  function nearLectern(x, z, yaw) {   /* 站得够近且大致面向台子 */
    const dx = LECTERN.x - x, dz = LECTERN.z - z, d = Math.hypot(dx, dz);
    if (d > LECTERN.r) return false;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    return (dx * fx + dz * fz) / (d || 1) > 0.35;
  }

  /* ---------- v5t Folia 墙（v5u 起两排封面流动）：洞洞板整块灰色区域换成一面屏，显示 Folia「我喜欢的音乐」 ----------
     画面在浏览器里现画（公开 API 读歌单主人的喜欢列表 + 封面，网易云图床允许跨域），3072 px 宽的画布 + mipmap + 各向异性，
     远看不糊、斜看不闪；读不到网络时也有完整的标题版面。走近面向它时出现「E 打开 Folia」，打开后是全息 Folia 播放器（lib3d.js）。 */
  const FOLIA_WALL = {x: -21.0008, y: 2.2008, z: 5.893, w: 6.006, h: 2.802, api: 'https://api-enhanced-nine-smoky.vercel.app', pid: 5160800528};
  const folCanvas = document.createElement('canvas');
  folCanvas.width = 3072; folCanvas.height = Math.round(3072 * FOLIA_WALL.h / FOLIA_WALL.w);
  const folTex = new THREE.CanvasTexture(folCanvas);
  folTex.colorSpace = THREE.SRGBColorSpace; folTex.anisotropy = maxAniso;
  folTex.minFilter = THREE.LinearMipmapLinearFilter; folTex.magFilter = THREE.LinearFilter; folTex.generateMipmaps = true;
  const folMat = emit(0xffffff, 1.45, folTex);
  const folScreen = new THREE.Mesh(new THREE.PlaneGeometry(FOLIA_WALL.w, FOLIA_WALL.h), folMat);
  folScreen.position.set(FOLIA_WALL.x, FOLIA_WALL.y, FOLIA_WALL.z); folScreen.rotation.y = Math.PI;   /* 正面朝 −z（展厅这一侧） */
  folScreen.matrixAutoUpdate = false; folScreen.updateMatrix(); folScreen.updateMatrixWorld(true);
  scene.add(folScreen);
  const folData = {info: null, tracks: [], covers: {}};
  const FONT = '"Inter","PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC","Source Han Sans SC",system-ui,sans-serif';
  const MONO = 'ui-monospace,"SFMono-Regular",Menlo,Consolas,monospace';
  function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function fitLines(g, text, maxW, maxLines) {
    const out = []; let line = '';
    const chars = Array.from(String(text || ''));
    for (let i = 0; i < chars.length; i++) {
      const tryL = line + chars[i];
      if (g.measureText(tryL).width > maxW && line) {
        out.push(line); line = chars[i].trimStart();
        if (out.length === maxLines) { line = null; break; }
      } else line = tryL;
    }
    if (line !== null && line) out.push(line);
    if (out.length > maxLines || (line === null)) {
      out.length = maxLines;
      let last = out[maxLines - 1];
      while (last.length && g.measureText(last + '…').width > maxW) last = last.slice(0, -1);
      out[maxLines - 1] = last + '…';
    }
    return out;
  }
  const dur = ms => { const s = Math.floor((ms || 0) / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  /* ---------- v5u：墙上封面流动 ----------
     两排卡片各画在一条预渲染长条上（像素密度和墙面画布完全一样：3072 px ↔ 6.006 m，不降分辨率），
     长条用 RepeatWrapping 平铺，每帧只移动 UV offset：上排向左、下排向右，首尾无缝循环。
     画布只在歌单 / 封面加载完时重画；墙不在视野里或全息屏打开（场景冻结）时不动。 */
  const ROWL = {cols: 7, gap: 34, cw: 372, top: 222, pad: 44};
  ROWL.pitch = ROWL.cw + ROWL.gap;
  ROWL.ch = Math.floor((folCanvas.height - ROWL.top - 54 - ROWL.gap) / 2);
  ROWL.left = (folCanvas.width - (ROWL.cols * ROWL.cw + (ROWL.cols - 1) * ROWL.gap)) / 2;
  const FOL_SCROLL = !!renderer.capabilities.isWebGL2;
  const FOL_PER_ROW = FOL_SCROLL ? Math.max(8, Math.min(10, Math.floor(renderer.capabilities.maxTextureSize / ROWL.pitch))) : ROWL.cols;
  const FOL_SPEED = 46;   /* 画布像素 / 秒（约 9 cm/s）；v5af 从 34 调快一点 */
  /* v5af：整张歌单轮流上墙。每个卡位记着自己放的是第几首；卡位滚出画面后换成下一首（封面先预载好），
     所以转一圈回来就是新歌。歌单按 100 首一页往后读，封面只留在墙上的和接下来要上的，其余释放。 */
  const folSlot = [[], []], folVis = [[], []];
  let folCursor = 0;
  const FOL_AHEAD = 6;
  function folTrack(i) {
    const tr = folData.tracks;
    return tr.length ? tr[i % tr.length] : null;
  }
  function folSlotTrack(r, i) {
    const k = folSlot[r][i];
    return k == null ? folTrack(r * FOL_PER_ROW + i) : folTrack(k);
  }
  function drawFolCard(g, x, y, t, ca) {   /* v6m：ca = 封面不透明度（渐入用），缺省 1 */
    if (ca == null) ca = 1;
    const cw = ROWL.cw, ch = ROWL.ch;
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = 36; g.shadowOffsetY = 14;
    rr(g, x, y, cw, ch, 26); g.fillStyle = '#0f0f12'; g.fill();
    g.restore();
    rr(g, x + 1, y + 1, cw - 2, ch - 2, 25); g.strokeStyle = 'rgba(244,244,245,0.07)'; g.lineWidth = 2; g.stroke();
    const pad = 22, cs = cw - pad * 2;
    g.save(); rr(g, x + pad, y + pad, cs, cs, 16); g.clip();
    g.fillStyle = 'rgba(63,63,70,0.4)'; g.fillRect(x + pad, y + pad, cs, cs);
    const img = t && folData.covers[t.id];
    if (!img || ca < 1) {   /* 唱片占位（同 Folia 封面加载前的 Disc 图标）；封面渐入时先垫着它 */
      g.strokeStyle = 'rgba(244,244,245,0.18)'; g.lineWidth = 5;
      g.beginPath(); g.arc(x + pad + cs / 2, y + pad + cs / 2, cs * 0.16, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.arc(x + pad + cs / 2, y + pad + cs / 2, cs * 0.035, 0, Math.PI * 2); g.stroke();
    }
    if (img && ca > 0) { g.globalAlpha = ca; g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(img, x + pad, y + pad, cs, cs); g.globalAlpha = 1; }
    g.restore();
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    const tx = x + pad, tw2 = cs;
    let ty = y + pad + cs + 50;
    if (t) {
      g.fillStyle = 'rgba(244,244,245,0.92)'; g.font = '700 34px ' + FONT;
      fitLines(g, t.name, tw2, 1).forEach(l => { g.fillText(l, tx, ty); ty += 42; });
      g.fillStyle = 'rgba(244,244,245,0.55)'; g.font = '500 24px ' + FONT;
      fitLines(g, t.artists, tw2, 1).forEach(l => { g.fillText(l, tx, ty); ty += 32; });
      g.fillStyle = 'rgba(244,244,245,0.38)'; g.font = '400 20px ' + MONO;
      const by = y + ch - pad - 6;
      g.fillText(fitLines(g, t.album, tw2 - 80, 1)[0] || '', tx, by - 28);
      g.fillText(dur(t.dt), tx, by);
      const bx = x + cw - pad - 30, byy = y + ch - pad - 22;   /* 右下角播放键 */
      g.fillStyle = 'rgba(244,244,245,0.1)'; g.beginPath(); g.arc(bx, byy, 30, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(244,244,245,0.9)'; g.beginPath(); g.moveTo(bx - 9, byy - 14); g.lineTo(bx + 15, byy); g.lineTo(bx - 9, byy + 14); g.closePath(); g.fill();
    } else {
      g.fillStyle = 'rgba(244,244,245,0.08)';
      rr(g, tx, ty - 30, tw2 * 0.8, 30, 8); g.fill(); rr(g, tx, ty + 14, tw2 * 0.5, 22, 8); g.fill();
    }
  }
  const folRows = [];
  if (FOL_SCROLL) {
    const W0 = folCanvas.width, H0 = folCanvas.height;
    for (let r = 0; r < 2; r++) {
      const cv = document.createElement('canvas');
      cv.width = FOL_PER_ROW * ROWL.pitch; cv.height = ROWL.ch + ROWL.pad * 2;
      const tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = maxAniso;
      tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = true;
      tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.repeat.set(W0 / cv.width, 1);
      /* 起点：让第一张卡片和原来静态排版的位置对齐 */
      tex.offset.x = ((-(ROWL.left - ROWL.gap / 2)) / cv.width % 1 + 1) % 1;
      const mat = emit(0xffffff, 1.45, tex, {transparent: true, depthWrite: false});
      const mh = cv.height / W0 * FOLIA_WALL.w;
      const cy = ROWL.top + r * (ROWL.ch + ROWL.gap) - ROWL.pad + cv.height / 2;   /* 长条中心在墙面画布里的 y */
      const m = new THREE.Mesh(new THREE.PlaneGeometry(FOLIA_WALL.w, mh), mat);
      m.position.set(FOLIA_WALL.x, FOLIA_WALL.y + FOLIA_WALL.h / 2 - cy / H0 * FOLIA_WALL.h, FOLIA_WALL.z - 0.004);
      m.rotation.y = Math.PI; m.renderOrder = 2;
      m.matrixAutoUpdate = false; m.updateMatrix(); m.updateMatrixWorld(true);
      scene.add(m);
      folRows.push({cv, tex, mesh: m, dir: r === 0 ? 1 : -1});
    }
  }
  function drawFolRows() {
    folRows.forEach((row, r) => {
      const g = row.cv.getContext('2d');
      g.clearRect(0, 0, row.cv.width, row.cv.height);
      for (let i = 0; i < FOL_PER_ROW; i++) { if (folSlot[r][i] == null && folData.tracks.length) folSlot[r][i] = r * FOL_PER_ROW + i; drawFolCard(g, i * ROWL.pitch + ROWL.gap / 2, ROWL.pad, folSlotTrack(r, i)); }
      if (r === 1 && folData.tracks.length) folCursor = Math.max(folCursor, 2 * FOL_PER_ROW);
      row.tex.needsUpdate = true;
    });
  }
  const folFrustum = new THREE.Frustum(), folPV = new THREE.Matrix4();
  let folSeen = false;   /* v6s：Folia 封面墙上一帧是否在视野里（在视野里时不进深度静止，滚动保持原帧率） */
  function tickFolia(dt) {
    if (!folRows.length || !dt) return;
    folPV.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    folFrustum.setFromProjectionMatrix(folPV);
    const folInView = folFrustum.intersectsObject(folScreen);
    folSeen = folInView;
    folFlush(folInView);   /* v6m：封面一到就上墙（在视野里渐入，不在就直接画好） */
    if (!folInView) return;   /* 墙不在视野里：不动 */
    folRows.forEach((row, r) => {
      row.tex.offset.x = ((row.tex.offset.x + row.dir * FOL_SPEED * dt / row.cv.width) % 1 + 1) % 1;
      folRotate(row, r);
    });
  }
  /* 卡位滚出画面 → 换下一首（只用封面已到的歌，不会冒出空白卡） */
  const folCard = document.createElement('canvas');
  const folCardTex = new THREE.CanvasTexture(folCard);
  const folDst = new THREE.Vector2();
  function folRotate(row, r) {
    if (!folData.tracks.length || folSlot[r].length < FOL_PER_ROW) return;
    const Wc = row.cv.width, P = ROWL.pitch, s0 = row.tex.offset.x * Wc, vw = row.tex.repeat.x * Wc, m = P * 0.5;
    for (let i = 0; i < FOL_PER_ROW; i++) {
      const a = i * P;
      let d = ((a - (s0 - m)) % Wc + Wc) % Wc;   /* 卡位起点相对可见窗口起点的距离（循环） */
      const vis = d < vw + 2 * m || d > Wc - P;
      const was = folVis[r][i];
      folVis[r][i] = vis;
      if (was && !vis) folSwap(row, r, i);
    }
  }
  function folSwap(row, r, i) {
    const tr = folData.tracks, total = (folLive && folData.info && folData.info.count) || tr.length;
    if (!tr.length) return;
    if (folCursor >= total) folCursor = 0;   /* 整张转完一遍，从头再来 */
    const t = tr[folCursor];
    folNeed();
    if (!t || (t.pic && !folData.covers[t.id])) return;   /* 还没读到 / 封面没到：这一圈先不换 */
    folSlot[r][i] = folCursor++;
    folPutCard(row, i, t, 1);
    folGC();
  }
  /* 只重画长条里的一张卡（拷进已在显存里的贴图，不整条重传）；ca = 1 时同步到长条画布本身，之后整条重画时一致 */
  function folPutCard(row, i, t, ca) {
    const g = folCard.getContext('2d');
    if (folCard.width !== ROWL.pitch || folCard.height !== row.cv.height) { folCard.width = ROWL.pitch; folCard.height = row.cv.height; }
    g.clearRect(0, 0, folCard.width, folCard.height);
    drawFolCard(g, ROWL.gap / 2, ROWL.pad, t, ca);
    folDst.set(i * ROWL.pitch, 0);
    let ok = true;
    try { folCardTex.needsUpdate = true; renderer.copyTextureToTexture(folCardTex, row.tex, null, folDst); }
    catch (e) { ok = false; }
    if (ca >= 1 || !ok) {
      const g2 = row.cv.getContext('2d'); g2.clearRect(i * ROWL.pitch, 0, ROWL.pitch, row.cv.height); g2.drawImage(folCard, i * ROWL.pitch, 0);
      if (!ok) row.tex.needsUpdate = true;
    }
  }
  /* v6m：封面逐张到达就逐张上墙并渐入（原来要等前几十张全部加载完才整面重画，任何一张卡住整面都是空的） */
  const folFade = [];
  let folStaticT = 0;
  function folOnCover(id) {
    if (!FOL_SCROLL) { if (!folStaticT) folStaticT = setTimeout(() => { folStaticT = 0; drawFolia(); }, 150); return; }
    const now = performance.now();
    folRows.forEach((row, r) => { for (let i = 0; i < FOL_PER_ROW; i++) { const t = folSlotTrack(r, i); if (t && t.id === id && folSlot[r][i] != null) folFade.push({r, i, id, t0: now}); } });
    markDirty();
  }
  function folFlush(inView) {
    if (!folFade.length) return;
    const now = performance.now();
    for (let k = folFade.length - 1; k >= 0; k--) {
      const f = folFade[k], t = folSlotTrack(f.r, f.i);
      if (!t || t.id !== f.id || !folData.covers[f.id]) { folFade.splice(k, 1); continue; }
      const a = inView ? Math.min(1, (now - f.t0) / 420) : 1;
      folPutCard(folRows[f.r], f.i, t, a * a * (3 - 2 * a));
      if (a >= 1) folFade.splice(k, 1);
    }
  }
  let folPaging = false;
  function folNeed() {
    const tr = folData.tracks, total = (folData.info && folData.info.count) || 0;
    const want = folCursor + FOL_AHEAD;
    if (!folPaging && folData.loadPage && tr.length < total && want + 40 > tr.length) { folPaging = true; folData.loadPage(tr.length).finally(() => { folPaging = false; }); }
    for (let k = folCursor; k < Math.min(want, tr.length); k++) folCover(tr[k]);
  }
  const folLoading = {}, folCoverQueue = [];
  let folCoverActive = 0;
  const FOL_COVER_MAX = 4;
  function folDrainCovers() {
    while (folCoverActive < FOL_COVER_MAX && folCoverQueue.length && sceneActive) {
      const t = folCoverQueue.shift();
      if (!t || !t.pic || folData.covers[t.id]) { delete folLoading[t.id]; continue; }
      folCoverActive++;
      const im = new Image(); im.crossOrigin = 'anonymous'; im.decoding = 'async';
      const done = () => { folCoverActive--; delete folLoading[t.id]; folDrainCovers(); };
      im.onload = () => { folData.covers[t.id] = im; done(); folOnCover(t.id); };
      im.onerror = () => { t.pic = null; done(); };
      im.src = t.pic.replace(/^http:/, 'https:') + '?param=300y300';
    }
  }
  function folCover(t) {
    if (!t || !t.pic || folData.covers[t.id] || folLoading[t.id]) return;
    folLoading[t.id] = 1;
    folCoverQueue.push(t);
    folDrainCovers();
  }
  function folGC() {
    const keep = new Set(), tr = folData.tracks;
    folSlot.forEach(a => a.forEach(k => { if (k != null && tr[k % tr.length]) keep.add(tr[k % tr.length].id); }));
    for (let k = folCursor; k < folCursor + FOL_AHEAD && k < tr.length; k++) keep.add(tr[k].id);
    Object.keys(folData.covers).forEach(id => { if (!keep.has(+id) && !keep.has(id)) delete folData.covers[id]; });
  }
  function drawFolia(baseOnly) {
    const g = folCanvas.getContext('2d'), W = folCanvas.width, H = folCanvas.height;
    g.save();
    g.fillStyle = '#09090b'; g.fillRect(0, 0, W, H);   /* Folia 缺省主题「午夜墨染」 */
    const glow = g.createRadialGradient(W / 2, H * 0.42, 0, W / 2, H * 0.42, W * 0.6);
    glow.addColorStop(0, 'rgba(244,244,245,0.05)'); glow.addColorStop(1, 'rgba(244,244,245,0)');
    g.fillStyle = glow; g.fillRect(0, 0, W, H);
    /* 左上返回键（圆形玻璃按钮 + ‹） */
    g.fillStyle = 'rgba(244,244,245,0.07)'; g.beginPath(); g.arc(96, 104, 44, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(244,244,245,0.85)'; g.lineWidth = 6; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(104, 84); g.lineTo(86, 104); g.lineTo(104, 124); g.stroke();
    /* 顶部居中的标题胶囊（同 Folia 网格曲库） */
    const info = folData.info;
    const title = '我喜欢的音乐';
    const sub = info ? [info.owner, info.count ? info.count + ' 首' : ''].filter(Boolean).join(' · ') : '来自尼比鲁的阿努纳奇';
    g.font = '700 64px ' + FONT; const tw = g.measureText(title).width;
    g.font = '400 30px ' + FONT; const sw = g.measureText(sub).width;
    const pw = Math.max(tw, sw) + 120, ph = 150, px = (W - pw) / 2, py = 30;
    rr(g, px, py, pw, ph, 44); g.fillStyle = 'rgba(244,244,245,0.05)'; g.fill();
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.fillStyle = '#f4f4f5'; g.font = '700 64px ' + FONT; g.fillText(title, W / 2, py + 82);
    g.globalAlpha = 0.5; g.font = '400 30px ' + FONT; g.fillText(sub, W / 2, py + 126); g.globalAlpha = 1;
    /* v5u：卡片不再画在这张底图上，改由下面两条滚动长条（folRows）画；WebGL1 没法无缝平铺时退回静态 7×2 */
    if (!FOL_SCROLL) {
      for (let i = 0; i < ROWL.cols * 2; i++) {
        const x = ROWL.left + (i % ROWL.cols) * ROWL.pitch, y = ROWL.top + Math.floor(i / ROWL.cols) * (ROWL.ch + ROWL.gap);
        drawFolCard(g, x, y, folTrack(i));
      }
    }
    g.restore();
    folTex.needsUpdate = true;
    if (!baseOnly) { folFade.length = 0; drawFolRows(); }
    markDirty();
  }
  /* v7a：Folia 音乐墙 + 软木板 + 12 张海报都在资料室（x < -15），推迟到玩家靠近资料室（x < -10）时才启动，首进 0 请求、0 画布阻塞 */
  let folBooted = false, archiveLoaded = false;
  const FOL_CACHE = 'nibiru-folia-list-v1', FOL_FIRST = 60;
  let folLive = false;
  const mapS = s => ({id: s.id, name: s.name, artists: (s.ar || []).map(a => a.name).join(', '), album: (s.al && s.al.name) || '', dt: s.dt, pic: s.al && s.al.picUrl});
  const folTag = () => '&_o=' + encodeURIComponent(location.host || 'local') + '&_h=' + Math.floor(Date.now() / 3600000);
  /* 这个 API 部署的 CDN 会把「按来源回写的 CORS 头」一起缓存：同一个网址被别的站先请求过，就会带着别人的来源头。
     网址里带上本站域名（再按小时变一下），缓存键各站分开，也不会一直拿旧数据 */
  const folGet = (u, ms) => {
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const to = ms && ctl ? setTimeout(() => ctl.abort(), ms) : 0;
    return fetch(FOLIA_WALL.api + u + folTag(), ctl ? {signal: ctl.signal} : {}).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .finally(() => { if (to) clearTimeout(to); });
  };
  let folRaw = null;
  function folSave() {
    if (!folRaw) return;
    try { localStorage.setItem(FOL_CACHE, JSON.stringify({t: Date.now(), info: folData.info, tracks: folRaw})); } catch (e) {}
  }
  function folPrime() {
    for (let r = 0; r < 2; r++) for (let i = 0; i < (FOL_SCROLL ? FOL_PER_ROW : ROWL.cols); i++) folCover(FOL_SCROLL ? folSlotTrack(r, i) : folTrack(r * ROWL.cols + i));
    folNeed();
  }
  function folSetList(info, tracks) {
    const n = FOL_SCROLL ? FOL_PER_ROW * 2 : ROWL.cols * 2;
    const old = folData.tracks;
    const same = old.length && tracks.length >= Math.min(n, old.length) && old.slice(0, n).every((t, k) => tracks[k] && tracks[k].id === t.id);
    const infoChanged = info && (!folData.info || folData.info.owner !== info.owner || folData.info.count !== info.count);
    if (info) folData.info = info;
    if (same) {   /* 墙上这几首没变：只换数据，不整面重画（已渐入的封面不闪） */
      tracks.forEach(t => { const o = old.find(x => x.id === t.id); if (o && o.pic === null) t.pic = null; });
      folData.tracks = tracks;
      if (infoChanged) drawFolia(true);
    } else {
      folData.tracks = tracks;
      drawFolia();
    }
    folPrime();
  }
  function folFetchList(attempt) {
    if (!sceneActive) return;
    folGet('/playlist/track/all?id=' + FOLIA_WALL.pid + '&limit=' + FOL_FIRST + '&offset=0', 30000).then(l => {
      const raw = ((l && l.songs) || []).map(mapS);
      if (!raw.length) throw new Error('歌单为空');
      folRaw = JSON.parse(JSON.stringify(raw));
      folLive = true;
      folData.loadPage = off => folGet('/playlist/track/all?id=' + FOLIA_WALL.pid + '&limit=100&offset=' + off, 20000).then(x => {
        const add = ((x && x.songs) || []).map(mapS);
        if (folData.tracks.length === off) folData.tracks.push(...add);
        if (!add.length && folData.info) folData.info.count = folData.tracks.length;
      }).catch(() => {});
      folSetList(null, raw);
      folSave();
    }).catch(e => {
      if (attempt < 5 && sceneActive) setTimeout(() => folFetchList(attempt + 1), [3, 6, 12, 20, 30][attempt] * 1000);   /* 网络慢 / 一时失败：退避重试；墙上一直保持缓存 / 快照的内容 */
      else if (sceneActive) console.warn('Folia 墙：歌单读取失败', e && e.message);
    });
  }
  function folFetchInfo(attempt) {
    if (!sceneActive) return;
    folGet('/playlist/detail?id=' + FOLIA_WALL.pid, 30000).then(d => {
      const p = d && d.playlist; if (!p) throw new Error('无歌单信息');
      const info = {owner: (p.creator && p.creator.nickname) || '', count: p.trackCount || 0};
      if (!folData.info || folData.info.owner !== info.owner || folData.info.count !== info.count) { folData.info = info; drawFolia(true); }
      folSave();
    }).catch(() => { if (attempt < 3 && sceneActive) setTimeout(() => folFetchInfo(attempt + 1), [4, 10, 25][attempt] * 1000); });
  }
  function folBoot() {
    if (folBooted) return;
    folBooted = true;
    drawFolia();
    let c = null;
    try { c = JSON.parse(localStorage.getItem(FOL_CACHE) || 'null'); } catch (e) {}
    if (c && c.tracks && c.tracks.length) { folRaw = c.tracks; folSetList(c.info || null, JSON.parse(JSON.stringify(c.tracks))); }
    else fetch(BASE + 'folia_seed.json?v6m').then(r => r.ok ? r.json() : null).then(sd => {
      if (sd && sd.tracks && sd.tracks.length && !folLive) folSetList(sd.info || null, sd.tracks);
    }).catch(() => {});
    folFetchList(0); folFetchInfo(0);
  }
  let pActive = 0;
  function drainPosters() {
    while (pActive < 4 && posterQueue.length && sceneActive) {
      const item = posterQueue.shift();
      pActive++;
      texLoader.load(item.url, t => {
        pActive--;
        t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso; t.generateMipmaps = true;
        t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
        item.img.material.map = t; item.img.material.color.setScalar(0.82); item.img.material.needsUpdate = true;
        markDirty(); drainPosters();
      }, undefined, () => { pActive--; drainPosters(); });
    }
  }
  function ensureArchiveLoaded() {
    if (archiveLoaded) return;
    archiveLoaded = true;
    folBoot();
    /* 软木板贴图 + 书脊贴图按需加载 */
    const corkJobs = [
      loadTex(BASE + 'cork_col_1k.webp?' + VER, true).then(t => { T.cork_col = t; }).catch(() => {}),
      loadTex(BASE + 'cork_nrm_1k.webp?' + VER, false).then(t => { T.cork_nrm = t; }).catch(() => {})
    ];
    if (!T.rock_col) corkJobs.push(loadTex(BASE + 'rock_col_1k.webp?' + VER, true).then(t => { T.rock_col = t; }).catch(() => {}));
    Promise.all(corkJobs).then(() => {
      const ct = buildCorkTex();
      const applyCork = m => { m.color.setHex(0xffffff); m.map = ct; if (T.cork_nrm) { m.normalMap = T.cork_nrm; m.normalScale = N1(0.6); } m.needsUpdate = true; };
      applyCork(MAT.cork);
      bakedMats.forEach(m => { if (m.userData.matName === 'cork') applyCork(m); });
      markDirty();
    });
    if (!T.books) {
      loadTex(BASE + 'books.webp?' + VER, true).then(t => {
        t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; T.books = t;
        MAT.book.map = t; MAT.book.needsUpdate = true;
        bakedMats.forEach(m => { if (m.userData.matName === 'book') { m.map = t; m.needsUpdate = true; } });
        markDirty();
      }).catch(() => {});
    }
    /* 12 张海报限并发 4 渐进加载 */
    drainPosters();
  }
  window.__libFoliaWall = folData;
  function pickFolia(nx, ny) {
    ndc.set(nx, ny); ray.setFromCamera(ndc, camera); ray.far = 8;
    return ray.intersectObject(folScreen, false).length > 0;
  }
  function nearFolia(x, z, yaw) {   /* 站在屏前（展厅一侧）3 m 内（v5u：原 6 m）、左右不超出屏太多，且大致面向它 */
    const dz = FOLIA_WALL.z - z;
    if (dz < 0.2 || dz > 3.0 || Math.abs(x - FOLIA_WALL.x) > FOLIA_WALL.w / 2 + 0.6) return false;
    const dx = FOLIA_WALL.x - x, d = Math.hypot(dx, dz);
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    return fz > 0.5 || (dx * fx + dz * fz) / (d || 1) > 0.6;
  }

  /* ---------- 尘埃 ---------- */
  const dustN = HIGH ? 500 : 220, dustPos = new Float32Array(dustN * 3);
  for (let i = 0; i < dustN; i++) { dustPos[i * 3] = (Math.random() - 0.5) * 29; dustPos[i * 3 + 1] = Math.random() * 9 + 0.3; dustPos[i * 3 + 2] = -27 + Math.random() * 40; }
  const dustGeo = new THREE.BufferGeometry(); dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({color: 0xdfe8f0, size: 0.03, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false}));
  /* v5n：空中漂浮的白色尘埃粒子去掉（所有档位），对象保留但不加入场景 */
  dust.visible = false;

  /* ---------- 反射探针：v7a 分帧异步捕获（首进先只拍主厅探针，其余房间与二次反弹在首帧后分帧补齐，避免 16s+ 主线程假死） ---------- */
  const probeTex = [null, null, null];
  function captureOneProbe(i) {
    const size = HIGH ? 256 : 128;
    const pr = PROBES[i];
    dust.visible = false;
    const wpVis = wallpaper.mesh.visible; wallpaper.mesh.visible = false;
    const svVis = screenVideo.mesh.visible; screenVideo.mesh.visible = false;
    const rt = new THREE.WebGLCubeRenderTarget(size, {type: THREE.HalfFloatType});
    const cc = new THREE.CubeCamera(0.05, 120, rt);
    cc.position.copy(pr.pos);
    const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping;
    cc.update(renderer, scene);
    renderer.toneMapping = tm;
    const tex = pmrem.fromCubemap(rt.texture).texture;
    rt.dispose();
    const prev = probeTex[i];
    probeTex[i] = tex;
    if (i === 0) {
      Object.values(MAT).concat(bakedMats).forEach(m => { if (m.isMeshStandardMaterial) { m.envMap = tex; m.needsUpdate = true; } });
      probeEnv = tex; linerMat.envMap = tex; linerMat.needsUpdate = true;
      if (!probeTex[1]) U.envMapB.value = tex;
      if (!probeTex[2]) U.envMapC.value = tex;
    } else if (i === 1) {
      U.envMapB.value = tex;
    } else {
      U.envMapC.value = tex;
    }
    if (prev && prev !== roomEnv && prev !== U.envMapB.value && prev !== U.envMapC.value && prev !== probeEnv) prev.dispose();
    wallpaper.mesh.visible = wpVis; screenVideo.mesh.visible = svVis;
    markDirty();
  }
  function captureProbes() {
    for (let i = 0; i < PROBES.length; i++) captureOneProbe(i);
  }
  /* v7a：首帧先用轻量中性环境贴图立刻渲染（避免进场前同步编译全场景着色器与 36 次探针渲染造成 16s+ 主线程假死），
     首帧显示后再按空闲分片逐个捕获 3 个房间的真实反射探针 */
  const probeQueue = LOW ? [0] : (HIGH ? [0, 1, 2, 0, 1, 2] : [0, 1, 2]);
  let probePending = false;
  function pumpProbes() {
    if (probePending || !probeQueue.length || !sceneActive) return;
    probePending = true;
    const sched = window.requestIdleCallback
      ? (fn) => requestIdleCallback(fn, {timeout: 1500})
      : (fn) => setTimeout(fn, 250);
    sched(() => {
      probePending = false;
      if (!sceneActive || !probeQueue.length) return;
      captureOneProbe(probeQueue.shift());
      if (probeQueue.length) setTimeout(pumpProbes, 350);
    });
  }
  setTimeout(pumpProbes, 500);

  /* ================= 后期 ================= */
  let w = opts.width, h = opts.height;
  /* v5s：手机和电脑都给主渲染目标开 4×MSAA，远处细灯带 / 细线不再一段段断开（不降分辨率） */
  const DESK_AA = renderer.capabilities.isWebGL2 && !/[?&]libmsaa=0/.test(location.search);
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(w * dpr, h * dpr, {type: THREE.HalfFloatType, samples: DESK_AA ? 4 : 0}));
  composer.setPixelRatio(dpr); composer.setSize(w, h);
  composer.addPass(new RenderPass(scene, camera));
  let gtao = null;
  if (HIGH) {
    gtao = new GTAOPass(scene, camera, w, h);
    gtao.output = GTAOPass.OUTPUT.Default;
    gtao.blendIntensity = 0.75;
    gtao.updateGtaoMaterial({radius: 0.35, distanceExponent: 1.4, thickness: 1.2, scale: 1.0, samples: 12, distanceFallOff: 1.0, screenSpaceRadius: false});
    gtao.updatePdMaterial({lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, rings: 2, samples: 12});
    composer.addPass(gtao);
  }
  const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.28, 0.55, 1.25);
  if (!LOW) composer.addPass(bloom);
  /* v6k：OutputPass（色调映射 + sRGB）和调色（调色、锐化、颗粒）合成一道全屏 pass，少写读一张 HalfFloat 全屏图；数学上与原两道一致
     （锐化的 4 个邻点也先各自做色调映射再相减，和原来读 OutputPass 结果完全相同）。资料室墙 alpha 写回（wallHole）必须在 SMAA/FXAA 之后，仍单独一道 */
  class GradeOutPass extends Pass {
    constructor() {
      super();
      this.uniforms = {tDiffuse: {value: null}, toneMappingExposure: {value: 1}, uTime: {value: 0}, uVig: {value: 0.32}, uSat: {value: 0.82}, uSharp: {value: (LOW || !DENSE) ? 0.0 : (HIGH ? 0.22 : 0.3)}, uTexel: {value: new THREE.Vector2(1 / (w * dpr), 1 / (h * dpr))}};
      this.material = new THREE.RawShaderMaterial({
        name: 'GradeOut',
        uniforms: this.uniforms,
        glslVersion: THREE.GLSL3,
        vertexShader: 'precision highp float;uniform mat4 modelViewMatrix,projectionMatrix;in vec3 position;in vec2 uv;out vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
        fragmentShader: `precision highp float;
      #define varying in
      #define texture2D texture
      out highp vec4 pc_fragColor;
      #define gl_FragColor pc_fragColor
      uniform sampler2D tDiffuse;uniform float uTime,uVig,uSat,uSharp;uniform vec2 uTexel;varying vec2 vUv;
      #include <tonemapping_pars_fragment>
      #include <colorspace_pars_fragment>
      vec4 outT(vec4 c){   /* = OutputPass：色调映射 + sRGB，逐个采样点先做，等价于原来先写一张中间图再采样 */
        #ifdef LINEAR_TONE_MAPPING
          c.rgb = LinearToneMapping(c.rgb);
        #elif defined(REINHARD_TONE_MAPPING)
          c.rgb = ReinhardToneMapping(c.rgb);
        #elif defined(CINEON_TONE_MAPPING)
          c.rgb = CineonToneMapping(c.rgb);
        #elif defined(ACES_FILMIC_TONE_MAPPING)
          c.rgb = ACESFilmicToneMapping(c.rgb);
        #elif defined(AGX_TONE_MAPPING)
          c.rgb = AgXToneMapping(c.rgb);
        #elif defined(NEUTRAL_TONE_MAPPING)
          c.rgb = NeutralToneMapping(c.rgb);
        #endif
        #ifdef SRGB_TRANSFER
          c = sRGBTransferOETF(c);
        #endif
        return c;
      }
      /* 原链里 OutputPass 的结果先写进 HalfFloat 中间图再给调色读：这里按半精度取整一次，结果与原链逐位一致（中间精度保持 HalfFloat） */
      vec4 q16(vec4 c){return vec4(unpackHalf2x16(packHalf2x16(c.rg)),unpackHalf2x16(packHalf2x16(c.ba)));}
      vec4 tap(vec2 uv){return q16(outT(texture2D(tDiffuse,uv)));}
      float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
      void main(){
        vec4 c=tap(vUv);
        if(uSharp>0.0){
          vec3 nb=tap(vUv+vec2(uTexel.x,0.0)).rgb+tap(vUv-vec2(uTexel.x,0.0)).rgb+tap(vUv+vec2(0.0,uTexel.y)).rgb+tap(vUv-vec2(0.0,uTexel.y)).rgb;
          vec3 d=c.rgb-nb*0.25;
          c.rgb=max(c.rgb+uSharp*clamp(d,-0.08,0.08)*4.0,0.0);
        }
        float l=dot(c.rgb,vec3(0.299,0.587,0.114));
        float warm=clamp((c.r-c.b)*3.0,0.0,1.0);
        vec3 g=mix(vec3(l),c.rgb,mix(uSat,1.05,warm));
        g=mix(g,g*vec3(0.94,1.0,1.06),0.55*(1.0-warm));
        g=mix(g, g*g*(3.0-2.0*g), 0.18);
        g=g*0.97+0.012;
        vec2 d=vUv-0.5;g*=1.0-uVig*dot(d,d)*1.8;
        ${DENSE ? '' : '//'}g+=(h(vUv*1000.0+uTime)-0.5)*0.012;
        gl_FragColor=vec4(g,c.a);
      }`
      });
      this.fsQuad = new FullScreenQuad(this.material);
      this._cs = null; this._tm = null;
    }
    render(r, writeBuffer, readBuffer) {
      this.uniforms.tDiffuse.value = readBuffer.texture;
      this.uniforms.toneMappingExposure.value = r.toneMappingExposure;
      if (this._cs !== r.outputColorSpace || this._tm !== r.toneMapping) {   /* 和 OutputPass 一样按渲染器设置生成 defines */
        this._cs = r.outputColorSpace; this._tm = r.toneMapping;
        const d = {};
        if (THREE.ColorManagement.getTransfer(this._cs) === THREE.SRGBTransfer) d.SRGB_TRANSFER = '';
        const tm = this._tm;
        if (tm === THREE.LinearToneMapping) d.LINEAR_TONE_MAPPING = '';
        else if (tm === THREE.ReinhardToneMapping) d.REINHARD_TONE_MAPPING = '';
        else if (tm === THREE.CineonToneMapping) d.CINEON_TONE_MAPPING = '';
        else if (tm === THREE.ACESFilmicToneMapping) d.ACES_FILMIC_TONE_MAPPING = '';
        else if (tm === THREE.AgXToneMapping) d.AGX_TONE_MAPPING = '';
        else if (tm === THREE.NeutralToneMapping) d.NEUTRAL_TONE_MAPPING = '';
        this.material.defines = d; this.material.needsUpdate = true;
      }
      if (this.renderToScreen) { r.setRenderTarget(null); this.fsQuad.render(r); }
      else { r.setRenderTarget(writeBuffer); if (this.clear) r.clear(r.autoClearColor, r.autoClearDepth, r.autoClearStencil); this.fsQuad.render(r); }
    }
  }
  const grade = new GradeOutPass();
  composer.addPass(grade);
  let aa = null, fxaa = null;
  if (!LOW) { aa = new SMAAPass(w * dpr, h * dpr); composer.addPass(aa); }   /* v4：手机档也用 SMAA（FXAA 会把细节整体抹糊） */
  else { fxaa = new ShaderPass(FXAAShader); composer.addPass(fxaa); }
  /* ================= v5aa：资料室后墙 = 显示屏 =================
     做法：Folia 的 iframe 用 CSS 3D 变换贴在墙的位置，放在画布后面；WebGL 这边按深度判断「这个像素看到的是不是那面墙」，
     是就把画布在这里挖空（alpha=0），后面的 iframe 透出来。人物、横梁、门框挡在前面时深度不同，照样挡住，不会穿帮。
     不播放时不挖洞，墙原样显示。 */
  const WALL = {x0: -27.0, x1: -15.57, y0: 0.02, y1: 4.59, z: -9.001};
  const WALL_PX_W = 1920, WALL_PX_H = Math.round(WALL_PX_W * (WALL.y1 - WALL.y0) / (WALL.x1 - WALL.x0));
  /* 手机（Adreno 等）上 three 会用 multisampled_render_to_texture 扩展做 MSAA，这条路深度不会写回贴图（读出来全是空的，墙就挖不出洞）。
     这两张主渲染目标改走「多重采样缓冲 + 拷贝」的老路，深度能正常读到；画质不变。 */
  const MSRTT = renderer.extensions.has('WEBGL_multisampled_render_to_texture');
  /* v6s 省电：固定乒乓顺序——场景永远画进 msRT（4×MSAA + 深度），后期中间结果写进不带 MSAA / 深度的 postRT。
     以前两张都是 4×MSAA HalfFloat，且 composer 每帧交换奇数次、场景交替画进两张，所以两张都得带 MSAA 和深度；
     后期 pass 写进 MSAA 目标每次都要多一次多重采样解析（带宽大、发热）。画面结果完全一样。 */
  const msRT = composer.renderTarget1;
  composer.renderTarget2.dispose();
  const postRT = new THREE.WebGLRenderTarget(msRT.width, msRT.height, {type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false});
  composer.renderTarget2 = postRT;
  { const d = new THREE.DepthTexture(msRT.width, msRT.height); d.type = THREE.UnsignedIntType; msRT.depthTexture = d; msRT.resolveDepthBuffer = true; }
  /* v6s：Adreno 等支持 multisampled_render_to_texture 的手机，平时让 MSAA 在 GPU 片上完成（不另开多重采样缓冲、不做解析拷贝，省大量带宽）；
     只有资料室大屏挖洞（要读深度）时才切回「多重采样缓冲 + 拷贝」老路。切换时释放一次渲染目标，下一帧自动重建 */
  let msDepthPath = !MSRTT;   /* true = 老路（深度可读） */
  function setMsPath(needDepth) {
    if (!MSRTT || needDepth === msDepthPath) return;
    msDepthPath = needDepth;
    msRT.dispose();
    if (needDepth) renderer.properties.get(msRT).__useRenderToTexture = false;
    markDirty();
  }
  const WALL_DBG = /[?&]walldbg=1/.test(location.search);
  const wallMaskRT = new THREE.WebGLRenderTarget(w * dpr, h * dpr, {depthBuffer: false});
  const wallMaskMat = new THREE.ShaderMaterial({
    uniforms: {tDepth: {value: null}, uInvVP: {value: new THREE.Matrix4()}, uRect: {value: new THREE.Vector4(WALL.x0 - 0.06, WALL.x1 + 0.06, WALL.y0 - 0.3, WALL.y1 + 0.04)}   /* v6i：挖洞比屏幕略大一圈（外圈是黑底），墙脚那条流动大理石不再露出来 */, uZ: {value: WALL.z}},
    vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}',
    fragmentShader: `uniform sampler2D tDepth;uniform mat4 uInvVP;uniform vec4 uRect;uniform float uZ;varying vec2 vUv;
      void main(){
        float d=texture2D(tDepth,vUv).x;
        vec2 ndc=vUv*2.0-1.0;
        vec4 pn=uInvVP*vec4(ndc,-1.0,1.0);pn/=pn.w;vec4 pf=uInvVP*vec4(ndc,1.0,1.0);pf/=pf.w;
        /* v5ae：按视线和墙面的交点判断是否在屏幕矩形内；墙缝凹槽 / 网格缝隙（深度在墙后或为空）也算屏幕，只有墙前的东西才挡 */
        float t=(uZ-pn.z)/(pf.z-pn.z);vec3 h=pn.xyz+t*(pf.xyz-pn.xyz);
        vec4 p=uInvVP*vec4(ndc,d*2.0-1.0,1.0);p/=p.w;
        float front=(d<1.0)?step(uZ+0.03,p.z):0.0;
        float m=step(uZ+0.01,pn.z)*step(0.0,t)*step(t,1.0)*(1.0-front)*step(uRect.x,h.x)*step(h.x,uRect.y)*step(uRect.z,h.y)*step(h.y,uRect.w);
        gl_FragColor=vec4(m,clamp((p.z+12.0)/6.0,0.0,1.0),clamp(p.y/5.0,0.0,1.0),d);
      }`,
    depthTest: false, depthWrite: false
  });
  class WallMaskPass extends Pass {
    constructor() { super(); this.needsSwap = false; this.enabled = false; this.fsQuad = new FullScreenQuad(wallMaskMat); }
    render(r, writeBuffer, readBuffer) {
      wallMaskMat.uniforms.tDepth.value = readBuffer.depthTexture;
      r.setRenderTarget(wallMaskRT); this.fsQuad.render(r);
    }
  }
  const wallMaskPass = new WallMaskPass();
  composer.insertPass(wallMaskPass, 1);
  const wallHole = new ShaderPass({
    uniforms: {tDiffuse: {value: null}, tMask: {value: wallMaskRT.texture}, uOn: {value: 0}, uDbg: {value: WALL_DBG ? 1 : 0}},
    vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader: 'uniform sampler2D tDiffuse,tMask;uniform float uOn,uDbg;varying vec2 vUv;void main(){vec4 c=texture2D(tDiffuse,vUv);float m=uOn*texture2D(tMask,vUv).r;if(uDbg>0.5){gl_FragColor=vec4(mix(c.rgb,vec3(1.0,0.1,0.1),m*0.6),1.0);return;}gl_FragColor=vec4(c.rgb*(1.0-m),1.0-m);}'
  });
  wallHole.uniforms.tMask.value = wallMaskRT.texture;   /* ShaderPass 会克隆 uniforms，渲染目标贴图要克隆后重新指回去 */
  composer.addPass(wallHole);
  /* CSS 3D：和 three 的 CSS3DRenderer 同一套矩阵，相机与 WebGL 完全一致 */
  const wallLayer = document.createElement('div');
  wallLayer.className = 'lib-wall';
  wallLayer.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none;background:#000;z-index:0;visibility:hidden';
  const wallCam = document.createElement('div');
  wallCam.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;transform-style:preserve-3d;pointer-events:none;backface-visibility:hidden';
  const wallObj = document.createElement('div');
  wallObj.className = 'lib-wall__screen';
  wallObj.style.cssText = 'position:absolute;left:0;top:0;width:' + WALL_PX_W + 'px;height:' + WALL_PX_H + 'px;overflow:hidden;background:#000;pointer-events:none;backface-visibility:hidden';
  wallCam.appendChild(wallObj); wallLayer.appendChild(wallCam);
  host.insertBefore(wallLayer, renderer.domElement);
  const wallM = new THREE.Matrix4().compose(new THREE.Vector3((WALL.x0 + WALL.x1) / 2, (WALL.y0 + WALL.y1) / 2, WALL.z + 0.0005), new THREE.Quaternion(), new THREE.Vector3((WALL.x1 - WALL.x0) / WALL_PX_W, (WALL.y1 - WALL.y0) / WALL_PX_H, 1));
  const ep = v => (Math.abs(v) < 1e-10 ? 0 : v);
  {
    const e = wallM.elements;
    wallObj.style.transform = 'translate(-50%,-50%)matrix3d(' + [e[0], e[1], e[2], e[3], -e[4], -e[5], -e[6], -e[7], e[8], e[9], e[10], e[11], e[12], e[13], e[14], e[15]].map(ep).join(',') + ')';
  }
  let wallActive = false;
  let wallTf = '', wallMoving = false, wallIdleT = 0;
  const _vp = new THREE.Matrix4();
  function wallUpdate() {
    if (!wallActive) return;
    camera.updateMatrixWorld();
    _vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    wallMaskMat.uniforms.uInvVP.value.copy(_vp).invert();
    const fov = camera.projectionMatrix.elements[5] * h / 2, e = camera.matrixWorldInverse.elements;
    const tf = 'perspective(' + fov + 'px) translateZ(' + fov + 'px)matrix3d(' + [e[0], -e[1], e[2], e[3], e[4], -e[5], e[6], e[7], e[8], -e[9], e[10], e[11], e[12], -e[13], e[14], e[15]].map(ep).join(',') + ')translate(' + (w / 2) + 'px,' + (h / 2) + 'px)';
    if (tf === wallTf) return;   /* v5aj：视角没变就不碰 DOM，免得每帧都触发重新合成 */
    wallTf = tf;
    /* v5aj：视角在变时打开 will-change，浏览器只做 GPU 变换、不按新缩放逐帧重新栅格化 iframe（逐帧重栅格化会出现黑块 / 闪动）；
       停下 220 ms 后关掉，让它按当前距离重新栅格化一次，静止时保持原清晰度 */
    if (!wallMoving) { wallMoving = true; wallCam.style.willChange = 'transform'; }
    wallCam.style.transform = tf;
    clearTimeout(wallIdleT);
    wallIdleT = setTimeout(() => { wallMoving = false; wallCam.style.willChange = 'auto'; }, 220);
  }
  const wallScreen = {
    mount: wallObj,
    setActive(on) {
      on = !!on; if (on === wallActive) return;
      wallActive = on; wallMaskPass.enabled = on; wallHole.uniforms.uOn.value = on ? 1 : 0;
      setMsPath(on);
      wallLayer.style.visibility = on ? 'visible' : 'hidden';
      if (on) { wallTf = ''; wallUpdate(); }
    },
    get active() { return wallActive; },
    dbg: WALL_DBG,
    probe() {   /* 读屏幕中心一个像素：遮罩 / 世界 z / 世界 y / 深度 */
      if (!wallActive) return '未挖洞';
      const px = new Uint8Array(4);
      try { renderer.readRenderTargetPixels(wallMaskRT, Math.floor(wallMaskRT.width / 2), Math.floor(wallMaskRT.height / 2), 1, 1, px); } catch (e) { return '读取失败'; }
      return '中心 遮罩' + px[0] + ' z' + (px[1] / 255 * 6 - 12).toFixed(2) + ' y' + (px[2] / 255 * 5).toFixed(2) + ' 深度' + px[3];
    },
    diag() { return (MSRTT ? 'RTT扩展有' : 'RTT扩展无') + ' · 深度' + (msRT.depthTexture ? '✓' : '✗') + (msDepthPath ? '(可读)' : '(片上)') + ' · 挖洞' + (wallActive ? '开' : '关'); }
  };

  function setFx() { if (fxaa) fxaa.material.uniforms.resolution.value.set(1 / (w * dpr), 1 / (h * dpr)); grade.uniforms.uTexel.value.set(1 / (w * dpr), 1 / (h * dpr)); }
  setFx();

  function resize(nw, nh) {
    w = nw; h = nh;
    camera.aspect = w / h; camera.updateProjectionMatrix();
    renderer.setPixelRatio(dpr); renderer.setSize(w, h, false);
    [composer.renderTarget1, composer.renderTarget2].forEach(rt => { if (rt.depthTexture) { rt.depthTexture.image.width = Math.floor(w * dpr); rt.depthTexture.image.height = Math.floor(h * dpr); rt.depthTexture.needsUpdate = true; } });
    composer.setPixelRatio(dpr); composer.setSize(w, h);
    if (msDepthPath) renderer.properties.get(msRT).__useRenderToTexture = false;   /* setSize 会 dispose，标记要重设（v6s：只在需要读深度时走老路） */
    wallMaskRT.setSize(Math.floor(w * dpr), Math.floor(h * dpr));
    wallTf = '';
    setFx();
    reflForce = true; markDirty();
  }

  /* ---------- 渐进升级：桌面档换 2K 贴图 + 4K 光照图 ---------- */
  let upgraded = !HIGH;
  const upgrade = HIGH ? (async function () {
    await new Promise(r => setTimeout(r, 50));
    const nt = {};
    const ps = [];
    INIT_SETS.forEach(s => ['col', 'nrm', 'arm'].forEach(k => ps.push(loadTex(BASE + s + '_' + k + '_2k.webp?' + VER, k === 'col').then(t => { nt[s + '_' + k] = t; }))));
    ps.push(loadTex(BASE + 'grate_opa_2k.webp?' + VER, false).then(t => { nt.grate_opa = t; }));
    /* 高档首屏已直接用 4K 光照图（v4），这里只换 2K PBR */
    await Promise.all(ps);
    const swap = (m) => {
      const s = m.userData.set; if (!s) return;
      m.map = nt[s + '_col']; m.normalMap = nt[s + '_nrm']; m.roughnessMap = m.metalnessMap = m.aoMap = nt[s + '_arm'];
      if (m.alphaMap) m.alphaMap = nt.grate_opa;
      m.needsUpdate = true;
    };
    Object.values(MAT).forEach(swap); bakedMats.forEach(swap);
    Object.keys(T).forEach(k => { if (nt[k]) T[k].dispose(); });
    upgraded = true;
    captureProbes();
  })().catch(e => { console.warn('2K 升级失败', e); upgraded = true; }) : Promise.resolve();

  /* v4 动态分辨率：持续监测，平均帧时 > 34ms（< 30fps）才逐级降 dpr（先关 GTAO）；
     之后若长期 < 20ms 再逐级升回，最高不超过 DPR_MAX */
  let perfT = 0, perfN = 0, perfStage = 0, perfSkip = 20, slowStreak = 0, reflOn = true, downs = 0, ups = 0;
  const noAdapt = !/[?&]libperf=1/.test(location.search);   /* v5r：默认关闭自动降效果（不压画质）；?libperf=1 才启用 */
  function adapt(dt) {
    if (noAdapt) return;
    if (perfSkip > 0) { perfSkip--; return; }
    perfT += dt; perfN++;
    if (perfT < 1.5) return;
    const avg = perfT / perfN; perfT = 0; perfN = 0;
    /* v5r 降档梯子：慢（< 30 fps）就按「最不影响画面」的顺序逐级关；升回只在很富余时、且最多升两次，避免来回切分辨率造成周期性卡顿 */
    if (avg > 0.034) {
      if (gtao && gtao.enabled) { gtao.enabled = false; }
      else if (reflOn && REFL) { reflOn = false; U.rOn.value = 0; U.fOn.value = 0; reflForce = true; }
      else if (bloom.enabled && avg > 0.04) { bloom.enabled = false; }
      else if (dpr > DPR_MIN + 0.01) { dpr = Math.max(DPR_MIN, dpr * (avg > 0.06 ? 0.7 : 0.85)); resize(w, h); downs++; }
      else if (aa && aa.enabled) { aa.enabled = false; }
      else if (lights.some(l => l.visible)) { lights.forEach(l => { l.visible = false; }); }
      else return;
      perfStage++; perfSkip = 10; slowStreak = 0;
    } else if (avg < 0.016 && dpr < DPR_MAX - 0.01 && ups < 2) {
      if (++slowStreak >= 4) { dpr = Math.min(DPR_MAX, dpr / 0.9); resize(w, h); slowStreak = 0; perfSkip = 15; if (downs) ups++; }
    } else slowStreak = 0;
  }

  /* ================= v5n 第一人称躯壳 + 角色反射 ================= */
  let hero = null;
  const heroS = {x: 0, z: 5, footY: 0, floorY: 0, yaw: 0, pitch: 0, grounded: true, vy: 0, set: false};
  function setHeroState(x, z, footY, floorY, yaw, pitch, grounded, vy) {
    if (window.__libHeroFreeze) return;   /* 调试：冻结角色位置，用自由视角检查模型 */
    heroS.x = x; heroS.z = z; heroS.footY = footY; heroS.floorY = floorY; heroS.yaw = yaw; heroS.pitch = pitch; heroS.grounded = grounded; heroS.vy = vy; heroS.set = true;
  }
  if (/[?&]libhero=1/.test(location.search)) {   /* 角色暂时默认关闭，按需动态导入 */
    import('./lib3d-hero.js?v5n').then(m => m.createHero({loader: gltfLoader, url: new URL('../assets/hero/hero.glb?v5n', import.meta.url).href, scene, tier})).then(h => { hero = h; window.__libHero = h; }).catch(e => console.warn('角色加载失败', e));
  }
  /* 反射：只渲染角色（HERO_LAYER），用低分辨率平面反射贴到现有玻璃 / 抛光地面上 */
  const GLASS_PLANES = [   /* 场景里现有的大块玻璃（离线从 scene.glb GLASS 组算出） */
    {P: [15.415, 2.6, -8.9], N: [1, 0, 0], min: [15.3, 1.0, -11.25], max: [15.55, 4.2, -6.55]},      /* 主厅 ↔ 展厅 深色玻璃窗（南） */
    {P: [15.415, 2.6, 0.7], N: [1, 0, 0], min: [15.3, 1.0, -1.45], max: [15.55, 4.2, 2.85]},         /* 主厅 ↔ 展厅 深色玻璃窗（北） */
    {P: [-11.405, 5.85, -1.3], N: [1, 0, 0], min: [-11.5, 5.3, -13.05], max: [-11.3, 6.4, 10.45]},   /* 二层回廊玻璃栏板（西侧） */
    {P: [0.6, 5.85, 10.395], N: [0, 0, 1], min: [-11.45, 5.3, 10.3], max: [12.65, 6.4, 10.5]},       /* 二层回廊玻璃栏板（北侧） */
    {P: [-13.2, 5.85, -13.0], N: [0, 0, 1], min: [-15.05, 5.3, -13.1], max: [-11.35, 6.4, -12.9]},   /* 二层回廊玻璃栏板（南端） */
    {P: [-15.0, 6.9, -3.0], N: [1, 0, 0], min: [-15.1, 6.05, -12.75], max: [-14.9, 7.75, 6.75]}      /* 二层西墙深色玻璃窗 */
  ].map(g => ({P: new THREE.Vector3(...g.P), N: new THREE.Vector3(...g.N), box: new THREE.Box3(new THREE.Vector3(...g.min), new THREE.Vector3(...g.max))}));
  const RQ = HIGH ? {g: 0.5, gCap: 1024, f: 0.35, fCap: 512} : {g: 0.4, gCap: 768, f: 0, fCap: 0};   /* 手机：只做玻璃，地面反射关掉 */
  const mkRT = (mip) => { const r = new THREE.WebGLRenderTarget(4, 4, {type: THREE.HalfFloatType, depthBuffer: true, stencilBuffer: false});
    if (mip) { r.texture.generateMipmaps = true; r.texture.minFilter = THREE.LinearMipmapLinearFilter; } return r; };
  const rtG = REFL ? mkRT(false) : null, rtF = REFL && RQ.f > 0 ? mkRT(true) : null;
  window.__libRefl = {rtG, rtF, U, renderer};
  U.rTex.value = rtG ? rtG.texture : null; U.fTex.value = rtF ? rtF.texture : null;
  const vcam = new THREE.PerspectiveCamera(); vcam.layers.set(HERO_LAYER);
  const _v = new THREE.Vector3(), _t = new THREE.Vector3(), _la = new THREE.Vector3(), _rm = new THREE.Matrix4(), _cp = new THREE.Vector3(), _fr = new THREE.Frustum(), _pm = new THREE.Matrix4();
  const _clear = new THREE.Color();
  function sizeRT(rt, k, cap) {
    let rw = Math.round(w * dpr * k), rh = Math.round(h * dpr * k);
    const m = Math.max(rw, rh); if (m > cap) { rw = Math.round(rw * cap / m); rh = Math.round(rh * cap / m); }
    if (rt.width !== rw || rt.height !== rh) rt.setSize(Math.max(2, rw), Math.max(2, rh));
  }
  /* 按 three/examples Reflector 的做法求镜像相机；只渲染角色层，背景透明 */
  function renderMirror(rt, P, N, texMat) {
    camera.updateMatrixWorld(); _cp.setFromMatrixPosition(camera.matrixWorld);
    _v.subVectors(P, _cp); if (_v.dot(N) > 0) return false;
    _v.reflect(N).negate().add(P);
    _rm.extractRotation(camera.matrixWorld);
    _la.set(0, 0, -1).applyMatrix4(_rm).add(_cp);
    _t.subVectors(P, _la).reflect(N).negate().add(P);
    vcam.position.copy(_v); vcam.up.set(0, 1, 0).applyMatrix4(_rm).reflect(N); vcam.lookAt(_t);
    vcam.far = camera.far; vcam.near = camera.near; vcam.updateMatrixWorld(); vcam.projectionMatrix.copy(camera.projectionMatrix);
    texMat.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(vcam.projectionMatrix).multiply(vcam.matrixWorldInverse);
    const bg = scene.background, ca = renderer.getClearAlpha(); renderer.getClearColor(_clear);
    scene.background = null; renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, vcam); renderer.setRenderTarget(null);
    scene.background = bg; renderer.setClearColor(_clear, ca);
    return true;
  }
  function updateReflections() {
    U.rOn.value = 0; U.fOn.value = 0;
    if (!REFL || !reflOn || !hero || !hero.root.visible) return;
    const hp = hero.root.position; U.rHero.value.copy(hp);
    _cp.setFromMatrixPosition(camera.matrixWorld);
    _pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); _fr.setFromProjectionMatrix(_pm);
    /* 玻璃：选一块离角色最近、角色在其正面 10 m 内、且在视野里的 */
    let best = null, bd = 1e9;
    const hc = _t.set(hp.x, hp.y + 1.0, hp.z);
    for (const g of GLASS_PLANES) {
      let n = g.N, dC = _v.subVectors(_cp, g.P).dot(n);
      if (Math.abs(dC) < 0.05) continue;
      const sgn = dC > 0 ? 1 : -1;
      const dH = _v.subVectors(hc, g.P).dot(n) * sgn;
      if (dH < 0.15 || dH > 10) continue;
      const cl = g.box.clampPoint(hc, new THREE.Vector3()); if (cl.distanceTo(hc) > 10) continue;
      if (!_fr.intersectsBox(g.box)) continue;
      if (dH < bd) { bd = dH; best = {g, sgn}; }
    }
    if (best && rtG) {
      sizeRT(rtG, RQ.g, RQ.gCap);
      const N = best.g.N.clone().multiplyScalar(best.sgn);
      if (renderMirror(rtG, best.g.P, N, U.rMat.value)) {
        U.rOn.value = 1; U.rN.value.copy(best.g.N); U.rP.value.copy(best.g.P); U.rMin.value.copy(best.g.box.min); U.rMax.value.copy(best.g.box.max);
      }
    }
    /* 地面：只在高档、低头看地面、站在地上时渲染 */
    if (rtF && heroS.grounded && heroS.pitch < -0.12 && Math.abs(_cp.y - heroS.floorY) < 3) {
      sizeRT(rtF, RQ.f, RQ.fCap);
      if (renderMirror(rtF, _v.set(hp.x, heroS.floorY, hp.z), new THREE.Vector3(0, 1, 0), U.fMat.value)) { U.fOn.value = 1; U.fY.value = heroS.floorY; }
    }
  }
  /* 角色光照随区域微调（资料室偏暗，展厅偏亮） */
  function heroLight() {
    const x = heroS.x;
    if (x < -15.3) hero.setLight(0.72, 0.36); else if (x > 15.4) hero.setLight(0.95, 0.46); else if (heroS.footY > 4) hero.setLight(0.62, 0.32); else hero.setLight(0.85, 0.42);
  }

  /* v6k 反射智能更新：按相机角速度 / 线速度决定反射 RT 要不要重渲。
     快速转视角或快速移动 → 每帧；慢速 → 隔帧（上一张 RT 连同它的投影矩阵一起复用，位置仍对得上）；
     静止 → 画面不变，但角色有待机动作，所以不完全停掉，每 4 帧（静止时 ~20 帧 → ~5 次/秒）更新一次 */
  const REFL_FAST_W = 1.2, REFL_FAST_V = 2.0;   /* rad/s、m/s */
  let reflForce = true, reflN = 0;
  const _rq0 = new THREE.Quaternion(), _rp0 = new THREE.Vector3(NaN, 0, 0);
  function reflDue(dt) {
    const q = camera.quaternion, p = camera.position;
    let need;
    if (reflForce || !(dt > 0) || isNaN(_rp0.x)) need = true;
    else {
      const ang = 2 * Math.acos(Math.min(1, Math.abs(_rq0.dot(q)))), lin = _rp0.distanceTo(p);
      const w = ang / dt, v = lin / dt;
      if (w > REFL_FAST_W || v > REFL_FAST_V) need = true;
      else if (ang > 1e-6 || lin > 1e-5) need = (reflN % 2) === 0;
      else need = (reflN % 4) === 0;
    }
    _rq0.copy(q); _rp0.copy(p); reflN++; reflForce = false;
    return need;
  }
  let time = 0;
  function render(dt) {
    if (!archiveLoaded && (camera.position.x < -10 || WALL_DBG)) ensureArchiveLoaded();
    if (hero && heroS.set) { heroLight(); hero.update(dt, heroS, camera); }
    if (reflDue(dt)) updateReflections();   /* 只读 camera.position / quaternion，不提前 updateMatrixWorld（保持 tickFolia 等的原有时序） */
    time += dt;
    U.mbT.value = time;
    dust.rotation.y = Math.sin(time * 0.05) * 0.03;
    grade.uniforms.uTime.value = (time * 60) % 1000;
    floaters.forEach(fl => { fl.o.position.y = fl.y + Math.sin(time * 1.1 + fl.ph) * 0.025; fl.o.rotation.y = fl.yaw + Math.sin(time * 0.45 + fl.ph) * 0.28; });
    tickFolia(dt);
    wallpaper.tick(dt);
    screenVideo.tick();
    if (ring.visible) ringMat.opacity = 0.75 + Math.sin(time * 4) * 0.25;
    adapt(dt);
    wallUpdate();
    composer.readBuffer = msRT; composer.writeBuffer = postRT;   /* v6s：固定顺序，场景永远进 MSAA 目标 */
    composer.render(dt);
  }
  function animInView() { return folSeen; }
  function takeDirty() { const d = sceneDirty; sceneDirty = false; return d; }
  function busy() { return wallpaper.busy() || folFade.length > 0; }   /* v6m：壁纸转场中（且在视野里）/ 封面渐入中 → 主循环保持 60 帧（不超过） */
  window.__libWP = wallpaper.dbg;
  window.__libSV = screenVideo.dbg;

  /* ================= 行走：地面高度 + 碰撞（布局同第一版） ================= */
  const PLAT_Y = 0.8, STEP_Z0 = -13, STEP_D = 0.6, STEP_H = 0.2, PZ0 = STEP_Z0 - STEP_D * 4;
  const ST = {x: 0, z: -11.3, w: 5.2, d: 2.2, h: 0.3};
  const GW_Z = -27.3, LW = -15.2, FX = 15.4;
  const SR = {x0: -27, z0: -9, z1: 6}, EX = {x1: 29, z0: -12, z1: 3.4}, EXS = {z0: -12, z1: 3}, DOOR = {z0: -6, z1: -2};
  const obstacles = meta.obstacles;
  /* v5aa：长桌已拿掉，它的碰撞盒挪到远处作废（不删，免得后面按序号引用的高度表错位） */
  obstacles.forEach(o => { if (Math.abs(o[0] + 25.1) < 0.01 && Math.abs(o[1] + 16.9) < 0.01 && Math.abs(o[2] + 9.1) < 0.01) { o[0] = o[1] = o[2] = o[3] = 1e4; } });
  obstacles.forEach(o => { if (Math.abs(o[0] + 26.6) < 0.01 && Math.abs(o[1] + 25.2) < 0.01 && Math.abs(o[2] + 8.55) < 0.01) { o[0] = o[1] = o[2] = o[3] = 1e4; } });   /* v5ae：资料室角落木箱 */
  const R = 0.3;
  /* v4：楼梯 + 二层回廊（楼板顶 MY=5.3）。地面高度与当前高度 cur 有关：楼下 / 楼上分开判断 */
  const STR = meta.stair || {x0: 12.62, x1: 13.73, z0: 4.0, z1: 10.4, n: 27, top: 5.3};
  const MY = (meta.mz && meta.mz.y) || 5.3, MZX = -11.4, MZZ = 10.4;
  const UPOBS = [[-14.3, -13.2], [-14.3, -5.5], [-14.3, 3.5], [-14.3, 10.5], [14.3, 10.5]].map(p => [p[0] - 0.5, p[0] + 0.5, p[1] - 0.5, p[1] + 0.5]);
  const SDOOR = {z0: -3.925, z1: 1.925, x: -15.45};   /* 资料室门洞（v4：与实际洞口一致） */
  const inStairBand = x => x >= STR.x0 + R && x <= STR.x1 - R;
  function stairY(z) {
    const g = (STR.z1 - STR.z0) / (STR.n - 1);
    return Math.min(STR.n - 1, Math.max(1, Math.ceil((z - STR.z0) / g))) * STR.top / STR.n;
  }
  function floorUp(x, z) {
    if (z > STR.z1 && z <= 13.7 && inStairBand(x)) return MY;   /* 楼梯口 */
    const left = x >= -14.3 && x <= MZX - 0.05 - R && z >= -13 + 0.05 + R && z <= 13.7;
    const front = z >= MZZ + 0.05 + R && z <= 13.7 && x >= -14.3 && x <= 14.4;
    if (!left && !front) return null;
    for (let i = 0; i < UPOBS.length; i++) { const o = UPOBS[i]; if (x > o[0] - R && x < o[1] + R && z > o[2] - R && z < o[3] + R) return null; }
    return MY;
  }
  function floorGround(x, z) {
    if (x >= -14.6 && x <= 14.6 && z >= STEP_Z0 && z <= 13.6) {
      if (x > 12.6 && z >= EXS.z0 && z <= EXS.z1) return STEP_H * Math.min(4, Math.ceil((x - 12.6) / STEP_D));
      if (Math.abs(x - ST.x) < ST.w / 2 && Math.abs(z - ST.z) < ST.d / 2) return ST.h;
      return 0;
    }
    if (x >= -14.6 && x <= 14.6 && z < STEP_Z0 && z >= PZ0) return STEP_H * Math.min(4, Math.ceil((STEP_Z0 - z) / STEP_D));
    if (x >= -13.7 && x <= 13.7 && z < PZ0) {
      const lim = GW_Z + 0.85 + R + Math.max(0, Math.abs(x) - 8) * (2.1 / 6.2);
      if (z < lim) return null;
      return PLAT_Y;
    }
    if (x < -14.6 && x >= SR.x0 + 0.9 && z >= SR.z0 + R && z <= SR.z1 - R) {
      if (x > SDOOR.x - R && (z < SDOOR.z0 + R || z > SDOOR.z1 - R)) return null;
      return 0;
    }
    if (x > 14.6 && x <= EX.x1 - 0.9 && z >= EX.z0 + R && z <= EX.z1 - R) {
      if (x < FX + 0.4 + R && (z < DOOR.z0 + R || z > DOOR.z1 - R)) {
        if (x <= 15.0 && z >= EXS.z0 && z <= EXS.z1) return PLAT_Y;
        return null;
      }
      return PLAT_Y;
    }
    return null;
  }
  function floorAt(x, z, cur) {
    cur = cur || 0;
    /* 楼梯（含两侧扶手 / 斜梁占位） */
    if (z > STR.z0 && z <= STR.z1 && x > STR.x0 - R && x < STR.x1 + R) return inStairBand(x) ? stairY(z) : null;
    if (cur > 2.65) return floorUp(x, z);
    return floorGround(x, z);
  }
  function blocked(x, z, f) {
    if (f > 2.65) return false;   /* 楼上的柱子已在 floorUp 里处理 */
    for (let i = 0; i < obstacles.length; i++) { const o = obstacles[i]; if (x > o[0] - R && x < o[1] + R && z > o[2] - R && z < o[3] + R) return true; }
    return false;
  }
  function ok(x, z, cur) { const f = floorAt(x, z, cur); if (f === null || Math.abs(f - cur) > 0.45 || blocked(x, z, f)) return null; return f; }
  function move(x0, z0, x1, z1, cur) {
    let f = ok(x1, z1, cur); if (f !== null) return {x: x1, z: z1, y: f};
    f = ok(x1, z0, cur); if (f !== null) return {x: x1, z: z0, y: f};
    f = ok(x0, z1, cur); if (f !== null) return {x: x0, z: z1, y: f};
    return {x: x0, z: z0, y: cur};
  }
  /* v5g 跳跃 / 攀爬：障碍物顶高（离线从模型算出，0 = 柱子、高柜等不可攀） */
  const OTOP = meta.otop || [];
  const STEP = 0.45, MANTLE = 0.75, RAIL = 0.9;
  /* probe：脚在 footY 时能否站到 (x,z)。返回 null = 挡住；否则 {g: 脚下支撑高度} */
  function probe(x, z, footY, lvl, fx, fz) {
    /* v5n：楼梯两侧扶手（高 RAIL）可以翻越。扶手区 = 楼梯范围内、台阶带以外的窄条。
       脚高过扶手顶 → 下面只有一楼地面，直接落下；没过顶 → 从台阶这侧过不去；已经在扶手外侧下落 → 落到一楼，不会悬空 */
    if (z > STR.z0 && z <= STR.z1 && x > STR.x0 - R && x < STR.x1 + R) {
      const hasPrev = fx !== undefined;
      const prevBand = hasPrev && inStairBand(fx);
      const top = stairY(z) + RAIL;
      if (!inStairBand(x)) {
        const fg = floorGround(x, z);
        if (fg === null) return null;
        if (footY >= top - 0.05) return {g: fg, mantle: false};
        if (prevBand) return null;
        const prevStrip = hasPrev && fz > STR.z0 && fz <= STR.z1 && fx > STR.x0 - R && fx < STR.x1 + R && !inStairBand(fx);
        return prevStrip ? {g: fg, mantle: false} : null;
      }
      if (hasPrev && !prevBand && footY < top - 0.05) return null;   /* 从扶手外侧没过顶，不能穿过扶手上楼梯 */
    }
    let cur = footY > 3.6 ? footY : Math.min(footY, 2.6);
    if (lvl > 2.65 && footY > 2.65) cur = Math.max(cur, 2.7);
    let f = floorAt(x, z, cur);
    if (f === null && cur > 2.65) {
      /* v5n 修复：楼梯两侧（含上口平台）有扶手——以前这里被当成「回廊边缘」，楼梯上半段（脚高 > 2.65 m）稍微横移
         就会从侧面掉回一楼。现在楼梯范围内一律视为挡住。 */
      if (x > STR.x0 - R - 0.05 && x < STR.x1 + R + 0.05 && z > STR.z1 && z < STR.z1 + 0.75 && !(fx !== undefined && !inStairBand(fx) && fx > STR.x0 - R - 0.05 && fx < STR.x1 + R + 0.05 && fz > STR.z0 && fz <= STR.z1 + 0.75 && floorUp(fx, fz) === null)) return null;
      if (x > STR.x0 - R - 0.05 && x < STR.x1 + R + 0.05 && z > STR.z0 - 0.05 && z <= STR.z0) return null;
      /* 二层回廊边缘的栏杆：跳得够高就能翻下去，落到一楼 */
      const fg = floorGround(x, z);
      let pillar = false;
      for (let i = 0; i < UPOBS.length; i++) { const o = UPOBS[i]; if (x > o[0] - R && x < o[1] + R && z > o[2] - R && z < o[3] + R) pillar = true; }
      const hall = x > -14.3 && x < 14.4 && z > -13 && z < 13.7;
      /* v6l 修复：挑空正下方是一楼不可攀的柱子 / 高柜（OTOP = 0，一直顶到二层楼板）→ 这一格从二楼高度也算挡住，不能翻栏杆跳进去。
         以前这里放行：人悬在柱子上方往下掉，脚低于 2.65 m 后改按一楼判定撞上柱子返回 null，外层把落点当成上次站立的高度（二楼 5.3 m）
         瞬移回去 → 再掉 → 再瞬移，约 0.5 s 一轮，画面近处一闪一闪 */
      if (fg !== null && hall && !pillar) {
        for (let i = 0; i < obstacles.length; i++) { const o = obstacles[i]; if (!OTOP[i] && x > o[0] - R && x < o[1] + R && z > o[2] - R && z < o[3] + R) { pillar = true; break; } }
      }
      /* v5n：栏杆只在「从回廊地板跨向挑空」那一下挡人；人已经在挑空上方（正在下落）时，下面没有任何东西挡着，直接落到一楼 */
      const fromVoid = fx !== undefined && floorUp(fx, fz) === null && !(inStairBand(fx) && fz > STR.z0 - 0.05 && fz < STR.z1 + 0.75);
      if (fg !== null && hall && !pillar && (fromVoid || footY >= MY + RAIL || footY < MY - 0.1)) return {g: fg, mantle: false};
      return null;
    }
    if (f === null) return null;
    if (f > footY + STEP) return null;
    let g = f, mantle = false;
    if (f <= 2.65 && cur <= 2.65) {
      for (let i = 0; i < obstacles.length; i++) {
        const o = obstacles[i];
        if (!(x > o[0] - R && x < o[1] + R && z > o[2] - R && z < o[3] + R)) continue;
        const t = OTOP[i] || 0;
        if (!t) return null;
        if (footY >= t - 0.05) { g = Math.max(g, t); continue; }
        if (t - footY <= MANTLE) { g = Math.max(g, t); mantle = true; continue; }   /* 够得着：攀上去 */
        return null;
      }
    }
    return {g, mantle};
  }
  function stats() {
    let n = 0; scene.traverse(o => { if ((o.isMesh || o.isPoints) && o.visible) n++; });
    return {tier, dpr, meshes: n, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries, lights: lights.length, books: meta.books, perfStage, upgraded};
  }
  window.__libUpgrade = upgrade;
  function setActive(on) {
    sceneActive = !!on;
    if (sceneActive) {
      if (probeQueue.length) pumpProbes();
      if (archiveLoaded && folCoverQueue.length) folDrainCovers();
      if (archiveLoaded && posterQueue.length) drainPosters();
    }
  }
  gltf = null; crateGltf = null;   /* v6o：模型已拆进场景，放掉 GLTF 解析器缓存（原始 5 MB 二进制等），不再常驻内存 */
  return {wallScreen, screenVideo, renderer, scene, camera, render, setActive, takeDirty, busy, animInView, resize, move, floorAt, probe, stats, setHeroState, spawn: {x: 0, z: 5, yaw: 0}, cells, highlight, pickLectern, nearLectern, pickExhibit, pickFolia, nearFolia};
}
