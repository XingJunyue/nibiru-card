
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

/* 发布会区块：滚动进度驱动；前两段是标语，之后每滚一屏看一件作品（读 exhibits.js）；减动效直接全部平铺 */
document.addEventListener('DOMContentLoaded',function(){
  var outer=document.getElementById('stage');
  if(!outer){return;}
  var host=document.getElementById('stage-works');
  var ex=window.NIBIRU_EXHIBITS||{};
  var list=Object.keys(ex).map(function(k){return ex[k];}).filter(function(e){return e&&e.title&&e.title!=='作品名';});
  if(host){
    list.forEach(function(e,i){
      var pnl=document.createElement('div');pnl.className='stage-panel stage-work';
      var box=document.createElement('div');box.className='work-card';
      var idx=document.createElement('p');idx.className='work-idx';
      var b=document.createElement('b');b.textContent=String(i+1);idx.appendChild(b);idx.appendChild(document.createTextNode(' / '+list.length));box.appendChild(idx);
      if(e.image){var im=document.createElement('img');im.className='work-icon';im.src=e.image;im.alt=e.title;im.loading='lazy';box.appendChild(im);}
      var t=document.createElement('h3');t.className='work-title';t.textContent=e.title;box.appendChild(t);
      if(e.note){var n=document.createElement('p');n.className='work-note';n.textContent=e.note;box.appendChild(n);}
      if(e.desc){var d=document.createElement('p');d.className='work-desc';d.textContent=e.desc;box.appendChild(d);}
      if(e.link){var a=document.createElement('a');a.className='btn work-go';a.href=e.link;a.target='_blank';a.rel='noopener';a.textContent='打开作品 ↗';box.appendChild(a);}
      else if(e.lock){var g=document.createElement('button');g.type='button';g.className='btn work-go';g.textContent='在我的空间里打开';g.addEventListener('click',function(){var o=document.getElementById('library-open');if(o){o.click();}});box.appendChild(g);}
      pnl.appendChild(box);host.parentNode.insertBefore(pnl,host);
    });
    host.parentNode.removeChild(host);
  }
  var panels=outer.querySelectorAll('.stage-panel');
  var N=panels.length;
  /* 标语每段一屏，作品每件 0.6 屏，滚动更紧凑 */
  var w=[],sum=0;
  for(var i=0;i<N;i++){var x=panels[i].classList.contains('stage-work')?60:100;w.push(x);sum+=x;}
  outer.style.height=(sum+100)+'vh';
  var rmq=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)');
  if(rmq&&rmq.matches){outer.style.height='';return;}
  function setPanels(active){
    for(var i=0;i<N;i++){panels[i].classList.toggle('on',i===active);}
  }
  var raf=0,lastActive=-1;
  function apply(){
    raf=0;
    var rect=outer.getBoundingClientRect();
    var total=rect.height-window.innerHeight;
    var p=total>0?Math.max(0,Math.min(1,-rect.top/total)):0;
    var pos=p*sum,acc=0,active=N-1;
    for(var i=0;i<N;i++){acc+=w[i];if(pos<acc){active=i;break;}}
    if(active!==lastActive){setPanels(active);lastActive=active;}
  }
  window.addEventListener('scroll',function(){
    if(!raf){raf=window.requestAnimationFrame(function(){apply();});}
  },{passive:true});
  window.addEventListener('resize',apply);
  apply();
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
