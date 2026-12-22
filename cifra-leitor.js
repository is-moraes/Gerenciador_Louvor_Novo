/* ══ Um Só Corpo — leitor de cifras (12/2026) ══
   Lê o texto de uma cifra (Google Docs, Word .docx, PDF com texto ou .txt) e separa as partes da música
   com os acordes de cada uma. É só um rascunho para o líder revisar no Sequenciador. */
(function(){
  'use strict';
  var PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';

  /* ── arquivos → texto ── */
  function script(u){ return new Promise(function(ok, erro){ var s = document.createElement('script'); s.src = u; s.onload = ok; s.onerror = function(){ erro(new Error('Não consegui carregar o leitor de PDF. Verifique a internet.')); }; document.head.appendChild(s); }); }
  var _pdf = null;
  function carregarPdf(){
    if(!_pdf){
      _pdf = script(PDFJS + 'pdf.min.js').then(function(){ window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js'; return script(PDFJS + 'pdf.worker.min.js'); }).then(function(){ return window.pdfjsLib; });
      _pdf.catch(function(){ _pdf = null; });
    }
    return _pdf;
  }
  function mediana(a){ a = a.slice().sort(function(x, y){ return x - y; }); return a.length ? a[Math.floor(a.length / 2)] : 0; }
  /* pedaços de texto com posição → linhas; percebe quando a página tem 2 colunas */
  function linhasDaPagina(itens, largura){
    var it = itens.filter(function(i){ return i.str.trim(); }).map(function(i){ return {s:i.str, x:i.transform[4], y:i.transform[5], w:i.width, h:Math.abs(i.transform[0]) || 10}; });
    if(!it.length) return [];
    function agrupar(l){
      var ls = [];
      l.slice().sort(function(a, b){ return b.y - a.y || a.x - b.x; }).forEach(function(i){
        var u = ls[ls.length - 1]; if(u && Math.abs(u.y - i.y) < i.h * .35) u.i.push(i); else ls.push({y:i.y, i:[i]}); });
      return ls;
    }
    /* a 2ª coluna começa sempre na mesma margem e nada atravessa o vão antes dela */
    var cont = {}, corte = 0;
    it.forEach(function(i){ if(i.x > largura * .35 && i.x < largura * .7){ var k = Math.round(i.x); cont[k] = (cont[k] || 0) + 1; } });
    Object.keys(cont).map(Number).sort(function(a, b){ return cont[b] - cont[a]; }).slice(0, 4).some(function(x){
      if(cont[x] < 6) return false;
      var cruza = it.filter(function(i){ return i.x < x - 8 && i.x + i.w > x - 6; }).length;
      var dir = it.filter(function(i){ return i.x >= x - 2; }).length;
      if(cruza <= 1 && dir > it.length * .15){ corte = x - 4; return true; }
      return false;
    });
    var cols = corte ? [it.filter(function(i){ return i.x < corte; }), it.filter(function(i){ return i.x >= corte; })] : [it];
    var cw = mediana(it.filter(function(i){ return i.s.length > 2; }).map(function(i){ return i.w / i.s.length; })) || 6, saida = [];
    cols.forEach(function(c){
      if(!c.length) return;
      var ls = agrupar(c), esq = Math.min.apply(null, c.map(function(i){ return i.x; })), ant = null;
      var passo = mediana(ls.slice(1).map(function(l, k){ return ls[k].y - l.y; })) || 12;
      var menor = Math.min.apply(null, ls.slice(1).map(function(l, k){ return ls[k].y - l.y; }).filter(function(d){ return d > 6; }).concat([passo]));
      ls.forEach(function(l){
        if(ant !== null && ant - l.y > menor * 1.35) saida.push('');
        var s = '';
        l.i.sort(function(a, b){ return a.x - b.x; }).forEach(function(i){
          var col = Math.round((i.x - esq) / cw), fimAnt = s.length;
          while(s.length < col) s += ' ';
          if(s.length === fimAnt && s && !/\s$/.test(s) && i.x - l.fim > cw * .3) s += ' ';
          s += i.s; l.fim = i.x + i.w;
        });
        saida.push(s); ant = l.y;
      });
    });
    return saida;
  }
  function pdf(ab){
    return carregarPdf().then(function(L){ return L.getDocument({data:ab, isEvalSupported:false}).promise; }).then(function(d){
      var ps = []; for(var n = 1; n <= Math.min(d.numPages, 12); n++) ps.push(n);
      return Promise.all(ps.map(function(n){ return d.getPage(n).then(function(p){ var w = p.view[2] - p.view[0]; return p.getTextContent().then(function(t){ return linhasDaPagina(t.items, w); }); }); }));
    }).then(function(pg){
      var t = pg.map(function(l){ return l.join('\n'); }).join('\n');
      if(!t.trim()) throw new Error('Este PDF é uma imagem (foto ou escaneado), então não dá para ler os acordes. Use um PDF com texto, Word ou Google Docs.');
      return t;
    });
  }
  function docx(ab){
    var dv = new DataView(ab), u = new Uint8Array(ab), e = u.length - 22;
    while(e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if(e < 0) return Promise.reject(new Error('Não consegui abrir este arquivo do Word.'));
    var p = dv.getUint32(e + 16, true), n = dv.getUint16(e + 10, true), td = new TextDecoder(), achou = null;
    for(var i = 0; i < n && !achou; i++){
      var nl = dv.getUint16(p + 28, true);
      if(td.decode(u.subarray(p + 46, p + 46 + nl)) === 'word/document.xml') achou = {m:dv.getUint16(p + 10, true), t:dv.getUint32(p + 20, true), o:dv.getUint32(p + 42, true)};
      p += 46 + nl + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
    }
    if(!achou) return Promise.reject(new Error('Não consegui abrir este arquivo do Word.'));
    var ini = achou.o + 30 + dv.getUint16(achou.o + 26, true) + dv.getUint16(achou.o + 28, true), dados = u.slice(ini, ini + achou.t);
    var xml = achou.m === 0 ? Promise.resolve(td.decode(dados))
      : typeof DecompressionStream === 'undefined' ? Promise.reject(new Error('Este navegador não abre arquivo do Word. Atualize o navegador ou use Google Docs.'))
      : new Response(new Blob([dados]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    return xml.then(function(x){
      var W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main', d = new DOMParser().parseFromString(x, 'application/xml');
      return Array.prototype.map.call(d.getElementsByTagNameNS(W, 'p'), function(q){
        var s = '';
        (function anda(k){ Array.prototype.forEach.call(k.childNodes, function(c){
          var n = c.localName; if(n === 't') s += c.textContent; else if(n === 'tab') s += '    '; else if(n === 'br') s += '\n'; else if(n && n !== 'pPr' && n !== 'p') anda(c); }); })(q);
        return s;
      }).join('\n');
    });
  }
  /* decide pelo começo do arquivo */
  function deArquivo(ab){
    var u = new Uint8Array(ab, 0, Math.min(5, ab.byteLength)), c = String.fromCharCode.apply(null, u);
    if(c === '%PDF-') return pdf(ab);
    if(c.slice(0, 2) === 'PK') return docx(ab);
    if(u[0] === 0xd0 && u[1] === 0xcf) return Promise.reject(new Error('Este é um Word antigo (.doc). Salve como .docx ou Google Docs.'));
    return Promise.resolve(new TextDecoder().decode(ab));
  }

  /* ── texto → partes com acordes ── */
  var NOMES = 'intro(?:du[cç][aã]o)?|verso|estrofe|parte|(?:primeira|segunda|terceira|quarta) parte|pr[eé][- ]?refr[aã]o|refr[aã]o|p[oó]s[- ]?refr[aã]o|coro|ponte|bridge|interl[uú]dio|instrumental|solo|riff|final|outro|coda|tag|ministra[cç][aã]o|espont[aâ]neo|passagem';
  var RE_COLCH = /^\s*\[([^\]]{2,40})\]\s*:?\s*(.*)$/, RE_NOME = new RegExp('^\\s*((?:' + NOMES + ')(?:\\s*\\d+)?)\\s*(?::\\s*(.*)|)$', 'i');
  var SO_TOQUE = /^(intro|final|outro|coda|interl|instrumental|solo|riff|passagem)/i;
  function limpo(t){
    return String(t || '').replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff\u00ad\u034f]/g, '').replace(/[\u2028\u2029\u0085\u000b\u000c]/g, '\n').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replace(/[^\S\n]/g, ' ');
  }
  function neutro(t){ return /^\(?\d{1,2}\s*x\)?$/i.test(t) || /^\(?x\s*\d{1,2}\)?$/i.test(t) || /^[|\-–—.:()\/%~]+$/.test(t); }
  /* devolve grupos [{ac:[…], v:vezes}] se a linha só tiver acordes; senão null */
  function lerLinha(l){
    if(!l.trim()) return null;
    var toks = l.replace(/([()|])/g, function(c, _, i, s){ return c === '(' && /\S/.test(s[i - 1] || ' ') ? c : c === ')' && /\([^()\s]*$/.test(s.slice(0, i)) && /[^\s(]\([^()\s]*$/.test(s.slice(0, i)) ? c : ' ' + c + ' '; }).trim().split(/\s+/);
    var g = [], cur = {ac:[], v:1}, n = 0;
    function fecha(){ if(cur.ac.length) g.push(cur); cur = {ac:[], v:1}; }
    for(var i = 0; i < toks.length; i++){
      var t = toks[i], v = /^x?\s*(\d{1,2})\s*x?$/i.exec(t);
      if(t === '('){ fecha(); continue; }
      if(t === ')'){ if(cur.ac.length > 1) cur.par = true; fecha(); continue; }
      if(v && /x/i.test(t)){ if(!cur.ac.length && g.length) g[g.length - 1].v = +v[1]; else { cur.v = +v[1]; fecha(); } continue; }
      if(neutro(t)) continue;
      if(!/^[A-G]/.test(t)) return null;
      var a = window.USCAcordes.ler(t); if(!a) return null;
      cur.ac.push(a.nome); n++;
    }
    fecha();
    return n ? g : null;
  }
  /* A B A B → A B, 2 vezes */
  function dobrar(a){
    for(var u = 1; u <= a.length / 2; u++) if(a.length % u === 0 && !(u === 1 && a.length < 3) && a.every(function(x, i){ return x === a[i % u]; })) return {ac:a.slice(0, u), v:a.length / u};
    return {ac:a, v:1};
  }
  function capital(s){ s = s.trim().replace(/\s+/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1); }
  function analisar(texto){
    var ls = limpo(texto).split('\n'), blocos = [], b = null, comNome = 0;
    function novo(nome){ b = {nome:nome || '', g:[]}; blocos.push(b); }
    ls.forEach(function(l){ var m = RE_COLCH.exec(l) || RE_NOME.exec(l); if(m && !SO_TOQUE.test(m[1].trim()) && !lerLinha(m[1])) comNome++; });
    var porLinhaVazia = comNome === 0;
    ls.forEach(function(l){
      if(/^\s*(tom|capotraste|afina[cç][aã]o|bpm|compasso)\b/i.test(l)) return;
      var m = RE_COLCH.exec(l) || RE_NOME.exec(l);
      if(m && !lerLinha(m[1])){ novo(capital(m[1])); l = m[2] || ''; }
      else if(!l.trim()){ if(b && b.g.length && (porLinhaVazia || SO_TOQUE.test(b.nome))) b = null; return; }
      var g = lerLinha(l);
      if(g){ if(!b) novo(''); b.g = b.g.concat(g); }
    });
    var partes = [];
    blocos.forEach(function(x){
      if(!x.g.length) return;
      /* trecho entre parênteses (ou com "4x") vira uma parte própria */
      var grupos = [], solto = [];
      x.g.forEach(function(g){ if(g.v > 1 || g.par){ if(solto.length) grupos.push({ac:solto, v:1}); solto = []; grupos.push(g); } else solto = solto.concat(g.ac); });
      if(solto.length) grupos.push({ac:solto, v:1});
      grupos.forEach(function(g, k){
        var d = g.v > 1 ? g : dobrar(g.ac), ult = partes[partes.length - 1];
        /* sobra de um acorde só, sem nome: fica com a parte de antes */
        if(!x.nome && d.ac.length === 1 && ult && g.v === 1 && ult.v === 1){ ult.ac = ult.ac.concat(d.ac); return; }
        partes.push({nome:g.par ? (k || !x.nome ? 'Instrumental' : x.nome) : k ? '' : x.nome, ac:d.ac.slice(), v:d.v, x:1});
      });
    });
    /* partes iguais viram uma só (o refrão que aparece 3 vezes); mesmo nome com um final um pouco diferente também */
    var un = [];
    function nb(s){ return s.toLowerCase(); }
    function comeco(a, c){ return a.length <= c.length && a.every(function(x, i){ return x === c[i]; }); }
    partes.forEach(function(p){
      var ig = un.filter(function(q){
        if(p.ac.join() === q.ac.join()) return !p.nome || !q.nome || p.nome === 'Instrumental' || nb(p.nome) === nb(q.nome) || p.ac.length > 3;
        return Math.abs(p.ac.length - q.ac.length) <= 2 && Math.min(p.ac.length, q.ac.length) >= 5 && nb(p.nome) === nb(q.nome) && (comeco(p.ac, q.ac) || comeco(q.ac, p.ac));
      })[0];
      if(ig){ ig.x++; if(p.ac.length > ig.ac.length) ig.ac = p.ac; if(!ig.nome) ig.nome = p.nome; } else un.push(p);
    });
    var n = 0; un.forEach(function(p){ if(!p.nome) p.nome = 'Parte ' + (++n); });
    return {partes:un, tom:tomDe(un)};
  }
  /* tom mais provável pelos acordes (o "Tom:" escrito na cifra às vezes está errado) */
  var ESC = {0:'M', 2:'m', 4:'m', 5:'M', 7:'M', 9:'m'}, NS = ['C','C#','D','Eb','E','F','F#','G','Ab','A','Bb','B'];
  function tomDe(partes){
    var ac = []; partes.forEach(function(p){ p.ac.forEach(function(a){ var i = window.USCAcordes.ler(a); if(i) ac.push(i); }); });
    if(ac.length < 3) return null;
    var melhor = null;
    for(var t = 0; t < 12; t++){
      var s = 0; ac.forEach(function(a){ var g = (a.pc - t + 12) % 12, q = a.terca === 3 ? 'm' : 'M'; if(ESC[g] === q) s += g === 0 ? 1.35 : 1; });
      if(!melhor || s > melhor.s) melhor = {pc:t, s:s};
    }
    return {pc:melhor.pc, nome:NS[melhor.pc]};
  }
  /* sobe ou desce n semitons */
  function transpor(nome, n, bemol){
    if(!n) return nome;
    var S = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'], B = ['C','Db','D','Eb','E','F','Gb','G','Ab','A','Bb','B'], P = {C:0,D:2,E:4,F:5,G:7,A:9,B:11};
    function v(l, a){ return (bemol ? B : S)[(P[l] + (a === '#' ? 1 : a === 'b' ? -1 : 0) + n + 24) % 12]; }
    return nome.replace(/^([A-G])([#b]?)/, function(_, l, a){ return v(l, a); }).replace(/\/([A-G])([#b]?)$/, function(_, l, a){ return '/' + v(l, a); });
  }
  window.USCCifra = {deArquivo:deArquivo, analisar:analisar, transpor:transpor};
})();
