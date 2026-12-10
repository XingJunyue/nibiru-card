/* 3D 展台（原书库）：第一人称行走 + 拖动转头 + 虚拟摇杆；不支持时不开渲染
   本文件只管入口 / 操作 / 叠层；场景本体（three.js r171 + 后期）在 lib3d-scene.js，点「进入展台」时才按需加载。 */
(function(){
  var openBtn=document.getElementById('library-open');
  var dlg=document.getElementById('lightbox');
  var host=document.getElementById('lib3d');
  var exitBtn=document.getElementById('lib-exit');
  if(!openBtn||!dlg||!host){return;}
  var lib=null,loadingLib=null,raf=0,running=false,last=0;
  var yaw=0,pitch=0,walk={x:0,z:10},floorY=0;
  var keys={},drag=null,joy=null;
  var EYE=1.6,WALK=3.5,RUN=6.5,GRAV=22,JUMPV=Math.sqrt(2*22*1.05);
  var footY=0,vy=0,grounded=true,jumpQ=0;
  /* 设置（像游戏里的「设置 → 操控」）：存在 localStorage */
  var RMQ=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)');
  var SDEF={sensX:1,sensY:1,invertY:false,smooth:0,fov:70,dead:0.12,joyScale:1,btnScale:1,jumpKey:'KeyK',sndKey:'KeyM',gyro:false,gyroX:1,gyroY:1,gyroInvY:false,sfxWalk:true,sfxWalkV:0.6,sfxRun:true,sfxRunV:0.6,sfxJump:true,sfxJumpV:0.6,reduceMotion:!!(RMQ&&RMQ.matches)};
  var S=(function(){var o={};for(var k in SDEF){o[k]=SDEF[k];}try{var j=JSON.parse(localStorage.getItem('nibiru-settings')||'{}');for(var k2 in j){if(k2 in SDEF){o[k2]=j[k2];}}}catch(e){}return o;})();
  function saveS(){try{localStorage.setItem('nibiru-settings',JSON.stringify(S));}catch(e){}}
  function isReducedMotion(){return !!(S.reduceMotion||(RMQ&&RMQ.matches));}
  function announce(msg){if(window.__announce&&msg){window.__announce(msg);}}
  function getFocusables(root){
    if(!root){return [];}
    return Array.prototype.filter.call(root.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),summary,[tabindex]:not([tabindex="-1"])'),function(el){
      var r=el.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(el).visibility!=='hidden';
    });
  }
  function trapTab(e,root){
    if(e.key!=='Tab'||!root){return;}
    var fs=getFocusables(root);
    if(!fs.length){e.preventDefault();return;}
    var first=fs[0],last=fs[fs.length-1];
    if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
    else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
    else if(!root.contains(document.activeElement)){e.preventDefault();first.focus();}
  }
  function setBgInert(on){
    ['.wrap','aside[aria-label="联系方式"]'].forEach(function(sel){
      var n=document.querySelector(sel);if(!n){return;}
      if(on){n.setAttribute('inert','');n.setAttribute('aria-hidden','true');}
      else{n.removeAttribute('inert');n.removeAttribute('aria-hidden');}
    });
  }
  var lookDX=0,lookDY=0,setOpen=false;
  function applyLook(dt){   /* 视角平滑：拖动量按帧逐步吃掉；平滑 0 = 立即 */
    if(!lookDX&&!lookDY){return;}
    var f=S.smooth>0?1-Math.exp(-dt*(32-S.smooth*26)):1;
    var ax=lookDX*f,ay=lookDY*f;lookDX-=ax;lookDY-=ay;
    if(Math.abs(lookDX)<1e-5){lookDX=0;}if(Math.abs(lookDY)<1e-5){lookDY=0;}
    yaw+=ax;pitch=clamp(pitch+ay,-Math.PI/2.4,Math.PI/2.4);
  }
  var eyeY=EYE;
  function clamp(v,a,b){return Math.max(a,Math.min(b,v));}

  /* 画质档位：触屏/小屏 = medium（手机），其余 = high；?libq=high|medium|low 可强制 */
  function pickTier(){
    var q=(location.search.match(/[?&]libq=(high|medium|low)/)||[])[1];
    if(q){return q;}
    if(softGL()){return 'low';}
    try{localStorage.removeItem('nibiru-tier-auto');}catch(e){}
    return 'medium';   /* v5o：电脑与手机同一画质档，效果一致 */
  }

  var _soft=null;
  function softGL(){
    if(_soft!==null){return _soft;}
    _soft=false;
    try{var c=document.createElement('canvas'),g=c.getContext('webgl2')||c.getContext('webgl');
      if(g){var ext=g.getExtension('WEBGL_debug_renderer_info');var r=String(ext?g.getParameter(ext.UNMASKED_RENDERER_WEBGL):g.getParameter(g.RENDERER));
        _soft=/swiftshader|llvmpipe|software|basic render|microsoft basic/i.test(r);window.__libGPU=r;
        var lc=g.getExtension('WEBGL_lose_context');if(lc){lc.loseContext();}}
    }catch(e){}
    return _soft;
  }
  var _glOK=null;
  function webglOK(){   /* v6o：结果缓存，探测用的上下文用完立刻释放（原来每次调用都新建一个 WebGL 上下文不释放，浏览器上下文数有上限） */
    if(_glOK!==null){return _glOK;}
    try{var t=document.createElement('canvas');
      var g=t.getContext('webgl2')||t.getContext('webgl')||t.getContext('experimental-webgl');
      _glOK=!!g;
      if(g){var lc=g.getExtension('WEBGL_lose_context');if(lc){lc.loseContext();}}
    }catch(e){_glOK=false;}
    return _glOK;
  }

  /* 尝试走到 (x,z)：返回支撑高度，挡住返回 null；在地上时不能直接"攀"上高处 */
  function tryAt(x,z){
    var p=lib.probe(x,z,footY,floorY,walk.x,walk.z);
    if(!p){return null;}
    if(p.mantle&&grounded){return null;}
    return p;
  }
  /* v5n：大帧间隔（手机卡顿、切后台回来）拆成 ≤1/60 s 的子步，一帧最多走 ~0.11 m，下楼不会因为一次跨过多级台阶而「悬空掉落」 */
  function step(dt){
    var n=Math.min(8,Math.max(1,Math.ceil(dt*60-1e-6)));
    for(var i=0;i<n;i++){stepOnce(dt/n);}
  }
  function stepOnce(dt){
    if(holo.open||fol.open){lib.camera.position.set(walk.x,eyeY,walk.z);lib.camera.rotation.set(pitch,yaw,0,'YXZ');return;}
    /* 速度：键盘 = 走路（按住 Shift 跑）；摇杆 = 推得越远越快，推到底是跑步 */
    var fwd=(keys.KeyW||keys.ArrowUp?1:0)-(keys.KeyS||keys.ArrowDown?1:0);
    var str=(keys.KeyD||keys.ArrowRight?1:0)-(keys.KeyA||keys.ArrowLeft?1:0);
    var spd=0,kx=Math.hypot(fwd,str);
    if(kx>0){fwd/=kx;str/=kx;spd=(keys.ShiftLeft||keys.ShiftRight)?RUN:WALK;}
    if(joy){
      var jm=Math.min(1,Math.hypot(joy.fwd,joy.str));
      if(jm>S.dead){var t=(jm-S.dead)/(1-S.dead);var js=t*RUN;
        if(js>spd){spd=js;fwd=joy.fwd/jm;str=joy.str/jm;}}
    }
    /* v5n：水平速度带惯性——在地上直接跟随输入；在空中保持起跳时的速度，只有少量空中控制（符合抛体运动） */
    var tvx=0,tvz=0;
    if(spd>0){
      tvx=(Math.sin(yaw)*-fwd+Math.cos(yaw)*str)*spd;
      tvz=(Math.cos(yaw)*-fwd-Math.sin(yaw)*str)*spd;
    }
    if(grounded){velX=tvx;velZ=tvz;}
    else{var ac=Math.min(1,dt*(spd>0?2.5:0));velX+=(tvx-velX)*ac;velZ+=(tvz-velZ)*ac;}
    var px0=walk.x,pz0=walk.z,gr0=grounded,mant=false;
    if(velX||velZ){
      var nx=walk.x+velX*dt,nz=walk.z+velZ*dt,p;
      if((p=tryAt(nx,nz))){walk.x=nx;walk.z=nz;}
      else if((p=tryAt(nx,walk.z))){walk.x=nx;velZ=grounded?velZ:0;}
      else if((p=tryAt(walk.x,nz))){walk.z=nz;velX=grounded?velX:0;}
      else if(!grounded){velX=0;velZ=0;}
      if(p&&p.mantle){footY=p.g;vy=0;grounded=true;floorY=p.g;mant=true;}   /* 攀上桌面 / 栏杆顶 */
    }
    /* 跳跃 + 重力 */
    if(jumpQ>0){jumpQ-=dt;}
    if(jumpQ>0&&grounded){vy=JUMPV;grounded=false;jumpQ=0;sfxJumpUp();}
    var here=lib.probe(walk.x,walk.z,footY+0.001,floorY,walk.x,walk.z);
    var g=here?here.g:floorY;
    if(grounded){
      if(g>=footY-STEPDN&&g<=footY+0.46){footY=g;}else if(g<footY){grounded=false;vy=0;}
    }
    if(!grounded){
      vy-=GRAV*dt;footY+=vy*dt;
      if(footY<=g&&vy<=0){var vImp=-vy;footY=g;vy=0;grounded=true;sfxLand(vImp);}   /* v6q：真正着地的这一子步播落地声（音量按下落速度） */
    }
    if(grounded){floorY=footY;}
    sfxStep(gr0&&grounded&&!mant?Math.hypot(walk.x-px0,walk.z-pz0):-1,dt);   /* v6q：按实际走过的水平距离触发脚步；空中 / 攀爬这一步不算 */
    var targetY=footY+EYE;
    eyeY=grounded?eyeY+(targetY-eyeY)*Math.min(1,dt*14):targetY;
    lib.camera.position.set(walk.x,eyeY,walk.z);
    lib.camera.rotation.set(pitch,yaw,0,'YXZ');
    /* v5n：第一人称躯壳跟随玩家（脚踩地面；速度 / 起跳 / 落地由角色模块自己从位移和状态推算） */
    if(lib.setHeroState){lib.setHeroState(walk.x,walk.z,footY,floorY,yaw,pitch,grounded,vy);}
  }
  var STEPDN=0.46,velX=0,velZ=0;
  function jump(){jumpQ=0.15;}
  /* v6k 省电：最多 60 帧（120Hz 屏也只画 60 次，按时间累积跳帧）；静止（相机不动、没有输入 / 跳跃 / 下落）降到 ~20 帧，
     颗粒、灰尘、漂浮物、墙面封面等动画照常走（dt 按实际经过时间），一有输入立刻回到 60；页面隐藏时完全停掉 */
  var FR_ACT=1000/60,FR_IDLE=1000/20,FR_DEEP=1000/12,DEEP_AFTER=6000,idleSince=0,FR_TOL=2,frAcc=0,frSince=0,frIdle=false,actUntil=0,forceFrame=true,hidPaused=false;
  var _pc={x:NaN,y:0,z:0,a:0,b:0};
  function kick(){forceFrame=true;}
  function hasInput(){
    if(drag||joy||lookDX||lookDY||jumpQ>0||!grounded||velX||velZ||Math.abs(eyeY-(footY+EYE))>1e-4){return true;}
    for(var k in keys){if(keys[k]){return true;}}
    return false;
  }
  function loop(t){
    if(!running){return;}
    raf=requestAnimationFrame(loop);
    /* 全息窗口打开时 3D 场景静止：只在翻页 / 尺寸变化时重画一帧，GPU 空出来给输入框和动画 */
    if(holo.open||fol.open||setOpen){last=t;frAcc=0;frSince=0;if(holo.dirty){holo.dirty=false;step(0);lib.render(0.016);}return;}
    var inp=hasInput();
    if(inp){actUntil=t+300;}
    if(lib.busy&&lib.busy()){actUntil=Math.max(actUntil,t+40);}   /* v6m：壁纸转场期间按 60 帧画，停留时照常降到 ~20 帧 */
    var wasIdle=frIdle;
    frIdle=!inp&&t>actUntil;
    if(!frIdle){idleSince=0;}else if(!idleSince){idleSince=t;}
    if(lib.takeDirty&&lib.takeDirty()){forceFrame=true;}
    var el=last?t-last:FR_ACT;
    frAcc+=el;frSince+=el;last=t;
    /* v6s 省电：完全静止 6 秒后（且 Folia 封面墙不在视野里）降到 ~12 帧——只剩颗粒、灰尘、漂浮物这些很慢的动画；一有输入立刻回 60。
       强制帧（视频新帧、贴图到达等）和刚恢复输入的那一帧也不超过 60 帧：以前它们绕过限速，120Hz 屏上会叠出 60 以上的帧率 */
    var deep=frIdle&&idleSince&&t-idleSince>DEEP_AFTER&&!(lib.animInView&&lib.animInView());
    var iv=frIdle?(deep?FR_DEEP:FR_IDLE):FR_ACT;
    if(forceFrame||(inp&&wasIdle)){if(frAcc<FR_ACT-FR_TOL){return;}}
    else if(frAcc<iv-FR_TOL){return;}
    var dt=Math.min(0.1,frSince/1000);frSince=0;   /* dt = 距上一次真正画帧的实际时间，移动速度和以前一样 */
    frAcc=Math.min(Math.max(0,frAcc-iv),iv);   /* 余量留给下一帧（90Hz 等非整数倍也能稳在 60），不攒太多免得连画 */
    if(forceFrame||(inp&&wasIdle)){frAcc=0;}
    forceFrame=false;
    applyLook(dt);
    /* 从静止切回移动的第一帧：位移只按一帧算，免得把静止时 50ms 的间隔都当成「按住了」多走一截 */
    step(inp&&wasIdle?Math.min(dt,1/60):dt);
    updatePrompt();sndNear();
    var cp=lib.camera.position,cr=lib.camera.rotation;
    if(!(Math.abs(cp.x-_pc.x)<1e-5&&Math.abs(cp.y-_pc.y)<1e-5&&Math.abs(cp.z-_pc.z)<1e-5&&Math.abs(cr.x-_pc.a)<1e-6&&Math.abs(cr.y-_pc.b)<1e-6)){actUntil=t+300;frIdle=false;}
    _pc.x=cp.x;_pc.y=cp.y;_pc.z=cp.z;_pc.a=cr.x;_pc.b=cr.y;
    lib.render(dt);
    window.__libFrames=(window.__libFrames||0)+1;
  }
  document.addEventListener('visibilitychange',function(){
    if(document.hidden){if(running&&raf){cancelAnimationFrame(raf);raf=0;hidPaused=true;}sndActive();sfxHalt();return;}
    if(running){gyroRearm();sndActive();sfxWake();}   /* v6p：回到前台：重启陀螺仪、续播大屏视频 */
    if(hidPaused){hidPaused=false;if(running&&!raf){last=0;frAcc=0;frSince=0;forceFrame=true;raf=requestAnimationFrame(loop);}}
  });
  function startLoop(){
    if(running||!lib){return;}
    running=true;last=0;frAcc=0;frSince=0;forceFrame=true;hidPaused=false;
    if(lib.setActive){lib.setActive(true);}
    joyEl.style.display=COARSE?'':'none';jumpEl.style.display=COARSE?'':'none';gearEl.style.display=exhEl.style.display=sndEl.style.display='';sndNearOn=null;sndEl.classList.add('is-far');applyS();
    raf=requestAnimationFrame(loop);
    gyroRearm();   /* v6p：场景就绪后重挂陀螺仪监听（重启传感器） */
    sndActive();sfxLoad();sfxWake();sndNear(true);
    if(!host.querySelector('.lib-hint')){
      var h=document.createElement('div');h.className='lib-hint';
      var isTouch=('ontouchstart' in window)||navigator.maxTouchPoints>0;
      var span=document.createElement('span');
      span.textContent=isTouch?'左摇杆移动 · 右拖屏转视角 · 走到台子前轻触查看展品':'点击画面锁定鼠标 · 鼠标转视角 · WASD 移动 · Shift 跑 · '+keyName(S.jumpKey)+' 跳 · E 查看展品 / 打开 Folia · '+keyName(S.sndKey)+' 大屏声音（大屏附近）· Esc 松开鼠标';
      h.appendChild(span);
      var x=document.createElement('button');x.className='lib-hint__close';x.type='button';x.textContent='×';x.setAttribute('aria-label','收起提示');
      h.appendChild(x);
      host.appendChild(h);
      var tog=document.createElement('button');tog.className='lib-hint-toggle';tog.type='button';tog.textContent='?';tog.setAttribute('aria-label','显示操作提示');
      tog.style.display='none';   /* v5k：问号键去掉（操作说明在设置面板里） */
      function hideHint(){h.classList.add('is-hide');}
      function showHint(){h.classList.remove('is-hide');tog.style.display='none';}
      x.addEventListener('click',function(e){e.stopPropagation();hideHint();});
      tog.addEventListener('click',function(e){e.stopPropagation();showHint();});
      ['pointerdown','touchstart','mousedown'].forEach(function(ev){x.addEventListener(ev,function(e){e.stopPropagation();});tog.addEventListener(ev,function(e){e.stopPropagation();});});
      hideHint();
    }
  }
  function stop(){
    running=false;hidPaused=false;sfxHalt();
    if(raf){cancelAnimationFrame(raf);raf=0;}
    if(lib&&lib.setActive){lib.setActive(false);}
  }
  /* v6o 尺寸：任何时候宽或高变了都按容器实际尺寸重设（旧版手机上「只改高度就不 resize」：安卓转屏时宽先到位、高稍后才稳定，
     后到的高度被忽略 → 画布停在旧高度，半边露出底色发黑）。画布样式固定 100% 铺满（不再写 inline px），
     转屏瞬间最多拉伸一帧、绝不露底；ResizeObserver + 转屏后多次复测（100/350/800/1500 ms）兜住尺寸迟到。
     手机输入密钥（键盘弹出）只改高度时仍不重建，避免键盘一弹画面闪一下。 */
  var COARSE=window.matchMedia&&window.matchMedia('(pointer: coarse)').matches;
  var lastW=0,lastH=0;
  function curSize(){return [host.clientWidth>0?host.clientWidth:window.innerWidth,host.clientHeight>0?host.clientHeight:window.innerHeight];}
  function typing(){var a=document.activeElement;return !!(a&&(a.tagName==='INPUT'||a.tagName==='TEXTAREA'));}
  function fitCanvas(){var c=lib&&lib.renderer&&lib.renderer.domElement;if(c&&(c.style.width||c.style.height)){c.style.width='';c.style.height='';}}
  function onResize(force){
    if(!lib){return;}
    var s=curSize();
    if(!s[0]||!s[1]){return;}
    if(!force&&s[0]===lastW&&s[1]===lastH){return;}
    if(!force&&COARSE&&lastW&&s[0]===lastW&&typing()){return;}
    lastW=s[0];lastH=s[1];lib.resize(s[0],s[1]);fitCanvas();kick();   /* kick：下一帧（≤16 ms，早于下次合成）立刻重画，不等静止时的 20 帧节拍 */
    if(holo.open||fol.open){holo.dirty=true;}
  }
  var rzT=null,rzSet=[];
  function schedResize(ms){clearTimeout(rzT);rzT=setTimeout(function(){onResize(false);},ms);}
  function settleResize(){   /* 转屏：尺寸可能分几次到位，多测几次（尺寸没变时 onResize 直接返回，不重建） */
    rzSet.forEach(clearTimeout);rzSet=[100,350,800,1500].map(function(ms){return setTimeout(function(){onResize(false);},ms);});
  }
  window.addEventListener('resize',function(){schedResize(120);});
  window.addEventListener('orientationchange',settleResize);
  if(screen.orientation&&screen.orientation.addEventListener){screen.orientation.addEventListener('change',settleResize);}
  if(window.visualViewport){window.visualViewport.addEventListener('resize',function(){schedResize(150);});}
  if(window.ResizeObserver){new ResizeObserver(function(){if(lib&&document.body.classList.contains('lib-open')){schedResize(40);}}).observe(host);}

  /* 过场视频：先展示轻量的 poster 图，仅在加载超过 600ms 时才拉取过场视频，避免快网下白白传输 876 KB */
  var VIDEO_SRC='assets/video/lib-enter.mp4?v1',VIDEO_POSTER='assets/video/lib-enter-poster.jpg?v1';
  var introVid=null,introVidT=0,loadTimeout=0;
  function getIntroVideo(){
    if(introVid){return introVid;}
    var v=document.createElement('video');
    v.className='lib-video';
    v.muted=true;v.defaultMuted=true;v.setAttribute('muted','');
    v.loop=true;v.playsInline=true;v.setAttribute('playsinline','');v.setAttribute('webkit-playsinline','');
    v.setAttribute('disablepictureinpicture','');v.setAttribute('aria-hidden','true');
    v.preload='none';v.poster=VIDEO_POSTER;
    introVid=v;return v;
  }
  function startIntroVideo(v){
    clearTimeout(introVidT);
    if(isReducedMotion()){return;}
    introVidT=setTimeout(function(){
      if(isReducedMotion()||!v||v!==introVid||!document.body.classList.contains('lib-open')||lib){return;}
      if(!v.getAttribute('src')){v.src=VIDEO_SRC;}
      try{v.currentTime=0;}catch(e2){}
      var pp=v.play();if(pp&&pp.catch){pp.catch(function(){});}
    },4000);
  }
  function stopIntroVideo(){
    clearTimeout(introVidT);introVidT=0;
    if(!introVid){return;}
    try{introVid.pause();}catch(e){}
    introVid.removeAttribute('src');try{introVid.load();}catch(e){}
    introVid=null;
  }

  /* v6o 进入可靠性：任何一步失败（模块 / 贴图 / 模型加载失败、60 s 无进展、加载中显卡上下文丢失且 4 s 内没恢复、页面被浏览器杀掉重载）
     → 不再停在「加载超时 / 返回主页」或悄悄留在主页，而是自动重进（同画质，只是贴图并发更保守），最多 2 次；还不行才给「重试」按钮。 */
  var RETRY_MAX=2;
  if(history.state&&history.state.nibiruLib){try{history.replaceState(null,'');}catch(e){}}   /* 刷新后残留的「空间」历史记录清掉，进入时再压新的 */
  openBtn.addEventListener('pointerdown',function(){window.__libPress=Date.now();},{passive:true});   /* 给 PWA 自动刷新看：刚按下「进入」就先别刷 */
  function ssGet(k){try{return sessionStorage.getItem(k);}catch(e){return null;}}
  function ssSet(k,v){try{if(v===null){sessionStorage.removeItem(k);}else{sessionStorage.setItem(k,v);}}catch(e){}}
  function retryCount(){return +ssGet('nibiru-lib-retry')||0;}
  function retryEnter(why,force){
    var n=retryCount();
    if(!force&&n>=RETRY_MAX){return false;}
    ssSet('nibiru-lib-retry',String(force?1:n+1));ssSet('nibiru-lib-safe','1');ssSet('nibiru-lib-entering',null);
    console.warn('3D 重新进入：'+why);
    location.replace(location.pathname+(location.search?location.search+'&':'?')+'libgo=1'+location.hash);return true;
  }
  /* v6c/v6o：上次点「进入」后页面没走到加载完成就没了（内存不够崩掉、浏览器自动重载回主页）→ 自动重进（最多 2 次） */
  var autoGo=false;
  (function(){
    var t=+ssGet('nibiru-lib-entering')||0;ssSet('nibiru-lib-entering',null);
    if(t&&Date.now()-t<180000){var n=retryCount();if(n<RETRY_MAX){ssSet('nibiru-lib-retry',String(n+1));ssSet('nibiru-lib-safe','1');autoGo=true;}}
  })();
  if(/[?&]libgo=1/.test(location.search)){
    try{history.replaceState(null,'',location.pathname+location.search.replace(/[?&]libgo=1/,'').replace(/^&/,'?')+location.hash);}catch(e){}
    autoGo=true;
  }
  if(autoGo){setTimeout(function(){if(!document.body.classList.contains('lib-open')){openBtn.click();}},300);}

  /* 场景模块预取：手指按下 / 鼠标移上「进入」时就开始下载 three.js + 场景脚本，点下去时已在路上（只下载、不建场景） */
  var sceneMod=null;
  function getSceneMod(){if(!sceneMod){sceneMod=import('./lib3d-scene.js?v7a');sceneMod.catch(function(){sceneMod=null;});}return sceneMod;}
  ['pointerdown','touchstart','mouseenter','focus'].forEach(function(ev){
    openBtn.addEventListener(ev,function(){if(!lib&&webglOK()){getSceneMod().catch(function(){});}},{passive:true,once:true});
  });

  /* 返回手势：进空间时压一条历史记录。加载中按返回 → 忽略（不打断加载）；加载完按返回 = 退出空间回主页（不再直接离开网站） */
  var popIgnore=0;
  function pushLib(){
    if(popIgnore&&Date.now()-popIgnore<1000){setTimeout(pushLib,60);return;}
    popIgnore=0;
    if(!(history.state&&history.state.nibiruLib)){try{history.pushState({nibiruLib:1},'');}catch(e){}}
  }
  window.addEventListener('popstate',function(){
    if(popIgnore){popIgnore=0;return;}
    if(!document.body.classList.contains('lib-open')){return;}
    if(!lib){try{history.pushState({nibiruLib:1},'');}catch(e){}return;}
    exitLib(true);
  });
  var savedScroll=0;
  function exitLib(fromPop){
    clearInterval(loadTimeout);loadTimeout=0;stopIntroVideo();
    unlockMouse();closeSet(true);closeHolo(true);closeFolia(true);folSend('pause');if(np.el){np.el.classList.remove('is-on');}
    if(lib&&lib.wallScreen){lib.wallScreen.setActive(false);}
    document.body.classList.remove('lib-open');document.documentElement.classList.remove('lib-on');setBgInert(false);stop();window.scrollTo(0,savedScroll);
    gyroDetach();sndActive();   /* v6p：离开空间：摘掉陀螺仪监听、暂停大屏视频 */
    if(fromPop!==true&&history.state&&history.state.nibiruLib){popIgnore=Date.now();try{history.back();}catch(e){popIgnore=0;}}
    announce('已退出 3D 我的空间');
    openBtn.focus();
  }
  var stuckEl=null;
  function showStuck(l,msg){   /* 自动重进次数用完：给「重试」（重新加载并直接进入）和「返回主页」 */
    stopIntroVideo();
    l.classList.remove('lib-loading--video');l.textContent=msg;stuckEl=l;
    var re=document.createElement('button');re.className='btn btn--sm';re.type='button';re.textContent='重试';
    re.addEventListener('click',function(e){e.stopPropagation();retryEnter('手动重试',true);});
    var backBtn=document.createElement('button');backBtn.className='btn btn--sm btn--ghost';backBtn.type='button';backBtn.textContent='返回主页';
    backBtn.addEventListener('click',function(e){e.stopPropagation();exitLib();});
    l.appendChild(document.createElement('br'));l.appendChild(re);l.appendChild(backBtn);
  }

  openBtn.addEventListener('click',function(e){
    if(document.body.classList.contains('lib-open')&&(lib||loadingLib)){host.focus();return;}   /* 快速连点：第二下不再触发任何东西 */
    if(e&&e.isTrusted){ssSet('nibiru-lib-retry',null);}   /* 用户亲手点：重进次数重新计 */
    gyroEnter();   /* v6p：陀螺仪默认开，iOS 权限在这次手势里请求 */
    sfxUnlock();   /* v6q：音效的 AudioContext 在这次手势里建好 / 恢复 */
    if(stuckEl&&!lib){retryEnter('超时后再次进入',true);return;}
    savedScroll=window.scrollY;
    document.documentElement.classList.add('lib-on');
    document.body.classList.add('lib-open');
    setBgInert(true);
    announce('正在进入 3D 我的空间');
    pushLib();
    if(lib){ /* 已建好：直接继续 */
      if(window.__libLost){retryEnter('显卡上下文丢失',true);return;}
      onResize(true);startLoop();host.focus();return;
    }
    if(loadingLib||host.querySelector('.lib-loading')){host.focus();return;}
    ssSet('nibiru-lib-entering',String(Date.now()));
    /* 等待界面 = 过场视频（静音、无音轨）：加载比视频长就循环播放，比视频短就在加载完成时直接截断淡出 */
    var ld=document.createElement('div');
    ld.className='lib-loading lib-loading--video';
    var vid=getIntroVideo();
    ld.appendChild(vid);
    var bar=document.createElement('div');bar.className='lib-vbar';
    var fill=document.createElement('div');fill.className='lib-vbar__fill';
    bar.appendChild(fill);ld.appendChild(bar);
    /* 诊断信息仍保留在 DOM 里（默认隐藏，?libdiag=1 显示），方便排查 */
    var diag=document.createElement('div');
    diag.className='lib-diag';
    if(!/[?&]libdiag=1/.test(location.search)){diag.style.display='none';}
    ld.appendChild(diag);
    var st={webgl:'–',engine:'–',scene:'–',frame:'–'};
    function paintDiag(){diag.innerHTML='WebGL: '+st.webgl+'<br>引擎: '+st.engine+'<br>场景: '+st.scene+'<br>首帧: '+st.frame;}
    function setPct(p){p=Math.max(0,Math.min(100,Math.round(p)));fill.style.width=p+'%';}
    host.appendChild(ld);
    startIntroVideo(vid);
    var lastProgress=Date.now(),lostAt=0;
    clearInterval(loadTimeout);
    loadTimeout=setInterval(function(){
      var l=host.querySelector('.lib-loading');
      if(!l||l.classList.contains('is-done')||!document.body.classList.contains('lib-open')){clearInterval(loadTimeout);loadTimeout=0;return;}
      if(window.__libLost){if(!lostAt){lostAt=Date.now();}}else{lostAt=0;}
      var lost=lostAt&&Date.now()-lostAt>4000,stuck=Date.now()-lastProgress>60000;   /* v5q：60 s 无进展才算卡住（模型 / 贴图按字节报进度，慢网不会误报） */
      if(lost||stuck){
        clearInterval(loadTimeout);loadTimeout=0;
        if(retryEnter(lost?'加载中显卡上下文丢失':'加载超时')){return;}
        showStuck(l,lost?'显卡暂时不可用':'加载超时');
      }
    },1000);
    st.webgl=webglOK()?'可用':'不可用';paintDiag();
    var want3d=webglOK();   /* v5p：系统「减少动画」不再挡住 3D（Windows 关了动画效果时电脑版会掉到备用画面） */
    if(!want3d){
      st.engine='备用线';st.scene='完成';st.frame='完成';paintDiag();ssSet('nibiru-lib-entering',null);
      cssFallback('这台设备的浏览器没有开启 WebGL（3D）。请在浏览器设置里打开「使用硬件加速」后重启浏览器，再进入我的空间。');host.focus();return;
    }
    st.engine='加载中…';paintDiag();setPct(3);
    loadingLib=getSceneMod().then(function(mod){
      st.engine='完成';st.scene='贴图 0%';paintDiag();setPct(25);lastProgress=Date.now();
      return mod.createLibrary({
        host:host,
        tier:pickTier(),
        width:host.clientWidth||window.innerWidth,
        height:host.clientHeight||window.innerHeight,
        onProgress:function(p){lastProgress=Date.now();st.scene='贴图 '+Math.round(p*100)+'%';paintDiag();setPct(25+p*65);}
      });
    }).then(function(l){
      lib=l;setTimeout(syncNP,300);
      /* v6o：进场后显卡上下文丢失：先等浏览器恢复（恢复了就按当前尺寸重建并重画）；4 s 还没恢复 → 自动重新进入，不留黑屏 */
      l.renderer.domElement.addEventListener('webglcontextlost',function(){setTimeout(function(){if(window.__libLost&&document.body.classList.contains('lib-open')){retryEnter('显卡上下文丢失');}},4000);});
      l.renderer.domElement.addEventListener('webglcontextrestored',function(){onResize(true);kick();});
      if(softGL()){var sw=document.createElement('div');sw.className='lib-soft';sw.textContent='浏览器没开硬件加速（正在用 CPU 软件渲染），会非常卡。在浏览器设置 → 系统 里打开「使用图形加速 / 硬件加速」并重启浏览器。';
        sw.style.cssText='position:absolute;left:50%;top:18px;transform:translateX(-50%);max-width:min(92vw,640px);padding:10px 14px;border-radius:12px;background:rgba(18,18,20,.82);border:1px solid rgba(255,255,255,.16);color:#e8eef6;font-size:14px;line-height:1.5;z-index:20;text-align:center;cursor:pointer';
        sw.addEventListener('click',function(e3){e3.stopPropagation();sw.remove();});host.appendChild(sw);setTimeout(function(){if(sw.parentNode){sw.remove();}},15000);}
      walk.x=lib.spawn.x;walk.z=lib.spawn.z;yaw=lib.spawn.yaw||0;floorY=lib.floorAt(walk.x,walk.z)||0;footY=floorY;vy=0;grounded=true;eyeY=floorY+EYE;
      st.scene='完成';paintDiag();setPct(95);
      lib.camera.position.set(walk.x,eyeY,walk.z);lib.camera.rotation.set(pitch,yaw,0,'YXZ');
      onResize(true);
      lib.render(0.016);
      st.frame='完成';paintDiag();setPct(100);
      var l2=host.querySelector('.lib-loading');stuckEl=null;
      if(l2){l2.classList.add('is-done');setTimeout(function(){stopIntroVideo();if(l2.parentNode){l2.remove();}},650);}
      window.__libReady=true;ssSet('nibiru-lib-entering',null);ssSet('nibiru-lib-retry',null);
      if(document.body.classList.contains('lib-open')){startLoop();}
    }).catch(function(e4){
      console.error(e4);ssSet('nibiru-lib-entering',null);loadingLib=null;
      if(!lib&&retryEnter('加载失败：'+(e4&&e4.message?e4.message:e4))){return;}
      st.engine='失败:'+(e4&&e4.message?e4.message:e4);paintDiag();cssFallback('3D 加载失败：'+(e4&&e4.message?e4.message:e4)+'。刷新页面重试；仍不行请截图给我。');
    });
    host.focus();
  });
  exitBtn.addEventListener('click',exitLib);

  document.addEventListener('keydown',function(e){
    if(!document.body.classList.contains('lib-open')){return;}
    var k=e.key.toLowerCase();
    if(setOpen){
      if(e.key==='Escape'&&!binding){e.preventDefault();closeSet();}
      else if(e.key==='Tab'){trapTab(e,setEl&&setEl.querySelector('.lib-set__panel'));}
      return;
    }
    if(fol.open){
      if(e.key==='Escape'){e.preventDefault();closeFolia();}
      else if(e.key==='Tab'){trapTab(e,fol.el);}
      return;
    }
    if(holo.open){
      if(lockFor){
        if(e.key==='Escape'){e.preventDefault();hideLock();}
        else if(e.key==='Tab'){trapTab(e,holo.el&&holo.el.querySelector('.holo__lock'));}
        return;
      }
      if(e.key==='Escape'){e.preventDefault();closeHolo();}
      else if(e.key==='Tab'){trapTab(e,holo.el&&holo.el.querySelector('.holo__panel'));}
      else if(k==='arrowleft'||k==='a'){holoGo(-1);}
      else if(k==='arrowright'||k==='d'){holoGo(1);}
      return;
    }
    keys[e.code]=true;
    if(e.code===S.jumpKey){e.preventDefault();if(!e.repeat){jump();}}
    else if(e.code===S.sndKey&&!e.repeat&&lib&&sndNearOn){e.preventDefault();sndToggle();}   /* v6p：锁鼠标时也能开关大屏声音；v6q：只在大屏附近（按钮出现时）有效 */
    if(e.key==='Escape'){if(locked()||Date.now()-lockLost<400){return;}exitLib();}   /* 锁定中第一下 Esc 只松开鼠标 */
    else if((k==='e'||e.key==='Enter')&&lib&&promptOn){if(promptKind==='folia'){openFolia();}else{openHolo();}}
  });
  document.addEventListener('keyup',function(e){keys[e.code]=false;});
  window.addEventListener('blur',function(){keys={};});
  /* v5o 电脑：点击画面锁定鼠标（Pointer Lock），鼠标移动直接转视角；Esc 松开 */
  var lockLost=0;
  var plOK=!COARSE&&('requestPointerLock' in host);
  function locked(){return document.pointerLockElement===host;}
  function lockMouse(){if(plOK&&lib&&!locked()&&!holo.open&&!fol.open&&!setOpen){try{var r=host.requestPointerLock({unadjustedMovement:true});if(r&&r.catch){r.catch(function(){try{host.requestPointerLock();}catch(e2){}});}}catch(e){try{host.requestPointerLock();}catch(e3){}}}}
  function unlockMouse(){if(locked()){try{document.exitPointerLock();}catch(e){}}}
  var cross=document.createElement('div');cross.className='lib-cross';
  cross.style.cssText='position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:999px;background:rgba(255,255,255,.75);box-shadow:0 0 0 1px rgba(0,0,0,.35);pointer-events:none;z-index:4;display:none';
  host.appendChild(cross);
  document.addEventListener('pointerlockchange',function(){var on=locked();cross.style.display=on?'':'none';if(!on){keys={};lockLost=Date.now();}});
  document.addEventListener('mousemove',function(e){
    if(!locked()||holo.open||fol.open||setOpen){return;}
    var mx=e.movementX||0,my=e.movementY||0;
    if(Math.abs(mx)>300||Math.abs(my)>300){return;}   /* 个别浏览器锁定瞬间会给一次异常大的位移 */
    lookDX-=mx*0.0022*S.sensX;
    lookDY-=my*0.0022*S.sensY*(S.invertY?-1:1);
  });
  /* 鼠标拖动转头（桌面）/ 按钮以外任意处拖动（触屏） */
  var tap=null;
  host.addEventListener('pointerdown',function(e){
    if(e.target.tagName==='CANVAS'||(locked()&&e.target===host)){tap={x:e.clientX,y:e.clientY,t:Date.now()};}
  });
  host.addEventListener('pointerup',function(e){
    if(!tap||!lib||holo.open||fol.open||(e.target.tagName!=='CANVAS'&&!(locked()&&e.target===host))){tap=null;return;}
    var moved=Math.hypot(e.clientX-tap.x,e.clientY-tap.y),dt=Date.now()-tap.t;tap=null;
    if(plOK&&!locked()){lockMouse();return;}
    if(!locked()&&(moved>10||dt>450)){return;}
    var r=host.getBoundingClientRect();
    var nx=(e.clientX-r.left)/r.width*2-1,ny=-((e.clientY-r.top)/r.height*2-1);
    if(locked()){nx=0;ny=0;}   /* 锁定时以准星（屏幕中心）为准 */
    var hitId=lib.pickExhibit?lib.pickExhibit(nx,ny):null;
    if(hitId){var ex=exData()[hitId];if(ex&&(ex.link||ex.lock)){openExhibit(hitId);return;}}
    if(lib.pickFolia&&eyeY<3&&lib.pickFolia(nx,ny)){openFolia();return;}
    if(lib.pickLectern(nx,ny)){openHolo();}
  });
  host.addEventListener('pointerdown',function(e){
    if(plOK&&e.pointerType==='mouse'&&locked()){return;}   /* v5w：锁定失败（如 Esc 后 1 秒内再点）时退回鼠标拖动，不会“失灵” */
    if(drag&&e.pointerType!=='mouse'){return;}   /* v5w：已有一根手指在转视角时，第二根手指不抢走控制 */
    /* v6a：触屏不再限右半屏，摇杆、跳跃等按钮以外的空白处都能拖动转视角（按钮自己接管触摸，target 不是画布） */
    if(e.target===host||e.target.tagName==='CANVAS'){
      drag={id:e.pointerId,x:e.clientX,y:e.clientY};
      host.setPointerCapture(e.pointerId);
      e.preventDefault();
    }
  });
  host.addEventListener('pointermove',function(e){
    if(!drag||e.pointerId!==drag.id){return;}
    var base=e.pointerType==='mouse'?0.0035:0.0045;
    lookDX+=(e.clientX-drag.x)*base*S.sensX;
    lookDY+=(e.clientY-drag.y)*base*S.sensY*(S.invertY?-1:1);
    drag.x=e.clientX;drag.y=e.clientY;
    e.preventDefault();
  });
  host.addEventListener('pointerup',function(e){if(drag&&e.pointerId===drag.id){drag=null;}});
  host.addEventListener('pointercancel',function(e){if(drag&&e.pointerId===drag.id){drag=null;}});
  host.addEventListener('lostpointercapture',function(e){if(drag&&e.pointerId===drag.id){drag=null;}});
  /* 截图/调试用：window.__libSetView(x,z,yaw,pitch) */
  window.__libSetView=function(x,z,y,p,cy){walk.x=x;walk.z=z;yaw=y||0;pitch=p||0;if(lib){var f0=lib.floorAt(x,z,cy||0);floorY=(f0===null||f0===undefined)?(cy||0):f0;footY=floorY;vy=0;grounded=true;eyeY=floorY+EYE;lib.camera.position.set(walk.x,eyeY,walk.z);lib.camera.rotation.set(pitch,yaw,0,'YXZ');}};
  window.__libStats=function(){return lib?lib.stats():null;};
  /* 调试：按固定步长模拟行走 n 帧（不依赖帧率） */
  window.__libSim=function(fwd,str,n){var kk=keys;keys={};joy={id:-1,fwd:fwd,str:str};for(var i=0;i<n;i++){step(1/60);}joy=null;keys=kk;return window.__libPos();};
  window.__libFrame=function(n){stop();for(var i=0;i<(n||1);i++){step(0.016);lib.render(0.016);}return true;};
  window.__libSetYaw=function(y){yaw=y;};
  window.__libPos=function(){return {x:walk.x,z:walk.z,y:floorY,yaw:yaw};};
  /* ================= 展台台子 → 全息投影窗口 ================= */
  var holo={open:false,i:-1,el:null};
  var promptOn=false;
  var prompt=document.createElement('button');
  prompt.type='button';prompt.className='holo-prompt';prompt.innerHTML='<span class="holo-prompt__key">E</span><span class="holo-prompt__t">查看展品</span>';
  prompt.style.display='none';host.appendChild(prompt);
  ['pointerdown','touchstart','mousedown'].forEach(function(ev){prompt.addEventListener(ev,function(e){e.stopPropagation();});});
  prompt.addEventListener('click',function(e){e.stopPropagation();if(promptKind==='folia'){openFolia();}else{openHolo();}});
  if(('ontouchstart' in window)||navigator.maxTouchPoints>0){prompt.querySelector('.holo-prompt__key').textContent='◎';}
  var promptKind=null;
  function updatePrompt(){
    /* v5t：同一个提示键，靠近台子是「查看展品」，站在 Folia 墙前是「打开 Folia 播放器」 */
    var kind=null;
    if(lib&&!holo.open&&!fol.open&&eyeY<3){
      if(lib.nearLectern&&lib.nearLectern(walk.x,walk.z,yaw)){kind='lectern';}
      else if(lib.nearFolia&&lib.nearFolia(walk.x,walk.z,yaw)){kind='folia';}
    }
    if(kind&&kind!==promptKind){prompt.querySelector('.holo-prompt__t').textContent=kind==='folia'?'打开 Folia 播放器':'查看展品';}
    promptKind=kind;
    var on=!!kind;
    if(on!==promptOn){promptOn=on;prompt.style.display=on?'':'none';}
  }
  function exhibitsOrder(){return (lib&&lib.cells)||[];}
  function exData(){return window.NIBIRU_EXHIBITS||{};}
  function esc(t){return String(t==null?'':t).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  function buildHolo(){
    var el=document.createElement('div');el.className='holo';el.setAttribute('role','dialog');el.setAttribute('aria-modal','true');el.setAttribute('aria-label','展品全息投影');
    el.innerHTML='<div class="holo__beam"></div>'+
      '<div class="holo__panel">'+
        '<div class="holo__head"><span class="holo__brand">NIBIRU · 我的空间</span><span class="holo__slot"></span><span class="holo__count"></span><button type="button" class="holo__close" aria-label="关闭">×</button></div>'+
        '<div class="holo__body">'+
          '<button type="button" class="holo__nav holo__nav--prev" aria-label="上一件">‹</button>'+
          '<div class="holo__stage"><div class="holo__media"></div><div class="holo__info"><div class="holo__title"></div><div class="holo__note"></div><div class="holo__desc"></div><a class="holo__link" target="_blank" rel="noopener">打开作品 ↗</a><button type="button" class="holo__link holo__unlock-btn" style="display:none">🔒 输入密钥打开</button></div></div>'+
        '<form class="holo__lock" aria-label="输入密钥解锁展品" autocomplete="off"><div class="holo__lock-t">🔒 输入密钥后直达</div><input class="holo__lock-in" type="password" placeholder="密钥" aria-label="密钥"><button type="submit" class="holo__lock-ok">解锁</button><button type="button" class="holo__lock-x" aria-label="取消">×</button><div class="holo__lock-msg" role="status" aria-live="polite"></div></form>'+
          '<button type="button" class="holo__nav holo__nav--next" aria-label="下一件">›</button>'+
        '</div>'+
        '<div class="holo__map" aria-hidden="true"><div class="holo__mapin"></div></div>'+
      '</div>';
    if(window.NIBIRU_holoLiquid){try{window.NIBIRU_holoLiquid(el.querySelector('.holo__panel'),el);}catch(e){}}
    ['pointerdown','touchstart','mousedown','pointermove','pointerup'].forEach(function(ev){el.addEventListener(ev,function(e){e.stopPropagation();});});
    el.querySelector('.holo__close').addEventListener('click',function(){closeHolo();});
    el.querySelector('.holo__nav--prev').addEventListener('click',function(){holoGo(-1);});
    el.querySelector('.holo__nav--next').addEventListener('click',function(){holoGo(1);});
    el.addEventListener('click',function(e){if(e.target===el){closeHolo();}});
    /* 左右滑动翻页 */
    var sx=null,sy=0;
    var stage=el.querySelector('.holo__stage');
    stage.addEventListener('pointerdown',function(e){sx=e.clientX;sy=e.clientY;});
    stage.addEventListener('pointerup',function(e){if(sx===null){return;}var dx=e.clientX-sx,dy=e.clientY-sy;sx=null;if(Math.abs(dx)>40&&Math.abs(dx)>Math.abs(dy)){holoGo(dx<0?1:-1);}});
    /* 格位图：按书架真实布局缩小，点哪格跳哪页（键盘通过上一件/下一件和左右方向键浏览） */
    var map=el.querySelector('.holo__mapin'),cells=exhibitsOrder();
    var cols={},nCol=0;cells.forEach(function(c){if(!cols[c.col]){cols[c.col]={w:c.w,list:[]};nCol++;}cols[c.col].list.push(c);});
    var totalW=0;Object.keys(cols).forEach(function(k){totalW+=cols[k].w+0.06;});
    var x=0;
    Object.keys(cols).sort(function(a,b){return a-b;}).forEach(function(k){
      var col=cols[k];
      col.list.forEach(function(c){
        var b=document.createElement('span');b.className='holo__cell';
        b.style.left=(x/totalW*100)+'%';b.style.width=(col.w/totalW*100)+'%';
        b.style.bottom=((c.c[1]-c.h/2-1.78)/5.38*100)+'%';b.style.height=(c.h/5.38*100)+'%';
        b.title=c.id;
        b.dataset.id=c.id;
        b.addEventListener('click',function(){holoShow(cells.indexOf(c));});
        map.appendChild(b);
      });
      x+=col.w+0.06;
    });
    wireLock(el);
    host.appendChild(el);
    return el;
  }
  function holoShow(i){
    var cells=exhibitsOrder();if(!cells.length){return;}
    i=(i%cells.length+cells.length)%cells.length;holo.i=i;
    var c=cells[i],e=exData()[c.id]||null,el=holo.el;
    el.querySelector('.holo__slot').textContent='格位 '+c.id;
    el.querySelector('.holo__count').textContent=(i+1)+' / '+cells.length;
    var media=el.querySelector('.holo__media');
    media.classList.toggle('is-filled',!!(e&&e.image));
    if(e&&e.image){media.innerHTML='<div class="holo__go'+((e.link||e.lock)?' is-link':'')+'"><img alt="'+esc(e.title||c.id)+'" src="'+esc(e.image)+'"></div>';
      if(e.link||e.lock){media.firstChild.addEventListener('click',function(){openExhibit(c.id);});}}
    else{media.innerHTML='<div class="holo__empty"><div class="holo__empty-id">'+esc(c.id)+'</div><div>展位待布置</div></div>';}
    el.querySelector('.holo__title').textContent=(e&&e.title)||('展位 '+c.id);
    el.querySelector('.holo__desc').textContent=(e&&e.desc)||'这里将放入作品，内容与书架上的 '+c.id+' 格一一对应。';
    var nt=el.querySelector('.holo__note');nt.textContent=(e&&e.note)||'';nt.style.display=(e&&e.note)?'':'none';
    var a=el.querySelector('.holo__link');
    var ub=el.querySelector('.holo__unlock-btn');
    if(e&&e.link){a.href=e.link;a.textContent='打开作品 ↗';a.style.display='';a.onclick=null;if(ub){ub.style.display='none';ub.onclick=null;}}
    else if(e&&e.lock){a.removeAttribute('href');a.style.display='none';a.onclick=null;if(ub){ub.textContent='🔒 输入密钥打开';ub.style.display='';ub.onclick=function(ev){ev.preventDefault();openExhibit(c.id);};}}
    else{a.removeAttribute('href');a.style.display='none';a.onclick=null;if(ub){ub.style.display='none';ub.onclick=null;}}
    hideLock(true);
    announce('当前展品：'+((e&&e.title)||('展位 '+c.id)));
    Array.prototype.forEach.call(el.querySelectorAll('.holo__cell'),function(b){
      b.classList.toggle('is-on',b.dataset.id===c.id);
      b.classList.toggle('is-filled',!!exData()[b.dataset.id]);
    });
    var st=el.querySelector('.holo__stage');st.classList.remove('is-flip');void st.offsetWidth;st.classList.add('is-flip');
    if(lib&&lib.highlight){lib.highlight(c.id);}
    holo.dirty=true;
  }
  function holoGo(d){holoShow(holo.i+d);}
  /* 密码锁：链接用密钥（PBKDF2 → AES-GCM）加密存放，页面源码里没有明文地址 */
  var lockFor=null,lockTrigger=null,holoTrigger=null;
  function b64(s){var b=atob(s),u=new Uint8Array(b.length);for(var i=0;i<b.length;i++){u[i]=b.charCodeAt(i);}return u;}
  function decryptLink(lk,pass){
    var C=window.crypto&&window.crypto.subtle;if(!C){return Promise.reject(new Error('nocrypto'));}
    return C.importKey('raw',new TextEncoder().encode(pass),'PBKDF2',false,['deriveKey']).then(function(base){
      return C.deriveKey({name:'PBKDF2',salt:b64(lk.salt),iterations:lk.iter||150000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['decrypt']);
    }).then(function(k){return C.decrypt({name:'AES-GCM',iv:b64(lk.iv)},k,b64(lk.ct));}).then(function(buf){return new TextDecoder().decode(buf);});
  }
  function go(url){
    var w=window.open(url,'_blank','noopener');
    if(!w){var m=holo.el.querySelector('.holo__lock-msg');m.innerHTML='密钥正确 · <a href="'+esc(url)+'" target="_blank" rel="noopener">点此打开</a>';}
    else{hideLock();}
  }
  function showLock(id){
    lockTrigger=document.activeElement;
    lockFor=id;var f=holo.el.querySelector('.holo__lock');f.classList.add('is-on');holo.el.classList.add('is-locking');
    f.querySelector('.holo__lock-msg').textContent='';var inp=f.querySelector('.holo__lock-in');inp.value='';
    setTimeout(function(){inp.focus();},50);
  }
  function hideLock(silent){
    var wasOn=!!lockFor;
    if(holo.el){holo.el.querySelector('.holo__lock').classList.remove('is-on');holo.el.classList.remove('is-locking');}
    lockFor=null;
    if(wasOn&&!silent&&holo.open){
      var ret=(lockTrigger&&holo.el&&holo.el.contains(lockTrigger))?lockTrigger:(holo.el.querySelector('.holo__unlock-btn')||holo.el.querySelector('.holo__close'));
      if(ret&&ret.focus){ret.focus();}
    }
    lockTrigger=null;
  }
  function openExhibit(id){
    var e=exData()[id];if(!e){return;}
    if(e.link&&!e.lock){window.open(e.link,'_blank','noopener');return;}
    if(!e.lock){return;}
    var cached=null;try{cached=sessionStorage.getItem('nibiru-unlock-'+id);}catch(x){}
    if(cached){window.open(cached,'_blank','noopener');return;}
    if(!holo.open){openHolo();}
    var cs=exhibitsOrder();for(var q=0;q<cs.length;q++){if(cs[q].id===id){if(holo.i!==q){holoShow(q);}break;}}
    showLock(id);
  }
  function wireLock(el){
    var f=el.querySelector('.holo__lock');
    f.querySelector('.holo__lock-x').addEventListener('click',function(){hideLock();});
    f.addEventListener('keydown',function(e){
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();hideLock();return;}
      if(e.key==='Tab'){e.stopPropagation();trapTab(e,f);return;}
      e.stopPropagation();
    });
    f.addEventListener('submit',function(ev){
      ev.preventDefault();var id=lockFor,e=exData()[id];if(!e||!e.lock){return;}
      var msg=f.querySelector('.holo__lock-msg'),pass=f.querySelector('.holo__lock-in').value;
      if(!pass){msg.textContent='请输入密钥';return;}
      msg.textContent='验证中…';
      decryptLink(e.lock,pass).then(function(url){
        try{sessionStorage.setItem('nibiru-unlock-'+id,url);}catch(x){}
        msg.textContent='';go(url);
      },function(err){msg.textContent=(err&&err.message==='nocrypto')?'当前浏览器不支持解锁（需要 https）':'密钥不正确';f.querySelector('.holo__lock-in').select();});
    });
  }
  var holoOutT=0;
  function openHolo(){
    if(!lib||holo.open||fol.open){return;}
    clearTimeout(holoOutT);holoOutT=0;
    if(!holo.el){holo.el=buildHolo();}
    holoTrigger=document.activeElement;
    holo.open=true;keys={};joy=null;drag=null;unlockMouse();
    joyEl.style.display='none';jumpEl.style.display='none';gearEl.style.display=exhEl.style.display=sndEl.style.display='none';prompt.style.display='none';promptOn=false;
    holo.el.classList.remove('is-out');holo.el.classList.add('is-on');syncNP();
    if(holo.i<0){   /* 第一次打开：停在第一件已放入的作品上 */
      var cs=exhibitsOrder(),d=exData(),first=0;
      for(var q=0;q<cs.length;q++){if(d[cs[q].id]){first=q;break;}}
      holo.i=first;
    }
    holoShow(holo.i);
    var cl=holo.el.querySelector('.holo__close');if(cl){setTimeout(function(){if(holo.open&&!lockFor){cl.focus();}},30);}
  }
  function closeHolo(immediate){
    clearTimeout(holoOutT);holoOutT=0;
    if(!holo.open){if(immediate&&holo.el){holo.el.classList.remove('is-out');}return;}
    hideLock(true);
    holo.open=false;
    holo.el.classList.remove('is-on');
    if(immediate){holo.el.classList.remove('is-out');}
    else{holo.el.classList.add('is-out');holoOutT=setTimeout(function(){holoOutT=0;if(holo.el&&!holo.open){holo.el.classList.remove('is-out');}},460);}
    joyEl.style.display=COARSE?'':'none';jumpEl.style.display=COARSE?'':'none';gearEl.style.display=exhEl.style.display=sndEl.style.display='';
    if(lib&&lib.highlight){lib.highlight(null);}
    syncNP();
    if(!immediate){
      if(holoTrigger&&holoTrigger!==document.body&&host.contains(holoTrigger)&&getComputedStyle(holoTrigger).display!=='none'){holoTrigger.focus();}
      else{host.focus();}
    }
    holoTrigger=null;
  }

  /* ================= v5t Folia 墙 → 全息 Folia 播放器 =================
     iframe 嵌入 Folia 的嵌入页（只有「我喜欢的音乐」一屏，访客不登录，按歌单 id 公开读取）。
     打开时和展品全息窗口一样：场景静止、松开鼠标、隐藏摇杆；关闭时让播放器停下（postMessage）。
     本地测试可加 ?folia=http://127.0.0.1:8777 指向本地构建；缺省是线上 Folia。 */
  var FOLIA_BASE=(function(){
    var b='https://folia-player-one-kohl.vercel.app',m=/[?&]folia=([^&#]+)/.exec(location.search);
    if(m){try{var u=new URL(decodeURIComponent(m[1]));if(/^https?:$/.test(u.protocol)){b=u.origin;}}catch(e){}}
    return b;
  })();
  /* v5u：全息屏内嵌完整 Folia（访客模式 ?embed=1&pid=…：能进单曲播放页 / 歌词页）。
     FOLIA_FULL=false 时退回精简版 embed.html；?foliafull=1 / ?foliafull=0 可临时切换测试。 */
  var FOLIA_FULL=true,ffm=/[?&]foliafull=([01])/.exec(location.search);if(ffm){FOLIA_FULL=ffm[1]==='1';}
  var FOLIA_URL=FOLIA_FULL?FOLIA_BASE+'/?embed=1&pid=5160800528':FOLIA_BASE+'/embed.html?pid=5160800528&bg=transparent';
  var fol={open:false,el:null,frame:null};
  function buildFolia(){
    var el=document.createElement('div');el.className='fholo';el.setAttribute('role','dialog');el.setAttribute('aria-modal','true');el.setAttribute('aria-label','Folia 播放器全息投影');
    el.innerHTML='<div class="fholo__beam"></div>'+
      '<div class="fholo__panel">'+
        '<div class="fholo__screen"><div class="fholo__load"><i></i>正在连接 Folia…</div></div>'+
        '<div class="fholo__scan" aria-hidden="true"></div>'+
        '<div class="fholo__tools"><button type="button" class="fholo__btn fholo__close" aria-label="关闭" title="关闭（Esc）">×</button></div>'+
      '</div>';
    /* v6a：去掉「在新窗口打开 Folia」；关闭键挪到面板外（右上角留白处），不再压住 Folia 自己右上角的按钮 */
    el.appendChild(el.querySelector('.fholo__tools'));
    el.querySelector('.fholo__close').addEventListener('click',closeFolia);
    /* v6a：屏幕矮于 500px 时，让 Folia 按 500px 高排版再整体缩小，避免它的竖排标题 / 进度条 / 列表互相压住 */
    (function(scr){if(!window.ResizeObserver){return;}new ResizeObserver(function(es){var h=es[0].contentRect.height;
      var k=(h>0&&h<500)?Math.max(0.5,h/500):1;scr.style.setProperty('--fs',k.toFixed(4));}).observe(scr);})(el.querySelector('.fholo__screen'));
    el.addEventListener('click',function(e){if(e.target===el||e.target.classList.contains('fholo__beam')){closeFolia();}});
    ['pointerdown','touchstart','mousedown','wheel'].forEach(function(ev){el.addEventListener(ev,function(e){e.stopPropagation();},{passive:true});});
    host.appendChild(el);
    return el;
  }
  function openFolia(){
    if(!lib||holo.open||fol.open||setOpen){return;}
    if(!fol.el){fol.el=buildFolia();}
    if(!fol.frame){   /* 第一次打开才加载 Folia，之后保留（再开秒开） */
      var f=document.createElement('iframe');
      f.className='fholo__frame';f.title='Folia · 我喜欢的音乐';f.setAttribute('allow','autoplay; encrypted-media');
      f.setAttribute('allowtransparency','true');f.src=FOLIA_URL;
      f.addEventListener('load',function(){fol.el.classList.add('is-ready');});
      fol.el.querySelector('.fholo__screen').appendChild(f);fol.frame=f;
    }
    fol.open=true;keys={};joy=null;drag=null;unlockMouse();clearTimeout(wallT);fol.hold=false;
    joyEl.style.display='none';jumpEl.style.display='none';gearEl.style.display=exhEl.style.display=sndEl.style.display='none';prompt.style.display='none';promptOn=false;
    fol.el.classList.remove('is-out');fol.el.classList.add('is-on');
    syncNP();
    holo.dirty=true;
    var fcl=fol.el.querySelector('.fholo__close');if(fcl){setTimeout(function(){if(fol.open){fcl.focus();}},30);}
  }
  /* v5u：关闭全息屏只收起面板，iframe 保活、音乐继续放（不再「关闭即暂停」）；
     Folia 发来的播放状态显示在左上角「正在播放」小标（封面 + 歌名），点小标重新打开面板，右侧按钮暂停 / 继续。
     宿主协议：发 {type:'folia-embed',cmd:'pause'|'play'|'toggle'|'ping'}，收 {type:'folia-embed',evt:'state',playing,title,artist,cover}。
     离开展台（exitLib）时才暂停。 */
  function closeFolia(silent){
    if(!fol.open){return;}
    fol.open=false;
    fol.el.classList.remove('is-on');fol.el.classList.add('is-out');
    clearTimeout(wallT);fol.hold=true;wallT=setTimeout(function(){fol.hold=false;syncNP();},460);   /* 面板收起动画放完再挪到墙上 */
    joyEl.style.display=COARSE?'':'none';jumpEl.style.display=COARSE?'':'none';gearEl.style.display=exhEl.style.display=sndEl.style.display='';
    syncNP();
    if(!silent){host.focus();}
  }
  function folSend(cmd,extra){try{if(fol.frame&&fol.frame.contentWindow){var m={type:'folia-embed',cmd:cmd};if(extra){for(var k in extra){m[k]=extra[k];}}fol.frame.contentWindow.postMessage(m,FOLIA_BASE);}}catch(e){}}
  var np={el:null,st:null};
  /* v5z：灵动岛（液态玻璃）。收起：封面 + 音波小胶囊；点开：封面 / 歌名 / 上一首 · 暂停 · 下一首 / 词 / 进度条（可拖动）。
     点外面、点 ⌃ 或 8 秒无操作收回；换歌时自动弹开 2.5 秒。进度靠 Folia 每秒发的 time/duration。 */
  var NP_SVG={
    prev:'<svg viewBox="0 0 24 24"><path d="M6 5h2.2v14H6zM19 5.6v12.8a.9.9 0 0 1-1.4.75L9.4 12.75a.9.9 0 0 1 0-1.5l8.2-6.4A.9.9 0 0 1 19 5.6z"/></svg>',
    next:'<svg viewBox="0 0 24 24"><path d="M15.8 5H18v14h-2.2zM5 5.6v12.8a.9.9 0 0 0 1.4.75l8.2-6.4a.9.9 0 0 0 0-1.5L6.4 4.85A.9.9 0 0 0 5 5.6z"/></svg>',
    pause:'<svg viewBox="0 0 24 24"><rect x="6" y="4.5" width="3.6" height="15" rx="1.2"/><rect x="14.4" y="4.5" width="3.6" height="15" rx="1.2"/></svg>',
    play:'<svg viewBox="0 0 24 24"><path d="M7.5 4.9v14.2a1 1 0 0 0 1.52.85l11.3-7.1a1 1 0 0 0 0-1.7L9.02 4.05A1 1 0 0 0 7.5 4.9z"/></svg>',
    list:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h11M4 12h11M4 17h7"/><path d="M18 14.5v-9l3 1.2" /><circle cx="16.6" cy="16.6" r="2.2"/></svg>',
    up:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 14.5l6-6 6 6"/></svg>',
    vol:'<svg viewBox="0 0 24 24"><path d="M4 9.2h3.3L12 5.1v13.8l-4.7-4.1H4z"/><path class="w1" d="M15.2 9.1a4 4 0 0 1 0 5.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path class="w2" d="M17.6 6.6a7.6 7.6 0 0 1 0 10.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
  };
  function npFmt(t){t=Math.max(0,Math.floor(t||0));var m=Math.floor(t/60),s2=t%60;return (m<10?'0':'')+m+':'+(s2<10?'0':'')+s2;}
  function npExpand(on,ms){
    if(!np.el){return;}clearTimeout(np.t);
    np.el.classList.toggle('is-x',!!on);if(!on){npVol(false);}
    if(on){np.t=setTimeout(function(){npExpand(false);},ms||8000);}
  }
  function npBar(){
    if(!np.el||!np.st){return;}
    var st=np.st,d=st.duration||0,t=Math.min(st.time||0,d||0);
    np.el.querySelector('.lib-np__fill').style.width=(d>0?(t/d*100):0).toFixed(2)+'%';
    np.el.querySelector('.lib-np__cur').textContent=npFmt(t);
    np.el.querySelector('.lib-np__dur').textContent=d>0?npFmt(d):'--:--';
  }
  np.vol=1;
  function npVolPaint(){
    if(!np.el){return;}var v=np.vol;
    np.el.querySelector('.lib-np__vf').style.transform='scaleX('+v.toFixed(3)+')';
    np.el.querySelector('.lib-np__vk').style.left=(v*100).toFixed(2)+'%';
    np.el.querySelector('.lib-np__vn').textContent=Math.round(v*100);
    var vi=np.el.querySelector('.lib-np__vi');vi.classList.toggle('is-lo',v<0.5);vi.classList.toggle('is-mute',v<0.01);
  }
  function npVol(on){if(!np.el){return;}np.el.classList.toggle('is-vol',!!on);np.el.querySelector('.lib-np__up').setAttribute('aria-expanded',String(!!on));if(on){npVolPaint();folSend('ping');}}
  /* 下拉松手后：从灵动岛当前的位置 / 大小形变成全息屏（FLIP，只动 transform / opacity，60fps） */
  function npMorph(){
    var el=np.el,r0=el.getBoundingClientRect();
    if(!fol.el){fol.el=buildFolia();}
    fol.el.classList.add('is-morph');
    openFolia();
    var pn=fol.el.querySelector('.fholo__panel'),r1=pn.getBoundingClientRect();
    el.style.height='';el.style.removeProperty('--pk');npVol(false);
    if(!r1.width||!pn.animate){fol.el.classList.remove('is-morph');return;}
    var sx=r0.width/r1.width,sy=r0.height/r1.height,dx=(r0.left+r0.width/2)-(r1.left+r1.width/2),dy=(r0.top+r0.height/2)-(r1.top+r1.height/2);
    var ease='cubic-bezier(.32,.72,0,1)',D=500;
    /* 只动 transform / opacity；形变期间面板和残影都不做 backdrop-filter（is-morph），iframe 先藏着，落定后再淡入 */
    pn.animate([{transform:'translate('+dx.toFixed(1)+'px,'+dy.toFixed(1)+'px) scale('+sx.toFixed(4)+','+sy.toFixed(4)+')',opacity:0},
      {opacity:1,offset:0.3},{transform:'none',opacity:1}],{duration:D,easing:ease});
    var gl=document.createElement('div');gl.className='lib-np-ghost';gl.style.cssText='left:'+r0.left+'px;top:'+r0.top+'px;width:'+r0.width+'px;height:'+r0.height+'px';
    host.appendChild(gl);
    var a=gl.animate([{transform:'none',opacity:1},{opacity:0,offset:0.42},{transform:'translate('+(-dx).toFixed(1)+'px,'+(-dy).toFixed(1)+'px) scale('+(1/sx).toFixed(4)+','+(1/sy).toFixed(4)+')',opacity:0}],{duration:D,easing:ease,fill:'forwards'});
    a.onfinish=function(){gl.remove();};
    setTimeout(function(){fol.el.classList.remove('is-morph');},D+20);
  }
  function buildNP(){
    var el=document.createElement('div');el.className='lib-np';el.setAttribute('role','group');el.setAttribute('aria-label','正在播放');
    el.innerHTML='<span class="lib-np__glow" aria-hidden="true"></span>'+
      '<span class="lib-np__cover"></span><span class="lib-np__eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>'+
      '<span class="lib-np__meta"><span class="lib-np__t"></span><span class="lib-np__a"></span></span>'+
      '<button type="button" class="lib-np__b lib-np__up" data-a="vol" aria-label="音量" aria-expanded="false">'+NP_SVG.up+'</button>'+
      '<span class="lib-np__ctl">'+
        '<button type="button" class="lib-np__b" data-a="open" aria-label="打开 Folia 播放器">'+NP_SVG.list+'</button>'+
        '<button type="button" class="lib-np__b" data-a="prev" aria-label="上一首">'+NP_SVG.prev+'</button>'+
        '<button type="button" class="lib-np__b lib-np__pp" data-a="pp" aria-label="暂停">'+NP_SVG.pause+'</button>'+
        '<button type="button" class="lib-np__b" data-a="next" aria-label="下一首">'+NP_SVG.next+'</button>'+
        '<button type="button" class="lib-np__b lib-np__ly" data-a="lyrics" aria-label="歌词">词</button>'+
      '</span>'+
      '<span class="lib-np__prog"><span class="lib-np__cur">00:00</span><span class="lib-np__track"><span class="lib-np__fill"></span></span><span class="lib-np__dur">--:--</span></span>'+
      '<span class="lib-np__vol"><span class="lib-np__vi">'+NP_SVG.vol+'</span><span class="lib-np__vt"><span class="lib-np__vf"></span><span class="lib-np__vk"></span></span><span class="lib-np__vn">100</span></span>'+
      '<span class="lib-np__handle" aria-label="下拉打开 Folia"></span>';
    el.addEventListener('click',function(e){
      e.stopPropagation();
      if(np.noClick){np.noClick=false;return;}
      if(!el.classList.contains('is-x')){npExpand(true);return;}
      var b=e.target.closest('[data-a]'),a=b&&b.getAttribute('data-a');
      if(a==='vol'){npVol(!el.classList.contains('is-vol'));npExpand(true);return;}
      if(e.target.closest('.lib-np__vol')||e.target.closest('.lib-np__handle')){npExpand(true);return;}
      if(a==='pp'){folSend('toggle');}
      else if(a==='prev'||a==='next'){folSend(a);}
      else if(a==='lyrics'){folSend('lyrics');npExpand(false);openFolia();return;}
      else if(a==='open'||e.target.closest('.lib-np__cover')||e.target.closest('.lib-np__meta')){npExpand(false);openFolia();return;}
      npExpand(true);
    });
    var tr=el.querySelector('.lib-np__track'),seeking=null;
    function seekAt(x){var r=tr.getBoundingClientRect(),f=Math.max(0,Math.min(1,(x-r.left)/r.width));if(np.st&&np.st.duration>0){np.st.time=f*np.st.duration;npBar();}return f;}
    tr.addEventListener('pointerdown',function(e){if(!el.classList.contains('is-x')){return;}seeking=e.pointerId;try{tr.setPointerCapture(e.pointerId);}catch(e2){}el.classList.add('is-seek');seekAt(e.clientX);npExpand(true);});
    tr.addEventListener('pointermove',function(e){if(seeking===e.pointerId){seekAt(e.clientX);}});
    function endSeek(e){if(seeking!==e.pointerId){return;}seeking=null;el.classList.remove('is-seek');seekAt(e.clientX);if(np.st&&np.st.duration>0){folSend('seek',{t:np.st.time});}npExpand(true);}
    tr.addEventListener('pointerup',endSeek);tr.addEventListener('pointercancel',function(e){if(seeking===e.pointerId){seeking=null;el.classList.remove('is-seek');}});
    ['pointerdown','touchstart','mousedown','wheel'].forEach(function(ev){el.addEventListener(ev,function(e){e.stopPropagation();},{passive:true});});
    document.addEventListener('pointerdown',function(e){if(el.classList.contains('is-x')&&!el.contains(e.target)){npExpand(false);}},true);
    /* v6f：音量（折叠按钮展开）。发 {cmd:'volume',v:0..1}；Folia 回 {evt:'volume',v} 时同步 */
    var vt=el.querySelector('.lib-np__vt'),vdrag=null,vSendT=0;
    function volAt(x){var r=vt.getBoundingClientRect();return Math.max(0,Math.min(1,(x-r.left)/r.width));}
    function volSend(force){var now=performance.now();if(!force&&now-vSendT<60){return;}vSendT=now;folSend('volume',{v:Math.round(np.vol*100)/100});}
    vt.addEventListener('pointerdown',function(e){vdrag=e.pointerId;try{vt.setPointerCapture(e.pointerId);}catch(e2){}el.classList.add('is-vdrag');np.vol=volAt(e.clientX);npVolPaint();volSend();npExpand(true);});
    vt.addEventListener('pointermove',function(e){if(vdrag!==e.pointerId){return;}np.vol=volAt(e.clientX);npVolPaint();volSend();});
    function vEnd(e){if(vdrag!==e.pointerId){return;}vdrag=null;el.classList.remove('is-vdrag');volSend(true);npExpand(true);}
    vt.addEventListener('pointerup',vEnd);vt.addEventListener('pointercancel',vEnd);
    /* v6f：底部把手下拉 = 灵动岛拉伸，松手过阈值（或甩得够快）就展开成 Folia 全息屏，否则回弹 */
    var hd=el.querySelector('.lib-np__handle'),pl=null;
    function rub(d,lim){return d<=0?d*0.15:lim*(1-Math.exp(-d/lim));}
    hd.addEventListener('pointerdown',function(e){
      if(!el.classList.contains('is-x')){return;}
      e.preventDefault();try{hd.setPointerCapture(e.pointerId);}catch(e2){}
      clearTimeout(np.t);
      pl={id:e.pointerId,y0:e.clientY,h0:el.offsetHeight,d:0,v:0,t:performance.now(),y:e.clientY,raf:0,
        lim:Math.max(120,Math.min(260,(innerHeight-el.getBoundingClientRect().bottom)*0.75)),thr:Math.max(60,Math.min(110,innerHeight*0.11))};
      el.classList.add('is-pull');
    });
    hd.addEventListener('pointermove',function(e){
      if(!pl||pl.id!==e.pointerId){return;}
      var now=performance.now(),dt=Math.max(1,now-pl.t);pl.v=pl.v*0.6+((e.clientY-pl.y)/dt)*0.4;pl.t=now;pl.y=e.clientY;
      pl.d=rub(e.clientY-pl.y0,pl.lim);
      if(!pl.raf){pl.raf=requestAnimationFrame(function(){if(!pl){return;}pl.raf=0;
        var k=Math.max(0,Math.min(1,pl.d/pl.thr));
        el.style.height=(pl.h0+pl.d).toFixed(1)+'px';el.style.setProperty('--pk',k.toFixed(3));});}
    });
    function pEnd(e){
      if(!pl||pl.id!==e.pointerId){return;}
      var P=pl;pl=null;cancelAnimationFrame(P.raf);
      if(Math.abs(e.clientY-P.y0)>6){np.noClick=true;setTimeout(function(){np.noClick=false;},350);}
      var go=e.type!=='pointercancel'&&(P.d>=P.thr||(P.v>0.55&&P.d>24));
      el.classList.remove('is-pull');
      if(go){npMorph(P.h0);}
      else{el.style.height='';el.style.removeProperty('--pk');npExpand(true);}
    }
    hd.addEventListener('pointerup',pEnd);hd.addEventListener('pointercancel',pEnd);
    host.appendChild(el);return el;
  }
  /* v5aa：资料室后墙显示屏。全息屏关着时把 Folia 的 iframe 原样挪到墙上（moveBefore 不重新加载、音乐不断），
     让 Folia 进「展墙模式」只留背景动效和歌词；正在播放时墙挖洞显示，暂停 / 停止时墙恢复原样。打开全息屏时再挪回去。 */
  var WALL_MOVE=typeof Element!=='undefined'&&typeof Element.prototype.moveBefore==='function';
  var wallT=0;
  function syncWall(){
    var ws=lib&&lib.wallScreen;
    if(ws&&ws.dbg&&!fol.frame){ws.setActive(document.body.classList.contains('lib-open'));return;}
    if(!ws||!fol.frame||!WALL_MOVE){return;}
    var onWall=fol.frame.parentNode===ws.mount;
    try{
      if(fol.open&&onWall){ws.setActive(false);fol.el.querySelector('.fholo__screen').moveBefore(fol.frame,null);onWall=false;folSend('stage',{on:false});}
      else if(!fol.open&&!onWall&&!fol.hold){ws.mount.moveBefore(fol.frame,null);onWall=true;folSend('stage',{on:true});}
    }catch(e){WALL_MOVE=false;return;}
    var want=(onWall&&!!(np.st&&np.st.playing&&np.st.title)||ws.dbg)&&document.body.classList.contains('lib-open');
    ws.setActive(want);
  }
  var wallDbgEl=null;
  if(/[?&]walldbg=1/.test(location.search)){
    setInterval(function(){
      var ws=lib&&lib.wallScreen;if(!ws||!ws.dbg){return;}
      if(!wallDbgEl){wallDbgEl=document.createElement('div');wallDbgEl.style.cssText='position:absolute;left:50%;bottom:12px;transform:translateX(-50%);z-index:99;padding:6px 10px;border-radius:8px;background:rgba(0,0,0,.7);color:#9f9;font:12px/1.4 monospace;pointer-events:none;max-width:92vw';host.appendChild(wallDbgEl);}
      wallDbgEl.textContent=wallDiag()+' · '+ws.probe();
    },1000);
  }
  function wallDiag(){var ws=lib&&lib.wallScreen;return (WALL_MOVE?'moveBefore✓':'moveBefore✗')+' · iframe'+(fol.frame?(ws&&fol.frame.parentNode===ws.mount?'在墙上':'在面板'):'未加载')+' · 播放'+(np.st&&np.st.playing?'中':'停')+(ws?' · '+ws.diag():'');}
  function syncNP(){
    syncWall();
    var st=np.st,show=!!(st&&st.title&&lib&&document.body.classList.contains('lib-open')&&!fol.open&&!holo.open&&!setOpen);
    if(!show){if(np.el){np.el.classList.remove('is-on');npExpand(false);}return;}
    if(!np.el){np.el=buildNP();}
    var url=st.cover?String(st.cover).replace(/^http:/,'https:'):'';
    var cv=np.el.querySelector('.lib-np__cover');
    if(cv.getAttribute('data-src')!==url){
      cv.setAttribute('data-src',url);
      var bg=url?'url("'+url.replace(/"/g,'%22')+(/music\.126\.net/.test(url)&&url.indexOf('?')<0?'?param=160y160':'')+'")':'';
      cv.style.backgroundImage=bg;np.el.querySelector('.lib-np__glow').style.backgroundImage=bg;
    }
    var tEl=np.el.querySelector('.lib-np__t'),changed=tEl.textContent!==st.title;
    tEl.textContent=st.title;
    np.el.querySelector('.lib-np__a').textContent=st.artist||'';
    var pp=np.el.querySelector('.lib-np__pp');
    if(pp.getAttribute('data-p')!==String(st.playing)){pp.setAttribute('data-p',String(st.playing));pp.innerHTML=st.playing?NP_SVG.pause:NP_SVG.play;pp.setAttribute('aria-label',st.playing?'暂停':'继续播放');}
    np.el.classList.toggle('is-paused',!st.playing);
    if(!np.el.classList.contains('is-seek')){npBar();}
    var wasOn=np.el.classList.contains('is-on');
    np.el.classList.add('is-on');
    if(wasOn&&changed&&!np.el.classList.contains('is-x')){npExpand(true,2500);}
  }
  window.addEventListener('message',function(e){
    if(e.origin!==FOLIA_BASE||!e.data||e.data.type!=='folia-embed'){return;}
    var d=e.data;
    if(d.evt==='escape'){closeFolia();}   /* 焦点在 iframe 里时 Esc 到不了这里：嵌入页把 Esc 转发过来 */
    else if(d.evt==='state'){np.st={playing:!!d.playing,title:String(d.title||''),artist:String(d.artist||''),cover:String(d.cover||''),time:+d.time||0,duration:+d.duration||0};syncNP();}
    else if(d.evt==='volume'&&typeof d.v==='number'){if(!(np.el&&np.el.classList.contains('is-vdrag'))){np.vol=Math.max(0,Math.min(1,d.v));npVolPaint();}}
    else if(d.evt==='ready'){folSend('ping');}
  });
  window.__libNPTest=function(st,m){np.st=st;syncNP();if(m){npExpand(true);npMorph();}};
  window.__libFolia={open:openFolia,close:closeFolia,url:FOLIA_URL,send:folSend,state:function(){return {open:fol.open,ready:!!(fol.el&&fol.el.classList.contains('is-ready')),prompt:promptKind,nowPlaying:np.st};}};

  /* CSS 2.5D 备用走廊：WebGL 不可用时直接可用 */
  function cssFallback(why){
    document.body.classList.add('lib-css');
    if(why){var wn=document.createElement('div');wn.className='lib-css-why';wn.textContent=why;
      wn.style.cssText='position:absolute;left:50%;top:18px;transform:translateX(-50%);max-width:min(92vw,640px);padding:10px 14px;border-radius:12px;background:rgba(18,18,20,.82);border:1px solid rgba(255,255,255,.16);color:#e8eef6;font-size:14px;line-height:1.5;z-index:20;text-align:center';
      host.appendChild(wn);}
    var wrap=document.createElement('div');
    wrap.className='lib-css-scene';
    var corridor=document.createElement('div');
    corridor.className='lib-css-corridor';
    for(var i=0;i<6;i++){
      var slot=document.createElement('div');
      slot.className='lib-css-slot';
      slot.textContent='作品位 '+(i+1);
      corridor.appendChild(slot);
    }
    wrap.appendChild(corridor);host.appendChild(wrap);
    var pos=0;
    function mv(d){pos=Math.max(0,Math.min(5,pos+d));corridor.style.transform='translateZ('+(pos*120)+'px)';}
    document.addEventListener('keydown',function kf(e){
      if(!document.body.classList.contains('lib-open')){document.removeEventListener('keydown',kf);return;}
      if(e.key==='ArrowUp'||e.key==='w'){mv(1);}
      else if(e.key==='ArrowDown'||e.key==='s'){mv(-1);}
      else if(e.key==='Escape'){exitLib();}
    });
    var l=host.querySelector('.lib-loading');
    stopIntroVideo();
    if(l){l.remove();}
    wrap.style.zIndex=85;
    var ready=document.createElement('div');
    ready.style.cssText='position:absolute;top:12px;left:12px;color:#9be3c8;font-size:13px;z-index:88';
    ready.textContent='我的空间已就绪';
    host.appendChild(ready);
  }
  /* 手机虚拟摇杆：左下角触摸区 */
  var joyEl=document.createElement('div');
  joyEl.style.cssText='position:absolute;left:18px;bottom:18px;width:96px;height:96px;border-radius:999px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.14);touch-action:none;z-index:3';
  var knob=document.createElement('div');
  knob.style.cssText='position:absolute;left:32px;top:32px;width:32px;height:32px;border-radius:999px;background:rgba(255,255,255,0.25)';
  joyEl.appendChild(knob);host.appendChild(joyEl);
  /* 跳跃键：右下角 */
  var jumpEl=document.createElement('button');jumpEl.type='button';jumpEl.setAttribute('aria-label','跳跃');jumpEl.textContent='';
  jumpEl.style.cssText='position:absolute;right:22px;bottom:26px;width:64px;height:64px;border-radius:999px;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.2);color:rgba(255,255,255,0.8);font-size:16px;touch-action:none;z-index:3;display:none';
  ['pointerdown','touchstart','mousedown'].forEach(function(ev){jumpEl.addEventListener(ev,function(e){e.stopPropagation();if(ev==='pointerdown'){e.preventDefault();jump();}});});
  host.appendChild(jumpEl);
  joyEl.style.display='none';   /* 场景就绪（真正进入展台）之前不显示操控键 */
  function joyMove(e){
    if(joy===null||e.pointerId!==joy.id){return;}
    var r=joyEl.getBoundingClientRect();
    var dx=e.clientX-(r.left+r.width/2),dy=e.clientY-(r.top+r.height/2);
    var sc=S.joyScale||1,m=Math.hypot(dx,dy),lim=32*sc;
    if(m>lim){dx*=lim/m;dy*=lim/m;}
    knob.style.left=(32+dx/sc)+'px';knob.style.top=(32+dy/sc)+'px';
    joy.fwd=-dy/lim;joy.str=dx/lim;
  }
  joyEl.addEventListener('pointerdown',function(e){if(joy&&joy.id!==-1){return;}joy={id:e.pointerId,fwd:0,str:0};joyEl.setPointerCapture(e.pointerId);joyMove(e);});
  joyEl.addEventListener('pointermove',joyMove);
  joyEl.addEventListener('pointerup',function(e){if(joy&&e.pointerId===joy.id){joy=null;knob.style.left='32px';knob.style.top='32px';}});
  joyEl.addEventListener('pointercancel',function(e){if(joy&&e.pointerId===joy.id){joy=null;knob.style.left='32px';knob.style.top='32px';}});
  /* ---------- 设置面板 ---------- */
  /* v6d：陀螺仪转视角（触屏，设置里开）。只取相邻两次姿态的差值叠加到 yaw/pitch，和手指拖动共存，不用对准方向 */
  var gyro={last:null,on:false};
  function gyroQ(a,b,g,o){   /* 与 three.js DeviceOrientationControls 相同的换算，返回相机前向的 yaw / pitch */
    var D=Math.PI/180,x=b*D/2,y=a*D/2,z=-g*D/2,c1=Math.cos(x),c2=Math.cos(y),c3=Math.cos(z),s1=Math.sin(x),s2=Math.sin(y),s3=Math.sin(z);
    var q=[s1*c2*c3+c1*s2*s3,c1*s2*c3-s1*c2*s3,c1*c2*s3-s1*s2*c3,c1*c2*c3+s1*s2*s3];
    function mul(a1,b1){return [a1[3]*b1[0]+a1[0]*b1[3]+a1[1]*b1[2]-a1[2]*b1[1],a1[3]*b1[1]-a1[0]*b1[2]+a1[1]*b1[3]+a1[2]*b1[0],a1[3]*b1[2]+a1[0]*b1[1]-a1[1]*b1[0]+a1[2]*b1[3],a1[3]*b1[3]-a1[0]*b1[0]-a1[1]*b1[1]-a1[2]*b1[2]];}
    var h=Math.SQRT1_2;q=mul(q,[-h,0,0,h]);var oo=-o*D/2;q=mul(q,[0,0,Math.sin(oo),Math.cos(oo)]);
    var qx=q[0],qy=q[1],qz=q[2],qw=q[3];   /* 旋转 (0,0,-1) */
    var fx=-2*(qx*qz+qw*qy),fy=-2*(qy*qz-qw*qx),fz=-(1-2*(qx*qx+qy*qy));
    return {yaw:Math.atan2(-fx,-fz),pitch:Math.asin(Math.max(-1,Math.min(1,fy)))};
  }
  function gyroIdle(){return !S.gyro||setOpen||holo.open||fol.open||!document.body.classList.contains('lib-open')||document.hidden;}
  /* 优先用陀螺仪角速度（devicemotion.rotationRate，和手游一样按屏幕坐标积分）；没有角速度时退回姿态差值（deviceorientation） */
  var GYRO_DZ=0.02;
  function onMotion(e){
    gyro.nM=(gyro.nM||0)+1;
    var r=e.rotationRate;if(!r||(r.alpha==null&&r.beta==null)){return;}
    var now=performance.now(),dt=gyro.tM?Math.min(0.1,(now-gyro.tM)/1000):0;gyro.tM=now;gyro.motionAt=now;gyro.mode='角速度';
    if(gyroIdle()||!dt){return;}
    var th=((screen.orientation&&screen.orientation.angle)||window.orientation||0)*Math.PI/180,D=Math.PI/180;
    var bx=(r.alpha||0)*D,gy=(r.beta||0)*D;   /* v6h：各浏览器实际实现是 alpha=绕 x 轴、beta=绕 y 轴（MDN / W3C PR#43），之前按 beta/gamma 取错轴 */
    var yr=bx*Math.sin(th)+gy*Math.cos(th),pr=bx*Math.cos(th)-gy*Math.sin(th);
    /* v6s 省电：陀螺仪小死区。手持不动时传感器噪声 / 手抖（< ~1°/s）以前也会让视角一直微动 → 画面永远不静止、始终满帧渲染（发烫主因之一）。
       低于 0.02 rad/s 忽略，0.02–0.04 平滑过渡，0.04 rad/s（≈2.3°/s）以上和原来完全一样 */
    var gm=Math.sqrt(yr*yr+pr*pr);if(gm<GYRO_DZ){return;}
    if(gm<GYRO_DZ*2){var gk=(gm-GYRO_DZ)/GYRO_DZ;yr*=gk;pr*=gk;}
    lookDX+=yr*dt*S.gyroX;lookDY+=pr*dt*S.gyroY*(S.gyroInvY?-1:1);
  }
  function onGyro(e){
    gyro.nO=(gyro.nO||0)+1;
    if(e.alpha==null||e.beta==null){return;}
    if(gyro.motionAt&&performance.now()-gyro.motionAt<500){gyro.last=null;return;}
    if(gyroIdle()){gyro.last=null;return;}
    gyro.mode='姿态';
    var o=(screen.orientation&&screen.orientation.angle)||window.orientation||0;
    var r=gyroQ(e.alpha,e.beta,e.gamma||0,o);
    if(gyro.last){var dy=r.yaw-gyro.last.yaw;if(dy>Math.PI){dy-=2*Math.PI;}else if(dy<-Math.PI){dy+=2*Math.PI;}
      var dp=r.pitch-gyro.last.pitch;
      if(Math.abs(dy)<0.002&&Math.abs(dp)<0.002){return;}   /* v6s：姿态模式的死区（≈0.11°，攒够了再一次性转，不丢角度） */
      if(Math.abs(dy)<0.5&&Math.abs(dp)<0.5){lookDX+=dy*S.gyroX;lookDY+=dp*S.gyroY*(S.gyroInvY?-1:1);}}
    gyro.last=r;
  }
  /* v6p 陀螺仪：每次进空间默认开启并真正启用（本次会话里用户手动关掉的除外）。
     旧版根因：页面加载时只有「没有 DeviceOrientationEvent.requestPermission」的浏览器才自动挂监听——但新版安卓 Chrome 也有这个函数（和 iOS 一样），
     于是加载时被跳过：开关照 localStorage 显示「开」，监听却从没挂上；手动关→开时才走 requestPermission → 挂监听，所以要关了再开才生效。
     另外旧版只在加载时挂一次，进空间 / 回前台都不重启传感器。
     现在：点「进空间」那次手势里启用（iOS 顺带请求权限），场景就绪 / 回到前台时重新挂监听重启传感器，离开空间时摘掉；拿不到权限就显示为关。 */
  var GYRO_PERM=!!(window.DeviceOrientationEvent&&typeof window.DeviceOrientationEvent.requestPermission==='function');
  var GYRO_HAS=!!(window.DeviceOrientationEvent||window.DeviceMotionEvent);
  var gyroPerm=GYRO_PERM?null:true;   /* null = 还没问过；true = 可用；false = 被拒 */
  function gyroOffSess(){try{return sessionStorage.getItem('nibiru-gyro-off')==='1';}catch(e){return false;}}
  function gyroSetSess(off){try{if(off){sessionStorage.setItem('nibiru-gyro-off','1');}else{sessionStorage.removeItem('nibiru-gyro-off');}}catch(e){}}
  function gyroDetach(){window.removeEventListener('deviceorientation',onGyro);window.removeEventListener('devicemotion',onMotion);gyro.on=false;gyro.last=null;clearTimeout(gyro.chk);}
  function gyroAttach(){   /* 先摘再挂 = 重启传感器；计数清零，3 秒没数据就在设置里显示「不可用」 */
    gyroDetach();
    gyro.tM=0;gyro.motionAt=0;gyro.nM=0;gyro.nO=0;gyro.mode='';gyro.noData=false;
    window.addEventListener('deviceorientation',onGyro);window.addEventListener('devicemotion',onMotion);gyro.on=true;
    gyro.chk=setTimeout(function(){if(gyro.on&&!gyro.nM&&!gyro.nO){gyro.noData=true;if(setEl){fillTip();}}},3000);
  }
  function gyroOff(){S.gyro=false;gyroDetach();saveS();if(setEl){fillSet();}}   /* 无法启用：界面如实显示为关 */
  function setGyro(on){
    if(!on){gyroDetach();return;}
    if(!GYRO_HAS){gyroOff();return;}
    if(gyroPerm===true||!GYRO_PERM){gyroPerm=true;gyroAttach();return;}
    try{
      window.DeviceOrientationEvent.requestPermission().then(function(st){
        if(st==='denied'){gyroPerm=null;gyroOff();return;}   /* 安卓 Chrome 也有 requestPermission：网站允许动作传感器时直接 granted（不要手势）；prompt 也先挂上，3 s 没数据显示「不可用」 */
        gyroPerm=true;
        if(S.gyro&&document.body.classList.contains('lib-open')){gyroAttach();}
      }).catch(function(){gyroPerm=null;gyroOff();});   /* 不在手势里 / 被拒：显示为关，下次手动打开再问 */
    }catch(e){gyroPerm=null;gyroOff();}
  }
  function gyroEnter(){   /* 在「进空间」的点击里调用 */
    if(!COARSE){return;}
    if(!gyroOffSess()){S.gyro=GYRO_HAS;saveS();}
    if(S.gyro){setGyro(true);}else{gyroDetach();}
  }
  function gyroRearm(){if(COARSE&&S.gyro&&gyroPerm===true&&document.body.classList.contains('lib-open')&&!document.hidden){gyroAttach();}}
  window.__libGyro=function(){return {on:gyro.on,S:S.gyro,perm:gyroPerm,nM:gyro.nM||0,nO:gyro.nO||0,mode:gyro.mode||'',noData:!!gyro.noData,off:gyroOffSess()};};
  function applyS(){
    joyEl.style.transformOrigin='left bottom';joyEl.style.transform='scale('+S.joyScale+')';
    jumpEl.style.transformOrigin='right bottom';jumpEl.style.transform='scale('+S.btnScale+')';
    document.documentElement.setAttribute('data-reduce-motion',isReducedMotion()?'on':'off');
    if(lib&&lib.screenVideo){lib.screenVideo.setActive(running&&!document.hidden&&document.body.classList.contains('lib-open')&&!isReducedMotion());}
    if(lib&&lib.camera){lib.camera.fov=S.fov;lib.camera.updateProjectionMatrix();holo.dirty=true;}
  }
  /* v6p：大屏视频声音开关（齿轮右边；电脑锁鼠标时按 M，可在设置里改键）。默认静音，状态存 localStorage */
  var SND_ON='<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="none"/><path d="M15.5 9a4 4 0 0 1 0 6"/><path d="M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>';
  var SND_OFF='<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="none"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>';
  var sndWant=false;try{sndWant=localStorage.getItem('nibiru-screen-sound')==='1';}catch(e){}
  var sndEl=document.createElement('button');sndEl.type='button';sndEl.className='lib-gear lib-snd';
  function sndPaint(on){sndEl.innerHTML=on?SND_ON:SND_OFF;sndEl.setAttribute('aria-pressed',on?'true':'false');sndEl.setAttribute('aria-label',on?'关闭大屏声音':'打开大屏声音');sndEl.title=(on?'关闭声音':'打开声音')+(COARSE?'':'（'+keyName(S.sndKey)+'）');sndEl.classList.toggle('is-on',!!on);}
  function sndHook(){if(lib&&lib.screenVideo&&!lib.screenVideo._hooked){lib.screenVideo._hooked=true;lib.screenVideo.onState(sndPaint);lib.screenVideo.setSound(sndWant);}}
  function sndActive(){if(!lib||!lib.screenVideo){return;}sndHook();lib.screenVideo.setActive(running&&!document.hidden&&document.body.classList.contains('lib-open')&&!isReducedMotion());}
  function sndToggle(){   /* 在用户手势（点击 / 按键）里调用：开 = unmute + play */
    sndWant=!sndWant;try{localStorage.setItem('nibiru-screen-sound',sndWant?'1':'0');}catch(e){}
    sndPaint(sndWant);sndHook();if(lib&&lib.screenVideo){lib.screenVideo.setSound(sndWant);}
  }
  sndPaint(sndWant);
  sndEl.addEventListener('click',function(e){e.stopPropagation();sndToggle();host.focus();});
  ['pointerdown','touchstart','mousedown'].forEach(function(ev){sndEl.addEventListener(ev,function(e){e.stopPropagation();});});
  host.appendChild(sndEl);sndEl.style.display='none';
  window.__libSnd=function(){return {want:sndWant,muted:lib&&lib.screenVideo&&lib.screenVideo.dbg.video?lib.screenVideo.dbg.video.muted:null,ls:localStorage.getItem('nibiru-screen-sound')};};
  /* v6q：大屏声音按钮只在大屏附近出现（和 Folia / 展品的全息提示一样按距离显隐，出现 = 全息展开闪一下，消失 = 淡出）。
     距离 = 眼睛到屏幕矩形（6.8×3.825 m，中心 x−8.2 y2.76 z13.94，正面朝 −z）的最近距离；≤10 m 出现，>10.6 m 隐藏（留一点回差，站在边界不闪）。
     声音开关状态不变；开着声音走远时视频音量温和衰减：10 m 内 100%，到 30 m 线性降到 20%（iOS Safari 不支持改 video.volume，保持原音量）。 */
  var SCR={x:-8.2,y:2.7625,z:13.94,w:6.8,h:3.825},SND_IN=10,SND_OUT=10.6,sndNearOn=null,sndNearT=0;
  function scrDist(){
    if(walk.z>SCR.z-0.05){return 999;}   /* 屏幕背面（墙后）不算 */
    var cx=clamp(walk.x,SCR.x-SCR.w/2,SCR.x+SCR.w/2),cy=clamp(eyeY,SCR.y-SCR.h/2,SCR.y+SCR.h/2);
    return Math.hypot(walk.x-cx,eyeY-cy,walk.z-SCR.z);
  }
  function sndNear(force){
    if(!lib){return;}
    var d=scrDist(),on=sndNearOn?d<=SND_OUT:d<=SND_IN;
    if(on!==sndNearOn||force===true){
      var first=sndNearOn===null;sndNearOn=on;clearTimeout(sndNearT);
      if(on){sndEl.classList.remove('is-far','is-out','is-in');void sndEl.offsetWidth;sndEl.classList.add('is-in');sndNearT=setTimeout(function(){sndEl.classList.remove('is-in');},500);}
      else if(first){sndEl.classList.remove('is-in','is-out');sndEl.classList.add('is-far');}
      else{sndEl.classList.remove('is-in');sndEl.classList.add('is-out');sndNearT=setTimeout(function(){if(!sndNearOn){sndEl.classList.add('is-far');sndEl.classList.remove('is-out');}},290);}
    }
    var vid=lib.screenVideo&&lib.screenVideo.dbg&&lib.screenVideo.dbg.video;
    if(vid){var v=d<=10?1:Math.max(0.2,1-0.8*(d-10)/20);if(Math.abs(vid.volume-v)>0.01){try{vid.volume=v;}catch(e){}}}
  }
  window.__libSndNear=function(){return {near:sndNearOn,d:+scrDist().toFixed(2),cls:sndEl.className,vol:lib&&lib.screenVideo&&lib.screenVideo.dbg.video?+lib.screenVideo.dbg.video.volume.toFixed(3):null};};

  /* ================= v6q 脚步 / 跑步 / 跳跃音效（Web Audio） =================
     样本来自用户的三段录音：ffmpeg 抽音轨 → 高通 70 Hz + afftdn 去底噪 → 频谱通量 onset 检测切出单步 → 淡入淡出 + 响度归一化，
     拼成一个音频精灵（opus/ogg 36 KB，Safari / iOS 用 AAC/m4a 59 KB）：走路 6 步、跑步 6 步、起跳 2 个、落地 1 个。
     脚步按「实际走过的水平距离」触发：每走满一个步幅响一步（走 / 跑步幅随速度变大，速度越快步频越快），被墙挡住、站定、在空中都不响；
     起跳在真正离地的那一子步播，落地在物理判定着地的那一子步播（音量按着地速度，二楼跳下更重、音调略低）。
     AudioContext 在「进空间」的点击 / 之后任意一次触摸 / 按键里 resume；切后台、离开空间时停掉所有声音并挂起。 */
  var SFX_MAP={walk:[[0.1,0.312],[0.662,0.312],[1.224,0.312],[1.786,0.312],[2.348,0.312],[2.91,0.312]],run:[[3.472,0.232],[3.954,0.232],[4.436,0.232],[4.918,0.232],[5.4,0.232],[5.882,0.232]],takeoff:[[6.364,0.3],[6.914,0.3]],land:[[7.464,0.492]]};
  var SFX={ctx:null,master:null,buf:null,loading:false,live:[],last:{},acc:0,moving:false,still:0,log:[],url:''};
  function sfxURL(){
    var ua=navigator.userAgent,ios=/iP(hone|ad|od)/.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
    var safari=/^((?!chrome|chromium|android|crios|fxios|edg).)*safari/i.test(ua),a=document.createElement('audio');
    var ogg=!ios&&!safari&&!!(a.canPlayType&&a.canPlayType('audio/ogg; codecs="opus"'));
    return 'assets/sfx/steps.'+(ogg?'ogg':'m4a')+'?v7a';
  }
  function sfxCtx(){
    if(SFX.ctx){return SFX.ctx;}
    var AC=window.AudioContext||window.webkitAudioContext;if(!AC){return null;}
    try{SFX.ctx=new AC({latencyHint:'interactive'});}catch(e){try{SFX.ctx=new AC();}catch(e2){return null;}}
    SFX.master=SFX.ctx.createGain();SFX.master.gain.value=0.9;SFX.master.connect(SFX.ctx.destination);
    return SFX.ctx;
  }
  function sfxUnlock(){   /* 只在用户手势里调用 */
    if(document.hidden){return;}
    var c=sfxCtx();if(!c){return;}
    if(c.state!=='running'){try{var r=c.resume();if(r&&r.catch){r.catch(function(){});}}catch(e){}}
  }
  function sfxWake(){if(SFX.ctx&&SFX.ctx.state==='suspended'&&running&&!document.hidden&&document.body.classList.contains('lib-open')){try{var r=SFX.ctx.resume();if(r&&r.catch){r.catch(function(){});}}catch(e){}}}
  function sfxHalt(){   /* 切后台 / 离开空间：立刻停掉正在响的声音并挂起 */
    SFX.live.forEach(function(n){try{n.stop();}catch(e){}});SFX.live=[];SFX.acc=0;SFX.moving=false;
    if(SFX.ctx&&SFX.ctx.state==='running'){try{SFX.ctx.suspend();}catch(e){}}
  }
  function sfxLoad(){
    if(SFX.buf||SFX.loading){return;}
    var c=sfxCtx();if(!c||!window.fetch){return;}
    SFX.loading=true;SFX.url=sfxURL();
    fetch(SFX.url).then(function(r){if(!r.ok){throw new Error('HTTP '+r.status);}return r.arrayBuffer();}).then(function(ab){
      return new Promise(function(ok,no){var p=c.decodeAudioData(ab,ok,no);if(p&&p.then){p.then(ok,no);}});
    }).then(function(b){SFX.buf=b;SFX.loading=false;}).catch(function(e){SFX.loading=false;SFX.err=String(e&&e.message||e);console.warn('音效加载失败：'+SFX.err);});
  }
  ['pointerdown','keydown','touchend'].forEach(function(ev){document.addEventListener(ev,function(){if(lib&&document.body.classList.contains('lib-open')&&(!SFX.ctx||SFX.ctx.state!=='running')){sfxUnlock();}},true);});
  function sfxPlay(kind,gain,rate,info,preview){
    var c=SFX.ctx,ok=!!(SFX.buf&&c&&(preview?c.state!=='closed':c.state==='running')&&running&&!document.hidden&&gain>0);
    var list=SFX_MAP[kind],i=0;
    if(list.length>1){var l0=SFX.last[kind];i=l0==null?Math.floor(Math.random()*list.length):(l0+1+Math.floor(Math.random()*(list.length-1)))%list.length;}   /* 随机轮换，不连续重复同一步 */
    SFX.last[kind]=i;
    SFX.log.push({k:kind,i:i,t:+performance.now().toFixed(1),sim:window.__simT,g:+gain.toFixed(3),r:+rate.toFixed(3),ok:ok,v:info});if(SFX.log.length>400){SFX.log.splice(0,100);}
    if(!ok){return;}
    try{
      var s=c.createBufferSource(),g=c.createGain();s.buffer=SFX.buf;s.playbackRate.value=rate;g.gain.value=Math.min(1,gain);
      s.connect(g);g.connect(SFX.master);s.start(0,list[i][0],list[i][1]);
      SFX.live.push(s);if(SFX.live.length>8){try{SFX.live.shift().stop();}catch(e){}}
      s.onended=function(){var j=SFX.live.indexOf(s);if(j>=0){SFX.live.splice(j,1);}try{g.disconnect();}catch(e){}};
    }catch(e){}
  }
  /* v6r：用户说走路 / 跑步「有点闷」→ 样本重做（不再重度 afftdn，加存在感 EQ，opus 96k / AAC 128k 全频带），音高随机收窄到 ±3%、中心 1.0；起跳 / 落地不变。 */
  var SFX_RUNV=5.0;   /* 键盘走 3.5 m/s、Shift 跑 6.5 m/s；摇杆按推的距离 0~6.5 m/s，≥5 m/s 用跑步样本 */
  function sfxStep(d,dt){
    if(d<0){SFX.acc=0;SFX.moving=false;SFX.still=0;return;}   /* 在空中 / 攀上台面这一步：不出脚步声 */
    var v=dt>0?d/dt:0;
    if(v<0.3){SFX.still+=dt;if(SFX.still>0.12){SFX.acc=0;SFX.moving=false;}return;}   /* 站定（或顶着墙走不动）：没声 */
    SFX.still=0;
    var run=v>=SFX_RUNV,L=run?0.6+0.18*v:0.45+0.22*v;   /* 步幅：慢走 1 m/s ≈ 0.67 m（0.67 s 一步），走 3.5 ≈ 1.22 m（0.35 s），跑 6.5 ≈ 1.77 m（0.27 s）——和录音里的步频一致 */
    if(!SFX.moving){SFX.moving=true;SFX.acc=L*0.55;}   /* 起步后很快踩下第一步 */
    SFX.acc+=d;
    if(SFX.acc<L){return;}
    SFX.acc=Math.min(SFX.acc-L,L*0.5);
    if(run){if(!S.sfxRun){return;}sfxPlay('run',S.sfxRunV*(0.85+0.15*clamp((v-SFX_RUNV)/1.5,0,1))*(0.92+0.16*Math.random()),0.97+0.06*Math.random(),+v.toFixed(2));}
    else{if(!S.sfxWalk){return;}sfxPlay('walk',S.sfxWalkV*(0.3+0.7*clamp((v-0.5)/3,0,1))*(0.92+0.16*Math.random()),0.97+0.06*Math.random(),+v.toFixed(2));}   /* 摇杆微推慢走：更轻更疏 */
  }
  function sfxJumpUp(){SFX.acc=0;SFX.moving=false;if(S.sfxJump){sfxPlay('takeoff',S.sfxJumpV*0.75*(0.94+0.12*Math.random()),0.97+0.06*Math.random(),'jump');}}
  function sfxLand(vImp){
    SFX.acc=0;SFX.moving=false;
    if(vImp<2.2||!S.sfxJump){return;}   /* 下一级台阶这种小落差不算落地 */
    var t=clamp((vImp-2.2)/4.6,0,1),gain=S.sfxJumpV*(0.3+0.7*t),rate=0.98+0.04*Math.random();
    if(vImp>7.2){var h=clamp((vImp-7.2)/8.8,0,1);gain*=1+0.5*h;rate=1-0.16*h;}   /* 高处跳下（二楼 ≈ 16 m/s 着地）：更响、更沉 */
    sfxPlay('land',gain,rate,+vImp.toFixed(2));
  }
  function sfxPreview(k){
    if(k==='sfxWalk'&&S.sfxWalk){sfxPlay('walk',S.sfxWalkV*0.85,1,'preview',true);}
    else if(k==='sfxRun'&&S.sfxRun){sfxPlay('run',S.sfxRunV,1,'preview',true);}
    else if(k==='sfxJump'&&S.sfxJump){sfxPlay('land',S.sfxJumpV,1,'preview',true);}
  }
  window.__libSfx={log:SFX.log,state:function(){return {ctx:SFX.ctx?SFX.ctx.state:null,loaded:!!SFX.buf,dur:SFX.buf?SFX.buf.duration:0,url:SFX.url,err:SFX.err||'',live:SFX.live.length};}};
  var gearEl=document.createElement('button');gearEl.type='button';gearEl.className='lib-gear';gearEl.setAttribute('aria-label','设置');gearEl.setAttribute('aria-expanded','false');gearEl.setAttribute('aria-controls','lib-set-dialog');gearEl.textContent='⚙';
  host.appendChild(gearEl);gearEl.style.display='none';
  var exhEl=document.createElement('button');exhEl.type='button';exhEl.className='lib-gear lib-exhibits';exhEl.setAttribute('aria-label','查看展品');exhEl.title='查看展品';exhEl.innerHTML='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="7" height="7" rx="1.5"/><rect x="14" y="4" width="7" height="7" rx="1.5"/><rect x="3" y="13" width="7" height="7" rx="1.5"/><rect x="14" y="13" width="7" height="7" rx="1.5"/></svg>';
  exhEl.addEventListener('click',function(e){e.stopPropagation();openHolo();});
  ['pointerdown','touchstart','mousedown'].forEach(function(ev){exhEl.addEventListener(ev,function(e){e.stopPropagation();});});
  host.appendChild(exhEl);exhEl.style.display='none';
  var setEl=null;
  var GRPS=[['look','视角'],['gyro','陀螺仪'],['ctl',COARSE?'摇杆与按键':'按键'],['sfx','音效']];
  var ROWS=[   /* [键, 名称, 类型, 最小, 最大, 步长, 显示, 设备(touch/desk), 分组] */
    ['sensX','横向灵敏度','range',0.2,3,0.05,function(v){return v.toFixed(2)+'×';},'','look'],
    ['sensY','纵向灵敏度','range',0.2,3,0.05,function(v){return v.toFixed(2)+'×';},'','look'],
    ['invertY','反转 Y 轴','check',0,0,0,null,'','look'],
    ['smooth','视角平滑','range',0,1,0.05,function(v){return v===0?'关':Math.round(v*100)+'%';},'','look'],
    ['fov','视野（FOV）','range',55,100,1,function(v){return v+'°';},'','look'],
    ['reduceMotion','减少动效与暂停视频','check',0,0,0,null,'','look'],
    ['gyro','开启陀螺仪','check',0,0,0,null,'touch','gyro'],
    ['gyroX','横向灵敏度','range',0.2,3,0.05,function(v){return v.toFixed(2)+'×';},'touch','gyro'],
    ['gyroY','纵向灵敏度','range',0.2,3,0.05,function(v){return v.toFixed(2)+'×';},'touch','gyro'],
    ['gyroInvY','反转 Y 轴','check',0,0,0,null,'touch','gyro'],
    ['dead','摇杆死区','range',0,0.4,0.01,function(v){return Math.round(v*100)+'%';},'touch','ctl'],
    ['joyScale','摇杆大小','range',0.7,1.6,0.05,function(v){return Math.round(v*100)+'%';},'touch','ctl'],
    ['btnScale','跳跃键大小','range',0.7,1.6,0.05,function(v){return Math.round(v*100)+'%';},'touch','ctl'],
    ['jumpKey','跳跃键','key',0,0,0,null,'desk','ctl'],
    ['sndKey','大屏声音开关','key',0,0,0,null,'desk','ctl'],
    ['sfxWalk','走路','sfx',0,1,0.05,function(v){return Math.round(v*100)+'%';},'','sfx'],   /* v6q：每项 = 开关 + 音量（键名 +V） */
    ['sfxRun','跑步','sfx',0,1,0.05,function(v){return Math.round(v*100)+'%';},'','sfx'],
    ['sfxJump','跳跃 / 落地','sfx',0,1,0.05,function(v){return Math.round(v*100)+'%';},'','sfx']
  ].filter(function(r){return COARSE?r[7]!=='desk':r[7]!=='touch';});
  function keyName(c){if(!c){return '?';}if(/^Key[A-Z]$/.test(c)){return c.slice(3);}if(/^Digit\d$/.test(c)){return c.slice(5);}
    var m={Space:'空格',ShiftLeft:'左 Shift',ShiftRight:'右 Shift',ControlLeft:'左 Ctrl',ControlRight:'右 Ctrl',AltLeft:'左 Alt',AltRight:'右 Alt',Tab:'Tab',CapsLock:'Caps',Enter:'Enter'};return m[c]||c;}
  var binding=null;
  var RESERVED={KeyW:1,KeyA:1,KeyS:1,KeyD:1,KeyE:1,Escape:1,ArrowUp:1,ArrowDown:1,ArrowLeft:1,ArrowRight:1,ShiftLeft:1,ShiftRight:1};
  function buildSet(){
    var el=document.createElement('div');el.className='lib-set';
    var h='<div class="lib-set__panel" id="lib-set-dialog" role="dialog" aria-modal="true" aria-label="设置"><div class="lib-set__hd">设置 · 操控<button type="button" class="lib-set__x" aria-label="关闭">×</button></div><div class="lib-set__bd">';
    GRPS.forEach(function(g,gi){   /* v6d：按分组折叠，默认只展开「视角」 */
      var rs=ROWS.filter(function(r){return r[8]===g[0];});if(!rs.length){return;}
      h+='<details class="lib-set__grp"'+(gi===0?' open':'')+'><summary class="lib-set__sum">'+g[1]+'</summary><div class="lib-set__gb">';
      rs.forEach(function(r){
        if(r[2]==='sfx'){h+='<div class="lib-set__row lib-set__row--sfx" data-row="'+r[0]+'"><label class="lib-set__sfxhd"><span>'+r[1]+'</span><em data-v="'+r[0]+'V"></em><input type="checkbox" data-k="'+r[0]+'" aria-label="'+r[1]+'音效开关"></label><input type="range" data-k="'+r[0]+'V" min="'+r[3]+'" max="'+r[4]+'" step="'+r[5]+'" aria-label="'+r[1]+'音量"></div>';}
        else if(r[2]==='check'){h+='<label class="lib-set__row" data-row="'+r[0]+'"><span>'+r[1]+'</span><input type="checkbox" data-k="'+r[0]+'"></label>';}
        else if(r[2]==='key'){h+='<div class="lib-set__row lib-set__row--key"><span>'+r[1]+'</span><button type="button" class="lib-set__key" data-bind="'+r[0]+'"></button></div>';}
        else{h+='<label class="lib-set__row" data-row="'+r[0]+'"><span>'+r[1]+'<em data-v="'+r[0]+'"></em></span><input type="range" data-k="'+r[0]+'" min="'+r[3]+'" max="'+r[4]+'" step="'+r[5]+'"></label>';}
      });
      if(g[0]==='sfx'){h+='<p class="lib-set__gyrod">脚步按实际移动速度触发；落地声按下落高度变轻 / 变重。</p>';}
      if(g[0]==='gyro'){h+='<p class="lib-set__gyrod">传感器：<span data-gyrod></span></p>';}
      h+='</div></details>';
    });
    h+='</div><div class="lib-set__ft"><button type="button" class="lib-set__reset">恢复默认</button><button type="button" class="lib-set__ok">完成</button></div><button type="button" class="lib-set__exit">退出我的空间</button><p class="lib-set__tip">电脑：点击画面锁定鼠标 · 鼠标转视角 · WASD 移动 · Shift 跑 · <b data-tipjump></b> 跳 · E 交互 · <b data-tipsnd></b> 大屏声音（大屏附近）· Esc 松开鼠标<br>显卡：<span data-gpu></span></p><p class="lib-set__diag">展墙：<span data-wall></span></p></div>';
    el.innerHTML=h;
    document.addEventListener('keydown',function(e){   /* 改键：在 document 捕获阶段拦截，按钮没拿到焦点（如 Mac Safari）也能收到 */
      if(!binding||!setOpen){return;}
      e.preventDefault();e.stopPropagation();
      if(e.code==='Escape'){binding=null;fillSet();return;}
      if(RESERVED[e.code]||(binding!=='jumpKey'&&S.jumpKey===e.code)||(binding!=='sndKey'&&S.sndKey===e.code)){var b0=el.querySelector('[data-bind="'+binding+'"]');b0.textContent=keyName(e.code)+' 已占用，换一个';return;}
      S[binding]=e.code;binding=null;fillSet();saveS();
    },true);
    el.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('[data-bind]');if(!b){return;}binding=b.getAttribute('data-bind');b.textContent='请按下新按键…';b.classList.add('is-wait');});
    ['pointerdown','touchstart','mousedown','wheel'].forEach(function(ev){el.addEventListener(ev,function(e){e.stopPropagation();});});
    el.addEventListener('keydown',function(e){
      if(e.key==='Escape'&&!binding){e.preventDefault();e.stopPropagation();closeSet();return;}
      if(e.key==='Tab'){e.stopPropagation();trapTab(e,el.querySelector('.lib-set__panel'));return;}
      e.stopPropagation();
    });
    el.addEventListener('input',function(e){
      var k=e.target.getAttribute('data-k');if(!k){return;}
      S[k]=e.target.type==='checkbox'?e.target.checked:parseFloat(e.target.value);
      if(k==='gyro'){gyroSetSess(!S.gyro);setGyro(S.gyro);setTimeout(fillTip,800);setTimeout(fillTip,3200);}
      fillSet();applyS();saveS();
    });
    el.addEventListener('change',function(e){   /* v6q：拖完音量 / 打开某项音效时试听一下（这次操作本身就是手势，顺带解锁音频） */
      var k=e.target.getAttribute('data-k');if(!k||!/^sfx/.test(k)){return;}
      if(e.target.type==='checkbox'&&!e.target.checked){return;}
      sfxUnlock();sfxPreview(k.replace(/V$/,''));
    });
    el.querySelector('.lib-set__x').addEventListener('click',function(){closeSet();});
    el.querySelector('.lib-set__ok').addEventListener('click',function(){closeSet();});
    el.querySelector('.lib-set__exit').addEventListener('click',function(){closeSet(true);if(exitBtn){exitBtn.click();}});   /* v5aa：退出展台从右上角收进设置面板 */
    el.querySelector('.lib-set__reset').addEventListener('click',function(){for(var k in SDEF){S[k]=SDEF[k];}S.gyro=COARSE&&GYRO_HAS;gyroSetSess(!S.gyro);setGyro(S.gyro);fillSet();applyS();saveS();announce('设置已恢复默认');});
    el.addEventListener('click',function(e){if(e.target===el){closeSet();}});
    host.appendChild(el);return el;
  }
  function fillSet(){
    ROWS.forEach(function(r){
      var inp=setEl.querySelector('[data-k="'+r[0]+'"]');
      if(r[2]==='key'){var bb=setEl.querySelector('[data-bind="'+r[0]+'"]');var kn=keyName(S[r[0]]);bb.textContent=kn;bb.setAttribute('aria-label',kn+'，'+r[1]+'，点击修改');bb.classList.remove('is-wait');return;}
      if(r[2]==='sfx'){inp.checked=!!S[r[0]];var rg=setEl.querySelector('[data-k="'+r[0]+'V"]');rg.value=S[r[0]+'V'];rg.disabled=!S[r[0]];
        setEl.querySelector('[data-v="'+r[0]+'V"]').textContent=S[r[0]]?r[6](+S[r[0]+'V']):'关';setEl.querySelector('[data-row="'+r[0]+'"]').classList.toggle('is-mute',!S[r[0]]);return;}
      if(r[2]==='check'){inp.checked=!!S[r[0]];}
      else{inp.value=S[r[0]];setEl.querySelector('[data-v="'+r[0]+'"]').textContent=r[6](+S[r[0]]);}
    });
    ['gyroX','gyroY','gyroInvY'].forEach(function(k){var rw=setEl.querySelector('[data-row="'+k+'"]');if(rw){rw.classList.toggle('is-off',!S.gyro);var ip=rw.querySelector('input');if(ip){ip.disabled=!S.gyro;}}});
    fillTip();
  }
  function fillTip(){var t=setEl&&setEl.querySelector('[data-tipjump]');if(t){t.textContent=keyName(S.jumpKey);}
    var ts=setEl&&setEl.querySelector('[data-tipsnd]');if(ts){ts.textContent=keyName(S.sndKey);}
    var gp=setEl&&setEl.querySelector('[data-gpu]');if(gp){gp.textContent=window.__libGPU||'未知';}
    var gd=setEl&&setEl.querySelector('[data-gyrod]');if(gd){gd.textContent=!GYRO_HAS?'浏览器不支持':(!S.gyro?'未开启':((gyro.nM||gyro.nO)?('正常 · '+(gyro.mode||'等待数据')):(gyro.noData?'不可用：没有收到传感器数据（换 Chrome 打开，或在网站设置里允许「动作传感器」）':'等待数据…')));}
    var wd=setEl&&setEl.querySelector('[data-wall]');if(wd){wd.textContent=wallDiag()+(lib&&lib.wallScreen?' · '+lib.wallScreen.probe():'');}
    var hs=host.querySelector('.lib-hint span');if(hs&&!COARSE){hs.textContent='点击画面锁定鼠标 · 鼠标转视角 · WASD 移动 · Shift 跑 · '+keyName(S.jumpKey)+' 跳 · E 查看展品 / 打开 Folia · '+keyName(S.sndKey)+' 大屏声音（大屏附近）· Esc 松开鼠标';}}
  function openSet(){
    if(!lib||holo.open||fol.open){return;}
    if(!setEl){setEl=buildSet();}
    fillSet();setOpen=true;keys={};joy=null;drag=null;lookDX=lookDY=0;unlockMouse();syncNP();
    knob.style.left='32px';knob.style.top='32px';
    setEl.classList.add('is-on');
    gearEl.setAttribute('aria-expanded','true');
    var sx=setEl.querySelector('.lib-set__x');if(sx){setTimeout(function(){if(setOpen){sx.focus();}},20);}
  }
  function closeSet(silent){
    if(!setOpen){return;}
    binding=null;setOpen=false;setEl.classList.remove('is-on');
    gearEl.setAttribute('aria-expanded','false');
    syncNP();
    if(!silent){gearEl.focus();}
  }
  gearEl.addEventListener('click',function(e){e.stopPropagation();setOpen?closeSet():openSet();});
  ['pointerdown','touchstart','mousedown'].forEach(function(ev){gearEl.addEventListener(ev,function(e){e.stopPropagation();});});
  window.__libSettings=S;
  applyS();
})();
