/* v5al：展品全息窗口背景 = 无边框液态玻璃。用户给的黑白大理石流体图做底，片元着色器做缓慢流动（fbm 域扭曲），
   取高 mip 当磨砂、低 mip 求法线做高光，边缘做折射放大 + 色散 + 一道细高光；只在窗口打开时渲染。不支持 WebGL 时退回静态 CSS 背景。 */
(function(){
  var SRC='assets/holo-marble.webp?v5al';
  var VS='attribute vec2 p;void main(){gl_Position=vec4(p,0.0,1.0);}';
  var FS=[
    'precision highp float;uniform sampler2D T;uniform vec2 R;uniform float t,rad,dp;',
    'float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}',
    'float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}',
    'float fb(vec2 p){float s=0.0,a=0.5;for(int i=0;i<4;i++){s+=a*n(p);p=p*2.03+vec2(1.7,9.2);a*=0.5;}return s;}',
    'float f3(vec2 p){float s=0.0,a=0.5;for(int i=0;i<3;i++){s+=a*n(p);p=p*2.03+vec2(1.7,9.2);a*=0.5;}return s+0.0625*0.5;}',
    'float sd(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return length(max(q,0.0))+min(max(q.x,q.y),0.0)-r;}',
    'float L(vec2 u,float b){return texture2D(T,u,b).r;}',
    'void main(){',
    '  vec2 fc=gl_FragCoord.xy,c=fc-R*0.5;',
    '  float d=sd(c,R*0.5,rad);',
    '  float a=1.0-smoothstep(-1.0*dp,0.5*dp,d);',
    '  if(a<=0.0){gl_FragColor=vec4(0.0);return;}',
    '  vec2 q=fc/R.y;',
    '  vec2 w=vec2(f3(q*1.5+vec2(0.0,t*0.045)),f3(q*1.5+vec2(5.2,-t*0.038)));',
    '  vec2 w2=vec2(fb(q*2.6+w*1.8+vec2(t*0.02,1.3)),fb(q*2.6+w*1.8+vec2(8.3,-t*0.025)));',
    '  vec2 uv=q*vec2(0.42,0.84)+w2*0.22+vec2(t*0.004,t*0.0015);',
    '  float e=smoothstep(-34.0*dp,0.0,d);',
    '  vec2 dir=normalize(c+0.001);',
    '  vec2 off=dir*e*e*0.035;',
    '  uv-=off*1.2;',
    '  float fr=L(uv+off*0.25,2.6),fg=L(uv,2.6),fbb=L(uv-off*0.25,2.6);',
    '  vec3 base=mix(vec3(0.035,0.037,0.042),vec3(0.40,0.41,0.43),vec3(fr,fg,fbb));',
    '  vec2 dx=vec2(1.5/2048.0,0.0),dy=vec2(0.0,1.5/1024.0);',
    '  float gx=L(uv+dx,1.8)-L(uv-dx,1.8),gy=L(uv+dy,1.8)-L(uv-dy,1.8);',
    '  vec3 N=normalize(vec3(-gx,-gy,0.22));',
    '  vec3 Ld=normalize(vec3(-0.45,0.65,0.9));',
    '  float sp=pow(max(dot(reflect(-Ld,N),vec3(0,0,1)),0.0),28.0);',
    '  vec3 col=base+sp*0.28;',
    '  col+=0.07*smoothstep(0.35,1.0,fc.y/R.y);',
    '  float rim=1.0-smoothstep(0.0,2.2*dp,abs(d+1.6*dp));',
    '  float top=0.45+0.55*clamp(dot(dir,normalize(vec2(-0.5,0.85))),0.0,1.0);',
    '  col+=rim*top*0.38+e*e*0.05;',
    '  float al=a*0.93;',
    '  gl_FragColor=vec4(col*al,al);',
    '}'].join('\n');
  function attach(panel,holo){
    var cv=document.createElement('canvas');cv.className='holo__liquid';cv.setAttribute('aria-hidden','true');
    panel.insertBefore(cv,panel.firstChild);
    var gl=null;try{gl=cv.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:false});}catch(e){}
    function fail(){cv.remove();panel.classList.add('is-noliquid');}
    if(!gl){fail();return;}
    function sh(tp,s){var o=gl.createShader(tp);gl.shaderSource(o,s);gl.compileShader(o);if(!gl.getShaderParameter(o,gl.COMPILE_STATUS)){throw new Error(gl.getShaderInfoLog(o));}return o;}
    var pr;
    try{pr=gl.createProgram();gl.attachShader(pr,sh(gl.VERTEX_SHADER,VS));gl.attachShader(pr,sh(gl.FRAGMENT_SHADER,FS));gl.linkProgram(pr);if(!gl.getProgramParameter(pr,gl.LINK_STATUS)){throw new Error('link');}}catch(e){fail();return;}
    gl.useProgram(pr);
    var b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
    var lp=gl.getAttribLocation(pr,'p');gl.enableVertexAttribArray(lp);gl.vertexAttribPointer(lp,2,gl.FLOAT,false,0,0);
    var uR=gl.getUniformLocation(pr,'R'),uT=gl.getUniformLocation(pr,'t'),uRad=gl.getUniformLocation(pr,'rad'),uDp=gl.getUniformLocation(pr,'dp');
    var tex=gl.createTexture(),ready=false;
    var W=0,H=0,dp=1,raf=0,running=false,t0=performance.now();
    function upload(src){
      gl.bindTexture(gl.TEXTURE_2D,tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.LUMINANCE,gl.LUMINANCE,gl.UNSIGNED_BYTE,src);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.MIRRORED_REPEAT);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.MIRRORED_REPEAT);
      var an=gl.getExtension('EXT_texture_filter_anisotropic');if(an){gl.texParameterf(gl.TEXTURE_2D,an.TEXTURE_MAX_ANISOTROPY_EXT,4);}
      ready=true;if(src.close){src.close();}
      if(!W){cv.width=1;cv.height=1;gl.viewport(0,0,1,1);gl.uniform2f(uR,1,1);gl.uniform1f(uT,0);gl.uniform1f(uRad,0);gl.uniform1f(uDp,1);gl.drawArrays(gl.TRIANGLES,0,3);}   /* 预热：让驱动现在就把着色器编译完 */
      if(running){draw(performance.now());}else if(isReduced()&&!document.hidden&&document.body.classList.contains('lib-open')&&(holo.classList.contains('is-on')||holo.classList.contains('is-out'))){draw(t0);}
    }
    /* v7a：推迟到全息窗口真正打开时才拉取底图，避免进 3D 空间时白白下载 910 KB 并在后台跑循环 */
    var loaded=false;
    function ensureLoaded(){
      if(loaded){return;}
      loaded=true;
      fetch(SRC).then(function(r){if(!r.ok){throw 0;}return r.blob();}).then(function(bl){
        return window.createImageBitmap?createImageBitmap(bl):new Promise(function(res,rej){var im=new Image();im.onload=function(){res(im);};im.onerror=rej;im.src=URL.createObjectURL(bl);});
      }).then(function(bm){upload(bm);}).catch(fail);
    }
    var rad=24,lastD=0;
    /* v5an：尺寸用 ResizeObserver 记下来，不在每帧读布局（clientWidth / getComputedStyle 会逼浏览器同步重排） */
    function size(cw,ch){
      dp=Math.min(window.devicePixelRatio||1,3);
      var w=Math.round(cw*dp),h=Math.round(ch*dp);
      if(w!==W||h!==H){W=w;H=h;cv.width=w;cv.height=h;}
      rad=parseFloat(getComputedStyle(panel).borderTopLeftRadius)||24;
    }
    if(window.ResizeObserver){new ResizeObserver(function(es){var r=es[es.length-1].contentRect,bs=es[es.length-1].borderBoxSize;
      if(bs&&bs[0]){size(bs[0].inlineSize,bs[0].blockSize);}else{size(panel.offsetWidth,panel.offsetHeight);}if(running){draw(performance.now());}}).observe(panel);}
    function draw(now){
      if(!ready||!W||!H){return;}
      gl.viewport(0,0,W,H);
      gl.uniform2f(uR,W,H);gl.uniform1f(uT,(now-t0)/1000);gl.uniform1f(uRad,rad*dp);gl.uniform1f(uDp,dp);
      gl.drawArrays(gl.TRIANGLES,0,3);
    }
    function stopLoop(){if(running){running=false;cancelAnimationFrame(raf);raf=0;}}
    /* v5an：流速很慢（每秒挪不到 5%），30 帧和 60 帧肉眼看不出差别，GPU 省一半，全息窗口里的动画 / 输入更跟手 */
    function isReduced(){return !!(document.documentElement.getAttribute('data-reduce-motion')==='on'||(window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches));}
    function loop(now){
      if(!running||document.hidden||!document.body.classList.contains('lib-open')){stopLoop();return;}
      if(isReduced()){draw(t0);stopLoop();return;}
      raf=requestAnimationFrame(loop);if(now-lastD<31){return;}lastD=now;draw(now);
    }
    function check(){
      var visible=!document.hidden&&document.body.classList.contains('lib-open');
      var on=visible&&(holo.classList.contains('is-on')||holo.classList.contains('is-out'));
      if(on&&!running){
        ensureLoaded();
        if(!window.ResizeObserver){size(panel.offsetWidth,panel.offsetHeight);}
        lastD=0;
        if(isReduced()){draw(t0);}
        else{running=true;raf=requestAnimationFrame(loop);}
      }
      else if(!on&&running){stopLoop();}
    }
    new MutationObserver(check).observe(holo,{attributes:true,attributeFilter:['class']});
    new MutationObserver(check).observe(document.body,{attributes:true,attributeFilter:['class']});
    document.addEventListener('visibilitychange',check);
    cv.addEventListener('webglcontextlost',function(e){e.preventDefault();stopLoop();});
    check();
  }
  window.NIBIRU_holoLiquid=attach;
})();
