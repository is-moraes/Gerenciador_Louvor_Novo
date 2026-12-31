/* ══ BATERIA A PARTIR DA FAIXA (12/2026) — ouve a faixa separada da bateria e monta um RASCUNHO no formato da Bateria Automática.
   Roda num Worker (não trava a tela), tudo no aparelho: nada é enviado. Só baixa quando a pessoa usa "Criar a partir do Multitrack".
   Entrada: {x:Float32Array mono a 44100 Hz, op:{c:'4/4', bpm:0 ou a velocidade da música, fase:tempos a mover, firme:true quando a pessoa escolheu a velocidade}}
   Saída:   {dados:{v, c, kit, ritmos, linhas}, bpm, trechos:[{t, fim, comp}], seguro}
   Caminho: energia por faixa de frequência > pulso (programação dinâmica) > ataques em cada casa > peça de cada ataque
   > onde está o tempo 1 > trechos parecidos > ritmo mais comum e repique de cada trecho. ══ */
(function(G){
'use strict';
var SR = 44100;
/* n = casas por compasso, b = casas por tempo do BPM (iguais às do bateria.js), cx = casas onde a caixa costuma cair, lag = pulsos que se repetem */
var COMP = {
  '4/4':{n:16, b:4, cx:[4, 12], bu:[0, 8], lag:[2, 4, 8, 16, 32, 64], c:92},
  '3/4':{n:12, b:4, cx:[4, 8], bu:[0], lag:[2, 6, 12, 24, 48], c:92},
  '2/4':{n:8, b:4, cx:[4], bu:[0], lag:[2, 4, 8, 16, 32], c:92},
  '6/8':{n:12, b:2, cx:[6], bu:[0], lag:[1, 3, 6, 12, 24, 48], c:150},
  '4/8':{n:8, b:2, cx:[4], bu:[0], lag:[1, 2, 4, 8, 16, 32], c:150},
  '6/4':{n:24, b:4, cx:[8, 20], bu:[0, 12], lag:[2, 6, 12, 24, 48], c:92}};
var PE = ['bumbo', 'caixa', 'aro', 'chimbal', 'conducao', 'ataque', 'tom1', 'tom2', 'surdo'];
var PESO = [3, 3, 1.5, .7, .7, .5, 1.2, 1.2, 1.2];
/* nível típico (98%) dos ataques em cada faixa de frequência na gravação usada para acertar os limites */
var REF = {gr:-12, co:-11, es:-17, br:-27};

function fftPlano(N){
  var rev = new Uint32Array(N), lg = Math.log2(N), cs = new Float64Array(N / 2), sn = new Float64Array(N / 2), i, w = new Float64Array(N), s = 0;
  for(i = 0; i < N; i++){ var r = 0; for(var k = 0; k < lg; k++) if(i >> k & 1) r |= 1 << (lg - 1 - k); rev[i] = r; w[i] = .5 - .5 * Math.cos(2 * Math.PI * i / N); s += w[i]; }
  for(i = 0; i < N / 2; i++){ cs[i] = Math.cos(2 * Math.PI * i / N); sn[i] = -Math.sin(2 * Math.PI * i / N); }
  for(i = 0; i < N; i++) w[i] /= s;
  return {N:N, w:w, vai:function(re, im){
    var a, b, t, m, j, h;
    for(j = 0; j < N; j++){ b = rev[j]; if(b > j){ t = re[j]; re[j] = re[b]; re[b] = t; t = im[j]; im[j] = im[b]; im[b] = t; } }
    for(m = 2; m <= N; m <<= 1){ h = m >> 1; var pas = N / m; for(a = 0; a < N; a += m) for(j = 0; j < h; j++){ var c = cs[j * pas], d = sn[j * pas], u = a + j, v = u + h, x = re[v] * c - im[v] * d, y = re[v] * d + im[v] * c; re[v] = re[u] - x; im[v] = im[u] - y; re[u] += x; im[u] += y; } }
  }};
}
/* energia de cada faixa de frequência, quadro a quadro (dois quadros por FFT) */
function bandas(x, N, H, faixas, prog){
  var P = fftPlano(N), nq = Math.max(0, Math.floor((x.length - N) / H) + 1), out = faixas.map(function(){ return new Float32Array(nq); }), re = new Float64Array(N), im = new Float64Array(N);
  var lim = faixas.map(function(f){ return [Math.ceil(f[0] * N / SR), Math.ceil(f[1] * N / SR)]; });
  for(var q = 0; q < nq; q += 2){
    var a = q * H, b = a + H, dois = q + 1 < nq, i;
    for(i = 0; i < N; i++){ re[i] = x[a + i] * P.w[i]; im[i] = dois ? x[b + i] * P.w[i] : 0; }
    P.vai(re, im);
    for(var f = 0; f < lim.length; f++){ var s1 = 0, s2 = 0; for(var k = lim[f][0]; k < lim[f][1]; k++){ var m = (N - k) % N, r1 = re[k] + re[m], i1 = im[k] - im[m], r2 = im[k] + im[m], i2 = re[m] - re[k]; s1 += r1 * r1 + i1 * i1; s2 += r2 * r2 + i2 * i2; } out[f][q] = s1 / 4; if(dois) out[f][q + 1] = s2 / 4; }
    if(prog && q % 2000 === 0) prog(q / nq);
  }
  return out;
}
function db(e, s){ var o = new Float32Array(e.length); for(var i = 0; i < e.length; i++) o[i] = 10 * Math.log10(e[i] + 1e-9) + (s || 0); return o; }
function pct(a, p){ var b = Float32Array.from(a).sort(); if(!b.length) return 0; var k = (b.length - 1) * p, i = Math.floor(k); return b[i] + ((b[i + 1] === undefined ? b[i] : b[i + 1]) - b[i]) * (k - i); }
function maxEm(e, a, b){ var m = -1e9; for(var i = Math.max(0, a); i < b && i < e.length; i++) if(e[i] > m) m = e[i]; return m; }

/* 1. o que não depende de velocidade nem de compasso */
function ouvir(x, prog){
  var S = bandas(x, 2048, 441, [[35, 110], [110, 250], [250, 900], [900, 3000], [5000, 16000]], function(p){ prog(p * .35); });
  var n = S[0].length, nov = new Float32Array(n);
  S.forEach(function(b){ var r = Math.sqrt(pct(b, .99)) || 1; for(var i = 1; i < n; i++) nov[i] += Math.max(0, Math.sqrt(b[i]) - Math.sqrt(b[i - 1])) / r; });
  var Q = bandas(x, 1024, 220, [[35, 110], [110, 220], [220, 500], [1500, 4000], [8000, 16000], [45, 180]], function(p){ prog(.35 + p * .5); });
  return {x:x, nov:nov, Q:Q};
}
function ataques(e, thr, alt){
  var n = e.length, d = new Float32Array(n), c = [], i;
  for(i = 4; i < n; i++) d[i] = e[i] - Math.min(e[i - 2], e[i - 3], e[i - 4]);
  for(i = 1; i < n - 1; i++) if(d[i] >= thr && d[i] > d[i - 1] && d[i] >= d[i + 1]) c.push(i);
  /* entre picos a menos de 60 ms fica o maior */
  var ord = c.slice().sort(function(a, b){ return d[b] - d[a]; }), fora = new Uint8Array(n), o = [];
  ord.forEach(function(p){ if(fora[p]) return; for(var k = Math.max(0, p - 11); k <= p + 11 && k < n; k++) fora[k] = 1; o.push(p); });
  o.sort(function(a, b){ return a - b; });
  var r = {p:[], l:[]}; o.forEach(function(p){ var l = maxEm(e, p - 1, p + 8); if(l > alt){ r.p.push(p); r.l.push(l); } }); return r;
}

/* 2. velocidade: a música se repete a cada pulso, tempo, compasso, 2 e 4 compassos */
function velocidade(nov, C, dica, firme){
  var n = nov.length, m = 0, i, mx = Math.min(n - 1, 4000), ac = new Float64Array(mx + 1); for(i = 0; i < n; i++) m += nov[i] / n;
  var o = new Float32Array(n); for(i = 0; i < n; i++) o[i] = Math.min(nov[i], 1.5) - m;
  var s = new Float32Array(n); for(i = 1; i < n - 1; i++) s[i] = o[i - 1] * .5 + o[i] + o[i + 1] * .5;
  for(var L = 0; L <= mx; L++){ var t = 0; for(i = L; i < n; i++) t += s[i] * s[i - L]; ac[L] = t; }
  function nota(bpm){ var pul = 6000 / bpm * (C.b === 4 ? .5 : 1), r = 0, k = 0; C.lag.forEach(function(g){ var p = g * pul, a = Math.floor(p); if(a + 1 > mx) return; r += (ac[a] + (ac[a + 1] - ac[a]) * (p - a)) / ac[0]; k++; }); return r / k; }
  function melhor(a, b, pes){ var v = [-9, 0]; for(var q = a; q <= b; q += .1){ var z = nota(q); if(pes) z *= Math.exp(-.5 * Math.pow(Math.log2(q / C.c) / .75, 2)); if(z > v[0]) v = [z, q]; } return v; }
  var g = melhor(C.c * .5, Math.min(250, C.c * 2), true);
  if(dica){ var d = melhor(dica * .94, dica * 1.06); if(firme || d[0] > .6 * nota(g[1])) return d[1]; }
  return g[1];
}
/* 3. onde cai cada pulso (colcheia), deixando a velocidade variar devagar como na gravação */
function pulsos(nov, per){
  var n = nov.length, i, k, ac = new Float64Array(n + 1), o = new Float32Array(n), z = new Float32Array(n); for(i = 0; i < n; i++) ac[i + 1] = ac[i] + nov[i];
  for(i = 0; i < n; i++) o[i] = Math.min(6, nov[i] / ((ac[Math.min(n, i + 200)] - ac[Math.max(0, i - 200)]) / 400 + 1e-3));
  for(i = 2; i < n - 2; i++) z[i] = o[i] + .5 * (o[i - 1] + o[i + 1]) + .25 * (o[i - 2] + o[i + 2]);
  var lo = Math.floor(per * .88), hi = Math.ceil(per * 1.12), pen = [], S = new Float64Array(n), B = new Int32Array(n).fill(-1);
  for(k = lo; k <= hi; k++) pen.push(-250 * Math.pow(Math.log(k / per), 2));
  for(i = 0; i < n; i++){ S[i] = z[i]; if(i < hi) continue; var m = -1e9, q = 0; for(k = lo; k <= hi; k++){ var v = S[i - k] + pen[k - lo]; if(v > m){ m = v; q = k; } } S[i] += m; B[i] = i - q; }
  var f = n - 1; for(i = n - 1; i > n - 1 - per && i >= 0; i--) if(S[i] > S[f]) f = i;
  var r = []; while(f >= 0){ r.push(f); f = B[f]; } r.reverse();
  var g = []; for(i = 0; i < r.length; i++){ g.push(r[i]); g.push(i + 1 < r.length ? (r[i] + r[i + 1]) / 2 : r[i] + per / 2); }
  return g.map(function(v){ return (v * 441 + 1024) / SR; });   /* segundos de cada casa */
}

/* altura (Hz) do som logo depois do ataque: separa bumbo, tons e surdo */
function altura(x, j){
  var a = j * 220 + 700, n = 275, y = new Float32Array(n), i, k; for(i = 0; i < n; i++){ var s = 0; for(k = 0; k < 16; k++) s += x[a + i * 16 + k] || 0; y[i] = s * (.5 - .5 * Math.cos(2 * Math.PI * i / n)); }
  var mb = 0, mf = 0; for(var f = 45; f < 240; f += 1.5){ var w = 2 * Math.PI * f * 16 / SR, c = 2 * Math.cos(w), s1 = 0, s2 = 0; for(i = 0; i < n; i++){ var s0 = y[i] + c * s1 - s2; s2 = s1; s1 = s0; } var p = s1 * s1 + s2 * s2 - c * s1 * s2; if(p > mb){ mb = p; mf = f; } }
  return mf;
}
/* 4. peça de cada ataque, casa a casa */
function pecas(O, g){
  var Q = O.Q, cru = Q.map(function(b){ return db(b); }), A0 = [ataques(cru[0], 8, -70), ataques(cru[2], 8, -66), ataques(cru[3], 7, -64), ataques(cru[4], 6, -72)];
  var dif = [REF.gr - pct(A0[0].l, .98), REF.co - pct(A0[1].l, .98), REF.es - pct(A0[2].l, .98), REF.br - pct(A0[3].l, .98)], med = dif.slice().sort(function(a, b){ return a - b; }); med = (med[1] + med[2]) / 2;
  var aj = dif.map(function(v){ return med + Math.max(-6, Math.min(6, v - med)) * .7; });
  var eg = db(Q[0], aj[0]), el1 = db(Q[1], aj[0]), ec = db(Q[2], aj[1]), es = db(Q[3], aj[2]), eh = db(Q[4], aj[3]), el = db(Q[5], aj[0]);
  var K = g.length, passo = (g[K - 1] - g[0]) / (K - 1);
  function tab(e, thr, alt){ var a = ataques(e, thr, alt), M = new Float32Array(K).fill(-99), k = 0; a.p.forEach(function(p, i){ var t = (p * 220 + 512) / SR; while(k < K - 2 && g[k + 1] <= t) k++; var v = k + (t - g[k]) / (g[k + 1] - g[k] || passo), c = Math.round(v); if(Math.abs(v - c) < .36 && c >= 0 && c < K && a.l[i] > M[c]) M[c] = a.l[i]; }); return M; }
  var T = {G:tab(eg, 8, -40), C:tab(ec, 8, -36), S:tab(es, 7, -34), B:tab(eh, 6, -46), L:tab(el1, 8, -40)};
  function fr(k){ return Math.round((g[Math.max(0, Math.min(K - 1, k))] - 512 / SR) / (220 / SR)); }
  function ev(e, k){ var i = fr(k), m = -1e9, j = 0; for(var q = Math.max(0, i - 5); q < i + 8 && q < e.length; q++) if(e[q] > m){ m = e[q]; j = q; } return j; }
  function dep(e, i, ms){ return e[Math.min(e.length - 1, i + ms / 5)]; }
  var M = PE.map(function(){ return new Int8Array(K); }), chao = new Float32Array(K), v = [], X = [];
  for(var k = 0; k < K; k += 4){ var a = fr(k - 8), b = fr(k + 8); var c = pct(eh.subarray(Math.max(0, a), Math.max(a + 1, b)), .35); for(var z = k; z < k + 4 && z < K; z++) chao[z] = c; }
  for(k = 0; k < K; k++){
    var sn = T.C[k] > -21 && T.S[k] > -36, gl = Math.max(T.G[k], T.L[k]);
    if(sn) M[1][k] = T.C[k] > -14 ? 3 : 2; else if(T.S[k] > (T.G[k] > -23 ? -21 : -28)) M[2][k] = T.S[k] < -25 ? 1 : T.S[k] < -20 ? 2 : 3;
    if(gl > -23){
      var j = ev(el, k), d6 = el[j] - dep(el, j, 60), d12 = el[j] - dep(el, j, 120), f = altura(O.x, j);
      X.push([k, f, d6, d12, T.G[k], T.C[k], T.S[k]]);
      if(d6 >= 11 || d12 >= 15){ if((f < 78 || !sn && f < 135) && T.G[k] > -23) M[0][k] = T.G[k] > -16 ? 3 : 2; }
      else if(!sn) M[f >= 100 ? 6 : f >= 83 ? 7 : 8][k] = gl > -19 ? 2 : 1;
    } else if(T.G[k] > -31) M[8][k] = -1;
    /* ataque (prato de efeito): o brilho sobe e continua soando */
    var i0 = fr(k), antes = maxEm(eh, i0 - 14, i0 - 4), pico = maxEm(eh, i0, i0 + 60), dep4 = pct(eh.subarray(Math.min(eh.length - 1, i0 + 60), i0 + 90), .5);
    if(T.B[k] > -46 && pico > -44 && pico - antes > 14 && pico - dep4 < 9 && dep4 - antes > 12) M[5][k] = 3;
    else if(T.B[k] > -42 && !(T.S[k] > -22 && T.B[k] < -31)) M[chao[k] > -43 ? 4 : 3][k] = T.B[k] < -33 ? 1 : 2;
  }
  return {M:M, chao:chao, K:K, T:T, X:X, aj:aj};
}
/* 5. trechos: compassos seguidos parecidos entre si. custo = distância à média do trecho + multa por trecho novo */
function vetores(M, n, o, NB){
  var D = PE.length * n, V = []; for(var b = 0; b < NB; b++){ var v = new Float32Array(D); for(var p = 0; p < PE.length; p++) for(var s = 0; s < n; s++) if(M[p][o + b * n + s] > 0) v[p * n + s] = Math.sqrt(PESO[p]); V.push(v); }
  return V;
}
function dist(V, b, i, j){ var D = V[0].length, s = 0, sem = b >= i && b < j && j - i > 1; for(var d = 0; d < D; d++){ var m = 0; for(var k = i; k < j; k++) if(!sem || k !== b) m += V[k][d]; m /= j - i - (sem ? 1 : 0); var z = V[b][d] - m; s += z * z; } return s; }
function trechos(V, multa){
  var n = V.length, D = V[0].length, S = [new Float64Array(D)], q = [0], i, j, d;
  for(i = 0; i < n; i++){ var a = Float64Array.from(S[i]), t = 0; for(d = 0; d < D; d++){ a[d] += V[i][d]; t += V[i][d] * V[i][d]; } S.push(a); q.push(q[i] + t); }
  var m = [0], pr = [0]; for(j = 1; j <= n; j++){ m[j] = 1e9; for(i = Math.max(0, j - 40); i < j; i++){ var s = 0; for(d = 0; d < D; d++){ var x = S[j][d] - S[i][d]; s += x * x; } var c = m[i] + q[j] - q[i] - s / (j - i) + multa; if(c < m[j]){ m[j] = c; pr[j] = i; } } }
  var o = []; for(j = n; j > 0; j = pr[j]) o.unshift([pr[j], j]); return {c:o, custo:m[n]};
}
/* 6. tempo 1: bumbo no 1, caixa ou aro no 2 e 4 (ou só no 3, nas levadas pela metade), prato de efeito no 1 e trechos que começam junto com o compasso */
function fase(A, C){
  var n = C.n, M = A.M, r = [], K = A.K;
  for(var o = 0; o < n; o += 2){
    var NB = Math.floor((K - o) / n) - 1; if(NB < 2) continue; var s = 0, atq = 0, meia = 0;
    for(var b = 0; b < NB; b++){ var z = o + b * n; var um = (M[0][z] ? 1 : 0) * 1.2 - (M[1][z] ? 1 : 0); s += um; if(C.n === 16) meia += um + (M[1][z + 8] ? 1.8 : 0) - (M[0][z + 8] ? .5 : 0); if(C.bu[1]) s += (M[0][z + C.bu[1]] ? .5 : 0) - (M[1][z + C.bu[1]] ? .5 : 0); C.cx.forEach(function(c){ s += ((M[1][z + c] ? 1.2 : M[2][z + c] ? .6 : 0)) / C.cx.length * 1.5; }); if(M[5][z]) atq++; }
    r.push({o:o, s:Math.max(s, meia) / NB + Math.min(1.5, atq / NB * 4), t:trechos(vetores(M, n, o, NB), 22).custo / NB});
  }
  if(!r.length) return {o:0, seguro:false};
  var mt = Math.min.apply(null, r.map(function(x){ return x.t; })); r.forEach(function(x){ x.f = x.s - (x.t - mt) * .35; }); r.sort(function(a, b){ return b.f - a.f; });
  return {o:r[0].o, seguro:!r[1] || r[0].f - r[1].f > .25, r:r};
}
/* 7. ritmos, passagens e repiques */
function montar(A, C, c, o, g){
  while(o > 0) o -= C.n; var n = C.n, K = A.K, M = A.M.map(function(m){ var x = new Int8Array(K + 3 * n); x.set(m, -o); return x; }), NB = Math.ceil((K - o) / n), ini = 0, i, j;
  function cheio(b){ for(var p = 0; p < 9; p++) for(var s = 0; s < n; s++) if(M[p][b * n + s] > 0) return true; return false; }
  /* grave baixinho só vale como surdo quando não há bumbo nem tons por perto */
  function soma(p, b){ var t = 0; for(var k = Math.max(0, b - 1) * n; k < (b + 2) * n && k < M[p].length; k++) t += M[p][k] > 0 ? 1 : 0; return t; }
  for(i = 0; i < NB; i++){ var livre = !soma(0, i) && !soma(6, i) && !soma(7, i); for(j = i * n; j < (i + 1) * n; j++) if(M[8][j] < 0) M[8][j] = livre ? 1 : 0; }
  while(ini < NB && !cheio(ini)) ini++; while(NB > ini && !cheio(NB - 1)) NB--;
  if(NB - ini < 2) return null;
  var V = vetores(M, n, 0, NB).slice(ini), multa = 22, cut; do { cut = trechos(V, multa).c; multa *= 1.3; } while(cut.length > 12);
  function dd(b, i, j){ return dist(V, b - ini, i - ini, j - ini); } function mediana(a){ a = a.slice().sort(function(x, y){ return x - y; }); return a[a.length >> 1]; }
  cut = cut.map(function(x){ return [x[0] + ini, x[1] + ini]; });
  for(var k = 1; k < cut.length; k++){ i = cut[k][0]; j = cut[k][1]; if(j - i > 4){ var ds = []; for(var b = i; b < j; b++) ds.push(dd(b, i, j)); if(ds[0] > 2.2 * mediana(ds)){ cut[k - 1][1]++; cut[k][0]++; } } }
  var out = []; cut.forEach(function(x){ if(x[1] - x[0] <= 2 && out.length) out[out.length - 1][2] = x[1]; else out.push([x[0], x[1], x[1]]); });
  function oco(x){ var t = 0; for(var b = x[0]; b < x[2]; b++) if(cheio(b)) t++; return t < (x[2] - x[0]) * .4; }
  /* cada casa entra se toca na maioria dos compassos; nos pratos, a cabeça do tempo pede menos e o contratempo pede mais */
  function padrao(bs){
    /* a mão do prato toca uma peça por vez: chimbal e condução contam juntos e ficam na que mais apareceu */
    var nc = [0, 0]; bs.forEach(function(b){ for(var q = b * n; q < (b + 1) * n; q++){ if(M[3][q] > 0) nc[0]++; if(M[4][q] > 0) nc[1]++; } });
    var fica = nc[1] > nc[0] ? 4 : 3, r = {}; PE.forEach(function(p, pi){ var s = ''; if(pi === 7 - fica) return; for(var q = 0; q < n; q++){ var v = bs.map(function(b){ var z = b * n + q; return pi === fica ? Math.max(M[3][z], M[4][z]) : M[pi][z]; }).filter(function(z){ return z > 0; }).sort(); s += v.length / bs.length < (pi === 3 || pi === 4 ? (q % 4 ? .6 : .4) : .5) ? '.' : v[v.length >> 1]; } if(/[123]/.test(s)) r[p] = s; }); return r; }
  function mudo(x){ var bs = []; for(var b = x[0]; b < x[1]; b++) bs.push(b); return oco(x) || !Object.keys(padrao(bs)).length; }
  while(out.length > 1 && mudo(out[out.length - 1])) out.pop(); while(out.length > 1 && mudo(out[0])) out.shift();
  if(out.length > 1 && out[0][2] - out[0][0] <= 2){ out[1][0] = out[0][0]; out.shift(); }
  var rit = [], lin = [], rel = [];
  function novo(nome, p, repete){ if(repete) for(var a = 0; a < rit.length; a++) if(rit[a]._b && JSON.stringify(rit[a].p) === JSON.stringify(p)) return a; rit.push({nome:nome, p:p, _b:repete}); return rit.length - 1; }
  function blocos(l, r, q){ while(q > 0){ var x = Math.min(64, q); l.push({r:r, x:x}); q -= x; } }
  function hora(b){ var k = o + b * n; return k < 0 ? Math.max(0, g[0] + k * (g[8] - g[0]) / 8) : k < K ? g[k] : g[K - 1] + (k - K + 1) * (g[K - 1] - g[K - 9]) / 8; }
  out.forEach(function(x, t){
    var i = x[0], j = x[1], z = x[2], ds = [], b; for(b = i; b < j; b++) ds.push(dd(b, i, j)); var med = mediana(ds), lim = Math.max(2.2 * med, 2), ult = z - 1, tem = z > j || ds[ds.length - 1] > Math.max(1.8 * med, 2);
    var core = []; for(b = i; b < j; b++) if(ds[b - i] <= lim) core.push(b); if(!core.length) core = [i];
    var p = padrao(core), at = p.ataque, fundo = mediana(core.map(function(b){ return A.chao[Math.max(0, Math.min(K - 1, o + b * n + (n >> 1)))]; })); if(fundo > -47 && p.chimbal && !p.conducao){ p.conducao = p.chimbal; delete p.chimbal; }
    /* prato de efeito não se repete em todo compasso: aqui é condução aberta */
    if(at){ var pr = p.conducao ? 'conducao' : p.chimbal ? 'chimbal' : 'conducao', y = p[pr] || ''; p[pr] = at.replace(/./g, function(v, q){ return y[q] > 0 ? y[q] : v > 0 ? 2 : '.'; }); delete p.ataque; }
    var rs = novo('Ritmo ' + (t + 1), p, true), bl = [], b2;
    if(z === j && tem){
      b = ult - 1; while(b > i && ds[b - i] > lim) b--; blocos(bl, rs, b - i + 1); for(b2 = b + 1; b2 < ult; b2++) bl.push({r:novo('Virada ' + (t + 1), padrao([b2])), x:1}); var fim = bl[bl.length - 1]; if(fim && fim.r === rs && fim.x < 64) fim.x++; else bl.push({r:rs, x:1});
    } else { blocos(bl, rs, j - i); for(b2 = j; b2 < z; b2++) bl.push({r:novo('Virada ' + (t + 1), padrao([b2])), x:1}); }
    var vir = tem ? novo('Repique ' + (t + 1), padrao([ult])) : -1;
    lin.push({nome:'Trecho ' + (t + 1), blocos:bl.slice(0, 16), vir:vir, rep:1, prox:t + 1 < out.length ? t + 1 : -1});
    var tb = []; for(b = i; b <= z; b++) tb.push(+Math.max(0, hora(b)).toFixed(3)); rel.push({t:hora(i), fim:hora(z), comp:z - i, tb:tb});   /* tb = início de cada compasso na gravação, em segundos */
  });
  var bs = hora(out[out.length - 1][2]) - hora(out[0][0]), q = out[out.length - 1][2] - out[0][0];
  rit.forEach(function(r){ delete r._b; });
  return {dados:{v:1, c:c, kit:'poprock', ritmos:rit, linhas:lin}, trechos:rel, bpm:Math.max(30, Math.min(250, Math.round(60 * q * n / C.b / bs)))};
}
/* velocidade contada em dobro: a caixa, que cai a cada PCX casas, aparece só uma vez a cada duas voltas. Dobrar a velocidade dobra os compassos da música */
var PCX = {'4/4':8, '2/4':8, '4/8':8, '6/8':12};
function emDobro(A, c){
  var p = PCX[c]; if(!p) return false; var h = new Float64Array(p * 2), v = [], i, k, W = p * 16;
  /* por janelas, porque o pulso pode escorregar ao longo da música */
  for(var a = 0; a < A.K; a += W){ h.fill(0); for(k = a; k < a + W && k < A.K; k++) if(A.M[1][k] > 0 || A.M[2][k] > 1) h[(k - a) % (p * 2)]++;
    var m = 0; for(i = 1; i < p * 2; i++) if(h[i] > h[m]) m = i; if(h[m] >= 4) v.push(h[(m + p) % (p * 2)] <= h[m] * .34 ? 1 : 0); }
  return v.length > 0 && v.reduce(function(x, y){ return x + y; }, 0) > v.length * .6;
}
function analisar(O, op){
  var c = COMP[op.c] ? op.c : '4/4', C = COMP[c], v = velocidade(O.nov, C, op.bpm, op.firme), dur = O.x.length / SR, g, A;
  function tenta(){ g = pulsos(O.nov, 6000 / v * (C.b === 4 ? .5 : 1)); return g.length < C.n * 3 ? null : A = pecas(O, g); }
  if(!tenta()) return null;
  if(!op.firme && v > C.c * 1.08 && emDobro(A, c)){ var g0 = g, A0 = A, v0 = v; v = v / 2; if(!tenta()){ g = g0; A = A0; v = v0; } }
  var f = fase(A, C), r = montar(A, C, c, f.o + (op.fase || 0) * C.b, g); if(!r) return null;
  /* a bateria montada nunca passa do tempo da faixa: arredondar a velocidade para baixo não pode esticar a música */
  var tot = r.trechos.reduce(function(a, t){ t.fim = Math.min(t.fim, dur); return a + t.comp; }, 0);
  while(r.bpm < 250 && tot * C.n / C.b * 60 / r.bpm > dur) r.bpm++;
  r.dur = dur; r.total = tot * C.n / C.b * 60 / r.bpm; r.seguro = f.seguro; return r;
}
G.USCFaixa = {COMP:COMP, PE:PE, ouvir:ouvir, velocidade:velocidade, pulsos:pulsos, pecas:pecas, ataques:ataques, db:db, pct:pct, fase:fase, analisar:analisar};
/* guarda o que já ouviu, então mudar compasso, velocidade ou tempo 1 responde na hora */
var O = null;
function atende(d, diz){ try{ if(d.x) O = ouvir(d.x, function(p){ diz({p:p}); }); diz({r:analisar(O, d.op)}); }catch(err){ diz({erro:String(err && err.message || err)}); } }
G.USCFaixa.atende = atende;
if(typeof importScripts === 'function'){ G.onmessage = function(e){ atende(e.data, function(m){ G.postMessage(m); }); }; G.postMessage({pronto:1}); }
})(typeof self !== 'undefined' ? self : globalThis);
