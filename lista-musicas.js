/* =====================================================================
   lista-musicas.js — Lista de músicas do gerenciador
   ---------------------------------------------------------------------
   Junta todas as músicas dos cultos (domingos e avulsos, passados e futuros)
   para o líder escolher o próximo repertório. Não cria nada novo no banco:
   • a lista é montada na hora, a partir das programações já salvas;
   • autor e tipo ficam dentro da própria música (campos "autor" e "tipos");
   • ao escolher, a música vai para o culto com tom, BPM, links, cifra,
     multitrack e acordes da última vez que foi usada.
   Usa funções do gerenciador.html (coletarDados, adicionarLinha, usEdAbrir…).
   ===================================================================== */
(function(){
  var TIPOS=[
    {id:'adoracao', n:'Adoração', d:'lenta', c:'var(--la-ado)'},
    {id:'festiva',  n:'Festiva', d:'agitada', c:'var(--la-fes)'},
    {id:'oferta',   n:'Oferta e dízimo', c:'var(--la-ofe)'},
    {id:'comunhao', n:'Comunhão', c:'var(--la-com)'},
    {id:'ceia',     n:'Santa Ceia', c:'var(--la-cei)'}
  ];
  var PASSADAS=8, FUTURAS=3, DIA=86400000;
  var F={q:'', tipo:'', per:'todas', ord:'recentes'};
  var escolhidas=[];          // ids, na ordem em que foram tocadas
  var _lista=[], _painel='rep', _voltarParaLista=false, _desfazer=null;
  window.laVersao=0;          // muda quando autor/tipo/nome são editados (a barra Publicar acompanha)

  function $(i){ return document.getElementById(i); }
  function tipoInfo(id){ for(var i=0;i<TIPOS.length;i++) if(TIPOS[i].id===id) return TIPOS[i]; return {id:id, n:id, c:'var(--fg2)'}; }
  function iso(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
  function dia(s){ return new Date(s+'T12:00'); }
  function copia(o){ return JSON.parse(JSON.stringify(o)); }
  function plural(n,um,v){ return n+' '+(n===1?um:v); }

  /* ── Leitura dos cultos ── */
  function separar(nome){
    var m=/^(.+?)\s+[-–—|]\s+(.+)$/.exec(String(nome||'').trim());
    if(m && mtNorm(m[1]) && !/^(ao vivo|live|ac[uú]stic|playback|medley|parte|refr|vers|tom|instrumental)/i.test(m[2])) return {t:m[1].trim(), a:m[2].trim()};
    return {t:String(nome||'').trim(), a:''};
  }
  function chaveTela(){ return (modoAvulso&&avulsoAtualId)?'av:'+avulsoAtualId:(semanaSelecionada?chaveS(semanaSelecionada):''); }
  /* daTela=true lê o culto aberto direto dos campos (inclui o que ainda não foi publicado) */
  function cultos(daTela){
    var l=[], tela=chaveTela(), progs=Object.assign({}, programacoesPorSemana);
    if(daTela && tela && tela.indexOf('av:')!==0 && !progs[tela]) progs[tela]={};
    Object.keys(progs).forEach(function(k){
      var m=/^(\d{4})-(\d{1,2})$/.exec(k); if(!m) return;
      var d=inicioSemanaISO(+m[1],+m[2]); d.setDate(d.getDate()+6);
      l.push({k:k, data:iso(d), nome:'Culto de domingo', prog:progs[k]});
    });
    Object.keys(avulsosPorId||{}).forEach(function(id){
      var a=avulsosPorId[id]; if(a) l.push({k:'av:'+id, data:/^\d{4}-\d\d-\d\d$/.test(a.data||'')?a.data:'', nome:a.nome||'Culto avulso', prog:a.programacao});
    });
    l.forEach(function(c){
      c.tela=c.k===tela;
      c.rep=(daTela&&c.tela) ? coletarDados().repertorio : ((c.prog&&c.prog.repertorio)||[]);
    });
    return l;
  }
  function montar(daTela){
    var porTitulo={}, hoje=iso(new Date());
    cultos(daTela).forEach(function(c){
      (c.rep||[]).forEach(function(m){
        if(!m) return;
        [m].concat(m.partes||[]).forEach(function(x,i){
          var s=separar(x&&x.nome), tk=mtNorm(s.t); if(!tk) return;
          var a=String(x.autor||s.a||'').trim(), ak=mtNorm(a);
          ((porTitulo[tk]=porTitulo[tk]||{})[ak]=porTitulo[tk][ak]||[]).push({m:x, t:s.t, sufixo:s.a, a:a, data:c.data, culto:c.nome, k:c.k, tela:c.tela, parte:i>0});
        });
      });
    });
    var r=[];
    Object.keys(porTitulo).forEach(function(tk){
      var g=porTitulo[tk], aks=Object.keys(g).filter(Boolean);
      if(g[''] && aks.length===1){ g[aks[0]]=g[aks[0]].concat(g['']); delete g['']; }   // sem autor + um autor só = a mesma música
      Object.keys(g).forEach(function(ak){ r.push(resumir(tk+'|'+ak, g[ak], hoje)); });
    });
    return r;
  }
  function resumir(id, occ, hoje){
    occ.sort(function(a,b){ return a.data<b.data?1:a.data>b.data?-1:0; });
    var s={id:id, occ:occ, titulo:occ[0].t, autor:'', tipos:[], ultima:'', proxima:'', vezes:0, noCulto:false};
    var vistos={};
    occ.forEach(function(o){
      if(!s.autor && o.a) s.autor=o.a;
      if(!s.tipos.length && Array.isArray(o.m.tipos)) s.tipos=o.m.tipos.filter(function(t){ return typeof t==='string'&&t; });
      if(o.tela) s.noCulto=true;
      if(!o.data) return;
      if(o.data<=hoje){ if(!s.ultima) s.ultima=o.data; if(!vistos[o.k]){ vistos[o.k]=1; s.vezes++; } }
      else s.proxima=o.data;   // em ordem decrescente: fica com a mais próxima de hoje
    });
    return s;
  }
  /* O que vai junto: para cada campo, o valor mais recente que não esteja vazio */
  function dadosDe(s){
    var d={nome:''}, prim=s.occ.filter(function(o){ return !o.parte; });
    var ordem=prim.concat(s.occ.filter(function(o){ return o.parte; }));
    d.nome=ordem[0].m.nome||s.titulo;
    ordem.forEach(function(o){
      ['tom','seq','yt','sp','mt','acordes','bateria'].forEach(function(f){ if(!d[f] && o.m[f]) d[f]=o.m[f]; });
      if(!d.cifra && !d.cifraKey && (o.m.cifra||o.m.cifraKey)){ d.cifra=o.m.cifra||''; if(o.m.cifraKey) d.cifraKey=o.m.cifraKey; }
    });
    if(prim[0] && prim[0].m.partes && prim[0].m.partes.length) d.partes=prim[0].m.partes;
    if(s.autor) d.autor=s.autor;
    if(s.tipos.length) d.tipos=s.tipos;
    return copia(d);
  }
  function levaJunto(d){
    var p=[]; if(d.tom) p.push('tom '+d.tom); if(d.seq) p.push(d.seq+' BPM');
    if(d.yt) p.push('YouTube'); if(d.sp) p.push('Spotify'); if(d.cifra||d.cifraKey) p.push('cifra'); if(d.mt) p.push('multitrack'); if(d.acordes) p.push('acordes'); if(d.bateria) p.push('bateria');
    return p;
  }

  /* ── Datas em português ── */
  function curta(s){ var d=dia(s), o={day:'2-digit',month:'short'}; if(d.getFullYear()!==new Date().getFullYear()) o.year='numeric'; return d.toLocaleDateString('pt-BR',o).replace(/ de /g,' ').replace('.',''); }
  function dias(s){ return Math.round((dia(iso(new Date()))-dia(s))/DIA); }
  function faz(s){
    var n=dias(s); if(n===0) return 'hoje'; if(n===1) return 'ontem'; if(n<7) return 'há '+n+' dias';
    var w=Math.floor(n/7); if(w<9) return 'há '+plural(w,'semana','semanas');
    var m=Math.round(n/30.4); return m<12 ? 'há '+plural(m,'mês','meses') : 'há mais de '+plural(Math.floor(n/365)||1,'ano','anos');
  }
  function semanaRel(s){   // 0 = esta semana (segunda a domingo), -1 = a passada…
    function seg(d){ d.setDate(d.getDate()-(d.getDay()+6)%7); return d; }
    return Math.round((seg(dia(s))-seg(dia(iso(new Date()))))/(7*DIA));
  }
  function fita(s){
    var hoje=iso(new Date()), v={};
    s.occ.forEach(function(o){ if(o.data){ var w=semanaRel(o.data); v[w]=(o.data<=hoje||v[w]==='x')?'x':'o'; } });
    var h='', cant=0;
    for(var w=-PASSADAS;w<=FUTURAS;w++){ if(v[w]==='x') cant++; h+='<i class="'+(v[w]==='x'?'x':v[w]==='o'?'o':'')+(w===0?' agora':'')+'"></i>'; }
    return '<span class="la-fita" role="img" aria-label="Cantada em '+plural(cant,'semana','semanas')+' das últimas '+PASSADAS+(s.proxima?', e marcada para '+curta(s.proxima):'')+'">'+h+'</span>';
  }

  /* ── Tela ── */
  function filtrar(){
    var q=mtNorm(F.q);
    var l=_lista.filter(function(s){
      if(q && mtNorm(s.titulo+' '+s.autor).indexOf(q)<0) return false;
      if(F.tipo==='sem' ? s.tipos.length : (F.tipo && s.tipos.indexOf(F.tipo)<0)) return false;
      if(F.per==='proximas') return !!s.proxima;
      if(F.per==='mes') return !!s.ultima && dias(s.ultima)<=30;
      if(F.per==='descansadas') return !s.proxima && !!s.ultima && dias(s.ultima)>=60;
      return true;
    });
    function az(a,b){ return a.titulo.localeCompare(b.titulo,'pt-BR'); }
    l.sort(function(a,b){
      if(F.ord==='az') return az(a,b);
      if(F.ord==='mais') return b.vezes-a.vezes||az(a,b);
      if(F.ord==='tempo') return (a.ultima||'9')<(b.ultima||'9')?-1:(a.ultima||'9')>(b.ultima||'9')?1:az(a,b);
      return (b.ultima||'')<(a.ultima||'')?-1:(b.ultima||'')>(a.ultima||'')?1:az(a,b);
    });
    return l;
  }
  function tipoHtml(s){
    if(!s.tipos.length) return '<span class="la-tipo sem">Sem tipo</span>';
    return s.tipos.map(function(t){ var i=tipoInfo(t); return '<span class="la-tipo" style="--t:'+i.c+'">'+eqEsc(i.n)+'</span>'; }).join('');
  }
  function linhaHtml(s){
    var pos=escolhidas.indexOf(s.id), pode_=pode('musicas');
    var quando=s.ultima ? '<b>'+curta(s.ultima)+'</b>, '+faz(s.ultima) : (s.proxima?'Ainda não cantada':'Sem data');
    var bot=!pode_?'':s.noCulto
      ? '<span class="la-ja" title="Já está neste culto"><i class="fa-solid fa-check"></i>No culto</span>'
      : '<button type="button" class="la-mais'+(pos>=0?' on':'')+'" data-la="escolher" aria-pressed="'+(pos>=0)+'" aria-label="'+(pos>=0?'Tirar ':'Escolher ')+eqEsc(s.titulo)+'">'+(pos>=0?(pos+1):'<i class="fa-solid fa-plus"></i>')+'</button>';
    return '<li class="la-linha'+(pos>=0?' on':'')+'" data-id="'+eqEsc(s.id)+'">'+
      '<button type="button" class="la-abrir" data-la="abrir">'+
        '<span class="la-nome"><b>'+eqEsc(s.titulo)+'</b><small>'+(s.autor?eqEsc(s.autor):'<em>Sem autor</em>')+'</small></span>'+
        '<span class="la-tipos">'+tipoHtml(s)+'</span>'+
        '<span class="la-quando"><span>'+quando+'</span>'+(s.proxima?'<span class="la-prox">Marcada para '+curta(s.proxima)+'</span>':'')+'</span>'+
        fita(s)+
      '</button>'+bot+'</li>';
  }
  function chipsHtml(){
    var ex=[], sem=0, n={};
    _lista.forEach(function(s){ if(!s.tipos.length) sem++; s.tipos.forEach(function(t){ n[t]=(n[t]||0)+1; if(ex.indexOf(t)<0) ex.push(t); }); });
    var ids=TIPOS.map(function(t){ return t.id; }).concat(ex.filter(function(t){ return !TIPOS.some(function(x){ return x.id===t; }); }).sort());
    function c(id,nome,q,cor){ return '<button type="button" class="la-chip'+(F.tipo===id?' on':'')+'" data-la="tipo" data-t="'+eqEsc(id)+'" aria-pressed="'+(F.tipo===id)+'"'+(cor?' style="--t:'+cor+'"':'')+'>'+eqEsc(nome)+'<small>'+q+'</small></button>'; }
    return c('','Todas',_lista.length)+ids.map(function(id){ var i=tipoInfo(id); return c(id,i.n,n[id]||0,i.c); }).join('')+(sem?c('sem','Sem tipo',sem):'');
  }
  function ler(){
    try{ _lista=montar(true); }catch(e){ _lista=[]; console.warn('lista de músicas',e); }
    escolhidas=escolhidas.filter(function(id){ return _lista.some(function(s){ return s.id===id && !s.noCulto; }); });
  }
  function desenhar(semLer){
    if(!$('laLista')) return;
    if(!semLer) ler();
    var l=filtrar();
    $('laChips').innerHTML=chipsHtml();
    $('laConta').textContent=l.length===_lista.length?plural(l.length,'música','músicas'):l.length+' de '+plural(_lista.length,'música','músicas');
    $('laLista').innerHTML=l.map(linhaHtml).join('');
    var vz=$('laVazio'); vz.classList.toggle('oculto', l.length>0);
    if(!l.length) vz.innerHTML=_lista.length
      ? '<b>Nenhuma música com esses filtros</b><span>Mude a busca ou limpe os filtros para ver todas.</span><button type="button" data-la="limpar">Limpar filtros</button>'
      : '<b>A lista começa com o primeiro culto</b><span>Coloque músicas no repertório de um domingo. Elas aparecem aqui e ficam prontas para usar de novo.</span><button type="button" data-la="rep">Ir para o repertório</button>';
    $('laLimpaQ').classList.toggle('oculto', !F.q);
    barra();
  }
  function barra(){
    var n=escolhidas.length, b=$('laBarra'), on=n>0 && _painel==='lista' && document.body.dataset.secao==='musicas';
    b.classList.toggle('on', on); document.body.classList.toggle('la-escolhendo', on);
    if(!n) return;
    var p=document.querySelector('#secao-musicas .culto-pill');
    $('laBarraN').textContent=plural(n,'escolhida','escolhidas');
    $('laBarraC').textContent=chaveTela()&&p?p.dataset.frase:'Escolha o culto na Agenda';
    $('laBarraOk').disabled=!chaveTela();
  }
  function painel(qual, semRolar){
    _painel=qual;
    document.querySelectorAll('#laAbas button').forEach(function(b){ var on=b.dataset.p===qual; b.classList.toggle('on',on); b.setAttribute('aria-selected',on); });
    $('laPainelRep').classList.toggle('oculto', qual!=='rep');
    $('laPainelLista').classList.toggle('oculto', qual!=='lista');
    if(qual==='lista'){ aviso(''); desenhar(); }
    barra();
    if(!semRolar) window.scrollTo(0,0);
  }
  window.laPainel=painel;

  /* ── Aviso com Desfazer, acima do repertório ── */
  function aviso(txt, desfazer){
    var a=$('laAviso'); if(!a) return;
    _desfazer=desfazer||null;
    a.classList.toggle('oculto', !txt);
    a.innerHTML=txt?'<i class="fa-solid fa-circle-check"></i><span>'+txt+'</span>'+(desfazer?'<button type="button" data-la="desfazer">Desfazer</button>':''):'';
  }

  /* ── Colocar no culto ── */
  function adicionar(ids){
    if(!pode('musicas') || !chaveTela()) return;
    ler();
    var itens=ids.map(function(id){ return _lista.filter(function(s){ return s.id===id && !s.noCulto; })[0]; }).filter(Boolean).map(dadosDe);
    if(!itens.length) return;
    var c=$('linhasRepertorio'), vazios=[];
    Array.prototype.forEach.call(c.querySelectorAll('.musica-card'), function(k){
      var cheio=Array.prototype.some.call(k.querySelectorAll('input'), function(i){ return i.value.trim(); });
      if(!cheio && !k.dataset.cifraKey && !k.dataset.acordes && !k.dataset.bateria){ vazios.push(k); k.remove(); }
    });
    var antes=c.children.length;
    itens.forEach(function(d){ adicionarLinha(d); });
    var novos=Array.prototype.slice.call(c.children, antes);
    escolhidas=[];
    renumerarMusicas(); if(typeof cultoAtualizar==='function') cultoAtualizar();
    var card=$('cardRepertorio'); if(card) card.classList.remove('recolhido');
    painel('rep', true);
    aviso((novos.length===1?'<b>'+eqEsc(separar(itens[0].nome).t)+'</b> entrou no culto.':'<b>'+novos.length+' músicas</b> entraram no culto.')+' Tom, links e cifra são os da última vez.', function(){
      novos.forEach(function(k){ k.remove(); });
      vazios.forEach(function(k){ c.appendChild(k); });
      renumerarMusicas(); if(typeof cultoAtualizar==='function') cultoAtualizar();
    });
    setTimeout(function(){ $('laAviso').scrollIntoView({block:'center'}); },30);
  }

  /* ── Janela da música: histórico, autor e tipo ── */
  function achar(id){ return _lista.filter(function(s){ return s.id===id; })[0]; }
  function abrirMusica(id){
    var s=achar(id); if(!s) return;
    usEdAbrir({tipo:'la', i:0, id:id, nome:s.titulo, autor:s.autor, tipos:s.tipos.slice(), sug:null, outro:false}, s.titulo);
  }
  function lerCampos(){
    if(!_usEd||_usEd.tipo!=='la') return;
    var n=$('laEdNome'), a=$('laEdAutor'); if(n) _usEd.nome=n.value; if(a) _usEd.autor=a.value;
  }
  function linkHtml(u, ic, rot){ return /^https?:\/\//i.test(u||'')?'<a href="'+eqEsc(u)+'" target="_blank" rel="noopener"><i class="'+ic+'"></i>'+rot+'</a>':''; }
  window.laEdDesenhar=function(){
    var e=_usEd, s=achar(e.id); if(!s) return;
    var d=dadosDe(s), ed=pode('musicas'), corpo=$('usEdCorpo'), y=corpo.scrollTop, hoje=iso(new Date()), h='';
    var fatos=[]; if(d.tom) fatos.push('<span>Tom <b>'+eqEsc(d.tom)+'</b></span>'); if(d.seq) fatos.push('<span><b>'+eqEsc(d.seq)+'</b> BPM</span>');
    if(d.acordes) fatos.push('<span>Acordes montados</span>'); if(d.bateria) fatos.push('<span>Bateria montada</span>'); if(d.mt) fatos.push('<span>Multitrack</span>'); if(d.cifraKey&&!d.cifra) fatos.push('<span>Cifra em texto</span>');
    var links=linkHtml(d.yt,'fa-brands fa-youtube','YouTube')+linkHtml(d.sp,'fa-brands fa-spotify','Spotify')+linkHtml(d.cifra,'fa-solid fa-file-lines','Cifra');
    h+='<section class="la-bl"><h4>Vai junto quando você escolher</h4>'+(fatos.length||links?'<div class="la-fatos">'+fatos.join('')+links+'</div>':'<p class="la-nota">Esta música ainda não tem tom, links nem cifra em nenhum culto.</p>')+'</section>';
    if(ed){
      var ids=TIPOS.map(function(t){ return t.id; }).concat(e.tipos.filter(function(t){ return !TIPOS.some(function(x){ return x.id===t; }); }));
      _lista.forEach(function(m){ m.tipos.forEach(function(t){ if(ids.indexOf(t)<0) ids.push(t); }); });
      h+='<section class="la-bl"><h4 id="laEdTipoT">Tipo</h4><div class="la-escolha" role="group" aria-labelledby="laEdTipoT">'+ids.map(function(id){ var i=tipoInfo(id), on=e.tipos.indexOf(id)>=0;
          return '<button type="button" class="la-op'+(on?' on':'')+'" data-ac="laTipo" data-t="'+eqEsc(id)+'" aria-pressed="'+on+'" style="--t:'+i.c+'">'+eqEsc(i.n)+(i.d?'<small>'+i.d+'</small>':'')+'</button>'; }).join('')+
          (e.outro?'<span class="la-novo"><input id="laEdOutro" type="text" maxlength="24" placeholder="Ex.: Natal" aria-label="Nome do novo tipo"><button type="button" data-ac="laOutroOk">Criar</button></span>':'<button type="button" class="la-op novo" data-ac="laOutro"><i class="fa-solid fa-plus"></i>Outro tipo</button>')+'</div></section>';
      h+='<section class="la-bl"><label class="us-campo"><span>Autor, cantor ou ministério</span><input id="laEdAutor" type="text" maxlength="80" value="'+eqEsc(e.autor)+'" placeholder="Ex.: Vineyard" autocomplete="off"><em></em></label>'+
        '<div class="la-sug"><button type="button" class="la-proc" data-ac="laSug"'+(e.sug==='...'?' disabled':'')+'><i class="fa-solid fa-magnifying-glass"></i>'+(e.sug==='...'?'Procurando…':'Procurar pelo nome da música')+'</button>'+
        (Array.isArray(e.sug)?(e.sug.length?e.sug.map(function(a){ return '<button type="button" class="la-op" data-ac="laUsar" data-a="'+eqEsc(a)+'">'+eqEsc(a)+'</button>'; }).join(''):'<p class="la-nota">Não achei. Escreva o nome no campo acima.</p>'):'')+'</div>'+
        '<label class="us-campo"><span>Nome da música</span><input id="laEdNome" type="text" maxlength="120" value="'+eqEsc(e.nome)+'" autocomplete="off"><em>'+(e.erroNome||'A mudança vale para todos os cultos em que ela aparece.')+'</em></label></section>';
    } else h+='<section class="la-bl"><h4>Tipo</h4><div class="la-tipos">'+tipoHtml(s)+'</div></section>';
    var vis={}, hist=s.occ.filter(function(o){ if(vis[o.k]) return false; vis[o.k]=1; return true; });
    h+='<section class="la-bl"><h4>Cultos com esta música</h4><ol class="la-hist">'+hist.map(function(o){
      return '<li class="'+(o.data>hoje?'fut':'')+'"><span>'+(o.data?dia(o.data).toLocaleDateString('pt-BR',{day:'2-digit',month:'short',year:'numeric'}).replace(/ de /g,' ').replace('.',''):'Sem data')+'</span><span>'+eqEsc(o.culto)+(o.parte?' (no medley)':'')+(o.data>hoje?', marcada':'')+'</span><b>'+eqEsc(o.m.tom||'')+'</b></li>'; }).join('')+'</ol></section>';
    corpo.innerHTML=h; corpo.scrollTop=y;
    var prox=F.tipo==='sem', noCulto=s.noCulto;
    $('usEdPe').innerHTML=!ed?'<button type="button" class="us-bt" data-ac="ok">Fechar</button>'
      : (prox?'<button type="button" class="us-bt sec" data-ac="laProx">Salvar e próxima</button>'
             : (noCulto?'':'<button type="button" class="us-bt sec" data-ac="laPor">'+(escolhidas.indexOf(s.id)>=0?'Tirar da escolha':'Escolher')+'</button>'))+
        '<button type="button" class="us-bt" data-ac="laSalvar">Salvar</button>';
    if(e.outro){ var o=$('laEdOutro'); o.focus(); o.onkeydown=function(ev){ if(ev.key==='Enter'){ ev.preventDefault(); criarTipo(); } }; }
  };
  function criarTipo(){
    var v=($('laEdOutro').value||'').trim().replace(/\s+/g,' '); lerCampos();
    if(v){ var igual=TIPOS.filter(function(t){ return mtNorm(t.n)===mtNorm(v); })[0]; v=igual?igual.id:v; if(_usEd.tipos.indexOf(v)<0) _usEd.tipos.push(v); }
    _usEd.outro=false; laEdDesenhar();
  }
  function mudou(){ var e=_usEd, s=achar(e.id); return !s||e.nome.trim()!==s.titulo||e.autor.trim()!==s.autor||e.tipos.slice().sort().join('|')!==s.tipos.slice().sort().join('|'); }
  /* grava autor, tipo e nome em todas as vezes que a música aparece. Devolve o novo id, ou '' se o nome estiver vazio */
  function gravar(){
    var e=_usEd, nome=e.nome.trim().replace(/\s+/g,' '), autor=e.autor.trim().replace(/\s+/g,' ');
    if(!mtNorm(nome)){ e.erroNome='Escreva o nome da música.'; laEdDesenhar(); $('laEdNome').focus(); return ''; }
    if(!mudou()) return e.id;
    var id0=e.id, novoId=mtNorm(nome)+'|'+mtNorm(autor);
    if(novoId!==id0 && _lista.some(function(s){ return s.id===novoId; }) && !confirm('Já existe "'+nome+'"'+(autor?' de '+autor:'')+' na lista. Juntar as duas em uma só?')) return '';
    salvarAtual();                      // passa a tela para a memória, como ao trocar de culto
    var alvo=montar(false).filter(function(s){ return s.id===id0; })[0]; if(!alvo) return id0;
    alvo.occ.forEach(function(o){
      var m=o.m, eraSufixo=!!o.sufixo;
      if(nome!==o.t || (eraSufixo && mtNorm(autor)!==mtNorm(o.sufixo))) m.nome=nome+(eraSufixo&&autor?' - '+autor:'');
      if(autor) m.autor=autor; else delete m.autor;
      if(e.tipos.length) m.tipos=e.tipos.slice(); else delete m.tipos;
    });
    /* o culto aberto também está nos campos da tela */
    var ck=chaveTela(), prog=ck.indexOf('av:')===0?(avulsosPorId[ck.slice(3)]||{}).programacao:programacoesPorSemana[ck], rep=(prog&&prog.repertorio)||[], n=0;
    Array.prototype.forEach.call(document.querySelectorAll('#linhasRepertorio .musica-card'), function(card){
      var inp=card.querySelector('.nomeMusica'); if(!inp.value.trim() && !card.querySelector('.tomMusica').value.trim()) return;
      var m=rep[n++]; if(!m) return;
      inp.value=m.nome||''; laMarcar(card,m);
      var np=0; Array.prototype.forEach.call(card.querySelectorAll('.medley-parte'), function(pe){
        var pn=pe.querySelector('.medley-parte-nome'), cheio=pn.value.trim()||pe.querySelector('.linkYt').value.trim()||pe.querySelector('.linkSp').value.trim()||pe.querySelector('.linkCifra').value.trim();
        if(!cheio) return; var p=(m.partes||[])[np++]; if(p){ pn.value=p.nome||''; laMarcar(pe,p); }
      });
    });
    window.laVersao++;
    var i=escolhidas.indexOf(id0); if(i>=0) escolhidas[i]=novoId;
    return novoId;
  }
  window.laEdAcao=function(ac,b){
    lerCampos(); var e=_usEd;
    if(ac==='laTipo'){ var t=b.dataset.t, i=e.tipos.indexOf(t); if(i>=0) e.tipos.splice(i,1); else e.tipos.push(t); laEdDesenhar(); var n=Array.prototype.filter.call(document.querySelectorAll('#usEd [data-ac="laTipo"]'),function(x){ return x.dataset.t===t; })[0]; if(n) n.focus({preventScroll:true}); return; }
    if(ac==='laOutro'){ e.outro=true; laEdDesenhar(); return; }
    if(ac==='laOutroOk'){ criarTipo(); return; }
    if(ac==='laUsar'){ e.autor=b.dataset.a; e.sug=null; laEdDesenhar(); return; }
    if(ac==='laSug'){ procurarAutor(e); return; }
    if(ac==='laPor'){ var id=gravar(); if(!id) return; usEdFechar(); ler(); alternar(id); return; }
    if(ac==='laSalvar'){ if(!gravar()) return; usEdFechar(); desenhar(); return; }
    if(ac==='laProx'){
      var ids=filtrar().map(function(s){ return s.id; }), pos=ids.indexOf(e.id), seg=ids[pos+1]||ids.filter(function(x){ return x!==e.id; })[0];
      if(!gravar()) return; ler(); desenhar(true);
      var s=seg&&achar(seg); if(!s){ usEdFechar(); return; }
      _usEd={tipo:'la', i:0, id:s.id, nome:s.titulo, autor:s.autor, tipos:s.tipos.slice(), sug:null, outro:false, erro:{}};
      $('usEdTit').textContent=s.titulo; laEdDesenhar(); $('usEdCorpo').scrollTop=0;
    }
  };
  /* sugestões de autor: catálogo público de músicas da Apple (só envia o nome da música) */
  function procurarAutor(e){
    var nome=(e.nome||'').trim(); if(!nome) return;
    e.sug='...'; laEdDesenhar();
    var ctl=window.AbortController?new AbortController():null, t=setTimeout(function(){ if(ctl) ctl.abort(); },8000);
    fetch('https://itunes.apple.com/search?media=music&entity=song&country=BR&limit=25&term='+encodeURIComponent(nome), ctl?{signal:ctl.signal}:{}).then(function(r){ return r.json(); }).then(function(d){
      var alvo=mtNorm(nome), bons=[], outros=[];
      (d.results||[]).forEach(function(r){ var a=r.artistName, l=mtNorm(r.trackName).indexOf(alvo)===0?bons:outros; if(a && bons.indexOf(a)<0 && outros.indexOf(a)<0) l.push(a); });
      return (bons.length?bons:outros).slice(0,5);
    }).catch(function(){ return []; }).then(function(l){ clearTimeout(t); if(_usEd!==e) return; lerCampos(); e.sug=l; laEdDesenhar(); });
  }

  function alternar(id){ var i=escolhidas.indexOf(id); if(i>=0) escolhidas.splice(i,1); else escolhidas.push(id); desenhar(true); }

  /* ── Autor e tipo acompanham a música nos campos do repertório ── */
  window.laMarcar=function(el,m){
    if(m&&(m.autor||(m.tipos&&m.tipos.length))) el.dataset.la=JSON.stringify({n:mtNorm(m.nome), a:m.autor||'', t:m.tipos||[]}); else delete el.dataset.la;
  };
  window.laColher=function(el,m){   // só vale enquanto o nome for o mesmo
    if(!el.dataset.la) return; try{ var x=JSON.parse(el.dataset.la); if(x.n!==mtNorm(m.nome)) return; if(x.a) m.autor=x.a; if(x.t&&x.t.length) m.tipos=x.t; }catch(e){}
  };

  /* ── Digitou um nome que já existe: completa o que estiver vazio ── */
  function completar(card){
    var v=function(c){ return card.querySelector('.musica-links '+c)||card.querySelector(c); };
    var nome=v('.nomeMusica').value.trim(), campos={tom:'.tomMusica',seq:'.seqMusica',yt:'.linkYt',sp:'.linkSp',cifra:'.linkCifra',mt:'.linkMt'};
    if(!nome || card.dataset.cifraKey || card.dataset.acordes || card.dataset.bateria) return;
    for(var f in campos){ var i=v(campos[f]); if(i && i.value.trim()) return; }
    ler();
    var p=separar(nome), l=_lista.filter(function(s){ return mtNorm(s.titulo)===mtNorm(p.t) && (!p.a||!s.autor||mtNorm(s.autor)===mtNorm(p.a)); });
    if(l.length!==1) return;
    var d=dadosDe(l[0]), j=levaJunto(d); if(!j.length) return;
    for(f in campos){ i=v(campos[f]); if(i && d[f]) i.value=d[f]; }
    if(d.cifraKey){ card.dataset.cifraKey=d.cifraKey; var bt=v('.btn-buscar.ci'); if(bt) bt.classList.add('tem'); }
    if(d.acordes){ var ac=acDoBanco(d.acordes); if(ac) card.dataset.acordes=JSON.stringify(ac); }
    if(d.bateria) card.dataset.bateria=JSON.stringify(d.bateria);
    laMarcar(card,{nome:nome,autor:d.autor,tipos:d.tipos}); acResumo(card); if(window.baResumo) baResumo(card); atualizarContadorLinks(card);
    aviso('<b>'+eqEsc(p.t)+'</b> já foi usada: preenchi '+eqEsc(j.join(', '))+'.', function(){
      for(var f in campos){ var i=v(campos[f]); if(i) i.value=''; }
      delete card.dataset.cifraKey; delete card.dataset.acordes; delete card.dataset.bateria; delete card.dataset.la;
      var bt=v('.btn-buscar.ci'); if(bt) bt.classList.remove('tem'); acResumo(card); if(window.baResumo) baResumo(card); atualizarContadorLinks(card);
    });
  }

  /* ── Ligações ── */
  document.addEventListener('focusin', function(ev){
    var t=ev.target; if(!t.classList||!t.classList.contains('nomeMusica')) return;
    var dl=$('laNomes'); ler(); dl.innerHTML=_lista.map(function(s){ return '<option value="'+eqEsc(s.occ[0].m.nome)+'">'; }).join(''); t.setAttribute('list','laNomes');
  });
  document.addEventListener('change', function(ev){
    var t=ev.target; if(!t.classList) return;
    if(t.classList.contains('nomeMusica')){ var c=t.closest('.musica-card'); if(c) completar(c); }
    if(t.id==='laPer'){ F.per=t.value; desenhar(true); }
    if(t.id==='laOrd'){ F.ord=t.value; desenhar(true); }
  });
  document.addEventListener('input', function(ev){ if(ev.target.id==='laQ'){ F.q=ev.target.value; desenhar(true); } });
  document.addEventListener('click', function(ev){
    var b=ev.target.closest&&ev.target.closest('[data-la]'); if(!b) return;
    var ac=b.dataset.la, li=b.closest('.la-linha'), id=li&&li.dataset.id;
    if(ac==='abrir') abrirMusica(id);
    else if(ac==='escolher'){ alternar(id); var n=Array.prototype.filter.call(document.querySelectorAll('.la-linha'),function(x){ return x.dataset.id===id; })[0]; if(n) n.querySelector('.la-mais').focus({preventScroll:true}); }
    else if(ac==='tipo'){ var x=$('laChips').scrollLeft; F.tipo=F.tipo===b.dataset.t?'':b.dataset.t; desenhar(true); $('laChips').scrollLeft=x; }
    else if(ac==='limparq'){ F.q=''; $('laQ').value=''; desenhar(true); $('laQ').focus(); }
    else if(ac==='limpar'){ F={q:'',tipo:'',per:'todas',ord:F.ord}; $('laQ').value=''; $('laPer').value='todas'; desenhar(true); }
    else if(ac==='rep') painel('rep');
    else if(ac==='lista') painel('lista');
    else if(ac==='soltar'){ escolhidas=[]; desenhar(true); }
    else if(ac==='por') adicionar(escolhidas.slice());
    else if(ac==='desfazer'){ var f=_desfazer; aviso(''); if(f) f(); }
  });
  /* entrar em Músicas abre o repertório; quem saiu da lista só para trocar o culto volta para a lista */
  var _pill=document.querySelector('#secao-musicas .culto-pill');
  if(_pill) _pill.addEventListener('click', function(){ _voltarParaLista=_painel==='lista'; }, true);
  var _sec=trocarSecao;
  trocarSecao=function(s){
    var r=_sec.apply(this,arguments);
    if(s==='musicas'){ painel(_voltarParaLista?'lista':'rep', true); _voltarParaLista=false; }
    else { if(s!=='agenda') _voltarParaLista=false; aviso(''); barra(); }
    return r;
  };
  var _busca=filtrarMusicasGestor;
  filtrarMusicasGestor=function(q){
    if(_painel==='lista' && document.body.dataset.secao==='musicas'){ F.q=q||''; $('laQ').value=F.q; desenhar(true); return; }
    return _busca.apply(this,arguments);
  };
  ['carregarSemanaLocal','carregarAvulsoLocal'].forEach(function(n){ var f=window[n]; window[n]=function(){ var r=f.apply(this,arguments); aviso(''); if(_painel==='lista') desenhar(); return r; }; });
  var _sair=logout; logout=function(){ escolhidas=[]; _lista=[]; F={q:'',tipo:'',per:'todas',ord:'recentes'}; var q=$('laQ'); if(q) q.value=''; aviso(''); barra(); return _sair.apply(this,arguments); };
})();
