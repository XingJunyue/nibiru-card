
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
