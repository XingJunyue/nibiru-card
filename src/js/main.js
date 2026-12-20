
(function(){
  var statusEl=document.getElementById('a11y-status');
  var statusTimer=0;
  window.__announce=function(msg){
    if(!statusEl||!msg){return;}
    clearTimeout(statusTimer);
    statusEl.textContent='';
    statusTimer=window.setTimeout(function(){statusEl.textContent=msg;},20);
  };
  var copy=function(btn){
    var text=btn.getAttribute('data-copy')||'';
    var origLabel=btn.getAttribute('data-orig-label')||btn.getAttribute('aria-label')||'复制';
    btn.setAttribute('data-orig-label',origLabel);
    var done=function(){btn.classList.remove('is-fail');btn.classList.add('is-copied');btn.textContent='已复制';btn.setAttribute('aria-label','已复制');
      window.__announce('已复制邮箱地址');
      window.setTimeout(function(){btn.classList.remove('is-copied');btn.textContent='复制';btn.setAttribute('aria-label',origLabel);},2400);};
    var fail=function(){btn.classList.remove('is-copied');btn.classList.add('is-fail');btn.textContent='复制失败';btn.setAttribute('aria-label','复制失败');
      window.__announce('复制失败，请手动复制');
      window.setTimeout(function(){btn.classList.remove('is-fail');btn.textContent='复制';btn.setAttribute('aria-label',origLabel);},2400);};
    if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(text).then(done,function(){fallback();});}
    else fallback();
    function fallback(){
      try{
        var ta=document.createElement('textarea');ta.value=text;ta.setAttribute('readonly','');
        ta.style.position='fixed';ta.style.top='-1000px';document.body.appendChild(ta);ta.select();
        var ok=document.execCommand('copy');document.body.removeChild(ta); ok?done():fail();
      }catch(e){fail();}
    }
  };
  Array.prototype.forEach.call(document.querySelectorAll('[data-copy-btn]'),function(btn){btn.addEventListener('click',function(){copy(btn);});});
  var dlg=document.getElementById('lightbox');
  dlg.addEventListener('click',function(e){if(e.target===dlg){dlg.close();}});
  var dlgClose=document.getElementById('dlg-close');
  if(dlgClose){dlgClose.addEventListener('click',function(){dlg.close();});}
  var qrBtn=document.getElementById('qr-open');
  var qrSrc='assets/douyin-qr.png';
  if(qrBtn){
    var openQr=function(){
      var inner=dlg.querySelector('.dialog-inner');
      inner.innerHTML='';
      var big=document.createElement('img');
      big.src=qrSrc;big.alt='抖音二维码';
      big.style.cssText='width:100%;height:100%;object-fit:contain;border-radius:8px;background:#FFFFFF;padding:12px';
      inner.appendChild(big);
      var cap=document.getElementById('dlg-cap');
      if(cap){cap.textContent='扫码关注 · 点空白处关闭';}
      dlg.showModal();
    };
    qrBtn.addEventListener('click',openQr);
    qrBtn.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();openQr();}});
  }
})();

/* 发布会区块：滚动进度驱动，两段标语切换；减动效直接静态显示 */
(function(){
  var outer=document.getElementById('stage');
  if(!outer){return;}
  var panels=outer.querySelectorAll('.stage-panel'),N=panels.length;
  outer.style.height=(N*100+50)+'vh';
  var rmq=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)');
  if(rmq&&rmq.matches){outer.style.height='';for(var j=0;j<N;j++){panels[j].classList.add('on');}return;}
  var raf=0,last=-1;
  function apply(){
    raf=0;
    var rect=outer.getBoundingClientRect(),total=rect.height-window.innerHeight;
    var p=total>0?Math.max(0,Math.min(1,-rect.top/total)):0;
    var a=Math.min(N-1,Math.floor(p*N));
    if(a!==last){for(var i=0;i<N;i++){panels[i].classList.toggle('on',i===a);}last=a;}
  }
  window.addEventListener('scroll',function(){if(!raf){raf=window.requestAnimationFrame(apply);}},{passive:true});
  apply();
})();

/* 作品展示轮播：拖动浏览 · 点击放大 · 自动轮播（交互后暂停 6 秒） */
document.addEventListener('DOMContentLoaded',function(){
  var box=document.getElementById('shots'),list=window.NIBIRU_SHOTS||[];
  if(!box||!list.length){return;}
  var lb=document.createElement('div');lb.className='shot-box';lb.setAttribute('role','dialog');lb.setAttribute('aria-modal','true');
  var lbImg=document.createElement('img'),lbCap=document.createElement('p'),lbWrap=document.createElement('div');
  lbWrap.appendChild(lbImg);lbWrap.appendChild(lbCap);lb.appendChild(lbWrap);document.body.appendChild(lb);
  function closeLb(){lb.classList.remove('open');}
  lb.addEventListener('click',closeLb);
  document.addEventListener('keydown',function(e){if(e.key==='Escape'){closeLb();}});
  var items=list.map(function(it){
    var f=document.createElement('figure');f.className='shot';f.setAttribute('role','listitem');f.tabIndex=0;
    var im=document.createElement('img');im.src=it.src;im.alt=it.app+' · '+it.cap;im.loading='lazy';im.draggable=false;
    var fc=document.createElement('figcaption');fc.textContent=it.app;var sp=document.createElement('span');sp.textContent=it.cap;fc.appendChild(sp);
    f.appendChild(im);f.appendChild(fc);box.appendChild(f);
    function open(){lbImg.src=it.src;lbImg.alt=im.alt;lbCap.textContent=it.app+' · '+it.cap;lb.classList.add('open');}
    f.addEventListener('click',function(){if(!moved){open();}});
    f.addEventListener('keydown',function(e){if(e.key==='Enter'){open();}});
    return f;
  });
  /* 鼠标拖动（触屏用原生滑动） */
  var down=false,sx=0,sl=0,moved=false;
  box.addEventListener('pointerdown',function(e){if(e.pointerType!=='mouse'){return;}down=true;moved=false;sx=e.clientX;sl=box.scrollLeft;pause();});
  window.addEventListener('pointermove',function(e){if(!down){return;}var dx=e.clientX-sx;if(Math.abs(dx)>4){moved=true;box.classList.add('is-drag');}box.scrollLeft=sl-dx;});
  window.addEventListener('pointerup',function(){if(!down){return;}down=false;box.classList.remove('is-drag');setTimeout(function(){moved=false;},50);});
  box.addEventListener('touchstart',pause,{passive:true});
  box.addEventListener('wheel',pause,{passive:true});
  /* 高亮居中的一张 */
  function current(){var c=box.scrollLeft+box.clientWidth/2,best=0,bd=1e9;
    items.forEach(function(f,i){var m=f.offsetLeft+f.offsetWidth/2,d=Math.abs(m-c);if(d<bd){bd=d;best=i;}});return best;}
  var raf=0;box.addEventListener('scroll',function(){if(raf){return;}raf=requestAnimationFrame(function(){raf=0;var k=current();items.forEach(function(f,i){f.classList.toggle('on',i===k);});});},{passive:true});
  items[0].classList.add('on');
  /* 自动轮播 */
  var rmq=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)');
  var hold=0,vis=false;
  function pause(){hold=Date.now()+6000;}
  if('IntersectionObserver' in window){new IntersectionObserver(function(es){vis=es[0].isIntersecting;}).observe(box);}else{vis=true;}
  if(!(rmq&&rmq.matches)){setInterval(function(){
    if(!vis||down||Date.now()<hold||lb.classList.contains('open')||document.hidden){return;}
    var n=(current()+1)%items.length,f=items[n];
    box.scrollTo({left:f.offsetLeft+f.offsetWidth/2-box.clientWidth/2,behavior:'smooth'});
  },3000);}
});

/* 作品卡片：读 exhibits.js 的展品表，紧凑列表（图标 / 名字 / 版本 / 介绍 / 下载 + GitHub） */
document.addEventListener('DOMContentLoaded',function(){
  var host=document.getElementById('works-list');if(!host){return;}
  var ex=window.NIBIRU_EXHIBITS||{};
  function el(t,c,txt){var e=document.createElement(t);if(c){e.className=c;}if(txt){e.textContent=txt;}return e;}
  function btn(txt,href,ghost){var a=el('a','btn'+(ghost?' btn--ghost':''),txt);a.href=href;a.target='_blank';a.rel='noopener';return a;}
  Object.keys(ex).forEach(function(k){var e=ex[k];if(!e||!e.title||e.title==='作品名'){return;}
    var c=el('article','wk');
    if(e.image){var im=el('img','wk-icon');im.src=e.image;im.alt=e.title;im.loading='lazy';c.appendChild(im);}
    var h=el('div','wk-head');h.appendChild(el('h3','wk-title',e.title));
    if(e.version){h.appendChild(el('span','wk-ver',e.version));}
    if(e.note){h.appendChild(el('span','wk-note',e.note));}
    c.appendChild(h);
    if(e.desc){c.appendChild(el('p','wk-desc',e.desc));}
    var act=el('div','wk-act');
    if(e.download){act.appendChild(btn('下载 APK',e.download));}
    if(e.link){act.appendChild(btn('GitHub',e.link,!!e.download));}
    if(!e.link&&e.lock){var g=el('button','btn','在我的空间里打开');g.type='button';g.addEventListener('click',function(){var o=document.getElementById('library-open');if(o){o.click();}});act.appendChild(g);}
    if(act.childNodes.length){c.appendChild(act);}
    host.appendChild(c);
  });
});

/* 三态主题：跟随系统 / 浅色 / 深色，选择记入本地存储，默认跟随系统 */
(function(){
  var root=document.documentElement;
  var btn=document.getElementById('theme-switch');
  var order=['system','light','dark'];
  var names={system:'跟随系统',light:'浅色',dark:'深色'};
  function stored(){
    try{return window.localStorage.getItem('theme');}catch(e){return null;}
  }
  function save(v){
    try{window.localStorage.setItem('theme',v);}catch(e){}
  }
  function current(){
    var v=root.getAttribute('data-theme');
    return (v==='light'||v==='dark')?v:'system';
  }
  function render(){
    if(!btn){return;}
    var shown=current();
    var label='主题 · '+names[shown];
    btn.textContent=label;
    btn.setAttribute('aria-label',label+'，点击切换主题模式');
  }
  function apply(t,announce){
    if(t==='system'){root.removeAttribute('data-theme');}
    else{root.setAttribute('data-theme',t);}
    save(t);render();
    if(announce&&window.__announce){window.__announce('主题已切换为：'+names[current()]);}
  }
  var saved=stored();
  if(saved!=='light'&&saved!=='dark'&&saved!=='system'){saved='system';}
  apply(saved,false);
  if(btn){
    btn.addEventListener('click',function(){
      var i=order.indexOf(current());
      apply(order[(i+1)%order.length],true);
    });
  }
  var mq=window.matchMedia&&window.matchMedia('(prefers-color-scheme: light)');
  if(mq&&mq.addEventListener){mq.addEventListener('change',function(){if(!root.getAttribute('data-theme')){render();}});}
})();

/* 指针跟随：非减动效才启。桌面鼠标常开；触屏仅手指按住时生效，抬起复位。rAF 节流 */
(function(){
  var root=document.documentElement;
  function reduced(){return !!(window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches);}
  if(reduced()){return;}
  root.setAttribute('data-follow','on');
  var raf=0,hx=50,hy=50,touching=false;
  function apply(){
    raf=0;
    var tx=Math.max(-1,Math.min(1,(hx-50)/50));
    var ty=Math.max(-1,Math.min(1,(hy-50)/50));
    root.style.setProperty('--tiltX',tx.toFixed(3));
    root.style.setProperty('--tiltY',ty.toFixed(3));
    root.style.setProperty('--hx',hx.toFixed(2)+'%');
    root.style.setProperty('--hy',hy.toFixed(2)+'%');
  }
  function queue(){if(!raf){raf=window.requestAnimationFrame(function(){apply();});}}
  function fromClient(x,y){
    var b=root.getBoundingClientRect();
    if(!b.width||!b.height){return;}
    hx=Math.max(0,Math.min(100,(x-b.left)/b.width*100));
    hy=Math.max(0,Math.min(100,(y-b.top)/b.height*100));
    queue();
  }
  function reset(){
    if(raf){cancelAnimationFrame(raf);raf=0;}
    hx=50;hy=50;touching=false;
    root.style.setProperty('--tiltX','0');
    root.style.setProperty('--tiltY','0');
    root.style.setProperty('--hx','50%');
    root.style.setProperty('--hy','50%');
  }
  document.addEventListener('pointermove',function(e){
    if(e.pointerType==='touch'){return;}
    fromClient(e.clientX,e.clientY);
  },{passive:true});
  document.addEventListener('pointerleave',reset);
  document.addEventListener('touchstart',function(e){
    touching=true;
    if(e.touches&&e.touches[0]){fromClient(e.touches[0].clientX,e.touches[0].clientY);}
  },{passive:true});
  document.addEventListener('touchmove',function(e){
    if(!touching){return;}
    if(e.touches&&e.touches[0]){fromClient(e.touches[0].clientX,e.touches[0].clientY);}
  },{passive:true});
  document.addEventListener('touchend',reset,{passive:true});
  document.addEventListener('touchcancel',reset,{passive:true});
})();

/* 联系悬浮钮：开弹层，Esc/点空白关（dialog 原生行为） */
(function(){
  var fab=document.getElementById('contact-fab');
  var dlg=document.getElementById('contact-dlg');
  if(!fab||!dlg){return;}
  fab.addEventListener('click',function(){dlg.showModal();});
  document.getElementById('cd-close').addEventListener('click',function(){dlg.close();});
  dlg.addEventListener('click',function(e){if(e.target===dlg){dlg.close();}});
})();

/* 3D 书库已移到 js/lib3d.js（按需加载 three.js r171 场景 js/lib3d-scene.js） */
