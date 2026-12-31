/*!
 * Um Só Corpo — Estúdio Multitrack (multitrack.js)
 * Toca as faixas separadas (voz, bateria, baixo...) sincronizadas, numa linha do tempo
 * com forma de onda, partes da música (Intro, Verso, Refrão...), repetição de trecho,
 * click e contagem gerados pelo BPM, guia falada, velocidade, tom, mixer e gravação
 * da própria parte. As faixas vêm do Google Drive (pasta visível por link ou Apps Script)
 * ou de arquivos locais e ficam guardadas no aparelho para abrir rápido na próxima vez.
 *
 * Uso:
 *   <script src="multitrack.js"></script>
 *   const fonte  = MultitrackUSC.driveApi({ pastaId, extras, chave });   // ou MultitrackUSC.drive({ url, token })
 *   const lista  = await fonte.listar();                                 // [{ musica, faixas:[{faixa,id,...}], processando }]
 *   const est    = new MultitrackUSC.Player(elemento, { aoMudar, aoFechar, aoSalvarPartes, podeSalvarPartes, aoCifra,
 *                    aoMusicas: () => [{ titulo, bpm, tom, capa, atual, abrir }] });   // cartões do alto (opcional)
 *   est.definirMusica({ chave, titulo, bpm, tom, equipe, cifra });
 *   await est.carregarDoDrive(lista[0], fonte);                          // ou est.carregarArquivos(input.files)
 */
(function (global) {
  'use strict';

  // ------------------------------------------------------------------ fonte: Drive (Apps Script)
  function drive(cfg) {
    const base = String(cfg.url || '').trim();
    const token = cfg.token || '';
    if (!base) throw new Error('Informe a URL do Apps Script (termina em /exec).');

    async function chamar(params) {
      const q = new URLSearchParams(Object.assign({ token: token }, params));
      const r = await fetch(base + (base.includes('?') ? '&' : '?') + q.toString());
      if (!r.ok) throw new Error('Apps Script respondeu HTTP ' + r.status);
      const dados = await r.json();
      if (dados.erro) throw new Error(dados.erro);
      return dados;
    }

    const CACHE = 'usc-multitracks-v1';
    const chaveCache = (f) => 'https://cache.umsocorpo.app.br/faixa/' + f.id + '?v=' +
      encodeURIComponent(f.atualizado || f.tamanho || '');
    const temCache = () => { try { return !!global.caches && global.isSecureContext; } catch (e) { return false; } };

    return {
      tipo: 'drive',
      ping: () => chamar({ acao: 'ping' }),
      listar: async () => (await chamar({ acao: 'listar' })).musicas || [],
      /** Baixa uma faixa e devolve um Blob de áudio (usa o cache do aparelho). */
      baixar: async function (faixa) {
        if (temCache()) {
          try {
            const c = await caches.open(CACHE);
            const hit = await c.match(chaveCache(faixa));
            if (hit) return await hit.blob();
          } catch (e) { /* cache indisponível: segue baixando */ }
        }
        const d = await chamar({ acao: 'audio', id: faixa.id });
        const blob = await (await fetch('data:' + (d.mime || 'audio/mpeg') + ';base64,' + d.base64)).blob();
        if (temCache()) {
          try {
            const c = await caches.open(CACHE);
            await c.put(chaveCache(faixa), new Response(blob, { headers: { 'Content-Type': blob.type } }));
          } catch (e) { /* sem espaço ou bloqueado: tudo bem */ }
        }
        return blob;
      },
      limparCache: async () => { if (temCache()) await caches.delete(CACHE); }
    };
  }

  // ------------------------------------------------------------------ fonte: API do Drive (pasta visível por link)
  function driveApi(cfg) {
    const pastaId = String(cfg.pastaId || '').trim();
    const chave = String(cfg.chave || '').trim();
    const raizes = [pastaId].concat((cfg.extras || []).filter((x) => x && x !== pastaId));   // pastas duplicadas também
    const normal = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
    if (!pastaId || !chave) throw new Error('Multitrack sem pasta do Drive configurada.');
    const BASE = 'https://www.googleapis.com/drive/v3/files';
    const SISTEMA = ['Entrada', 'Processados', 'Erros'];
    const MARCADOR = '_processando.txt';
    const PASTA = 'application/vnd.google-apps.folder';
    // faixa = qualquer áudio que o navegador toca (antes só .mp3: WAV, M4A etc. davam "Nenhuma faixa encontrada")
    const ehAudio = (a) => a.mimeType !== PASTA && (/\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|webm)$/i.test(a.name) || /^audio\/(mpeg|mp3|wav|x-wav|wave|mp4|x-m4a|aac|ogg|opus|flac|x-flac|webm)$/i.test(a.mimeType || ''));
    const PREF = ['mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'webm', 'flac', 'wav'];   // mesma faixa em 2 formatos: fica a mais leve
    const ext = (n) => { const m = /\.([a-z0-9]+)$/i.exec(n || ''); const i = m ? PREF.indexOf(m[1].toLowerCase()) : -1; return i < 0 ? 99 : i; };
    async function consulta(q) {
      let todos = [], tok = '';
      do {
        const p = { q, fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime,parents)', pageSize: '1000',
          key: chave, supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' };
        if (tok) p.pageToken = tok;
        const r = await fetch(BASE + '?' + new URLSearchParams(p));
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error((d.error && d.error.message) || ('Drive respondeu HTTP ' + r.status));
        todos = todos.concat(d.files || []);
        tok = d.nextPageToken || '';
      } while (tok);
      return todos;
    }
    const CACHE = 'usc-multitracks-v1';
    const chaveCache = (f) => 'https://cache.umsocorpo.app.br/faixa/' + f.id + '?v=' + encodeURIComponent(f.atualizado || f.tamanho || '');
    const temCache = () => { try { return !!global.caches && global.isSecureContext; } catch (e) { return false; } };
    return {
      tipo: 'drive',
      ping: async () => ({ ok: true }),
      listar: async function () {
        let pastas = [];
        for (let i = 0; i < raizes.length; i++) {
          try {
            const l = await consulta("'" + raizes[i] + "' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false");
            pastas = pastas.concat(l.map((p) => Object.assign(p, { _raiz: i })));
          } catch (e) { if (i === 0) throw e; }
        }
        pastas = pastas.filter((p) => SISTEMA.indexOf(p.name) < 0);
        /* uma consulta por pasta de música: o Google recusa "pasta A ou pasta B" para quem não está logado */
        let arqs = [];
        const fila = pastas.slice();
        const trabalhador = async () => {
          for (let p = fila.shift(); p; p = fila.shift()) {
            /* atenção: "arqs = arqs.concat(await …)" lê arqs ANTES de esperar e as consultas em paralelo
               apagavam umas às outras (só sobrava a última pasta: "Nenhuma faixa encontrada") */
            try { const l = await consulta("'" + p.id + "' in parents and trashed=false"); arqs = arqs.concat(l); }
            catch (e) { /* pula a pasta com problema */ }
          }
        };
        await Promise.all([1, 2, 3, 4, 5, 6].map(trabalhador));
        /* faixas dentro de uma subpasta (ex.: "Stems MP3" de um .zip descompactado): desce até 2 níveis */
        const dentro = async (pastaId, nivel) => {
          let l = [];
          try { l = await consulta("'" + pastaId + "' in parents and trashed=false"); } catch (e) { return []; }
          let r = l.filter(ehAudio);
          if (!r.length && nivel < 2) for (const sp of l.filter((a) => a.mimeType === PASTA)) r = r.concat(await dentro(sp.id, nivel + 1));
          return r;
        };
        const porNome = {};
        for (const p of pastas) {
          const meus = arqs.filter((a) => (a.parents || []).indexOf(p.id) > -1);
          let audios = meus.filter(ehAudio);
          const subpastas = meus.filter((a) => a.mimeType === PASTA);
          if (!audios.length && subpastas.length) for (const sp of subpastas) audios = audios.concat(await dentro(sp.id, 1));
          /* a mesma faixa em MP3 e WAV: fica uma só */
          const porFaixa = {};
          audios.forEach((a) => { const k = normal(nomeFaixa(a.name)); const ja = porFaixa[k]; if (!ja || ext(a.name) < ext(ja.name)) porFaixa[k] = a; });
          const item = {
            musica: p.name, pastaId: p.id, _raiz: p._raiz,
            processando: meus.some((a) => a.name === MARCADOR),
            faixas: Object.values(porFaixa)
              .map((a) => ({ faixa: nomeFaixa(a.name), id: a.id, tamanho: Number(a.size || 0), atualizado: a.modifiedTime }))
              .sort((x, y) => ordem(x.faixa) - ordem(y.faixa)),
            outros: meus.filter((a) => !ehAudio(a) && a.mimeType !== PASTA && a.name !== MARCADOR).map((a) => a.name).slice(0, 6),
            subpastas: subpastas.map((a) => a.name).slice(0, 6)
          };
          /* a mesma música em duas pastas: fica a que tem mais faixas (empate: a da pasta principal) */
          const k = normal(p.name), ja = porNome[k];
          if (!ja || item.faixas.length > ja.faixas.length || (item.faixas.length === ja.faixas.length && item._raiz < ja._raiz)) porNome[k] = item;
        }
        return Object.values(porNome).sort((a, b) => a.musica.localeCompare(b.musica, 'pt-BR'));
      },
      baixar: async function (faixa) {
        if (temCache()) {
          try { const c = await caches.open(CACHE); const hit = await c.match(chaveCache(faixa)); if (hit) return await hit.blob(); } catch (e) {}
        }
        const r = await fetch(BASE + '/' + encodeURIComponent(faixa.id) + '?alt=media&key=' + encodeURIComponent(chave));
        if (!r.ok) {
          const d = await r.json().catch(() => ({}));
          throw new Error((d.error && d.error.message) || ('não foi possível baixar a faixa (HTTP ' + r.status + ')'));
        }
        const blob = await r.blob();
        if (temCache()) {
          try { const c = await caches.open(CACHE); await c.put(chaveCache(faixa), new Response(blob, { headers: { 'Content-Type': blob.type || 'audio/mpeg' } })); } catch (e) {}
        }
        return blob;
      },
      limparCache: async () => { if (temCache()) await caches.delete(CACHE); }
    };
  }

  // ------------------------------------------------------------------ utilidades
  const fmt = (s) => {
    s = Math.max(0, s || 0);
    const m = Math.floor(s / 60), r = Math.floor(s % 60);
    return m + ':' + String(r).padStart(2, '0');
  };
  const el = (tag, attrs, ...filhos) => {
    const e = document.createElement(tag);
    for (const k in (attrs || {})) {
      const v = attrs[k];
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'html') e.innerHTML = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
      else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    filhos.flat().forEach((f) => { if (f === null || f === undefined || f === false) return; e.append(f.nodeType ? f : document.createTextNode(String(f))); });
    return e;
  };
  const ic = (nome) => el('i', { class: 'fa-solid ' + nome, 'aria-hidden': 'true' });
  const limitar = (v, a, b) => Math.max(a, Math.min(b, v));
  const normal = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  // "Grande é o Senhor - voz.mp3" -> "voz"
  const nomeFaixa = (arquivo) => {
    const base = arquivo.replace(/\.[^.]+$/, '');
    const i = base.lastIndexOf(' - ');
    if (i >= 0) return base.slice(i + 3);
    // "TWM_HeIsTheLord_DRUMS-80bpm" -> "DRUMS"
    const b = base.replace(/[-_ ]?\d{2,3}\s?bpm$/i, '');
    const j = b.lastIndexOf('_');
    return (j >= 0 && j < b.length - 1) ? b.slice(j + 1) : b;
  };
  const nomeMusica = (arquivo) => {
    const base = arquivo.replace(/\.[^.]+$/, '');
    const i = base.lastIndexOf(' - ');
    return i >= 0 ? base.slice(0, i) : '';
  };
  const ORDEM = ['voz', 'back', 'guitarra', 'violao', 'piano', 'teclado', 'outros', 'baixo', 'bateria', 'instrumental'];
  const SINONIMOS = {
    voz: 'voz', vocal: 'voz', vocals: 'voz', voice: 'voz', vozes: 'voz', lead: 'voz',
    back: 'back', backing: 'back', bgv: 'back', bgvs: 'back', coro: 'back', backs: 'back',
    bateria: 'bateria', drums: 'bateria', drum: 'bateria', percussao: 'bateria',
    baixo: 'baixo', bass: 'baixo', 'synth bass': 'baixo',
    guitarra: 'guitarra', guitar: 'guitarra', guitars: 'guitarra', guitarras: 'guitarra', eg: 'guitarra',
    violao: 'violao', acoustic: 'violao', 'acoustic guitar': 'violao', ag: 'violao',
    piano: 'piano', keys: 'piano', teclado: 'teclado', teclados: 'teclado', synth: 'teclado', pad: 'teclado', pads: 'teclado',
    outros: 'outros', other: 'outros', others: 'outros', instrumental: 'instrumental', no_vocals: 'instrumental'
  };
  const TIPO = {
    voz: { ic: 'fa-microphone', cor: '#ff8fa3' }, back: { ic: 'fa-microphone-lines', cor: '#f5a8d0' },
    guitarra: { ic: 'fa-guitar', cor: '#e9b44c' }, violao: { ic: 'fa-guitar', cor: '#e0a07a' },
    piano: { ic: 'fa-music', cor: '#6fd3bd' }, teclado: { ic: 'fa-wave-square', cor: '#7cc7e8' },
    outros: { ic: 'fa-music', cor: '#a3b3ff' }, baixo: { ic: 'fa-guitar', cor: '#d9c55c' },
    bateria: { ic: 'fa-drum', cor: '#8fb4d8' }, instrumental: { ic: 'fa-music', cor: '#9fb0c8' },
    click: { ic: 'fa-stopwatch', cor: '#74b9f0' }, guia: { ic: 'fa-bullhorn', cor: '#b9a3e6' },
    grav: { ic: 'fa-circle-dot', cor: '#ff6b6b' }, x: { ic: 'fa-music', cor: '#9fb0c8' }
  };
  const tipoDe = (nome) => SINONIMOS[normal(nome)] || SINONIMOS[normal(nome).split(' ')[0]] || 'x';
  const ordem = (n) => { const i = ORDEM.indexOf(tipoDe(n)); return i < 0 ? 50 : i; };
  const NOMES_PARTE = ['Intro', 'Verso', 'Pré-refrão', 'Refrão', 'Ponte', 'Instrumental', 'Solo', 'Interlúdio', 'Final', 'Tag'];
  const corParte = (nome) => {
    const n = normal(nome);
    if (/^refr|^coro|^chorus/.test(n)) return '#d98324';
    if (/^verso|^verse|^estrofe/.test(n)) return '#7566d6';
    if (/^pre/.test(n)) return '#a864b0';
    if (/^ponte|^bridge/.test(n)) return '#c4524f';
    if (/^tag|^vamp/.test(n)) return '#b58a1f';
    if (/^final|^outro|^fim/.test(n)) return '#4d82b8';
    if (/^intro|^inter|^instr|^solo/.test(n)) return '#3f9a63';
    return '#6f8296';
  };
  const mistura = (hex, base, q) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.substr(i, 2), 16) * q + parseInt(base.substr(i, 2), 16) * (1 - q)).toString(16).padStart(2, '0')).join('');
  // etiqueta curta da parte quando ela é estreita na tela: "Pré-refrão 2" -> "Pr2"
  const siglaParte = (nome) => {
    const n = normal(nome), num = (/(\d+)$/.exec(n) || ['', ''])[1];
    const l = /^pre/.test(n) ? 'Pr' : /^intro/.test(n) ? 'In' : /^inter/.test(n) ? 'It' : /^instr/.test(n) ? 'Is' : /^final|^fim/.test(n) ? 'F' : n.charAt(0).toUpperCase();
    return l + num;
  };
  // fader em pé: posição (0 a 1) <-> volume, com mais curso perto do 0 dB, como numa mesa
  const CURVA = [[-60, 0], [-40, 0.17], [-30, 0.28], [-20, 0.4], [-12, 0.53], [-6, 0.66], [0, 0.82], [20 * Math.log10(1.5), 1]];
  const interp = (x, de, para) => {
    if (x <= CURVA[0][de]) return CURVA[0][para];
    for (let i = 1; i < CURVA.length; i++) if (x <= CURVA[i][de]) { const a = CURVA[i - 1], b = CURVA[i]; return a[para] + (x - a[de]) / (b[de] - a[de]) * (b[para] - a[para]); }
    return CURVA[CURVA.length - 1][para];
  };
  const volParaPos = (v) => v <= 0.001 ? 0 : interp(20 * Math.log10(v), 0, 1);
  const posParaVol = (x) => x <= 0.004 ? 0 : x >= 1 ? 1.5 : Math.pow(10, interp(x, 1, 0) / 20);
  // cor da tarja do canal na mesa, por família
  const TARJA = { voz: '#a39a2c', back: '#a39a2c', bateria: '#3f86c4', click: '#d9dee6', guia: '#d9dee6', grav: '#d64545' };
  const NOTAS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const NOTAS_B = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  const IDX_NOTA = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };
  const transporTom = (tom, n) => {
    const m = /^\s*([A-G][#b]?)(.*)$/.exec(tom || '');
    if (!m || IDX_NOTA[m[1]] === undefined) return '';
    const i = ((IDX_NOTA[m[1]] + n) % 12 + 12) % 12;
    return ((/b/.test(m[1]) || n < 0) ? NOTAS_B : NOTAS)[i] + m[2].trim();
  };
  const lerLocal = (k, padrao) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v === null ? padrao : v; } catch (e) { return padrao; } };
  const gravarLocal = (k, v) => { try { if (v === null || v === undefined) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* cheio */ } };
  const dB = (v) => v <= 0.001 ? '−∞' : ((v = 20 * Math.log10(v)) > 0 ? '+' : '') + v.toFixed(1);

  // ------------------------------------------------------------------ banco local (IndexedDB)
  const IDB = (() => {
    let aberto = null;
    function abrir() {
      if (aberto) return aberto;
      aberto = new Promise((ok, erro) => {
        if (!global.indexedDB) return erro(new Error('sem IndexedDB'));
        const r = indexedDB.open('usc-estudio', 1);
        r.onupgradeneeded = () => {
          const db = r.result;
          if (!db.objectStoreNames.contains('cache')) db.createObjectStore('cache');
          if (!db.objectStoreNames.contains('grav')) db.createObjectStore('grav', { keyPath: 'id' });
        };
        r.onsuccess = () => ok(r.result);
        r.onerror = () => erro(r.error);
      });
      aberto.catch(() => { aberto = null; });
      return aberto;
    }
    function tx(loja, modo, fn) {
      return abrir().then((db) => new Promise((ok, erro) => {
        const t = db.transaction(loja, modo);
        const req = fn(t.objectStore(loja));
        t.oncomplete = () => ok(req ? req.result : undefined);
        t.onerror = () => erro(t.error); t.onabort = () => erro(t.error);
      }));
    }
    return {
      ler: (loja, k) => tx(loja, 'readonly', (s) => s.get(k)).catch(() => undefined),
      gravar: (loja, v, k) => tx(loja, 'readwrite', (s) => (k === undefined ? s.put(v) : s.put(v, k))).catch(() => undefined),
      apagar: (loja, k) => tx(loja, 'readwrite', (s) => s.delete(k)).catch(() => undefined),
      todos: (loja) => tx(loja, 'readonly', (s) => s.getAll()).then((l) => l || []).catch(() => [])
    };
  })();

  // ------------------------------------------------------------------ análise do áudio (forma de onda, BPM, partes)
  /** Decodifica num relógio baixo (8 kHz, mono): leve para a memória do celular. */
  async function decodificarLeve(blob) {
    const ab = await blob.arrayBuffer();
    const OAC = global.OfflineAudioContext || global.webkitOfflineAudioContext;
    if (!OAC) throw new Error('sem OfflineAudioContext');
    let buf = null;
    for (const sr of [8000, 16000, 22050, 44100]) {
      try {
        const oc = new OAC(1, sr, sr);
        buf = await new Promise((ok, erro) => { const p = oc.decodeAudioData(ab.slice(0), ok, erro); if (p && p.then) p.then(ok, erro); });
        if (buf) break;
      } catch (e) { buf = null; }
    }
    if (!buf) throw new Error('não consegui ler o áudio');
    const n = buf.length, c = buf.numberOfChannels;
    let x = buf.getChannelData(0);
    if (c > 1) {
      const y = new Float32Array(n);
      for (let ch = 0; ch < c; ch++) { const d = buf.getChannelData(ch); for (let i = 0; i < n; i++) y[i] += d[i] / c; }
      x = y;
    }
    return { x, sr: buf.sampleRate };
  }
  /** Picos (para desenhar) e volume (RMS) a cada 10 ms. */
  function medir(x, sr) {
    const hop = sr / 100, n = Math.floor(x.length / hop);
    const picos = new Uint8Array(n), rms = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.floor(i * hop), b = Math.floor((i + 1) * hop);
      let m = 0, e = 0;
      for (let k = a; k < b; k++) { const v = x[k]; const av = v < 0 ? -v : v; if (av > m) m = av; e += v * v; }
      picos[i] = Math.min(255, Math.round(m * 255));
      rms[i] = Math.sqrt(e / Math.max(1, b - a));
    }
    return { picos, rms };
  }
  const media = (a) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return a.length ? s / a.length : 0; };
  const percentil = (a, p) => { const b = Array.from(a).filter((v) => v > 0).sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(b.length * p))] : 0; };
  function ataques(rms) {
    const o = new Float32Array(rms.length);
    for (let i = 1; i < rms.length; i++) { const d = rms[i] - rms[i - 1]; o[i] = d > 0 ? d : 0; }
    return o;
  }
  function pontuar(o, P) {
    let melhor = -1, fase = 0;
    const passo = Math.max(1, P / 40);
    for (let ph = 0; ph < P; ph += passo) {
      let s = 0, c = 0;
      for (let t = ph; t < o.length - 1; t += P) { const i = t | 0, f = t - i; s += o[i] * (1 - f) + o[i + 1] * f; c++; }
      s /= c || 1;
      if (s > melhor) { melhor = s; fase = ph; }
    }
    return { s: melhor, fase };
  }
  /** Acha BPM e onde cai o primeiro tempo (o "1" do compasso). */
  function detectarGrade(o, oBarra, dica, comp) {
    const m = media(o);
    if (!(m > 0)) return null;
    comp = comp || 4;
    const temDica = dica >= 40 && dica <= 240;
    let melhor = null;
    const testar = (b) => { const r = pontuar(o, 6000 / b); if (!melhor || r.s > melhor.s) melhor = { bpm: b, s: r.s, fase: r.fase }; };
    if (temDica) { for (let b = dica * 0.97; b <= dica * 1.03; b += 0.05) testar(b); }
    else {
      for (let b = 70; b <= 160; b += 0.5) testar(b);
      const b0 = melhor.bpm;
      for (let b = b0 - 0.5; b <= b0 + 0.5; b += 0.05) testar(b);
    }
    const confianca = melhor.s / m;
    if (!temDica && confianca < 1.35) return null;
    let bpm = melhor.bpm;
    if (Math.abs(bpm - Math.round(bpm)) < 0.12) bpm = Math.round(bpm);
    if (temDica && Math.abs(bpm - dica) < 0.35) bpm = dica;
    const P = 6000 / bpm, fase = pontuar(o, P).fase;
    // qual dos tempos é o "1": onde a bateria/baixo e as mudanças de volume batem mais forte
    let k1 = 0, sk = -1;
    for (let k = 0; k < comp; k++) {
      let s = 0;
      for (let t = fase + k * P; t < oBarra.length - 1; t += P * comp) s += oBarra[t | 0];
      if (s > sk) { sk = s; k1 = k; }
    }
    const batida = 60 / bpm, barra = batida * comp;
    let ini = (fase + k1 * P) / 100;
    ini = ((ini % barra) + barra) % barra;
    return { bpm, ini: Math.round(ini * 1000) / 1000, comp, confianca: Math.round(confianca * 100) / 100 };
  }
  /** Sugere as partes (Intro, Verso, Refrão...) pelo que cada faixa faz em cada compasso. */
  function sugerirPartes(faixas, g, dur) {
    if (!g || !faixas.length || !(dur > 0)) return [];
    const barra = g.comp * 60 / g.bpm;
    const inicios = [];
    for (let t = g.ini - Math.ceil(g.ini / barra) * barra; t < dur - barra * 0.5; t += barra) inicios.push(t);
    const nb = inicios.length;
    if (nb < 8) return [{ t: 0, nome: 'Música' }];
    const dims = faixas.map((f) => {
      const v = inicios.map((t) => {
        const a = Math.max(0, Math.floor(t * 100)), b = Math.min(f.rms.length, Math.floor((t + barra) * 100));
        let s = 0; for (let i = a; i < b; i++) s += f.rms[i];
        return b > a ? s / (b - a) : 0;
      });
      const ref = percentil(v, 0.95) || 1;
      return { tipo: f.tipo, v: v.map((x) => Math.min(1.5, x / ref)) };
    });
    const vet = (b) => dims.map((d) => d.v[limitar(b, 0, nb - 1)]);
    const dist = (a, b) => Math.sqrt(a.reduce((s, x, i) => s + (x - b[i]) * (x - b[i]), 0));
    const mediaVet = (a, b) => { const r = dims.map(() => 0); let c = 0; for (let i = a; i < b; i++) { if (i < 0 || i >= nb) continue; vet(i).forEach((x, k) => { r[k] += x; }); c++; } return r.map((x) => x / (c || 1)); };
    const total = inicios.map((_, b) => vet(b).reduce((s, x) => s + x, 0));
    const maxT = Math.max(...total);
    let primeira = total.findIndex((x) => x > maxT * 0.15); if (primeira < 0) primeira = 0;
    const nov = inicios.map((_, b) => (b < 2 || b > nb - 2) ? 0 : dist(mediaVet(b - 4, b), mediaVet(b, b + 4)) + 0.5 * dist(vet(b - 1), vet(b)));
    const nm = media(nov), dp = Math.sqrt(media(nov.map((x) => (x - nm) * (x - nm))));
    const limiar = nm + 0.55 * dp;
    const cand = nov.map((v, b) => ({ v, b })).filter((c) => c.v >= limiar).sort((a, b) => b.v - a.v);
    const escolhidos = [];
    for (const c of cand) {
      let b = c.b;
      // prefere começar em frases de 4 compassos a partir da entrada da música
      for (const d of [0, -1, 1, -2, 2]) { const bb = b + d; if (bb > 1 && bb < nb && (bb - primeira) % 4 === 0 && nov[bb] >= c.v * 0.7) { b = bb; break; } }
      if (escolhidos.some((x) => Math.abs(x - b) < 4)) continue;
      if (b < 2 || nb - b < 2) continue;
      escolhidos.push(b);
      if (escolhidos.length >= 13) break;
    }
    if (primeira >= 2 && !escolhidos.some((x) => Math.abs(x - primeira) < 2)) escolhidos.push(primeira);
    const bordas = [0].concat(escolhidos.sort((a, b) => a - b));
    const voz = dims.findIndex((d) => d.tipo === 'voz');
    let secoes = bordas.map((b, i) => {
      const fim = i + 1 < bordas.length ? bordas[i + 1] : nb;
      const mv = mediaVet(b, fim);
      return { b, fim, mv, forca: mv.reduce((s, x) => s + x, 0), voz: voz >= 0 ? mv[voz] : 0.5 };
    });
    const temVoz = (s) => voz < 0 ? s.forca > 0.6 * dims.length * 0.5 : s.voz > 0.35;
    // agrupa partes parecidas
    let grupo = 0;
    secoes.forEach((s, i) => {
      if (s.g !== undefined) return;
      s.g = grupo;
      for (let j = i + 1; j < secoes.length; j++) {
        const o = secoes[j];
        if (o.g === undefined && dist(s.mv, o.mv) < 0.22 * Math.sqrt(dims.length)) o.g = grupo;
      }
      grupo++;
    });
    const cont = {}; secoes.forEach((s) => { cont[s.g] = (cont[s.g] || 0) + 1; });
    const vocais = secoes.filter(temVoz);
    let gRefrao = -1;
    const fortes = vocais.filter((s) => cont[s.g] >= 2).sort((a, b) => b.forca - a.forca);
    if (fortes.length) gRefrao = fortes[0].g;
    const gVerso = vocais.length ? vocais.find((s) => s.g !== gRefrao)?.g ?? -2 : -2;
    const vistoRefrao = { v: false };
    secoes.forEach((s, i) => {
      if (!temVoz(s)) {
        s.nome = i === 0 ? 'Intro' : (i === secoes.length - 1 ? 'Final' : 'Instrumental');
        return;
      }
      if (s.g === gRefrao) { s.nome = 'Refrão'; vistoRefrao.v = true; return; }
      const prox = secoes[i + 1];
      if (prox && prox.g === gRefrao && s.g !== gVerso) { s.nome = 'Pré-refrão'; return; }
      if (vistoRefrao.v && cont[s.g] === 1 && s.g !== gVerso) { s.nome = 'Ponte'; return; }
      s.nome = 'Verso';
    });
    // junta partes vizinhas iguais
    secoes = secoes.filter((s, i) => !(i > 0 && secoes[i - 1].nome === s.nome && secoes[i - 1].g === s.g && s.nome !== 'Refrão'));
    const n = {}, tot = {};
    secoes.forEach((s) => { tot[s.nome] = (tot[s.nome] || 0) + 1; });
    return secoes.map((s, i) => {
      n[s.nome] = (n[s.nome] || 0) + 1;
      const nome = tot[s.nome] > 1 && !/^(Intro|Final)$/.test(s.nome) ? s.nome + ' ' + n[s.nome] : s.nome;
      return { t: i === 0 ? 0 : Math.max(0, Math.round(inicios[s.b] * 1000) / 1000), nome };
    });
  }
  function codificarWav(pcm, sr) {
    const n = pcm.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const txt = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    txt(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); txt(8, 'WAVE'); txt(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true);
    v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); txt(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0, o = 44; i < n; i++, o += 2) { const s = Math.max(-1, Math.min(1, pcm[i])); v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
    return new Blob([buf], { type: 'audio/wav' });
  }

  // ------------------------------------------------------------------ processadores de áudio (tom e gravação)
  const WORKLET = `
  class USCTom extends AudioWorkletProcessor {
    constructor(){ super(); this.r=1; this.N=Math.round(sampleRate*0.07); this.L=32768; this.b=[new Float32Array(32768),new Float32Array(32768)]; this.w=0; this.p=0;
      this.port.onmessage=(e)=>{ this.r=e.data&&e.data.r||1; }; }
    ler(b,x){ const L=this.L; x=((x%L)+L)%L; const i=x|0, f=x-i; return b[i]*(1-f)+b[(i+1)&(L-1)]*f; }
    process(ins,outs){
      const i=ins[0], o=outs[0]; if(!o||!o.length) return true; const n=o[0].length;
      if(!i||!i.length){ for(const c of o) c.fill(0); return true; }
      const N=this.N, L=this.L, r=this.r, ch=Math.min(2,o.length), inc=(r-1)/N;
      for(let k=0;k<n;k++){
        for(let c=0;c<2;c++) this.b[c][this.w]=i[Math.min(c,i.length-1)][k];
        if(r===1){ for(let c=0;c<ch;c++) o[c][k]=i[Math.min(c,i.length-1)][k]; }
        else {
          const p=this.p; let p2=p+0.5; if(p2>=1) p2-=1;
          const d1=(1-p)*N+1, d2=(1-p2)*N+1, s=Math.sin(Math.PI*p), w1=s*s, w2=1-w1;
          for(let c=0;c<ch;c++) o[c][k]=this.ler(this.b[c],this.w-d1)*w1+this.ler(this.b[c],this.w-d2)*w2;
          let np=p+inc; if(np>=1) np-=1; else if(np<0) np+=1; this.p=np;
        }
        this.w=(this.w+1)&(L-1);
      }
      for(let c=ch;c<o.length;c++) o[c].set(o[0]);
      return true;
    }
  }
  registerProcessor('usc-tom', USCTom);
  class USCGrav extends AudioWorkletProcessor {
    constructor(){ super(); this.on=true; this.buf=new Float32Array(4096); this.n=0; this.f0=0;
      this.port.onmessage=(e)=>{ if(e.data==='parar'){ this.enviar(); this.on=false; } }; }
    enviar(){ if(this.n){ const d=this.buf.slice(0,this.n); this.port.postMessage({f:this.f0,d},[d.buffer]); this.n=0; } }
    process(ins){
      if(!this.on) return false;
      const i=ins[0]; if(!i||!i[0]) return true; const a=i[0], b=i[1];
      if(this.n===0) this.f0=currentFrame;
      for(let k=0;k<a.length;k++){ this.buf[this.n++]=b?(a[k]+b[k])/2:a[k]; if(this.n>=this.buf.length){ this.enviar(); this.f0=currentFrame+k+1; } }
      return true;
    }
  }
  registerProcessor('usc-grav', USCGrav);`;

  // ------------------------------------------------------------------ estilo
  const ESTILO = `
  .mte{--bg:#0c0f13;--bg2:#161a20;--bt:#262c35;--linha:#363e4a;--fg:#f1f4f8;--sub:#a3adbb;--acc:#9277f5;--acc2:#7357e8;--verde:#2fc466;--amb:#f3b83a;--red:#e8262b;--mesa:#272e39;--mesa2:#465468;--colw:108px;--rowh:66px;
    position:relative;display:grid;height:100%;min-height:0;width:100%;background:var(--bg);color:var(--fg);
    grid-template-columns:auto minmax(0,1fr) auto;
    grid-template-rows:auto auto auto auto minmax(0,1fr) auto auto auto;
    grid-template-areas:"volta vista tempo" "cartoes cartoes cartoes" "modos modos modos" "dica dica dica" "area area area" "status status status" "ferr ferr ferr" "trans trans trans";
    font:14px/1.35 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow:hidden;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}
  .mte *{box-sizing:border-box}
  .mte button{font:inherit;color:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent}
  .mte button:disabled{opacity:.35;cursor:default}
  .mte-x{grid-area:volta;width:44px;height:44px;margin:8px 0 6px 10px;margin-top:max(8px,env(safe-area-inset-top));border-radius:9px;background:var(--bt);border:1px solid var(--linha);font-size:17px;display:flex;align-items:center;justify-content:center}
  .mte-tempo{grid-area:tempo;align-self:center;padding:0 12px 0 6px;padding-top:env(safe-area-inset-top);text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;color:var(--sub);font-weight:700;font-size:13px}
  .mte-tempo b{margin-right:4px;color:var(--fg);font-size:23px;font-weight:800;letter-spacing:-.02em}
  .mte-vista{grid-area:vista;align-self:center;padding-top:env(safe-area-inset-top);display:flex;gap:6px;margin-left:8px;min-width:0}
  .mte-seg{display:flex;border-radius:9px;border:1px solid var(--linha);background:var(--bt);overflow:hidden}
  .mte-seg button{height:42px;padding:0 11px;border:0;background:transparent;color:var(--sub);font-weight:700;font-size:13px}
  .mte-seg button+button{border-left:1px solid var(--linha)}
  .mte-seg button.on{background:#3a3169;color:#fff}
  .mte-seg.z button{padding:0;width:36px;font-size:13.5px;color:var(--fg)}
  .mte-cartoes{grid-area:cartoes;display:flex;gap:8px;overflow-x:auto;padding:2px 10px 8px;scrollbar-width:none;overscroll-behavior-x:contain}
  .mte-cartoes::-webkit-scrollbar,.mte-chips::-webkit-scrollbar,.mte-ferr::-webkit-scrollbar{display:none}
  .mte-ct{position:relative;flex:0 0 212px;height:62px;display:flex;align-items:center;gap:9px;padding:4px;border-radius:9px;background:var(--bg2);border:2px solid var(--linha);text-align:left;overflow:hidden}
  .mte-ct.atual{background:#123a24;border-color:var(--verde);cursor:default}
  .mte-ct:only-child{flex:1 1 auto}
  .mte-capa{flex:0 0 70px;height:100%;border-radius:5px;background:#2b333f center/cover no-repeat;display:flex;align-items:center;justify-content:center;color:#8794a6;font-size:19px}
  .mte-ct .tx{flex:1;min-width:0}
  .mte-ct b,.mte-ct small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .mte-ct b{font-size:14px;font-weight:800}
  .mte-ct small{font-size:12px;font-weight:700;color:#6cb8e6;font-variant-numeric:tabular-nums}
  .mte-ct.atual small{color:#67d991}
  .mte-ct .and{position:absolute;left:0;bottom:0;height:3px;width:100%;background:var(--verde);transform-origin:0 50%;transform:scaleX(0)}
  .mte-barra{grid-area:modos;display:flex;flex-wrap:wrap;gap:7px;padding:0 10px 7px;align-items:center;min-width:0}
  .mte-modos{flex:1 1 300px;display:flex;border-radius:9px;background:var(--bt);border:1px solid var(--linha);overflow:hidden}
  .mte-md{flex:1 1 0;min-width:0;height:38px;border:0;background:transparent;color:var(--sub);font-weight:700;font-size:13px;display:flex;align-items:center;justify-content:center;gap:7px;white-space:nowrap}
  .mte-md+.mte-md{border-left:1px solid var(--linha)}
  .mte-md span{overflow:hidden;text-overflow:ellipsis}
  .mte-md.on{background:#3a3169;color:#fff}
  .mte-md.on i{color:#c3b4ff}
  .mte-dica{grid-area:dica;display:none;padding:0 12px 8px;color:var(--sub);font-size:12.5px;flex-wrap:wrap;align-items:center;gap:6px}
  .mte-dica.on{display:flex}
  .mte-dica span{flex:1 1 200px}
  .mte-mini{padding:8px 11px;border-radius:8px;background:var(--bt);border:1px solid var(--linha);font-size:12.5px;font-weight:700;color:var(--fg);white-space:nowrap}
  .mte-mini.pri{background:var(--acc2);border-color:var(--acc2);color:#fff}
  .mte-ferr{grid-area:ferr;display:grid;grid-template-columns:repeat(var(--n,6),minmax(0,1fr));gap:4px;padding:4px 6px 0}
  .mte-fb{min-width:0;height:54px;padding:4px 0;border-radius:9px;background:var(--bt);border:1px solid var(--linha);display:flex;flex-direction:column;align-items:center;justify-content:center;color:var(--fg)}
  .mte-fb i{font-size:14px;margin-bottom:2px}
  .mte-fb .r{font-size:min(11px,2.7vw);font-weight:700;letter-spacing:-.01em;line-height:1.15;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .mte-fb .v{font-size:10.5px;color:var(--sub);line-height:1.2;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
  .mte-fb.mudado{border-color:var(--amb)}
  .mte-fb.mudado .v{color:var(--amb)}
  .mte-fb.pular{display:none}
  .mte-fb:active,.mte-tb:active{background:#343c48}
  .mte-chips{flex:1 1 100%;display:flex;gap:5px;overflow-x:auto;scrollbar-width:none;min-height:34px;min-width:0}
  .mte-chip{flex:0 0 auto;height:34px;display:flex;align-items:center;gap:7px;padding:0 11px;border-radius:7px;background:var(--cp);border:2px solid transparent;font-weight:800;font-size:13px;white-space:nowrap;color:#fff}
  .mte-chip small{color:#e2e6ee;font-weight:600;font-size:11.5px;font-variant-numeric:tabular-nums}
  .mte-chip.atual{border-color:#fff}
  .mte-chip.loop::after{content:"↻";font-size:15px;line-height:1}
  .mte-chip.fila{animation:mtePulso .8s infinite}
  .mte-chips .vazio{color:var(--sub);font-size:12.5px;padding:8px 2px}
  .mte-area{grid-area:area;position:relative;min-height:0;min-width:0;display:flex;flex-direction:column;border-top:1px solid #2a313b}
  .mte-cab{display:flex;flex:0 0 auto;background:var(--bg)}
  .mte-canto{display:none;flex:0 0 var(--colw);width:var(--colw);border-right:1px solid var(--linha);align-items:flex-end;padding:0 8px 7px;font-size:12px;color:var(--sub);font-weight:700}
  .mte-regua{flex:1;min-width:0;position:relative;height:clamp(112px,20vh,190px)}
  .v-faixas .mte-regua{height:58px}
  .v-faixas .mte-canto{display:flex}
  .mte-regua canvas,.mte-cv canvas{position:absolute;left:0;top:0;display:block;touch-action:pan-y}
  .mte-rol{position:relative;flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;border-top:1px solid var(--linha)}
  .v-mesa .mte-rol,.v-faixas .mte-mesa{display:none}
  .mte-linhas{display:flex;position:relative;min-height:100%}
  .mte-cols{flex:0 0 var(--colw);width:var(--colw);border-right:1px solid var(--linha);background:var(--mesa)}
  .mte-fx{height:var(--rowh);padding:6px 5px 6px 8px;border-bottom:1px solid #1a1f27;display:flex;flex-direction:column;justify-content:space-between}
  .mte-fx .nm{display:flex;align-items:center;gap:6px;font-weight:800;font-size:13.5px;background:none;border:0;padding:0;text-align:left;min-width:0}
  .mte-fx .nm span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-transform:capitalize}
  .mte-fx .nm i{color:var(--c);font-size:13px;width:15px;text-align:center;flex:0 0 auto}
  .mte-fx .bt{display:flex;gap:6px;align-items:center}
  .mte-fx .bt .vol{display:none;flex:1;min-width:0;height:26px}
  .mte-ms{width:38px;height:28px;border-radius:6px;background:#38414e;border:1px solid #4a5564;font-weight:800;font-size:12.5px}
  .mte-ms.m.on{background:var(--red);border-color:var(--red);color:#fff}
  .mte-ms.s.on{background:var(--amb);border-color:var(--amb);color:#1d1600}
  .mte-cv{flex:1;min-width:0;position:relative}

  /* mesa: um canal em pé por faixa */
  .mte-mesa{flex:1;min-height:0;display:flex;overflow-x:auto;overflow-y:hidden;overscroll-behavior-x:contain;background:var(--mesa);border-top:2px solid #0a0c0f;scrollbar-color:#566375 #1b2028;scrollbar-width:thin}
  .mte-cn{flex:1 0 76px;max-width:120px;min-width:0;display:flex;flex-direction:column;align-items:center;border-right:1px solid #171b21;padding-top:8px;background:var(--mesa)}
  .mte-cn.fim{background:var(--mesa2)}
  .mte-cn.fim.pri{margin-left:auto;border-left:2px solid #171b21}
  .mte-cn .sm{display:flex;gap:4px;padding:0 4px}
  .mte-cn .mte-ms{width:32px;height:32px}
  .mte-cn .cur{position:relative;flex:1;min-height:0;width:100%;max-width:78px;margin:12px 0 8px;touch-action:pan-x;cursor:grab;outline-offset:2px}
  .mte-cn .cur:focus-visible{outline:2px solid var(--acc)}
  .mte-cn .esc{position:absolute;left:0;width:19px;text-align:right;font-size:10px;line-height:1;font-weight:700;color:#aab4c2;transform:translateY(50%);font-variant-numeric:tabular-nums;pointer-events:none}
  .mte-cn .esc::after{content:"";position:absolute;left:23px;top:50%;width:24px;height:1px;background:#4d5868}
  .mte-cn.fim .esc{color:#d5dce6}.mte-cn.fim .esc::after{background:#71809a}
  .mte-cn .tri{position:absolute;left:calc(50% - 6px);top:0;bottom:0;width:4px;border-radius:2px;background:#0d1014;pointer-events:none}
  .mte-cn .tri i{position:absolute;left:1px;right:1px;bottom:0;background:#b9c1cc}
  .mte-cn .cap{position:absolute;left:calc(50% - 18px);width:28px;height:44px;margin-bottom:-22px;border-radius:4px;border:1px solid #14171c;background:linear-gradient(#a9b0ba 0,#7b838f 30%,#555d69 47%,#f7f9fb 47%,#f7f9fb 53%,#59616d 53%,#808894 72%,#a4abb5 100%);box-shadow:0 3px 5px rgba(0,0,0,.45);pointer-events:none}
  .mte-cn .med{position:absolute;right:6px;top:0;bottom:0;width:9px;border-radius:2px;background:linear-gradient(to top,#22c84a 0,#22c84a 66%,#e6c229 66%,#f09a1e 82%,#e8262b 82%);overflow:hidden;pointer-events:none}
  .mte-cn .med i{position:absolute;inset:0;background:#0d1014;transform-origin:50% 0}
  .mte-cn .med u{position:absolute;left:0;right:0;height:2px;bottom:0;background:#f3b83a;opacity:0}
  .mte-cn .db{font-size:12px;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap;padding-bottom:6px}
  .mte-cn .nm{width:100%;min-height:38px;border:0;border-top:1px solid #0d1014;background:var(--t);color:#0c1410;font-weight:800;font-size:12.5px;line-height:1.1;padding:3px 4px;overflow:hidden;overflow-wrap:anywhere;display:flex;align-items:center;justify-content:center;text-align:center}
  .mte-cn .nm::first-letter{text-transform:uppercase}
  .mte-cn.calado .cap{opacity:.6}
  .mte-cn.calado .db{color:#8792a2}

  .mte-espera{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;text-align:center;padding:24px;color:var(--sub);background:var(--bg);z-index:4}
  .mte-espera .gira{width:34px;height:34px;border-radius:50%;border:3px solid #333b47;border-top-color:var(--acc);animation:mteGira 0.9s linear infinite}
  .mte-espera.erro .gira{display:none}
  .mte-cont{position:absolute;inset:0;display:none;align-items:center;justify-content:center;pointer-events:none;z-index:6;font-size:120px;font-weight:900;color:#fff;text-shadow:0 3px 14px #000}
  .mte-cont.on{display:flex}
  .mte-status{grid-area:status;display:flex;align-items:center;gap:8px;padding:5px 12px 2px;color:var(--sub);font-size:12.5px;min-height:26px;overflow:hidden}
  .mte-pula{flex:none;display:flex;align-items:center;gap:6px;height:32px;padding:0 10px;border:1px solid var(--line);border-radius:8px;background:var(--bt);color:var(--fg);font:600 12px/1 inherit;font-family:inherit;cursor:pointer}
  .mte-status.gravando{color:#ff8a8a}
  .mte-status .t{overflow:hidden;flex:1;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;line-height:1.3}
  .mte-trans{grid-area:trans;display:flex;align-items:center;justify-content:space-between;gap:6px;padding:7px 8px;padding-bottom:max(8px,env(safe-area-inset-bottom))}
  .mte-tb{flex:1 1 0;max-width:86px;min-width:0;height:54px;border-radius:9px;border:1px solid var(--linha);background:var(--bt);font-size:17px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;color:var(--fg)}
  .mte-tb small{font-size:11px;font-weight:700;line-height:1}
  .mte-tb.on{border:2px solid var(--acc);background:#2c2553;color:#d4c9ff}
  .mte-tb.rec i{color:#ff4b4f}
  .mte-tb.rec.on{border-color:var(--red);background:#4a1518;color:#fff;animation:mtePulso 1s infinite}
  .mte-play{flex:0 0 66px;width:66px;height:66px;border-radius:50%;border:0;background:var(--acc2);color:#fff;font-size:25px;display:flex;align-items:center;justify-content:center}
  .mte-play:active{transform:scale(.95)}
  .mte-fundo{position:absolute;inset:0;background:rgba(4,6,9,.6);z-index:20;opacity:0;pointer-events:none;transition:opacity .18s}
  .mte-fundo.on{opacity:1;pointer-events:auto}
  .mte-folha{position:absolute;left:0;right:0;bottom:0;max-width:600px;margin:0 auto;max-height:84%;overflow-y:auto;overscroll-behavior:contain;background:#1a1f27;border:1px solid var(--linha);border-bottom:0;border-radius:14px 14px 0 0;padding:8px 14px max(18px,env(safe-area-inset-bottom));z-index:21;transform:translateY(104%);visibility:hidden;transition:transform .2s ease,visibility 0s .2s;-webkit-user-select:text;user-select:text}
  .mte-folha.on{transform:none;visibility:visible;transition:transform .2s ease}
  .mte-folha .alca{width:42px;height:5px;border-radius:3px;background:#465161;margin:2px auto 10px}
  .mte-folha h3{margin:0 0 4px;font-size:16px;display:flex;align-items:center;gap:9px}
  .mte-folha h3 i{color:var(--acc)}
  .mte-folha .sub{color:var(--sub);font-size:12.5px;margin:0 0 10px}
  .mte-folha .bloco{border-top:1px solid var(--linha);padding:10px 0}
  .mte-folha .rot{font-size:13px;color:var(--fg);font-weight:800;margin-bottom:6px}
  .mte-lin{display:flex;align-items:center;gap:8px;margin:6px 0;flex-wrap:wrap}
  .mte-lin .cresce{flex:1;min-width:120px}
  .mte-bt{padding:9px 12px;border-radius:8px;background:var(--bt);border:1px solid var(--linha);font-weight:700;font-size:13.5px;display:inline-flex;align-items:center;gap:7px}
  .mte-bt.pri{background:var(--acc2);border-color:var(--acc2);color:#fff}
  .mte-bt.on{border-color:var(--acc);color:#fff;background:#3a3169}
  .mte-bt.perigo{color:#ff8a8a}
  .mte-grade{display:grid;grid-template-columns:repeat(auto-fill,minmax(88px,1fr));gap:6px}
  .mte-vozes{display:grid;grid-template-columns:1fr 1fr;gap:6px}
  .mte-vozes .mte-bt{justify-content:center;min-height:48px}
  .mte-vozes small{display:block;font-weight:400;font-size:12px;color:var(--sub)}
  .mte-sw{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 0;font-weight:600}
  .mte-sw small{display:block;color:var(--sub);font-weight:400;font-size:12px}
  .mte-sw input{width:44px;height:24px;accent-color:var(--acc);flex:0 0 auto}
  .mte input[type=range]{width:100%;accent-color:var(--acc);height:30px}
  .mte input[type=text],.mte input[type=number]{background:#0f1216;border:1px solid var(--linha);color:var(--fg);border-radius:8px;padding:9px 10px;font:inherit;min-width:0}
  .mte-canal{display:grid;grid-template-columns:1fr auto auto;gap:6px 8px;align-items:center;padding:9px 0;border-bottom:1px solid var(--linha)}
  .mte-canal .nm{font-weight:800;display:flex;align-items:center;gap:7px;text-transform:capitalize}
  .mte-canal .nm i{color:var(--c)}
  .mte-canal .fds{grid-column:1/-1;display:grid;grid-template-columns:minmax(0,1.7fr) minmax(0,1fr);gap:0 14px}
  .mte-canal .fds .fd:only-child{grid-column:1/-1}
  .mte-canal .fd{display:grid;grid-template-columns:auto minmax(0,1fr) 34px;gap:6px;align-items:center;font-size:12px;color:var(--sub)}
  .mte-canal .fd b{color:var(--fg);font-variant-numeric:tabular-nums;text-align:right;font-weight:600}
  .mte-cifra{white-space:pre;overflow-x:auto;font:13.5px/1.5 ui-monospace,Menlo,Consolas,monospace;color:var(--fg);-webkit-user-select:text;user-select:text}
  .mte-cifra .cx-c{color:var(--amb);font-weight:700}
  .mte-cifra .cx-s{color:var(--acc);font-weight:700}
  .mte-aviso{background:#1a2a17;border:1px solid #2f5130;color:#bfe3bf;border-radius:11px;padding:8px 10px;font-size:12.5px;margin:6px 0}
  .mte-aviso.am{background:#2a2410;border-color:#5a4a16;color:#f4dd9a}
  @keyframes mtePulso{50%{opacity:.45}}
  @keyframes mteGira{to{transform:rotate(360deg)}}
  .mte button:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
  @media (max-width:370px){.mte-ferr{gap:3px;padding:4px 4px 0}.mte-md i{display:none}.mte-seg button{padding:0 8px}.mte-seg.z button{width:31px}.mte-tempo b{font-size:19px}}
  @media (min-width:760px){.mte{--colw:230px;--rowh:74px}.mte-fx .bt .vol{display:block}
    .mte-modos{flex:0 0 400px}.mte-chips{flex:1 1 200px}.mte-ct{flex-basis:250px}.mte-ct:only-child{flex:0 1 420px}.mte-cn{flex-basis:88px}}
  @media (min-width:980px){
    .mte{grid-template-columns:auto auto minmax(0,1fr) auto;grid-template-rows:auto auto auto auto minmax(0,1fr) auto;
      grid-template-areas:"volta trans ferr tempo" "cartoes cartoes cartoes cartoes" "modos modos modos vista" "dica dica dica dica" "area area area area" "status status status status"}
    .mte-x,.mte-tb{height:56px}.mte-tb{flex:0 0 66px}.mte-play{flex-basis:62px;height:62px}
    .mte-trans{padding:9px 0 9px 8px}
    .mte-ferr{align-items:center;padding:0 8px}.mte-fb{height:56px}.mte-fb.pular{display:flex}.mte-pula{display:none}
    .mte-tempo{padding:0 16px 0 6px}.mte-tempo b{font-size:32px}.mte-tempo span{font-size:16px}
    .mte-ct{height:72px}.mte-capa{flex-basis:96px}
    .mte-vista{align-self:start;margin:0 10px 0 0}.mte-seg button{height:38px}
    .mte-status{padding:5px 14px 7px}
  }
  @media (max-height:700px) and (max-width:979px){.mte-ct{height:50px}.mte-capa{flex-basis:56px}.mte-regua{height:98px}.mte-fb{height:46px}.mte-fb i{display:none}.mte-tb{height:46px}.mte-play{flex-basis:54px;height:54px}
    .mte-regua{height:88px}.mte-cn{padding-top:5px}.mte-cn .mte-ms{height:28px}.mte-cn .cur{margin:8px 0 5px}.mte-cn .cap{height:30px;margin-bottom:-15px}.mte-cn .nm{min-height:27px}.mte-cn .db{padding-bottom:3px}.mte-cn .esc.x,.mte-cn .esc.y{display:none}
    .mte-status{padding-top:2px;min-height:20px}.mte-status .t{-webkit-line-clamp:1}.mte-trans{padding-top:5px}}
  @media (max-height:520px){
    .mte{grid-template-columns:auto auto minmax(0,1fr) auto;grid-template-rows:auto auto auto minmax(0,1fr) auto;
      grid-template-areas:"volta trans ferr tempo" "modos modos modos vista" "dica dica dica dica" "area area area area" "status status status status"}
    .mte-cartoes{display:none}.mte-x,.mte-tb,.mte-fb{height:42px}.mte-x{margin-top:5px;margin-bottom:5px}.mte-tb{flex:0 0 42px}.mte-tb small,.mte-fb i{display:none}.mte-play{flex-basis:44px;height:44px;font-size:17px}
    .mte-trans{padding:4px 0 4px 6px;gap:4px}.mte-ferr{align-items:center;padding:0 6px;gap:3px}.mte-vista{align-self:start;margin:0 8px 0 0}.mte-seg button,.mte-md{height:32px}.mte-tempo b{font-size:18px}
    .mte-barra{flex-wrap:nowrap;padding-bottom:4px}.mte-modos{flex:0 0 270px}.mte-chips{flex:1 1 100px;min-height:32px}.mte-chip{height:32px}
    .mte-regua{height:74px}.mte-cn{padding-top:4px}.mte-cn .mte-ms{height:26px}.mte-cn .cur{margin:6px 0 4px}.mte-cn .cap{height:30px;margin-bottom:-15px}.mte-cn .db{display:none}.mte-cn .nm{min-height:24px}.mte-cn .esc.x{display:none}.mte-status{min-height:20px;padding:1px 12px}
  }
  @media (prefers-reduced-motion:reduce){.mte *{animation:none!important;transition:none!important}}
  `;
  function injetarEstilo() {
    if (document.getElementById('mte-estilo')) return;
    const s = document.createElement('style');
    s.id = 'mte-estilo';
    s.textContent = ESTILO;
    document.head.appendChild(s);
  }

  const CFG_PADRAO = { contagem: true, autoPan: false, subdiv: 1, pular: 'compasso', ajusteClickMs: 0, ajusteGravMs: 0, seguir: true, vozGuia: 'f1', vista: 'mesa' };
  // Voz guia: palavras gravadas em vozes-guia/<id>.json ({ chave: mp3 em base64 }). Nome fora da lista usa a voz do aparelho.
  const VOZES_GUIA = [
    { id: 'f1', nome: 'Feminina 1', sub: 'mais aguda' }, { id: 'f2', nome: 'Feminina 2', sub: 'mais suave' },
    { id: 'm1', nome: 'Masculina 1', sub: 'mais aguda' }, { id: 'm2', nome: 'Masculina 2', sub: 'mais encorpada' }
  ];
  const VOZES_VERSAO = 1;
  const FALA_IGUAL = { introducao: 'intro', 'pre-coro': 'pre-refrao', chorus: 'refrao', verse: 'verso', bridge: 'ponte', fim: 'final', 'so-vocal': 'so-vozes', 'so-vocais': 'so-vozes', acapella: 'so-vozes' };
  const chaveFala = (t) => { const k = String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); return FALA_IGUAL[k] || k; };
  const DICAS = {
    cursor: '',
    repetir: 'Arraste na música para marcar o trecho, ou toque numa parte.',
    partes: 'Toque numa parte para renomear. Arraste a borda para mudar onde começa.'
  };

  // ------------------------------------------------------------------ Estúdio
  class Estudio {
    constructor(container, opcoes) {
      injetarEstilo();
      this.op = Object.assign({}, opcoes || {});
      this.raiz = container;
      this.trilhas = [];
      this.tocando = false;
      this.ctx = null;
      this.dur = 0; this.pos = 0; this.rate = 1; this.semitons = 0;
      this.grade = null; this.partes = []; this.fontePartes = '';
      this.loop = { a: 0, b: 0, on: false };
      this.modo = 'cursor';
      this.zoom = 40; this.scrollX = 0;
      this.musica = { chave: '', titulo: 'Multitrack', bpm: 0, tom: '', equipe: null, cifra: false };
      this.cfg = Object.assign({}, CFG_PADRAO, lerLocal('uscEstudio', {}));
      this._sujo = true;
      this._quadro = this._quadro.bind(this);
      this._montar();
      requestAnimationFrame(this._quadro);
    }

    // ================================================================ API pública
    definirMusica(m) {
      this.musica = Object.assign({ chave: '', titulo: 'Multitrack', bpm: 0, tom: '', equipe: null, cifra: false }, m || {});
      this._renderCartoes();
      this._titulo(this.musica.titulo);
    }

    async carregarDoDrive(musica, fonte) {
      try { await this._carregarDoDrive(musica, fonte); }
      catch (e) { this._vazio('Erro ao carregar: ' + e.message); throw e; }
    }
    async carregarArquivos(lista) {
      try { await this._carregarArquivos(lista); }
      catch (e) { this._vazio('Erro ao carregar: ' + e.message); throw e; }
    }

    mixagem() {
      return this.trilhas.map((f) => ({ faixa: f.chaveMix, vol: f.vol, pan: f.panV, mudo: f.mudo, solo: f.solo }));
    }
    aplicarMixagem(mix) {
      (mix || []).forEach((m) => {
        const f = this.trilhas.find((x) => x.chaveMix === m.faixa || x.nome === m.faixa);
        if (!f) return;
        f.vol = m.vol ?? 1; f.panV = m.pan ?? f.panPadrao ?? 0; f.mudo = !!m.mudo; f.solo = !!m.solo;
      });
      this._aplicarGanhos();
      this._renderCabecas();
    }

    descarregar() {
      this.pausar();
      this._pararGravacaoSilencioso();
      this.trilhas.forEach((f) => {
        if (f.audio) { f.audio.pause(); f.audio.removeAttribute('src'); try { f.audio.load(); } catch (e) {} }
        if (f.url) URL.revokeObjectURL(f.url);
        // click e guia usam nós fixos do estúdio: se desligar aqui, ficam mudos na próxima música
        if (f.audio) [f.src, f.gain, f.panNo].forEach((n) => { try { n && n.disconnect(); } catch (e) {} });
      });
      this.trilhas = []; this.mestre = null; this.dur = 0; this.pos = 0;
      this.grade = null; this.partes = []; this.fontePartes = ''; this.loop = { a: 0, b: 0, on: false };
      this._pulo = null; this._mix = null; this._analiseId = (this._analiseId || 0) + 1;
      this._renderCabecas(); this._renderChips(); this._habilitar(false); this._sujo = true;
    }

    get posicao() { return this._posAgora(); }

    // ================================================================ carregamento
    async _carregarDoDrive(musica, fonte) {
      this.descarregar();
      if (!this.musica.titulo || this.musica.titulo === 'Multitrack') this._titulo(musica.musica);
      if (musica.processando) return this._vazio('Essa música ainda está sendo separada. Tente de novo em alguns minutos.');
      if (!musica.faixas || !musica.faixas.length) {
        const outros = musica.outros || [], zip = outros.filter((n) => /\.(zip|rar|7z)$/i.test(n));
        let t = 'A pasta “' + musica.musica + '” não tem faixas de áudio.';
        if (zip.length) t += ' Achei ' + zip.join(', ') + ': descompacte no computador e coloque os arquivos de áudio soltos na pasta.';
        else if (outros.length) t += ' Achei só: ' + outros.join(', ') + '. Coloque um arquivo de áudio por instrumento (MP3, WAV ou M4A).';
        else t += ' Ela está vazia, ou os arquivos não estão liberados para “Qualquer pessoa com o link”.';
        return this._vazio(t);
      }
      this._espera('Baixando as faixas… 0/' + musica.faixas.length);
      let prontas = 0; const vez = this._analiseId;   // muda quando outra música é aberta no meio do caminho
      const itens = await Promise.all(musica.faixas.map(async (f) => {
        const b = await fonte.baixar(f);
        if (vez === this._analiseId) this._espera('Baixando as faixas… ' + (++prontas) + '/' + musica.faixas.length);
        return { nome: f.faixa, blob: b, id: f.id, ver: f.atualizado || f.tamanho || '' };
      }));
      if (vez !== this._analiseId) return;
      await this._preparar(itens);
    }

    async _carregarArquivos(lista) {
      const arquivos = Array.from(lista || []).filter((f) => /^audio\/|\.mp3$|\.wav$|\.m4a$|\.ogg$|\.flac$/i.test(f.type || f.name));
      if (!arquivos.length) return this._vazio('Escolha os arquivos de áudio das faixas.');
      this.descarregar();
      if (!this.musica.chave) this.musica.chave = 'local:' + normal(nomeMusica(arquivos[0].name) || arquivos[0].name);
      if (!this.musica.titulo || this.musica.titulo === 'Multitrack') this._titulo(nomeMusica(arquivos[0].name) || 'Arquivos locais');
      await this._preparar(arquivos.map((f) => ({ nome: nomeFaixa(f.name), blob: f, id: f.name, ver: f.size + ':' + f.lastModified })));
    }

    _garantirContexto() {
      if (this.ctx) return;
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
      const AC = global.AudioContext || global.webkitAudioContext;
      try { this.ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { this.ctx = new AC(); }
      const c = this.ctx;
      this.master = c.createGain(); this.master.connect(c.destination);
      this.bus = c.createGain(); this.bus.connect(this.master);
      // click e contagem não passam pela mudança de tom (só por um pequeno atraso para ficar alinhado)
      this.clickAtraso = c.createDelay(0.2); this.clickAtraso.connect(this.master);
      this.clickPan = c.createStereoPanner ? c.createStereoPanner() : c.createGain(); this.clickPan.connect(this.clickAtraso);
      this.clickTrilhaGain = c.createGain(); this.clickTrilhaGain.connect(this.clickPan);
      this.contagemGain = c.createGain(); this.contagemGain.gain.value = 0.9; this.contagemGain.connect(this.clickPan);
      this._oscs = [];
      // voz guia gravada: passa pelo mesmo atraso do click, para continuar alinhada quando o tom muda
      this.guiaPan = c.createStereoPanner ? c.createStereoPanner() : c.createGain(); this.guiaPan.connect(this.clickAtraso);
      this.guiaGain = c.createGain(); this.guiaGain.connect(this.guiaPan);
      this._carregarVoz(this.cfg.vozGuia).catch(() => {});
      this._medClick = this._novoMedidor(this.clickTrilhaGain); this._medGuia = this._novoMedidor(this.guiaGain);
    }
    // medidor de sinal, depois do fader (faixa muda não mexe)
    _novoMedidor(no) { const a = this.ctx.createAnalyser(); a.fftSize = 1024; no.connect(a); return a; }

    async _preparar(itens) {
      this._espera('Preparando…');
      this._garantirContexto();
      itens.sort((x, y) => ordem(x.nome) - ordem(y.nome));
      this.trilhas = [];
      for (const it of itens) this.trilhas.push(this._novaTrilhaAudio(it, 'stem'));
      await Promise.all(this.trilhas.map((f) => this._esperarMetadados(f)));
      this.dur = Math.max(...this.trilhas.map((f) => f.dur || 0));
      this.mestre = this.trilhas.reduce((a, b) => (b.dur > a.dur ? b : a));
      this.mestre.audio.addEventListener('ended', () => { if (this.mestre && this.tocando && !this.loop.on) this._fimDaMusica(); });
      // trilhas geradas: click e guia falada
      this.trilhas.push(this._novaTrilhaVirtual('click', 'Click'));
      this.trilhas.push(this._novaTrilhaVirtual('guia', 'Guia'));
      // grade e partes salvas (líder/equipe → minhas → automáticas depois)
      this._carregarGradeSalva();
      this._carregarPartesSalvas();
      // gravações deste aparelho
      await this._carregarGravacoes();
      this._ajustarZoomInicial();
      this.pos = 0; this.scrollX = 0;
      this._aplicarGanhos();
      this._renderCabecas(); this._renderChips(); this._subtitulo();
      this._habilitar(true);
      this._esconderEspera();
      this._atualizarDica();
      this._sujo = true;
      this._analisar();
    }

    _novaTrilhaAudio(it, tipo) {
      const c = this.ctx;
      const url = URL.createObjectURL(it.blob);
      const audio = new Audio();
      audio.preload = 'auto'; audio.src = url;
      try { audio.preservesPitch = true; audio.mozPreservesPitch = true; audio.webkitPreservesPitch = true; } catch (e) {}
      const src = c.createMediaElementSource(audio);
      const gain = c.createGain();
      const panNo = c.createStereoPanner ? c.createStereoPanner() : null;
      src.connect(gain);
      if (panNo) { gain.connect(panNo); panNo.connect(this.bus); } else gain.connect(this.bus);
      const med = this._novoMedidor(gain);
      const t = tipo === 'grav' ? 'grav' : tipoDe(it.nome);
      return {
        tipo, cat: t, nome: it.nome, chaveMix: tipo === 'grav' ? 'grav:' + it.gravId : it.nome,
        cor: TIPO[t].cor, icone: TIPO[t].ic, audio, src, gain, panNo, med, url, blob: it.blob,
        id: it.id, ver: it.ver, gravId: it.gravId, inicio: it.inicio || 0, dur: 0,
        vol: 1, panV: 0, panPadrao: 0, mudo: false, solo: false, picos: null, escala: 1, _ajuste: 0
      };
    }
    _novaTrilhaVirtual(tipo, nome) {
      const pan = tipo === 'click' ? this.clickPan : this.guiaPan;
      return {
        tipo, cat: tipo, nome, chaveMix: tipo, cor: TIPO[tipo].cor, icone: TIPO[tipo].ic,
        gain: tipo === 'click' ? this.clickTrilhaGain : this.guiaGain, panNo: pan, med: tipo === 'click' ? this._medClick : this._medGuia, inicio: 0, dur: 0,
        vol: tipo === 'click' ? 0.8 : 1, panV: 0, panPadrao: 0, mudo: tipo === 'guia', solo: false
      };
    }
    _esperarMetadados(f) {
      return new Promise((ok, erro) => {
        const pronto = () => { f.dur = f.audio.duration || 0; ok(); };
        if (f.audio.readyState >= 1) return pronto();
        f.audio.addEventListener('loadedmetadata', pronto, { once: true });
        f.audio.addEventListener('error', () => erro(new Error('Não consegui abrir a faixa ' + f.nome)), { once: true });
      });
    }

    // ---------- análise em segundo plano: formas de onda, BPM e partes sugeridas
    async _analisar() {
      const id = this._analiseId;
      const stems = this.trilhas.filter((f) => f.tipo === 'stem' || f.tipo === 'grav');
      const assinatura = this.trilhas.filter((f) => f.tipo === 'stem').map((f) => f.id + '@' + f.ver).join('|');
      const chaveAn = 'an:' + this.musica.chave + ':' + assinatura;
      const salva = this.musica.chave ? await IDB.ler('cache', chaveAn) : null;
      const precisaAnalise = !salva;
      const medidas = [];
      let n = 0;
      for (const f of stems) {
        if (id !== this._analiseId) return;
        n++;
        this._estado('Desenhando as ondas… ' + n + '/' + stems.length);
        const chavePk = 'pk:' + (f.id || f.nome) + ':' + (f.ver || '') + ':' + (f.gravId || '');
        let pk = await IDB.ler('cache', chavePk);
        let rms = null;
        if (!pk || (precisaAnalise && f.tipo === 'stem')) {
          try {
            const d = await decodificarLeve(f.blob);
            const m = medir(d.x, d.sr);
            pk = m.picos; rms = m.rms;
            IDB.gravar('cache', pk, chavePk);
          } catch (e) { pk = null; }
        }
        if (id !== this._analiseId) return;
        if (pk) {
          f.picos = pk;
          const ref = percentil(pk, 0.98) || 255;
          f.escala = 255 / Math.max(ref, 25);
          this._mix = null;
        }
        if (rms && f.tipo === 'stem') medidas.push({ tipo: f.cat, rms });
        this._sujo = true;
      }
      if (id !== this._analiseId) return;
      let an = salva;
      if (!an && medidas.length) {
        this._estado('Procurando o tempo e as partes…');
        await new Promise((r) => setTimeout(r, 30));
        const ritmo = medidas.filter((m) => m.tipo === 'bateria');
        const base = (ritmo.length ? ritmo : medidas);
        const len = Math.min(...medidas.map((m) => m.rms.length));
        const o = new Float32Array(len), oB = new Float32Array(len);
        base.forEach((m) => { const a = ataques(m.rms); for (let i = 0; i < len; i++) o[i] += a[i]; });
        medidas.forEach((m) => { const a = ataques(m.rms); const peso = (m.tipo === 'baixo' || m.tipo === 'bateria') ? 1 : 0.4; for (let i = 0; i < len; i++) oB[i] += a[i] * peso; });
        const g = detectarGrade(o, oB, Number(this.musica.bpm) || 0, 4);
        const partes = g ? sugerirPartes(medidas, g, this.dur) : [];
        an = { grade: g, partes };
        if (this.musica.chave) IDB.gravar('cache', an, chaveAn);
      }
      if (id !== this._analiseId) return;
      this._auto = an || { grade: null, partes: [] };
      if (!this.grade && this._auto.grade) { this.grade = Object.assign({}, this._auto.grade); this._origemGrade = 'auto'; }
      if (!this.grade && Number(this.musica.bpm) > 0) { this.grade = { bpm: Number(this.musica.bpm), ini: 0, comp: 4 }; this._origemGrade = 'bpm'; }
      if (!this.partes.length && this._auto.partes && this._auto.partes.length) { this.partes = this._auto.partes.map((p) => Object.assign({}, p)); this.fontePartes = 'auto'; }
      this._renderChips(); this._subtitulo(); this._atualizarDica(); this._estadoPadrao();
      this._sujo = true;
    }

    _carregarGradeSalva() {
      const minha = lerLocal('uscGrade:' + this.musica.chave, null);
      const eq = this.musica.equipe;
      if (minha && minha.bpm) { this.grade = minha; this._origemGrade = 'minha'; }
      else if (eq && eq.bpm) { this.grade = { bpm: eq.bpm, ini: eq.ini || 0, comp: eq.comp || 4 }; this._origemGrade = 'equipe'; }
    }
    _carregarPartesSalvas() {
      const minhas = lerLocal('uscPartes:' + this.musica.chave, null);
      const eq = this.musica.equipe;
      const deLista = (l) => (l || []).map((p) => (Array.isArray(p) ? { t: Number(p[0]) || 0, nome: String(p[1] || 'Parte') } : { t: Number(p.t) || 0, nome: String(p.nome || 'Parte') })).sort((a, b) => a.t - b.t);
      if (minhas && minhas.length) { this.partes = deLista(minhas); this.fontePartes = 'minhas'; }
      else if (eq && eq.p && eq.p.length) { this.partes = deLista(eq.p); this.fontePartes = 'equipe'; }
    }
    _salvarPartesLocais() {
      this.partes.sort((a, b) => a.t - b.t);
      if (this.partes.length && this.partes[0].t > 0.05 && this.partes[0].t < 0.6) this.partes[0].t = 0;
      gravarLocal('uscPartes:' + this.musica.chave, this.partes.map((p) => [Math.round(p.t * 1000) / 1000, p.nome]));
      this.fontePartes = 'minhas';
      this._renderChips(); this._atualizarDica(); this._sujo = true;
    }
    _salvarGradeLocal() {
      if (!this.grade) return;
      gravarLocal('uscGrade:' + this.musica.chave, this.grade);
      this._origemGrade = 'minha';
      this._subtitulo(); this._sujo = true;
    }

    // ---------- gravações deste aparelho
    async _carregarGravacoes() {
      if (!this.musica.chave) return;
      const lista = (await IDB.todos('grav')).filter((g) => g.chave === this.musica.chave).sort((a, b) => a.criado - b.criado);
      for (const g of lista) {
        const f = this._novaTrilhaAudio({ nome: g.nome, blob: g.blob, id: g.id, ver: String(g.criado), gravId: g.id, inicio: g.inicio }, 'grav');
        try { await this._esperarMetadados(f); } catch (e) { continue; }
        this.trilhas.splice(this._indiceInsercaoGrav(), 0, f);
      }
    }
    _indiceInsercaoGrav() { const i = this.trilhas.findIndex((f) => f.tipo === 'click'); return i < 0 ? this.trilhas.length : i; }

    // ================================================================ relógio e transporte
    _posAgora() {
      if (!this.tocando || !this._ancora) return this.pos;
      const a = this._ancora;
      return a.pos + (this.ctx.currentTime - a.ctx) * this.rate;
    }
    _alvoDe(f, p) { return p - (f.inicio || 0); }

    async tocar(op) {
      op = op || {};
      if (!this.trilhas.length || this.tocando) return;
      this._garantirContexto();
      if (this.ctx.state === 'suspended') { try { await this.ctx.resume(); } catch (e) {} }
      let P = this.pos;
      if (P >= this.dur - 0.05) P = 0;
      if (this.loop.on && (P < this.loop.a || P >= this.loop.b - 0.02)) P = this.loop.a;
      this.pos = P;
      this.tocando = true; this._ancora = null;
      this._iconePlay();
      const contar = (op.contagem ?? this.cfg.contagem) && this.grade;
      if (contar) this._contagemEMidia(P);
      else this._iniciarMidia(P);
    }

    _contagemEMidia(P) {
      const g = this.grade, batida = 60 / g.bpm;
      const j = Math.floor((P - g.ini - 0.03) / batida);
      const tempos = [];
      for (let k = g.comp - 1; k >= 0; k--) tempos.push(g.ini + (j - k) * batida);
      const v0 = tempos[0], T0 = this.ctx.currentTime + 0.12;
      this._contando = true;
      tempos.forEach((tv, i) => {
        const quando = T0 + (tv - v0) / this.rate;
        this._bip(quando, i === 0 ? 2 : 1, true);
        this._agendarTimeout(() => this._mostrarContagem(String(i + 1)), (quando - this.ctx.currentTime) * 1000);
      });
      const inicioReal = T0 + (P - v0) / this.rate;
      this._agendarTimeout(() => { this._mostrarContagem(''); this._contando = false; if (this.tocando) this._iniciarMidia(P); }, (inicioReal - this.ctx.currentTime) * 1000 - 25);
    }
    _agendarTimeout(fn, ms) { const id = setTimeout(() => { this._timeouts = (this._timeouts || []).filter((x) => x !== id); fn(); }, Math.max(0, ms)); (this._timeouts = this._timeouts || []).push(id); }
    _limparTimeouts() { (this._timeouts || []).forEach(clearTimeout); this._timeouts = []; }

    _iniciarMidia(P) {
      const r = this.rate;
      this.trilhas.forEach((f) => {
        if (!f.audio) return;
        const alvo = this._alvoDe(f, P);
        f._ajuste = 0;
        try { f.audio.playbackRate = r; } catch (e) {}
        if (alvo >= 0 && alvo < f.dur - 0.01) { f.audio.currentTime = alvo; }
        else { f.audio.currentTime = Math.max(0, Math.min(f.dur, alvo)); }
      });
      const mestre = this.mestre;
      const comecar = this.trilhas.filter((f) => f.audio && this._alvoDe(f, P) >= 0 && this._alvoDe(f, P) < f.dur - 0.01);
      const tocou = mestre.audio.play();
      comecar.forEach((f) => { if (f !== mestre) f.audio.play().catch(() => {}); });
      this._ancora = { pos: P, ctx: this.ctx.currentTime + 0.03 };
      this._clickAte = P - 0.001; this._guiaAte = P - 0.001;
      Promise.resolve(tocou).then(() => {
        if (!this.tocando) return;
        this._ancora = { pos: mestre.audio.currentTime, ctx: this.ctx.currentTime };
        if (this._grav && !this._grav.ancora) this._grav.ancora = Object.assign({}, this._ancora);
      }).catch(() => { this.pausar(); this._estado('O navegador não deixou tocar. Toque de novo.'); });
      clearInterval(this._agenda);
      this._agenda = setInterval(() => this._agendar(), 25);
      this._agendar();
    }

    pausar(fim) {
      const estava = this.tocando;
      if (estava) this.pos = limitar(this._posAgora(), 0, this.dur || 0);
      this.tocando = false; this._contando = false; this._ancora = null;
      this._limparTimeouts(); this._mostrarContagem('');
      clearInterval(this._agenda);
      this._cancelarBips();
      this.trilhas.forEach((f) => { if (f.audio) f.audio.pause(); });
      this._calarGuia();
      this._pulo = null;
      if (this._grav && estava) this._gravarParar();
      if (fim === true) this.pos = 0;
      this._iconePlay(); this._renderChips(); this._estadoPadrao(); this._sujo = true;
    }
    alternar() { return this.tocando ? this.pausar() : this.tocar(); }
    _fimDaMusica() { this.pausar(); this.pos = 0; this.scrollX = 0; this._sujo = true; }

    irPara(seg) {
      seg = limitar(seg, 0, this.dur || 0);
      if (this._grav) return;
      if (!this.tocando || this._contando) { this.pos = seg; this._sujo = true; this._seguir(true); return; }
      this._cancelarBips(); this._calarGuia();
      this.trilhas.forEach((f) => {
        if (!f.audio) return;
        const alvo = this._alvoDe(f, seg);
        if (alvo >= 0 && alvo < f.dur - 0.01) { f.audio.currentTime = alvo; if (f.audio.paused) f.audio.play().catch(() => {}); }
        else if (!f.audio.paused) f.audio.pause();
      });
      this._ancora = { pos: seg, ctx: this.ctx.currentTime + 0.02 };
      this._clickAte = seg - 0.001; this._guiaAte = seg - 0.001;
      this._sujo = true; this._seguir(true);
    }

    _sincronizar() {
      const m = this.mestre;
      if (!m || m.audio.paused) return;
      const medido = m.audio.currentTime;
      const prev = this._posAgora(), erro = medido - prev;
      if (Math.abs(erro) > 0.08) this._ancora = { pos: medido, ctx: this.ctx.currentTime };
      else this._ancora.pos += erro * 0.06;
      for (const f of this.trilhas) {
        if (!f.audio || f === m) continue;
        const alvo = this._alvoDe(f, medido);
        if (alvo < 0 || alvo >= f.dur - 0.01) { if (!f.audio.paused) f.audio.pause(); continue; }
        if (f.audio.paused) { f.audio.currentTime = alvo; f.audio.playbackRate = this.rate; f._ajuste = 0; f.audio.play().catch(() => {}); continue; }
        const d = f.audio.currentTime - alvo;
        if (Math.abs(d) > 0.2) { f.audio.currentTime = alvo; continue; }
        const aj = Math.abs(d) < 0.012 ? 0 : limitar(-d * 1.5, -0.04, 0.04);
        if (Math.abs(aj - f._ajuste) > 0.004 || (aj === 0 && f._ajuste !== 0)) { f._ajuste = aj; try { f.audio.playbackRate = this.rate * (1 + aj); } catch (e) {} }
      }
    }

    // ---------- click, contagem e guia
    _bip(quando, nivel, contagem) {
      const c = this.ctx;
      const o = c.createOscillator(), g = c.createGain();
      o.frequency.value = nivel === 2 ? 1760 : nivel === 1 ? 1320 : 990;
      const pico = nivel === 2 ? 1 : nivel === 1 ? 0.7 : 0.4;
      g.gain.setValueAtTime(0, quando);
      g.gain.linearRampToValueAtTime(pico, quando + 0.002);
      g.gain.exponentialRampToValueAtTime(0.001, quando + 0.055);
      o.connect(g); g.connect(contagem ? this.contagemGain : this.clickTrilhaGain);
      o.start(quando); o.stop(quando + 0.07);
      this._oscs.push({ o, g, t: quando });
      if (this._oscs.length > 64) this._oscs = this._oscs.filter((x) => x.t > c.currentTime - 0.2);
    }
    _cancelarBips() {
      if (!this.ctx) return;
      const agora = this.ctx.currentTime;
      (this._oscs || []).forEach((x) => { if (x.t > agora) { try { x.o.stop(); x.g.disconnect(); } catch (e) {} } });
      this._oscs = [];
    }
    _agendar() {
      if (!this.tocando || !this._ancora || !this.ctx) return;
      const c = this.ctx, agora = c.currentTime, p0 = this._posAgora();
      const ate = p0 + 0.16 * this.rate;
      const g = this.grade;
      const ajuste = (this.cfg.ajusteClickMs || 0) / 1000;
      if (g) {
        const sub = this.cfg.subdiv || 1, tick = 60 / g.bpm / sub;
        let k = Math.ceil((Math.max(this._clickAte, p0 - 0.02) - g.ini) / tick + 1e-6);
        for (let tk = g.ini + k * tick; tk <= ate; k++, tk = g.ini + k * tick) {
          if (tk <= this._clickAte || tk < 0) continue;
          if (this.loop.on && tk >= this.loop.b - 0.005) break;
          const nb = ((k % (g.comp * sub)) + g.comp * sub) % (g.comp * sub);
          const nivel = nb === 0 ? 2 : (nb % sub === 0 ? 1 : 0);
          const quando = agora + (tk - p0) / this.rate + ajuste;
          if (quando > agora - 0.005) this._bip(Math.max(agora, quando), nivel, false);
        }
      }
      this._clickAte = Math.max(this._clickAte, ate);
      // guia falada: anuncia a próxima parte um compasso antes
      const guia = this.trilhas.find((f) => f.tipo === 'guia');
      if (guia && this._audivel(guia)) {
        const fala = 0.45 * this.rate;
        for (const cue of this._cues()) {
          if (cue.t > this._guiaAte && cue.t <= p0 + fala && cue.t > p0 - 0.3) this._falar(cue.nome, guia.vol, Math.max(agora, agora + (cue.t - p0) / this.rate));
        }
        this._guiaAte = Math.max(this._guiaAte, p0 + fala);
      }
    }
    _cues() {
      const barra = this.grade ? this.grade.comp * 60 / this.grade.bpm : 2;
      return this.partes.filter((p) => p.t > 0.5).map((p) => ({ t: p.t - barra, nome: p.nome.replace(/\s+\d+$/, '') }));
    }
    // baixa as palavras de uma voz (uma vez) e deixa prontas para tocar
    _carregarVoz(id) {
      this._vozes = this._vozes || {};
      if (!this._vozes[id]) {
        this._vozes[id] = (async () => {
          const r = await fetch('vozes-guia/' + id + '.json?v=' + VOZES_VERSAO);
          if (!r.ok) throw new Error('voz ' + r.status);
          const dados = await r.json(), falas = {};
          await Promise.all(Object.keys(dados).map(async (k) => {
            const bin = atob(dados[k]), u = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
            falas[k] = await new Promise((ok, erro) => this.ctx.decodeAudioData(u.buffer, ok, erro));
          }));
          return (this._vozes[id].falas = falas);
        })();
        this._vozes[id].catch(() => { delete this._vozes[id]; });   // sem internet: tenta de novo depois
      }
      return this._vozes[id];
    }
    _falar(texto, vol, quando) {
      const voz = this._vozes && this._vozes[this.cfg.vozGuia];
      const buf = voz && voz.falas && voz.falas[chaveFala(texto)];
      if (buf) return this._tocarFala(buf, quando, this.guiaGain);
      if (!voz && this.ctx) this._carregarVoz(this.cfg.vozGuia).catch(() => {});
      this._falarAparelho(texto, vol);
    }
    _tocarFala(buf, quando, saida) {
      const o = this.ctx.createBufferSource(), g = this.ctx.createGain();
      o.buffer = buf; o.connect(g); g.connect(saida); o.start(quando || 0);
      const fala = { o, g }; (this._falas = this._falas || []).push(fala);
      o.onended = () => { this._falas = this._falas.filter((x) => x !== fala); };
    }
    _calarGuia() {
      (this._falas || []).forEach((x) => { try { x.o.stop(); x.g.disconnect(); } catch (e) {} });
      this._falas = [];
      try { if (global.speechSynthesis) speechSynthesis.cancel(); } catch (e) {}
    }
    // reserva para nomes livres: voz do próprio aparelho, no gênero escolhido quando ele tiver
    _falarAparelho(texto, vol) {
      try {
        const u = new SpeechSynthesisUtterance(texto), fem = this.cfg.vozGuia[0] === 'f';
        u.lang = 'pt-BR'; u.rate = 1.05; u.volume = limitar(vol, 0, 1); u.pitch = { f1: 1.35, f2: 1.15, m1: 1.2, m2: 1 }[this.cfg.vozGuia] || 1;
        const todas = speechSynthesis.getVoices() || [], br = todas.filter((x) => /^pt(-|_)BR/i.test(x.lang));
        const lista = br.length ? br : todas.filter((x) => /^pt/i.test(x.lang));
        const genero = fem ? /maria|francisca|luciana|fernanda|leticia|thalita|female|feminin/i : /daniel|antonio|felipe|ricardo|\bmale|masculin/i;
        const v = lista.find((x) => genero.test(x.name)) || lista[0];
        if (v) u.voice = v;
        speechSynthesis.cancel(); speechSynthesis.speak(u);
      } catch (e) {}
    }
    // escolher a voz já toca uma amostra
    _escolhaVoz() {
      const caixa = el('div', { class: 'mte-vozes', role: 'group', 'aria-label': 'Voz da guia' });
      VOZES_GUIA.forEach((v) => {
        const b = el('button', { class: 'mte-bt' + (this.cfg.vozGuia === v.id ? ' on' : ''), 'aria-pressed': String(this.cfg.vozGuia === v.id), onclick: async () => {
          this.cfg.vozGuia = v.id; this._salvarCfg();
          caixa.querySelectorAll('.mte-bt').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
          this._garantirContexto();
          if (this.ctx.state === 'suspended') { try { await this.ctx.resume(); } catch (e) {} }
          try {
            const falas = await this._carregarVoz(v.id);
            if (this.cfg.vozGuia !== v.id) return;
            this._calarGuia(); this._tocarFala(falas.refrao, 0, this.master);
          } catch (e) { this._estado('Não consegui baixar essa voz. Confira a internet e toque de novo.'); }
        } }, el('span', {}, v.nome, el('small', {}, v.sub)));
        caixa.append(b);
      });
      return el('div', { class: 'bloco' }, el('div', { class: 'rot' }, 'Voz da guia'), el('p', { class: 'sub' }, 'Toque para ouvir e escolher. Vale para todas as músicas neste aparelho.'), caixa);
    }

    // ---------- velocidade e tom
    definirVelocidade(r) {
      r = limitar(Math.round(r * 100) / 100, 0.5, 1.25);
      const p = this._posAgora();
      this.rate = r;
      this.trilhas.forEach((f) => { if (f.audio) { f._ajuste = 0; try { f.audio.playbackRate = r; } catch (e) {} } });
      if (this.tocando && this._ancora) { this._ancora = { pos: p, ctx: this.ctx.currentTime }; this._cancelarBips(); this._clickAte = p; }
      this._marcarFerramentas(); this._subtitulo();
    }
    async definirTom(n) {
      n = limitar(Math.round(n), -6, 6);
      this._garantirContexto();
      if (n !== 0 && !this._tom) {
        try {
          await this._carregarWorklet();
          this._tom = new AudioWorkletNode(this.ctx, 'usc-tom', { outputChannelCount: [2] });
          this._tom.connect(this.master);
        } catch (e) { alert('Este aparelho não consegue mudar o tom (falta suporte do navegador).'); return; }
      }
      this.semitons = n;
      try { this.bus.disconnect(); } catch (e) {}
      if (n === 0 || !this._tom) { this.bus.connect(this.master); this.clickAtraso.delayTime.value = 0; }
      else { this.bus.connect(this._tom); this._tom.port.postMessage({ r: Math.pow(2, n / 12) }); this.clickAtraso.delayTime.value = 0.036; }
      this._marcarFerramentas(); this._subtitulo();
      if (this._folhaAtual === 'cifra') this._abrirCifra();
    }
    _carregarWorklet() {
      if (this._worklet) return this._worklet;
      if (!this.ctx.audioWorklet) return Promise.reject(new Error('sem AudioWorklet'));
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
      this._worklet = this.ctx.audioWorklet.addModule(url);
      this._worklet.catch(() => { this._worklet = null; });
      return this._worklet;
    }

    // ---------- mixer
    _audivel(f) {
      const algumSolo = this.trilhas.some((x) => x.solo);
      return !f.mudo && (!algumSolo || f.solo);
    }
    _aplicarGanhos() {
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      this._mix = null;
      this.trilhas.forEach((f) => {
        const ganho = this._audivel(f) ? f.vol : 0;
        if (f.gain) f.gain.gain.setTargetAtTime(ganho, t, 0.015);
        let pan = f.panV || 0;
        if (this.cfg.autoPan) pan = (f.tipo === 'click' || f.tipo === 'guia') ? -1 : 1;
        if (f.panNo && f.panNo.pan) f.panNo.pan.setTargetAtTime(pan, t, 0.015);
      });
      if (this.clickPan && this.clickPan.pan) this.clickPan.pan.setTargetAtTime(this.cfg.autoPan ? -1 : (this._trilha('click') || {}).panV || 0, t, 0.015);
      this._sujo = true;
    }
    _trilha(tipo) { return this.trilhas.find((f) => f.tipo === tipo); }
    _mudou() { this._marcarFerramentas(); if (typeof this.op.aoMudar === 'function') { try { this.op.aoMudar(this.mixagem()); } catch (e) {} } }
    _salvarCfg() { gravarLocal('uscEstudio', this.cfg); }

    // ---------- partes e repetição
    _fimParte(i) { return i + 1 < this.partes.length ? this.partes[i + 1].t : this.dur; }
    _parteEm(t) { let k = -1; for (let i = 0; i < this.partes.length; i++) { if (this.partes[i].t <= t + 0.001) k = i; } return k; }
    _snap(t) {
      const g = this.grade; if (!g) return t;
      const b = 60 / g.bpm; const s = g.ini + Math.round((t - g.ini) / b) * b;
      return Math.abs(s - t) * this.zoom < 22 ? Math.max(0, s) : t;
    }
    // quando sair para a parte tocada: na hora, no fim do compasso ou no fim da parte
    _trocarPulo() { const o = ['agora', 'compasso', 'parte']; this.cfg.pular = o[(o.indexOf(this.cfg.pular) + 1) % 3]; this._salvarCfg(); this._marcarFerramentas(); }
    // vai para a parte; se ela fica fora do trecho repetido, a repetição termina
    _saltar(t) {
      if (this.loop.on && (t < this.loop.a - 0.05 || t >= this.loop.b - 0.05)) { this.loop.on = false; this._marcarTransporte(); this._atualizarDica(); }
      this.irPara(t);
    }
    _pularPara(t, idx) {
      if (this._grav) return;
      if (!this.tocando || this._contando) { this.pos = t; this._sujo = true; this._seguir(true); this._renderChips(); return; }
      const modo = this.cfg.pular;
      const p = this._posAgora();
      let quando = null;
      if (modo === 'compasso' && this.grade) { const barra = this.grade.comp * 60 / this.grade.bpm; quando = this.grade.ini + Math.ceil((p - this.grade.ini + 0.02) / barra) * barra; }
      else if (modo === 'parte') { const i = this._parteEm(p); quando = i >= 0 ? this._fimParte(i) : null; }
      if (quando !== null && this.loop.on && p < this.loop.b) quando = Math.min(quando, this.loop.b);
      if (quando === null || quando >= this.dur) { this._pulo = null; this._saltar(t); this._renderChips(); return; }
      this._pulo = { t, quando, idx };
      this._renderChips();
    }
    repetirParte(i) {
      const p = this.partes[i]; if (!p) return;
      this.loop = { a: p.t, b: this._fimParte(i), on: true };
      if (!this.tocando) this.pos = p.t;
      this._marcarTransporte(); this._renderChips(); this._atualizarDica(); this._estadoPadrao(); this._sujo = true;
    }
    alternarRepeticao() {
      if (!this.loop.on && !(this.loop.b > this.loop.a)) {
        const i = this._parteEm(this._posAgora());
        if (i >= 0) return this.repetirParte(i);
        this._mudarModo('repetir');
        return;
      }
      this.loop.on = !this.loop.on;
      this._marcarTransporte(); this._renderChips(); this._atualizarDica(); this._estadoPadrao(); this._sujo = true;
    }
    parteAnterior() {
      const p = this._posAgora(), i = this._parteEm(p);
      if (i < 0) return this._pularPara(0);
      const ini = this.partes[i].t;
      if (p - ini > 1.5 * this.rate || i === 0) this._pularPara(ini, i);
      else this._pularPara(this.partes[i - 1].t, i - 1);
    }
    proximaParte() {
      const i = this._parteEm(this._posAgora());
      if (i + 1 < this.partes.length) this._pularPara(this.partes[i + 1].t, i + 1);
    }

    // ---------- gravação da própria parte
    async gravar() {
      if (this._grav) { this.pausar(); return; }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return alert('Este navegador não deixa gravar o microfone.');
      if (this.rate !== 1 || this.semitons !== 0) return alert('Para gravar, volte a velocidade para 100% e o tom original.');
      if (this.tocando) this.pausar();
      this._garantirContexto();
      try {
        if (this.ctx.state === 'suspended') await this.ctx.resume();
        await this._carregarWorklet();
        if (!this._mic || !this._mic.active) {
          this._estado('Liberando o microfone…');
          this._mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
        }
      } catch (e) { this._estadoPadrao(); return alert('Não consegui usar o microfone: ' + (e && e.message || e)); }
      const c = this.ctx;
      const src = c.createMediaStreamSource(this._mic);
      const no = new AudioWorkletNode(c, 'usc-grav', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
      const zero = c.createGain(); zero.gain.value = 0;
      src.connect(no); no.connect(zero); zero.connect(c.destination);
      const pedacos = [];
      no.port.onmessage = (e) => pedacos.push(e.data);
      const trilhaMic = this._mic.getAudioTracks()[0];
      const latEntrada = (trilhaMic && trilhaMic.getSettings && trilhaMic.getSettings().latency) || 0.01;
      this._grav = { src, no, zero, pedacos, inicioPos: this.pos, latEntrada, ancora: null, loopAntes: this.loop.on };
      this.loop.on = false;
      this._marcarTransporte();
      await this.tocar({ contagem: !!this.grade });
    }
    _pararGravacaoSilencioso() {
      const g = this._grav; if (!g) return;
      this._grav = null;
      try { g.no.port.postMessage('parar'); g.src.disconnect(); g.no.disconnect(); g.zero.disconnect(); } catch (e) {}
      this._marcarTransporte();
    }
    async _gravarParar() {
      const g = this._grav; if (!g) return;
      this._grav = null;
      try { g.no.port.postMessage('parar'); } catch (e) {}
      await new Promise((r) => setTimeout(r, 120));
      try { g.src.disconnect(); g.no.disconnect(); g.zero.disconnect(); } catch (e) {}
      this.loop.on = g.loopAntes;
      this._marcarTransporte();
      if (!g.ancora || !g.pedacos.length) { this._estado('A gravação não começou.'); return; }
      const sr = this.ctx.sampleRate;
      const ped = g.pedacos.sort((a, b) => a.f - b.f);
      const f0 = ped[0].f, ult = ped[ped.length - 1];
      const total = ult.f + ult.d.length - f0;
      if (total < sr * 0.5) { this._estado('Gravação muito curta, não guardei.'); return; }
      const pcm = new Float32Array(total);
      ped.forEach((p) => { const o = p.f - f0; if (o >= 0 && o + p.d.length <= total) pcm.set(p.d, o); });
      const comp = (this.ctx.outputLatency || 0) + (this.ctx.baseLatency || 0) + g.latEntrada + (this.cfg.ajusteGravMs || 0) / 1000;
      const pos0 = g.ancora.pos + (f0 / sr - g.ancora.ctx) - comp;
      const pular = Math.max(0, Math.ceil((g.inicioPos - pos0) * sr));
      if (pular >= total - sr * 0.3) { this._estado('Gravação muito curta, não guardei.'); return; }
      const trecho = pcm.subarray(pular);
      const inicio = Math.max(0, pos0 + pular / sr);
      const qtd = this.trilhas.filter((f) => f.tipo === 'grav').length;
      const reg = { id: 'g' + Date.now().toString(36), chave: this.musica.chave, nome: 'Gravação ' + (qtd + 1), inicio, blob: codificarWav(trecho, sr), criado: Date.now() };
      await IDB.gravar('grav', reg);
      const f = this._novaTrilhaAudio({ nome: reg.nome, blob: reg.blob, id: reg.id, ver: String(reg.criado), gravId: reg.id, inicio }, 'grav');
      await this._esperarMetadados(f).catch(() => {});
      const pk = medir(trecho.length > sr * 600 ? trecho.subarray(0, sr * 600) : trecho, sr);
      f.picos = pk.picos; f.escala = 255 / Math.max(percentil(pk.picos, 0.98) || 255, 25);
      this.trilhas.splice(this._indiceInsercaoGrav(), 0, f);
      this._aplicarGanhos(); this._renderCabecas(); this._sujo = true;
      this._estado('Gravação guardada neste aparelho ✓');
    }
    async _apagarGravacao(f) {
      if (!confirm('Apagar “' + f.nome + '” deste aparelho?')) return;
      await IDB.apagar('grav', f.gravId);
      f.audio.pause(); URL.revokeObjectURL(f.url); try { f.src.disconnect(); f.gain.disconnect(); f.panNo && f.panNo.disconnect(); } catch (e) {}
      this.trilhas = this.trilhas.filter((x) => x !== f);
      this._fecharFolha(); this._renderCabecas(); this._sujo = true;
    }
    async _atualizarGravacao(f, mudanca) {
      const reg = await IDB.ler('grav', f.gravId); if (!reg) return;
      Object.assign(reg, mudanca); await IDB.gravar('grav', reg);
      if (mudanca.nome) f.nome = mudanca.nome;
      if (mudanca.inicio !== undefined) { f.inicio = mudanca.inicio; if (this.tocando) this.irPara(this._posAgora()); }
      this._renderCabecas(); this._sujo = true;
    }
    async _enviarGravacao(f) {
      const nome = (this.musica.titulo || 'Música') + ' - ' + f.nome + '.wav';
      const arq = new File([f.blob], nome.replace(/[\\/:*?"<>|]+/g, ' '), { type: 'audio/wav' });
      try { if (navigator.canShare && navigator.canShare({ files: [arq] })) { await navigator.share({ files: [arq], title: nome }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
      const a = el('a', { href: URL.createObjectURL(arq), download: arq.name }); document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 3000);
    }

    // ================================================================ desenho
    _quadro() {
      requestAnimationFrame(this._quadro);
      if (this.tocando && this._ancora) {
        this._sincronizar();
        let p = this._posAgora();
        if (this._pulo && p >= this._pulo.quando - 0.012) { const alvo = this._pulo.t; this._pulo = null; this._saltar(alvo); this._renderChips(); p = alvo; }
        else if (this.loop.on && !this._grav && p >= this.loop.b - 0.012) { this.irPara(this.loop.a); p = this.loop.a; }
        else if (p >= this.dur - 0.01 && !this.loop.on) { this._fimDaMusica(); }
        this._seguir(false);
        this._atualizarAoVivo(p);
        this._sujo = true;
      }
      if (this._sujo) { this._sujo = false; this._desenhar(); }
      this._medir();
    }
    _seguir(forcar) {
      if (!this.cfg.seguir && !forcar) return;
      const W = this._larg || 1, p = this._posAgora();
      if (!forcar && performance.now() - (this._mexeuEm || 0) < 2500) return;
      const x = (p - this.scrollX) * this.zoom;
      if (forcar) { if (x < 0 || x > W - 10) this.scrollX = Math.max(0, p - W * 0.3 / this.zoom); return; }
      if (x > W * 0.45 || x < 0) this.scrollX = Math.max(0, p - W * 0.35 / this.zoom);
      this._limitarScroll();
    }
    _limitarScroll() { const W = this._larg || 1; this.scrollX = limitar(this.scrollX, 0, Math.max(0, this.dur - W / this.zoom * 0.5)); }
    _ajustarZoomInicial() {
      const W = this._medirLarg();
      const fit = W / Math.max(1, this.dur);
      this.zoom = limitar(W / 32, fit, 400);
      this._zoomMin = fit;
    }
    _medirLarg() { this._larg = Math.max(50, this.ui.reg.parentNode.clientWidth || this.ui.cvBox.clientWidth || 300); return this._larg; }
    definirZoom(z, ancoraX) {
      const W = this._larg || 300;
      const zmin = Math.min(W / Math.max(1, this.dur), 20);
      ancoraX = ancoraX ?? W * 0.3;
      const t = this.scrollX + ancoraX / this.zoom;
      this.zoom = limitar(z, zmin, 400);
      this.scrollX = t - ancoraX / this.zoom;
      this._limitarScroll(); this._sujo = true;
    }
    _X(t) { return (t - this.scrollX) * this.zoom; }
    _T(x) { return this.scrollX + x / this.zoom; }

    _prepararCanvas(cv, w, h) {
      const dpr = Math.min(3, global.devicePixelRatio || 1);
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.width = w + 'px'; cv.style.height = h + 'px'; }
      const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); return g;
    }
    _desenhar() {
      if (!this.ui) return;
      const W = this._medirLarg();
      this._desenharRegua(W);
      this._desenharFaixas(W);
      this._atualizarAoVivo(this._posAgora());
    }
    _passoTempo() {
      for (const s of [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300]) if (s * this.zoom >= 58) return s;
      return 600;
    }
    // onda da música inteira: soma das faixas que estão soando, no volume de cada fader
    _ondaMix() {
      if (this._mix) return this._mix;
      const fs = this.trilhas.filter((f) => f.picos && f.audio), soam = fs.filter((f) => this._audivel(f) && f.vol > 0.001);
      const n = Math.ceil(this.dur * 100) + 1, m = new Float32Array(n);
      const somar = (l) => l.forEach((f) => { const d = Math.round(f.inicio * 100); for (let i = 0; i < f.picos.length && i + d < n; i++) { const v = f.picos[i] / 255 * f.vol; m[i + d] += v * v; } });
      somar(soam);
      let max = 0; for (let i = 0; i < n; i++) { m[i] = Math.sqrt(m[i]); if (m[i] > max) max = m[i]; }
      return (this._mix = { m, max: max || 1, pronta: fs.length > 0 });
    }
    _desenharRegua(W) {
      const mesa = this.cfg.vista !== 'faixas', H = this.ui.reg.parentNode.clientHeight || 58, R = 28, g = this._prepararCanvas(this.ui.reg, W, H);
      this._hOnda = mesa ? H : 0;
      g.fillStyle = '#0c0f13'; g.fillRect(0, 0, W, H);
      const t0 = this._T(0), t1 = this._T(W), fonte = 'system-ui,-apple-system,Segoe UI,Roboto,sans-serif';
      g.textBaseline = 'middle'; g.textAlign = 'left';
      // régua: número do compasso; sem o tempo da música, mostra os segundos
      const gr = this.grade, linhas = [];
      if (gr) {
        const barra = gr.comp * 60 / gr.bpm; let pulo = 1; while (barra * pulo * this.zoom < 32) pulo *= 2;
        for (let k = Math.max(0, Math.floor((t0 - gr.ini) / barra / pulo) * pulo); gr.ini + k * barra <= Math.min(t1, this.dur); k += pulo) linhas.push([gr.ini + k * barra, String(k + 1)]);
      } else {
        const passo = this._passoTempo();
        for (let t = Math.max(0, Math.floor(t0 / passo) * passo); t <= Math.min(t1, this.dur); t += passo) linhas.push([t, fmt(t) + (passo < 1 ? '.' + Math.round((t % 1) * 10) : '')]);
      }
      g.font = '700 12px ' + fonte; g.textAlign = 'center';
      linhas.forEach(([t, n]) => { const x = Math.round(this._X(t)) + 0.5; g.fillStyle = '#dfe5ee'; g.fillText(n, x, 10); g.fillStyle = '#8f9aaa'; g.fillRect(x - 0.5, 19, 1, 7); });
      g.textAlign = 'left';
      // blocos das partes
      const yP = R, hP = H - R - 2, semOnda = !mesa, base = '#0c0f13';
      const blocos = this.partes.length ? this.partes.map((p, i) => ({ p, i, a: p.t, b: this._fimParte(i), cor: corParte(p.nome) })) : [{ p: null, a: 0, b: this.dur, cor: '#6f8296' }];
      const mix = semOnda ? null : this._ondaMix(), por = 1 / this.zoom, meio = yP + hP / 2, amp = hP / 2 - 12, agora = this._posAgora();
      this._btLoop = [];
      if (this.dur) blocos.forEach((q) => {
        const x0 = this._X(q.a), x1 = this._X(q.b); if (x1 < 0 || x0 > W) return;
        const xa = Math.max(-8, x0), xb = Math.min(W + 8, x1), larg = Math.max(1, xb - xa - 2);
        const atual = agora >= q.a && agora < q.b;
        g.save(); g.beginPath(); if (g.roundRect) g.roundRect(xa + 1, yP, larg, hP, 5); else g.rect(xa + 1, yP, larg, hP);
        g.fillStyle = semOnda ? mistura(q.cor, base, 0.85) : mistura(q.cor, base, atual ? 0.62 : 0.38); g.fill(); g.clip();
        if (!semOnda) {
          g.fillStyle = 'rgba(255,255,255,.2)'; linhas.forEach(([t]) => { const x = Math.round(this._X(t)); if (x > x0 + 2 && x < x1) g.fillRect(x, yP, 1, hP); });
          if (mix.pronta) {
            const cheia = mistura('#ffffff', q.cor, 0.86), fraca = mistura('#ffffff', q.cor, 0.62), xc = this._X(agora);
            for (let x = Math.max(0, Math.floor(xa)); x < Math.min(W, xb); x++) {
              const t = t0 + x * por; let i0 = Math.floor(t * 100), i1 = Math.floor((t + por) * 100); if (i1 <= i0) i1 = i0 + 1;
              let m = 0; for (let i = Math.max(0, i0); i < i1 && i < mix.m.length; i++) if (mix.m[i] > m) m = mix.m[i];
              const h = Math.max(0.5, m / mix.max * amp); g.fillStyle = x <= xc ? cheia : fraca; g.fillRect(x, meio - h, 1, h * 2);
            }
          } else { g.fillStyle = '#dfe5ee'; g.font = '600 12px ' + fonte; g.fillText('desenhando a onda…', Math.max(8, x0 + 8), meio); }
        }
        g.restore();
        if (!semOnda) { g.strokeStyle = mistura(q.cor, '#ffffff', 0.85); g.lineWidth = atual ? 2 : 1; g.beginPath(); if (g.roundRect) g.roundRect(xa + 1.5, yP + 0.5, larg - 1, hP - 1, 5); else g.rect(xa + 1.5, yP + 0.5, larg - 1, hP - 1); g.stroke(); g.lineWidth = 1; }
        if (!q.p) return;
        if (!semOnda && this._pulo && this._pulo.idx === q.i) { g.strokeStyle = '#fff'; g.lineWidth = 3; g.setLineDash([8, 5]); g.strokeRect(xa + 3, yP + 2, larg - 4, hP - 4); g.setLineDash([]); g.lineWidth = 1; }
        // etiqueta da parte
        const vis = Math.min(W, x1) - Math.max(0, x0); g.font = '800 12px ' + fonte;
        let nome = q.p.nome, lw = g.measureText(nome).width; if (lw + 18 > vis) { nome = siglaParte(q.p.nome); lw = g.measureText(nome).width; }
        if (lw + 12 <= vis) {
          const xe = Math.max(0, x0) + 5;
          if (!semOnda) { g.fillStyle = mistura(q.cor, base, 0.9); g.fillRect(xe, yP + 5, lw + 10, 19); }
          g.fillStyle = '#fff'; g.fillText(nome, xe + 5, yP + (semOnda ? hP / 2 : 15));
        }
        // botão de repetir a parte
        if (!semOnda && vis > 58 && hP > 62) {
          const bx = Math.min(W, x1) - 31, by = yP + hP - 31, on = this.loop.on && Math.abs(this.loop.a - q.a) < 0.05 && Math.abs(this.loop.b - q.b) < 0.05;
          g.fillStyle = on ? '#7357e8' : '#14181e'; g.beginPath(); if (g.roundRect) g.roundRect(bx, by, 25, 25, 5); else g.rect(bx, by, 25, 25); g.fill();
          g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = 1.8; g.beginPath(); g.arc(bx + 12.5, by + 12.5, 5.6, 0.5, Math.PI * 1.75); g.stroke(); g.lineWidth = 1;
          g.beginPath(); g.moveTo(bx + 14, by + 4.5); g.lineTo(bx + 20.5, by + 6); g.lineTo(bx + 16.5, by + 11); g.closePath(); g.fill();
          this._btLoop.push({ x: bx - 6, y: by - 6, i: q.i });
        }
        if (this.modo === 'partes' && q.i > 0 && x0 > -6 && x0 < W + 6) { g.fillStyle = '#fff'; g.fillRect(x0 - 2, yP, 4, hP); }
      });
      if (!this.partes.length && this.trilhas.length) { g.fillStyle = '#dfe5ee'; g.font = '600 12px ' + fonte; g.fillText('Procurando as partes…', 10, semOnda ? yP + hP / 2 : yP + 15); }
      // repetição
      if (this.loop.b > this.loop.a) {
        const a = this._X(this.loop.a), b = this._X(this.loop.b);
        g.fillStyle = this.loop.on ? 'rgba(146,119,245,.38)' : 'rgba(163,173,187,.2)'; g.fillRect(a, 0, b - a, 26);
        g.fillStyle = this.loop.on ? '#b5a3ff' : '#8792a2'; g.fillRect(a - 1, 0, 3, mesa ? H : 26); g.fillRect(b - 2, 0, 3, mesa ? H : 26);
      }
      if (mesa && this._grav && this._grav.ancora) { const a = this._X(this._grav.inicioPos), b = this._X(agora); g.fillStyle = 'rgba(232,38,43,.35)'; g.fillRect(a, R, b - a, hP); }
      this._desenharCursor(g, H, true);
    }
    _desenharCursor(g, H, topo) {
      const x = Math.round(this._X(this._posAgora())) + 0.5;
      if (x < -10 || x > (this._larg || 0) + 10) return;
      g.strokeStyle = '#ffffff'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, topo ? 6 : 0); g.lineTo(x, H); g.stroke(); g.lineWidth = 1;
      if (topo) { g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(x - 7, 0); g.lineTo(x + 7, 0); g.lineTo(x, 10); g.closePath(); g.fill(); }
    }
    _desenharFaixas(W) {
      const rowH = this._rowH || 66, n = this.trilhas.length, H = Math.max(rowH * n, 10);
      if (this.cfg.vista !== 'faixas') return;
      const g = this._prepararCanvas(this.ui.cv, W, H);
      g.clearRect(0, 0, W, H);
      const t0 = this._T(0), t1 = this._T(W);
      this.trilhas.forEach((f, r) => {
        const y = r * rowH, mid = y + rowH / 2, amp = rowH / 2 - 7;
        g.fillStyle = '#11151a'; g.fillRect(0, y, W, rowH);
        g.globalAlpha = 0.14; g.fillStyle = f.cor; g.fillRect(0, y + 3, W, rowH - 6); g.globalAlpha = 1;
        g.strokeStyle = '#2a313b'; g.beginPath(); g.moveTo(0, y + rowH - 0.5); g.lineTo(W, y + rowH - 0.5); g.stroke();
        g.globalAlpha = this._audivel(f) ? 1 : 0.32;
        if (f.tipo === 'click') this._ondaClick(g, W, y, rowH, f);
        else if (f.tipo === 'guia') this._ondaGuia(g, W, y, rowH, f);
        else if (f.picos) {
          g.fillStyle = f.cor;
          g.strokeStyle = f.cor; g.globalAlpha *= 0.5; g.beginPath(); g.moveTo(Math.max(0, this._X(f.inicio)), mid + 0.5); g.lineTo(Math.min(W, this._X(f.inicio + f.dur)), mid + 0.5); g.stroke();
          g.globalAlpha = this._audivel(f) ? 0.92 : 0.3;
          const pk = f.picos, e = f.escala || 1, por = 1 / this.zoom;
          for (let x = 0; x < W; x++) {
            const ta = t0 + x * por - f.inicio;
            if (ta < 0 || ta > f.dur) continue;
            let i0 = Math.floor(ta * 100), i1 = Math.floor((ta + por) * 100); if (i1 <= i0) i1 = i0 + 1;
            let m = 0; for (let i = i0; i < i1 && i < pk.length; i++) if (pk[i] > m) m = pk[i];
            const h = Math.min(1, (m / 255) * e) * amp;
            if (h > 0.4) g.fillRect(x, mid - h, 1, h * 2);
          }
        } else {
          g.fillStyle = '#5d6f8f'; g.font = '600 12px system-ui,sans-serif'; g.textBaseline = 'middle';
          g.fillText('desenhando a onda…', Math.max(8, this._X(f.inicio) + 8), mid);
        }
        g.globalAlpha = 1;
      });
      // divisões das partes
      g.strokeStyle = 'rgba(255,255,255,.09)';
      this.partes.forEach((p) => { const x = Math.round(this._X(p.t)) + 0.5; if (x >= 0 && x <= W) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); } });
      if (this.loop.b > this.loop.a) {
        const a = this._X(this.loop.a), b = this._X(this.loop.b);
        g.fillStyle = this.loop.on ? 'rgba(146,119,245,.16)' : 'rgba(163,173,187,.08)'; g.fillRect(a, 0, b - a, H);
      }
      if (this._grav && this._grav.ancora) {
        const a = this._X(this._grav.inicioPos), b = this._X(this._posAgora());
        g.fillStyle = 'rgba(239,68,68,.16)'; g.fillRect(a, 0, b - a, H);
      }
      this._desenharCursor(g, H, false);
      void t1;
    }
    _ondaClick(g, W, y, h, f) {
      const gr = this.grade;
      g.fillStyle = f.cor;
      if (!gr) { g.font = '600 12px system-ui,sans-serif'; g.textBaseline = 'middle'; g.fillStyle = '#7d8fae'; g.fillText(Number(this.musica.bpm) ? 'ajustando o click…' : 'sem BPM: toque em Click para informar', 8, y + h / 2); return; }
      const b = 60 / gr.bpm, mid = y + h / 2;
      if (b * this.zoom < 3) { g.globalAlpha *= 0.5; g.fillRect(0, mid - 1, W, 2); return; }
      let k = Math.ceil((this._T(0) - gr.ini) / b);
      for (let t = gr.ini + k * b; t <= this._T(W); k++, t = gr.ini + k * b) {
        if (t < 0) continue;
        const forte = ((k % gr.comp) + gr.comp) % gr.comp === 0, x = this._X(t);
        const hh = (forte ? 0.8 : 0.5) * (h / 2 - 6), w = Math.max(2, Math.min(6, b * this.zoom * 0.18));
        g.fillRect(x - w / 2, mid - hh, w, hh * 2);
      }
    }
    _ondaGuia(g, W, y, h, f) {
      const mid = y + h / 2;
      g.fillStyle = f.cor; g.strokeStyle = f.cor;
      g.globalAlpha *= 0.6; g.beginPath(); g.moveTo(0, mid + 0.5); g.lineTo(W, mid + 0.5); g.stroke(); g.globalAlpha = this._audivel(f) ? 1 : 0.32;
      g.font = '700 11px system-ui,sans-serif'; g.textBaseline = 'top';
      this._cues().forEach((c) => {
        const x = this._X(c.t); if (x < -80 || x > W + 10) return;
        g.beginPath(); g.ellipse(x + 5, mid, 5, h / 2 - 10, 0, 0, Math.PI * 2); g.fill();
        g.fillText(c.nome, x + 14, y + 6);
      });
    }

    // ================================================================ interface
    _montar() {
      const ui = this.ui = {};
      ui.voltar = el('button', { class: 'mte-x', title: 'Fechar', 'aria-label': 'Fechar', onclick: () => { this.pausar(); if (this.op.aoFechar) this.op.aoFechar(); } }, ic('fa-arrow-left'));
      ui.tempo = el('div', { class: 'mte-tempo' }, el('b', {}, '0:00'), el('span', {}, '/ 0:00'));
      ui.cartoes = el('div', { class: 'mte-cartoes', role: 'group', 'aria-label': 'Músicas' });

      // O que acontece ao tocar na linha do tempo (3 modos, sempre à vista, junto da linha do tempo)
      const md = (id, icone, rot, fn) => el('button', { class: 'mte-md', 'data-f': id, 'aria-pressed': 'false', onclick: fn }, ic(icone), el('span', {}, rot));
      ui.modos = el('div', { class: 'mte-modos', role: 'group', 'aria-label': 'Ao tocar na linha do tempo' },
        md('cursor', 'fa-arrow-pointer', 'Ir para', () => this._mudarModo('cursor')),
        md('repetir', 'fa-repeat', 'Repetir', () => this._mudarModo('repetir')),
        md('partes', 'fa-flag', 'Editar partes', () => this._mudarModo('partes')));
      // Ajustes da música: cada botão mostra o valor atual (não precisa abrir para saber como está)
      const fb = (id, icone, rot, fn) => el('button', { class: 'mte-fb', 'data-f': id, onclick: fn }, ic(icone), el('span', { class: 'r' }, rot), el('span', { class: 'v' }, ''));
      ui.ferr = el('div', { class: 'mte-ferr' },
        fb('mixer', 'fa-sliders', 'Mixer', () => this._abrirMixer()),
        fb('vel', 'fa-gauge-high', 'Velocidade', () => this._abrirVelocidade()),
        fb('tom', 'fa-arrows-up-down', 'Tom', () => this._abrirTom()),
        fb('click', 'fa-stopwatch', 'Click', () => this._abrirClick()),
        fb('grav', 'fa-microphone-lines', 'Gravar', () => this._abrirGravacoes()),
        fb('cifra', 'fa-file-lines', 'Cifra', () => this._abrirCifra()),
        fb('pular', 'fa-arrow-right-to-bracket', 'Pular', () => this._trocarPulo())
      );
      const pl = ui.ferr.querySelector('[data-f=pular]'); pl.classList.add('pular'); pl.title = 'Quando pular ao tocar numa parte: na hora, no fim do compasso ou no fim da parte';
      ui.dica = el('div', { class: 'mte-dica' });
      ui.chips = el('div', { class: 'mte-chips' });

      ui.zMenos = el('button', { title: 'Afastar', 'aria-label': 'Afastar', onclick: () => this.definirZoom(this.zoom / 1.5) }, ic('fa-magnifying-glass-minus'));
      ui.zMais = el('button', { title: 'Aproximar', 'aria-label': 'Aproximar', onclick: () => this.definirZoom(this.zoom * 1.5) }, ic('fa-magnifying-glass-plus'));
      ui.reg = el('canvas', {});
      const cab = el('div', { class: 'mte-cab' },
        el('div', { class: 'mte-canto' }, 'Partes'),
        el('div', { class: 'mte-regua' }, ui.reg));
      ui.cols = el('div', { class: 'mte-cols' });
      ui.cv = el('canvas', {});
      ui.cvBox = el('div', { class: 'mte-cv' }, ui.cv);
      ui.rol = el('div', { class: 'mte-rol' }, el('div', { class: 'mte-linhas' }, ui.cols, ui.cvBox));
      ui.espera = el('div', { class: 'mte-espera' }, el('div', { class: 'gira' }), el('div', { class: 'txt' }, 'Nenhuma música carregada.'));
      ui.cont = el('div', { class: 'mte-cont' });
      ui.mesa = el('div', { class: 'mte-mesa', role: 'group', 'aria-label': 'Mesa' });
      const vs = (id, rot, dica) => el('button', { 'data-v': id, title: dica, onclick: () => this._mudarVista(id) }, rot);
      ui.vistas = el('div', { class: 'mte-seg', role: 'group', 'aria-label': 'Visual' }, vs('mesa', 'Mesa', 'Um fader por faixa'), vs('faixas', 'Faixas', 'A onda de cada faixa'));
      const vista = el('div', { class: 'mte-vista' }, ui.vistas, el('div', { class: 'mte-seg z' }, ui.zMenos, ui.zMais));
      ui.area = el('div', { class: 'mte-area' }, cab, ui.mesa, ui.rol, ui.espera, ui.cont);

      ui.statusTxt = el('span', { class: 't' }, '');
      ui.pula = el('button', { class: 'mte-pula', title: 'Quando pular ao tocar numa parte', onclick: () => this._trocarPulo() }, ic('fa-arrow-right-to-bracket'), el('span', {}, ''));
      ui.status = el('div', { class: 'mte-status' }, ui.statusTxt, ui.pula);
      ui.bAnt = el('button', { class: 'mte-tb', title: 'Parte anterior (segure: começo)', 'aria-label': 'Parte anterior' }, ic('fa-backward-step'), el('small', {}, 'Anterior'));
      ui.bLoop = el('button', { class: 'mte-tb', title: 'Repetir', 'aria-label': 'Repetir', onclick: () => this.alternarRepeticao() }, ic('fa-repeat'), el('small', {}, 'Repetir'));
      ui.play = el('button', { class: 'mte-play', title: 'Tocar/pausar', 'aria-label': 'Tocar', onclick: () => this.alternar() }, ic('fa-play'));
      ui.bProx = el('button', { class: 'mte-tb', title: 'Próxima parte', 'aria-label': 'Próxima parte', onclick: () => this.proximaParte() }, ic('fa-forward-step'), el('small', {}, 'Próxima'));
      ui.bRec = el('button', { class: 'mte-tb rec', title: 'Gravar a sua parte', 'aria-label': 'Gravar', onclick: () => this.gravar() }, ic('fa-circle'), el('small', {}, 'Gravar'));
      this._segurar(ui.bAnt, () => this.parteAnterior(), () => this._pularPara(0, 0));
      const trans = el('div', { class: 'mte-trans' }, ui.bAnt, ui.play, ui.bProx, ui.bLoop, ui.bRec);

      ui.fundo = el('div', { class: 'mte-fundo', onclick: () => this._fecharFolha() });
      ui.folha = el('div', { class: 'mte-folha', role: 'dialog' });

      ui.raiz = el('div', { class: 'mte', tabindex: '0' }, ui.voltar, vista, ui.tempo, trans, ui.ferr, ui.cartoes, el('div', { class: 'mte-barra' }, ui.modos, ui.chips), ui.dica, ui.area, ui.status, ui.fundo, ui.folha);
      this.raiz.innerHTML = '';
      this.raiz.append(ui.raiz);
      this._ligarGestos(ui.reg, 'regua');
      this._ligarGestos(ui.cv, 'faixas');
      ui.raiz.addEventListener('keydown', (e) => this._teclas(e));
      if (global.ResizeObserver) { this._ro = new ResizeObserver(() => { this._medirAltura(); this._sujo = true; }); this._ro.observe(ui.raiz); }
      global.addEventListener('resize', () => { this._medirAltura(); this._sujo = true; });
      this._mudarVista(this.cfg.vista); this._renderCartoes();
      this._marcarFerramentas(); this._marcarTransporte(); this._atualizarDica(); this._renderChips(); this._habilitar(false);
      try { if (global.speechSynthesis) speechSynthesis.getVoices(); } catch (e) {}
    }
    _mudarVista(v) {
      v = v === 'faixas' ? 'faixas' : 'mesa';
      if (this.cfg.vista !== v) { this.cfg.vista = v; this._salvarCfg(); }
      const c = this.ui.raiz.classList; c.toggle('v-mesa', v === 'mesa'); c.toggle('v-faixas', v === 'faixas');
      this.ui.vistas.querySelectorAll('button').forEach((b) => { const on = b.getAttribute('data-v') === v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
      this._medirAltura(); this._renderCabecas();
    }
    // cartões do alto: a música aberta e as outras do repertório que têm multitrack
    _renderCartoes() {
      const c = this.ui.cartoes; c.innerHTML = ''; this.ui.anda = null;
      let l = []; try { l = (this.op.aoMusicas && this.op.aoMusicas()) || []; } catch (e) { l = []; }
      if (!l.some((m) => m.atual)) l = [{ titulo: this.musica.titulo, atual: true }].concat(l);
      l.forEach((m) => {
        const capa = el('span', { class: 'mte-capa' });
        if (m.capa) capa.style.backgroundImage = 'url("' + encodeURI(m.capa) + '")'; else capa.append(ic('fa-music'));
        const sub = el('small', {}, [m.bpm ? m.bpm + ' BPM' : '', m.tom].filter(Boolean).join(' · ')), tit = el('b', {}, m.titulo || 'Multitrack');
        const b = el('button', { class: 'mte-ct' + (m.atual ? ' atual' : ''), title: m.titulo, 'aria-current': m.atual ? 'true' : null, onclick: () => {
          if (m.atual || !m.abrir) return;
          if (this._grav) return this._estado('Pare a gravação antes de trocar de música.');
          m.abrir();
        } }, capa, el('span', { class: 'tx' }, tit, sub));
        if (m.atual) { this.ui.titulo = tit; this.ui.sub = sub; this.ui.anda = el('span', { class: 'and' }); b.append(this.ui.anda); }
        c.append(b);
        if (m.atual) requestAnimationFrame(() => { c.scrollLeft = b.offsetLeft - 10; });
      });
      this._subtitulo();
    }
    _medirAltura() {
      const v = getComputedStyle(this.ui.raiz).getPropertyValue('--rowh');
      this._rowH = parseFloat(v) || 66;
    }
    _segurar(bt, toque, longo) {
      let tm = null, longoFeito = false;
      bt.addEventListener('pointerdown', () => { longoFeito = false; tm = setTimeout(() => { longoFeito = true; longo(); }, 550); });
      const fim = () => { clearTimeout(tm); };
      bt.addEventListener('pointerup', fim); bt.addEventListener('pointerleave', fim); bt.addEventListener('pointercancel', fim);
      bt.addEventListener('click', (e) => { if (longoFeito) { e.preventDefault(); return; } toque(); });
    }
    _teclas(e) {
      if (/input|textarea|select/i.test((e.target && e.target.tagName) || '')) return;
      if (e.code === 'Space') { e.preventDefault(); this.alternar(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); this.proximaParte(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); this.parteAnterior(); }
      else if (e.key === 'l' || e.key === 'L') this.alternarRepeticao();
      else if (e.key === '+' || e.key === '=') this.definirZoom(this.zoom * 1.4);
      else if (e.key === '-') this.definirZoom(this.zoom / 1.4);
      else if (e.key === 'Escape' && this._folhaAtual) { e.stopPropagation(); this._fecharFolha(); }
    }

    _ligarGestos(cv, zona) {
      const dedos = new Map();
      let gesto = null, pinca = null;
      const local = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
      cv.addEventListener('pointerdown', (e) => {
        if (!this.trilhas.length) return;
        try { cv.setPointerCapture(e.pointerId); } catch (er) {}
        const p = local(e);
        dedos.set(e.pointerId, p);
        if (dedos.size === 2) {
          const [a, b] = [...dedos.values()];
          pinca = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, z0: this.zoom, xm: (a.x + b.x) / 2 };
          pinca.tm = this._T(pinca.xm);
          gesto = null; return;
        }
        gesto = { x0: p.x, y0: p.y, s0: this.scrollX, t0: this._T(p.x), tipo: '?', em: performance.now() };
        if (zona === 'regua' && this.modo === 'partes' && p.y > 28) {
          const i = this.partes.findIndex((q, k) => k > 0 && Math.abs(this._X(q.t) - p.x) < 14);
          if (i > 0) gesto.borda = i;
        }
      });
      cv.addEventListener('pointermove', (e) => {
        if (!dedos.has(e.pointerId)) return;
        const p = local(e); dedos.set(e.pointerId, p);
        if (pinca && dedos.size >= 2) {
          const [a, b] = [...dedos.values()];
          const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
          const W = this._larg || 300;
          this.zoom = limitar(pinca.z0 * d / pinca.d0, Math.min(W / Math.max(1, this.dur), 20), 400);
          this.scrollX = pinca.tm - ((a.x + b.x) / 2) / this.zoom;
          this._limitarScroll(); this._mexeuEm = performance.now(); this._sujo = true; return;
        }
        if (!gesto) return;
        const dx = p.x - gesto.x0;
        if (gesto.tipo === '?' && Math.abs(dx) > 7) {
          gesto.tipo = gesto.borda ? 'borda' : (this.modo === 'repetir' ? 'sel' : 'pan');
        }
        if (gesto.tipo === 'pan') { this.scrollX = gesto.s0 - dx / this.zoom; this._limitarScroll(); this._mexeuEm = performance.now(); this._sujo = true; }
        else if (gesto.tipo === 'sel') {
          const a = this._snap(Math.max(0, Math.min(gesto.t0, this._T(p.x)))), b = this._snap(Math.min(this.dur, Math.max(gesto.t0, this._T(p.x))));
          this.loop = { a, b, on: b - a > 0.3 }; this._marcarTransporte(); this._sujo = true;
        } else if (gesto.tipo === 'borda') {
          const i = gesto.borda, ant = this.partes[i - 1].t + 0.5, prox = i + 1 < this.partes.length ? this.partes[i + 1].t - 0.5 : this.dur - 0.5;
          this.partes[i].t = limitar(this._snap(this._T(p.x)), ant, prox); this._sujo = true;
        }
      });
      const soltar = (e) => {
        if (!dedos.has(e.pointerId)) return;
        const p = local(e); dedos.delete(e.pointerId);
        if (pinca) { if (dedos.size < 2) pinca = null; gesto = null; return; }
        if (!gesto) return;
        if (gesto.tipo === '?' && e.type === 'pointerup') this._toque(zona, p.x, p.y);
        else if (gesto.tipo === 'borda') this._salvarPartesLocais();
        else if (gesto.tipo === 'sel') { this._renderChips(); this._atualizarDica(); this._estadoPadrao(); }
        gesto = null;
      };
      cv.addEventListener('pointerup', soltar);
      cv.addEventListener('pointercancel', soltar);
      cv.addEventListener('wheel', (e) => {
        if (!this.trilhas.length) return;
        if (e.ctrlKey || e.metaKey) { e.preventDefault(); this.definirZoom(this.zoom * Math.exp(-e.deltaY * 0.01), local(e).x); return; }
        const dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : (e.shiftKey ? e.deltaY : 0);
        if (dx) { e.preventDefault(); this.scrollX += dx / this.zoom; this._limitarScroll(); this._mexeuEm = performance.now(); this._sujo = true; }
      }, { passive: false });
    }
    _toque(zona, x, y) {
      const t = limitar(this._T(x), 0, this.dur);
      if (zona === 'regua' && y > 28) {
        const bt = (this._btLoop || []).find((b) => x >= b.x && x <= b.x + 37 && y >= b.y && y <= b.y + 37);
        if (bt && this.modo !== 'partes') {
          if (this.loop.on && Math.abs(this.loop.a - this.partes[bt.i].t) < 0.05 && Math.abs(this.loop.b - this._fimParte(bt.i)) < 0.05) return this.alternarRepeticao();
          return this.repetirParte(bt.i);
        }
        const i = this._parteEm(t);
        // na onda grande: tocando a música, o bloco inteiro leva à parte no fim do compasso (ou da parte);
        // parado, ou com o pulo "na hora", a etiqueta leva ao começo e o resto vai ao ponto tocado
        const naEtiqueta = !this._hOnda || (this.tocando && !this._contando && this.cfg.pular !== 'agora') || (y < 58 && x < Math.max(0, this._X((this.partes[i] || {}).t || 0)) + 110);
        if (i >= 0 && (this.modo !== 'cursor' || naEtiqueta)) {
          if (this.modo === 'repetir') return this.repetirParte(i);
          if (this.modo === 'partes') return this._abrirParte(i);
          return this._pularPara(this.partes[i].t, i);
        }
      }
      if (this._grav) return;
      const alvo = this.modo === 'cursor' ? t : this._snap(t);
      if (this.tocando) this.irPara(alvo); else { this.pos = alvo; this._sujo = true; this._estadoPadrao(); this._renderChips(); }
    }

    _mudarModo(m) {
      this.modo = m;
      this._marcarFerramentas(); this._atualizarDica(); this._estadoPadrao(); this._sujo = true;
    }
    _marcarFerramentas() {
      if (!this.ui) return;
      this.ui.modos.querySelectorAll('.mte-md').forEach((b) => {
        const on = b.getAttribute('data-f') === this.modo;
        b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      const tem = this.trilhas.length > 0;
      const click = this.trilhas.find((x) => x.tipo === 'click');
      const solos = this.trilhas.filter((x) => x.solo), mudos = this.trilhas.filter((x) => x.mudo && x.tipo === 'stem');
      const gravs = this.trilhas.filter((x) => x.tipo === 'grav').length;
      const tomTxt = this.musica.tom ? transporTom(this.musica.tom, this.semitons) : (this.semitons ? (this.semitons > 0 ? '+' : '') + this.semitons : 'Original');
      const valores = {
        mixer: !tem ? '' : solos.length ? 'Solo: ' + solos.map((x) => x.nome.charAt(0).toUpperCase() + x.nome.slice(1)).join(', ') : mudos.length ? mudos.length + (mudos.length > 1 ? ' mudas' : ' muda') : 'Normal',
        vel: Math.round(this.rate * 100) + '%',
        tom: tomTxt,
        click: !tem ? '' : (click && !click.mudo ? 'Ligado' : 'Desligado'),
        grav: gravs ? gravs + (gravs > 1 ? ' gravações' : ' gravação') : 'Sua parte',
        cifra: this.semitons ? 'no tom ' + tomTxt : 'Abrir',
        pular: { agora: 'Na hora', compasso: 'Compasso', parte: 'Fim da parte' }[this.cfg.pular] || 'Na hora'
      };
      this.ui.pula.lastChild.textContent = 'Pular: ' + { agora: 'na hora', compasso: 'fim do compasso', parte: 'fim da parte' }[this.cfg.pular];
      this.ui.ferr.querySelectorAll('.mte-fb').forEach((b) => {
        const f = b.getAttribute('data-f');
        const v = b.querySelector('.v'); if (v) v.textContent = valores[f] || '';
        b.classList.toggle('mudado', (f === 'vel' && this.rate !== 1) || (f === 'tom' && !!this.semitons) || (f === 'mixer' && solos.length > 0));
        if (f === 'cifra') b.style.display = (this.op.aoCifra && this.musica.cifra) ? '' : 'none';
      });
      this.ui.ferr.style.setProperty('--n', [...this.ui.ferr.children].filter((b) => getComputedStyle(b).display !== 'none').length);
    }
    _marcarTransporte() {
      if (!this.ui) return;
      this.ui.bLoop.classList.toggle('on', !!this.loop.on);
      this.ui.bRec.classList.toggle('on', !!this._grav);
    }
    _iconePlay() { this.ui.play.innerHTML = ''; this.ui.play.append(ic(this.tocando ? 'fa-pause' : 'fa-play')); this.ui.play.setAttribute('aria-label', this.tocando ? 'Pausar' : 'Tocar'); }
    _atualizarDica() {
      const d = this.ui.dica; d.innerHTML = '';
      d.classList.toggle('on', this.modo !== 'cursor');
      if (this.modo === 'cursor') return;
      d.append(el('span', {}, DICAS[this.modo]));
      if (this.modo === 'repetir' && this.loop.b > this.loop.a) {
        d.append(el('button', { class: 'mte-mini', onclick: () => { this.loop = { a: 0, b: 0, on: false }; this._marcarTransporte(); this._renderChips(); this._sujo = true; this._atualizarDica(); this._estadoPadrao(); } }, 'Parar de repetir'));
      }
      if (this.modo === 'partes' && this.trilhas.length) {
        d.append(el('button', { class: 'mte-mini', onclick: () => this._novaParteNoCursor() }, '+ Nova parte aqui'));
        d.append(el('button', { class: 'mte-mini', onclick: () => this._abrirSobrePartes() }, 'Mais opções'));
        if (this.op.podeSalvarPartes) d.append(el('button', { class: 'mte-mini pri', onclick: () => this._salvarParaEquipe() }, 'Salvar para a equipe'));
      }
    }
    _renderChips() {
      if (!this.ui) return;
      const c = this.ui.chips; c.innerHTML = '';
      if (!this.partes.length) { c.append(el('div', { class: 'vazio' }, this.trilhas.length ? 'As partes aparecem aqui assim que a música for analisada.' : '')); return; }
      const atual = this._parteEm(this._posAgora());
      this.partes.forEach((p, i) => {
        const fim = this._fimParte(i);
        const ch = el('button', { class: 'mte-chip' + (i === atual ? ' atual' : '') + (this.loop.on && Math.abs(this.loop.a - p.t) < 0.05 && Math.abs(this.loop.b - fim) < 0.05 ? ' loop' : '') + (this._pulo && this._pulo.idx === i ? ' fila' : '') },
          p.nome, el('small', {}, fmt(p.t)));
        ch.style.setProperty('--cp', mistura(corParte(p.nome), '#0c0f13', 0.72));
        this._segurar(ch, () => (this.modo === 'partes' ? this._abrirParte(i) : this.modo === 'repetir' ? this.repetirParte(i) : this._pularPara(p.t, i)), () => this.repetirParte(i));
        c.append(ch);
      });
      this._chipAtual = atual;
      const a = c.children[atual];
      if (a && a.scrollIntoView && this.tocando) { const r = a.offsetLeft - c.clientWidth / 2 + a.clientWidth / 2; c.scrollTo({ left: r, behavior: 'smooth' }); }
    }
    _renderCabecas() {
      if (!this.ui) return;
      const cols = this.ui.cols; cols.innerHTML = '';
      this.trilhas.forEach((f) => {
        const m = el('button', { class: 'mte-ms m' + (f.mudo ? ' on' : ''), title: 'Mudo', 'aria-label': 'Mudo ' + f.nome }, 'M');
        const s = el('button', { class: 'mte-ms s' + (f.solo ? ' on' : ''), title: 'Solo', 'aria-label': 'Solo ' + f.nome }, 'S');
        m.onclick = () => { f.mudo = !f.mudo; m.classList.toggle('on', f.mudo); this._aplicarGanhos(); this._mudou(); };
        s.onclick = () => { f.solo = !f.solo; s.classList.toggle('on', f.solo); this._aplicarGanhos(); this._mudou(); };
        const nm = el('button', { class: 'nm', title: 'Volume e ajustes', onclick: () => this._abrirFaixa(f) }, ic(f.icone), el('span', {}, f.nome));
        // volume direto na faixa (aparece em telas largas; no celular, toque no nome)
        const v = el('input', { type: 'range', class: 'vol', min: 0, max: 1.5, step: 0.01, value: f.vol, 'aria-label': 'Volume ' + f.nome, title: 'Volume (dois toques: normal)' });
        v.oninput = () => { f.vol = Number(v.value); this._aplicarGanhos(); };
        v.onchange = () => this._mudou();
        v.ondblclick = () => { f.vol = 1; v.value = 1; this._aplicarGanhos(); this._mudou(); };
        cols.append(el('div', { class: 'mte-fx', style: { '--c': f.cor } }, nm, el('div', { class: 'bt' }, m, s, v)));
      });
      this._renderMesa();
      this._marcarFerramentas();
      this._sujo = true;
    }
    _renderMesa() {
      const mesa = this.ui.mesa, x = mesa.scrollLeft; mesa.innerHTML = '';
      let primeiro = true;
      this.trilhas.forEach((f) => {
        const fim = f.tipo !== 'stem', cn = el('div', { class: 'mte-cn' + (fim ? ' fim' : '') + (fim && primeiro ? ' pri' : '') });
        if (fim) primeiro = false;
        cn.style.setProperty('--t', TARJA[f.cat] || '#35b45c');
        const m = el('button', { class: 'mte-ms m' + (f.mudo ? ' on' : ''), title: 'Mudo', 'aria-label': 'Mudo ' + f.nome, 'aria-pressed': String(!!f.mudo) }, 'M');
        const s = el('button', { class: 'mte-ms s' + (f.solo ? ' on' : ''), title: 'Solo', 'aria-label': 'Solo ' + f.nome, 'aria-pressed': String(!!f.solo) }, 'S');
        m.onclick = () => { f.mudo = !f.mudo; this._aplicarGanhos(); this._renderCabecas(); this._mudou(); };
        s.onclick = () => { f.solo = !f.solo; this._aplicarGanhos(); this._renderCabecas(); this._mudou(); };
        cn.classList.toggle('calado', !this._audivel(f));
        const db = el('div', { class: 'db' }, ''), luz = el('i', {}), pico = el('u', {});
        cn.append(el('div', { class: 'sm' }, s, m), this._fader(f, db, el('div', { class: 'med' }, luz, pico)), db,
          el('button', { class: 'nm', title: 'Volume, lado e ajustes', onclick: () => this._abrirFaixa(f) }, f.nome));
        f._luz = luz; f._pico = pico; f._nivel = 0; f._topo = 0;
        mesa.append(cn);
      });
      mesa.scrollLeft = x;
    }
    _fader(f, db, med) {
      const cheio = el('i', {}), cap = el('div', { class: 'cap' });
      const cur = el('div', { class: 'cur', role: 'slider', tabindex: '0', 'aria-orientation': 'vertical', 'aria-label': 'Volume ' + f.nome, 'aria-valuemin': '-60', 'aria-valuemax': '3.5', title: 'Arraste para cima ou para baixo. Dois toques: normal' });
      [[3.5, '+3'], [0, '0'], [-6, '-6', 1], [-12, '-12'], [-20, '-20', 1], [-30, '-30', 2], [-40, '-40', 1], [-60, '-60']].forEach(([v, t, x]) => cur.append(el('span', { class: 'esc' + (x === 1 ? ' x' : x ? ' y' : ''), style: { bottom: interp(v, 0, 1) * 100 + '%' } }, t)));
      cur.append(el('div', { class: 'tri' }, cheio), med, cap);
      const mostrar = () => {
        const p = volParaPos(f.vol) * 100; cap.style.bottom = p + '%'; cheio.style.height = p + '%';
        db.textContent = dB(f.vol) + ' dB'; cur.setAttribute('aria-valuenow', String(f.vol <= 0.001 ? -60 : Math.round(200 * Math.log10(f.vol)) / 10)); cur.setAttribute('aria-valuetext', dB(f.vol) + ' dB');
      };
      const por = (v) => { f.vol = limitar(v, 0, 1.5); mostrar(); this._aplicarGanhos(); };
      let g = null, ultimo = 0;
      cur.addEventListener('pointerdown', (e) => { if (e.button) return; g = { id: e.pointerId, y: e.clientY, p: volParaPos(f.vol), h: cur.clientHeight || 1, mexeu: false }; try { cur.setPointerCapture(e.pointerId); } catch (er) {} });
      cur.addEventListener('pointermove', (e) => {
        if (!g || e.pointerId !== g.id) return;
        const d = g.y - e.clientY; if (!g.mexeu && Math.abs(d) < 4) return;
        g.mexeu = true; por(posParaVol(limitar(g.p + d / g.h, 0, 1)));
      });
      const soltar = (e) => {
        if (!g || e.pointerId !== g.id) return; const mexeu = g.mexeu; g = null;
        if (mexeu) { ultimo = 0; return this._mudou(); }
        if (e.type !== 'pointerup') return;
        const agora = performance.now(); if (agora - ultimo < 350) { ultimo = 0; por(1); this._mudou(); } else ultimo = agora;
      };
      cur.addEventListener('pointerup', soltar); cur.addEventListener('pointercancel', soltar);
      cur.addEventListener('keydown', (e) => {
        const passo = { ArrowUp: 1, ArrowDown: -1, PageUp: 3, PageDown: -3 }[e.key]; if (!passo) return;
        e.preventDefault(); e.stopPropagation();
        const a = f.vol <= 0.001 ? -60 : 20 * Math.log10(f.vol), n = a + passo; por(n <= -60 ? 0 : Math.pow(10, n / 20)); this._mudou();
      });
      mostrar();
      return cur;
    }
    // luzes de sinal: sobem na hora e descem devagar
    _medir() {
      if (this.cfg.vista === 'faixas' || !this.ctx) return;
      const buf = this._bufMed || (this._bufMed = new Uint8Array(1024)), t = performance.now();
      for (const f of this.trilhas) {
        if (!f._luz) continue;
        let n = 0;
        if (this.tocando && f.med) {
          f.med.getByteTimeDomainData(buf); let m = 0;
          for (let i = 0; i < 1024; i++) { const v = Math.abs(buf[i] - 128); if (v > m) m = v; }
          n = m > 1 ? volParaPos(m / 128) : 0;
        } else if (!f._nivel && !f._topo) continue;
        f._nivel = n > f._nivel ? n : Math.max(n, f._nivel - 0.018);
        if (f._nivel >= f._topo) { f._topo = f._nivel; f._topoEm = t; } else if (t - f._topoEm > 900) f._topo = Math.max(f._nivel, f._topo - 0.012);
        f._luz.style.transform = 'scaleY(' + (1 - f._nivel).toFixed(3) + ')';
        f._pico.style.bottom = (f._topo * 100).toFixed(1) + '%'; f._pico.style.opacity = f._topo > 0.02 ? 1 : 0;
      }
    }
    _atualizarAoVivo(p) {
      if (!this.ui) return;
      if (this.ui.anda) this.ui.anda.style.transform = 'scaleX(' + (this.dur ? limitar(p / this.dur, 0, 1) : 0).toFixed(4) + ')';
      const b = this.ui.tempo.firstChild, s = this.ui.tempo.lastChild;
      const tt = fmt(p); if (b.textContent !== tt) b.textContent = tt;
      const td = '/ ' + fmt(this.dur); if (s.textContent !== td) s.textContent = td;
      const atual = this._parteEm(p);
      if (atual !== this._chipAtual) this._renderChips();
      if (this.tocando) {
        let txt;
        if (this._grav) txt = '● Gravando a partir de ' + fmt(this._grav.inicioPos) + ' — toque ● ou ❚❚ para parar';
        else if (this._contando) txt = 'Contagem…';
        else {
          const nomeP = atual >= 0 ? this.partes[atual].nome : '';
          let comp = '';
          if (this.grade) { const bt = 60 / this.grade.bpm; const k = Math.floor((p - this.grade.ini) / bt + 1e-4); if (k >= 0) comp = 'Compasso ' + (Math.floor(k / this.grade.comp) + 1) + '.' + ((k % this.grade.comp) + 1); }
          txt = [nomeP, comp, this.loop.on ? 'repetindo ' + fmt(this.loop.a) + '–' + fmt(this.loop.b) : '', this._pulo ? 'vai pular para ' + (this.partes[this._pulo.idx] || {}).nome : ''].filter(Boolean).join(' · ');
        }
        if (this.ui.statusTxt.textContent !== txt) this.ui.statusTxt.textContent = txt;
        this.ui.status.classList.toggle('gravando', !!this._grav);
      }
    }
    _estadoPadrao() {
      if (!this.ui || this.tocando) return;
      if (!this.trilhas.length) return this._estado('');
      let t = '▶ começa em ' + fmt(this.pos);
      if (this.cfg.contagem && this.grade) t += ', com contagem';
      if (this.loop.on) t += ' · repete ' + fmt(this.loop.a) + '–' + fmt(this.loop.b);
      if (this.modo === 'cursor') t += ' · toque na música para escolher outro ponto';
      this._estado(t);
    }
    _subtitulo() {
      if (!this.ui) return;
      const p = [];
      if (this.grade) p.push(Math.round(this.grade.bpm * this.rate * 10) / 10 + ' BPM' + (this.rate !== 1 ? ' (' + Math.round(this.rate * 100) + '%)' : ''));
      else if (this.musica.bpm) p.push(this.musica.bpm + ' BPM');
      if (this.musica.tom) p.push((this.semitons ? transporTom(this.musica.tom, this.semitons) + ' (orig. ' + this.musica.tom + ')' : this.musica.tom));
      else if (this.semitons) p.push('Tom ' + (this.semitons > 0 ? '+' : '') + this.semitons);
      if (this.trilhas.length) p.push(this.trilhas.filter((f) => f.tipo === 'stem').length + ' faixas');
      this._marcarFerramentas();
      this.ui.sub.textContent = p.join(' · ');
    }
    _titulo(t) { this.ui.titulo.textContent = t || 'Multitrack'; this.ui.titulo.title = t || ''; }
    _estado(t) { if (this.ui) { this.ui.statusTxt.textContent = t || ''; this.ui.status.classList.remove('gravando'); } }
    _espera(t) { this.ui.espera.classList.remove('erro'); this.ui.espera.style.display = ''; this.ui.espera.querySelector('.txt').textContent = t; }
    _esconderEspera() { this.ui.espera.style.display = 'none'; }
    _vazio(t) { this.descarregar(); this._estado(''); this.ui.espera.style.display = ''; this.ui.espera.classList.add('erro'); this.ui.espera.querySelector('.txt').textContent = t; if (/procurando|baixando|carregando/i.test(t)) this.ui.espera.classList.remove('erro'); }
    _habilitar(on) {
      if (!this.ui) return;
      [this.ui.play, this.ui.bAnt, this.ui.bProx, this.ui.bLoop, this.ui.bRec, this.ui.zMais, this.ui.zMenos].forEach((b) => { b.disabled = !on; });
      this.ui.ferr.querySelectorAll('.mte-fb').forEach((b) => { b.disabled = !on; });
      this.ui.modos.querySelectorAll('.mte-md').forEach((b) => { b.disabled = !on; });
      this.ui.vistas.querySelectorAll('button').forEach((b) => { b.disabled = !on; });
    }
    _mostrarContagem(t) { this.ui.cont.textContent = t; this.ui.cont.classList.toggle('on', !!t); }

    // ---------- folhas (painéis que sobem de baixo)
    _folha(id, titulo, icone, ...conteudo) {
      const f = this.ui.folha; f.innerHTML = '';
      f.append(el('div', { class: 'alca' }), el('h3', {}, ic(icone), titulo), ...conteudo.filter((x) => x !== null && x !== undefined && x !== false));
      this._folhaAtual = id;
      f.classList.add('on'); this.ui.fundo.classList.add('on');
      f.scrollTop = 0;
    }
    _fecharFolha() { const era = this._folhaAtual; this.ui.folha.classList.remove('on'); this.ui.fundo.classList.remove('on'); this._folhaAtual = null; if (era === 'mixer' || era === 'faixa') this._renderCabecas(); }
    _interruptor(rot, sub, valor, fn) {
      const i = el('input', { type: 'checkbox' }); i.checked = !!valor;
      i.addEventListener('change', () => fn(i.checked));
      return el('label', { class: 'mte-sw' }, el('span', {}, rot, sub ? el('small', {}, sub) : null), i);
    }
    _canal(f, completo) {
      const m = el('button', { class: 'mte-ms m' + (f.mudo ? ' on' : '') }, 'M');
      const s = el('button', { class: 'mte-ms s' + (f.solo ? ' on' : '') }, 'S');
      m.onclick = () => { f.mudo = !f.mudo; m.classList.toggle('on', f.mudo); this._aplicarGanhos(); this._renderCabecas(); this._mudou(); };
      s.onclick = () => { f.solo = !f.solo; s.classList.toggle('on', f.solo); this._aplicarGanhos(); this._renderCabecas(); this._mudou(); };
      const vb = el('b', {}, dB(f.vol));
      const v = el('input', { type: 'range', min: 0, max: 1.5, step: 0.01, value: f.vol, 'aria-label': 'Volume ' + f.nome });
      v.oninput = () => { f.vol = Number(v.value); vb.textContent = dB(f.vol); this._aplicarGanhos(); };
      v.onchange = () => this._mudou();
      v.ondblclick = () => { f.vol = 1; v.value = 1; vb.textContent = dB(1); this._aplicarGanhos(); this._mudou(); };
      const lado = (x) => Math.abs(x) < 0.04 ? 'C' : (x < 0 ? 'E ' : 'D ') + Math.round(Math.abs(x) * 100);
      const pb = el('b', {}, lado(f.panV));
      const pn = el('input', { type: 'range', min: -1, max: 1, step: 0.02, value: f.panV, 'aria-label': 'Lado ' + f.nome });
      pn.oninput = () => { f.panV = Math.abs(Number(pn.value)) < 0.05 ? 0 : Number(pn.value); pb.textContent = lado(f.panV); this._aplicarGanhos(); };
      pn.onchange = () => this._mudou();
      pn.ondblclick = () => { f.panV = 0; pn.value = 0; pb.textContent = lado(0); this._aplicarGanhos(); this._mudou(); };
      const linhas = [el('div', { class: 'fd' }, 'Volume', v, vb)];
      if (f.panNo || f.tipo === 'click') linhas.push(el('div', { class: 'fd lado' }, 'Lado', pn, pb));
      return el('div', { class: 'mte-canal', style: { '--c': f.cor } }, el('div', { class: 'nm' }, ic(f.icone), f.nome), m, s, el('div', { class: 'fds' }, ...linhas), completo || null);
    }
    _abrirMixer() {
      const lista = el('div', {}, ...this.trilhas.map((f) => this._canal(f)));
      this._folha('mixer', 'Mixer', 'fa-sliders',
        el('p', { class: 'sub' }, 'Fica salvo neste aparelho, para esta música. Dois toques num controle voltam ao normal. M = mudo, S = ouvir só essa faixa.'),
        this.cfg.autoPan ? el('div', { class: 'mte-aviso' }, 'Modo fone ligado: click e guia no lado esquerdo, música no direito.') : null,
        lista,
        el('div', { class: 'mte-lin' }, el('button', { class: 'mte-bt', onclick: () => { this.trilhas.forEach((f) => { f.vol = f.tipo === 'click' ? 0.8 : 1; f.panV = 0; f.mudo = f.tipo === 'guia'; f.solo = false; }); this._aplicarGanhos(); this._renderCabecas(); this._mudou(); this._abrirMixer(); } }, ic('fa-rotate-left'), 'Zerar mixagem')));
    }
    _abrirFaixa(f) {
      let extra = null;
      if (f.tipo === 'grav') {
        const nome = el('input', { type: 'text', value: f.nome, class: 'cresce' });
        const ajusteTxt = el('b', {}, '');
        const mostrar = () => { ajusteTxt.textContent = 'começa em ' + fmt(f.inicio) + '.' + String(Math.round((f.inicio % 1) * 1000)).padStart(3, '0'); };
        mostrar();
        const mover = (ms) => { const v = Math.max(0, f.inicio + ms / 1000); this._atualizarGravacao(f, { inicio: v }); f.inicio = v; mostrar(); };
        extra = el('div', {},
          el('div', { class: 'bloco' }, el('div', { class: 'rot' }, 'Nome'), el('div', { class: 'mte-lin' }, nome, el('button', { class: 'mte-bt', onclick: () => { const v = nome.value.trim(); if (v) this._atualizarGravacao(f, { nome: v }); } }, 'Salvar'))),
          el('div', { class: 'bloco' }, el('div', { class: 'rot' }, 'Sincronia'), el('p', { class: 'sub' }, 'Se a sua gravação ficou atrasada em relação à música, adiante; se ficou adiantada, atrase.'),
            el('div', { class: 'mte-lin' }, el('button', { class: 'mte-bt', onclick: () => mover(-50) }, '−50 ms'), el('button', { class: 'mte-bt', onclick: () => mover(-10) }, '−10'), el('button', { class: 'mte-bt', onclick: () => mover(10) }, '+10'), el('button', { class: 'mte-bt', onclick: () => mover(50) }, '+50 ms')),
            el('div', { class: 'sub' }, ajusteTxt)),
          el('div', { class: 'mte-lin' }, el('button', { class: 'mte-bt', onclick: () => this._enviarGravacao(f) }, ic('fa-share-nodes'), 'Enviar / baixar'), el('button', { class: 'mte-bt perigo', onclick: () => this._apagarGravacao(f) }, ic('fa-trash'), 'Apagar')));
      }
      if (f.tipo === 'click') extra = el('div', { class: 'mte-lin' }, el('button', { class: 'mte-bt', onclick: () => this._abrirClick() }, ic('fa-stopwatch'), 'Ajustes do click'));
      if (f.tipo === 'guia') extra = el('div', {}, el('p', { class: 'sub' }, 'A guia fala o nome da próxima parte um compasso antes. Ligue tirando o M.'), this._escolhaVoz());
      this._folha('faixa', f.nome, f.icone, this._canal(f), extra);
    }
    _abrirVelocidade() {
      const val = el('b', { style: { fontSize: '28px' } }, '');
      const bpm = el('div', { class: 'sub' }, '');
      const r = el('input', { type: 'range', min: 50, max: 125, step: 1, value: Math.round(this.rate * 100) });
      const mostrar = () => { val.textContent = Math.round(this.rate * 100) + '%'; bpm.textContent = this.grade ? '≈ ' + Math.round(this.grade.bpm * this.rate) + ' BPM (original ' + Math.round(this.grade.bpm) + ')' : 'O tom não muda, só o andamento.'; r.value = Math.round(this.rate * 100); };
      r.oninput = () => { this.definirVelocidade(Number(r.value) / 100); mostrar(); };
      const pre = (v) => el('button', { class: 'mte-bt', onclick: () => { this.definirVelocidade(v); mostrar(); } }, Math.round(v * 100) + '%');
      mostrar();
      this._folha('vel', 'Velocidade', 'fa-gauge-high', el('p', { class: 'sub' }, 'Toque mais devagar para estudar: o tom continua o mesmo.'),
        el('div', { class: 'mte-lin' }, val), r, bpm,
        el('div', { class: 'mte-lin' }, el('button', { class: 'mte-bt', onclick: () => { this.definirVelocidade(this.rate - 0.05); mostrar(); } }, '−5%'), pre(0.75), pre(0.9), pre(1), el('button', { class: 'mte-bt', onclick: () => { this.definirVelocidade(this.rate + 0.05); mostrar(); } }, '+5%')));
    }
    _abrirTom() {
      const grade = el('div', { class: 'mte-grade' });
      const desenhar = () => {
        grade.innerHTML = '';
        for (let n = -6; n <= 6; n++) {
          const nome = this.musica.tom ? transporTom(this.musica.tom, n) : (n > 0 ? '+' + n : String(n));
          grade.append(el('button', { class: 'mte-bt' + (n === this.semitons ? ' on' : ''), onclick: async () => { await this.definirTom(n); desenhar(); } }, n === 0 ? (nome + ' (original)') : nome + (this.musica.tom ? ' (' + (n > 0 ? '+' : '') + n + ')' : '')));
        }
      };
      desenhar();
      this._folha('tom', 'Tom', 'fa-arrows-up-down', el('p', { class: 'sub' }, 'Sobe ou desce o tom de todas as faixas (o click não muda). A conta é feita no próprio celular e o som pode ficar um pouco metálico.'),
        grade, el('div', { class: 'mte-aviso am' }, 'Recurso novo (beta). Se travar em celulares mais simples, volte para o tom original.'));
    }
    _abrirClick() {
      const g = this.grade;
      const click = this._trilha('click'), guia = this._trilha('guia');
      const bpmIn = el('input', { type: 'number', min: 30, max: 260, step: 0.1, value: g ? g.bpm : (this.musica.bpm || ''), style: { width: '96px' } });
      const aplicarBpm = (v) => { v = Number(v); if (!(v >= 30 && v <= 260)) return; this.grade = Object.assign({ ini: 0, comp: 4 }, this.grade || {}, { bpm: Math.round(v * 100) / 100 }); bpmIn.value = this.grade.bpm; this._salvarGradeLocal(); this._renderChips(); };
      bpmIn.onchange = () => aplicarBpm(bpmIn.value);
      let toques = [];
      const tap = el('button', { class: 'mte-bt', onclick: () => {
        const t = performance.now(); toques = toques.filter((x) => t - x < 2500); toques.push(t);
        if (toques.length >= 3) { const d = (toques[toques.length - 1] - toques[0]) / (toques.length - 1); aplicarBpm(Math.round(60000 / d)); }
      } }, ic('fa-hand-pointer'), 'Toque o tempo');
      const moverIni = (s) => { if (!this.grade) return; const b = this.grade.comp * 60 / this.grade.bpm; this.grade.ini = Math.round((((this.grade.ini + s) % b) + b) % b * 1000) / 1000; this._salvarGradeLocal(); };
      const comps = el('div', { class: 'mte-lin' }, ...[2, 3, 4, 6].map((c) => el('button', { class: 'mte-bt' + (g && g.comp === c ? ' on' : ''), onclick: (e) => { if (!this.grade) return; this.grade.comp = c; this._salvarGradeLocal(); comps.querySelectorAll('.mte-bt').forEach((b) => b.classList.remove('on')); e.currentTarget.classList.add('on'); } }, c + '/4')));
      const subs = el('div', { class: 'mte-lin' }, ...[[1, 'Só os tempos'], [2, 'Colcheias']].map(([v, r]) => el('button', { class: 'mte-bt' + ((this.cfg.subdiv || 1) === v ? ' on' : ''), onclick: (e) => { this.cfg.subdiv = v; this._salvarCfg(); subs.querySelectorAll('.mte-bt').forEach((b) => b.classList.remove('on')); e.currentTarget.classList.add('on'); } }, r)));
      const pulos = el('div', { class: 'mte-lin' }, ...[['agora', 'Na hora'], ['compasso', 'No fim do compasso'], ['parte', 'No fim da parte']].map(([v, r]) => el('button', { class: 'mte-bt' + (this.cfg.pular === v ? ' on' : ''), onclick: (e) => { this.cfg.pular = v; this._salvarCfg(); this._marcarFerramentas(); pulos.querySelectorAll('.mte-bt').forEach((b) => b.classList.remove('on')); e.currentTarget.classList.add('on'); } }, r)));
      const origem = { equipe: 'definido pelo líder', minha: 'ajustado por você', auto: 'detectado na música', bpm: 'BPM do repertório' }[this._origemGrade] || '';
      this._folha('click', 'Click, contagem e guia', 'fa-stopwatch',
        el('p', { class: 'sub' }, 'O click é gerado pelo BPM e alinhado à música' + (origem ? ' (' + origem + ')' : '') + '. Para ouvir ou tirar, use o M da faixa Click.'),
        this._interruptor('Click ligado', null, click && !click.mudo, (v) => { if (click) { click.mudo = !v; this._aplicarGanhos(); this._renderCabecas(); this._mudou(); } }),
        this._interruptor('Contagem antes de tocar', 'Um compasso de click antes de começar (1-2-3-4).', this.cfg.contagem, (v) => { this.cfg.contagem = v; this._salvarCfg(); this._estadoPadrao(); }),
        this._interruptor('Guia falada', 'Fala “Refrão”, “Ponte”… um compasso antes de cada parte.', guia && !guia.mudo, (v) => { if (guia) { guia.mudo = !v; this._aplicarGanhos(); this._renderCabecas(); this._mudou(); } }),
        this._escolhaVoz(),
        this._interruptor('Modo fone (click e guia à esquerda)', 'Como nos apps de palco: click no ouvido esquerdo, música no direito.', this.cfg.autoPan, (v) => { this.cfg.autoPan = v; this._salvarCfg(); this._aplicarGanhos(); }),
        el('div', { class: 'bloco' }, el('div', { class: 'rot' }, 'Andamento'),
          el('div', { class: 'mte-lin' }, el('button', { class: 'mte-bt', onclick: () => aplicarBpm((Number(bpmIn.value) || 0) - 1) }, '−1'), bpmIn, el('button', { class: 'mte-bt', onclick: () => aplicarBpm((Number(bpmIn.value) || 0) + 1) }, '+1'), el('span', {}, 'BPM'), tap)),
        el('div', { class: 'bloco' }, el('div', { class: 'rot' }, 'Compasso'), comps, subs),
        el('div', { class: 'bloco' }, el('div', { class: 'rot' }, 'Alinhar o click com a música'),
          el('p', { class: 'sub' }, 'Se o “1” do click não cai no começo do compasso, mova aqui. Os botões finos corrigem atrasos pequenos.'),
          el('div', { class: 'mte-lin' },
            el('button', { class: 'mte-bt', onclick: () => moverIni(-60 / ((this.grade && this.grade.bpm) || 120)) }, '◀ 1 tempo'),
            el('button', { class: 'mte-bt', onclick: () => moverIni(-0.01) }, '−10 ms'),
            el('button', { class: 'mte-bt', onclick: () => moverIni(0.01) }, '+10 ms'),
            el('button', { class: 'mte-bt', onclick: () => moverIni(60 / ((this.grade && this.grade.bpm) || 120)) }, '1 tempo ▶')),
          el('div', { class: 'mte-lin' }, el('button', { class: 'mte-bt', onclick: () => { gravarLocal('uscGrade:' + this.musica.chave, null); this.grade = null; this._carregarGradeSalva(); if (!this.grade && this._auto && this._auto.grade) { this.grade = Object.assign({}, this._auto.grade); this._origemGrade = 'auto'; } this._subtitulo(); this._sujo = true; this._abrirClick(); } }, ic('fa-rotate-left'), 'Voltar ao automático'))),
        el('div', { class: 'bloco' }, el('div', { class: 'rot' }, 'Ao tocar numa parte durante a música, pular…'), pulos));
    }
    _abrirGravacoes() {
      const gravs = this.trilhas.filter((f) => f.tipo === 'grav');
      const ajTxt = el('b', {}, (this.cfg.ajusteGravMs || 0) + ' ms');
      const aj = (d) => { this.cfg.ajusteGravMs = limitar((this.cfg.ajusteGravMs || 0) + d, -500, 500); this._salvarCfg(); ajTxt.textContent = this.cfg.ajusteGravMs + ' ms'; };
      this._folha('grav', 'Gravar a sua parte', 'fa-microphone-lines',
        el('p', { class: 'sub' }, 'Ponha o cursor onde quer começar e toque ● lá embaixo: vem a contagem 1-2-3-4 e o celular grava pelo microfone (ou pela entrada de áudio) enquanto a música toca. A gravação vira uma faixa nova, só neste aparelho.'),
        el('div', { class: 'mte-aviso am' }, 'Use fone de ouvido, senão o microfone grava a música junto.'),
        gravs.length ? el('div', {}, ...gravs.map((f) => el('div', { class: 'mte-lin' }, el('button', { class: 'mte-bt cresce', style: { justifyContent: 'flex-start' }, onclick: () => this._abrirFaixa(f) }, ic('fa-circle-dot'), f.nome, el('small', { style: { color: 'var(--sub)', marginLeft: 'auto' } }, 'de ' + fmt(f.inicio) + ' · ' + fmt(f.dur)))))) : el('p', { class: 'sub' }, 'Nenhuma gravação desta música ainda.'),
        el('div', { class: 'bloco' }, el('div', { class: 'rot' }, 'Compensação de atraso (novas gravações)'),
          el('p', { class: 'sub' }, 'Se as gravações saem sempre atrasadas (fone Bluetooth, por exemplo), aumente este valor.'),
          el('div', { class: 'mte-lin' }, el('button', { class: 'mte-bt', onclick: () => aj(-10) }, '−10'), ajTxt, el('button', { class: 'mte-bt', onclick: () => aj(10) }, '+10'), el('button', { class: 'mte-bt', onclick: () => aj(50) }, '+50'))));
    }
    _abrirCifra() {
      if (!this.op.aoCifra) return;
      let html = '';
      try { html = this.op.aoCifra(this.semitons) || ''; } catch (e) { html = ''; }
      const box = el('div', { class: 'mte-cifra', html: html || 'Cifra não encontrada.' });
      this._folha('cifra', 'Cifra' + (this.semitons ? ' (tom ' + (this.semitons > 0 ? '+' : '') + this.semitons + ')' : ''), 'fa-file-lines', box);
    }
    _abrirParte(i) {
      const p = this.partes[i]; if (!p) return;
      const nome = el('input', { type: 'text', value: p.nome, class: 'cresce' });
      const renomear = (v) => { v = String(v || '').trim(); if (!v) return; p.nome = v; this._salvarPartesLocais(); this._fecharFolha(); };
      const sugestoes = el('div', { class: 'mte-grade' }, ...NOMES_PARTE.map((n) => el('button', { class: 'mte-bt', onclick: () => {
        const iguais = this.partes.filter((q, k) => k !== i && q.nome.replace(/\s+\d+$/, '') === n).length;
        renomear(iguais && !/^(Intro|Final)$/.test(n) ? n + ' ' + (iguais + 1) : n);
      } }, n)));
      this._folha('parte', p.nome + ' · ' + fmt(p.t) + '–' + fmt(this._fimParte(i)), 'fa-flag',
        el('div', { class: 'rot' }, 'Nome'), sugestoes,
        el('div', { class: 'mte-lin' }, nome, el('button', { class: 'mte-bt pri', onclick: () => renomear(nome.value) }, 'Salvar')),
        el('div', { class: 'bloco' }, el('div', { class: 'mte-lin' },
          el('button', { class: 'mte-bt', onclick: () => { this._fecharFolha(); this.repetirParte(i); } }, ic('fa-repeat'), 'Repetir esta parte'),
          (i > 0 && this._posAgora() > this.partes[i - 1].t + 0.5 && this._posAgora() < this._fimParte(i) - 0.5) ? el('button', { class: 'mte-bt', onclick: () => { p.t = this._snap(this._posAgora()); this._salvarPartesLocais(); this._fecharFolha(); } }, ic('fa-arrow-pointer'), 'Começar no cursor (' + fmt(this._posAgora()) + ')') : null,
          this.partes.length > 1 ? el('button', { class: 'mte-bt perigo', onclick: () => { this.partes.splice(i, 1); if (this.partes.length) this.partes[0].t = 0; this._salvarPartesLocais(); this._fecharFolha(); } }, ic('fa-trash'), 'Apagar (junta com a anterior)') : null)));
    }
    _novaParteNoCursor() {
      const t = this._snap(this._posAgora());
      if (this.partes.some((p) => Math.abs(p.t - t) < 0.5)) return alert('Já existe uma parte começando aqui.');
      if (!this.partes.length) this.partes.push({ t: 0, nome: 'Intro' });
      if (t > 0.5) this.partes.push({ t, nome: 'Parte' });
      this._salvarPartesLocais();
      const i = this.partes.findIndex((p) => Math.abs(p.t - t) < 0.01);
      if (i >= 0) this._abrirParte(i);
    }
    _abrirSobrePartes() {
      const fonte = { equipe: 'Estas partes foram marcadas pelo líder.', minhas: 'Estas partes foram ajustadas por você (só neste aparelho).', auto: 'Estas partes foram sugeridas automaticamente: confira os nomes.' }[this.fontePartes] || 'Ainda não há partes marcadas.';
      const temEquipe = this.musica.equipe && this.musica.equipe.p && this.musica.equipe.p.length;
      this._folha('sobre', 'Partes da música', 'fa-flag', el('p', { class: 'sub' }, fonte),
        el('div', { class: 'mte-lin' },
          el('button', { class: 'mte-bt', onclick: () => { if (this._auto && this._auto.partes && this._auto.partes.length) { this.partes = this._auto.partes.map((p) => Object.assign({}, p)); this._salvarPartesLocais(); this._fecharFolha(); } else alert('A análise ainda não terminou ou não encontrou partes.'); } }, ic('fa-wand-magic-sparkles'), 'Sugerir automaticamente'),
          temEquipe && this.fontePartes === 'minhas' ? el('button', { class: 'mte-bt', onclick: () => { gravarLocal('uscPartes:' + this.musica.chave, null); this.partes = []; this._carregarPartesSalvas(); this._renderChips(); this._atualizarDica(); this._sujo = true; this._fecharFolha(); } }, ic('fa-rotate-left'), 'Voltar às partes do líder') : null,
          el('button', { class: 'mte-bt perigo', onclick: () => { if (!confirm('Apagar todas as partes desta música (neste aparelho)?')) return; this.partes = []; this._salvarPartesLocais(); this._fecharFolha(); } }, ic('fa-trash'), 'Apagar todas')),
        this.op.podeSalvarPartes ? el('div', { class: 'bloco' }, el('p', { class: 'sub' }, '“Salvar para a equipe” envia estas partes e o alinhamento do click para todos os membros.'), el('button', { class: 'mte-bt pri', onclick: () => this._salvarParaEquipe() }, ic('fa-cloud-arrow-up'), 'Salvar para a equipe')) : null);
    }
    async _salvarParaEquipe() {
      if (!this.op.aoSalvarPartes) return;
      // cada parte vai como { t, nome }: o Firestore não aceita lista dentro de lista
      const dados = { p: this.partes.map((p) => ({ t: Math.round(p.t * 1000) / 1000, nome: p.nome })), em: Date.now() };
      if (this.grade) Object.assign(dados, { bpm: this.grade.bpm, ini: this.grade.ini || 0, comp: this.grade.comp || 4 });
      this._estado('Salvando para a equipe…');
      try { await this.op.aoSalvarPartes(dados); this.musica.equipe = dados; this._estado('Partes salvas para a equipe ✓'); this._fecharFolha(); }
      catch (e) { this._estado('Não foi possível salvar: ' + (e && e.message || e)); }
    }
  }

  global.MultitrackUSC = { drive, driveApi, Player: Estudio, Estudio, nomeFaixa, nomeMusica, _interno: { detectarGrade, sugerirPartes, medir, ataques } };
})(typeof window !== 'undefined' ? window : this);
