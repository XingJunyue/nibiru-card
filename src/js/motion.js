/* v9a 动效层（纯原生 JS 自写，灵感来自 React Bits 的 SplitText / BlurText / ShinyText / CountUp、
   Aceternity 的卡片光斑、motion-primitives 的磁吸 / 弹簧按压；没有拷贝任何库代码）
   边界：不碰液态玻璃（只用独立的 translate / scale 属性，不改 .btn 原有 transform / transition / 材质），
   不碰联系方式区域（aside[aria-label="联系方式"] 内一律跳过），不碰作品轮播内部；
   不注册任何 touch 监听，pointer 监听全部 passive、从不 preventDefault，手机竖滑照常滚页面。 */
(function(){
  var root=document.documentElement;
  var rmq=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)');
  var reduced=!!(rmq&&rmq.matches);
  var fine=!!(window.matchMedia&&window.matchMedia('(hover: hover) and (pointer: fine)').matches);
  function inContact(el){return !!(el.closest&&el.closest('aside[aria-label="联系方式"]'));}

  /* ---------- 1. 文字：按字素拆分（中文 / emoji 安全），模糊入场 + 一道珍珠光泽 ---------- */
  var seg=null;try{if(window.Intl&&Intl.Segmenter){seg=new Intl.Segmenter('zh',{granularity:'grapheme'});}}catch(e){}
  function graphemes(s){
    if(seg){var out=[],it=seg.segment(s)[Symbol.iterator](),r;while(!(r=it.next()).done){out.push(r.value.segment);}return out;}
    return Array.from(s);
  }
  /* 把纯文本节点换成：读屏用的完整文字（.sr）+ 视觉用的逐字 span（aria-hidden）。拉丁单词整体不折行 */
  function split(el,opt){
    if(el.getAttribute('data-split')){return el.querySelectorAll('.mo-ch');}
    var text=el.textContent;el.setAttribute('data-split','1');
    var sr=document.createElement('span');sr.className='sr';sr.textContent=text;
    var vis=document.createElement('span');vis.className='mo-vis';vis.setAttribute('aria-hidden','true');
    var i=0,word=null;
    graphemes(text).forEach(function(g){
      if(/^\s+$/.test(g)){word=null;vis.appendChild(document.createTextNode(' '));return;}
      var c=document.createElement('span');c.className='mo-ch';c.textContent=g;c.style.setProperty('--i',i++);
      if(/^[A-Za-z0-9\/.\-]$/.test(g)){ /* 拉丁 / 数字：同一个词包一层，防止词中间折行 */
        if(!word){word=document.createElement('span');word.className='mo-word';vis.appendChild(word);}
        word.appendChild(c);
      }else{word=null;vis.appendChild(c);}
    });
    el.textContent='';el.appendChild(sr);el.appendChild(vis);
    el.style.setProperty('--n',i);
    if(opt&&opt.shine){addShine(el,vis);}
    return vis.querySelectorAll('.mo-ch');
  }
  /* 光泽：复制一份同排版的字，整体加移动的线性遮罩，所以折行时光带也是连续的 */
  function addShine(el,vis){
    var s=vis.cloneNode(true);s.className='mo-shine';s.setAttribute('aria-hidden','true');
    el.classList.add('mo-has-shine');el.appendChild(s);
  }
  function shineOnce(el){
    var s=el.querySelector('.mo-shine');if(!s){return;}
    s.classList.remove('is-run');void s.offsetWidth;s.classList.add('is-run');
  }

  /* 数字计数：kicker 里的 01 / 02 / 03 由 00 滚上去（同轮播计数的竖向转轮） */
  function reel(el){
    var chs=el.querySelectorAll('.mo-ch');
    Array.prototype.forEach.call(chs,function(c){
      var d=c.textContent;if(!/^[0-9]$/.test(d)||d==='0'){return;}
      var n=+d,box=document.createElement('span');box.className='mo-reel';
      for(var k=0;k<=n;k++){var s=document.createElement('span');s.textContent=k;box.appendChild(s);}
      box.style.setProperty('--to',n);c.textContent='';c.appendChild(box);c.classList.add('mo-digit');
    });
  }

  var titles=[];
  var hero=document.querySelector('.ht-name');
  if(hero){split(hero,{shine:true});titles.push(hero);}
  Array.prototype.forEach.call(document.querySelectorAll('main .sec-title'),function(h){split(h,{shine:true});h.classList.add('mo-blur');titles.push(h);});
  Array.prototype.forEach.call(document.querySelectorAll('main .sec-kicker'),function(k){split(k);reel(k);k.classList.add('mo-rise');titles.push(k);});
  /* 发布会大字：原有逐字 span 保留，只补模糊与光泽 */
  var stageLine=document.querySelector('#stage .stage-line');
  if(stageLine&&!stageLine.querySelector('.mo-shine')){
    var sh=document.createElement('span');sh.className='mo-shine';sh.setAttribute('aria-hidden','true');
    Array.prototype.forEach.call(stageLine.children,function(c){var x=document.createElement('span');x.textContent=c.textContent;sh.appendChild(x);});
    stageLine.classList.add('mo-has-shine');stageLine.appendChild(sh);
  }

  if(reduced){root.classList.add('mo-static');root.classList.remove('mo');return;}
  root.classList.add('mo');

  /* ---------- 2. 入场：标题 / 卡片 / 按钮，看见一次播一次 ---------- */
  function revealTargets(){
    var out=[];
    titles.forEach(function(t){out.push(t);});
    ['.hero .avatar','.carousel-shell','.gallery-hint','.foot'].forEach(function(q){
      Array.prototype.forEach.call(document.querySelectorAll(q),function(e){if(!inContact(e)){e.classList.add('mo-up');out.push(e);}});
    });
    return out;
  }
  function show(el){
    if(el.classList.contains('is-in')){return;}
    void el.offsetWidth; /* 先把初始状态算出来，否则同一帧加类不会有过渡 */
    el.classList.add('is-in');
    if(el.classList.contains('mo-has-shine')){
      var n=+(el.style.getPropertyValue('--n')||5);
      setTimeout(function(){shineOnce(el);},Math.min(1400,380+n*55));
    }
  }
  var io=null;
  if('IntersectionObserver' in window){
    io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){show(e.target);io.unobserve(e.target);}});},{rootMargin:'0px 0px -8% 0px',threshold:0.12});
  }
  function watch(el){if(io){io.observe(el);}else{show(el);}}
  revealTargets().forEach(watch);
  /* 首屏名字：下一帧就播，之后每 9 秒一道很淡的光 */
  if(hero){requestAnimationFrame(function(){requestAnimationFrame(function(){show(hero);});});
    setInterval(function(){if(!document.hidden&&hero.getBoundingClientRect().bottom>0){shineOnce(hero);}},9000);}
  /* 发布会：面板切到 .on 时扫一道光 */
  if(stageLine){var p=stageLine.closest('.stage-panel');
    if(p){new MutationObserver(function(){if(p.classList.contains('on')){setTimeout(function(){shineOnce(stageLine);},620);}}).observe(p,{attributes:true,attributeFilter:['class']});}}
  /* 下载卡片是 main.js 在 DOMContentLoaded 后生成的，晚一点再挂 */
  function hookCards(){
    var cards=document.querySelectorAll('#works-list .wk');
    Array.prototype.forEach.call(cards,function(c,i){
      if(c.getAttribute('data-mo')){return;}c.setAttribute('data-mo','1');
      c.classList.add('mo-up');c.style.setProperty('--d',(i%4)*90+'ms');watch(c);
      var spot=document.createElement('span');spot.className='wk-spot';spot.setAttribute('aria-hidden','true');c.appendChild(spot);
      tilt(c);
    });
    Array.prototype.forEach.call(document.querySelectorAll('main .btn, .theme-switch'),function(b){if(!inContact(b)){spring(b);}});
  }

  /* ---------- 3. 微交互 ---------- */
  /* 弹簧：临界阻尼稍欠一点，用 rAF 解，结果写到独立的 translate / scale 属性 */
  function Spring(k,c){this.x=0;this.v=0;this.to=0;this.k=k;this.c=c;}
  Spring.prototype.step=function(dt){var f=-this.k*(this.x-this.to)-this.c*this.v;this.v+=f*dt;this.x+=this.v*dt;return Math.abs(this.v)>1e-3||Math.abs(this.x-this.to)>1e-3;};
  function spring(b){
    if(b.getAttribute('data-mo-spring')){return;}b.setAttribute('data-mo-spring','1');
    var sx=new Spring(170,14),sy=new Spring(170,14),ss=new Spring(520,22),raf=0,last=0;
    ss.x=ss.to=1;
    var mag=fine&&!b.classList.contains('theme-switch');
    function loop(now){
      var dt=Math.min(0.032,(now-(last||now))/1000)||0.016;last=now;
      var a=sx.step(dt),c=sy.step(dt),d=ss.step(dt);
      b.style.translate=sx.x.toFixed(2)+'px '+sy.x.toFixed(2)+'px';
      b.style.scale=ss.x.toFixed(4);
      if(a||c||d){raf=requestAnimationFrame(loop);}else{raf=0;last=0;if(!sx.to&&!sy.to&&ss.to===1){b.style.translate='';b.style.scale='';}}
    }
    function kick(){if(!raf){last=0;raf=requestAnimationFrame(loop);}}
    if(mag){
      b.addEventListener('pointermove',function(e){if(e.pointerType!=='mouse'){return;}
        var r=b.getBoundingClientRect();sx.to=((e.clientX-r.left)/r.width-0.5)*Math.min(10,r.width*0.08);sy.to=((e.clientY-r.top)/r.height-0.5)*6;kick();},{passive:true});
      b.addEventListener('pointerleave',function(){sx.to=0;sy.to=0;kick();},{passive:true});
    }
    b.addEventListener('pointerdown',function(){ss.to=0.94;kick();},{passive:true});
    function up(){if(ss.to!==1){ss.to=1;ss.v+=1.2;kick();}}
    b.addEventListener('pointerup',up,{passive:true});b.addEventListener('pointercancel',up,{passive:true});b.addEventListener('pointerleave',up,{passive:true});
  }
  /* 下载卡片：桌面鼠标 3D 微倾 + 光斑跟随；手机只有按下时的光斑（不倾斜，不影响滚动） */
  function tilt(c){
    var raf=0,tx=0,ty=0,px=50,py=50;
    function paint(){raf=0;c.style.setProperty('--mx',px.toFixed(1)+'%');c.style.setProperty('--my',py.toFixed(1)+'%');
      if(fine){c.style.transform='perspective(900px) rotateX('+ty.toFixed(2)+'deg) rotateY('+tx.toFixed(2)+'deg)';}}
    function at(e){var r=c.getBoundingClientRect();px=(e.clientX-r.left)/r.width*100;py=(e.clientY-r.top)/r.height*100;
      tx=(px/100-0.5)*5;ty=-(py/100-0.5)*5;if(!raf){raf=requestAnimationFrame(paint);}}
    c.addEventListener('pointerenter',function(e){c.classList.add('is-hot');at(e);},{passive:true});
    c.addEventListener('pointermove',function(e){if(e.pointerType==='mouse'){at(e);}},{passive:true});
    c.addEventListener('pointerdown',function(e){c.classList.add('is-hot');at(e);},{passive:true});
    function leave(){c.classList.remove('is-hot');tx=ty=0;if(fine){c.style.transform='';}}
    c.addEventListener('pointerleave',leave,{passive:true});c.addEventListener('pointercancel',leave,{passive:true});
    c.addEventListener('pointerup',function(e){if(e.pointerType!=='mouse'){leave();}},{passive:true});
  }
  document.addEventListener('DOMContentLoaded',function(){setTimeout(hookCards,0);});
  window.addEventListener('load',hookCards);setTimeout(hookCards,0);
  /* 兜底：任何原因没触发入场，3 秒后全部显示 */
  setTimeout(function(){Array.prototype.forEach.call(document.querySelectorAll('.mo-up:not(.is-in),.mo-blur:not(.is-in),.mo-rise:not(.is-in)'),function(e){var r=e.getBoundingClientRect();if(r.top<innerHeight&&r.bottom>0){show(e);}});},3000);
})();
