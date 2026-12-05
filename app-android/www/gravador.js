/* =====================================================================
   gravador.js — grava no celular o som que ENTRA nele
   ---------------------------------------------------------------------
   A Ui24R não manda áudio pela rede (o Wi-Fi dela só leva os comandos),
   e a gravação de 2 canais da própria mesa só grava o PA (master L/R).
   Por isso o caminho para o músico gravar o retorno dele é pela entrada
   de áudio do celular:
     • cabo vindo do retorno (receptor do in-ear, fone com fio ou saída AUX)
       numa interface de áudio USB-C / adaptador com entrada de microfone;
     • sem cabo, o microfone do celular (som do ambiente).

   Como grava:
     • getUserMedia SEM cancelamento de eco, redução de ruído e ganho
       automático (o Android "estraga" música com esses filtros);
     • MediaRecorder em AAC (.m4a) quando o celular suporta, senão Opus (.webm);
     • a cada 4 s o pedaço gravado vai para um arquivo na pasta interna do
       app (MeuRetorno/), assim, se o app fechar no meio, o que já foi
       gravado não se perde. Para enviar, o arquivo é copiado para a pasta
       temporária (cache) e aberto no "Compartilhar" do Android.
       (Pasta interna e cache não pedem permissão de armazenamento, nem em
       celulares antigos.)

   Guardado no aparelho:
     meuRetorno.gravacoes -> [{ id, nome, arquivo, mime, em, dur, bytes, andamento }]
   ===================================================================== */

const Gravador = (() => {
  const CHAVE = 'meuRetorno.gravacoes';
  const PASTA = 'MeuRetorno';
  const DIRETORIO = 'DATA';       // pasta interna do app (não pede permissão de armazenamento)

  let stream = null, ctx = null, analisador = null, buf = null, entradaAtual = null;
  let rec = null, inicio = 0, atual = null, fila = Promise.resolve(), bytes = 0, erroEscrita = null, memoria = [];
  const blobsNoNavegador = {};    // quando roda no navegador (testes), as gravações ficam só na memória

  function plugin(nome) {
    try {
      const C = window.Capacitor;
      if (!C || !C.isNativePlatform || !C.isNativePlatform()) return null;
      return (C.Plugins && C.Plugins[nome]) || (C.registerPlugin ? C.registerPlugin(nome) : null);
    } catch (e) { return null; }
  }
  const fs = () => plugin('Filesystem');

  function lista() { try { return JSON.parse(localStorage.getItem(CHAVE) || '[]'); } catch (e) { return []; } }
  function salvarLista(l) { try { localStorage.setItem(CHAVE, JSON.stringify(l)); } catch (e) {} }

  // Gravação que estava em andamento quando o app fechou: marca como interrompida.
  (function arrumarInterrompidas() {
    const l = lista();
    let mudou = false;
    for (const g of l) if (g.andamento && !g.interrompida) { g.interrompida = true; mudou = true; }
    if (mudou) salvarLista(l);
  })();

  function suportado() {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
  }

  function escolherFormato() {
    const opcoes = [
      ['audio/mp4;codecs=mp4a.40.2', 'm4a'], ['audio/mp4', 'm4a'],
      ['audio/webm;codecs=opus', 'webm'], ['audio/webm', 'webm'], ['audio/ogg;codecs=opus', 'ogg'],
    ];
    for (const [mime, ext] of opcoes) { try { if (MediaRecorder.isTypeSupported(mime)) return { mime, ext }; } catch (e) {} }
    return { mime: '', ext: 'webm' };
  }

  function nomeDeArquivo(texto) {
    return String(texto || 'Retorno').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9 _-]+/g, '-').replace(/\s+/g, '_').replace(/-+/g, '-').slice(0, 60);
  }

  function blobParaBase64(blob) {
    return new Promise((ok, falha) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result).split(',')[1] || '');
      r.onerror = () => falha(r.error);
      r.readAsDataURL(blob);
    });
  }

  /* ---------- Entrada de áudio (e o medidor) ---------- */
  async function abrirEntrada(deviceId) {
    if (rec) return stream;                 // gravando: não troca a entrada no meio
    fecharEntrada();
    const audio = {
      echoCancellation: false, noiseSuppression: false, autoGainControl: false,
      channelCount: { ideal: 2 }, sampleRate: { ideal: 48000 },
    };
    if (deviceId) audio.deviceId = { exact: deviceId };
    stream = await navigator.mediaDevices.getUserMedia({ audio });
    entradaAtual = deviceId || null;
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      const fonte = ctx.createMediaStreamSource(stream);
      analisador = ctx.createAnalyser();
      analisador.fftSize = 2048;
      buf = new Float32Array(analisador.fftSize);
      fonte.connect(analisador);
    } catch (e) { analisador = null; }
    return stream;
  }

  function fecharEntrada() {
    if (rec) return;
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = null;
    if (ctx) { try { ctx.close(); } catch (e) {} }
    ctx = null; analisador = null;
  }

  // Nível agora: pico e média (0..1)
  function nivel() {
    if (!analisador) return { pico: 0, rms: 0 };
    analisador.getFloatTimeDomainData(buf);
    let pico = 0, soma = 0;
    for (let k = 0; k < buf.length; k++) { const v = Math.abs(buf[k]); if (v > pico) pico = v; soma += v * v; }
    return { pico, rms: Math.sqrt(soma / buf.length) };
  }

  async function listarEntradas() {
    const todos = await navigator.mediaDevices.enumerateDevices();
    return todos.filter((d) => d.kind === 'audioinput').map((d, i) => ({ id: d.deviceId, nome: d.label || ('Entrada ' + (i + 1)) }));
  }

  /* ---------- Gravar ---------- */
  async function iniciar(nome) {
    if (rec) return;
    if (!stream) await abrirEntrada(entradaAtual);
    const formato = escolherFormato();
    const id = 'g' + Date.now();
    const d = new Date();
    const carimbo = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') +
      '_' + String(d.getHours()).padStart(2, '0') + 'h' + String(d.getMinutes()).padStart(2, '0');
    atual = {
      id, nome, mime: formato.mime || 'audio/webm', em: Date.now(), dur: 0, bytes: 0, andamento: true,
      arquivo: PASTA + '/' + nomeDeArquivo(nome.replace(/\d\d\/\d\d.*$/, '').trim() || 'Retorno') + '_' + carimbo + '.' + formato.ext,
    };
    const l = lista(); l.unshift(atual); salvarLista(l);

    bytes = 0; erroEscrita = null; memoria = []; fila = Promise.resolve();
    const opcoes = { audioBitsPerSecond: 192000 };
    if (formato.mime) opcoes.mimeType = formato.mime;
    rec = new MediaRecorder(stream, opcoes);
    const arquivo = atual.arquivo;
    let primeiro = true;
    rec.ondataavailable = (e) => {
      if (!e.data || !e.data.size) return;
      bytes += e.data.size;
      const F = fs();
      if (!F) { memoria.push(e.data); return; }
      const ehPrimeiro = primeiro; primeiro = false;
      const pedaco = e.data;
      fila = fila.then(async () => {
        if (erroEscrita) return;
        const data = await blobParaBase64(pedaco);
        if (ehPrimeiro) await F.writeFile({ path: arquivo, data, directory: DIRETORIO, recursive: true });
        else await F.appendFile({ path: arquivo, data, directory: DIRETORIO });
      }).catch((err) => { erroEscrita = err || new Error('falha ao salvar'); });
    };
    inicio = Date.now();
    rec.start(4000);
  }

  function parar() {
    return new Promise((ok) => {
      if (!rec) return ok(null);
      const r = rec;
      r.onstop = async () => {
        try { await fila; } catch (e) {}
        const l = lista();
        const g = l.find((x) => x.id === atual.id) || atual;
        g.dur = Math.round((Date.now() - inicio) / 1000);
        g.bytes = bytes;
        g.andamento = false;
        if (erroEscrita) g.erro = String((erroEscrita && erroEscrita.message) || erroEscrita);
        if (!fs()) blobsNoNavegador[g.id] = new Blob(memoria, { type: g.mime });
        salvarLista(l);
        rec = null; atual = null; memoria = [];
        fecharEntrada();
        ok(g);
      };
      try { r.stop(); } catch (e) { r.onstop(); }
    });
  }

  /* ---------- Ouvir, enviar e apagar ---------- */
  async function uriDe(g) {
    const F = fs();
    const r = await F.getUri({ path: g.arquivo, directory: DIRETORIO });
    return r.uri;
  }

  async function urlPara(g) {
    if (!fs()) {
      const b = blobsNoNavegador[g.id];
      if (!b) throw new Error('no navegador a gravação só fica disponível até fechar a página');
      return URL.createObjectURL(b);
    }
    return window.Capacitor.convertFileSrc(await uriDe(g));
  }

  async function compartilhar(g) {
    if (!fs()) {
      const a = document.createElement('a');
      a.href = await urlPara(g);
      a.download = g.arquivo.split('/').pop();
      document.body.append(a); a.click(); a.remove();
      return;
    }
    // O "Compartilhar" do Android só enxerga a pasta temporária (cache): copia para lá antes.
    const F = fs();
    const nome = g.arquivo.split('/').pop();
    try { await F.deleteFile({ path: nome, directory: 'CACHE' }); } catch (e) {}
    await F.copy({ from: g.arquivo, directory: DIRETORIO, to: nome, toDirectory: 'CACHE' });
    const { uri } = await F.getUri({ path: nome, directory: 'CACHE' });
    const Share = plugin('Share');
    await Share.share({ title: g.nome, files: [uri], dialogTitle: 'Enviar gravação' });
  }

  async function apagar(g) {
    const F = fs();
    if (F) {
      try { await F.deleteFile({ path: g.arquivo, directory: DIRETORIO }); } catch (e) {}
      try { await F.deleteFile({ path: g.arquivo.split('/').pop(), directory: 'CACHE' }); } catch (e) {}
    }
    delete blobsNoNavegador[g.id];
    salvarLista(lista().filter((x) => x.id !== g.id));
  }

  return {
    suportado, abrirEntrada, fecharEntrada, nivel, listarEntradas, iniciar, parar,
    lista, urlPara, compartilhar, apagar,
    get gravando() { return !!rec; },
    tempo() { return rec ? (Date.now() - inicio) / 1000 : 0; },
    idAtual() { return atual ? atual.id : null; },
  };
})();
