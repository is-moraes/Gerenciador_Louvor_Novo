/* =====================================================================
   treino.js — "Mesa de treino": uma Ui24R de mentira dentro do celular
   ---------------------------------------------------------------------
   Serve para testar o Meu Retorno em casa, OUVINDO o resultado no fone:
   o celular toca um multitrack (uma música gerada aqui mesmo ou faixas
   escolhidas pelo músico) e faz a mistura do AUX que está na tela, com
   volume de cada canal, mute, pan (AUX estéreo), volume geral e os 4
   efeitos da mesa (FX1 Reverb, FX2 Delay, FX3 Chorus, FX4 Room).

   Ela fala a mesma "língua" da mesa de verdade: o resto do app chama
   enviar('i.6.aux.0.value', 0.7) etc. e não sabe a diferença. Nada sai
   do celular: não usa Wi-Fi nem manda nada para o gerenciador.
   ===================================================================== */

const TREINO_SR = 32000;        // taxa de amostragem do áudio de treino (leve para o celular)
const TREINO_MAX_S = 90;        // faixas escolhidas: usa só o primeiro 1min30 de cada uma

// dB -> posição do fader (0..1), pela mesma curva da mesa (faderParaDb, em mesa.js)
function treinoFader(db) {
  if (db === -Infinity) return 0;
  let a = 0, b = 1;
  for (let k = 0; k < 30; k++) { const m = (a + b) / 2; if (faderParaDb(m) < db) a = m; else b = m; }
  return Math.round(((a + b) / 2) * 1000) / 1000;
}
function treinoGanho(v) { const db = faderParaDb(Number(v) || 0); return db === -Infinity || db < -99 ? 0 : Math.pow(10, db / 20); }

/* ---------- A música de treino (gerada aqui, sem internet) ----------
   G – D – Em – C, 90 BPM, 16 compassos: 8 de verso (mais calmo) e 8 de refrão. */
const TREINO_BPM = 90;
let _musicaTreino = null;   // gerada uma vez por abertura do app
function gerarMusicaTreino() {
  if (_musicaTreino) return _musicaTreino;
  const sr = TREINO_SR, bpm = TREINO_BPM, tempo = 60 / bpm, compasso = tempo * 4, nComp = 16;
  const dur = compasso * nComp, N = Math.ceil(dur * sr);
  const nova = () => new Float32Array(N);
  const f = { bateria: nova(), baixo: nova(), violao: nova(), guitarra: nova(), tecL: nova(), tecR: nova(), voz: nova(), back: nova(), click: nova() };
  let semente = 7;
  const ruido = () => { semente = (semente * 16807) % 2147483647; return semente / 1073741823.5 - 1; };
  const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
  const somar = (alvo, t0, dur2, fn) => {
    const i0 = Math.max(0, Math.floor(t0 * sr)), n = Math.floor(dur2 * sr);
    for (let i = 0; i < n && i0 + i < N; i++) alvo[i0 + i] += fn(i / sr, i);
  };
  // filtro biquad simples (RBJ) aplicado num pedaço de amostras
  const biquad = (tipo, freq, q) => {
    const w = 2 * Math.PI * freq / sr, al = Math.sin(w) / (2 * q), c = Math.cos(w);
    let b0, b1, b2, a0, a1, a2;
    if (tipo === 'bp') { b0 = al; b1 = 0; b2 = -al; } else { b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2; }
    a0 = 1 + al; a1 = -2 * c; a2 = 1 - al;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    return (x) => { const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; };
  };
  // acordes (notas MIDI) e baixo
  const acordes = [[55, 59, 62, 67], [50, 54, 57, 62], [52, 55, 59, 64], [48, 52, 55, 60]];   // G D Em C
  const raizes = [43, 38, 40, 36];
  // melodia: [nota, duração em tempos] por compasso (verso / refrão)
  const melVerso = [[[71, 2], [69, 2]], [[66, 2], [69, 2]], [[67, 3], [64, 1]], [[64, 2], [67, 2]]];
  const melRefrao = [[[74, 2], [71, 2]], [[74, 2], [76, 2]], [[76, 2], [74, 1], [71, 1]], [[72, 2], [71, 2]]];

  for (let c = 0; c < nComp; c++) {
    const t0 = c * compasso, refrao = c >= 8, k = c % 4, ac = acordes[k];
    // ---- bateria: bumbo, caixa, chimbal (e prato no começo do refrão)
    for (let b = 0; b < 8; b++) {
      const t = t0 + b * tempo / 2;
      somar(f.bateria, t, 0.05, (x) => ruido() * 0.10 * (refrao ? 1 : 0.7) * Math.exp(-x / 0.012));
      if (b === 0 || b === 4 || (refrao && b === 5)) somar(f.bateria, t, 0.25, (x) => 0.9 * Math.sin(2 * Math.PI * (50 + 70 * Math.exp(-x / 0.03)) * x) * Math.exp(-x / 0.09));
      if (b === 2 || b === 6) somar(f.bateria, t, 0.22, (x) => (ruido() * 0.45 + 0.25 * Math.sin(2 * Math.PI * 190 * x)) * Math.exp(-x / 0.06) * (refrao ? 1 : 0.75));
    }
    if (c === 8 || c === 12) somar(f.bateria, t0, 1.8, (x) => ruido() * 0.25 * Math.exp(-x / 0.5));
    // ---- baixo: colcheias na raiz (verso: semínimas)
    const passo = refrao ? tempo / 2 : tempo;
    for (let t = t0; t < t0 + compasso - 1e-6; t += passo) {
      const fr = hz(raizes[k]);
      somar(f.baixo, t, passo * 0.95, (x) => (0.6 * Math.sin(2 * Math.PI * fr * x) + 0.2 * Math.sin(4 * Math.PI * fr * x)) * Math.min(1, x * 200) * Math.exp(-x / 0.6));
    }
    // ---- violão: batida em cada tempo (Karplus-Strong, cordas com pequeno atraso)
    for (let b = 0; b < 4; b++) {
      ac.forEach((nota, j) => {
        const t = t0 + b * tempo + (b % 2 ? (3 - j) : j) * 0.012;
        const per = Math.round(sr / hz(nota)), linha = new Float32Array(per);
        for (let i = 0; i < per; i++) linha[i] = ruido() * 0.5;
        let p = 0;
        somar(f.violao, t, tempo * 1.4, () => { const s = linha[p]; const nx = (p + 1) % per; linha[p] = 0.497 * (s + linha[nx]); p = nx; return s * (b % 2 ? 0.55 : 0.8); });
      });
    }
    // ---- guitarra: só no refrão, acorde sustentado com distorção
    if (refrao) {
      const lp = biquad('lp', 2200, 0.7);
      somar(f.guitarra, t0, compasso, (x) => {
        let s = 0; for (const nota of [ac[0] - 12, ac[0] - 5, ac[0]]) { const fr = hz(nota); s += ((fr * x) % 1) * 2 - 1; }
        return lp(Math.tanh(s * 1.8) * 0.28) * Math.min(1, x * 30);
      });
    }
    // ---- teclado: "pad" estéreo (esquerda e direita levemente desafinadas)
    const lpL = biquad('lp', refrao ? 1800 : 1100, 0.7), lpR = biquad('lp', refrao ? 1800 : 1100, 0.7);
    const nivelPad = refrao ? 0.11 : 0.08;
    somar(f.tecL, t0, compasso, (x) => { let s = 0; for (const n of ac) s += ((hz(n) * 0.997 * x) % 1) * 2 - 1; return lpL(s) * nivelPad * Math.min(1, x * 6); });
    somar(f.tecR, t0, compasso, (x) => { let s = 0; for (const n of ac) s += ((hz(n) * 1.003 * x + 0.3) % 1) * 2 - 1; return lpR(s) * nivelPad * Math.min(1, x * 6); });
    // ---- voz e back: "cantando" (dente de serra com vibrato passando por formantes)
    const mel = (refrao ? melRefrao : melVerso)[k];
    let tn = t0;
    for (const [nota, tempos] of mel) {
      const d = tempos * tempo;
      const canta = (alvo, mid, nivel, f1, f2) => {
        const b1 = biquad('bp', f1, 6), b2 = biquad('bp', f2, 8), fr = hz(mid);
        let fase = 0;
        somar(alvo, tn, d * 0.96, (x) => {
          fase += (fr * (1 + 0.006 * Math.sin(2 * Math.PI * 5.2 * x) * Math.min(1, x * 3))) / sr;
          const saw = (fase % 1) * 2 - 1;
          const env = Math.min(1, x * 14) * Math.min(1, (d * 0.96 - x) * 10);
          return (b1(saw) * 1.0 + b2(saw) * 0.6) * nivel * env;
        });
      };
      canta(f.voz, nota, refrao ? 0.9 : 0.65, 750, 1150);
      if (refrao) canta(f.back, nota + (k === 2 ? 3 : 4), 0.45, 500, 900);
      tn += d;
    }
    // ---- click: 4 tempos, o 1 mais agudo
    for (let b = 0; b < 4; b++) somar(f.click, t0 + b * tempo, 0.04, (x) => Math.sin(2 * Math.PI * (b ? 1200 : 1800) * x) * 0.5 * Math.exp(-x / 0.01));
  }
  // normaliza cada faixa (nada estoura)
  for (const k in f) { let m = 0; for (const v of f[k]) m = Math.max(m, Math.abs(v)); if (m > 0.95) { const g = 0.95 / m; for (let i = 0; i < N; i++) f[k][i] *= g; } }
  return _musicaTreino = {
    nome: 'Música de treino (G, 90 BPM)', dur,
    canais: [
      { nome: 'Bateria', dados: f.bateria, padrao: -10 },
      { nome: 'Baixo', dados: f.baixo, padrao: -8 },
      { nome: 'Violão', dados: f.violao, padrao: -4 },
      { nome: 'Guitarra', dados: f.guitarra, padrao: -9 },
      { nome: 'Teclado', dados: f.tecL, padrao: -8, par: 0 },
      { nome: 'Teclado R', dados: f.tecR, padrao: -8, par: 1 },
      { nome: 'Voz Ministro', dados: f.voz, padrao: 0 },
      { nome: 'Back', dados: f.back, padrao: -6 },
      { nome: 'Click', dados: f.click, padrao: -Infinity },
    ],
  };
}

/* ---------- Faixas escolhidas pelo músico (ex.: as do Multitrack do Um Só Corpo) ---------- */
async function lerFaixasTreino(arquivos) {
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const lista = [];
  for (const arq of Array.from(arquivos).slice(0, 16)) {
    const ab = await arq.arrayBuffer();
    const oc = new OAC(1, 1, TREINO_SR);
    const buf = await new Promise((ok, erro) => { const p = oc.decodeAudioData(ab, ok, erro); if (p && p.then) p.then(ok, erro); });
    const n = Math.min(buf.length, Math.floor(TREINO_MAX_S * TREINO_SR));
    const dados = new Float32Array(n);
    for (let ch = 0; ch < buf.numberOfChannels; ch++) { const d = buf.getChannelData(ch); for (let i = 0; i < n; i++) dados[i] += d[i] / buf.numberOfChannels; }
    let nome = arq.name.replace(/\.[^.]+$/, ''); const i = nome.lastIndexOf(' - '); if (i >= 0) nome = nome.slice(i + 3);
    lista.push({ nome: nome.slice(0, 20) || 'Faixa', dados, padrao: /voz|vocal/i.test(nome) ? 0 : -6 });
  }
  if (!lista.length) throw new Error('nenhum arquivo de áudio');
  const dur = Math.min(...lista.map((c) => c.dados.length)) / TREINO_SR;
  return { nome: 'Suas faixas (' + lista.length + ')', dur, canais: lista };
}

/* ---------- Música incluída (opcional) ----------
   Se existir a pasta treino-musica/ com um lista.json, ela vira a música do treino:
     { "nome": "...", "bpm": 72, "canais": [ { "nome": "Voz", "arquivo": "voz.mp3", "padrao": 0 }, ... ] }
   Sem a pasta, toca a música gerada no app. */
let musicaIncluida = null;
async function carregarMusicaIncluida() {
  if (musicaIncluida) return musicaIncluida;
  let lista;
  try { const r = await fetch('treino-musica/lista.json'); if (!r.ok) return null; lista = await r.json(); } catch (e) { return null; }
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const canais = await Promise.all(lista.canais.map(async (c) => {
    const ab = await (await fetch('treino-musica/' + c.arquivo)).arrayBuffer();
    const oc = new OAC(1, 1, TREINO_SR);
    const buf = await new Promise((ok, erro) => { const p = oc.decodeAudioData(ab, ok, erro); if (p && p.then) p.then(ok, erro); });
    return { nome: c.nome, dados: buf.getChannelData(0), padrao: c.padrao };
  }));
  return musicaIncluida = { nome: lista.nome, bpm: lista.bpm, dur: Math.min(...canais.map((c) => c.dados.length)) / TREINO_SR, canais };
}

/* O compressor do navegador sobe o volume sozinho ("makeup"); o da mesa, não. Mede quanto ele
   sobe um som bem baixo, para o treino descontar e soar como a mesa. */
const _makeup = new Map();
function ajustarCompressor(n, c) {
  n.threshold.value = limitar(c.limite - JOELHO / 2, -100, 0); n.knee.value = JOELHO;
  n.ratio.value = limitar(c.razao, 1, 20); n.attack.value = limitar(c.ataque / 1000, 0, 1); n.release.value = limitar(c.soltura / 1000, 0, 1);
}
function medirMakeup(c) {
  const id = [c.limite.toFixed(1), c.razao.toFixed(2)].join('|');
  if (!_makeup.has(id)) _makeup.set(id, (async () => {
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const oc = new OAC(1, 9600, TREINO_SR), o = oc.createOscillator(), g = oc.createGain(), n = oc.createDynamicsCompressor();
    g.gain.value = 1e-4; ajustarCompressor(n, Object.assign({}, c, { ataque: 1, soltura: 50 }));
    o.connect(g); g.connect(n); n.connect(oc.destination); o.start();
    const d = (await oc.startRendering()).getChannelData(0);
    let p = 0; for (let i = 4800; i < d.length; i++) p = Math.max(p, Math.abs(d[i]));
    return p > 0 ? p / 1e-4 : 1;
  })().catch(() => 1));
  return _makeup.get(id);
}

/* ---------- Respostas de impulso para os reverbs (ruído que vai sumindo) ---------- */
function respostaImpulso(ctx, segundos, preDelay) {
  const n = Math.floor(ctx.sampleRate * segundos), buf = ctx.createBuffer(2, n, ctx.sampleRate);
  const pd = Math.floor(ctx.sampleRate * preDelay), tau = segundos / 6.9;
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch); let lp = 0;
    for (let i = pd; i < n; i++) { const r = Math.random() * 2 - 1; lp = lp * 0.55 + r * 0.45; d[i] = lp * Math.exp(-(i - pd) / ctx.sampleRate / tau); }
  }
  return buf;
}

class MesaTreino extends MesaUi {
  constructor() {
    super('de treino');
    this.treino = true;
    this.tocando = false;
    this.musica = null;
    this.reverbFx = 4;          // o app troca pelo efeito escolhido no gerenciador
    this.aoTrocarMusica = null;
  }

  get modelo() { return 'ui24'; }
  get capacidades() { return { i: this.musica ? this.musica.canais.length : 0, l: 0, p: 0, f: 4, a: 10 }; }

  todosCanais() {
    const ids = [];
    for (let n = 1; n <= this.capacidades.i; n++) if (!this.ehLadoDireitoDeUmPar('i', n)) ids.push('i.' + n);
    return ids;
  }

  // Cria o áudio já no toque do botão (o Android só libera som assim).
  prepararAudio() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      try { this.ctx = new AC({ sampleRate: TREINO_SR, latencyHint: 'playback' }); } catch (e) { this.ctx = new AC(); }
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  /* "Conectar" = montar o estado de mesa e preparar o áudio (sem rede). */
  async conectar() {
    this.querConectado = true;
    this._mudarStatus('conectando');
    await new Promise((r) => setTimeout(r, 30));
    if (!this.musica) this.musica = (await carregarMusicaIncluida().catch(() => null)) || gerarMusicaTreino();
    if (!this.querConectado) return;   // saiu enquanto a música carregava
    this._montarEstado();
    this._montarAudio();
    this._mudarStatus('conectado');
    this.vuEm = Date.now();
  }

  desconectar() {
    this.querConectado = false;
    this._pararAudio();
    if (this.ctx) { try { this.ctx.close(); } catch (e) {} this.ctx = null; }
    this._mudarStatus('desconectado');
  }

  async trocarMusica(musica) {
    this._pararAudio();
    this.musica = musica;
    // tira os canais da música anterior do estado e monta de novo
    for (const k of Object.keys(this.estado)) if (/^i\.\d+\./.test(k)) delete this.estado[k];
    this._montarEstado(true);
    this._montarAudio();
    if (this.aoTrocarMusica) this.aoTrocarMusica();
  }

  _montarEstado(soCanais) {
    const e = this.estado, m = this.musica;
    m.canais.forEach((c, i) => {
      e[`i.${i}.name`] = c.nome;
      if (c.par != null) e[`i.${i}.stereoIndex`] = c.par;
      for (let a = 0; a < 10; a++) {
        e[`i.${i}.aux.${a}.value`] = treinoFader(c.padrao);
        e[`i.${i}.aux.${a}.mute`] = 0;
        e[`i.${i}.aux.${a}.pan`] = 0.5;   // par estéreo: L já sai à esquerda e R à direita (pan = balanço)
      }
      // FX1 (reverb do PA) nas vozes e no violão; o reverb dos retornos já vem "preparado"
      for (let fx = 0; fx < 4; fx++) {
        const vozOuInstr = /voz|vocal|back|viol|teclad|piano|guit/i.test(c.nome);
        let v = 0;
        if (fx === 0 && /voz|vocal|back|viol/i.test(c.nome)) v = treinoFader(-12);
        if (fx === this.reverbFx - 1 && vozOuInstr) v = treinoFader(-10);
        e[`i.${i}.fx.${fx}.value`] = v; e[`i.${i}.fx.${fx}.mute`] = 0;
      }
    });
    m.canais.forEach((c, i) => {        // canal da mesa (telas do técnico): tudo de fábrica
      Object.assign(e, { [`i.${i}.src`]: 'hw.' + i, [`hw.${i}.gain`]: Escala.ganho.pos(20), [`hw.${i}.phantom`]: 0, [`i.${i}.mix`]: treinoFader(0), [`i.${i}.mute`]: 0,
        [`i.${i}.invert`]: 0, [`i.${i}.eq.bypass`]: 0, [`i.${i}.eq.hpf.freq`]: 0, [`i.${i}.dyn.bypass`]: 0, [`i.${i}.dyn.threshold`]: 0.875, [`i.${i}.dyn.ratio`]: 1,
        [`i.${i}.gate.bypass`]: 0, [`i.${i}.gate.thresh`]: 0 });
      [100, 400, 2500, 8000].forEach((f, b) => { e[`i.${i}.eq.b${b + 1}.gain`] = 0.5; e[`i.${i}.eq.b${b + 1}.freq`] = Escala.freq.pos(f); });
      for (let a = 0; a < 10; a++) { e[`i.${i}.aux.${a}.post`] = 0; e[`i.${i}.aux.${a}.postproc`] = 1; }
    });
    for (let fx = 0; fx < 4; fx++) e[`f.${fx}.bpm`] = m.bpm || TREINO_BPM;
    if (soCanais) return;
    for (let a = 0; a < 10; a++) {      // saída do AUX: tudo de fábrica
      for (let b = 0; b < 31; b++) e[`a.${a}.eq.peak.${b}`] = 0.5;
      for (const k of ['eq.bypass', 'dyn.bypass', 'dyn.softknee', 'gate.bypass', 'gate.thresh', 'afs.enabled', 'delay', 'invert']) e[`a.${a}.${k}`] = 0;
      Object.assign(e, { [`a.${a}.dyn.threshold`]: 0.875, [`a.${a}.dyn.ratio`]: 1, [`a.${a}.dyn.attack`]: 0.34375, [`a.${a}.dyn.release`]: 0.48877,
        [`a.${a}.dyn.outgain`]: Escala.saida.pos(0), [`a.${a}.gate.release`]: 0.31507 });
    }
    Object.assign(e, { 'm.mix': treinoFader(0), 'm.dim': 0, mgmask: 0, 'automix.a.on': 0, 'automix.b.on': 0,
      'var.currentShow': 'Culto', 'var.currentSnapshot': 'Domingo', 'var.currentState': 0, 'var.currentPlaylist': 'Avisos', 'var.currentTrack': 'Entrada.mp3',
      'var.currentLength': 180, 'var.currentTrackPos': 0, 'var.isRecording': 0, 'var.mtk.rec.currentState': 0 });
    e.model = 'ui24';
    ['Ministro', 'Bateria', 'Baixo', 'Guitarra', 'Teclado', 'Backs', 'In-ear L', 'In-ear R', 'AUX 9', 'AUX 10'].forEach((n, a) => {
      e[`a.${a}.name`] = n; e[`a.${a}.mix`] = treinoFader(0); e[`a.${a}.mute`] = 0;
    });
    e['a.6.stereoIndex'] = 0; e['a.7.stereoIndex'] = 1;
    ['Reverb', 'Delay', 'Chorus', 'Room'].forEach((n, fx) => {
      e[`f.${fx}.name`] = n; e[`f.${fx}.fxtype`] = fx; e[`f.${fx}.mix`] = treinoFader(-6); e[`f.${fx}.mute`] = 0;
      for (let a = 0; a < 10; a++) { e[`f.${fx}.aux.${a}.value`] = 0; e[`f.${fx}.aux.${a}.mute`] = 0; }
    });
  }

  /* ---------- Áudio ----------
     canal -> [ganho do envio no AUX] -> [pan] -> soma do AUX -> [volume geral] -> fone
     canal -> [envio FX1..4] -> efeito -> [retorno do efeito no AUX] -> soma do AUX */
  _montarAudio() {
    this.prepararAudio();
    const ctx = this.ctx, m = this.musica;
    this._pararAudio();
    const g = this.g = { canais: [], fx: [] };
    g.bus = ctx.createGain();
    g.bus.gain.value = 0.5;                 // folga: vários canais somados não estouram
    g.master = ctx.createGain();
    // saída do AUX, na ordem da mesa: grave/médio/agudo → proteção → delay → volume geral
    const filtro = (tipo, f, q) => { const b = ctx.createBiquadFilter(); b.type = tipo; b.frequency.value = f; if (q) b.Q.value = q; return b; };
    g.tom = [filtro('lowshelf', 300), filtro('peaking', 950, 0.6), filtro('highshelf', 3000)];
    g.prot = ctx.createDynamicsCompressor(); g.protSai = ctx.createGain(); g.direto = ctx.createGain(); g.comProt = ctx.createGain();
    g.atraso = ctx.createDelay(0.5);
    g.bus.connect(g.tom[0]); g.tom[0].connect(g.tom[1]); g.tom[1].connect(g.tom[2]);
    g.tom[2].connect(g.direto); g.direto.connect(g.atraso);
    g.tom[2].connect(g.prot); g.prot.connect(g.protSai); g.protSai.connect(g.comProt); g.comProt.connect(g.atraso);
    g.atraso.connect(g.master);
    g.lim = ctx.createDynamicsCompressor();  // limitador de segurança para o fone
    g.lim.threshold.value = -3; g.lim.knee.value = 0; g.lim.ratio.value = 20; g.lim.attack.value = 0.002; g.lim.release.value = 0.1;
    g.div = ctx.createChannelSplitter(2);
    g.anL = ctx.createAnalyser(); g.anR = ctx.createAnalyser(); g.anL.fftSize = g.anR.fftSize = 512;
    g.master.connect(g.div); g.div.connect(g.anL, 0); g.div.connect(g.anR, 1);
    g.master.connect(g.lim); g.lim.connect(ctx.destination);
    // os 4 efeitos
    for (let k = 0; k < 4; k++) {
      const ent = ctx.createGain(), sai = ctx.createGain(), noAux = ctx.createGain(), an = ctx.createAnalyser();
      an.fftSize = 512;
      if (k === 0 || k === 3) {
        const conv = ctx.createConvolver();
        conv.buffer = respostaImpulso(ctx, k === 0 ? 2.6 : 0.9, k === 0 ? 0.025 : 0.008);
        ent.connect(conv); conv.connect(sai); sai.gain.value = k === 0 ? 0.9 : 1.1;
      } else if (k === 1) {
        const d = ctx.createDelay(1.5), fb = ctx.createGain(), lp = ctx.createBiquadFilter();
        d.delayTime.value = 60 / TREINO_BPM * 0.75; fb.gain.value = 0.38; lp.type = 'lowpass'; lp.frequency.value = 3000;
        g.eco = d;
        ent.connect(d); d.connect(lp); lp.connect(fb); fb.connect(d); lp.connect(sai);
      } else {
        for (const [base, vel, ladoPan] of [[0.012, 0.7, -0.6], [0.017, 0.9, 0.6]]) {
          const d = ctx.createDelay(0.1), lfo = ctx.createOscillator(), prof = ctx.createGain();
          const pn = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
          d.delayTime.value = base; lfo.frequency.value = vel; prof.gain.value = 0.003;
          lfo.connect(prof); prof.connect(d.delayTime); lfo.start();
          if (pn.pan) pn.pan.value = ladoPan;
          ent.connect(d); d.connect(pn); pn.connect(sai);
        }
      }
      sai.connect(an); sai.connect(noAux); noAux.connect(g.bus);
      g.fx.push({ ent, sai, noAux, an });
    }
    // os canais
    m.canais.forEach((c, i) => {
      const buf = ctx.createBuffer(1, Math.floor(m.dur * TREINO_SR), TREINO_SR);
      buf.copyToChannel(c.dados.subarray(0, buf.length), 0);
      const pre = ctx.createGain(), noAux = ctx.createGain(), an = ctx.createAnalyser();
      const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
      an.fftSize = 512;
      // canal da mesa: ganho → corte de graves → EQ de 4 bandas (pre = depois de tudo isso)
      const entrada = ctx.createGain(), hpf = ctx.createBiquadFilter(); hpf.type = 'highpass';
      const eq = [1, 2, 3, 4].map(() => { const b = ctx.createBiquadFilter(); b.type = 'peaking'; b.Q.value = 1; return b; });
      [hpf, ...eq, pre].reduce((de, para) => { de.connect(para); return para; }, entrada);
      pre.connect(an); pre.connect(noAux); noAux.connect(pan); pan.connect(g.bus);
      const envios = g.fx.map((fx) => { const s = ctx.createGain(); pre.connect(s); s.connect(fx.ent); return s; });
      g.canais.push({ buf, entrada, hpf, eq, pre, noAux, pan, an, envios });
    });
    this._aplicarTudo();
    this.tocar();
  }

  tocar() {
    if (!this.g || !this.ctx) return;
    this._pararFontes();
    const quando = this.ctx.currentTime + 0.08;
    for (const c of this.g.canais) {
      const s = this.ctx.createBufferSource();
      s.buffer = c.buf; s.loop = true; s.connect(c.entrada); s.start(quando);
      c.fonte = s;
    }
    this.tocando = true;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }
  pausar() { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend(); this.tocando = false; }
  continuar() { if (this.ctx) this.ctx.resume().catch(() => {}); this.tocando = true; }
  _pararFontes() { if (this.g) for (const c of this.g.canais) { if (c.fonte) { try { c.fonte.stop(); } catch (e) {} c.fonte = null; } } }
  _pararAudio() {
    this._pararFontes();
    if (this.g) { try { this.g.master.disconnect(); this.g.lim.disconnect(); } catch (e) {} }
    this.g = null;
    this.tocando = false;
  }

  // AUX que está sendo ouvido = o AUX da tela (a trava do app). Com par estéreo, usa o pan.
  travarNoAux(numeroAux) { super.travarNoAux(numeroAux); this._aplicarTudo(); }
  _auxOuvido() { return this.auxTravado ? Number(this.auxTravado) - 1 : 0; }

  _aplicarTudo() {
    if (!this.g || !this.ctx) return;
    const e = this.estado, a = this._auxOuvido(), t = this.ctx.currentTime;
    const estereo = this.parEstereo('a', a + 1) != null;
    const set = (param, v) => param.setTargetAtTime(v, t, 0.02);
    this.g.canais.forEach((c, i) => {
      set(c.noAux.gain, e[`i.${i}.aux.${a}.mute`] ? 0 : treinoGanho(e[`i.${i}.aux.${a}.value`]));
      if (c.pan.pan) {
        const p = Number(e[`i.${i}.aux.${a}.pan`] ?? 0.5) * 2 - 1;
        const lado = this.musica.canais[i].par === 0 ? -1 : this.musica.canais[i].par === 1 ? 1 : 0;
        set(c.pan.pan, estereo ? Math.max(-1, Math.min(1, lado + p)) : 0);
      }
      const cx = `i.${i}.`, semEq = !!e[cx + 'eq.bypass'];
      set(c.entrada.gain, Math.pow(10, (Escala.ganho.ler(e[`hw.${i}.gain`]) - 20) / 20) * (e[cx + 'invert'] ? -1 : 1));
      set(c.hpf.frequency, Math.max(1, e[cx + 'eq.hpf.freq'] > 0 ? Escala.freq.ler(e[cx + 'eq.hpf.freq']) : 1));
      c.eq.forEach((b, k) => { set(b.frequency, Math.min(15000, Escala.freq.ler(e[cx + `eq.b${k + 1}.freq`]))); set(b.gain, semEq ? 0 : Escala.eqCanal.ler(e[cx + `eq.b${k + 1}.gain`])); });
      c.envios.forEach((s, k) => set(s.gain, e[`i.${i}.fx.${k}.mute`] ? 0 : treinoGanho(e[`i.${i}.fx.${k}.value`])));
    });
    this.g.fx.forEach((fx, k) => set(fx.noAux.gain, e[`f.${k}.aux.${a}.mute`] ? 0 : treinoGanho(e[`f.${k}.aux.${a}.value`])));
    set(this.g.eco.delayTime, Math.min(1.5, 60 / (e['f.1.bpm'] || TREINO_BPM) * 0.75));
    // Som do meu fone
    const ax = `a.${a}.`, bandas = Tom.FREQ.map((f, b) => Escala.banda.ler(e[ax + 'eq.peak.' + b]));
    const tom = e[ax + 'eq.bypass'] ? [0, 0, 0] : Tom.ler(bandas);
    this.g.tom.forEach((b, k) => set(b.gain, tom[k]));
    set(this.g.atraso.delayTime, e[ax + 'delay'] || 0);
    // Proteção de ouvido
    const c = { limite: Escala.limiar.ler(e[ax + 'dyn.threshold']), razao: Escala.razao.ler(e[ax + 'dyn.ratio']), ataque: Escala.ataque.ler(e[ax + 'dyn.attack']), soltura: Escala.soltura.ler(e[ax + 'dyn.release']) };
    const ligada = !e[ax + 'dyn.bypass'] && c.razao > 1.01, sai = Math.pow(10, Escala.saida.ler(e[ax + 'dyn.outgain']) / 20);
    ajustarCompressor(this.g.prot, c);
    const g = this.g; g.protLigada = ligada;
    medirMakeup(c).then((mk2) => {
      if (this.g !== g || !this.ctx) return;
      const agora = this.ctx.currentTime;
      g.protSai.gain.setTargetAtTime(sai / mk2, agora, 0.02);
      g.comProt.gain.setTargetAtTime(ligada ? 1 : 0, agora, 0.02);
      g.direto.gain.setTargetAtTime(ligada ? 0 : 1, agora, 0.02);
    });
    set(this.g.master.gain, e[`a.${a}.mute`] ? 0 : treinoGanho(e[`a.${a}.mix`]));
  }

  // O app manda os comandos por aqui (enviar/enviarTecnico): aplica no estado e no som.
  _enviarBruto(comando) {
    const m = /^SETD\^([^^]+)\^(.*)$/.exec(comando);
    if (!m) return this._comandoTreino(comando);
    this.estado[m[1]] = Number(m[2]);
    clearTimeout(this._timerAplicar);
    this._timerAplicar = setTimeout(() => this._aplicarTudo(), 5);
  }

  // Player, gravação e snapshots de mentira: só mudam o que aparece na tela.
  _comandoTreino(comando) {
    const [cmd, x, y] = comando.split('^'), responder = (l) => setTimeout(() => this._processarLinha(l), 60);
    const por = (k, v) => { this.estado[k] = v; this._avisar(k, v); };
    const faixas = ['Entrada.mp3', 'Oferta.mp3', 'Saida.mp3'], atual = faixas.indexOf(this.estado['var.currentTrack']);
    if (cmd === 'SHOWLIST') responder('SHOWLIST^Culto');
    else if (cmd === 'SNAPSHOTLIST') responder('SNAPSHOTLIST^' + x + '^Domingo^Ensaio^Jovens');
    else if (cmd === 'LOADSNAPSHOT') { por('var.currentShow', x); por('var.currentSnapshot', y); }
    else if (cmd === 'MEDIA_GET_PLISTS') responder('PLISTS^Avisos');
    else if (cmd === 'MEDIA_GET_PLIST_TRACKS') responder('PLIST_TRACKS^' + x + '^' + faixas.join('^'));
    else if (cmd === 'MEDIA_SWITCH_TRACK') por('var.currentTrack', y);
    else if (cmd === 'MEDIA_PLAY') por('var.currentState', 2);
    else if (cmd === 'MEDIA_PAUSE') por('var.currentState', 3);
    else if (cmd === 'MEDIA_STOP') por('var.currentState', 0);
    else if (cmd === 'MEDIA_NEXT') por('var.currentTrack', faixas[(atual + 1) % 3]);
    else if (cmd === 'MEDIA_PREV') por('var.currentTrack', faixas[(atual + 2) % 3]);
    else if (cmd === 'RECTOGGLE') por('var.isRecording', this.estado['var.isRecording'] ? 0 : 1);
    else if (cmd === 'MTK_REC_TOGGLE') por('var.mtk.rec.currentState', this.estado['var.mtk.rec.currentState'] ? 0 : 1);
  }

  reducaoDoAux() { return this.g && this.g.protLigada && this.tocando ? Math.max(0, -(this.g.prot.reduction.value ?? this.g.prot.reduction)) : 0; }

  /* ---------- Medidores (mesma escala da mesa: 0 = -80 dB, 1 = 0 dB) ---------- */
  _nivel(an) {
    if (!an) return 0;
    const d = this._buf || (this._buf = new Float32Array(512));
    an.getFloatTimeDomainData(d);
    let p = 0; for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > p) p = v; }
    if (p < 1e-4) return 0;
    return Math.max(0, Math.min(1, (20 * Math.log10(p) + 80) / 80));
  }
  sinalDoCanal(tipo, numero) {
    if (!this.g || !this.tocando) return 0;
    if (tipo === 'f') return this._nivel(this.g.fx[numero - 1] && this.g.fx[numero - 1].an);
    if (tipo !== 'i') return 0;
    const ler = (n) => this._nivel(this.g.canais[n - 1] && this.g.canais[n - 1].an);
    const par = this.parEstereo(tipo, numero);
    return Math.max(ler(numero), par ? ler(par) : 0);
  }
  sinalDoAux(numeroAux) {
    if (!this.g || !this.tocando) return [0, 0];
    const ids = this.idsDoAux(Number(numeroAux));
    if (!ids.includes(this._auxOuvido())) return [0, 0];
    return [this._nivel(this.g.anL), this._nivel(this.g.anR)];
  }
}
