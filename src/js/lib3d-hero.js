/* v5l 第一人称躯壳：动漫风男性角色（VRoid CC0 样例改色：黑西装 / 黑卷发 / 白皙）+ Quaternius CC0 动作（离线重定向）
   - 主相机只看见身体（layer 0），头和头发只在反射里出现（layer 3 = 反射专用）
   - 动作按真实移动速度混合：idle → walk → jog（播放速率 = 速度 / 步幅，脚不打滑）；跳跃起跳 / 下落 / 落地
   - 卡通着色（自写 toon shader，不吃场景实时灯 → 不改变烘焙场景的光照）+ 身体描边 */
import * as THREE from 'three';

export const HERO_LAYER = 3;
const EYE = new THREE.Vector3(0, -99, 0);   /* 主相机位置：第一人称时把颈口以上的背面 / 描边裁掉，避免低头时看到身体内部 */   /* 反射相机只渲染这一层 */

/* 离线测得（模型 eye 高 1.732，缩放到 1.6 米眼高后） */
const EYE_MODEL = 1.732;
const DUR = {walk: 1.3333, jog: 0.9333};
const STRIDE = {walk: 1.09 * 1.3333, jog: 6.4 * 0.9333};   /* 每个循环前进的距离（米） */

function toonMaterial(src, opts) {
  const isBlend = !!src.transparent && !/HairBack/.test(src.name || '');
  const aTest = isBlend ? 0.01 : (/HairBack/.test(src.name || '') ? 0.5 : (src.alphaTest || 0));
  const m = new THREE.ShaderMaterial({
    name: src.name,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      map: {value: src.map || null}, color: {value: src.color ? src.color.clone() : new THREE.Color(1, 1, 1)},
      alphaTest: {value: aTest}, opacity: {value: 1},
      uKeyDir: {value: new THREE.Vector3(0.35, 0.85, 0.4).normalize()},
      uKey: {value: new THREE.Color(1, 1, 1)}, uAmb: {value: new THREE.Color(1, 1, 1)}, uRim: {value: new THREE.Color(1, 1, 1)},
      uEye: {value: EYE}, uOutline: {value: opts.outline || 0}, uOutlineCol: {value: new THREE.Color(0.02, 0.02, 0.025)}
    }]),
    vertexShader: `#include <common>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <fog_pars_vertex>
uniform float uOutline;
varying vec2 vUv; varying vec3 vNw; varying vec3 vPw;
void main(){
  vUv = uv;
  #include <beginnormal_vertex>
  #include <morphnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <morphtarget_vertex>
  #include <skinning_vertex>
  if (uOutline > 0.0) transformed += normalize(objectNormal) * uOutline;
  vec4 wp = modelMatrix * vec4(transformed, 1.0);
  vPw = wp.xyz;
  vNw = normalize(mat3(modelMatrix) * objectNormal);
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`,
    fragmentShader: `#include <common>
#include <fog_pars_fragment>
uniform sampler2D map; uniform vec3 color; uniform float alphaTest; uniform float opacity; uniform float uOutline;
uniform vec3 uEye; uniform vec3 uKeyDir; uniform vec3 uKey; uniform vec3 uAmb; uniform vec3 uRim; uniform vec3 uOutlineCol;
varying vec2 vUv; varying vec3 vNw; varying vec3 vPw;
void main(){
  vec4 base = vec4(color, opacity);
  #ifdef HAS_MAP
  base *= texture2D(map, vUv);
  #endif
  if (base.a < alphaTest) discard;
  if (distance(cameraPosition, uEye) < 0.05 && vPw.y > uEye.y - 0.42 && (uOutline > 0.0 || !gl_FrontFacing)) discard;
  vec3 n = normalize(vNw); if (!gl_FrontFacing) n = -n;
  vec3 v = normalize(cameraPosition - vPw);
  float ndl = dot(n, uKeyDir);
  float lit = smoothstep(-0.02, 0.06, ndl) * 0.75 + smoothstep(0.45, 0.55, ndl) * 0.25;   /* 两段色阶 */
  float rim = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 3.0) * (0.35 + 0.65 * clamp(n.y * 0.5 + 0.5, 0.0, 1.0));
  vec3 col = base.rgb * (uAmb + uKey * lit) + uRim * rim * (0.25 + base.rgb);
  if (uOutline > 0.0) col = uOutlineCol;
  gl_FragColor = vec4(col, base.a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`,
    fog: true,
    transparent: isBlend,
    depthWrite: !isBlend,
    side: opts.outline ? THREE.BackSide : (src.side === THREE.DoubleSide ? THREE.DoubleSide : THREE.FrontSide)
  });
  m.uniforms.uEye.value = EYE;   /* merge 会克隆，重新指向共享向量 */
  if (src.map) m.defines = {HAS_MAP: ''};
  return m;
}

export async function createHero(opts) {
  const {loader, url, scene, tier} = opts;
  const LOW = tier === 'low';
  const gltf = await new Promise((res, rej) => loader.load(url, res, undefined, rej));
  const root = new THREE.Group(); root.name = 'hero';
  const model = gltf.scene;
  const S = 1.6 / EYE_MODEL;
  model.scale.setScalar(S);
  root.add(model);
  /* 统一光照参数（所有部件共享）：不用场景灯，随所在区域微调 */
  const L = {key: new THREE.Color(0.9, 0.9, 0.95), amb: new THREE.Color(0.42, 0.43, 0.47), rim: new THREE.Color(0.28, 0.32, 0.38)};
  const mats = [];
  let face = null;
  const heads = [], bodies = [];
  model.traverse(o => {
    if (!o.isMesh) return;
    o.frustumCulled = false;   /* 蒙皮包围盒不随动作更新，避免被误剔除 */
    const head = /FACE|EYE|Face_00_SKIN|HAIR|Hair/i.test(o.material.name);
    const m = toonMaterial(o.material, {});
    m.uniforms.uKey.value = L.key; m.uniforms.uAmb.value = L.amb; m.uniforms.uRim.value = L.rim;
    if (/Face_00_SKIN|Body_00_SKIN/.test(o.material.name)) { m.uniforms.color.value.multiplyScalar(1.0); }
    o.material = m; mats.push(m);
    o.layers.set(HERO_LAYER);
    if (!head) o.layers.enable(0);
    (head ? heads : bodies).push(o);
    if (o.morphTargetInfluences && o.morphTargetInfluences.length) face = o;
    /* 描边：只给身体（第一人称低头能看到的部分），头不在主视角出现 */
    if (!head && !LOW && !/Accessory/.test(o.material.name)) {
      const om = toonMaterial({name: m.name + '_ol', map: m.uniforms.map.value, color: new THREE.Color(1, 1, 1), side: THREE.FrontSide}, {outline: 0.0045});
      const ol = new THREE.SkinnedMesh(o.geometry, om);
      ol.bind(o.skeleton, o.bindMatrix); ol.frustumCulled = false; ol.layers.set(0); ol.renderOrder = -1;
      o.parent.add(ol); mats.push(om);
    }
  });
  scene.add(root);

  /* ---------- 动作 ---------- */
  const mixer = new THREE.AnimationMixer(model);
  const A = {};
  gltf.animations.forEach(c => { A[c.name] = mixer.clipAction(c); });
  ['idle', 'walk', 'jog'].forEach(k => { A[k].play(); A[k].setEffectiveWeight(0); A[k].timeScale = 0; });
  A.fall.play(); A.fall.setEffectiveWeight(0);
  A.jumpUp.setLoop(THREE.LoopOnce, 1); A.jumpUp.clampWhenFinished = true;
  A.land.setLoop(THREE.LoopOnce, 1); A.land.clampWhenFinished = true;
  A.idle.setEffectiveWeight(1); A.idle.timeScale = 1;
  const W = {idle: 1, walk: 0, jog: 0, jumpUp: 0, fall: 0, land: 0};
  const bone = n => model.getObjectByName(n);
  const head = bone('J_Bip_C_Head'), neck = bone('J_Bip_C_Neck'), spine = bone('J_Bip_C_UpperChest');

  /* ---------- 脚下的接触阴影（主视角低头可见） ---------- */
  const sc = document.createElement('canvas'); sc.width = sc.height = 128;
  const g = sc.getContext('2d'); const gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.7), new THREE.MeshBasicMaterial({map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false, fog: false}));
  blob.rotation.x = -Math.PI / 2; blob.renderOrder = 1; scene.add(blob);

  let bodyYaw = null, phase = 0, prevX = null, prevZ = null, vSm = 0, wasGround = true, landT = 9, blinkT = 2, blinkK = 0, airT = 0;
  const lerpW = (k, target, dt, rate) => { W[k] += (target - W[k]) * (1 - Math.exp(-dt * rate)); return W[k]; };
  function wrap(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }

  /* s: {x, z, footY, floorY, yaw, pitch, grounded, vy} */
  function update(dt, s, cam) {
    if (dt <= 0) dt = 1e-4;
    if (cam) EYE.copy(cam.position);
    /* 实际位移速度（含被墙挡住的情况） */
    let vx = 0, vz = 0;
    if (prevX !== null) { vx = (s.x - prevX) / dt; vz = (s.z - prevZ) / dt; }
    prevX = s.x; prevZ = s.z;
    let v = Math.hypot(vx, vz), tele = false; if (v > 12) { v = 0; vx = vz = 0; tele = true; vSm = 0; }   /* 传送 */
    vSm += (v - vSm) * (1 - Math.exp(-dt * 10));
    /* 身体朝向：跟随相机 yaw（带延迟）；移动时偏向移动方向（±75°），后退时面朝相机、倒放步伐 */
    let target = s.yaw, dir = 1;
    if (vSm > 0.3 && v > 0.05) {
      const mv = Math.atan2(-vx, -vz);   /* yaw 约定：0 = 朝 -z */
      let rel = wrap(mv - s.yaw);
      if (Math.abs(rel) > Math.PI * 0.6) { dir = -1; rel = wrap(rel - Math.PI); }
      target = s.yaw + Math.max(-1.3, Math.min(1.3, rel));
    }
    if (bodyYaw === null || tele) bodyYaw = target;
    const dy = wrap(target - bodyYaw);
    bodyYaw = wrap(bodyYaw + dy * (1 - Math.exp(-dt * 10)));
    /* 快速甩视角时身体最多落后 0.5 rad，肩膀不会扫进镜头 */
    const off = wrap(bodyYaw - target); if (Math.abs(off) > 0.5) bodyYaw = wrap(target + Math.sign(off) * 0.5);
    /* 第一人称：身体整体后移 0.14 m，低头看到胸口 / 腿 / 脚，而不是钻进脖子里 */
    const back = 0.14;
    root.position.set(s.x + Math.sin(bodyYaw) * back, s.footY, s.z + Math.cos(bodyYaw) * back);
    root.rotation.set(0, bodyYaw, 0);
    blob.position.set(s.x + Math.sin(bodyYaw) * back, (s.grounded ? s.footY : s.floorY) + 0.012, s.z + Math.cos(bodyYaw) * back);
    blob.rotation.z = bodyYaw;
    const hgt = Math.max(0, s.footY - s.floorY);
    blob.material.opacity = Math.max(0, 1 - hgt * 0.8); blob.scale.setScalar(1 + hgt * 0.4);

    /* ---------- 动作混合 ---------- */
    const ground = s.grounded;
    if (ground && !wasGround && airT > 0.12) { A.land.reset(); A.land.play(); landT = 0; }
    if (!ground && wasGround) { airT = 0; if (s.vy > 0.5) { A.jumpUp.reset(); A.jumpUp.play(); } }
    wasGround = ground;
    if (!ground) airT += dt; else landT += dt;
    const moveW = THREE.MathUtils.smoothstep(vSm, 0.08, 0.7);
    const jogF = THREE.MathUtils.smoothstep(vSm, 1.5, 3.8);
    const stride = STRIDE.walk + (STRIDE.jog - STRIDE.walk) * jogF;
    phase += dir * (vSm / stride) * dt;
    phase -= Math.floor(phase);
    A.walk.time = phase * DUR.walk; A.jog.time = phase * DUR.jog;
    /* 落地：缓冲动作只取前半段，移动中更快接回步伐 */
    const landDur = moveW > 0.3 ? 0.35 : 0.7;
    const landW = ground && landT < landDur ? (1 - landT / landDur) * 0.8 : 0;
    const airW = ground ? 0 : 1;
    const up = !ground && s.vy > 0 && A.jumpUp.isRunning();
    lerpW('jumpUp', airW && up ? 1 : 0, dt, 14);
    lerpW('fall', airW && !up ? 1 : 0, dt, 8);
    const locoW = 1 - Math.min(1, W.jumpUp + W.fall);
    lerpW('land', landW, dt, 30);
    const rest = locoW * (1 - W.land);
    A.idle.setEffectiveWeight(rest * (1 - moveW));
    A.walk.setEffectiveWeight(rest * moveW * (1 - jogF));
    A.jog.setEffectiveWeight(rest * moveW * jogF);
    A.jumpUp.setEffectiveWeight(W.jumpUp); A.fall.setEffectiveWeight(W.fall); A.land.setEffectiveWeight(W.land);
    if (!A.land.isRunning() && W.land < 0.01) A.land.stop();
    mixer.update(dt);
    /* 头随视角上下转（镜面里能看到），胸口跟一点 */
    const p = Math.max(-0.9, Math.min(0.6, s.pitch || 0));   /* 低头 / 抬头分到头、颈、胸，最多约 45°，脖子不会折 */
    if (head) head.rotateX(p * 0.32);
    if (neck) neck.rotateX(p * 0.14);
    if (spine) spine.rotateX(p * 0.05);
    /* 眨眼 */
    if (face) {
      blinkT -= dt;
      if (blinkT < 0) { blinkK += dt; const t = blinkK / 0.16; face.morphTargetInfluences[0] = t < 1 ? Math.sin(t * Math.PI) * 0.9 : 0; if (t >= 1) { blinkK = 0; blinkT = 2.2 + Math.random() * 3.5; } }
    }
  }
  function setLight(key, amb) { L.key.setScalar(key); L.amb.setScalar(amb); }
  function setVisible(v) { root.visible = v; blob.visible = v; }
  return {root, update, setLight, setVisible, get bodyYaw() { return bodyYaw; }};
}
