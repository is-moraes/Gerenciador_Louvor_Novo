/* ══ Um Só Corpo — acordes do Sequenciador (12/2026) ══
   Usado no gerenciador (Ouvir) e no portal. Entende o nome do acorde (C, F#m, A4, Bm7, D/F#, G#°, F7M(9)…)
   e monta o som somando as gravações que já existem em pads/:
     Bm7 = Bm + D (sem os graves)   ·   C7M = C + Em   ·   C6 = C + Am
     C4  = quinta de C + quinta de F ·   C9  = C + quinta de G
   O que nenhuma gravação tem (sétima do C7, baixo invertido, diminuto, aumentado) entra como nota sintetizada suave. */
(function(){
  'use strict';
  var PC = {C:0, D:2, E:4, F:5, G:7, A:9, B:11};
  var LACO_ACORDE = 16, LACO_QUINTA = 30;
  function pcDe(l, ac){ return (PC[l] + (ac === '#' ? 1 : ac === 'b' ? -1 : 0) + 12) % 12; }

  /* ordem importa: do mais comprido para o mais curto */
  var PECAS = [
    ['^(?:7M|7\\+|7maj|[mM]aj7|M7)', function(o){ o.x[11] = 1; }],
    ['^(?:m7b5|m7\\(b5\\)|m7\\(5-\\)|m7-5|m7\\/5-|ø)', function(o){ o.t = 3; o.q = 6; o.x[10] = 1; }],
    ['^(?:[mM]aj|M)', function(){}],
    ['^(?:dim|°|º|o)', function(o){ o.t = 3; o.q = 6; o.dim = 1; }],
    ['^(?:aug)', function(o){ o.q = 8; }],
    ['^(?:sus2)', function(o){ o.t = 2; }],
    ['^(?:sus4|sus)', function(o){ o.t = 5; }],
    ['^(?:add)', function(){}],
    ['^(?:min|m)', function(o){ o.t = 3; }],
    ['^(?:b13|13-)', function(o){ o.x[20] = 1; }],
    ['^(?:b9|9-)', function(o){ o.x[13] = 1; }],
    ['^(?:#9|9\\+)', function(o){ o.x[15] = 1; }],
    ['^(?:#11|11\\+)', function(o){ o.x[18] = 1; }],
    ['^(?:b5|5-)', function(o){ o.q = 6; }],
    ['^(?:#5|5\\+)', function(o){ o.q = 8; }],
    ['^13', function(o){ o.x[21] = 1; }],
    ['^11', function(o){ if(o.t === 4) o.t = 5; else o.x[17] = 1; }],
    ['^9', function(o){ o.x[14] = 1; }],
    ['^7', function(o){ o.x[o.dim ? 9 : 10] = 1; }],
    ['^6', function(o){ o.x[9] = 1; }],
    ['^5', function(o){ if(o.t === 4) o.t = 0; }],
    ['^4', function(o){ if(o.t === 3) o.x[17] = 1; else o.t = 5; }],
    ['^2', function(o){ o.x[14] = 1; }],
    ['^\\+', function(o){ o.q = 8; }],
    ['^[(),/.\\s]', function(){}]
  ].map(function(p){ return [new RegExp(p[0]), p[1]]; });

  function limpar(s){
    return String(s || '').trim().replace(/♯/g, '#').replace(/♭/g, 'b').replace(/[˚º]/g, '°').replace(/\s+/g, '').replace(/[.,;:]+$/, '');
  }
  /* '' = vazio; null = não é um acorde que o pad saiba tocar */
  function ler(s){
    var t = limpar(s); if(!t) return '';
    var m = /^([A-Ga-g])([#b]?)(.*?)(?:\/([A-Ga-g])([#b]?))?$/.exec(t); if(!m) return null;
    var resto = m[3].replace(/^min/, 'm').replace(/^-/, 'm'), o = {t:4, q:7, x:{}}, r = resto, n = 0;
    while(r && n++ < 12){
      var ok = false;
      for(var i = 0; i < PECAS.length; i++){ var k = PECAS[i][0].exec(r); if(k){ PECAS[i][1](o); r = r.slice(k[0].length); ok = true; break; } }
      if(!ok) return null;
    }
    if(r) return null;
    var raiz = m[1].toUpperCase() + m[2], baixo = m[4] ? m[4].toUpperCase() + m[5] : '';
    var pc = pcDe(m[1].toUpperCase(), m[2]), pb = baixo ? pcDe(m[4].toUpperCase(), m[5]) : -1;
    if(pb === pc){ pb = -1; baixo = ''; }
    return {nome: raiz + resto + (baixo ? '/' + baixo : ''), pc: pc, terca: o.t, quinta: o.q,
            extras: Object.keys(o.x).map(Number), baixo: pb};
  }
  function normal(s){ var a = ler(s); return a ? a.nome : a; }

  /* tom-base do arquivo e semitons de ajuste (igual ao padBaseDe do portal) */
  function base(pc){ return pc === 11 ? ['C', -1] : pc <= 2 ? ['C', pc] : pc <= 6 ? ['E', pc - 4] : ['Gs', pc - 8]; }
  function perto(pc, de){ return de + (((pc - de) % 12) + 12) % 12; }

  /* receita do som: gravações (fontes) + notas sintetizadas */
  var _rec = {};
  function receita(nome){
    if(_rec[nome]) return _rec[nome];
    var a = ler(nome); if(!a) return null;
    var f = [], notas = [], x = a.extras.slice();
    function fonte(tipo, d, g, corte){
      var b = base((a.pc + d) % 12);
      f.push({chave: b[0] + (tipo === 'quinta' ? '' : '_' + tipo), st: b[1], g: g, corte: corte || 0, laco: tipo === 'quinta' ? LACO_QUINTA : LACO_ACORDE});
    }
    function tira(v){ var i = x.indexOf(v); if(i < 0) return false; x.splice(i, 1); return true; }
    var SEM_GRAVE = 210;
    if(a.quinta !== 7){                                     /* diminuto e aumentado: só notas */
      [0, a.terca, a.quinta].forEach(function(d){ if(d || d === 0) notas.push(perto((a.pc + d) % 12, 52)); });
      notas.push(perto(a.pc, 64));
    } else if(a.terca === 3 || a.terca === 4){
      fonte(a.terca === 3 ? 'menor' : 'maior', 0, 1);
      if(a.terca === 3 && tira(10)) fonte('maior', 3, .62, SEM_GRAVE);
      if(a.terca === 4 && tira(11)) fonte('menor', 4, .62, SEM_GRAVE);
      if(a.terca === 4 && tira(9))  fonte('menor', 9, .6, SEM_GRAVE);
    } else {
      fonte('quinta', 0, .9);
      if(a.terca === 5) fonte('quinta', 5, .62, SEM_GRAVE);
      if(a.terca === 2) fonte('quinta', 7, .62, SEM_GRAVE);
    }
    if(a.quinta === 7 && tira(14)) fonte('quinta', 7, .5, SEM_GRAVE);
    x.forEach(function(d){ notas.push(perto((a.pc + d) % 12, 58)); });
    var grave = a.baixo >= 0 ? a.baixo : (a.quinta !== 7 ? a.pc : -1);
    if(a.baixo >= 0 && f.length) f[0].corte = Math.max(f[0].corte, 150);   /* tira o grave da tônica para o baixo invertido aparecer */
    return (_rec[nome] = {fontes: f, notas: notas, grave: grave < 0 ? -1 : perto(grave, 36)});
  }
  function chaves(nome){ var r = receita(nome); return r ? r.fontes.map(function(f){ return f.chave; }) : []; }

  function hz(m){ return 440 * Math.pow(2, (m - 69) / 12); }
  /* liga o acorde em t; buf(chave) devolve o AudioBuffer (ou nada: aí toca tudo sintetizado).
     soltar(t2, tc): some a partir de t2 com constante de tempo tc */
  function voz(ctx, destino, nome, t, buf){
    var r = receita(nome), g = ctx.createGain(), paradas = [];
    g.gain.value = 0; g.connect(destino);
    if(!r) return {soltar: function(){}};
    var t0 = Math.max(t - .03, ctx.currentTime), notas = r.notas.slice(), falta = r.fontes.some(function(f){ return !(buf && buf(f.chave)); });
    if(falta){ var a = ler(nome); notas = [0, a.terca, a.quinta].concat(a.extras).map(function(d){ return perto((a.pc + d) % 12, 55); }); }
    else r.fontes.forEach(function(f){
      var s = ctx.createBufferSource(), v = ctx.createGain(), fim = v;
      s.buffer = buf(f.chave); s.loop = true; s.loopStart = .5; s.loopEnd = .5 + f.laco;
      s.playbackRate.value = Math.pow(2, f.st / 12); v.gain.value = f.g; s.connect(v);
      if(f.corte) for(var i = 0; i < 2; i++){ var h = ctx.createBiquadFilter(); h.type = 'highpass'; h.frequency.value = f.corte; h.Q.value = .6; fim.connect(h); fim = h; }
      fim.connect(g); s.start(t0, .5 + Math.random() * (f.laco - 2)); paradas.push(s);
    });
    function osc(tipo, m, det, vol, para){
      var o = ctx.createOscillator(), v = ctx.createGain(); o.type = tipo; o.frequency.value = hz(m); o.detune.value = det;
      v.gain.value = vol; o.connect(v); v.connect(para); o.start(t0); paradas.push(o);
    }
    if(notas.length){
      var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1500; lp.Q.value = .4; lp.connect(g);
      notas.forEach(function(m){ osc('triangle', m, -5, .036, lp); osc('triangle', m, 5, .036, lp); osc('sine', m + 12, 2, .014, lp); });
    }
    if(r.grave >= 0){ osc('sine', r.grave, 0, .05, g); osc('triangle', r.grave + 12, 3, .036, g); }
    else if(falta) osc('sine', perto(ler(nome).pc, 36), 0, .05, g);
    g.gain.setValueAtTime(0, t0); g.gain.setTargetAtTime(1, t0, .04);
    return {soltar: function(t2, tc){
      tc = tc || .45; t2 = Math.max(t2, ctx.currentTime);
      g.gain.cancelScheduledValues(t2); g.gain.setTargetAtTime(0, t2, tc);
      paradas.forEach(function(s){ try{ s.stop(t2 + tc * 8); }catch(e){} });
      if(ctx.state !== undefined && !ctx.length) setTimeout(function(){ try{ g.disconnect(); }catch(e){} }, (t2 - ctx.currentTime + tc * 8 + .5) * 1000);
    }};
  }
  window.USCAcordes = {ler: ler, normal: normal, receita: receita, chaves: chaves, voz: voz};
})();
