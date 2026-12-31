/* ══ BATERIA AUTOMÁTICA (12/2026) — ritmos de bateria para quando não há baterista.
   Funciona como o Sequenciador: a música tem partes (Verso, Refrão…) e cada parte é uma fila de blocos.
   Aqui o bloco é um RITMO de 1 compasso, repetido x vezes, e abre um editor de ritmo.
   Um arquivo só, usado pelo gerenciador (abrirEditor) e pelo portal (abrirTocador).

   Dados (m.bateria), sem lista dentro de lista, que o Firestore não aceita:
   {v:1, c:'4/4', kit:'poprock', ritmos:[{nome, p:{bumbo:'3.......2.2.....', …}}],
    linhas:[{nome, blocos:[{r:0, x:4}], rep?, prox?, vir}]:-1, loop?, amb:{t:'igreja', g, b, c, m, p}}
   Em p, cada letra é um passo: . nada, 1 fraco, 2 normal, 3 forte. Passo = 1/4 de tempo (no 6/8, meio pulso).
   g (opcional) = 2: o dobro de colunas por tempo; as letras de p e p2 valem metade da casa.
   p2 (opcional) = a repetição tocada de outro jeito: os compassos do bloco alternam p, p2, p, p2... Sem p2, todos tocam p.
   rep/prox: iguais aos do Sequenciador (0 = sempre em loop; prox -1 = fim). vir = repique da parte, tocado no último compasso antes de mudar para outra (-1 = sem); cada parte tem o seu ritmo de repique.
   Sons: bateria/<kit>.json (uns 550 KB), baixados só quando a ferramenta abre. ══ */
(function(){
'use strict';
var SONS_VERSAO = 1;
var PECAS = [
  {k:'bumbo',    n:'Bumbo',          t:'1'},
  {k:'caixa',    n:'Caixa',          t:'2'},
  {k:'aro',      n:'Aro da caixa',   t:'3'},
  {k:'chimbal',  n:'Chimbal',        t:'4'},
  {k:'aberto',   n:'Chimbal aberto', t:'5'},
  {k:'conducao', n:'Condução',       t:'6'},
  {k:'ataque',   n:'Ataque',         t:'7'},
  {k:'tom1',     n:'Tom 1',          t:'8'},
  {k:'tom2',     n:'Tom 2',          t:'9'},
  {k:'surdo',    n:'Surdo',          t:'10'}
];
var PK = {}; PECAS.forEach(function(p){ PK[p.k] = p; });
/* passos por compasso, passos por tempo do BPM (no 6/8 e no 4/8 o BPM conta as colcheias, como no metrônomo) e tempos */
var COMP = {}, COMP_FAIXA = ['4/4', '3/4', '2/4', '6/8', '4/8', '6/4'];   /* COMP_FAIXA: os que o bateria-faixa.js sabe reconhecer na gravação */
[[4, 4, 2, 12], [8, 2, 2, 12], [2, 8, 2, 4]].forEach(function(f){ for(var t = f[2]; t <= f[3]; t++) COMP[t + '/' + f[0]] = {n:t * f[1], b:f[1], t:t}; });
/* pulsos em grupos de três (3/8, 6/8, 9/8 e 12/8) */
function composto(c){ return /^(3|6|9|12)\/8$/.test(c); }
function optComp(at){ return [['4', 'Final 4'], ['8', 'Final 8'], ['2', 'Final 2']].map(function(g){ return '<optgroup label="' + g[1] + '">' + Object.keys(COMP).filter(function(c){ return c.split('/')[1] === g[0]; }).map(function(c){ return '<option' + (c === at ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</optgroup>'; }).join(''); }
var KITS = {poprock:'Pop rock', suave:'Suave'};
/* ambiência: g = geral; b, c, m, p = quanto cada grupo manda para o reverb (0 a 100). T = duração em segundos, r = atraso de entrada */
var AMBS = {seco:{n:'Seco', T:0}, sala:{n:'Sala', T:.8, r:.006, v:{g:60, b:15, c:45, m:45, p:25}}, igreja:{n:'Igreja', T:1.9, r:.018, v:{g:60, b:10, c:50, m:45, p:25}}, catedral:{n:'Catedral', T:3.6, r:.03, v:{g:55, b:5, c:50, m:45, p:20}}};
var GRUPOS = [['g', 'Geral'], ['b', 'Bumbo'], ['c', 'Caixa'], ['m', 'Tons'], ['p', 'Pratos']];
var GRUPO = {bumbo:'b', caixa:'c', aro:'c', tom1:'m', tom2:'m', surdo:'m', chimbal:'p', aberto:'p', conducao:'p', ataque:'p'};
function ambDe(t){ var o = {t:t}, v = (AMBS[t] || {}).v || {g:0, b:10, c:50, m:45, p:25}; for(var k in v) o[k] = v[k]; return o; }
function lerAmb(x){ if(!x || !AMBS[x.t]) return ambDe('igreja'); var o = {t:x.t}, d = ambDe(x.t); GRUPOS.forEach(function(g){ var v = Math.round(+x[g[0]]); o[g[0]] = v >= 0 && v <= 100 ? v : d[g[0]]; }); return o; }
var MAX_LINHAS = 20, MAX_BLOCOS = 16, MAX_X = 64;

/* ── ritmos prontos ── */
var PRONTOS = {
 '4/4':[
  {nome:'Balada leve',      d:'Aro na caixa, bom para verso', p:{bumbo:'3.......2.2.....', aro:'....2.......2...', chimbal:'2.1.2.1.2.1.2.1.'}, p2:{bumbo:'3.....2...2.....', aro:'....2.......2.2.', chimbal:'2.1.2.1.2.1.2.1.'}},
  {nome:'Pop rock',         d:'O básico que serve em quase tudo', p:{bumbo:'3.......3.2.....', caixa:'....3.......3...', chimbal:'3.2.3.2.3.2.3.2.'}},
  {nome:'Refrão aberto',    d:'Condução no lugar do chimbal', p:{bumbo:'3.....2.3.2.....', caixa:'....3.......3...', conducao:'3.2.3.2.3.2.3.2.'}},
  {nome:'Refrão cheio',     d:'Chimbal aberto, para o ponto mais forte', p:{bumbo:'3.....2.3.2.....', caixa:'....3.......3..1', aberto:'3...3...3...3...'}},
  {nome:'Só chimbal',       d:'Introdução ou parte falada', p:{bumbo:'2...............', chimbal:'2...1...2...1...'}},
  {nome:'Tambores',         d:'Tons e surdo, clima de adoração', p:{bumbo:'3.......3.......', surdo:'2..2..2.2..2..2.', tom1:'....2.......2...'}},
  {nome:'Crescendo',        d:'Sobe para o refrão', p:{bumbo:'3...3...3...3...', surdo:'2.2.2.2.2.2.2.2.', caixa:'1111111122222333'}},
  {nome:'Dançante',         d:'Bumbo em todos os tempos', p:{bumbo:'3...3...3...3...', caixa:'....3.......3...', chimbal:'2...2...2...2...', aberto:'..2...2...2...2.'}},
  {nome:'Baião',            d:'Levada brasileira', p:{bumbo:'3..3....3..3....', aro:'......3.......3.', chimbal:'1.3.1.3.1.3.1.3.'}},
  {nome:'Virada curta',     d:'Metade ritmo, metade virada', vir:1, p:{bumbo:'3.......3...3...', chimbal:'3.2.3.2.........', caixa:'....3...33......', tom1:'..........33....', tom2:'............33..', surdo:'..............33'}},
  {nome:'Virada cheia',     d:'O compasso todo pelos tambores', vir:1, p:{bumbo:'3...3...3...3...', caixa:'3233............', tom1:'....3233........', tom2:'........3233....', surdo:'............3233'}}],
 '3/4':[
  {nome:'Valsa leve',       d:'Aro nos tempos 2 e 3', p:{bumbo:'3...........', aro:'....2...2...', chimbal:'2...1...1...'}},
  {nome:'Valsa pop',        d:'Caixa no tempo 3', p:{bumbo:'3...2.......', caixa:'........3...', chimbal:'3.2.2.2.2.2.'}},
  {nome:'Refrão em 3',      d:'Com condução', p:{bumbo:'3...2.2.....', caixa:'........3...', conducao:'3.2.2.2.2.2.'}},
  {nome:'Virada em 3',      d:'Caixa, tons e surdo', vir:1, p:{bumbo:'3...3...3...', caixa:'3233........', tom1:'....3233....', surdo:'........3233'}}],
 '6/8':[
  {nome:'Balada em 6/8',    d:'Aro no pulso 4, bom para verso', p:{bumbo:'3.........1.', aro:'......2.....', chimbal:'2.1.1.2.1.1.'}},
  {nome:'6/8 com caixa',    d:'A levada mais usada em adoração', p:{bumbo:'3.......2.2.', caixa:'......3.....', chimbal:'3.2.2.3.2.2.'}},
  {nome:'Refrão em 6/8',    d:'Com condução', p:{bumbo:'3...2...2.2.', caixa:'......3.....', conducao:'3.2.2.3.2.2.'}},
  {nome:'Tambores em 6/8',  d:'Tons e surdo', p:{bumbo:'3.....3.....', surdo:'2...2.2...2.', tom1:'......2.....'}},
  {nome:'Virada em 6/8',    d:'Caixa, tons e surdo', vir:1, p:{bumbo:'3.....3.....', caixa:'3.3.........', tom1:'....3.3.....', tom2:'........3...', surdo:'..........33'}}],
 '2/4':[
  {nome:'Marcha',           d:'Hinos mais rápidos', p:{bumbo:'3...3...', caixa:'..2...22', chimbal:'2.2.2.2.'}},
  {nome:'Baião em 2/4',     d:'Levada brasileira', p:{bumbo:'3..3....', aro:'......3.', chimbal:'1.3.1.3.'}},
  {nome:'Virada em 2/4',    d:'Caixa e tambores', vir:1, p:{bumbo:'3...3...', caixa:'33......', tom1:'..33....', tom2:'....33..', surdo:'......33'}}],
 '4/8':[
  {nome:'Balada em 4/8',    d:'Aro no pulso 3, bom para verso', p:{bumbo:'3.....1.', aro:'....2...', chimbal:'2.1.2.1.'}},
  {nome:'4/8 com caixa',    d:'O básico, com a caixa no pulso 3', p:{bumbo:'3..2..2.', caixa:'....3...', chimbal:'3.2.3.2.'}},
  {nome:'Refrão em 4/8',    d:'Com condução', p:{bumbo:'3..2..2.', caixa:'....3...', conducao:'3.2.3.2.'}},
  {nome:'Virada em 4/8',    d:'Caixa, tons e surdo', vir:1, p:{bumbo:'3...3...', caixa:'33......', tom1:'..33....', tom2:'....33..', surdo:'......33'}}],
 '6/4':[
  {nome:'Balada em 6/4',    d:'Aro nos tempos 3 e 6, bom para verso', p:{bumbo:'3...........2.2.........', aro:'........2...........2...', chimbal:'2.1.1.1.2.1.2.1.1.1.2.1.'}},
  {nome:'6/4 com caixa',    d:'Caixa nos tempos 3 e 6', p:{bumbo:'3.....2.....3.2.........', caixa:'........3...........3...', chimbal:'3.2.2.2.3.2.3.2.2.2.3.2.'}},
  {nome:'Refrão em 6/4',    d:'Com condução', p:{bumbo:'3.....2.....3.2.........', caixa:'........3...........3...', conducao:'3.2.2.2.3.2.3.2.2.2.3.2.'}},
  {nome:'Virada em 6/4',    d:'Metade ritmo, metade virada', vir:1, p:{bumbo:'3...........3...3...3...', caixa:'........3...3233........', chimbal:'3.2.2.2.3.2.............', tom1:'................3233....', surdo:'....................3233'}}]
};
/* os outros compassos nascem da soma dos que já existem: 7/4 = 4/4 + 3/4, 9/8 = 6/8 + 3/8… Cada um ganha verso, caixa, refrão e virada */
(function(){
  function de(c, i){ return PRONTOS[c][i].p; }
  var A = {'4/4':[de('4/4', 0), de('4/4', 1), de('4/4', 2), de('4/4', 10)], '3/4':[0, 1, 2, 3].map(function(i){ return de('3/4', i); }), '6/4':[0, 1, 2, 3].map(function(i){ return de('6/4', i); }),
    '6/8':[de('6/8', 0), de('6/8', 1), de('6/8', 2), de('6/8', 4)], '4/8':[0, 1, 2, 3].map(function(i){ return de('4/8', i); }),
    '2/4':[{bumbo:'3.......', aro:'....2...', chimbal:'2.1.2.1.'}, {bumbo:'3.....2.', caixa:'....3...', chimbal:'3.2.3.2.'}, {bumbo:'3.....2.', caixa:'....3...', conducao:'3.2.3.2.'}, de('2/4', 2)],
    '3/8':[{bumbo:'3.....', aro:'....2.', chimbal:'2.1.1.'}, {bumbo:'3.....', caixa:'....3.', chimbal:'3.2.2.'}, {bumbo:'3.....', caixa:'....3.', conducao:'3.2.2.'}, {bumbo:'3.....', caixa:'33....', tom1:'..33..', surdo:'....33'}],
    '2/8':[{bumbo:'3...', aro:'..2.', chimbal:'2.1.'}, {bumbo:'3...', caixa:'..3.', chimbal:'3.2.'}, {bumbo:'3...', caixa:'..3.', conducao:'3.2.'}, {bumbo:'3...', caixa:'33..', surdo:'..33'}]};
  var S = {'5/4':'3/4 2/4', '7/4':'4/4 3/4', '8/4':'4/4 4/4', '9/4':'3/4 3/4 3/4', '10/4':'6/4 4/4', '11/4':'4/4 4/4 3/4', '12/4':'4/4 4/4 4/4', '2/8':'2/8', '3/8':'3/8', '5/8':'3/8 2/8', '7/8':'4/8 3/8', '8/8':'4/8 4/8', '9/8':'6/8 3/8', '10/8':'6/8 4/8',
    '11/8':'6/8 3/8 2/8', '12/8':'6/8 6/8', '2/2':'4/4', '3/2':'6/4', '4/2':'4/4 4/4'};
  Object.keys(S).forEach(function(c){
    var cs = S[c].split(' ');
    PRONTOS[c] = [['Balada em ' + c, 'Com aro, bom para verso'], [c + ' com caixa', 'O básico, com a caixa'], ['Refrão em ' + c, 'Com condução'], ['Virada em ' + c, 'Termina pelos tambores']].map(function(x, i){
      var p = {}; PECAS.forEach(function(q){ var s = cs.map(function(a, k){ return faixa(A[a][i === 3 && k < cs.length - 1 ? 1 : i][q.k], COMP[a].n); }).join(''); if(!vazia(s)) p[q.k] = s; });
      var o = {nome:x[0], d:x[1], p:p}; if(i === 3) o.vir = 1; return o; });
  });
})();
function clone(o){ return JSON.parse(JSON.stringify(o)); }
function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
function comp(c){ return COMP[c] ? c : '4/4'; }
function faixa(s, n){ s = String(s || '').replace(/[^.123]/g, '.').slice(0, n); while(s.length < n) s += '.'; return s; }
function vazia(s){ return !/[123]/.test(s || ''); }
function ritmo(d){ var o = {nome:d.nome, p:clone(d.p)}; if(d.p2) o.p2 = clone(d.p2); if(d.c) o.c = d.c; if(d.g === 2) o.g = 2; return o; }
/* compasso do ritmo r: o dele, se tiver, ou o da música. A casa (semicolcheia) dura o mesmo nos dois */
function cDe(d, r){ return r && COMP[r.c] ? r.c : d.c; }
/* g = 2: o dobro de colunas por tempo (cada casa vale metade), para contratempos mais curtos. A música continua contada em casas inteiras */
function gDe(r){ return r && r.g === 2 ? 2 : 1; }
function nDe(d, r){ return COMP[cDe(d, r)].n * gDe(r); }
function porGrao(r, g){ function f(p){ for(var k in p) p[k] = g === 2 ? p[k].split('').join('.') + (p[k] ? '.' : '') : p[k].split('').filter(function(x, i){ return i % 2 === 0; }).join(''); } if(gDe(r) === g) return; f(r.p); if(r.p2) f(r.p2); if(g === 2) r.g = 2; else delete r.g; }
/* cada bloco tem o seu ritmo: mudar um nunca muda outro, mesmo com o nome igual */
function separar(d){ var usa = {}; d.linhas.forEach(function(l){ l.blocos.forEach(function(b){ if(usa[b.r]){ d.ritmos.push(ritmo(d.ritmos[b.r])); b.r = d.ritmos.length - 1; } usa[b.r] = 1; }); }); return usa; }
function pas(r, k){ return k % 2 && r.p2 ? r.p2 : r.p; }                /* desenho do compasso k do bloco */
function limpo(p, n){ var o = {}; PECAS.forEach(function(q){ var s = faixa(p && p[q.k], n); if(!vazia(s)) o[q.k] = s; }); return o; }
/* música de exemplo: introdução, verso e refrão já ligados, com virada */
function exemplo(c){
  c = comp(c); var P = PRONTOS[c], g = P.filter(function(x){ return !x.vir; }), v = P.filter(function(x){ return x.vir; })[0];
  var esc3 = c === '4/4' ? [P[4], P[0], P[2]] : c === '2/4' ? [g[0], g[1], g[0]] : [g[0], g[1], g[2]];
  var rs = [], ix = esc3.map(function(x){ var k = rs.findIndex(function(r){ return r.nome === x.nome; }); if(k < 0){ rs.push(ritmo(x)); k = rs.length - 1; } return k; });
  var vs = P.filter(function(x){ return x.vir; }); [v, vs[1] || v, v].forEach(function(x){ rs.push(ritmo(x)); }); var k = rs.length - 3;
  var d = {v:1, c:c, kit:'poprock', amb:ambDe('igreja'), ritmos:rs, linhas:[
    {nome:'Introdução', blocos:[{r:ix[0], x:4}], rep:1, prox:1, vir:k}, {nome:'Verso', blocos:[{r:ix[1], x:8}], rep:0, prox:-1, vir:k + 1}, {nome:'Refrão', blocos:[{r:ix[2], x:8}], rep:0, prox:-1, vir:k + 2}]}; separar(d); return d;
}
/* tb = segundo da gravação em que cada compasso da parte começa (e onde o último termina). Só existe no que veio do Multitrack */
function lerTb(t){ if(!Array.isArray(t) || t.length < 2 || t.length > 400) return null; for(var i = 0; i < t.length; i++) if(!(t[i] >= 0) || t[i] > 1200 || i && t[i] <= t[i - 1]) return null; return t.map(Number); }
/* lê o que veio do banco com cuidado: o que não fizer sentido é descartado */
function ler(x){
  if(!x || !Array.isArray(x.ritmos) || !Array.isArray(x.linhas)) return null;
  var d = {v:1, c:comp(x.c), kit:KITS[x.kit] ? x.kit : 'poprock', loop:!!x.loop, amb:lerAmb(x.amb), ritmos:[], linhas:[]};
  d.ritmos = x.ritmos.map(function(r){ var n = nDe(d, r), o = {nome:String((r && r.nome) || 'Ritmo').slice(0, 30), p:limpo(r && r.p, n)}; if(r && COMP[r.c] && r.c !== d.c) o.c = r.c; if(gDe(r) === 2) o.g = 2; if(r && r.p2 && typeof r.p2 === 'object') o.p2 = limpo(r.p2, n); return o; });
  d.linhas = x.linhas.slice(0, MAX_LINHAS).map(function(l){
    var bs = ((l && l.blocos) || []).filter(function(b){ return b && d.ritmos[b.r]; }).slice(0, MAX_BLOCOS).map(function(b){ return {r:+b.r, x:Math.max(1, Math.min(MAX_X, Math.round(+b.x) || 1))}; });
    var rep = Math.max(0, Math.min(8, Math.round(+(l && l.rep)) || 0));
    var tb = lerTb(l && l.tb);
    var y = {nome:String((l && l.nome) || '').slice(0, 30), blocos:bs, rep:rep, prox:rep && l.prox >= 0 ? +l.prox : -1, vir:d.ritmos[l && l.vir] ? +l.vir : l && l.vir === undefined && d.ritmos[x.vir] ? +x.vir : -1}; if(tb) y.tb = tb; return y;
  });
  /* o repique é de uma parte só: se vier dividido (a primeira versão tinha um para a música toda), cada parte ganha a sua cópia */
  var usa = separar(d);
  d.linhas.forEach(function(l){ if(l.vir < 0) return; if(usa[l.vir]){ d.ritmos.push(ritmo(d.ritmos[l.vir])); l.vir = d.ritmos.length - 1; } usa[l.vir] = 1; delete d.ritmos[l.vir].p2; });
  return d;
}
/* o que vai para o banco: só ritmos usados, com os índices acertados */
function gravar(d){
  var usa = {}; d.linhas.forEach(function(l){ l.blocos.forEach(function(b){ usa[b.r] = 1; }); if(l.vir >= 0 && l.blocos.length) usa[l.vir] = 1; });
  var mapa = {}, rs = [], vi = {};   /* ritmos iguais ocupam um lugar só no banco; ao abrir, cada bloco volta a ter o seu */
  d.ritmos.forEach(function(r, i){ if(!usa[i]) return; var n = nDe(d, r), y = {nome:(r.nome || '').trim() || 'Ritmo', p:limpo(r.p, n)}; if(r.p2) y.p2 = limpo(r.p2, n); if(cDe(d, r) !== d.c) y.c = r.c; if(gDe(r) === 2) y.g = 2; var k = JSON.stringify(y); if(vi[k] == null){ vi[k] = rs.length; rs.push(y); } mapa[i] = vi[k]; });
  var o = {v:1, c:d.c, kit:d.kit, amb:d.amb, ritmos:rs, linhas:d.linhas.map(function(l){
    var y = {nome:(l.nome || '').trim(), blocos:l.blocos.map(function(b){ return {r:mapa[b.r], x:b.x}; }), vir:l.vir >= 0 && l.blocos.length ? mapa[l.vir] : -1};
    if(l.rep > 0 && l.blocos.length){ y.rep = l.rep; y.prox = l.prox >= 0 ? l.prox : -1; }
    if(l.tb && l.blocos.length) y.tb = l.tb;
    return y; })};
  if(d.loop) o.loop = true;
  return o;
}
function tem(x){ return !!(x && Array.isArray(x.linhas) && x.linhas.some(function(l){ return l && l.blocos && l.blocos.length; })); }
function resumo(x){ return tem(x) ? x.linhas.filter(function(l){ return l.blocos.length; }).map(function(l, i){ return l.nome || 'Parte ' + (i + 1); }).join(' · ') : ''; }
function compassosDe(l){ return l.blocos.reduce(function(a, b){ return a + b.x; }, 0); }
function plural(n){ return n + (n > 1 ? ' compassos' : ' compasso'); }
function guarda(k, v){ try{ if(v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); }catch(e){ return null; } }

/* ══ MOTOR: tudo é agendado no relógio do áudio, passo a passo, então mudar o ritmo tocando vale na hora ══ */
var M = {ctx:null, vol:null, kits:{}, rr:{}, abertoVoz:null, tocando:false, t:0, passo:0, abs:0, c:'4/4', bpm:70, ev:[], timer:0, raf:0, dono:null, kit:'poprock', pular:{}, marcas:[]};
function base(){ var s = document.querySelector('script[src*="bateria.js"]'); return s ? s.src.replace(/bateria\.js.*$/, '') : ''; }
var BASE = base();
function motor(ctx){
  if(!M.ctx){
    if(!ctx){ var C = window.AudioContext || window.webkitAudioContext; try{ ctx = new C({latencyHint:'interactive'}); }catch(e){ ctx = new C(); } }
    M.ctx = ctx; M.vol = ctx.createGain(); var v = parseFloat(guarda('usc_bateria_vol')); M.vol.gain.value = v >= 0 && v <= 1.5 ? v : 1;
    var k = ctx.createDynamicsCompressor(); k.threshold.value = -12; k.ratio.value = 3; k.attack.value = .012; k.release.value = .16;
    M.compr = k; k.connect(M.vol); M.vol.connect(ctx.destination);
    M.rev = {}; M.volta = ctx.createGain(); M.volta.gain.value = 0; M.volta.connect(M.vol);
    M.manda = {}; ['b', 'c', 'm', 'p'].forEach(function(g){ M.manda[g] = ctx.createGain(); M.manda[g].gain.value = 0; });
    canais();
  }
  if(M.ctx.state !== 'running' && M.ctx.resume) try{ M.ctx.resume(); }catch(e){}
  return M.ctx;
}
/* entrada de cada grupo: vai direto para a saída e, em paralelo, para o reverb */
function canais(){ var c = M.ctx; M.gr = {}; ['b', 'c', 'm', 'p'].forEach(function(g){ var n = M.gr[g] = c.createGain(); n.connect(M.compr); n.connect(M.manda[g]); }); }
/* resposta do ambiente feita aqui mesmo (nenhum arquivo a mais): primeiras reflexões e cauda que escurece aos poucos */
function sala(t){
  if(M.rev[t]) return M.rev[t];
  var c = M.ctx, a = AMBS[t], sr = c.sampleRate, n = Math.floor(sr * a.T * 1.15), ir = c.createBuffer(2, n, sr), en = 0, ch, i, d;
  for(ch = 0; ch < 2; ch++){
    d = ir.getChannelData(ch); var y = 0;
    for(i = 0; i < n; i++){ var s = i / sr, k = .75 * Math.exp(-s / a.T * 1.6) + .1; y += k * (Math.random() * 2 - 1 - y); d[i] = y * Math.pow(10, -3 * s / a.T) * Math.min(1, s / (a.r + .008)); }
    [1, 1.7, 2.3, 3.1, 4.2].forEach(function(m, j){ var x = Math.floor(sr * (.006 + a.r * m * .7 + ch * .0017 * (j % 2 ? 1 : -1))); if(x > 0 && x < n) d[x] += (j % 2 ? -1 : 1) * .7 / (j + 1.5); });
    for(i = 0; i < n; i++) en += d[i] * d[i];
  }
  en = Math.sqrt(2 / en); for(ch = 0; ch < 2; ch++){ d = ir.getChannelData(ch); for(i = 0; i < n; i++) d[i] *= en; }
  var v = c.createConvolver(); v.normalize = false; v.buffer = ir; var hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 170; var lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 7200;
  var ent = c.createGain(); ent.connect(hp); hp.connect(v); v.connect(lp); lp.connect(M.volta);
  return M.rev[t] = ent;
}
function ganho(v){ return Math.pow(v / 100, 1.6) * 1.2; }
function aplicarAmb(a){
  if(!M.ctx) return; var t = M.ctx.currentTime, seco = !AMBS[a.t].T;
  M.volta.gain.setTargetAtTime(seco ? 0 : ganho(a.g), t, .03);
  ['b', 'c', 'm', 'p'].forEach(function(g){ M.manda[g].gain.setTargetAtTime(seco ? 0 : ganho(a[g]), t, .03); });
  if(!seco && M.ambT !== a.t){ var novo = sala(a.t), velho = M.ambT && M.rev[M.ambT]; ['b', 'c', 'm', 'p'].forEach(function(g){ if(velho) try{ M.manda[g].disconnect(velho); }catch(e){} M.manda[g].connect(novo); }); M.ambT = a.t; }
}
/* o MP3 pode começar com um silêncio que muda de navegador para navegador: acha onde o toque começa */
function inicio(b){ var d = b.getChannelData(0), e = b.numberOfChannels > 1 ? b.getChannelData(1) : d, m = 0, i, n = Math.min(d.length, b.sampleRate * .3); for(i = 0; i < n; i++) m = Math.max(m, Math.abs(d[i]), Math.abs(e[i])); for(i = 0; i < n; i++) if(Math.abs(d[i]) > m * .04 || Math.abs(e[i]) > m * .04) break; return Math.max(0, i / b.sampleRate - .001); }
function carregar(kit){
  if(!KITS[kit]) kit = 'poprock';
  if(!M.kits[kit]){
    var ctx = motor();
    var pr = fetch(BASE + 'bateria/' + kit + '.json?v=' + SONS_VERSAO).then(function(r){ if(!r.ok) throw new Error('sons ' + r.status); return r.json(); }).then(function(j){
      var o = {};
      return Promise.all(Object.keys(j).map(function(k){
        var s = atob(j[k]), u = new Uint8Array(s.length); for(var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
        return new Promise(function(ok, no){ var q = ctx.decodeAudioData(u.buffer, ok, no); if(q && q.then) q.then(ok, no); }).then(function(b){
          var m = /^(\w+)_([gnf])\d+$/.exec(k); if(!m) return; var p = o[m[1]] || (o[m[1]] = {}); (p[m[2]] || (p[m[2]] = [])).push({b:b, i:inicio(b)}); });
      })).then(function(){ pr.sons = o; return o; });
    });
    M.kits[kit] = pr; pr.catch(function(){ delete M.kits[kit]; });
  }
  return M.kits[kit];
}
/* força 1..3. Alterna gravações e varia um pouquinho o volume, para não soar como máquina */
function toque(peca, f, t){
  var k = M.kits[M.kit], s = k && k.sons && k.sons[peca]; if(!s || !M.ctx) return;
  var cam = f >= 3 ? 'f' : f <= 1 ? 'g' : 'n', ls = s[cam] || s.n || s.f; if(!ls) return;
  var g = !s[cam] && cam === 'g' ? .32 : 1, r = M.rr[peca] = ((M.rr[peca] || 0) + 1) % ls.length, x = ls[r], ctx = M.ctx;
  t = Math.max(t || 0, ctx.currentTime);
  var src = ctx.createBufferSource(), v = ctx.createGain(); src.buffer = x.b; v.gain.value = g * (.94 + Math.random() * .1);
  src.connect(v); v.connect(M.gr[GRUPO[peca]]); src.start(t, x.i);
  if(peca === 'chimbal' || peca === 'aberto'){ if(M.abertoVoz){ M.abertoVoz.gain.setTargetAtTime(0, t, .018); } M.abertoVoz = peca === 'aberto' ? v : null; }
}
function bipe(t, forte){ var c = M.ctx, o = c.createOscillator(), g = c.createGain(); o.frequency.value = forte ? 1500 : 1050; g.gain.setValueAtTime(.16, t); g.gain.exponentialRampToValueAtTime(.001, t + .05); o.connect(g); g.connect(M.vol); o.start(t); o.stop(t + .06); }
function durPasso(){ return M.bar && M.bar.dp || 60 / M.bpm / COMP[M.cm].b; }   /* M.cm = compasso da música (o do BPM); M.c = o do compasso que está tocando */
function agora(){ return M.ctx.currentTime - (M.ctx.outputLatency || M.ctx.baseLatency || 0); }
/* dono: {compasso(): {p, m} ou null para acabar, quadro(ev), fim()} */
function agendar(){
  if(!M.tocando) return;
  var ctx = M.ctx, lim = ctx.currentTime + (document.hidden ? 2.5 : .12), n = 0;
  if(M.t < ctx.currentTime - .3 && !M.dono.fixo) M.t = ctx.currentTime + .05;            /* o aparelho travou: segue daqui, sem despejar os toques atrasados */
  while(M.tocando && M.t < lim && n++ < 200){
    if(M.passo === 0){ M.bar = M.dono.compasso(); if(!M.bar){ var quem = M.dono, falta = Math.max(0, M.t - ctx.currentTime); parar(true); setTimeout(function(){ if(quem.fim) quem.fim(); }, falta * 1000); return; } M.c = COMP[M.bar.c] ? M.bar.c : M.cm; }
    var p = typeof M.bar.p === 'function' ? M.bar.p() : M.bar.p, g = typeof M.bar.g === 'function' ? M.bar.g() : M.bar.g || 1, bateu = casa(0), dp = durPasso();
    function casa(m){ var o = [], t = M.t + m * durPasso() / 2; PECAS.forEach(function(q){
      var f = +((p[q.k] || '').charAt(M.passo * g + m)) || 0, chave = q.k + (M.abs * g + m);
      if(!m && M.passo === 0 && M.bar.ataque && (q.k === 'ataque' || q.k === 'bumbo')) f = 3;
      if(!f) return; o.push(q.k); if(M.pular[chave]){ delete M.pular[chave]; return; } if(!M.dono.fixo || t > ctx.currentTime - .03) toque(q.k, f, t);
    }); return o; }
    if(M.bar.clique && M.passo % COMP[M.c].b === 0) bipe(M.t, M.passo === 0);
    var e = {t:M.t, passo:M.passo, abs:M.abs, c:M.c, pecas:bateu, m:M.bar.m || {}}; M.ev.push(e); M.marcas.push(e); if(M.marcas.length > 40) M.marcas.shift();
    if(g === 2) M.ev.push({t:M.t + dp / 2, passo:M.passo, meio:true, c:M.c, pecas:casa(1), m:e.m});
    M.t += dp; M.abs++; M.passo = (M.passo + 1) % COMP[M.c].n;
  }
}
function quadro(){ if(!M.tocando && !M.ev.length) return; var a = agora(); while(M.ev.length && M.ev[0].t <= a){ var e = M.ev.shift(); acender(e.pecas); if(M.dono && M.dono.quadro && (!e.meio || M.dono.meios)) M.dono.quadro(e); } M.raf = requestAnimationFrame(quadro); }
function tocar(dono, c, bpm, kit){
  if(!dono.fixo) jtSolta(); parar(); motor(); M.dono = dono; M.c = M.cm = comp(c); M.bpm = bpm; M.kit = KITS[kit] ? kit : 'poprock';
  var vez = M.vez = (M.vez || 0) + 1; M.esperando = true;
  return Promise.all([carregar(M.kit), M.ctx.state === 'running' ? 0 : M.ctx.resume()]).then(function(){
    if(vez !== M.vez) return false;
    M.esperando = false; M.tocando = true; M.passo = 0; M.abs = 0; M.ev = []; M.marcas = []; M.pular = {}; M.t = M.ctx.currentTime + .1; M.bar = null; if(dono.comeca) M.t = dono.comeca(M.t);
    agendar(); M.timer = setInterval(agendar, 30); M.raf = requestAnimationFrame(quadro); return true;
  }, function(e){ if(vez === M.vez) M.esperando = false; throw e; });
}
function parar(manso){ M.vez = (M.vez || 0) + 1; M.tocando = false; M.esperando = false; clearInterval(M.timer); if(!manso){ cancelAnimationFrame(M.raf); M.ev = []; if(M.ctx) cortar(); } }
/* corta o que já estava agendado; a cauda do reverb termina sozinha */
function cortar(){ var gs = M.gr; Object.keys(gs).forEach(function(g){ gs[g].gain.setTargetAtTime(0, M.ctx.currentTime, .04); }); setTimeout(function(){ Object.keys(gs).forEach(function(g){ gs[g].disconnect(); }); }, 400); canais(); M.abertoVoz = null; }

/* ══ DESENHO DA BATERIA (vista do banco do baterista). Só SVG: 4 KB, nenhuma imagem ══ */
/* símbolo do Um Só Corpo (seis pessoas em volta da cruz), pintado na pele do bumbo */
function simbolo(cx, cy, e){ var s = ''; for(var i = 0; i < 6; i++) s += '<g transform="rotate(' + (30 + i * 60) + ')"><circle cy="-50" r="6.8"/><path transform="translate(0 -35)" d="M-12.5 5.5C-12.5 -5.5 -5.6 -7.5 0 -7.5C5.6 -7.5 12.5 -5.5 12.5 5.5Q0 2.5 -12.5 5.5Z"/></g>'; return '<g class="bt-sim" transform="translate(' + cx + ' ' + cy + ') scale(' + e + ')">' + s + '<path class="bt-cz" d="M1 -25Q-.6 0 -1 28M-14.500 -9Q0 -10.500 15 -10"/></g>'; }
function kitSvg(){
  function num(p, x, y){ return '<circle class="bt-nd" cx="' + x + '" cy="' + y + '" r="13"/><text class="bt-nt" x="' + x + '" y="' + (y + 5) + '">' + PK[p].t + '</text>'; }
  function g(p, x, y, miolo, tipo, nx, ny){ return '<g class="bt-p ' + tipo + '" data-p="' + p + '" role="button" tabindex="0" aria-label="' + PK[p].t + ', ' + PK[p].n + '"><title>' + PK[p].t + ' ' + PK[p].n + '</title><g class="bt-mv">' + miolo + '</g>' + num(p, nx || x, ny || y) + '</g>'; }
  function tambor(cx, cy, rx, ry, h){ var f = ''; [-.72, -.25, .25, .72].forEach(function(k){ var x = cx + rx * k, y = cy + ry * Math.sqrt(1 - k * k); f += '<path class="bt-fe" d="M' + x + ' ' + (y + 3) + 'v' + (h - 6) + '"/>'; });
    return '<path class="bt-cs" d="M' + (cx - rx) + ' ' + cy + 'v' + h + 'a' + rx + ' ' + ry + ' 0 0 0 ' + 2 * rx + ' 0v' + -h + 'z"/>' + f + '<path class="bt-ar" d="M' + (cx - rx) + ' ' + (cy + h) + 'a' + rx + ' ' + ry + ' 0 0 0 ' + 2 * rx + ' 0"/><ellipse class="bt-pl" cx="' + cx + '" cy="' + cy + '" rx="' + rx + '" ry="' + ry + '"/>'; }
  function prato(cx, cy, rx, ry, r){ return '<g transform="rotate(' + r + ' ' + cx + ' ' + cy + ')"><ellipse class="bt-pr" cx="' + cx + '" cy="' + cy + '" rx="' + rx + '" ry="' + ry + '"/><ellipse class="bt-sv" cx="' + cx + '" cy="' + cy + '" rx="' + rx * .7 + '" ry="' + ry * .66 + '"/><ellipse class="bt-cu" cx="' + cx + '" cy="' + (cy - 2) + '" rx="' + rx * .2 + '" ry="' + ry * .36 + '"/></g>'; }
  return '<svg class="bt-kit" viewBox="0 0 480 296" role="group" aria-label="Bateria: toque nas peças">' +
    '<path class="bt-luz" d="M240 -20L60 296H-20V210zM240 -20L150 296H100zM240 -20L262 296H212zM240 -20L372 296H322zM240 -20L500 230V296H430z"/><ellipse class="bt-ch" cx="240" cy="284" rx="226" ry="12"/>' +
    '<path class="bt-es" d="M130 44L146 284M146 262l-22 24M146 262l20 24M388 58L356 284M356 260l-20 26M356 260l22 26M56 92V284M56 262l-20 24M56 262l20 24M118 226V268M118 266l-26 20M118 266l26 20M222 136l8-18M262 136l-6-18M344 256v32M432 256v32"/>' +
    g('ataque', 130, 42, prato(130, 42, 64, 14, -7), 'pr') +
    g('conducao', 388, 58, prato(388, 58, 74, 16, 6), 'pr') +
    g('bumbo', 240, 212, '<circle class="bt-cs" cx="240" cy="212" r="74"/><circle class="bt-pl" cx="240" cy="212" r="64"/>' + simbolo(240, 206, .84), 'tb', 240, 270) +
    g('tom1', 188, 84, tambor(188, 84, 42, 14, 36), 'tb') +
    g('tom2', 288, 86, tambor(288, 86, 46, 15, 38), 'tb') +
    g('surdo', 390, 172, tambor(390, 172, 58, 19, 80), 'tb') +
    g('caixa', 118, 186, tambor(118, 186, 52, 17, 34), 'tb') +
    g('chimbal', 56, 136, '<ellipse class="bt-pr" cx="56" cy="140" rx="48" ry="10"/>' + prato(56, 134, 48, 10, 0), 'pr') +
    '<g class="bt-p pq" data-p="aberto" role="button" tabindex="0" aria-label="5, Chimbal aberto"><title>5 Chimbal aberto</title><circle class="bt-zn" cx="50" cy="94" r="27"/><path class="bt-dica" d="M56 110v12"/>' + num('aberto', 56, 98) + '</g>' +
    '<g class="bt-p pq" data-p="aro" role="button" tabindex="0" aria-label="3, Aro da caixa"><title>3 Aro da caixa</title><circle class="bt-zn" cx="54" cy="214" r="27"/><path class="bt-dica" d="M50 208L104 184"/>' + num('aro', 52, 210) + '</g></svg>';
}
function acender(pecas){
  if(!pecas.length) return;
  document.querySelectorAll('.bt:not([hidden]) .bt-kit').forEach(function(s){ pecas.forEach(function(k){
    var g = s.querySelector('[data-p="' + k + '"]'); if(!g) return;
    g.classList.add('on'); clearTimeout(g._t); g._t = setTimeout(function(){ g.classList.remove('on'); }, 110);
    if(k === 'aberto') g = s.querySelector('[data-p="chimbal"]');
    var mv = g.querySelector('.bt-mv'); if(mv && mv.animate && !REDUZ.matches) mv.animate(g.classList.contains('pr') ? [{transform:'rotate(0)'}, {transform:'rotate(3.5deg)'}, {transform:'rotate(-2deg)'}, {transform:'rotate(0)'}] : [{transform:'scale(.965)'}, {transform:'scale(1)'}], {duration:g.classList.contains('pr') ? 260 : 120});
  }); });
}
var REDUZ = window.matchMedia('(prefers-reduced-motion: reduce)');
/* desenho pequeno do ritmo, para reconhecer o bloco sem abrir */
function mini(r, c){
  var g = gDe(r), n1 = COMP[c].n * g, n = r.p2 ? n1 * 2 : n1, tx = function(k){ return faixa(r.p[k], n1) + (r.p2 ? faixa(r.p2[k], n1) : ''); }, us = PECAS.filter(function(q){ return !vazia(tx(q.k)); }), h = Math.max(us.length, 3), o = '';
  us.forEach(function(q, y){ tx(q.k).split('').forEach(function(f, x){ if(+f) o += '<rect x="' + (x * 6 + .7) + '" y="' + (y * 6 + 3 - +f * .75 - .4) + '" width="4.6" height="' + (+f * 1.5 + .8) + '" rx="1"/>'; }); });
  for(var bt = COMP[c].b * g * (composto(c) ? 3 : 1), b = bt; b < n; b += bt) o += '<path d="M' + (b * 6) + ' 0V' + h * 6 + '"/>';
  return '<svg class="bt-mini" viewBox="0 0 ' + n * 6 + ' ' + h * 6 + '" preserveAspectRatio="none" aria-hidden="true">' + o + '</svg>';
}

/* ══ REVERBE: tipo, quantidade e, se quiser, quanto de cada peça. O mesmo painel serve à lista de partes, à edição do ritmo e ao tocador ══ */
function ambHtml(a, pecas){
  function fd(g, nome){ return '<label class="bt-fd" data-g="' + g + '"><b>' + nome + '</b><input type="range" min="0" max="100" value="' + a[g] + '" data-amb-g="' + g + '" aria-label="Reverbe, ' + nome + '"><output>' + a[g] + '%</output></label>'; }
  return '<div class="bt-amb"><h3>Reverbe</h3><div class="bt-seg" role="group" aria-label="Tipo de reverbe">' + Object.keys(AMBS).map(function(k){ return '<button type="button" data-amb="' + k + '" aria-pressed="' + (a.t === k) + '">' + AMBS[k].n + '</button>'; }).join('') + '</div>' +
    fd('g', 'Quantidade') + (pecas ? GRUPOS.slice(1).map(function(g){ return fd(g[0], g[1]); }).join('') : '') + '<button type="button" class="bt-lk" data-amb="pecas" aria-expanded="' + !!pecas + '">' + (pecas ? 'Esconder ajuste por peça' : 'Ajustar por peça') + '</button></div>';
}
function ambBotao(a, aberto){ return '<button type="button" class="bt-ambb" data-amb="abrir" aria-expanded="' + !!aberto + '"><span>Reverbe</span><b>' + AMBS[a.t].n + '</b></button>'; }
/* pega: {a(): ajuste atual, mudou(), pintar(), abrir(), pecas()} */
function ambLigar(el, pega){
  function amostra(g){ if(M.tocando) return; var ps = {g:['caixa'], b:['bumbo'], c:['caixa'], m:['tom1'], p:['ataque']}[g]; toque(ps[0], 2, 0); acender(ps); }
  el.addEventListener('input', function(ev){ var g = ev.target.dataset.ambG; if(!g) return; var a = pega.a(), v = +ev.target.value;
    if(!AMBS[a.t].T && v){ var n = ambDe('sala'); for(var k in n) a[k] = n[k]; el.querySelectorAll('.bt-amb [data-amb]').forEach(function(x){ if(AMBS[x.dataset.amb]) x.setAttribute('aria-pressed', x.dataset.amb === 'sala'); }); el.querySelectorAll('[data-amb-g]').forEach(function(x){ if(x !== ev.target){ x.value = a[x.dataset.ambG]; x.nextElementSibling.textContent = x.value + '%'; } }); }
    a[g] = v; ev.target.nextElementSibling.textContent = v + '%'; var bb = el.querySelector('.bt-ambb b'); if(bb) bb.textContent = AMBS[a.t].n; motor(); aplicarAmb(a); pega.mudou(); });
  el.addEventListener('change', function(ev){ var g = ev.target.dataset.ambG; if(g) amostra(g); });
  el.addEventListener('click', function(ev){ var x = ev.target.closest('[data-amb]'); if(!x) return; var k = x.dataset.amb;
    if(k === 'abrir'){ pega.abrir(); return; } if(k === 'pecas'){ pega.pecas(); return; }
    /* trocar o tipo mantém as quantidades; só saindo do Seco (ou indo para ele) elas voltam ao padrão */
    var a = pega.a(); if(AMBS[a.t].T && AMBS[k].T) a.t = k; else { var n = ambDe(k); for(var g in n) a[g] = n[g]; } motor(); aplicarAmb(a); pega.mudou(); pega.pintar(); amostra('c'); });
}
/* ajuste feito no aparelho do músico: vale para aquela bateria; se o líder mudar a bateria, volta ao dele */
function ambLocal(chave, v){
  var o = {}; try{ o = JSON.parse(guarda('usc_bateria_amb') || '{}') || {}; }catch(e){}
  if(v === undefined) return o[chave] ? lerAmb(o[chave]) : null;
  delete o[chave]; if(v) o[chave] = v; var ks = Object.keys(o); while(ks.length > 20) delete o[ks.shift()]; guarda('usc_bateria_amb', JSON.stringify(o));
}

/* ══ EDITOR (gerenciador) ══ */
var E = null;
function caixa(id, rotulo){
  estilo(); var el = document.getElementById(id);
  if(!el){ el = document.createElement('div'); el.id = id; el.className = 'bt'; el.hidden = true; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', rotulo); document.body.appendChild(el); }
  return el;
}
function ic(n){ return '<i class="fa-solid fa-' + n + '" aria-hidden="true"></i>'; }
function sons(){ return '<p class="bt-cred">Sons: DRSKit, da equipe DrumGizmo (CC BY 4.0, mixado para o app), e Virtuosity Drums, da Versilian Studios (CC0).</p>'; }
function abrirEditor(o){
  pararTudo();
  var d = ler(o.dados), ex = !tem(d); if(ex) d = exemplo(o.compasso);
  E = {o:o, d:d, bpm:bpmOk(o.bpm) || 70, r:d.linhas[0] && d.linhas[0].blocos[0] ? d.linhas[0].blocos[0].r : 0, forca:2, peca:'chimbal', vista:'partes', desf:[], modo:'', msg:ex ? 'Este é um exemplo pronto. Toque num bloco para mudar o ritmo, ou apague tudo e comece do zero.' : (o.aviso || '')};
  /* E.mudou = há algo que ainda não foi aplicado: o botão do alto acompanha */
  var mud = false; Object.defineProperty(E, 'mudou', {get:function(){ return mud; }, set:function(v){ mud = v; var b = q('[data-a="aplicar"]'); if(b) b.textContent = v || !E.aplicou ? 'Aplicar' : 'Aplicado'; }});
  var el = caixa('btEditor', 'Bateria Automática');
  el.innerHTML = '<div class="bt-cx"><header class="bt-cab"><button type="button" class="bt-ib" data-a="voltar" aria-label="Voltar">' + ic('arrow-left') + '</button><div class="bt-tit"><h2>Bateria Automática</h2><span>' + esc(o.nota || o.nome || 'Música') + '</span></div><button type="button" class="bt-sec" data-a="cancelar">Sair</button><button type="button" class="bt-pri" data-a="aplicar">Aplicar</button></header>' +
    '<p class="bt-msg" role="status"></p><div class="bt-meio"><section class="bt-partes" aria-label="Partes da música"></section><section class="bt-ed" aria-label="Editor de ritmo"></section></div><div class="bt-fim"><button type="button" class="bt-pri" data-a="salvar">' + (o.aoFim ? 'Salvar e voltar' : 'Salvar para publicar') + '</button><p>' + (o.aoFim || 'Guarda a bateria e volta para as músicas. Lá, toque em Publicar para a equipe receber.') + '</p></div></div><div class="bt-folha" hidden></div><div class="bt-folha bt-sair" role="alertdialog" aria-label="Sair sem salvar?" hidden><div class="bt-fx"><h3>Sair sem salvar?</h3><p class="bt-fxt">As mudanças que você ainda não aplicou nesta bateria serão perdidas.</p><button type="button" class="bt-pri bt-fxg" data-a="sairFica">Continuar editando</button><button type="button" class="bt-sec bt-fxg" data-a="salvar">Salvar e sair</button><button type="button" class="bt-lk" data-a="sairSem">Sair e perder as mudanças</button></div></div><div class="bt-pop" role="group" aria-label="Preencher a linha" hidden></div>';
  el.hidden = false; document.body.classList.add('bt-aberta');
  if(!el._ok){ el._ok = 1; ligarSegura(el); el.addEventListener('click', edClique); el.addEventListener('change', edMuda); el.addEventListener('input', edDigita); el.addEventListener('pointerdown', edPeca); el.addEventListener('keydown', kitTecla); ambLigar(el, {a:function(){ return E.d.amb; }, mudou:function(){ E.mudou = true; }, pintar:edAmb, abrir:function(){ E.amb = !E.amb; pintarPartes(); }, pecas:function(){ E.ambP = !E.ambP; edAmb(); }}); }
  var ini = d.linhas[o.parte]; if(o.repique && ini && ini.vir >= 0){ abrirRitmo(ini.vir); } else if(ini && ini.blocos[0]){ E.bl = [o.parte, 0]; abrirRitmo(ini.blocos[0].r); } else pintar(); motor(o.ctx); aplicarAmb(d.amb); carregar(d.kit).catch(function(){ aviso('Não consegui baixar os sons da bateria. Confira a internet.', true); });
}
function bpmOk(v){ v = parseInt(v, 10); return v >= 30 && v <= 250 ? v : 0; }
function q(s){ return document.querySelector('#btEditor ' + s); }
function aviso(t, erro){ var m = q('.bt-msg'); if(!m) return; m.textContent = t || ''; m.classList.toggle('erro', !!erro); }
function pintar(){ var el = document.getElementById('btEditor'); el.dataset.v = E.vista; aviso(E.msg); pintarPartes(); pintarEd(); }
function usos(r){ var n = 0; E.d.linhas.forEach(function(l){ l.blocos.forEach(function(b){ if(b.r === r) n++; }); }); return n + (donoRepique(r) >= 0 ? 1 : 0); }
/* parte dona do repique r (cada repique é de uma parte só), ou -1 */
function donoRepique(r){ return E.d.linhas.findIndex(function(l){ return l.vir >= 0 && l.vir === r; }); }
function nomeParte(i){ return E.d.linhas[i].nome || 'Parte ' + (i + 1); }
function repiquePara(li){ var l = E.d.linhas[li]; return 'epique para ' + (l.rep && E.d.linhas[l.prox] && l.prox !== li ? nomeParte(l.prox) : 'a próxima parte'); }
function viradaPadrao(){ E.d.ritmos.push(ritmo(PRONTOS[E.d.c].filter(function(x){ return x.vir; })[0])); return E.d.ritmos.length - 1; }
function edAmb(){ pintarPartes(); var x = q('.bt-ambed'); if(x) x.innerHTML = ambHtml(E.d.amb, E.ambP); }
function caminho(l){ if(!l.blocos.length) return 'Vazia'; var a = plural(compassosDe(l)), y = E.d.linhas[l.prox]; if(!l.rep) return a + ', até trocar'; return a + (l.rep > 1 ? ', ' + l.rep + ' vezes' : '') + (y ? y === l ? ', de novo' : l.prox === E.d.linhas.indexOf(l) + 1 ? '' : ', vai para ' + (y.nome || 'Parte ' + (l.prox + 1)) : E.d.loop ? ', volta ao início' : ', fim'); }
function pintarPartes(){
  var d = E.d, h = '<div class="bt-conf"><label><span>Compasso<i> da música</i></span><select data-m="comp">' + optComp(d.c) + '</select></label><label>BPM<input type="number" inputmode="numeric" min="30" max="250" data-m="bpm" value="' + E.bpm + '"></label><label>Som<select data-m="kit">' + Object.keys(KITS).map(function(k){ return '<option value="' + k + '"' + (k === d.kit ? ' selected' : '') + '>' + KITS[k] + '</option>'; }).join('') + '</select></label>' + ambBotao(d.amb, E.amb) + '</div>' + (E.amb ? ambHtml(d.amb, E.ambP) : '') +
    '<button type="button" class="bt-sec bt-fxb" data-a="daFaixa">Criar a partir do Multitrack</button>' + (jtTem(d) && (E.blob || E.o.faixa) ? jtPainel(d) : '');
  /* cada parte é uma faixa: a linha dourada liga uma parte à próxima, os ritmos são cartões com a quantidade de vezes embaixo e o repique fecha a fila em azul.
     Os ajustes da parte ficam guardados num painel (E.ab: 'p2' = parte 2) */
  d.linhas.forEach(function(l, li){
    var toca = E.modo === 'parte' && E.lt === li, cheia = l.blocos.length, ab = E.ab === 'p' + li, segue = cheia && l.rep && l.prox === li + 1;
    h += '<article class="bt-parte' + (segue ? ' liga' : '') + '" data-l="' + li + '"><div class="bt-pc"><button type="button" class="bt-no' + (toca ? ' on' : '') + '" data-a="ouvirParte" aria-label="' + (toca ? 'Parar' : 'Ouvir a parte') + '"' + (cheia ? '' : ' disabled') + '>' + ic(toca ? 'stop' : 'play') + '</button>' +
      '<div class="bt-pn"><input type="text" maxlength="30" list="btNomes" data-m="nome" value="' + esc(l.nome) + '" placeholder="Nome (ex.: Refrão)" aria-label="Nome da parte ' + (li + 1) + '"><button type="button" class="bt-seq" data-a="abreParte" tabindex="-1">' + esc(caminho(l)) + '</button></div>' +
      (cheia && cheia < MAX_BLOCOS ? '<button type="button" class="bt-ib" data-a="novoBloco" aria-label="Adicionar ritmo">' + ic('plus') + '</button>' : '') +
      '<button type="button" class="bt-ib bt-abre" data-a="abreParte" aria-expanded="' + ab + '" aria-label="Ajustes da parte"></button></div><div class="bt-blocos">';
    l.blocos.forEach(function(b, bi){ var r = d.ritmos[b.r];
      h += '<div class="bt-bl' + (b.r === E.r ? ' sel' : '') + '" data-b="' + bi + '"><button type="button" class="bt-ab" data-a="editar" aria-label="Editar o ritmo ' + esc(r.nome) + '">' + mini(r, cDe(d, r)) + '<b>' + esc(r.nome) + '</b></button><div class="bt-xs" role="group" aria-label="Quantas vezes toca"><button type="button" data-a="menos" aria-label="Menos uma vez"' + (b.x > 1 ? '' : ' disabled') + '>' + ic('minus') + '</button><b aria-label="' + plural(b.x) + '">' + b.x + '×</b><button type="button" data-a="mais" aria-label="Mais uma vez"' + (b.x < MAX_X ? '' : ' disabled') + '>' + ic('plus') + '</button></div></div>'; });
    if(!cheia) h += '<button type="button" class="bt-novo" data-a="novoBloco">' + ic('plus') + ' Escolher um ritmo</button>';
    else h += l.vir >= 0 ? '<button type="button" class="bt-rq' + (l.vir === E.r ? ' sel' : '') + '" data-a="editarVirada" aria-label="Editar o r' + esc(repiquePara(li)) + '">' + mini(d.ritmos[l.vir], cDe(d, d.ritmos[l.vir])) + '<b>Repique</b></button>' : '<button type="button" class="bt-rq vazio" data-a="escolherVirada" aria-label="Escolher o r' + esc(repiquePara(li)) + '">' + ic('plus') + '<b>Repique</b></button>';
    h += '</div>';
    if(ab){
      h += '<div class="bt-pa">';
      if(cheia){
        h += '<div class="bt-regra"><label>Repetir<select data-m="rep"><option value="0">Até trocar</option>'; for(var k = 1; k <= 8; k++) h += '<option value="' + k + '"' + (l.rep === k ? ' selected' : '') + '>' + k + (k > 1 ? ' vezes' : ' vez') + '</option>'; h += '</select></label>';
        if(l.rep) h += '<label>Depois vai para<select data-m="prox">' + d.linhas.map(function(y, i){ return y.blocos.length ? '<option value="' + i + '"' + (l.prox === i ? ' selected' : '') + '>' + esc(y.nome || 'Parte ' + (i + 1)) + (i === li ? ' (de novo)' : '') + '</option>' : ''; }).join('') + '<option value="-1"' + (l.prox < 0 ? ' selected' : '') + '>' + (d.loop ? 'Fim (volta ao início)' : 'Fim') + '</option></select></label>';
        h += '</div><div class="bt-vir"><div><b>R' + esc(repiquePara(li)) + '</b><span>' + (l.vir >= 0 ? esc(d.ritmos[l.vir].nome) : 'Sem repique: troca direto') + '</span></div><button type="button" class="bt-sec" data-a="escolherVirada">' + (l.vir >= 0 ? 'Trocar' : 'Escolher') + '</button></div>';
      }
      h += (li || d.linhas.length > 1 ? '<div class="bt-pb">' + (li ? '<button type="button" class="bt-sec" data-a="subir">' + ic('arrow-up') + ' Mover para cima</button>' : '') + (d.linhas.length > 1 ? '<button type="button" class="bt-sec" data-a="apagarParte">' + ic('trash-can') + ' Apagar parte</button>' : '') + '</div>' : '') + '</div>';
    }
    h += '</article>';
  });
  if(d.linhas.length < MAX_LINHAS) h += '<button type="button" class="bt-novo larga" data-a="novaParte">' + ic('plus') + ' Adicionar parte</button>';
  h += '<label class="bt-chk"><input type="checkbox" data-m="loop"' + (d.loop ? ' checked' : '') + '> Quando chegar ao fim, voltar ao início</label><button type="button" class="bt-lk" data-a="zerar">Apagar tudo e começar do zero</button>' + sons() +
    '<datalist id="btNomes">' + ['Introdução', 'Verso', 'Pré-refrão', 'Refrão', 'Ponte', 'Ministração', 'Solo', 'Final'].map(function(n){ return '<option value="' + n + '">'; }).join('') + '</datalist>';
  q('.bt-partes').innerHTML = h;
}
function cE(){ return cDe(E.d, E.d.ritmos[E.r]); }   /* compasso do ritmo aberto */
function gE(){ return gDe(E.d.ritmos[E.r]); }          /* 2 = o dobro de colunas */
function bE(){ return COMP[cE()].b * gE(); }             /* colunas por tempo na grade aberta */
function nE(){ return COMP[cE()].n * gE(); }
function tempoRot(i){ var b = bE(); if(i % b === 0) return String(i / b + 1); return b >= 4 && i % (b / 2) === 0 ? 'e' : ''; }
function passosVis(){ var n = nE(), o = []; for(var i = 0; i < n; i++) o.push(i); return o; }
/* o repique dura um compasso só: não tem repetição */
/* a grade vem primeiro e ocupa a tela; no celular o desenho da bateria só aparece ao gravar, e velocidade e atalhos ficam embaixo */
var CURTO = {bumbo:'Bumbo', caixa:'Caixa', aro:'Aro', chimbal:'Chimbal', aberto:'Aberto', conducao:'Condução', ataque:'Ataque', tom1:'Tom 1', tom2:'Tom 2', surdo:'Surdo'};
function pintarEd(){
  var ed = q('.bt-ed'), r = E.d.ritmos[E.r]; if(!r){ ed.innerHTML = '<p class="bt-vz">Toque em um bloco para editar o ritmo dele.</p>'; return; }
  var ps = passosVis(), n = nE(), bs = bE(), b0 = COMP[cE()].b, y0 = ed.querySelector('.bt-rolo') ? ed.querySelector('.bt-rolo').scrollLeft : 0, toca = E.modo === 'ritmo';
  var h = '<div class="bt-enome"><input type="text" maxlength="30" data-m="ritmoNome" value="' + esc(r.nome) + '" aria-label="Nome do ritmo">' + (repiqueAberto() ? '' : '<div class="bt-seg bt-oito" role="group" aria-label="Tamanho do ritmo"><button type="button" data-a="tam" data-v="1" aria-pressed="' + !r.p2 + '">' + COMP[cE()].t + '</button><button type="button" data-a="tam" data-v="2" aria-pressed="' + !!r.p2 + '">' + COMP[cE()].t * 2 + ' tempos</button></div>') + '<button type="button" class="bt-ib" data-a="desfazer" aria-label="Desfazer"' + (E.desf.length ? '' : ' disabled') + '>' + ic('rotate-left') + '</button></div>' +
    '<div class="bt-palco' + (E.grava ? ' grava' : '') + '">' + kitSvg() + '</div>' +
    '<div class="bt-fer"><div class="bt-seg bt-forca" role="group" aria-label="Força do toque">' + [[1, 'Fraco'], [2, 'Normal'], [3, 'Forte']].map(function(f){ return '<button type="button" data-a="forca" data-f="' + f[0] + '" aria-pressed="' + (E.forca === f[0]) + '"><i class="bt-f f' + f[0] + '"></i>' + f[1] + '</button>'; }).join('') + '</div></div><div class="bt-fer bt-col"><span id="btColR">Colunas por tempo</span><div class="bt-seg" role="group" aria-labelledby="btColR">' + [1, 2].map(function(g){ return '<button type="button" data-a="grao" data-v="' + g + '" aria-pressed="' + (gE() === g) + '">' + b0 * g + '</button>'; }).join('') + '</div><button type="button" class="bt-sec bt-det" data-a="ampliar" aria-pressed="' + !!E.zoom + '">Ampliar</button></div>' +
    '<div class="bt-rolo"><div class="bt-grade' + (E.zoom ? ' zoom' : '') + (gE() === 2 ? ' fina' : '') + (r.p2 ? ' dupla' : '') + '" style="--n:' + ps.length + '"><div class="bt-lin bt-reg"><span class="bt-leg">' + (r.p2 ? '<i>1ª</i><i>2ª</i>' : '') + '</span>' + ps.filter(function(i){ return i % 2 === 0; }).map(function(i){ return '<span class="' + (i % bs ? '' : 't') + '" data-i="' + i + '">' + tempoRot(i) + '</span>'; }).join('') + '</div>';
  PECAS.forEach(function(pc){
    function meia(i, v){ var x = +faixa((v ? r.p2 : r.p)[pc.k], n).charAt(i) || 0; return '<button type="button" class="bt-c' + (v ? ' seg' : '') + '" data-a="cel" data-i="' + i + '" data-v="' + v + '" aria-label="' + pc.n + ', ' + (r.p2 ? (v ? '2ª' : '1ª') + ' passada, ' : '') + 'tempo ' + (Math.floor(i / bs) + 1) + ', parte ' + (i % bs + 1) + '" aria-pressed="' + !!x + '"><i class="bt-f f' + x + '"></i></button>'; }
    h += '<div class="bt-lin' + (E.peca === pc.k ? ' sel' : '') + '" data-p="' + pc.k + '"><button type="button" class="bt-rot" data-a="peca" aria-label="Escolher ' + pc.n + '"><b>' + pc.t + '</b><span class="lg">' + pc.n + '</span><span class="ct">' + CURTO[pc.k] + '</span></button>' + ps.map(function(i){ return '<div class="bt-cd' + (inicioTempo(i) ? ' t' : i % 2 ? ' ct2' : '') + '">' + meia(i, 0) + (r.p2 ? meia(i, 1) : '') + '</div>'; }).join('') + '</div>'; });
  var rep = repiqueAberto(), dl = linhaAtual(), vir = dl >= 0 ? E.d.ritmos[E.d.linhas[dl].vir] : null;
  h += '</div></div><p class="bt-dica">Segure o nome de uma peça por 1 segundo para preencher a linha dela.</p>' +
    '<label class="bt-cr"><span><b>Compasso ' + (rep ? 'deste repique' : 'deste ritmo') + '</b><small>Muda só este. A música está em ' + E.d.c + '.</small></span><select data-m="compR">' + optComp(cE()) + '</select></label>' + (dl < 0 ? '' : '<div class="bt-virs' + (rep ? ' on' : '') + '"><div><b>' + esc(nomeParte(dl) + ': r' + repiquePara(dl)) + '</b><span>' + (rep ? 'Você está editando este repique' : vir ? esc(vir.nome) : 'Sem repique') + '</span></div>' +
    (rep ? '<button type="button" class="bt-sec" data-a="voltarRitmo">Voltar ao ritmo</button>' : vir ? '<button type="button" class="bt-sec" data-a="editarVirada">Editar</button>' : '') + '<button type="button" class="bt-sec" data-a="escolherVirada">' + (vir ? 'Trocar' : 'Escolher') + '</button></div>') +
    '<div class="bt-vel"><label for="btVel">Velocidade da música</label><div class="bt-velc"><button type="button" class="bt-ib" data-a="bpmMenos" aria-label="Mais lento">' + ic('minus') + '</button><input type="range" id="btVel" min="40" max="220" data-m="vel" value="' + E.bpm + '"><button type="button" class="bt-ib" data-a="bpmMais" aria-label="Mais rápido">' + ic('plus') + '</button><output><b>' + E.bpm + '</b> BPM</output></div><button type="button" class="bt-sec" data-a="bater">Bater o tempo</button></div>' +
    '<div class="bt-ambed">' + ambHtml(E.d.amb, E.ambP) + '</div>' +
    (rep ? '' : '<button type="button" class="bt-lk" data-a="trocarRitmo">Trocar por um ritmo pronto</button>' + (dl < 0 ? '' : '<button type="button" class="bt-lk" data-a="tirar">Tirar este ritmo da parte</button>')) +
    '<footer class="bt-pe"><button type="button" class="bt-pri" data-a="tocarRitmo">' + ic(toca && !E.grava ? 'stop' : 'play') + (toca && !E.grava ? ' Parar' : ' Ouvir') + '</button><button type="button" class="bt-sec bt-gr' + (E.grava ? ' on' : '') + '" data-a="gravar" aria-pressed="' + !!E.grava + '"><span></span>' + (E.grava ? 'Gravando' : 'Gravar tocando') + '</button></footer>';
  ed.innerHTML = h; ed.querySelector('.bt-rolo').scrollLeft = y0; pintarSel();
}
function inicioTempo(i){ var c = cE(), b = COMP[c].b; return i % ((composto(c) ? 6 : b === 2 && COMP[c].t % 4 ? 2 : 4) * gE()) === 0; }
function pintarSel(){ document.querySelectorAll('#btEditor .bt-lin[data-p]').forEach(function(l){ l.classList.toggle('sel', l.dataset.p === E.peca); }); }
/* preenchimento automático: abre ao segurar o nome da peça por 1 segundo (no computador, também com o botão direito) */
function abrirEnche(rot){
  var c = cE(), b = COMP[c].b, g = gE(), os = b === 2 ? (composto(c) && c !== '3/8' ? [['Nos pulsos ' + {'6/8':'1 e 4', '9/8':'1, 4 e 7', '12/8':'1, 4, 7 e 10'}[c], 6, 0]] : COMP[c].t % 4 ? [] : [['Pulso sim, pulso não', 4, 0]]).concat([['Em todos os pulsos', 2, 0], ['2 por pulso', 1, 0]]) : [['1 por tempo', b, 0], ['2 por tempo', b / 2, 0], ['4 por tempo', b / 4, 0], ['Só no “e”', b, b / 2]].concat(b === 8 ? [['8 por tempo', 1, 0]] : []);
  os.forEach(function(o){ o[1] *= g; o[2] *= g; }); if(g === 2) os.push([b * 2 + ' por ' + (b === 2 ? 'pulso' : 'tempo'), 1, 0], ['Só nas colunas novas', 2, 1]);
  var f = q('.bt-pop'), z = rot.getBoundingClientRect(); E.peca = rot.closest('.bt-lin').dataset.p; pintarSel();
  f.innerHTML = '<b>Preencher ' + PK[E.peca].n + '</b><div>' + os.map(function(o){ return '<button type="button" data-a="enche" data-s="' + o[1] + '" data-o="' + o[2] + '">' + o[0] + '</button>'; }).join('') + '<button type="button" data-a="limpa">Limpar a linha</button></div>';
  f.hidden = false; f.style.left = Math.min(z.right + 6, innerWidth - f.offsetWidth - 8) + 'px'; f.style.top = Math.max(8, Math.min(z.top - 8, innerHeight - f.offsetHeight - 8)) + 'px';
  f.querySelector('button').focus({preventScroll:true});
}
function fecharEnche(){ var f = q('.bt-pop'); if(f) f.hidden = true; }
var SEG = null;
function soltar(){ if(!SEG) return; clearTimeout(SEG.t); SEG.rot.classList.remove('segura'); SEG = null; }
function edSegura(ev){
  if(ev.target.closest('.bt-rolo')) E.mao = Date.now();
  soltar(); E.pulaClique = false;
  /* com o pop-up aberto, tocar fora só fecha: não apaga nota nem aperta outro botão */
  if(!q('.bt-pop').hidden && !ev.target.closest('.bt-pop')){ fecharEnche(); E.pulaClique = true; return; }
  var rot = ev.target.closest('.bt-rot'); if(!rot || ev.button) return;
  rot.classList.add('segura'); SEG = {rot:rot, x:ev.clientX, y:ev.clientY, t:setTimeout(function(){ var r = SEG.rot; soltar(); if(!E || !r.isConnected) return; E.pulaClique = true; if(navigator.vibrate) navigator.vibrate(20); abrirEnche(r); }, 1000)};
}
function ligarSegura(el){
  el.addEventListener('pointerdown', edSegura);
  el.addEventListener('pointermove', function(ev){ if(SEG && Math.hypot(ev.clientX - SEG.x, ev.clientY - SEG.y) > 12) soltar(); });
  ['pointerup', 'pointercancel'].forEach(function(n){ el.addEventListener(n, soltar); });
  el.addEventListener('scroll', function(){ soltar(); fecharEnche(); }, true);
  el.addEventListener('contextmenu', function(ev){ var rot = ev.target.closest('.bt-rot'); if(!rot) return; ev.preventDefault(); if(!SEG && !E.pulaClique) abrirEnche(rot); });
  /* soltar o dedo depois do 1 segundo não conta como toque na peça */
  el.addEventListener('click', function(ev){ if(E && E.pulaClique){ E.pulaClique = false; if(!ev.target.closest('.bt-pop')) ev.stopImmediatePropagation(); } }, true);
}
/* o repique abre na mesma tela do ritmo; E.volta guarda o bloco de onde ele foi aberto */
function repiqueAberto(){ return donoRepique(E.r) >= 0; }
function blocoAtual(){
  var a = E.bl, L = E.d.linhas; if(a && L[a[0]] && L[a[0]].blocos[a[1]] && L[a[0]].blocos[a[1]].r === E.r) return a;
  for(var i = 0; i < L.length; i++) for(var k = 0; k < L[i].blocos.length; k++) if(L[i].blocos[k].r === E.r) return [i, k]; return null;
}
function linhaAtual(){ var r = donoRepique(E.r), a = r < 0 && blocoAtual(); return r >= 0 ? r : a ? a[0] : -1; }
function guardaVolta(){ if(!repiqueAberto()) E.volta = blocoAtual(); }
function voltarRitmo(li){ var v = E.volta, bs = E.d.linhas[li].blocos, k = v && v[0] === li && bs[v[1]] ? v[1] : 0; if(bs[k]){ E.bl = [li, k]; abrirRitmo(bs[k].r); } else { edParar(); E.vista = 'partes'; pintar(); } }
function lembrar(){ E.desf.push(JSON.stringify({r:E.r, v:E.d.ritmos[E.r]})); if(E.desf.length > 40) E.desf.shift(); E.mudou = true; E.msg = ''; aviso(''); var b = q('[data-a="desfazer"]'); if(b) b.disabled = false; }
function porNota(p, i, f, v){ var r = E.d.ritmos[E.r], a = v && r.p2 ? r.p2 : r.p, s = faixa(a[p], nE()); a[p] = s.slice(0, i) + (f || '.') + s.slice(i + 1); }
function pintarCel(p, i, v){ var c = q('.bt-lin[data-p="' + p + '"] .bt-c[data-i="' + i + '"][data-v="' + (v ? 1 : 0) + '"]'); if(!c) return; var r = E.d.ritmos[E.r], f = +faixa((v ? r.p2 : r.p)[p], nE()).charAt(i) || 0; c.firstChild.className = 'bt-f f' + f; c.setAttribute('aria-pressed', !!f); }
function abrirRitmo(i){ if(E.r !== i && E.modo === 'ritmo') edParar(); E.r = i; E.vista = 'ritmo'; pintar(); var c = q('.bt-cx'); if(c) c.scrollTop = 0; }
function edParar(){ parar(); jtSolta(); E.modo = ''; E.grava = false; document.querySelectorAll('#btEditor .agora').forEach(function(x){ x.classList.remove('agora'); }); }
function semSom(){ E.modo = ''; E.grava = false; aviso('Não consegui baixar os sons da bateria. Confira a internet e tente de novo.', true); pintarEd(); pintarPartes(); }
function tocarRitmo(){
  E.modo = 'ritmo'; pintarEd(); pintarPartes();
  var vez = 0; tocar({compasso:function(){ var k = vez++ % 2; return {c:cE(), p:function(){ return E.d.ritmos[E.r] ? pas(E.d.ritmos[E.r], k) : {}; }, g:gE, m:{k:k}, clique:E.grava}; }, quadro:marca, meios:true}, E.d.c, E.bpm, E.d.kit).catch(semSom);
}
function marca(e){
  if(!E || E.modo !== 'ritmo') return; var g = gE(), i = e.passo * g + (e.meio ? 1 : 0), r = E.d.ritmos[E.r], v = r && r.p2 ? e.m.k : 0;
  document.querySelectorAll('#btEditor .bt-grade .agora').forEach(function(x){ x.classList.remove('agora'); });
  document.querySelectorAll('#btEditor .bt-reg [data-i="' + (i - i % 2) + '"],#btEditor .bt-c[data-i="' + i + '"][data-v="' + v + '"],#btEditor .bt-leg i:nth-child(' + (v + 1) + ')').forEach(function(x){ x.classList.add('agora'); });
  /* compasso maior que a tela: a grade acompanha, menos se a pessoa acabou de mexer nela */
  if(i % bE() === 0 && !(Date.now() - E.mao < 3000)){ var ro = q('.bt-rolo'), s = ro && ro.querySelector('.bt-reg [data-i="' + i + '"]'); if(s && ro.scrollWidth > ro.clientWidth + 4){ var x = s.offsetLeft - ro.querySelector('.bt-leg').offsetWidth, w = s.offsetWidth / 2 * bE(); if(x < ro.scrollLeft || x + w > ro.scrollLeft + ro.clientWidth - 60) ro.scrollLeft = x; } }
}
/* toque numa peça do desenho ou tecla de número: soa na hora; gravando, a nota cai no passo mais perto */
function baterPeca(p){
  motor(); if(M.kits[E.d.kit]) M.kit = E.d.kit; toque(p, E.forca, 0); acender([p]); E.peca = p; pintarSel();
  if(!E.grava || !M.tocando || !M.marcas.length) return;
  var a = agora(), u = M.marcas[M.marcas.length - 1], dp = durPasso(), g = gE(), n = nE();
  var abs = Math.round((u.abs + (a - u.t) / dp) * g); if(abs < 0) return;
  var v = E.d.ritmos[E.r].p2 ? Math.floor(abs / n) % 2 : 0; lembrar(); porNota(p, abs % n, E.forca, v); pintarCel(p, abs % n, v); if(abs >= M.abs * g) M.pular[p + abs] = 1;
}
function edPeca(ev){ var g = ev.target.closest('.bt-p'); if(g){ ev.preventDefault(); baterPeca(g.dataset.p); } }
function kitTecla(ev){ var g = ev.target.closest && ev.target.closest('.bt-p'); if(g && (ev.key === 'Enter' || ev.key === ' ')){ ev.preventDefault(); ev.stopPropagation(); (g.closest('#btEditor') ? baterPeca : bateLivre)(g.dataset.p); } }
document.addEventListener('keydown', function(ev){
  var ed = E && !document.getElementById('btEditor').hidden, pl = P && !document.getElementById('btTocador').hidden; if(!ed && !pl) return;
  if(ev.key === 'Escape'){ ev.stopImmediatePropagation(); if(ed){ if(!q('.bt-sair').hidden) q('.bt-sair').hidden = true; else if(!q('.bt-pop').hidden) fecharEnche(); else if(!q('.bt-folha').hidden) fecharFolha(); else if(E.vista === 'ritmo' && innerWidth < 980){ E.vista = 'partes'; pintar(); } else cancelar(); } else fecharTocador(); return; }
  if(/INPUT|SELECT|TEXTAREA/.test(ev.target.tagName) || ev.ctrlKey || ev.metaKey || ev.altKey || ev.repeat) return;
  if(/^[0-9]$/.test(ev.key)){ var p = PECAS[(+ev.key + 9) % 10].k; ev.preventDefault(); (ed ? baterPeca : bateLivre)(p); }
  else if(ev.key === ' ' && ev.target.tagName !== 'BUTTON' && !FX){ ev.preventDefault(); if(ed){ if(E.modo){ edParar(); pintar(); } else tocarRitmo(); } else tocadorAlternar(); }
}, true);
/* a velocidade é a da música: muda aqui, na lista de partes e no que está tocando */
function porBpm(v){ v = Math.max(30, Math.min(250, Math.round(v))); E.bpm = M.bpm = v; E.mudou = true; var r = q('#btVel'), o = q('.bt-vel output b'), n = q('.bt-conf [data-m="bpm"]'); if(r) r.value = v; if(o) o.textContent = v; if(n && n !== document.activeElement) n.value = v; }
/* bater o tempo: média dos últimos toques; pausa de 2 s recomeça */
function bater(){ var t = performance.now(), b = E.bat = E.bat || []; if(b.length && t - b[b.length - 1] > 2000) b.length = 0; b.push(t); if(b.length > 8) b.shift(); if(b.length > 2) porBpm(60000 * (b.length - 1) / (t - b[0])); var x = q('[data-a="bater"]'); if(x) x.textContent = b.length < 3 ? 'Continue…' : 'Bater o tempo'; }
function edDigita(ev){
  if(!E) return;   /* o campo com foco avisa a mudança quando a tela já fechou */
  var m = ev.target.dataset.m, l = ev.target.closest('.bt-parte');
  if(m === 'nome' && l){ E.d.linhas[+l.dataset.l].nome = ev.target.value; E.mudou = true; }
  else if(m === 'ritmoNome'){ E.d.ritmos[E.r].nome = ev.target.value; E.mudou = true; document.querySelectorAll('#btEditor .bt-bl.sel b').forEach(function(b){ b.textContent = ev.target.value; }); }
  else if(m === 'bpm' && bpmOk(ev.target.value))porBpm(bpmOk(ev.target.value));
  else if(m === 'vel') porBpm(+ev.target.value);
}
function edMuda(ev){
  if(!E) return;   /* o campo com foco avisa a mudança quando a tela já fechou */
  var x = ev.target, m = x.dataset.m, d = E.d, l = x.closest('.bt-parte'), li = l ? +l.dataset.l : -1; if(!m || /^(nome|ritmoNome|vel)$/.test(m)) return;
  if(m === 'bpm'){ if(!bpmOk(x.value)) x.value = E.bpm; return; }
  if(m === 'fxArq'){ var arq = x.files && x.files[0]; if(FX && arq){ FX.erro = ''; fxComeca(FX, arq); } return; }
  if(m === 'fxComp'){ if(!FX) return; if(COMP[x.value].b !== COMP[FX.op.c].b) FX.op.bpm = 0; FX.op.c = x.value; FX.op.fase = 0; if(FX.r) fxRefaz(); return; }
  E.mudou = true;
  if(m === 'comp' || m === 'compR'){
    edParar(); var rt = d.ritmos[E.r], so = m === 'compR', antes = COMP[so ? cE() : d.c].n; if(so && !rt) return;
    if(so){ lembrar(); rt.c = x.value; } else { d.c = x.value; d.linhas.forEach(function(y){ delete y.tb; }); } var dep = COMP[x.value].n;
    E.msg = (so ? 'Compasso trocado só em “' + (rt.nome || 'Ritmo') + '”. Confira o ritmo' : 'Compasso da música trocado. Os ritmos com compasso próprio continuam como estavam. Confira os outros') + (dep < antes ? ': o que passou do tamanho do compasso não toca.' : dep > antes ? ': ficou espaço vazio no fim.' : '.');
  }
  else if(m === 'kit'){ var modo = E.modo; d.kit = x.value; carregar(d.kit).then(function(){ if(E && E.d.kit === d.kit) M.kit = d.kit; if(!modo) ['bumbo', 'caixa'].forEach(function(p, i){ toque(p, 2, M.ctx.currentTime + i * .35); }); }, semSom); return; }
  else if(m === 'loop') d.loop = x.checked;
  else if(m === 'rep'){ var antes = d.linhas[li].rep, v = d.linhas[li].rep = +x.value; if(!v) d.linhas[li].prox = -1; else if(!antes){ d.linhas[li].prox = -1; for(var j = li + 1; j < d.linhas.length; j++) if(d.linhas[j].blocos.length){ d.linhas[li].prox = j; break; } } }
  else if(m === 'prox') d.linhas[li].prox = +x.value;
  pintar();
}
function edClique(ev){
  var b = ev.target.closest('[data-a]'); if(!b || !E) return;
  var a = b.dataset.a, d = E.d, pl = b.closest('.bt-parte'), li = pl ? +pl.dataset.l : -1, bl = b.closest('.bt-bl'), bi = bl ? +bl.dataset.b : -1, r = d.ritmos[E.r], n = nE(), l = d.linhas[li];
  if(a === 'cel'){ var p = b.closest('.bt-lin').dataset.p, i = +b.dataset.i, v = +b.dataset.v, f = +faixa((v ? r.p2 : r.p)[p], n).charAt(i) || 0; lembrar(); f = f === E.forca ? 0 : E.forca; porNota(p, i, f, v); pintarCel(p, i, v); if(E.peca !== p){ E.peca = p; pintarSel(); } if(f && !M.tocando){ M.kit = d.kit; motor(); toque(p, f, 0); acender([p]); } atualizaMini(); return; }
  if(a === 'peca'){ baterPeca(b.closest('.bt-lin').dataset.p); return; }
  if(a === 'bpmMenos' || a === 'bpmMais'){ porBpm(E.bpm + (a === 'bpmMais' ? 1 : -1)); return; }
  if(a === 'bater'){ bater(); return; }
  if(a === 'forca'){ E.forca = +b.dataset.f; b.parentNode.querySelectorAll('button').forEach(function(x){ x.setAttribute('aria-pressed', x === b); }); return; }
  if(a === 'tam'){ var dois = b.dataset.v === '2'; if(dois === !!r.p2) return; lembrar(); if(dois){ r.p2 = clone(r.p); d.linhas.forEach(function(y){ y.blocos.forEach(function(z){ if(z.r === E.r && z.x === 1) z.x = 2; }); }); } else delete r.p2; pintar(); return; }
  if(a === 'grao'){ var gn = +b.dataset.v; if(!r || gn === gE()) return; var perde = gn === 1 && [r.p, r.p2 || {}].some(function(p){ return Object.keys(p).some(function(k){ return p[k].slice(0, n).split('').some(function(x, i){ return i % 2 && +x; }); }); }); if(E.modo) edParar(); lembrar(); porGrao(r, gn); if(perde) E.msg = 'As batidas das colunas extras saíram. Para trazer de volta, toque em desfazer.'; pintar(); return; }
  if(a === 'ampliar'){ E.zoom = !E.zoom; pintarEd(); return; }
  if(a === 'enche' || a === 'limpa'){ fecharEnche(); lembrar(); var s = ''; for(var k = 0; k < n; k++) s += a === 'enche' && k % +b.dataset.s === +b.dataset.o ? E.forca : '.'; r.p[E.peca] = s; if(r.p2) r.p2[E.peca] = s; pintarEd(); atualizaMini(); return; }
  if(a === 'desfazer'){ var u = E.desf.pop(); if(u){ u = JSON.parse(u); if(d.ritmos[u.r]){ d.ritmos[u.r] = u.v; E.r = u.r; } } pintar(); return; }
  if(a === 'tocarRitmo'){ if(E.modo === 'ritmo' && !E.grava){ edParar(); pintar(); } else { E.grava = false; tocarRitmo(); } return; }
  if(a === 'gravar'){ if(E.grava){ E.grava = false; pintarEd(); } else { E.grava = true; if(E.modo === 'ritmo') pintarEd(); else tocarRitmo(); } atualizaMini(); return; }
  if(a === 'voltar'){ if(E.vista === 'ritmo' && innerWidth < 980){ if(E.modo) edParar(); E.vista = 'partes'; pintar(); } else cancelar(); return; }
  if(a === 'cancelar'){ cancelar(); return; }
  if(a === 'salvar'){ salvar(); return; }
  if(a === 'aplicar'){ aplicar(); return; }
  if(a === 'sairFica'){ q('.bt-sair').hidden = true; return; }
  if(a === 'sairSem'){ fecharEditor(); return; }
  if(a === 'junto'){ jtClique(); return; }
  if(a === 'jtSom'){ jtSom(b.dataset.v); b.parentNode.querySelectorAll('button').forEach(function(x){ x.setAttribute('aria-pressed', x === b); }); return; }
  if(a.slice(0, 2) === 'fx'){ fxClique(a, b); return; }
  if(a === 'daFaixa'){ fxAbrir(); return; }
  if(a === 'fecharFolha'){ fecharFolha(); return; }
  if(a === 'ouvirPronto'){ ouvirPronto(b); return; }
  if(a === 'usarPronto'){ usarPronto(b.dataset.q, +b.dataset.k); return; }
  if(a === 'ouvirParte'){ var era = E.modo === 'parte' && E.lt === li; edParar(); if(era){ pintar(); return; } ouvirParte(li); return; }
  if(a === 'novoBloco'){ folha('bloco', li); return; }
  if(a === 'escolherVirada'){ folha('virada', li >= 0 ? li : linhaAtual()); return; }
  if(a === 'trocarRitmo'){ folha('troca'); return; }
  if(a === 'editarVirada'){ guardaVolta(); abrirRitmo(d.linhas[li >= 0 ? li : linhaAtual()].vir); return; }
  if(a === 'voltarRitmo'){ voltarRitmo(linhaAtual()); return; }
  if(a === 'abreParte'){ var qual = 'p' + li; E.ab = E.ab === qual ? '' : qual; pintarPartes(); var pn = q('.bt-pa'); if(pn) pn.scrollIntoView({block:'nearest'}); return; }
  if(a === 'editar'){ abrirRitmo(l.blocos[bi].r); return; }
  E.mudou = true; E.msg = '';
  if(a === 'mais') l.blocos[bi].x = Math.min(MAX_X, l.blocos[bi].x + 1);
  else if(a === 'menos') l.blocos[bi].x = Math.max(1, l.blocos[bi].x - 1);
  else if(a === 'tirar'){ var al = blocoAtual(); if(!al) return; edParar(); l = d.linhas[al[0]]; l.blocos.splice(al[1], 1); var viz = l.blocos[Math.min(al[1], l.blocos.length - 1)]; if(!viz){ l.rep = 0; l.prox = -1; } E.r = viz ? viz.r : -1; E.bl = null; E.vista = 'partes'; E.msg = 'Ritmo tirado da parte.'; }
  else if(a === 'novaParte'){ d.linhas.push({nome:'', blocos:[], rep:0, prox:-1, vir:viradaPadrao()}); pintar(); var ps = document.querySelectorAll('#btEditor .bt-parte'); ps[ps.length - 1].scrollIntoView({block:'center'}); return; }
  else if(a === 'apagarParte'){ E.ab = ''; edParar(); d.linhas.splice(li, 1); d.linhas.forEach(function(y){ if(y.prox === li) y.prox = -1; else if(y.prox > li) y.prox--; }); }
  else if(a === 'subir'){ E.ab = 'p' + (li - 1); edParar(); var t = d.linhas[li]; d.linhas[li] = d.linhas[li - 1]; d.linhas[li - 1] = t; d.linhas.forEach(function(y){ if(y.prox === li) y.prox = li - 1; else if(y.prox === li - 1) y.prox = li; }); }
  else if(a === 'zerar'){ if(!E.zera){ E.zera = 1; b.textContent = 'Toque de novo para apagar tudo'; return; } E.zera = 0; edParar(); d.ritmos = []; d.linhas = [{nome:'', blocos:[], rep:0, prox:-1, vir:viradaPadrao()}]; E.r = -1; E.desf = []; }
  pintar();
}
document.addEventListener('click', function(ev){ var b = ev.target.closest && ev.target.closest('#btEditor [data-a="editar"]'); if(b && E) E.bl = [+b.closest('.bt-parte').dataset.l, +b.closest('.bt-bl').dataset.b]; }, true);
function atualizaMini(){ document.querySelectorAll('#btEditor .bt-bl').forEach(function(x){ var l = E.d.linhas[+x.closest('.bt-parte').dataset.l], b = l && l.blocos[+x.dataset.b]; if(b && b.r === E.r) x.querySelector('.bt-mini').outerHTML = mini(E.d.ritmos[b.r], cE()); }); }
function ouvirParte(li){
  E.modo = 'parte'; E.lt = li; pintar(); var i = 0;
  tocar({compasso:function(){ var fila = []; (E.d.linhas[li] ? E.d.linhas[li].blocos : []).forEach(function(b, bi){ for(var k = 0; k < b.x; k++) fila.push([b.r, bi, k]); }); if(!fila.length) return null; var z = fila[i++ % fila.length]; return {c:cDe(E.d, E.d.ritmos[z[0]]), p:pas(E.d.ritmos[z[0]], z[2]), g:gDe(E.d.ritmos[z[0]]), m:{b:z[1]}}; },
    quadro:function(e){ if(e.passo) return; document.querySelectorAll('#btEditor .bt-bl').forEach(function(x){ x.classList.toggle('agora', +x.closest('.bt-parte').dataset.l === li && +x.dataset.b === e.m.b); }); }}, E.d.c, E.bpm, E.d.kit).catch(semSom);
}
/* folha de escolha: ritmos da música, prontos ou do zero */
function folha(alvo, li){
  edParar(); E.alvo = {t:alvo, l:li, c:alvo === 'troca' ? cE() : E.d.c}; pintar(); var vir = alvo === 'virada', d = E.d, ca = E.alvo.c, ja = {};
  function item(r, q1, k, desc){ return '<li><button type="button" class="bt-ov" data-a="ouvirPronto" data-q="' + q1 + '" data-k="' + k + '" aria-label="Ouvir ' + esc(r.nome) + '">' + ic('play') + '</button><div>' + '<b>' + esc(r.nome) + '</b><span>' + esc(desc || '') + '</span></div>' + mini(r, q1 === 'meu' ? cDe(d, r) : ca) + '<button type="button" class="bt-sec" data-a="usarPronto" data-q="' + q1 + '" data-k="' + k + '">Usar</button></li>'; }
  var ps = PRONTOS[ca].map(function(r, k){ return [r, k]; }).sort(function(a, b){ return vir ? (b[0].vir || 0) - (a[0].vir || 0) : (a[0].vir || 0) - (b[0].vir || 0); });
  /* para um bloco, só ritmos; para um repique, os repiques das outras partes vêm primeiro */
  var meus = d.ritmos.map(function(r, k){ return {r:r, k:k, dono:donoRepique(k), usa:usos(k)}; }).filter(function(x){ if(!x.usa || (vir ? x.dono === li : x.dono >= 0)) return false; var k = JSON.stringify(x.r); if(ja[k]) return false; return ja[k] = true; }).sort(function(a, b){ return (b.dono >= 0) - (a.dono >= 0); }).map(function(x){ return item(x.r, 'meu', x.k, x.dono >= 0 ? 'Repique de ' + nomeParte(x.dono) : ''); }).join('');
  var f = q('.bt-folha');
  f.innerHTML = '<div class="bt-fx"><div class="bt-fc"><h3>' + (vir ? esc(nomeParte(li)) + ': escolha o repique' : alvo === 'troca' ? 'Trocar o ritmo' : 'Escolha o ritmo') + '</h3><button type="button" class="bt-ib" data-a="fecharFolha" aria-label="Fechar">' + ic('xmark') + '</button></div>' +
    '<ul>' + (vir && d.linhas[li].vir >= 0 ? '<li><div><b>Sem repique</b><span>A parte nova entra direto</span></div><button type="button" class="bt-sec" data-a="usarPronto" data-q="nada" data-k="0">Usar</button></li>' : '') + '<li><div><b>Começar do zero</b><span>Grade vazia, você monta tudo</span></div><button type="button" class="bt-sec" data-a="usarPronto" data-q="zero" data-k="0">Usar</button></li></ul>' +
    (alvo !== 'troca' && meus ? '<h4>Já nesta música (entra uma cópia, só para esta parte)</h4><ul>' + meus + '</ul>' : '') +
    '<h4>Prontos em ' + ca + '</h4><ul>' + ps.map(function(x){ return item(x[0], 'pronto', x[1], x[0].d); }).join('') + '</ul></div>';
  f.hidden = false; f.querySelector('.bt-fc button').focus();
}
function fecharFolha(){ fxFim(); edParar(); q('.bt-folha').hidden = true; pintar(); }
function ouvirPronto(b){
  var era = b.classList.contains('on'); edParar(); document.querySelectorAll('#btEditor .bt-ov').forEach(function(x){ x.classList.remove('on'); x.innerHTML = ic('play'); }); if(era) return;
  b.classList.add('on'); b.innerHTML = ic('stop'); E.modo = 'pronto'; var r = b.dataset.q === 'meu' ? E.d.ritmos[+b.dataset.k] : PRONTOS[E.alvo.c][+b.dataset.k], cp = b.dataset.q === 'meu' ? cDe(E.d, r) : E.alvo.c;
  var vez = 0; tocar({compasso:function(){ return {c:cp, p:pas(r, vez++), g:gDe(r)}; }}, E.d.c, E.bpm, E.d.kit).catch(semSom);
}
function usarPronto(qual, k){
  var d = E.d, a = E.alvo, i; edParar(); E.mudou = true; E.msg = '';
  if(a.t === 'virada') guardaVolta();
  if(qual === 'nada'){ var ab = donoRepique(E.r) === a.l; d.linhas[a.l].vir = -1; q('.bt-folha').hidden = true; if(ab){ var vi = E.vista; voltarRitmo(a.l); if(vi !== E.vista){ E.vista = vi; pintar(); } } else pintar(); return; }
  var novo = qual === 'zero' ? {nome:a.t === 'virada' ? 'Meu repique' : 'Meu ritmo', p:{}} : qual === 'pronto' ? ritmo(PRONTOS[a.c][k]) : ritmo(d.ritmos[k]);
  if(qual !== 'meu' && a.c !== d.c) novo.c = a.c;
  if(a.t === 'troca'){ lembrar(); d.ritmos[E.r] = novo; q('.bt-folha').hidden = true; pintar(); return; }
  if(a.t === 'virada') delete novo.p2;
  d.ritmos.push(novo); i = d.ritmos.length - 1;
  if(a.t === 'virada') d.linhas[a.l].vir = i; else { d.linhas[a.l].blocos.push({r:i, x:qual === 'pronto' && PRONTOS[a.c][k].vir ? 1 : 4}); E.bl = [a.l, d.linhas[a.l].blocos.length - 1]; }
  q('.bt-folha').hidden = true; if(qual === 'zero') abrirRitmo(i); else { E.r = i; pintar(); }
}
/* ══ JUNTO COM A GRAVAÇÃO: a faixa e a bateria montada tocam cada uma por si, no mesmo relógio e presas nos mesmos pontos (o começo de cada compasso).
   A gravação muda um pouco de velocidade ao longo da música, então um BPM só se afasta dela depois da primeira parte ══ */
var JT = null;
function jtTem(d){ return d.linhas.some(function(l){ return l.tb && l.blocos.length; }); }
/* lista de compassos com hora marcada: [ritmo, compasso do bloco, hora, duração da casa, parte]. O que passar do espaço da parte na gravação fica de fora */
function jtFila(d){
  var o = [], n0 = COMP[d.c].n, ls = d.linhas.map(function(l, i){ return {l:l, i:i}; }).filter(function(x){ return x.l.tb && x.l.blocos.length; }).sort(function(a, b){ return a.l.tb[0] - b.l.tb[0]; });
  ls.forEach(function(x, xi){
    var tb = x.l.tb, u = tb.length - 1, seg = ls[xi + 1], lim = Math.min(tb[u], seg ? seg.l.tb[0] : 1e9), pos = 0, fila = [];
    function hora(p){ var k = p / n0, i = Math.min(u - 1, Math.floor(k)); return tb[i] + (tb[i + 1] - tb[i]) * (k - i); }
    x.l.blocos.forEach(function(b){ for(var k = 0; k < b.x; k++) fila.push([b.r, k]); });
    if(x.l.vir >= 0 && seg) fila[fila.length - 1] = [x.l.vir, 0];
    fila.forEach(function(z){ var c = cDe(d, d.ritmos[z[0]]), n = COMP[c].n, a = hora(pos), f = hora(pos + n); pos += n; if(a < lim - .05) o.push({r:z[0], k:z[1], c:c, t:a, dp:(f - a) / n, l:x.i}); });
  });
  return o;
}
function jtSolta(){ if(!JT) return; var j = JT; JT = null; try{ j.src.onended = null; j.src.stop(); }catch(e){} if(j.g) j.g.disconnect(); }
function jtSom(modo){ E.jt = modo; if(!JT || !JT.g) return; var t = M.ctx.currentTime; JT.g.gain.setTargetAtTime(modo === 'mont' ? 0 : modo === 'orig' ? 1 : .75, t, .02); Object.keys(M.gr).forEach(function(g){ M.gr[g].gain.setTargetAtTime(modo === 'orig' ? 0 : 1, t, .02); }); }
/* toca do começo ao fim. aoFim é chamado quando a gravação acaba; aoCompasso(parte, hora) a cada compasso */
function jtTocar(d, kit, bpm, blob, aoCompasso, aoFim){
  edParar(); motor(); var j = JT = {}, fila = jtFila(d), i = 0;
  var abre = blob.arrayBuffer().then(function(ab){ return new Promise(function(ok, no){ var p = M.ctx.decodeAudioData(ab, ok, no); if(p && p.catch) p.catch(no); }); });
  E.modo = 'junto';
  return abre.then(function(buf){
    if(JT !== j) return false;
    return tocar({fixo:true, comeca:function(t){
        j.g = M.ctx.createGain(); j.g.connect(M.vol); j.src = M.ctx.createBufferSource(); j.src.buffer = buf; j.src.connect(j.g); j.src.onended = function(){ if(JT === j){ edParar(); aoFim(); } }; j.t0 = t; j.src.start(t + .006); jtSom(E.jt || 'dois'); return t + (fila[0] ? fila[0].t : 0);
      }, compasso:function(){
        if(i >= fila.length) return null; var z = fila[i++];
        /* espaço sem bateria entre duas partes: o relógio pula para a hora da próxima */
        M.t = j.t0 + z.t; return {c:z.c, dp:z.dp, p:pas(d.ritmos[z.r], z.k), g:gDe(d.ritmos[z.r]), m:{l:z.l, t:z.t}};
      }, quadro:function(e){ if(!e.passo) aoCompasso(e.m.l, e.m.t); }}, d.c, bpm, kit);
  }).catch(function(e){ if(JT === j){ edParar(); aoFim(e || true); } });
}
/* partes que ficaram com mais ou menos compassos do que a gravação */
function jtDif(d){
  var n0 = COMP[d.c].n; return d.linhas.map(function(l, i){ if(!l.tb || !l.blocos.length) return ''; var t = 0; l.blocos.forEach(function(b){ t += b.x * COMP[cDe(d, d.ritmos[b.r])].n; }); var f = Math.round((t / n0 - l.tb.length + 1) * 10) / 10; return f ? (l.nome || 'Parte ' + (i + 1)) + ' tem ' + String(Math.abs(f)).replace('.', ',') + (Math.abs(f) > 1 ? ' compassos' : ' compasso') + ' a ' + (f > 0 ? 'mais' : 'menos') : ''; }).filter(Boolean).join('; ');
}
function jtPainel(d){
  var on = E.modo === 'junto', dif = jtDif(d), m = E.jt || 'dois';
  return '<div class="bt-jt"><button type="button" class="bt-sec" data-a="junto" aria-pressed="' + on + '">' + ic(on ? 'stop' : 'play') + (on ? ' Parar' : ' Tocar junto com a gravação') + '</button>' +
    (on ? '<div class="bt-seg" role="group" aria-label="O que ouvir">' + [['dois', 'Juntos'], ['orig', 'Só gravação'], ['mont', 'Só montada']].map(function(x){ return '<button type="button" data-a="jtSom" data-v="' + x[0] + '" aria-pressed="' + (m === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>' : '') +
    '<p class="bt-jtx">' + (on ? esc(E.jtx || 'Carregando a gravação…') : dif ? 'Diferente da gravação: ' + esc(dif) + '.' : '') + '</p></div>';
}
function jtClique(){
  if(E.modo === 'junto'){ edParar(); jtPinta(); return; }
  var fx = FX, d = fx ? fx.r.d : E.d, meu = E, dono = {}; edParar(); if(fx) fx.on = '';
  E.modo = 'junto'; E.jtx = ''; E.jtDono = dono; if(!fx) E.msg = ''; jtPinta();
  function vale(){ return E === meu && E.modo === 'junto' && E.jtDono === dono; }
  var pega = fx ? Promise.resolve(fx.blob) : E.blob ? Promise.resolve(E.blob) : E.o.faixa().then(function(x){ return x.blob; });
  pega.then(function(b){ if(!vale()) return; if(!fx) E.blob = b;
    return jtTocar(d, E.d.kit, fx ? fx.r.bpm : E.bpm, b, function(l, t){ if(!vale()) return; E.jtx = nomeDe(d, l) + ', ' + fxHora(t); var x = q(fx ? '.bt-folha .bt-jtx' : '.bt-partes .bt-jtx'); if(x) x.textContent = E.jtx;
      document.querySelectorAll(fx ? '#btEditor .bt-fxl' : '#btEditor .bt-bl').forEach(function(y, i){ y.classList.toggle('agora', fx ? i === l : +y.closest('.bt-parte').dataset.l === l); }); },
      function(erro){ if(E !== meu) return; if(erro) jtErro('Não consegui tocar a gravação. Confira a internet e tente de novo.'); else jtPinta(); });
  }).catch(function(e){ if(vale()){ edParar(); jtErro(e && e.message || 'Não consegui baixar a gravação.'); } });
}
function nomeDe(d, i){ return d.linhas[i] && d.linhas[i].nome || 'Parte ' + (i + 1); }
function jtPinta(){ if(FX) fxTela(); else pintar(); }
function jtErro(m){ if(FX) fxErro(m); else { pintar(); aviso(m, true); } }
/* ══ CRIAR A PARTIR DO MULTITRACK: a faixa da bateria vira um rascunho. A análise está em bateria-faixa.js e roda no próprio aparelho.
   o.faixa (opcional) = função que devolve Promise<{blob, partes:[{t, nome}]}> com a faixa de bateria da música ══ */
var FX = null;
function fxFim(){ if(!FX) return; if(FX.w) FX.w.terminate(); if(FX.au){ FX.au.pause(); FX.au.removeAttribute('src'); } if(FX.url) URL.revokeObjectURL(FX.url); FX = null; }
function fxAbrir(){ edParar(); fxFim(); FX = {op:{c:COMP_FAIXA.indexOf(E.d.c) < 0 ? '4/4' : E.d.c, bpm:bpmOk(E.o.bpm) || E.mudou ? E.bpm : 0, fase:0}, on:''}; pintar(); fxTela(); q('.bt-folha').hidden = false; q('.bt-folha .bt-fc button').focus(); }
function fxHora(s){ s = Math.floor(s); return Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2); }
function fxSel(){ return '<label class="bt-cmp">Compasso da música<select data-m="fxComp">' + COMP_FAIXA.map(function(c){ return '<option' + (c === FX.op.c ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></label>'; }
function fxTela(){
  var h = '<div class="bt-fx"><div class="bt-fc"><h3>Criar a partir do Multitrack</h3><button type="button" class="bt-ib" data-a="fecharFolha" aria-label="Fechar">' + ic('xmark') + '</button></div>', r = FX.r;
  if(FX.erro) h += '<p class="bt-msg erro" role="alert">' + esc(FX.erro) + '</p>';
  if(FX.fase){ h += '<p class="bt-fxt" role="status">' + esc(FX.fase) + '</p><progress class="bt-prog" max="1"' + (FX.p == null ? '' : ' value="' + FX.p + '"') + '></progress>'; }
  else if(!r){
    h += '<p class="bt-fxt">O app ouve a faixa separada da bateria e monta as partes, os ritmos e os repiques. É um rascunho para você corrigir.</p>' + fxSel() +
      (E.o.faixa ? '<button type="button" class="bt-pri bt-fxg" data-a="fxMusica">Usar a faixa desta música</button>' : '') +
      '<label class="' + (E.o.faixa ? 'bt-sec' : 'bt-pri') + ' bt-fxg">Escolher um áudio do aparelho<input type="file" accept="audio/*,.mp3,.wav,.m4a" data-m="fxArq"></label>';
  } else {
    h += '<p class="bt-fxt"><b>' + r.d.linhas.length + (r.d.linhas.length > 1 ? ' partes' : ' parte') + ', ' + r.bpm + ' BPM em ' + r.d.c + '.</b> ' + (r.dur ? 'A bateria montada dura ' + fxHora(r.total) + ' e a faixa tem ' + fxHora(r.dur) + '. ' : '') + 'Ouça os dois juntos ou compare parte por parte.' + (r.seguro ? '' : ' Fiquei em dúvida sobre onde começa o compasso: confira se o "1" caiu no lugar certo.') + '</p>' + (jtTem(r.d) ? jtPainel(r.d) : '') + '<ul>' +
      r.d.linhas.map(function(l, i){ var t = r.trechos[i]; function b(k, n){ var on = FX.on === k + i; return '<button type="button" class="bt-sec bt-fxo' + (on ? ' on' : '') + '" data-a="fx' + k + '" data-k="' + i + '" aria-pressed="' + on + '" aria-label="' + (on ? 'Parar' : 'Ouvir a ' + n) + ', ' + esc(l.nome) + '">' + ic(on ? 'stop' : 'play') + ' ' + n.charAt(0).toUpperCase() + n.slice(1) + '</button>'; }
        return '<li class="bt-fxl"><div><b>' + esc(l.nome) + '</b><span>' + fxHora(t.t) + ' a ' + fxHora(t.fim) + ', ' + plural(t.comp) + '</span></div>' + b('Orig', 'gravação') + b('Mont', 'montada') + '</li>'; }).join('') + '</ul>' +
      '<h4>Algo fora do lugar?</h4><div class="bt-fxa"><div><b>Tempo 1</b><button type="button" class="bt-sec" data-a="fxFase" data-k="-1">Um tempo antes</button><button type="button" class="bt-sec" data-a="fxFase" data-k="1">Um tempo depois</button></div><div><b>Velocidade</b><button type="button" class="bt-sec" data-a="fxVel" data-k=".5"' + (r.bpm < 60 ? ' disabled' : '') + '>Metade</button><button type="button" class="bt-sec" data-a="fxVel" data-k="2"' + (r.bpm > 125 ? ' disabled' : '') + '>Dobro</button></div>' + fxSel() + '</div>' +
      '<div class="bt-fxp"><button type="button" class="bt-pri bt-fxg" data-a="fxUsar">Usar este rascunho</button><p class="bt-fxt">Troca as partes atuais. Só vale depois de Aplicar ou Salvar.</p></div>';
  }
  var f = q('.bt-folha'), cx = f.querySelector('.bt-fx'), rol = cx ? cx.scrollTop : 0; f.innerHTML = h + '</div>'; f.querySelector('.bt-fx').scrollTop = rol;
}
function fxErro(m){ FX.fase = ''; FX.erro = m; fxTela(); }
function fxComeca(fx, blob){
  if(FX !== fx) return; fx.fase = 'Abrindo o áudio…'; fx.p = null; fxTela();
  fx.blob = blob; fx.url = URL.createObjectURL(blob); fx.au = new Audio(fx.url); fx.au.preload = 'auto'; fx.au.onended = fxPara;
  fx.au.ontimeupdate = function(){ var k = /^Orig(\d+)$/.exec(fx.on); if(k && fx.r && fx.au.currentTime >= fx.r.trechos[+k[1]].fim) fxPara(); };
  return blob.arrayBuffer().then(function(ab){ var OC = window.OfflineAudioContext || window.webkitOfflineAudioContext, c = new OC(1, 44100, 44100); return new Promise(function(ok, no){ var p = c.decodeAudioData(ab, ok, no); if(p && p.catch) p.catch(no); }); })
  .then(function(b){
    if(FX !== fx) return; if(b.duration > 900) throw new Error('longo'); if(b.duration < 8) throw new Error('curto');
    var x = new Float32Array(b.getChannelData(0)), n = b.numberOfChannels; if(n > 1){ for(var c = 1; c < n; c++){ var y = b.getChannelData(c); for(var i = 0; i < x.length; i++) x[i] += y[i]; } for(i = 0; i < x.length; i++) x[i] /= n; }
    fx.fase = 'Ouvindo a bateria…'; fx.p = 0; fxTela(); return fxOuvinte(fx).then(function(){ if(FX === fx) fx.manda({x:x, op:fx.op}, [x.buffer]); });
  }).catch(function(e){ if(FX === fx) fxErro(e.message === 'longo' ? 'Este áudio passa de 15 minutos. Escolha a faixa de uma música só.' : e.message === 'curto' ? 'Este áudio é curto demais para achar o ritmo.' : e.message === 'rede' ? 'Não consegui carregar o reconhecimento. Confira a internet e tente de novo.' : 'Não consegui abrir este áudio. Tente um arquivo MP3 ou WAV.'); });
}
/* o trabalho pesado vai para um Worker; se o navegador não deixar, roda aqui mesmo (a tela para por alguns segundos) */
function fxOuvinte(fx){
  var url = BASE + 'bateria-faixa.js?v=3';
  function diz(m){ if(FX !== fx || m.pronto) return; if(m.p != null){ fx.p = m.p; var g = q('.bt-prog'); if(g) g.value = m.p; } else fxChegou(m); }
  return new Promise(function(ok, no){
    var w = new Worker(url), t = setTimeout(no, 8000); fx.w = w; w.onerror = function(){ clearTimeout(t); no(); }; w.onmessage = function(e){ if(e.data.pronto){ clearTimeout(t); ok(); } diz(e.data); };
    fx.manda = function(m, tr){ w.postMessage(m, tr || []); };
  }).catch(function(){
    if(fx.w) fx.w.terminate(); fx.w = null; fx.manda = function(m){ setTimeout(function(){ if(FX === fx) window.USCFaixa.atende(m, diz); }, 60); };
    if(window.USCFaixa) return; return new Promise(function(ok, no){ var s = document.createElement('script'); s.src = url; s.onload = ok; s.onerror = function(){ no(new Error('rede')); }; document.head.appendChild(s); });
  });
}
function fxChegou(m){
  FX.fase = ''; FX.erro = '';
  var d = m.r && ler(m.r.dados);
  if(!tem(d)){ if(FX.r){ FX.op = Object.assign({}, FX.bom); FX.erro = 'Com esse ajuste não achei um ritmo. Voltei ao anterior.'; } else FX.erro = 'Não achei batidas suficientes. Confira se é mesmo a faixa da bateria.'; fxTela(); return; }
  d.linhas.forEach(function(l, i){ var tb = lerTb(m.r.trechos[i] && m.r.trechos[i].tb); if(tb) l.tb = tb; });
  fxNomes(d, m.r.trechos); FX.r = {d:d, bpm:m.r.bpm, trechos:m.r.trechos, dur:m.r.dur, total:m.r.total, seguro:m.r.seguro || FX.mexeu}; FX.bom = Object.assign({}, FX.op); fxTela();
}
/* se a equipe já marcou as partes da música no Multitrack, os nomes vêm de lá */
function fxNomes(d, ts){
  var ps = (FX.partes || []).map(function(p){ return Array.isArray(p) ? {t:+p[0], nome:p[1]} : p; }).filter(function(p){ return p && p.nome && p.t >= 0; }).sort(function(a, b){ return a.t - b.t; }), vistos = {};
  d.linhas.forEach(function(l, i){ var t = ts[i], m = 0, n = ''; ps.forEach(function(p, k){ var f = k + 1 < ps.length ? ps[k + 1].t : 1e9, s = Math.min(f, t.fim) - Math.max(p.t, t.t); if(s > m){ m = s; n = p.nome; } }); if(n) l.nome = String(n).slice(0, 26); var k0 = l.nome; vistos[k0] = (vistos[k0] || 0) + 1; if(vistos[k0] > 1) l.nome = k0 + ' (' + vistos[k0] + ')'; });
}
/* acha a faixa de bateria na pasta da música (usado pelo gerenciador e pelo portal) */
function faixaDoMultitrack(fonte, pasta, eq){
  function nm(s){ return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); }
  return fonte.listar().then(function(l){
    var m = l.filter(function(x){ return nm(x.musica) === nm(pasta); })[0]; if(!m) throw new Error('As faixas de “' + pasta + '” ainda não estão no Drive.');
    var f = (m.faixas || []).filter(function(x){ return /\b(bateria|drums?)\b/.test(nm(x.faixa)); })[0]; if(!f) throw new Error(m.processando ? 'Esta música ainda está sendo separada. Tente daqui a pouco.' : 'Esta música não tem uma faixa chamada “bateria” no Multitrack.');
    return fonte.baixar(f).then(function(b){ return {blob:b, partes:eq && eq.p || []}; });
  });
}
function fxPara(){ if(!FX) return; FX.on = ''; if(FX.au) FX.au.pause(); edParar(); fxTela(); }
function fxRefaz(){ fxPara(); FX.fase = 'Refazendo…'; FX.p = null; fxTela(); FX.manda({op:FX.op}); }
function fxClique(a, b){
  if(!FX) return; var fx = FX, k = +b.dataset.k;
  if(a === 'fxMusica'){ FX.erro = ''; FX.fase = 'Baixando a faixa da bateria…'; FX.p = null; fxTela(); E.o.faixa().then(function(r){ if(FX !== fx) return; fx.partes = r.partes; return fxComeca(fx, r.blob); }).catch(function(e){ if(FX === fx) fxErro(e && e.message || 'Não consegui baixar a faixa.'); }); return; }
  if(a === 'fxFase'){ FX.op.fase += k; FX.mexeu = true; fxRefaz(); return; }
  if(a === 'fxVel'){ FX.op.bpm = FX.r.bpm * k; FX.op.firme = true; FX.op.fase = 0; fxRefaz(); return; }
  if(a === 'fxUsar'){ var r = FX.r, d = E.d; d.c = r.d.c; d.ritmos = r.d.ritmos; d.linhas = r.d.linhas; d.loop = false; E.blob = FX.blob; E.bpm = r.bpm; E.r = d.linhas[0].blocos[0].r; E.bl = [0, 0]; E.desf = []; E.mudou = true; E.vista = 'partes'; E.msg = 'Rascunho pronto. Ouça cada parte, corrija o que precisar e toque em Aplicar.'; fecharFolha(); q('.bt-cx').scrollTop = 0; return; }
  var id = a.slice(2) + k, era = FX.on === id; fxPara(); if(era) return; FX.on = id;
  if(a === 'fxOrig'){ FX.au.currentTime = FX.r.trechos[k].t; FX.au.play().catch(function(){ if(FX === fx) fxPara(); }); }
  else { var l = FX.r.d.linhas[k], rs = FX.r.d.ritmos, fila = [], i = 0; l.blocos.forEach(function(z){ for(var j = 0; j < z.x; j++) fila.push(z.r); }); if(l.vir >= 0) fila[fila.length - 1] = l.vir;
    var tr = FX.r.trechos[k], cc = COMP[FX.r.d.c], vp = tr.fim > tr.t ? 60 * tr.comp * cc.n / cc.b / (tr.fim - tr.t) : FX.r.bpm;   /* a velocidade real desta parte */
    E.modo = 'pronto'; tocar({compasso:function(){ return {p:rs[fila[i++ % fila.length]].p}; }}, FX.r.d.c, vp, E.d.kit).catch(function(){ if(FX === fx){ fxPara(); fxErro('Não consegui baixar os sons da bateria. Confira a internet e tente de novo.'); } }); }
  fxTela();
}
function cancelar(){ if(E.mudou){ edParar(); pintar(); q('.bt-sair').hidden = false; q('[data-a="sairFica"]').focus(); return; } fecharEditor(); }
window.addEventListener('beforeunload', function(ev){ if(E && E.mudou){ ev.preventDefault(); ev.returnValue = ''; } });
function fecharEditor(){ fxFim(); edParar(); document.getElementById('btEditor').hidden = true; document.body.classList.remove('bt-aberta'); var f = E.o.aoFechar; E = null; if(f) f(); }
/* Aplicar guarda na música e continua na tela; Salvar, no fim da página, guarda e volta */
function aplicar(){ var d = clone(E.d); d.linhas = semVazias(d.linhas); E.o.aoSalvar(tem(d) ? gravar(d) : null, E.bpm); E.aplicou = true; E.mudou = false; E.msg = ''; aviso('Mudanças aplicadas. Pode continuar editando.'); }
function salvar(){ aplicar(); fecharEditor(); }
/* tira partes vazias e acerta para onde as outras vão */
function semVazias(ls){ var mapa = {}, o = []; ls.forEach(function(l, i){ if(l.blocos.length){ mapa[i] = o.length; o.push(l); } }); o.forEach(function(l){ l.prox = l.prox >= 0 && mapa[l.prox] != null ? mapa[l.prox] : -1; }); return o; }

/* ══ TOCADOR (portal) ══ */
var P = null;
/* versão do músico: guardada no aparelho, para aquela bateria. Se o líder mudar a bateria, a chave muda e volta a valer a dele */
function minhaVersao(chave, v){
  var o = {}; try{ o = JSON.parse(guarda('usc_bateria_minha') || '{}') || {}; }catch(e){}
  if(v === undefined) return o[chave] && tem(ler(o[chave].d)) ? o[chave] : null;
  delete o[chave]; if(v) o[chave] = v; var ks = Object.keys(o); while(ks.length > 20) delete o[ks.shift()]; guarda('usc_bateria_minha', JSON.stringify(o));
}
function tocadorEditar(rep){
  var o = P.o, li = P.l, volta = false; tocadorParar(); document.getElementById('btTocador').hidden = true; barrinha();
  abrirEditor({nome:o.nome, dados:gravar(Object.assign({}, P.d, {amb:P.amb})), bpm:P.bpm, ctx:o.ctx, faixa:o.faixa, parte:li, repique:rep, nota:'Só neste aparelho', aoFim:'Guarda a sua versão, só neste aparelho, e volta para o tocador.',
    aoSalvar:function(d, bpm){ minhaVersao(o.chave, d ? {d:d, bpm:bpm} : null); ambLocal(o.chave, null); volta = true; }, aoFechar:function(){ if(volta){ P = null; abrirTocador(o); } else { P.o = {}; abrirTocador(o); } if(P.d.linhas[li]){ P.l = li; tcTela(); } }});
}
function abrirTocador(o){
  var mesma = P && P.o.chave === o.chave && M.tocando && M.dono === P.dono;
  if(!mesma){ var minha = minhaVersao(o.chave), d = ler(minha ? minha.d : o.dados); if(!tem(d)) return; if(P) tocadorParar();
    d.linhas = semVazias(d.linhas); P = {o:o, d:d, minha:!!minha, bpm:bpmOk(minha ? minha.bpm : o.bpm) || 70, l:0, fila:-1, fim:false, amb:ambLocal(o.chave) || clone(d.amb), cont:guarda('usc_bateria_contar') !== '0', semVir:guarda('usc_bateria_repique') === '0', ja:guarda('usc_bateria_ja') === '1'}; }
  else P.o = o;
  var el = caixa('btTocador', 'Bateria Automática'); d = P.d;
  el.innerHTML = '<div class="bt-cx bt-toc"><header class="bt-cab"><div class="bt-tit"><h2>Bateria</h2><span>' + esc(o.nome || '') + '</span></div><button type="button" class="bt-sec" data-t="editar">Editar</button><button type="button" class="bt-ib" data-t="fechar" aria-label="Fechar">' + ic('xmark') + '</button></header><p class="bt-msg" role="status"></p>' +
    '<div class="bt-palco" style="' + [3, 4, 6].map(function(m, k){ return '--r' + k + ':' + Math.ceil(d.linhas.length / m); }).join(';') + '">' + kitSvg() + '<div class="bt-conta" aria-live="assertive"></div></div><div class="bt-tempos">' + Array(COMP[d.c].t).fill('<span></span>').join('') + '</div>' +
    (P.minha ? '<p class="bt-minha">Sua versão, só neste aparelho. <button type="button" class="bt-lk" data-t="original">Voltar à do líder</button></p>' : '') + '<div class="bt-lista">' + d.linhas.map(function(l, i){ return '<button type="button" class="bt-pt' + (/\S{10}/.test(l.nome || '') ? /\S{13}/.test(l.nome) ? ' longo longo2' : ' longo' : '') + '" data-t="parte" data-l="' + i + '" style="' + lado(d.linhas.length, i) + '"><b>' + esc(l.nome || 'Parte ' + (i + 1)) + '</b><small></small><span class="bt-prog"></span></button>'; }).join('') + '</div><p class="bt-rg"></p>' +
    '<div class="bt-troca"><span>A parte escolhida entra</span><div class="bt-seg"><button type="button" data-t="ja" data-v="0">No fim da parte</button><button type="button" data-t="ja" data-v="1">No próximo compasso</button></div></div>' +
    '<div class="bt-conf"><div class="bt-bpm"><button type="button" class="bt-ib" data-t="bpm" data-v="-1" aria-label="Mais lento">' + ic('minus') + '</button><span><b></b> BPM</span><button type="button" class="bt-ib" data-t="bpm" data-v="1" aria-label="Mais rápido">' + ic('plus') + '</button></div><label class="bt-vol">Volume<input type="range" min="0" max="1.5" step=".05" value="' + (guarda('usc_bateria_vol') || 1) + '"></label><label class="bt-chk"><input type="checkbox"' + (P.cont ? ' checked' : '') + '> Contar um compasso antes</label></div>' + (d.linhas.some(function(l){ return l.vir >= 0; }) ? '<div class="bt-rep"><label class="bt-chk"><input type="checkbox" data-c="repique"' + (P.semVir ? '' : ' checked') + '> Repique ao trocar de parte</label><button type="button" class="bt-sec" data-t="editarRepique"></button></div>' : '') + '<div class="bt-ambcx"></div>' + sons() +
    '<footer class="bt-pe"><button type="button" class="bt-pri" data-t="play"></button><button type="button" class="bt-sec" data-t="final">Finalizar</button></footer></div>';
  el.hidden = false; document.body.classList.add('bt-aberta'); barrinha();
  if(!el._ok){ el._ok = 1; el.addEventListener('click', tcClique); el.addEventListener('pointerdown', function(ev){ var g = ev.target.closest('.bt-p'); if(g){ ev.preventDefault(); bateLivre(g.dataset.p); } }); el.addEventListener('keydown', kitTecla);
    el.addEventListener('input', function(ev){ if(ev.target.type === 'range' && !ev.target.dataset.ambG){ guarda('usc_bateria_vol', ev.target.value); if(M.vol) M.vol.gain.value = +ev.target.value; } });
    el.addEventListener('change', function(ev){ if(ev.target.dataset.c === 'repique'){ P.semVir = !ev.target.checked; guarda('usc_bateria_repique', P.semVir ? '0' : '1'); tcTela(); } else if(ev.target.type === 'checkbox'){ P.cont = ev.target.checked; guarda('usc_bateria_contar', P.cont ? '1' : '0'); } });
    ambLigar(el, {a:function(){ return P.amb; }, mudou:function(){ ambLocal(P.o.chave, P.amb); var v = t$('[data-t="ambLider"]'); if(v) v.hidden = false; }, pintar:tcAmb, pecas:function(){ P.ambP = !P.ambP; tcAmb(); }}); }
  tcAmb(); tcTela(); motor(o.ctx); aplicarAmb(P.amb); if(!mesma) M.kit = d.kit; carregar(d.kit).catch(function(){ tcMsg('Não consegui baixar os sons da bateria. Confira a internet.'); });
}
/* quantos cartões vão na fileira do cartão i, com fileiras equilibradas: até 3 no celular, 4 no tablet e 6 no computador */
function lado(n, i){ return [3, 4, 6].map(function(m, k){ var f = Math.ceil(n / m), base = Math.floor(n / f), sobra = n % f, gr = sobra * (base + 1); return '--k' + k + ':' + (i < gr ? base + 1 : base); }).join(';'); }
function tcAmb(){ t$('.bt-ambcx').innerHTML = ambHtml(P.amb, P.ambP) + '<button type="button" class="bt-lk" data-t="ambLider"' + (ambLocal(P.o.chave) ? '' : ' hidden') + '>Voltar ao ajuste do líder</button>'; }
function t$(s){ return document.querySelector('#btTocador ' + s); }
function tcMsg(t){ var m = t$('.bt-msg'); if(m){ m.textContent = t || ''; m.classList.toggle('erro', !!t); } }
function bateLivre(p){ motor(); toque(p, 2, 0); acender([p]); }
function tocando(){ return !!(P && M.dono === P.dono && P.dono && (M.tocando || M.esperando)); }
function regraTx(l){ if(!l.rep) return 'Repete até trocar'; var a = l.prox >= 0 ? P.d.linhas[l.prox].nome || 'Parte ' + (l.prox + 1) : P.d.loop ? 'início' : 'fim'; return l.rep + (l.rep > 1 ? ' vezes' : ' vez') + ', depois ' + a; }
function tcTela(){
  if(!t$('.bt-pe')) return; var on = tocando();
  t$('[data-t="play"]').innerHTML = on ? ic('stop') + ' Parar' : ic('play') + ' Tocar'; t$('[data-t="final"]').disabled = !on || P.fim; t$('[data-t="final"]').textContent = P.fim ? 'Finalizando…' : 'Finalizar';
  t$('.bt-bpm b').textContent = P.bpm;
  document.querySelectorAll('#btTocador [data-t="ja"]').forEach(function(b){ b.setAttribute('aria-pressed', (b.dataset.v === '1') === P.ja); });
  document.querySelectorAll('#btTocador .bt-pt').forEach(function(b){ var i = +b.dataset.l, l = P.d.linhas[i], v = P.vis, soa = on && v && v.l === i && !v.cont; b.classList.toggle('soa', soa); b.classList.toggle('fila', on && P.fila === i); b.classList.toggle('esc', (!on || (v && v.cont)) && P.l === i);
    b.querySelector('small').textContent = on && P.fila === i ? 'A seguir' : soa ? (v.final ? 'Final' : v.vir ? 'Repique' : (v.i + 1) + ' de ' + v.n) : plural(compassosDe(l));
    b.style.setProperty('--p', soa ? (v.final ? 1 : (v.i + 1) / v.n) : 0); });
  var at = P.d.linhas[P.l], vz = on && P.vis && P.vis.l === P.l && !P.vis.cont && at.rep > 1 ? ' (agora na ' + P.vis.v + 'ª)' : '', nm = function(k){ return P.d.linhas[k].nome || 'Parte ' + (k + 1); };
  var br = t$('[data-t="editarRepique"]'); if(br) br.innerHTML = 'Editar repique<small>' + esc(nm(P.l)) + '</small>';
  t$('.bt-rg').textContent = on && P.fila >= 0 ? nm(P.fila) + (P.ja ? (P.d.linhas[P.l].vir >= 0 && !P.semVir ? ' entra depois do repique' : ' entra no próximo compasso') : ' entra no fim da parte') : nm(P.l) + ': ' + regraTx(at).replace(/^R/, 'r') + vz;
  if(!on){ document.querySelectorAll('#btTocador .bt-tempos .on').forEach(function(x){ x.classList.remove('on'); }); t$('.bt-conta').textContent = ''; }
}
function primeira(){ return P.ini != null && P.d.linhas[P.ini] ? P.ini : 0; }
function destino(l){ if(l.prox >= 0 && P.d.linhas[l.prox]) return l.prox; return P.d.loop ? primeira() : -1; }
/* decide o compasso seguinte: parte, bloco, virada, fila e final */
function proxCompasso(){
  var s = P.s, d = P.d, dv = P.semVir ? -1 : d.linhas[s.l].vir;
  if(P.acabou) return null;
  if(s.cont){ s.cont = false; var b0 = d.linhas[s.l].blocos[0], c0 = cDe(d, b0 && d.ritmos[b0.r]), n = COMP[c0].n, k = ''; for(var i = 0; i < n; i++) k += i % COMP[c0].b ? '.' : i ? '2' : '3'; return {c:c0, p:{aro:k}, m:{cont:true, l:s.l}}; }
  if(P.fim){ P.acabou = true; return {p:{ataque:'3', bumbo:'3'}, m:{final:true, l:s.l}}; }
  var fila = [], l = d.linhas[s.l], ataque = false; l.blocos.forEach(function(b){ for(var k = 0; k < b.x; k++) fila.push([b.r, k]); });
  function vai(x){ s.l = x; s.i = 0; s.k = 0; s.v = 1; s.dst = null; ataque = s.virou; s.virou = false; P.fila = P.fila === x ? -1 : P.fila; l = d.linhas[x]; fila = []; l.blocos.forEach(function(b){ for(var k = 0; k < b.x; k++) fila.push([b.r, k]); }); }
  if(s.dst != null) vai(s.dst);
  else if(P.fila >= 0 && P.ja && s.comecou && dv < 0) vai(P.fila);
  else if(s.i >= fila.length){
    if(P.fila >= 0) vai(P.fila);
    else if(l.rep && s.v >= l.rep){ var z = destino(l); if(z < 0){ P.fim = true; return proxCompasso(); } if(z === s.l){ s.i = 0; s.v = 1; } else vai(z); }
    else { s.i = 0; s.v++; }
  }
  s.comecou = true; dv = P.semVir ? -1 : d.linhas[s.l].vir;   /* o repique é o da parte que está terminando */
  /* virada: quando já se sabe que a parte muda depois deste compasso */
  var ult = s.i === fila.length - 1, muda = P.fila >= 0 && P.fila !== s.l && (P.ja || ult) ? P.fila : ult && P.fila < 0 && l.rep && s.v >= l.rep ? destino(l) : -1, vir = false;
  if(dv >= 0 && muda >= 0 && muda !== s.l){ vir = true; s.dst = muda; s.virou = true; }
  var m = {l:s.l, i:s.i, n:fila.length, v:s.v, vir:vir, k:s.k++}, z2 = vir ? [dv, 0] : fila[s.i]; s.i++;
  return {c:cDe(d, d.ritmos[z2[0]]), p:pas(d.ritmos[z2[0]], z2[1]), g:gDe(d.ritmos[z2[0]]), m:m, ataque:ataque};
}
function tocadorTocar(){
  if(P.o.aoTocar) P.o.aoTocar();
  P.fila = -1; P.fim = false; P.acabou = false; P.ini = P.l; P.vis = null; tcMsg(''); P.s = {l:P.l, i:0, k:0, v:1, dst:null, cont:P.cont};
  P.dono = {compasso:proxCompasso, quadro:tcQuadro, fim:function(){ M.dono = null; tocadorFim(); }};
  var p = tocar(P.dono, P.d.c, P.bpm, P.d.kit); tcTela(); barrinha();
  p.then(tcTela, function(){ M.dono = null; tocadorFim(); tcMsg('Não consegui baixar os sons da bateria. Confira a internet e tente de novo.'); });
}
function tocadorFim(){ if(!P) return; P.fim = false; P.fila = -1; P.vis = null; if(P.o.aoParar) P.o.aoParar(); tcTela(); barrinha(); }
function tocadorParar(){ if(!P) return; var on = tocando(); if(on){ parar(); M.dono = null; tocadorFim(); } }
function tocadorAlternar(){ if(tocando()) tocadorParar(); else tocadorTocar(); }
function tcQuadro(e){
  if(!P) return; var b = COMP[e.c].b, tp = t$('.bt-tempos');
  if(tp && tp.children.length !== COMP[e.c].t) tp.innerHTML = Array(COMP[e.c].t).fill('<span></span>').join('');
  if(e.passo === 0){ P.vis = e.m; if(!e.m.cont && !e.m.final) P.l = e.m.l; tcTela(); barrinha(); }
  if(e.passo % b === 0 && t$('.bt-tempos')){ var i = e.passo / b; t$('.bt-tempos').querySelectorAll('span').forEach(function(x, k){ x.classList.toggle('on', k === i); }); t$('.bt-conta').textContent = e.m.cont ? i + 1 : ''; }
}
function tcClique(ev){
  var b = ev.target.closest('[data-t]'); if(!b || !P) return; var a = b.dataset.t;
  if(a === 'fechar') fecharTocador();
  else if(a === 'editar' || a === 'editarRepique') tocadorEditar(a === 'editarRepique');
  else if(a === 'original'){ var o = P.o; tocadorParar(); minhaVersao(o.chave, null); ambLocal(o.chave, null); P = null; abrirTocador(o); }
  else if(a === 'ambLider'){ ambLocal(P.o.chave, null); P.amb = clone(P.d.amb); aplicarAmb(P.amb); tcAmb(); }
  else if(a === 'play') tocadorAlternar();
  else if(a === 'final'){ P.fim = true; P.fila = -1; tcTela(); }
  else if(a === 'ja'){ P.ja = b.dataset.v === '1'; guarda('usc_bateria_ja', P.ja ? '1' : '0'); tcTela(); }
  else if(a === 'bpm'){ P.bpm = Math.max(30, Math.min(250, P.bpm + +b.dataset.v)); if(tocando()) M.bpm = P.bpm; tcTela(); }
  else if(a === 'parte'){ var i = +b.dataset.l; if(!tocando()){ P.l = i; tocadorTocar(); return; } if(P.fim) return;
    if(P.s.cont || (P.vis && P.vis.cont)){ if(!P.s.comecou){ P.l = P.s.l = P.ini = i; } tcTela(); return; }
    if(P.s.dst != null) return;                                          /* a virada já começou: a troca está decidida */
    P.fila = P.fila === i || P.s.l === i ? -1 : i; tcTela(); }
}
/* ══ DENTRO DO SEQUENCIADOR DE ACORDES (31/12/2026) ══
   Quem manda é o Sequenciador: as linhas, as repetições e a troca são dele. Cada linha escolhe o ritmo e o repique da bateria da música
   (ac.bt[l] e ac.vr[l]: '' = automático, '-' = nenhum, ou a chave de uma parte; 'chave|1' = só o 2º ritmo dela). A quantidade de vezes da parte não conta:
   o ritmo repete enquanto a linha durar, e o repique ocupa o último compasso quando a linha vai mudar. */
var AC_IGUAIS = [['pre refrao', 'pre coro', 'pre chorus'], ['pos refrao', 'pos coro', 'post chorus'], ['refrao', 'coro', 'chorus'], ['introducao', 'intro'], ['verso', 'estrofe', 'verse'], ['ponte', 'bridge'], ['final', 'fim', 'outro', 'coda', 'encerramento'], ['instrumental', 'interludio', 'solo'], ['espontaneo', 'ministracao', 'livre']];
function acNome(s, curto){
  s = String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  var num = (/(\d+)$/.exec(s) || [])[1] || '', b = s.replace(/\s*\d+$/, '');
  AC_IGUAIS.some(function(g){ return g.indexOf(b) >= 0 ? (b = g[0], true) : false; });
  return curto ? b : b + ' ' + (num || '1');
}
/* chave de cada parte: o nome (com #2, #3… se repetir), para a escolha continuar valendo quando a ordem das partes muda */
function gChaves(d){ var v = {}; return d.linhas.map(function(l, i){ var n = (l.nome || 'Parte ' + (i + 1)).replace(/\|/g, ' ').trim(); v[n] = (v[n] || 0) + 1; return v[n] > 1 ? n + '#' + v[n] : n; }); }
/* o que a linha l dos acordes toca: li = parte da bateria (-1 = sem bateria), b = ritmo dela (-1 = todos, em ordem), vir = repique (-1 = sem) */
function gPar(d, ac, l){
  var ks = gChaves(d), cheias = []; d.linhas.forEach(function(x, i){ if(x.blocos.length) cheias.push(i); });
  var bt = (ac.bt || [])[l] || '', vr = (ac.vr || [])[l] || '', o = {li:-1, b:-1, vir:-1};
  if(bt !== '-'){
    var m = /^(.*?)(?:\|(\d+))?$/.exec(bt), i = bt ? ks.indexOf(m[1]) : -1;
    if(i >= 0 && d.linhas[i].blocos.length){ o.li = i; if(m[2] && d.linhas[i].blocos[+m[2]]) o.b = +m[2]; }
    else {
      var nome = (ac.nm || [])[l], ord = 0; ac.l.forEach(function(x, k){ if(k < l && x && x.length) ord++; });
      function acha(c){ return cheias.filter(function(k){ return acNome(d.linhas[k].nome, c) === acNome(nome, c); })[0]; }
      var a = nome ? acha(false) : undefined; if(a == null && nome) a = acha(true); if(a == null) a = cheias[Math.min(ord, cheias.length - 1)];
      o.li = a == null ? -1 : a;
    }
  }
  if(o.li >= 0 && vr !== '-'){ var v = vr ? ks.indexOf(vr) : -1; o.vir = v >= 0 && d.linhas[v].vir >= 0 ? d.linhas[v].vir : d.linhas[o.li].vir; }
  return o;
}
function gTexto(d, p){ if(p.li < 0) return 'Sem bateria'; var l = d.linhas[p.li], n = nomeDe(d, p.li); return p.b >= 0 ? n + ', ' + d.ritmos[l.blocos[p.b].r].nome : n; }
/* opções para os campos "Ritmo" e "Repique" da linha l; rot = como chamar a escolha vazia */
function gOpcoes(d, ac, l, rot){
  var ks = gChaves(d), bt = (ac.bt || [])[l] || '', vr = (ac.vr || [])[l] || '', pa = {c:ac.c, l:ac.l, nm:ac.nm, bt:[], vr:[]}, rs = [], vs = [];
  function op(v, n, at){ return '<option value="' + esc(v) + '"' + (v === at ? ' selected' : '') + '>' + esc(n) + '</option>'; }
  d.linhas.forEach(function(x, i){
    if(!x.blocos.length) return; var n = nomeDe(d, i) + (/#(\d+)$/.test(ks[i]) ? ' (' + ks[i].split('#').pop() + ')' : '');
    rs.push([ks[i], n + ': ' + (x.blocos.length > 1 ? 'os ' + x.blocos.length + ' ritmos em ordem' : d.ritmos[x.blocos[0].r].nome)]);
    if(x.blocos.length > 1) x.blocos.forEach(function(b, k){ rs.push([ks[i] + '|' + k, n + ': só ' + d.ritmos[b.r].nome + (x.blocos.filter(function(c){ return d.ritmos[c.r].nome === d.ritmos[b.r].nome; }).length > 1 ? ' (' + (k + 1) + 'º)' : '')]); });
    if(x.vir >= 0) vs.push([ks[i], 'Repique de ' + n]);
  });
  if(bt && bt !== '-' && !rs.some(function(x){ return x[0] === bt; })) bt = ''; if(vr && vr !== '-' && !vs.some(function(x){ return x[0] === vr; })) vr = '';
  var p = gPar(d, rot.base || pa, l);
  return {ritmo:op('', gTexto(d, p) + ' (' + rot.r + ')', bt) + rs.map(function(x){ return op(x[0], x[1], bt); }).join('') + op('-', 'Sem bateria', bt),
    repique:op('', rot.v, vr) + vs.map(function(x){ return op(x[0], x[1], vr); }).join('') + op('-', 'Sem repique', vr)};
}
/* o = {dados, chave (versão e reverbe deste aparelho), ctx, ac(): {c, l, nm, bt, vr}, muda(l, vez): a linha vai trocar no fim desta volta?}
   O Sequenciador chama trecho() a cada acorde que agenda e tique(até quando); as batidas saem das mesmas horas dos acordes. */
function seguir(o){
  var minha = o.chave && minhaVersao(o.chave), d = ler(minha ? minha.d : o.dados); if(!tem(d)) return null;
  var S = null, on = false, n0 = COMP[d.c].n;
  var G = {c:d.c, d:d,
    serve:function(){ var a = o.ac(); return !!a && a.c === d.c; },
    par:function(l){ return gPar(d, o.ac(), l); }, texto:function(l){ return gTexto(d, gPar(d, o.ac(), l)); }, opcoes:function(l, rot, ac){ return gOpcoes(d, ac || o.ac(), l, rot); },
    liga:function(v){ if(on && !v) G.corta(); on = !!v; if(on && S) prepara(); },
    ligada:function(){ return on; },
    contar:function(){ return guarda('usc_bateria_contar') !== '0'; },
    carregar:function(){ motor(o.ctx); aplicarAmb((o.chave && ambLocal(o.chave)) || d.amb); return carregar(d.kit).then(function(){ M.kit = d.kit; }); },
    comeca:function(){ prepara(); S = {segs:[], l:-1, base:0, tot:0, bar:null, nb:0, virou:false}; },
    conta:function(t, forte){ if(on) toque('aro', forte ? 3 : 2, t); },
    /* t = hora, bar = segundos do compasso, pos = compassos desde o começo da volta, d = compassos do acorde, tot = compassos da volta */
    trecho:function(x){ if(S) S.segs.push(x); },
    tique:function(lim){
      if(!S) return;
      while(S.segs.length){
        var x = S.segs[0]; if(x.i == null) x.i = Math.round(x.pos * n0);
        var fim = Math.round((x.pos + x.d) * n0);
        while(x.i < fim){ var t = x.t + (x.i / n0 - x.pos) * x.bar; if(t >= lim) return; casa(x, x.i, t); x.i++; }
        S.segs.shift();
      }
    },
    fim:function(t){ if(on && S && S.l >= 0 && gPar(d, o.ac(), S.l).li >= 0){ toque('ataque', 3, t); toque('bumbo', 3, t); } S = null; },
    corta:function(){ if(M.ctx) cortar(); },
    para:function(){ if(on && S && M.ctx) cortar(); S = null; },
    volume:function(v){ if(v === undefined){ var g = parseFloat(guarda('usc_bateria_vol')); return g >= 0 && g <= 1.5 ? g : 1; } guarda('usc_bateria_vol', v); if(M.vol) M.vol.gain.value = +v; }};
  function prepara(){ if(M.ctx && M.kits[d.kit]) M.kit = d.kit; }
  function casa(x, i, t){
    var ataque = false;
    if(i === 0 && x.l !== S.l){ S.l = x.l; S.nb = 0; S.bar = null; ataque = S.virou; S.virou = false; }
    else if(i === 0 && S.virou){ S.virou = false; S.bar = null; }        /* desistiram da troca: o ritmo volta do começo do compasso */
    var p = gPar(d, o.ac(), x.l); if(p.li < 0){ S.bar = null; return; }
    if(p.vir >= 0 && !S.virou){ var nv = COMP[cDe(d, d.ritmos[p.vir])].n, T = Math.round(x.tot * n0), ini = Math.max(0, T - nv);
      if(i === ini && o.muda(x.l, x.v)){ S.virou = true; S.bar = {r:p.vir, k:0, n:nv, i:nv - (T - ini)}; } }
    if(!S.bar || S.bar.i >= S.bar.n){
      var bs = d.linhas[p.li].blocos, z; if(p.b >= 0) bs = [bs[p.b]];
      if(bs.length === 1) z = [bs[0].r, S.nb];
      else { var tt = bs.reduce(function(a, b){ return a + b.x; }, 0), k = S.nb % tt, q = 0; while(k >= bs[q].x){ k -= bs[q].x; q++; } z = [bs[q].r, k]; }
      S.nb++; S.bar = {r:z[0], k:z[1], n:COMP[cDe(d, d.ritmos[z[0]])].n, i:0};
    }
    var c = S.bar.i++; if(!on || !G.serve() || !M.ctx || M.kit !== d.kit || !M.kits[d.kit] || t < M.ctx.currentTime - .03) return;
    var rt = d.ritmos[S.bar.r], pt = pas(rt, S.bar.k), g = gDe(rt);
    PECAS.forEach(function(y){ var s = pt[y.k] || '', f = +s.charAt(c * g) || 0, f2 = g === 2 ? +s.charAt(c * 2 + 1) || 0 : 0; if(f2) toque(y.k, f2, t + x.bar / n0 / 2); if(ataque && (y.k === 'ataque' || y.k === 'bumbo')) f = 3; if(f) toque(y.k, f, t); });
  }
  return G;
}
function fecharTocador(){ document.getElementById('btTocador').hidden = true; document.body.classList.remove('bt-aberta'); if(!tocando()) tocadorParar(); barrinha(); }
/* fechou a janela tocando: fica uma barrinha para voltar ou parar */
function barrinha(){
  var el = document.getElementById('btBarra'), on = tocando() && document.getElementById('btTocador').hidden;
  if(!on){ if(el) el.hidden = true; return; }
  if(!el){ el = document.createElement('div'); el.id = 'btBarra'; el.innerHTML = '<button type="button" class="bt-bv"></button><button type="button" class="bt-ib" aria-label="Parar a bateria">' + ic('stop') + '</button>'; document.body.appendChild(el); el.firstChild.onclick = function(){ abrirTocador(P.o); }; el.lastChild.onclick = tocadorParar; }
  var l = P.d.linhas[P.l]; el.firstChild.innerHTML = ic('drum-steelpan') + '<span>Bateria: ' + esc(l.nome || 'Parte ' + (P.l + 1)) + '</span>'; el.hidden = false;
}
function pararTudo(){ if(E && E.modo) edParar(); tocadorParar(); }

/* ══ ESTILO: usa as cores da página (portal ou gerenciador); o cobre dos pratos é a cor da ferramenta ══ */
function estilo(){
  if(document.getElementById('btEstilo')) return;
  var s = document.createElement('style'); s.id = 'btEstilo';
  s.textContent = '.bt,#btBarra{--bg:#141518;--surface:#22242a;--bl:#3f424b;--az:#222e6e;--azl:#4557ad;--fg:#f6f1e6;--fg2:#bcbec6;--ouro:#f5b83d;--ourot:#ffcf6b;--ourog:linear-gradient(135deg,#ffd36b,#f0a52a);--tinta:#2b1d00;--marca:\'USC Marcellus\',Georgia,serif;font-family:var(--fd,var(--font,sans-serif));color:var(--fg)}' +
  '[data-theme="claro"] .bt{--bg:#f1f1f3;--surface:#fff;--bl:#c9cbd2;--az:#dfe4fa;--azl:#8f9ede;--fg:#1b1c20;--fg2:#54575f;--ouro:#c98412;--ourot:#875300}' +
  '.bt{position:fixed;inset:0;z-index:3000;background:var(--bg);display:flex;justify-content:center}.bt[hidden],.bt [hidden],#btBarra[hidden]{display:none!important}body.bt-aberta{overflow:hidden}' +
  '.bt *{box-sizing:border-box}.bt button,.bt input,.bt select{font-family:inherit;color:inherit}.bt button{-webkit-tap-highlight-color:transparent;cursor:pointer;touch-action:manipulation}.bt button:disabled{opacity:.4;cursor:default}.bt :focus-visible{outline:2px solid var(--ourot);outline-offset:2px}' +
  '.bt-cx{width:100%;max-width:1240px;overflow-y:auto;overscroll-behavior:contain;padding:0 16px calc(24px + env(safe-area-inset-bottom))}' +
  '.bt-cab{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:8px;margin:0 -16px;padding:calc(8px + var(--safe-area-inset-top,env(safe-area-inset-top,0px))) 16px 8px;background:var(--bg);border-bottom:1px solid var(--bl)}.bt-tit{flex:1;min-width:0}.bt-tit h2{margin:0;font:400 18px/1.25 var(--marca);letter-spacing:.06em;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.bt-tit span{display:block;font-size:15px;color:var(--fg2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
  '.bt-ib{flex:none;width:44px;height:44px;border:0;border-radius:12px;background:transparent;font-size:16px}.bt-ib:hover:not(:disabled){background:var(--surface)}.bt-pri,.bt-sec,.bt-gr{min-height:44px;padding:0 16px;border-radius:12px;font-size:15px;font-weight:700;white-space:nowrap}.bt-pri{border:0;background:var(--ourog);color:var(--tinta)!important}.bt-sec,.bt-gr{border:1px solid var(--azl);background:var(--az)}' +
  '.bt-msg{margin:8px 0 0;font-size:15px;line-height:1.45;color:var(--fg2)}.bt-msg:empty{display:none}.bt-msg.erro{color:var(--fg);padding:8px 12px;border-radius:10px;background:color-mix(in srgb,var(--ouro) 24%,var(--surface))}' +
  '.bt-conf{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;margin:16px 0}.bt-conf label:not(.bt-chk),.bt-regra label,.bt-cmp{display:flex;flex-direction:column;gap:6px;font-size:17px;font-weight:700;line-height:1.2;color:var(--fg)}.bt select,.bt input[type=text],.bt input[type=number]{height:44px;padding:0 10px;border:1px solid var(--bl);border-radius:10px;background:var(--surface);color:var(--fg);font-size:16px;min-width:0}.bt input[type=number]{width:84px}' +
  '.bt-partes .bt-conf{display:grid;grid-template-columns:75px 52px minmax(0,1.3fr) minmax(0,1fr);gap:6px;margin:12px 0 10px}.bt-partes .bt-conf label,.bt-partes .bt-conf .bt-ambb{gap:4px;min-width:0;font-size:15px}.bt-partes .bt-conf select,.bt-partes .bt-conf input[type=number],.bt-partes .bt-conf .bt-ambb b{width:100%;height:42px;padding:0 4px 0 6px}.bt-partes .bt-ambb b{justify-content:space-between;gap:4px}' +
  '.bt-parte{position:relative;padding:8px 0}.bt-parte.liga::before{content:"";position:absolute;left:19px;top:28px;bottom:-28px;width:2px;background:linear-gradient(var(--ouro),var(--azl))}.bt-pc{position:relative;display:flex;align-items:center;margin-bottom:6px}.bt-pc .bt-ib{width:40px}.bt-no{flex:none;width:40px;height:40px;padding:0;border:1.5px solid var(--ouro);border-radius:50%;background:var(--bg);color:var(--ourot)!important;font-size:13px}.bt-no.on{background:var(--ourog);color:var(--tinta)!important}.bt-pn{flex:1;min-width:0;padding-left:10px}.bt-pn input[type=text]{display:block;width:100%;height:26px;padding:0;border:0;border-radius:4px;background:transparent;font:400 20px/26px var(--marca);text-overflow:ellipsis}.bt-seq{display:block;max-width:100%;padding:0 0 2px;border:0;background:none;color:var(--fg2)!important;font-size:15px;line-height:20px;text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.bt-abre::before{content:"";display:block;width:9px;height:9px;margin:-5px auto 0;border:solid var(--fg2);border-width:0 2px 2px 0;transform:rotate(45deg)}.bt-abre[aria-expanded=true]::before{margin-top:5px;border-color:var(--ourot);transform:rotate(-135deg)}' +
  '.bt-blocos{position:relative;display:grid;grid-template-columns:repeat(auto-fill,minmax(108px,1fr));gap:6px}.bt-blocos>.bt-novo{grid-column:1/-1}.bt-bl,.bt-rq{height:108px;border:0;border-radius:6px;background:var(--surface);overflow:hidden}.bt-bl{display:flex;flex-direction:column;min-width:0;box-shadow:inset 0 2px var(--ouro)}.bt-bl.sel{box-shadow:inset 0 2px var(--ouro),0 0 0 2px var(--ouro)}.bt-bl.agora{background:color-mix(in srgb,var(--ouro) 28%,var(--surface))}.bt-ab{flex:1;min-width:0;min-height:0;padding:10px 9px 0;border:0;background:none;text-align:left}.bt-blocos .bt-mini{height:28px}.bt-ab b,.bt-rq b{display:block;margin-top:5px;font-size:15px;line-height:19px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.bt-xs{flex:none;display:flex;align-items:center;height:40px;background:var(--qt);color:#fff}.bt-xs button{flex:1;height:40px;padding:0;border:0;background:none;font-size:13px}.bt .bt-xs i{color:#fff}.bt-xs b{flex:none;min-width:38px;text-align:center;font-size:19px;font-weight:800;font-variant-numeric:tabular-nums}.bt-rq{padding:10px 9px 0;background:var(--az);text-align:left;box-shadow:inset 0 2px var(--azl);display:flex;flex-direction:column}.bt-rq.sel{box-shadow:0 0 0 2px var(--ouro)}.bt-rq.vazio{align-items:center;justify-content:center;padding:0;background:none;border:1px dashed var(--azl);box-shadow:none;color:var(--fg2)}.bt-fim{margin:20px 0 0;padding:16px 0 0;border-top:1px solid var(--bl)}.bt-fim .bt-pri{width:100%;min-height:52px;font-size:17px}.bt-fim p{margin:8px 0 0;font-size:15px;line-height:1.4;color:var(--fg2)}.bt-sair{z-index:20}.bt-sair h3{margin:8px 0 0;font:400 20px var(--marca)}.bt-sair .bt-lk{margin:10px auto 0}.bt-cr{display:flex;align-items:center;gap:12px;margin-top:12px}.bt-cr span{flex:1;min-width:0}.bt-cr b{display:block;font-size:17px;line-height:1.2}.bt-cr small{font-size:15px;line-height:1.3;color:var(--fg2)}.bt-cr select{flex:none;width:84px}.bt-conf label i{display:none;font-style:normal}' +
  '.bt-pa{position:relative;margin-top:4px;padding:10px;border-radius:10px;background:var(--surface)}.bt-pa select{background:var(--bg)}.bt-pb{display:flex;gap:8px;margin-top:10px}.bt-pb .bt-sec{flex:1;padding:0 6px}' +
  '.bt-mini{display:block;width:100%;height:20px;overflow:visible}.bt-mini rect{fill:var(--ourot)}.bt-mini path{stroke:var(--bl);stroke-width:1;vector-effect:non-scaling-stroke}.bt-x{display:flex;align-items:center;font-size:16px}.bt-x span{min-width:104px;text-align:center;white-space:nowrap}.bt-x button{width:44px;height:44px;padding:0;border:0;border-radius:10px;background:var(--az)}' +
  '.bt-novo{flex:1;min-height:54px;border:1.5px dashed var(--bl);border-radius:12px;background:transparent;font-size:15px;font-weight:700;color:var(--fg2)}.bt-novo.larga{width:100%;min-height:48px;margin:8px 0 12px}.bt-regra{display:flex;gap:8px}.bt-regra label{flex:1 1 0;min-width:0}.bt-regra select{width:100%}' +
  '.bt-vir{display:flex;align-items:center;gap:8px;margin-top:10px}.bt-vir div{flex:1;min-width:0}.bt-vir b{display:block;font-size:16px;line-height:1.25;overflow-wrap:anywhere}.bt-vir button{flex:none;padding:0 11px}.bt-vir span{font-size:15px;color:var(--fg2)}.bt-chk{display:flex;align-items:center;gap:10px;min-height:44px;font-size:16px}.bt-chk input{width:20px;height:20px;accent-color:var(--ouro)}.bt-lk{display:block;min-height:44px;padding:0;border:0;background:none;color:var(--ourot)!important;font-size:16px;font-weight:700;text-decoration:underline;text-underline-offset:3px}.bt-cred{margin:16px 0 0;font-size:12px;line-height:1.45;color:var(--fg2)}' +
  '.bt-enome{display:flex;gap:8px;margin-top:16px}.bt-enome input{flex:1;min-width:0;font-weight:800;font-size:18px!important}.bt-uso{margin:8px 0 0;font-size:15px;color:var(--fg2)}.bt-palco{position:relative;margin:12px auto 0;border-radius:20px;overflow:hidden;background:linear-gradient(#1b1c20,#33363e 78%,#25272d)}.bt-palco .bt-kit{max-width:500px;margin:0 auto;padding:10px 6px 4px;overflow:visible}.bt-kit{display:block;width:100%;height:auto;touch-action:manipulation;user-select:none;-webkit-user-select:none}' +
  '.bt-luz{fill:#f3d39a;opacity:.07}.bt-ch{fill:#08090b;opacity:.55}.bt-es{fill:none;stroke:#c3a26a;stroke-width:3;stroke-linecap:round;opacity:.75}.bt-p{cursor:pointer;outline-offset:-4px}.bt-mv{transform-box:fill-box;transform-origin:center}.bt-cs{fill:#33429c}.bt-fe{fill:none;stroke:#e9c98d;stroke-width:3;opacity:.85}.bt-ar{fill:none;stroke:#e0b468;stroke-width:4}.bt-pl{fill:#f6ecd9;stroke:#e0b468;stroke-width:4;transition:fill .12s}.bt-sim{fill:#2b3377}.bt-cz{fill:none;stroke:#b0762f;stroke-width:4.500;stroke-linecap:round}.bt-pr{fill:#ecb950;stroke:#a87426;stroke-width:1.5;transition:fill .12s}.bt-sv{fill:none;stroke:#b9832b;stroke-width:1.2}.bt-cu{fill:#b9832b}.bt-zn{fill:transparent}.bt-dica{stroke:#f3d39a;stroke-width:2;fill:none}' +
  '.bt-nd{fill:#141518;stroke:#fff;stroke-width:1.5}.bt-nt{fill:#fff;font:800 14px var(--fd,var(--font,sans-serif));text-anchor:middle;pointer-events:none}.bt-p.on .bt-pl{fill:#ffd36b;transition:none}.bt-p.on .bt-pr{fill:#fff0b8;transition:none}.bt-p.on .bt-nd{fill:#a86400}' +
  '.bt-fer{display:flex;gap:6px;margin-top:8px}.bt-gr span{display:inline-block;width:12px;height:12px;margin-right:8px;border-radius:50%;background:#e03b3b;vertical-align:-1px}.bt-gr.on{border-color:#e03b3b;box-shadow:inset 0 0 0 1px #e03b3b}.bt-seg{display:flex;border:1px solid var(--bl);border-radius:12px;overflow:hidden;background:var(--surface)}.bt-seg button{flex:1;min-height:44px;padding:0 8px;border:0;background:none;font-size:15px;font-weight:600;display:flex;align-items:center;justify-content:center;gap:6px}.bt-seg button+button{border-left:1px solid var(--bl)}.bt-seg [aria-pressed=true]{background:var(--az);color:var(--ourot);font-weight:800;box-shadow:inset 0 -3px var(--ouro)}' +
  '.bt-rolo{--alt:clamp(34px,calc((100vh - 338px)/10),48px);--alt:clamp(34px,calc((100dvh - 338px)/10),48px);--col:60px;--min:15px;margin:6px -8px 0;overflow-x:auto}.bt-lin{display:grid;grid-template-columns:var(--col) repeat(var(--n),minmax(var(--min),1fr));align-items:stretch}.bt-reg{font-size:15px;color:var(--fg2)}.bt-grade.fina{--min:20px;min-width:max-content}.bt-col{align-items:center}.bt-col>span{flex:1;font-size:16px;font-weight:700}.bt-col .bt-seg button{min-width:52px}.bt-grade.zoom{--min:30px;min-width:max-content}.bt-reg span[data-i]{grid-column:span 2;text-align:left;padding-left:4px}.bt-reg span{text-align:center;padding:1px 0;line-height:22px}.bt-reg .t{font-weight:800;color:var(--fg)}.bt-reg .agora{color:var(--ourot);font-weight:800}' +
  '.bt-rot{position:sticky;left:0;z-index:2;display:flex;align-items:center;gap:4px;height:var(--alt);padding:0 3px 0 0;border:0;background:var(--bg);text-align:left;font-size:15px;line-height:1.1}.bt-rot .lg{display:none}.bt-rot b{flex:none;width:20px;text-align:center;font-size:14px}.bt-lin.sel .bt-rot{color:var(--ourot)}.bt-cd{min-width:0;height:var(--alt);display:flex;flex-direction:column;border-left:2px solid var(--bl);border-bottom:1px solid var(--bl)}.bt-cd.t{border-left:2px solid var(--fg2)}.bt-cd.ct2{border-left:1px dashed var(--bl)}.bt-c{position:relative;flex:1 1 0;min-height:0;width:100%;padding:0;border:0;background:transparent}.bt-c.seg{border-top:1px dashed var(--bl)}.bt-c .bt-f{position:absolute;inset:1px;border-radius:4px}.bt-lin[data-p]:nth-child(2) .bt-cd{border-top:1px solid var(--bl)}.bt-lin.sel .bt-cd{background:color-mix(in srgb,var(--az) 60%,var(--bg))}.bt-leg{position:sticky;left:0;z-index:2;display:flex;gap:4px;padding:1px 4px 3px 0!important;background:var(--bg)}.bt-leg i{flex:1;min-width:0;border-radius:4px;font-style:normal;font-size:13px;font-weight:800;line-height:20px;text-align:center;color:#141518;background:#d99a22}.bt-leg i+i{background:#5a9cf0}.bt-leg .agora{color:#141518!important;box-shadow:0 0 0 2px var(--fg)}.bt-oito{flex:none}.bt-oito button{padding:0 9px!important;white-space:nowrap}.bt-det{flex:none;padding:0 10px}.bt-det[aria-pressed=true]{border-color:var(--ouro);color:var(--ourot);box-shadow:inset 0 0 0 1px var(--ouro)}.bt-c.agora{background:color-mix(in srgb,var(--ouro) 22%,transparent)!important}@media(hover:hover){.bt-c:hover{background:color-mix(in srgb,var(--fg) 9%,transparent)}}' +
  '.bt{--qt:#33449c;--a1:#806126;--a2:#d99a22;--a3:#ffd884;--b1:#37568f;--b2:#5a9cf0;--b3:#b5dbff}[data-theme="claro"] .bt{--qt:#2b3a8c;--a1:#f3d492;--a2:#dd9a1c;--a3:#925a00;--b1:#b9d3f7;--b2:#4a8be0;--b3:#164f9e}.bt-f{display:block}.bt-f.f1{background:var(--a1)}.bt-f.f2{background:var(--a2)}.bt-f.f3{background:var(--a3)}.bt-c.seg .f1{background:var(--b1)}.bt-c.seg .f2{background:var(--b2)}.bt-c.seg .f3{background:var(--b3)}.bt-forca .bt-f{flex:none;width:14px;height:18px;border-radius:4px}.bt-forca{flex:1}.bt-forca button{padding:0 2px!important;gap:5px!important}' +
  '.bt-rep{display:flex;align-items:center;gap:8px;margin:4px 0 16px}.bt-rep label{flex:1;line-height:1.25}.bt-rep button{flex:none;line-height:1.2}.bt-rep small{display:block;max-width:130px;overflow:hidden;text-overflow:ellipsis;font-size:13px;font-weight:400;color:var(--fg2)}.bt-chk input{flex:none}.bt-minha{margin:0 0 6px;font-size:15px;line-height:1.3;color:var(--fg2)}.bt-minha .bt-lk{display:inline;min-height:32px;font-size:15px}.bt-dica{margin:8px 0 0;font-size:15px;line-height:1.3;color:var(--fg2)}.bt-virs{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:10px;padding:10px 12px;border:1px solid var(--bl);border-radius:16px}.bt-virs.on{border-color:var(--ouro);box-shadow:inset 0 0 0 1px var(--ouro)}.bt-virs div{flex:1 1 130px;min-width:0}.bt-virs.on div{flex-basis:100%}.bt-virs.on button{flex:1}.bt-virs b{display:block;font-size:17px;line-height:1.2}.bt-virs span{font-size:15px;line-height:1.3;color:var(--fg2)}.bt-virs button{padding:0 12px}.bt-rot{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}.bt-rot.segura{background:linear-gradient(var(--ouro),var(--ouro)) 0 100%/0 3px no-repeat var(--bg);animation:btSegura 1s linear forwards}@keyframes btSegura{to{background-size:100% 3px}}.bt-pop{position:fixed;z-index:30;width:236px;padding:12px;border:1px solid var(--ouro);border-radius:16px;background:var(--bg);box-shadow:0 10px 30px rgba(0,0,0,.45)}.bt-pop[hidden]{display:none}.bt-pop b{display:block;margin:0 0 8px;font-size:17px}.bt-pop div{display:grid;gap:6px}.bt-pop button{min-height:44px;padding:0 12px;border:1px solid var(--bl);border-radius:10px;background:var(--surface);font-size:16px;font-weight:700;text-align:left}.bt-vz{padding:48px 0;text-align:center;color:var(--fg2)}' +
  '.bt-jt{margin:0 0 8px}.bt-jt>.bt-sec{width:100%}.bt-jt .bt-seg{margin-top:6px}.bt-jt .bt-seg button{padding:0 4px}.bt-jt>.bt-sec i{margin-right:6px}.bt-jtx{margin:6px 0 0;font-size:15px;line-height:1.35;color:var(--fg2)}.bt-jtx:empty{display:none}.bt-fxl.agora{background:color-mix(in srgb,var(--ouro) 20%,transparent)}.bt-fxb{width:100%;min-height:44px;margin:0 0 8px}.bt-fxt{margin:8px 0 16px;font-size:16px;line-height:1.45}.bt-fxg{display:flex;align-items:center;justify-content:center;width:100%;min-height:52px;margin-top:12px;cursor:pointer;position:relative}.bt-fxg input{position:absolute;inset:0;opacity:0;width:100%;cursor:pointer}.bt-fxg:focus-within{outline:2px solid var(--ourot);outline-offset:2px}.bt-fx .bt-prog{position:static;width:100%;height:10px;margin:0 0 24px;accent-color:var(--ouro)}.bt-fx .bt-fxl{flex-wrap:wrap;padding:12px 0}.bt-fxl div{flex:1 1 100%!important}.bt-fx .bt-fxl b{font:400 19px/1.25 var(--marca)}.bt-fx .bt-fxl span{font-size:15px}.bt-fxo{flex:1}.bt-fxo i{margin-right:6px}.bt-fxo.on{border-color:var(--ourot);box-shadow:inset 0 0 0 1px var(--ourot)}.bt-fxa>div{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:12px 0}.bt-fxa>div b{grid-column:1/-1;font-size:17px}.bt-fxa .bt-sec{padding:0 6px}.bt-fxp{position:sticky;bottom:calc(-24px - env(safe-area-inset-bottom));margin:16px -16px 0;padding:4px 16px 8px;background:var(--bg);border-top:1px solid var(--bl)}.bt-fxp .bt-fxt{margin:8px 0 4px;font-size:15px;color:var(--fg2)}@media(min-width:560px){.bt-fxl div{flex:1 1 200px!important}.bt-fxo{flex:0 0 auto}}' +
  '.bt-folha{position:fixed;inset:0;z-index:10;display:flex;align-items:flex-end;justify-content:center;background:rgba(0,0,0,.6)}.bt-fx{width:100%;max-width:640px;max-height:88%;overflow-y:auto;padding:12px 16px calc(24px + env(safe-area-inset-bottom));border-radius:18px 18px 0 0;background:var(--bg)}.bt-fc{display:flex;align-items:center}.bt-fc h3{flex:1;margin:0;font:400 19px var(--marca);letter-spacing:.03em}.bt-fx h4{margin:16px 0 0;font-size:16px;color:var(--fg2)}.bt-fx ul{list-style:none;margin:0;padding:0}.bt-fx li{display:flex;align-items:center;gap:10px;min-height:64px;border-bottom:1px solid var(--bl)}.bt-fx li div{flex:1;min-width:0}.bt-fx li b{display:block;font-size:15px;line-height:1.3}.bt-fx li span{display:block;font-size:14px;line-height:1.3;color:var(--fg2)}.bt-fx .bt-mini{flex:none;width:84px;height:32px}.bt-ov{flex:none;width:44px;height:44px;border:0;border-radius:50%;background:var(--az);color:var(--ourot)!important}.bt-ov.on{background:var(--ourog);color:var(--tinta)!important}' +
  '.bt-toc{max-width:560px}.bt-toc .bt-palco{margin-top:8px}.bt-conta{position:absolute;inset:0;display:grid;place-items:center;font-size:120px;font-weight:800;color:#fff;-webkit-text-stroke:10px #141518;paint-order:stroke fill;pointer-events:none}.bt-tempos{display:flex;gap:6px;margin:8px 0 10px}.bt-tempos span{flex:1;height:8px;border-radius:4px;background:var(--bl)}.bt-tempos .on{background:var(--ourot)}' +
  '.bt-toc .bt-palco{--r:var(--r0);height:clamp(80px,calc(100vh - 274px - var(--r)*68px),min(58vw,330px));height:clamp(80px,calc(100dvh - 274px - var(--r)*68px),min(58vw,330px))}.bt-toc .bt-kit{height:100%;max-width:none;padding:6px}' +
  '.bt-lista{display:flex;flex-wrap:wrap;gap:8px}.bt-pt{--k:var(--k0);position:relative;overflow:hidden;flex:1 1 calc((100% - (var(--k) - 1)*8px)/var(--k) - .1px);min-width:0;min-height:60px;padding:7px 6px 9px;border:1px solid var(--bl);border-radius:12px;background:var(--surface);text-align:center}.bt-pt b{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere;font:400 18px/1.15 var(--marca)}.bt-pt small{display:block;margin-top:3px;font-size:14px;line-height:1.2;color:var(--fg2);white-space:nowrap}.bt-rg{margin:8px 0 0;font-size:15px;line-height:1.3;text-align:center;color:var(--fg2)}@media(max-width:519px){.bt-pt.longo b{font-size:15.5px;line-height:1.3}.bt-pt.longo2 b{font-size:13px;line-height:1.55}}@media(min-width:520px){.bt-toc .bt-palco{--r:var(--r1)}.bt-pt{--k:var(--k1)}.bt-pt b{font-size:20px}}@media(min-width:820px){.bt-toc{max-width:800px}.bt-toc .bt-palco{--r:var(--r2)}.bt-pt{--k:var(--k2)}}.bt-pt.esc{border-color:var(--fg2)}.bt-pt.soa{background:var(--ourog);border-color:transparent;color:var(--tinta)}.bt-pt.soa small{color:var(--tinta);font-weight:700}.bt-pt.fila{border-color:var(--ourot);box-shadow:inset 0 0 0 1px var(--ourot)}.bt-pt.fila small{color:var(--ourot);font-weight:700}.bt-prog{position:absolute;left:0;bottom:0;height:5px;width:100%;background:#2b1d00;transform-origin:left;transform:scaleX(var(--p,0))}' +
  '.bt-troca{margin-top:14px;font-size:17px;font-weight:700}.bt-troca .bt-seg{margin-top:6px;color:var(--fg)}.bt-bpm{display:flex;align-items:center;font-size:14px}.bt-bpm b{font-size:20px}.bt-vol{flex:1 1 140px}.bt-vol input{width:100%;height:28px;accent-color:var(--ouro)}.bt-pe{color:var(--fg);text-align:left;font-size:16px;letter-spacing:0;position:sticky;z-index:4;bottom:calc(-24px - env(safe-area-inset-bottom));display:flex;gap:8px;margin:16px -16px 0;padding:12px 16px calc(12px + env(safe-area-inset-bottom));background:var(--bg);border-top:1px solid var(--bl)}.bt-pe .bt-pri{flex:2;min-height:52px;font-size:17px}.bt-pe .bt-sec{flex:1}.bt .bt-pe button i{color:inherit}' +
  '.bt-vel{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:end;gap:6px 8px;margin-top:14px}.bt-vel>label:first-child{grid-column:1/3;font-size:17px;font-weight:700;line-height:1.2}.bt-velc{grid-area:2/1;display:flex;align-items:center;border:1px solid var(--bl);border-radius:12px;background:var(--surface)}.bt-velc input{flex:1;min-width:0;height:42px;accent-color:var(--ouro)}.bt-velc output{flex:1;min-width:82px;text-align:center;font-size:15px;white-space:nowrap}.bt-velc output b{font-size:22px;font-variant-numeric:tabular-nums}.bt-velc .bt-ib{height:42px}.bt-vel>.bt-sec{grid-area:2/2;width:84px;padding:0 6px;font-size:15px;line-height:1.1;white-space:normal}@media(max-width:979px){.bt-velc input{display:none!important}.bt-velc output{order:1;min-width:0;font-size:12px;line-height:1.1}.bt-velc output b{display:block;font-size:20px}.bt-velc .bt-ib{width:42px}.bt-velc .bt-ib:last-of-type{order:2}.bt-rot{flex-direction:column;justify-content:center;gap:0!important;padding:0!important;font-size:13px!important;letter-spacing:-.03em}.bt-rot b{width:auto!important;font-size:12px!important;line-height:1.1}.bt-ed .bt-palco{display:none}.bt-ed .bt-palco.grava{display:block;height:190px;margin-top:8px}.bt-ed .bt-palco .bt-kit{height:100%;padding:4px}.bt-enome{margin-top:8px}}@media(min-width:980px){.bt-velc output{flex:none;order:3}.bt-vel>.bt-sec{width:auto;padding:0 14px}}' +
  '.bt-ambb{display:flex;flex-direction:column;gap:6px;align-items:stretch;padding:0;border:0;background:none;text-align:left;font-size:17px;line-height:1.2}.bt-ambb span{font-weight:700}.bt-ambb b{display:flex;align-items:center;gap:10px;height:44px;padding:0 12px;border:1px solid var(--bl);border-radius:10px;background:var(--surface);font-size:16px;font-weight:400}.bt-ambb b::after{content:"";width:8px;height:8px;border:solid var(--ourot);border-width:0 2px 2px 0;transform:translateY(-2px) rotate(45deg)}.bt-ambb[aria-expanded=true] b::after{transform:translateY(2px) rotate(-135deg)}' +
  '.bt-amb{margin:0 0 16px;padding:12px;border:1px solid var(--bl);border-radius:16px}.bt-ambcx .bt-amb{margin:12px 0 0}.bt-ambed .bt-amb{margin:16px 0 0}.bt-amb h3{margin:0 0 8px;font-size:17px;line-height:1.2}.bt-amb .bt-seg button{padding:0 4px}.bt-fd{display:grid;grid-template-columns:92px 1fr 46px;align-items:center;gap:8px;min-height:44px;margin-top:4px;font-size:16px}.bt-fd input{width:100%;min-width:0;height:36px;margin:0;accent-color:var(--ouro);touch-action:pan-y}.bt-fd output{text-align:right;font-weight:700;font-variant-numeric:tabular-nums}@media(min-width:980px){#btEditor .bt-conf .bt-ambb,#btEditor .bt-partes>.bt-amb{display:none}}' +
  '#btBarra{position:fixed;z-index:170;left:50%;transform:translateX(-50%);bottom:calc(84px + env(safe-area-inset-bottom));display:flex;align-items:center;max-width:calc(100% - 24px);border-radius:14px;border:1px solid #f5b83d;background:#22242a;color:#fff;box-shadow:0 6px 18px rgba(0,0,0,.35)}#btBarra button{height:48px;border:0;background:none;color:#fff;font:700 15px var(--fd,sans-serif);cursor:pointer}.bt-bv{display:flex;align-items:center;gap:10px;padding:0 4px 0 16px;min-width:0}.bt-bv span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
  '@media(max-width:979px){.bt-tit h2{font-size:16px;letter-spacing:.02em}#btEditor[data-v=partes] .bt-ed,#btEditor[data-v=ritmo] .bt-partes,#btEditor[data-v=ritmo] .bt-fim{display:none}#btEditor [data-a=cancelar]{display:none}}@media(min-width:980px){.bt-partes .bt-conf{grid-template-columns:auto 72px minmax(0,1fr)!important}.bt-conf label i{display:inline}.bt-fim{display:flex;align-items:center;gap:20px}.bt-fim .bt-pri{flex:none;width:auto;padding:0 32px}.bt-fim p{margin:0}.bt-meio{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);gap:32px}.bt-ed{position:sticky;top:62px;align-self:start}.bt-ed .bt-palco{height:clamp(110px,calc(100vh - 684px),240px)}.bt-ed .bt-palco .bt-kit{height:100%;padding:6px}.bt-ed .bt-luz{display:none}.bt-enome{margin-top:12px}.bt-rolo{--alt:38px;--col:132px;margin:6px 0 0}.bt-rot .lg{display:inline}.bt-rot .ct{display:none}.bt-det{display:none}.bt-ed .bt-pe{margin:16px 0 0;padding-left:0;padding-right:0}#btBarra{bottom:20px}.bt-folha{align-items:center}.bt-fx{border-radius:18px}}';
  document.head.appendChild(s);
}
window.USCBateria = {abrirEditor:abrirEditor, abrirTocador:abrirTocador, parar:pararTudo, tocando:tocando, seguir:seguir, tem:tem, resumo:resumo, ler:ler, exemplo:exemplo, faixaDoMultitrack:faixaDoMultitrack, _M:M, _teste:function(){ return {E:E, P:P, prox:proxCompasso, par:gPar, fila:jtFila, gravar:gravar, ler:ler}; }};
})();
