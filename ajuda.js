/* ══ Um Só Corpo — Ajuda ══
   Tutoriais com passo a passo + "Mostrar na tela" (tour que destaca cada botão).
   Usado no portal dos membros (front.html) e no gerenciador (gerenciador.html).

   USCAjuda.montar(caixa, tutoriais, opcoes)   desenha a lista com busca
   USCAjuda.atualizar()                        redesenha (ex.: depois de mudar permissões/plano)
   USCAjuda.focar(idOuGrupo)                   abre e rola até um tutorial ou grupo
   USCAjuda.mostrar(id)                        roda o tour de um tutorial
   USCAjuda.tour(passos, opcoes)               roda um tour avulso

   Tutorial: {id, grupo, ico, titulo, resumo, quando(), dica, passos:[{t, alvo, antes(), titulo}]}
   - t: texto do passo (HTML simples, escrito por nós)
   - alvo: seletor CSS ou função que devolve o elemento a destacar
   - antes(): prepara a tela (trocar de aba, abrir um card…). Pode devolver o tempo de espera em ms.
*/
(function(){
'use strict';

var CSS = [
'.aj-busca{position:relative;margin:0 0 .9rem}',
'.aj-busca i{position:absolute;left:.95rem;top:50%;transform:translateY(-50%);color:var(--fg2);font-size:.85rem;pointer-events:none}',
'.aj-busca input{width:100%;box-sizing:border-box;padding:.8rem 1rem .8rem 2.5rem;border-radius:14px;border:1px solid var(--line,var(--border));background:var(--surface2,var(--surface));color:var(--fg);font:inherit;font-size:.92rem;outline:none}',
'.aj-busca input:focus{border-color:var(--accent)}',
'.aj-atalhos{display:flex;gap:.45rem;overflow-x:auto;padding:0 0 .35rem;margin:0 0 .6rem;scrollbar-width:none}',
'.aj-atalhos::-webkit-scrollbar{display:none}',
'.aj-atalho{flex-shrink:0;display:inline-flex;align-items:center;gap:.4rem;padding:.45rem .8rem;border-radius:20px;border:1px solid var(--line,var(--border));background:var(--surface);color:var(--fg2);font:inherit;font-size:.78rem;font-weight:700;cursor:pointer}',
'.aj-atalho i{color:var(--accent)}',
'.aj-atalho:hover{color:var(--fg);border-color:var(--accent)}',
'.aj-grupo{display:flex;align-items:center;gap:.5rem;margin:1.2rem .2rem .55rem;font-size:.78rem;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--fg2)}',
'.aj-grupo:first-of-type{margin-top:.4rem}',
'.aj-grupo i{color:var(--accent)}',
'.aj-tut{border:1px solid var(--line,var(--border));border-radius:16px;background:var(--surface);margin:0 0 .55rem;overflow:hidden;transition:border-color .2s,box-shadow .2s}',
'.aj-tut[open]{border-color:color-mix(in srgb,var(--accent) 45%,transparent);box-shadow:0 6px 20px rgba(0,0,0,.12)}',
'.aj-tut.aj-pisca{animation:ajPisca 1.4s ease}',
'@keyframes ajPisca{0%,100%{box-shadow:none}30%{box-shadow:0 0 0 4px color-mix(in srgb,var(--accent) 45%,transparent)}}',
'.aj-tut summary{list-style:none;display:flex;align-items:center;gap:.8rem;padding:.85rem .9rem;cursor:pointer;-webkit-tap-highlight-color:transparent}',
'.aj-tut summary::-webkit-details-marker{display:none}',
'.aj-ic{width:38px;height:38px;flex-shrink:0;border-radius:12px;display:flex;align-items:center;justify-content:center;background:color-mix(in srgb,var(--accent) 14%,transparent);color:var(--accent);font-size:.95rem}',
'.aj-t{flex:1;min-width:0;display:flex;flex-direction:column;gap:.15rem}',
'.aj-t b{color:var(--title,var(--fg));font-size:.93rem;line-height:1.3}',
'.aj-t small{color:var(--fg2);font-size:.78rem;line-height:1.35}',
'.aj-seta{color:var(--fg2);font-size:.75rem;transition:transform .2s}',
'.aj-tut[open] .aj-seta{transform:rotate(180deg)}',
'.aj-corpo{padding:0 1rem 1rem 1rem}',
'.aj-passos{list-style:none;counter-reset:aj;margin:.1rem 0 0;padding:0;display:flex;flex-direction:column;gap:.6rem}',
'.aj-passos li{counter-increment:aj;position:relative;padding-left:2.2rem;color:var(--fg);font-size:.87rem;line-height:1.5}',
'.aj-passos li::before{content:counter(aj);position:absolute;left:0;top:.05rem;width:1.55rem;height:1.55rem;border-radius:50%;background:var(--accent-bg,var(--accent));color:#fff;font-size:.74rem;font-weight:800;display:flex;align-items:center;justify-content:center}',
'.aj-passos b{color:var(--title,var(--fg))}',
'.aj-passos i.fa-solid,.aj-passos i.fa-brands,.aj-passos i.fa-regular,.aj-dica i.fa-solid,.aj-dica i.fa-brands{font-size:.8em}',
'.aj-dica{margin:.85rem 0 0;padding:.65rem .8rem;border-radius:12px;background:color-mix(in srgb,#f5b301 13%,transparent);color:var(--fg);font-size:.82rem;line-height:1.45;display:flex;gap:.55rem}',
'.aj-dica>i:first-child{color:#e0a100;margin-top:.15rem}',
'.aj-acoes{display:flex;flex-wrap:wrap;gap:.5rem;margin-top:.9rem}',
'.aj-btn{display:inline-flex;align-items:center;gap:.45rem;padding:.62rem 1rem;border-radius:12px;border:none;background:var(--accent-bg,var(--accent));color:#fff;font:inherit;font-size:.84rem;font-weight:700;cursor:pointer}',
'.aj-btn:hover{filter:brightness(1.08)}',
'.aj-nada{display:none;text-align:center;padding:1.4rem .6rem;color:var(--fg2);font-size:.88rem}',
'.aj-nada.on{display:block}',
'.aj-nada i{display:block;font-size:1.6rem;margin-bottom:.5rem;color:var(--accent)}',
'.aj-rodape{margin-top:1rem;padding:.9rem 1rem;border-radius:14px;border:1px dashed var(--line,var(--border));color:var(--fg2);font-size:.84rem;line-height:1.5}',
/* pop-up */
'.aj-pop{position:fixed;inset:0;z-index:9990;display:flex;align-items:flex-end;justify-content:center}',
'.aj-pop-fundo{position:absolute;inset:0;background:rgba(6,8,20,.55);opacity:0;transition:opacity .2s}',
'.aj-pop.on .aj-pop-fundo{opacity:1}',
'.aj-pop-caixa{position:relative;width:100%;max-width:560px;max-height:86vh;display:flex;flex-direction:column;background:var(--bg,var(--surface));color:var(--fg);border:1px solid var(--line,var(--border));border-bottom:none;border-radius:22px 22px 0 0;box-shadow:0 -12px 40px rgba(0,0,0,.35);transform:translateY(30px);opacity:0;transition:transform .22s ease,opacity .22s ease;padding-bottom:env(safe-area-inset-bottom)}',
'.aj-pop.on .aj-pop-caixa{transform:none;opacity:1}',
'@media(min-width:700px){.aj-pop{align-items:center}.aj-pop-caixa{border-radius:22px;border-bottom:1px solid var(--line,var(--border));max-height:80vh}}',
'.aj-pop-cab{display:flex;align-items:center;gap:.75rem;padding:1rem 1rem .8rem;border-bottom:1px solid var(--line,var(--border))}',
'.aj-pop-ic{width:38px;height:38px;flex-shrink:0;border-radius:12px;display:flex;align-items:center;justify-content:center;background:var(--accent-bg,var(--accent));color:#fff}',
'.aj-pop-tit{flex:1;min-width:0;display:flex;flex-direction:column}',
'.aj-pop-tit small{font-size:.7rem;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:var(--accent)}',
'.aj-pop-tit b{font-size:1.02rem;color:var(--title,var(--fg))}',
'.aj-pop-x{width:34px;height:34px;border-radius:50%;border:none;background:var(--surface2,transparent);color:var(--fg2);font-size:1.2rem;cursor:pointer}',
'.aj-pop-corpo{overflow:auto;padding:.8rem .8rem .2rem;-webkit-overflow-scrolling:touch}',
'.aj-pop-vazio{color:var(--fg2);font-size:.88rem;text-align:center;padding:1rem}',
'.aj-pop-pe{padding:.6rem .8rem .9rem}',
'.aj-pop-pe:empty{display:none}',
'.aj-pop-tudo{width:100%;display:flex;align-items:center;justify-content:center;gap:.5rem;padding:.75rem;border-radius:13px;border:1px solid var(--line,var(--border));background:var(--surface);color:var(--accent);font:inherit;font-size:.88rem;font-weight:700;cursor:pointer}',
/* tour */
'.aj-tour{position:fixed;inset:0;z-index:10000}',
'.aj-bloq{position:absolute;inset:0;background:transparent}',
'.aj-luz{position:fixed;border-radius:14px;box-shadow:0 0 0 9999px rgba(6,8,20,.62);outline:3px solid var(--accent);outline-offset:2px;pointer-events:none;transition:left .25s ease,top .25s ease,width .25s ease,height .25s ease,opacity .2s}',
'.aj-luz.sem{opacity:0;box-shadow:none}',
'.aj-tour.sem-alvo .aj-bloq{background:rgba(6,8,20,.62)}',
'.aj-balao{position:fixed;width:min(330px,calc(100vw - 24px));box-sizing:border-box;padding:.95rem 1rem .85rem;border-radius:16px;background:var(--surface);color:var(--fg);border:1px solid var(--line,var(--border));box-shadow:0 18px 50px rgba(0,0,0,.45);font-size:.88rem;line-height:1.5;transition:left .25s ease,top .25s ease}',
'.aj-b-top{display:flex;align-items:center;justify-content:space-between;margin-bottom:.35rem}',
'.aj-b-n{font-size:.7rem;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:var(--accent)}',
'.aj-b-x{width:30px;height:30px;border-radius:50%;border:none;background:var(--surface2,transparent);color:var(--fg2);cursor:pointer;font-size:1rem;line-height:1}',
'.aj-balao h4{margin:0 0 .3rem;font-size:.98rem;color:var(--title,var(--fg))}',
'.aj-balao p{margin:0}',
'.aj-balao p b{color:var(--title,var(--fg))}',
'.aj-b-pontos{display:flex;gap:.3rem;margin:.75rem 0 0}',
'.aj-b-pontos span{width:7px;height:7px;border-radius:50%;background:var(--line,var(--border))}',
'.aj-b-pontos span.on{background:var(--accent-bg,var(--accent));width:18px;border-radius:4px}',
'.aj-b-acoes{display:flex;justify-content:space-between;align-items:center;gap:.5rem;margin-top:.75rem}',
'.aj-b-acoes button{padding:.55rem .95rem;border-radius:11px;border:1px solid var(--line,var(--border));background:transparent;color:var(--fg);font:inherit;font-size:.84rem;font-weight:700;cursor:pointer}',
'.aj-b-acoes .aj-b-prox{background:var(--accent-bg,var(--accent));border-color:var(--accent-bg,var(--accent));color:#fff}',
'.aj-b-acoes button[disabled]{visibility:hidden}',
'.aj-balao button:focus{outline:none}',
'.aj-balao button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}'
].join('\n');

function css(){
  if(document.getElementById('ajCss')) return;
  var st=document.createElement('style'); st.id='ajCss'; st.textContent=CSS; document.head.appendChild(st);
}
function semAcento(s){ return String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase(); }
function txt(html){ var d=document.createElement('div'); d.innerHTML=html; return d.textContent||''; }
function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
function vale(t){ try{ return !t.quando || !!t.quando(); }catch(e){ return true; } }
function temTour(t){ return (t.passos||[]).some(function(p){ return p && p.alvo; }); }

var _caixa=null, _lista=[], _op={};

function montar(caixa, tutoriais, opcoes){
  css(); _caixa=caixa; _lista=tutoriais||[]; _op=opcoes||{};
  desenhar();
}
function grupos(vis){
  var ord=[], por={};
  vis.forEach(function(t){ var g=t.grupo||'Geral'; if(!por[g]){ por[g]=[]; ord.push(g); } por[g].push(t); });
  return {ord:ord, por:por};
}
function htmlTut(t, aberto){
  return '<details class="aj-tut" data-id="'+esc(t.id)+'"'+(aberto?' open':'')+'><summary><span class="aj-ic"><i class="'+(t.ico||'fa-solid fa-circle-question')+'"></i></span>'+
    '<span class="aj-t"><b>'+t.titulo+'</b>'+(t.resumo?'<small>'+t.resumo+'</small>':'')+'</span><i class="fa-solid fa-chevron-down aj-seta"></i></summary>'+
    '<div class="aj-corpo"><ol class="aj-passos">'+(t.passos||[]).map(function(p){ return '<li>'+(typeof p==='string'?p:p.t)+'</li>'; }).join('')+'</ol>'+
    (t.dica?'<p class="aj-dica"><i class="fa-solid fa-lightbulb"></i><span>'+t.dica+'</span></p>':'')+
    (temTour(t)?'<div class="aj-acoes"><button type="button" class="aj-btn" data-tour="'+esc(t.id)+'"><i class="fa-solid fa-hand-pointer"></i> Mostrar na tela</button></div>':'')+
    '</div></details>';
}
function desenhar(){
  if(!_caixa) return;
  var vis=_lista.filter(vale), G=grupos(vis), icoG=_op.icones||{};
  var h='<div class="aj-busca"><i class="fa-solid fa-magnifying-glass"></i><input type="search" placeholder="'+esc(_op.placeholder||'O que você quer fazer?')+'" autocomplete="off" aria-label="Buscar na ajuda"></div>';
  if(G.ord.length>2){
    h+='<div class="aj-atalhos">'+G.ord.map(function(g){ return '<button type="button" class="aj-atalho" data-g="'+esc(g)+'"><i class="fa-solid '+(icoG[g]||'fa-bookmark')+'"></i>'+esc(g)+'</button>'; }).join('')+'</div>';
  }
  G.ord.forEach(function(g){
    h+='<div class="aj-sec" data-g="'+esc(g)+'"><h3 class="aj-grupo"><i class="fa-solid '+(icoG[g]||'fa-bookmark')+'"></i> '+esc(g)+'</h3>';
    G.por[g].forEach(function(t){ h+=htmlTut(t); });
    h+='</div>';
  });
  h+='<div class="aj-nada"><i class="fa-regular fa-face-meh"></i>Não achei nada com essas palavras. Tente outra, como <b>escala</b>, <b>cifra</b> ou <b>tom</b>.</div>';
  if(_op.rodape) h+='<div class="aj-rodape">'+_op.rodape+'</div>';
  _caixa.innerHTML=h;
  var inp=_caixa.querySelector('.aj-busca input');
  inp.addEventListener('input', function(){ filtrar(inp.value); });
  _caixa.querySelectorAll('[data-tour]').forEach(function(b){ b.addEventListener('click', function(){ mostrar(b.getAttribute('data-tour')); }); });
  _caixa.querySelectorAll('.aj-atalho').forEach(function(b){ b.addEventListener('click', function(){ focar(b.getAttribute('data-g')); }); });
}
function filtrar(q){
  var ps=semAcento(q).split(/\s+/).filter(Boolean), n=0;
  _caixa.querySelectorAll('.aj-sec').forEach(function(sec){
    var nsec=0;
    sec.querySelectorAll('.aj-tut').forEach(function(d){
      var t=achar(d.getAttribute('data-id')); if(!t) return;
      var alvo=semAcento(txt(t.titulo+' '+(t.resumo||'')+' '+(t.chaves||'')+' '+(t.passos||[]).map(function(p){return typeof p==='string'?p:p.t;}).join(' ')+' '+(t.dica||'')));
      var ok=ps.every(function(p){ return alvo.indexOf(p)>=0; });
      d.style.display=ok?'':'none'; if(ok){ nsec++; n++; }
      if(ps.length && ok && nsec===1 && n===1) d.open=true;
    });
    sec.style.display=nsec?'':'none';
  });
  var at=_caixa.querySelector('.aj-atalhos'); if(at) at.style.display=ps.length?'none':'';
  _caixa.querySelector('.aj-nada').classList.toggle('on', !n);
}
function achar(id){ for(var i=0;i<_lista.length;i++) if(_lista[i].id===id) return _lista[i]; return null; }

function focar(alvo){
  if(!_caixa) return;
  var inp=_caixa.querySelector('.aj-busca input'); if(inp && inp.value){ inp.value=''; filtrar(''); }
  var d=_caixa.querySelector('.aj-tut[data-id="'+alvo+'"]'), el=d;
  if(!d){ var sec=_caixa.querySelector('.aj-sec[data-g="'+alvo+'"]'); if(!sec) return; el=sec; d=sec.querySelector('.aj-tut'); }
  if(d && el===d) d.open=true;
  setTimeout(function(){
    var r=el.getBoundingClientRect(), top=window.scrollY+r.top-(_op.topo||80);
    window.scrollTo({top:Math.max(0,top), behavior:'smooth'});
    if(d){ d.classList.remove('aj-pisca'); void d.offsetWidth; d.classList.add('aj-pisca'); }
  }, 120);
}

/* ── Pop-up da tela atual: a ajuda abre por cima, sem sair de onde a pessoa está ── */
var _pop=null;
function popup(ids, op){
  css(); fecharPopup();
  op=op||{};
  var ts=(ids||[]).map(achar).filter(function(t){ return t && vale(t); });
  var raiz=document.createElement('div'); raiz.className='aj-pop'; raiz.setAttribute('role','dialog'); raiz.setAttribute('aria-modal','true'); raiz.setAttribute('aria-label','Ajuda desta tela');
  raiz.innerHTML='<div class="aj-pop-fundo"></div><div class="aj-pop-caixa">'+
    '<div class="aj-pop-cab"><span class="aj-pop-ic"><i class="fa-solid fa-circle-question"></i></span><span class="aj-pop-tit"><small>Ajuda desta tela</small><b>'+esc(op.titulo||'Ajuda')+'</b></span><button type="button" class="aj-pop-x" aria-label="Fechar">×</button></div>'+
    '<div class="aj-pop-corpo">'+(ts.length?ts.map(function(t){ return htmlTut(t, ts.length===1); }).join(''):'<p class="aj-pop-vazio">Ainda não há um passo a passo para esta tela.</p>')+'</div>'+
    '<div class="aj-pop-pe">'+(op.aoVerTudo?'<button type="button" class="aj-pop-tudo"><i class="fa-solid fa-book-open"></i> Ver toda a ajuda</button>':'')+'</div>'+
  '</div>';
  document.body.appendChild(raiz);
  _pop={raiz:raiz, onKey:function(e){ if(e.key==='Escape' && !_t) fecharPopup(); }};
  document.addEventListener('keydown', _pop.onKey);
  raiz.querySelector('.aj-pop-fundo').onclick=fecharPopup;
  raiz.querySelector('.aj-pop-x').onclick=fecharPopup;
  var tudo=raiz.querySelector('.aj-pop-tudo'); if(tudo) tudo.onclick=function(){ fecharPopup(); op.aoVerTudo(); };
  /* abrir um tutorial fecha os outros, para caber na tela do celular */
  raiz.querySelectorAll('.aj-tut').forEach(function(d){ d.addEventListener('toggle', function(){ if(d.open) raiz.querySelectorAll('.aj-tut[open]').forEach(function(o){ if(o!==d) o.open=false; }); }); });
  raiz.querySelectorAll('[data-tour]').forEach(function(b){ b.addEventListener('click', function(){ var id=b.getAttribute('data-tour'); fecharPopup(); mostrar(id); }); });
  requestAnimationFrame(function(){ raiz.classList.add('on'); });
}
function fecharPopup(){
  if(!_pop) return;
  document.removeEventListener('keydown', _pop.onKey);
  _pop.raiz.remove(); _pop=null;
}

/* ── Tour ── */
var _t=null;
function resolver(a){
  try{
    var el=typeof a==='function'?a():(a?document.querySelector(a):null);
    if(!el) return null;
    if(!el.getClientRects().length) return null;
    var r=el.getBoundingClientRect(); if(r.width<2&&r.height<2) return null;
    return el;
  }catch(e){ return null; }
}
function tour(passos, opcoes){
  css(); fechar(true);
  passos=(passos||[]).filter(Boolean); if(!passos.length) return;
  opcoes=opcoes||{};
  var raiz=document.createElement('div'); raiz.className='aj-tour'; raiz.setAttribute('role','dialog'); raiz.setAttribute('aria-modal','true');
  raiz.innerHTML='<div class="aj-bloq"></div><div class="aj-luz sem"></div><div class="aj-balao"></div>';
  document.body.appendChild(raiz);
  _t={raiz:raiz, luz:raiz.querySelector('.aj-luz'), balao:raiz.querySelector('.aj-balao'), passos:passos, i:0, el:null, op:opcoes, seq:0};
  _t.onKey=function(e){ if(e.key==='Escape') fechar(); else if(e.key==='ArrowRight') ir(1); else if(e.key==='ArrowLeft') ir(-1); };
  _t.onMove=function(){ if(_t && !_t.raf) _t.raf=requestAnimationFrame(function(){ if(_t){ _t.raf=0; posicionar(); } }); };
  document.addEventListener('keydown', _t.onKey);
  window.addEventListener('resize', _t.onMove);
  window.addEventListener('scroll', _t.onMove, true);
  passo(0);
}
function ir(d){ if(!_t) return; var n=_t.i+d; if(n<0) return; if(n>=_t.passos.length){ fechar(); return; } passo(n); }
function passo(i){
  var t=_t; t.i=i; var p=t.passos[i], seq=++t.seq, espera=0;
  if(p.antes){ try{ var r=p.antes(); espera=(typeof r==='number')?r:350; }catch(e){ espera=200; } }
  balao(p);
  setTimeout(function(){
    if(!_t || _t.seq!==seq) return;
    t.el=resolver(p.alvo);
    if(t.el){
      var r=t.el.getBoundingClientRect();
      if(r.top<70 || r.bottom>window.innerHeight-170) t.el.scrollIntoView({block:'center', behavior:'auto'});
    }
    posicionar();
    var pr=t.balao.querySelector('.aj-b-prox'); if(pr) pr.focus({preventScroll:true});
  }, espera);
}
function balao(p){
  var t=_t, n=t.passos.length, ult=t.i===n-1;
  t.balao.innerHTML='<div class="aj-b-top"><span class="aj-b-n">'+(n>1?'Passo '+(t.i+1)+' de '+n:esc(t.op.titulo||'Dica'))+'</span><button type="button" class="aj-b-x" aria-label="Fechar">×</button></div>'+
    (p.titulo?'<h4>'+p.titulo+'</h4>':'')+'<p>'+(p.t||'')+'</p>'+
    (n>1?'<div class="aj-b-pontos">'+t.passos.map(function(_,k){ return '<span class="'+(k===t.i?'on':'')+'"></span>'; }).join('')+'</div>':'')+
    '<div class="aj-b-acoes"><button type="button" class="aj-b-volta"'+(t.i?'':' disabled')+'>Voltar</button><button type="button" class="aj-b-prox">'+(ult?'Entendi <i class="fa-solid fa-check"></i>':'Próximo <i class="fa-solid fa-arrow-right"></i>')+'</button></div>';
  t.balao.querySelector('.aj-b-x').onclick=function(){ fechar(); };
  t.balao.querySelector('.aj-b-volta').onclick=function(){ ir(-1); };
  t.balao.querySelector('.aj-b-prox').onclick=function(){ ir(1); };
}
function posicionar(){
  var t=_t; if(!t) return;
  var vw=window.innerWidth, vh=window.innerHeight, b=t.balao, bw=b.offsetWidth, bh=b.offsetHeight, m=12;
  if(t.el && !t.el.isConnected) t.el=resolver(t.passos[t.i].alvo);
  if(!t.el){
    t.raiz.classList.add('sem-alvo'); t.luz.classList.add('sem');
    b.style.left=Math.round((vw-bw)/2)+'px'; b.style.top=Math.round(Math.max(m,(vh-bh)/2))+'px'; return;
  }
  t.raiz.classList.remove('sem-alvo'); t.luz.classList.remove('sem');
  var r=t.el.getBoundingClientRect(), pad=6;
  var L=Math.max(4,r.left-pad), T=Math.max(4,r.top-pad), R=Math.min(vw-4,r.right+pad), B=Math.min(vh-4,r.bottom+pad);
  t.luz.style.left=L+'px'; t.luz.style.top=T+'px'; t.luz.style.width=Math.max(0,R-L)+'px'; t.luz.style.height=Math.max(0,B-T)+'px';
  var top;
  if(vh-B-m>=bh+4) top=B+m;
  else if(T-m>=bh+4) top=T-m-bh;
  else top=vh-bh-m;
  var left=Math.min(Math.max(m, (L+R)/2-bw/2), vw-bw-m);
  b.style.left=Math.round(left)+'px'; b.style.top=Math.round(Math.max(m,top))+'px';
}
function fechar(silencioso){
  if(!_t) return;
  var t=_t; _t=null;
  document.removeEventListener('keydown', t.onKey);
  window.removeEventListener('resize', t.onMove);
  window.removeEventListener('scroll', t.onMove, true);
  if(t.raf) cancelAnimationFrame(t.raf);
  t.raiz.remove();
  if(!silencioso && t.op.aoFechar) try{ t.op.aoFechar(t.i>=t.passos.length-1); }catch(e){}
}
function mostrar(id){
  var t=achar(id); if(!t) return;
  var passos=(t.passos||[]).map(function(p){ return typeof p==='string'?{t:p}:p; });
  /* passo só com texto continua apontando para o mesmo lugar do passo anterior */
  var ult=null;
  tour(passos.map(function(p,k){ if(p.alvo) ult=p.alvo; return {t:p.t, alvo:p.alvo||ult, antes:p.antes, titulo:p.titulo||(k===0?t.titulo:'')}; }), {titulo:t.titulo, aoFechar:t.aoFechar||_op.aoFecharTour});
}

window.USCAjuda={montar:montar, atualizar:desenhar, focar:focar, mostrar:mostrar, tour:tour, fechar:fechar, popup:popup, fecharPopup:fecharPopup};
})();
