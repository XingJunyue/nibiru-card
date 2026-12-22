/* v9a 湖面动态背景（自写 WebGL，思路参考 React Bits「Silk / Aurora」，未拷贝其代码）
   · 在原有珍珠渐变上画缓慢漂移的横向涌浪 + 细纹闪光，越往下越大（近大远小），顶部交给雾幕
   · 首帧画好后淡入，并把旧的静态波纹 canvas 淡出；WebGL 不可用 / 减少动画时保持原静态湖面
   · 省电：DPR 封顶 2，再按 0.5（手机 0.4）降采样渲染；桌面 30fps、手机 24fps；
     标签页隐藏、进入 3D 空间（html.lib-on）、窗口不可见时整体暂停 */
(function(){
  var lake=document.querySelector('.lake');if(!lake){return;}
  var rmq=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)');
  if(rmq&&rmq.matches){return;}
  var cv=document.createElement('canvas');cv.className='lake-live';cv.setAttribute('aria-hidden','true');
  var gl=null;
  try{gl=cv.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:false,depth:false,stencil:false,preserveDrawingBuffer:false,powerPreference:'low-power'});}catch(e){}
  if(!gl){return;}
  var VS='attribute vec2 p;void main(){gl_Position=vec4(p,0.0,1.0);}';
  var FS=[
    'precision mediump float;',
    'uniform vec2 R;uniform float t;uniform vec3 cH,cL;uniform float aH,aL;',
    'float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}',
    'float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}',
    'float fb(vec2 p){float s=0.0,a=0.5;for(int i=0;i<3;i++){s+=a*n(p);p=p*2.03+vec2(1.7,9.2);a*=0.5;}return s/0.875;}',
    'void main(){',
    '  vec2 uv=gl_FragCoord.xy/R;float y=1.0-uv.y;',
    '  float z=1.0/(y*0.85+0.18);',
    '  float X=(uv.x-0.5)*(R.x/R.y)*z*2.2;',
    '  vec2 q=vec2(X*0.55,z*3.2);',
    '  q.x+=0.55*sin(q.y*0.9+t*0.11);',
    '  q.y+=0.35*sin(q.x*1.3-t*0.07);',
    '  float f=fb(q+vec2(t*0.02,-t*0.06));',
    '  float s=0.5+0.5*sin(q.y*2.1+1.6*sin(q.x*0.8+t*0.09)-t*0.18);',
    '  float m=f*0.62+s*0.38;',
    '  float hi=smoothstep(0.56,0.82,m),lo=smoothstep(0.42,0.18,m);',
    '  float r=n(vec2(X*1.4+t*0.03,z*13.0-t*0.22));',
    '  hi=clamp(hi*0.85+smoothstep(0.80,0.97,r)*0.55,0.0,1.0);',
    '  float fd=smoothstep(0.04,0.32,y);hi*=fd*aH;lo*=fd*aL;',
    '  float a=hi+lo*(1.0-hi);',
    '  gl_FragColor=vec4(cH*hi+cL*lo*(1.0-hi),a);',
    '}'].join('\n');
  function sh(type,src){var s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);return gl.getShaderParameter(s,gl.COMPILE_STATUS)?s:null;}
  var vs=sh(gl.VERTEX_SHADER,VS),fs=sh(gl.FRAGMENT_SHADER,FS);if(!vs||!fs){return;}
  var pr=gl.createProgram();gl.attachShader(pr,vs);gl.attachShader(pr,fs);gl.linkProgram(pr);
  if(!gl.getProgramParameter(pr,gl.LINK_STATUS)){return;}
  gl.useProgram(pr);
  var buf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buf);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
  var loc=gl.getAttribLocation(pr,'p');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,2,gl.FLOAT,false,0,0);
  var U={};['R','t','cH','cL','aH','aL'].forEach(function(k){U[k]=gl.getUniformLocation(pr,k);});
  lake.insertBefore(cv,lake.firstChild.nextSibling);

  var coarse=!!(window.matchMedia&&window.matchMedia('(pointer: coarse)').matches);
  var QUAL=coarse?0.4:0.5,FPS=coarse?24:30,lastW=0,lastH=0;
  function size(){
    var W=window.innerWidth||412,H=Math.max(window.innerHeight||0,640);
    if(lake.clientHeight){H=lake.clientHeight;}
    if(W===lastW&&Math.abs(H-lastH)<80&&lastW){return;}lastW=W;lastH=H; /* 地址栏伸缩不重设尺寸 */
    var d=Math.min(window.devicePixelRatio||1,2)*QUAL;
    cv.width=Math.max(1,Math.round(W*d));cv.height=Math.max(1,Math.round(H*d));
    gl.viewport(0,0,cv.width,cv.height);gl.uniform2f(U.R,cv.width,cv.height);
  }
  /* 主题：读 --pl-canvas 的亮度判断浅 / 深 */
  function hex(c){return [parseInt(c.substr(1,2),16)/255,parseInt(c.substr(3,2),16)/255,parseInt(c.substr(5,2),16)/255];}
  function theme(){
    var bgc=getComputedStyle(document.documentElement).getPropertyValue('--pl-canvas').trim().toUpperCase();
    var light=bgc!=='#1B2328';
    var a=light?['#FFFCF2',0.55,'#5C717B',0.22]:['#ECEFEC',0.10,'#070B0D',0.22];
    var h=hex(a[0]),l=hex(a[2]);
    gl.uniform3f(U.cH,h[0],h[1],h[2]);gl.uniform3f(U.cL,l[0],l[1],l[2]);gl.uniform1f(U.aH,a[1]);gl.uniform1f(U.aL,a[3]);
    if(running){draw(performance.now());}
  }
  var raf=0,running=false,lastF=0,t0=performance.now()-Math.random()*60000,shown=false;
  function draw(now){
    gl.uniform1f(U.t,(now-t0)/1000);
    gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);gl.drawArrays(gl.TRIANGLES,0,3);
    if(!shown){shown=true;lake.classList.add('is-live');}
  }
  function frame(now){
    raf=requestAnimationFrame(frame);
    if(now-lastF<1000/FPS-2){return;}lastF=now;draw(now);
  }
  function want(){return !document.hidden&&!document.documentElement.classList.contains('lib-on');}
  function sync(){
    var w=want();
    if(w&&!running){running=true;size();raf=requestAnimationFrame(frame);}
    else if(!w&&running){running=false;cancelAnimationFrame(raf);raf=0;}
  }
  cv.addEventListener('webglcontextlost',function(e){e.preventDefault();running=false;cancelAnimationFrame(raf);lake.classList.remove('is-live');},false);
  document.addEventListener('visibilitychange',sync);
  new MutationObserver(function(){sync();theme();}).observe(document.documentElement,{attributes:true,attributeFilter:['class','data-theme']});
  var mq=window.matchMedia&&window.matchMedia('(prefers-color-scheme: light)');
  if(mq&&mq.addEventListener){mq.addEventListener('change',theme);}
  if(rmq&&rmq.addEventListener){rmq.addEventListener('change',function(e){if(e.matches){running=false;cancelAnimationFrame(raf);lake.classList.remove('is-live');}});}
  var tm=0;window.addEventListener('resize',function(){clearTimeout(tm);tm=setTimeout(size,200);},{passive:true});
  theme();sync();
})();
