/* =====================================================================
   mesa.js — "motor" que conversa com a Soundcraft Ui24R
   ---------------------------------------------------------------------
   COMO A MESA FUNCIONA (resumo pra entender o resto do código):

   • A Ui24R tem um servidor web dentro dela. A tela oficial que você abre
     no navegador conversa com a mesa por um WebSocket em  ws://IP-DA-MESA
   • Toda mensagem começa com "3:::" e depois vem um comando. Exemplos:
        3:::SETD^i.0.aux.2.value^0.5   -> canal 1 no AUX 3 com fader em 0.5
        3:::SETD^i.0.aux.2.mute^1      -> muta o canal 1 dentro do AUX 3
        3:::SETS^a.2.name^BATERA       -> o nome do AUX 3 é "BATERA"
        3:::ALIVE                      -> "ainda estou aqui" (a cada 1 s)
   • SETD = valor numérico   |   SETS = texto
   • ATENÇÃO: a mesa conta a partir de ZERO. Canal 1 = i.0, AUX 3 = a.2.
   • Tipos de canal: i = entradas (24), l = line in (2), p = player (2),
                     f = retornos de efeito (4), a = auxiliares (10)
   • Ao conectar, a mesa manda TODO o estado atual (nomes, volumes, mutes).
     Depois, manda só o que muda (inclusive mudanças feitas pelo técnico).

   Este protocolo não é documentado oficialmente pela Soundcraft; ele foi
   mapeado pela comunidade (biblioteca open source "soundcraft-ui-connection").
   ===================================================================== */

class MesaUi {
  constructor(endereco) {
    this.endereco = endereco;   // ex.: "192.168.1.50" ou "127.0.0.1:8080"
    this.estado = {};           // tudo que a mesa já informou: { "a.2.name": "BATERA", ... }
    this.ouvintes = [];         // funções avisadas quando algo muda
    this.ws = null;
    this.status = 'desconectado';
    this.querConectado = false;
    this.auxTravado = null;     // trava de segurança (ver permitido())
    this.tecnico = false;       // quem está usando pode mexer na proteção, na saída e na mesa? (o app decide)
    this.fila = new Map();      // comandos esperando a vez (ver enfileirar)
    this.listas = {};           // shows, snapshots e playlists que a mesa mandou quando pedimos
    this.vu = null;             // últimos medidores de sinal (ver _lerVu)
    this.vuEm = 0;
    this.ultimaMsg = 0;         // quando chegou a última mensagem da mesa
    this.caiuEm = 0;            // quando a conexão caiu (0 = está conectada)
    this.tentativas = 0;        // tentativas de reconectar desde que caiu
    this.timerVolta = null;     // próxima tentativa agendada
  }

  /* ---------- Conexão ---------- */

  // Conecta e devolve uma Promise que resolve quando o estado inicial chegou.
  conectar() {
    this.querConectado = true;
    return new Promise((resolve, reject) => {
      let resolvido = false;
      let timerSilencio = null;

      let timerMaximo = null;
      const aoReceberEstado = () => {
        // A mesa manda o estado inicial em rajada. Quando ela "fica quieta"
        // por 400 ms, consideramos que o estado inicial terminou.
        // (Garantia: no máximo 3 s depois do primeiro dado, segue em frente.)
        if (!timerMaximo) timerMaximo = setTimeout(() => { if (!resolvido) { resolvido = true; resolve(); } }, 3000);
        clearTimeout(timerSilencio);
        timerSilencio = setTimeout(() => {
          if (!resolvido) { resolvido = true; resolve(); }
        }, 400);
      };

      this._abrir(aoReceberEstado, (erro) => {
        if (!resolvido) { resolvido = true; this.desconectar(); reject(erro); }
      });

      // Se em 10 s não chegou nada, desiste — e explica o que aconteceu.
      setTimeout(() => {
        if (!resolvido) {
          resolvido = true;
          const d = this.diag || {};
          this.desconectar();
          let motivo;
          if (d.abriu && d.msgs) motivo = 'a mesa respondeu, mas sem os dados esperados. Recebido (' + d.msgs + '): ' + d.amostras.join(' | ');
          else if (d.abriu) motivo = 'a conexão abriu, mas a mesa não mandou dados (talvez limite de 10 aparelhos conectados)';
          else motivo = 'a mesa não respondeu — o celular não alcançou ' + this.endereco;
          reject(new Error(motivo));
        }
      }, 10000);
    });
  }

  _abrir(aoReceberEstado, aoFalhar) {
    clearTimeout(this.timerVolta); this.timerVolta = null;
    this._mudarStatus(this.caiuEm ? 'reconectando' : 'conectando');
    this.diag = { abriu: false, msgs: 0, primeira: '', amostras: [] };
    let ws;
    try { ws = new WebSocket('ws://' + this.endereco); }
    catch (e) { if (aoFalhar) aoFalhar(new Error('endereço inválido ou bloqueado (' + e.message + ')')); return; }
    this.ws = ws;
    ws.binaryType = 'arraybuffer';   // se a mesa mandar em binário, convertemos para texto

    // Reconectando: se em 4 s a conexão não abrir, desiste desta e tenta outra.
    // (Quando o Wi-Fi oscila, a tentativa pode ficar "pendurada" por minutos.)
    if (!aoFalhar) setTimeout(() => { if (this.ws === ws && !this.diag.abriu) this._caiu(ws); }, 4000);

    ws.onopen = () => {
      this.diag.abriu = true;
      this.ultimaMsg = Date.now();
      this.caiuEm = 0; this.tentativas = 0;
      this._mudarStatus('conectado');
      this._vigiar();
      // Mantém a conexão viva: a tela oficial manda ALIVE a cada 1 segundo.
      this._enviarBruto('ALIVE');
      this.timerAlive = setInterval(() => this._enviarBruto('ALIVE'), 1000);
    };

    ws.onmessage = (evento) => {
      let dados = evento.data;
      if (typeof dados !== 'string') {
        try { dados = new TextDecoder().decode(dados); } catch (e) { dados = '[binário]'; }
      }
      this.diag.msgs++;
      this.ultimaMsg = Date.now();
      if (!this.diag.primeira) this.diag.primeira = dados.slice(0, 40);
      const amostra = dados.slice(0, 30);
      if (this.diag.amostras.length < 4 && !this.diag.amostras.includes(amostra)) this.diag.amostras.push(amostra);
      // Batimento do protocolo (socket.io antigo): responde igual, senão a mesa pode parar de mandar.
      if (dados === '2::') { try { ws.send('2::'); } catch (e) {} return; }
      // Normalmente toda mensagem vem com "3:::" na frente; aceita sem também.
      const corpo = dados.startsWith('3:::') ? dados.slice(4) : dados;
      if (!corpo.includes('^')) return;   // batimentos ("2::", "1::") e afins
      // Às vezes várias mensagens chegam juntas, separadas por quebra de linha.
      let temEstado = false;
      for (const linha of corpo.split('\n')) {
        if (linha.startsWith('VU2^')) { this._lerVu(linha.slice(4)); continue; }
        if (this._processarLinha(linha)) temEstado = true;
      }
      // Só conta como "estado" o que é SETD/SETS: medidores (VU/RTA) chegam sem parar.
      if (temEstado && aoReceberEstado) aoReceberEstado();
    };

    ws.onerror = () => {
      if (aoFalhar) aoFalhar(new Error(this.diag.abriu ? 'a conexão caiu' : 'conexão recusada ou bloqueada pelo celular'));
    };

    ws.onclose = () => {
      if (this.ws !== ws) return;           // conexão antiga, ignora
      this._caiu(ws);
    };
  }

  // A conexão caiu (ou parou de responder): fecha e agenda outra tentativa.
  _caiu(ws) {
    if (this.ws !== ws) return;
    clearInterval(this.timerAlive);
    this.ws = null;
    try { ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null; ws.close(); } catch (e) {}
    if (!this.querConectado) { this._mudarStatus('desconectado'); return; }
    if (!this.caiuEm) this.caiuEm = Date.now();
    this._mudarStatus('reconectando');
    // Primeiras tentativas rápidas (1 s, 2 s), depois a cada 3 s, sem desistir.
    const espera = this.tentativas < 1 ? 1000 : this.tentativas < 2 ? 2000 : 3000;
    this.tentativas++;
    clearTimeout(this.timerVolta);
    this.timerVolta = setTimeout(() => { if (this.querConectado && !this.ws) this._abrir(null, null); }, espera);
  }

  // Botão "Reconectar" (ou o Wi-Fi voltou): tenta agora, sem esperar.
  reconectarAgora() {
    if (!this.querConectado) return;
    if (this.ws && this.status === 'conectado' && Date.now() - this.ultimaMsg < 2000) return;  // está tudo bem
    const velho = this.ws;
    if (velho) { this.ws = null; try { velho.onopen = velho.onmessage = velho.onerror = velho.onclose = null; velho.close(); } catch (e) {} }
    clearInterval(this.timerAlive);
    if (!this.caiuEm) this.caiuEm = Date.now();
    this.tentativas = 0;
    this._abrir(null, null);
  }

  // Vigia: a mesa manda medidores várias vezes por segundo. Se ficar 5 s calada,
  // a conexão morreu sem avisar (comum quando o Wi-Fi oscila): reconecta.
  _vigiar() {
    if (this.timerVigia) return;
    this.timerVigia = setInterval(() => {
      if (!this.querConectado) { clearInterval(this.timerVigia); this.timerVigia = null; return; }
      if (this.ws && this.status === 'conectado' && this.vuEm && Date.now() - this.ultimaMsg > 5000) this._caiu(this.ws);
    }, 1000);
  }

  desconectar() {
    this.querConectado = false;
    clearInterval(this.timerAlive);
    clearInterval(this.timerVigia); this.timerVigia = null;
    clearTimeout(this.timerVolta); this.timerVolta = null;
    clearInterval(this.timerFila); this.timerFila = null; this.fila.clear();
    if (this.ws) { try { this.ws.close(); } catch (e) {} }
    this.ws = null;
    this._mudarStatus('desconectado');
  }

  /* ---------- Recebendo ---------- */

  _processarLinha(linha) {
    // Listas pedidas pelo técnico: SHOWLIST^a^b , SNAPSHOTLIST^show^a^b , PLISTS^a^b , PLIST_TRACKS^lista^a^b
    const lista = /^(SHOWLIST|SNAPSHOTLIST|PLISTS|PLIST_TRACKS)\^/.exec(linha);
    if (lista) {
      const partes = linha.split('^').slice(1);
      const chave = /^(SNAPSHOTLIST|PLIST_TRACKS)$/.test(lista[1]) ? lista[1] + '^' + partes.shift() : lista[1];
      this.listas[chave] = partes.filter(Boolean);
      this._avisar('__lista', chave);
      return false;
    }
    // Formato: SETD^chave^valor  ou  SETS^chave^valor
    if (!linha.startsWith('SETD^') && !linha.startsWith('SETS^')) return false; // ignora VU, etc.
    const separador = linha.indexOf('^', 5);
    if (separador < 0) return false;
    const tipo  = linha.slice(0, 4);
    const chave = linha.slice(5, separador);
    const bruto = linha.slice(separador + 1);
    const valor = tipo === 'SETD' ? Number(bruto) : bruto;
    this.estado[chave] = valor;
    this._avisar(chave, valor);
    return true;
  }

  /* ---------- Medidores de sinal (VU) ----------
     A mesa manda, várias vezes por segundo, "VU2^" + base64. Os 8 primeiros bytes dizem
     quantos canais de cada tipo vêm (entradas, player, sub, fx, aux, master, line) e depois
     vem um bloco de bytes por canal. Formato mapeado pela biblioteca "soundcraft-ui-connection".
     Cada valor vai de 0 (silêncio, -80 dB) a ~1 (0 dB). */
  _lerVu(b64) {
    let b;
    try { const t = atob(b64); b = new Uint8Array(t.length); for (let k = 0; k < t.length; k++) b[k] = t.charCodeAt(k); }
    catch (e) { return; }
    if (b.length < 8) return;
    const F = 0.004167508166392142;
    const blocos = [['i', b[0], 6], ['p', b[1], 6], ['sub', b[2], 7], ['f', b[3], 7], ['a', b[4], 5], ['m', b[5], 5], ['l', b[6], 6]];
    const vu = { i: [], p: [], sub: [], f: [], a: [], m: [], l: [] };
    let pos = 8;
    for (const [tipo, qtd, tam] of blocos) {
      for (let k = 0; k < (qtd || 0); k++) {
        if (pos + tam > b.length) break;
        if (tipo === 'i' || tipo === 'p' || tipo === 'l') vu[tipo].push({ pre: b[pos] * F, post: b[pos + 1] * F, fader: b[pos + 2] * F });
        else if (tipo === 'f' || tipo === 'sub') vu[tipo].push({ post: Math.max(b[pos], b[pos + 1]) * F, fader: Math.max(b[pos + 2], b[pos + 3]) * F });
        else vu[tipo].push({ post: b[pos] * F, fader: b[pos + 1] * F });
        pos += tam;
      }
    }
    this.vu = vu;
    this.vuEm = Date.now();
  }

  // Sinal (0..1) de um canal (tipo 'i','l','p','f', número começando em 1). Junta o par estéreo.
  sinalDoCanal(tipo, numero) {
    const lista = this.vu && this.vu[tipo];
    if (!lista || Date.now() - this.vuEm > 1500) return 0;
    const ler = (n) => { const x = lista[n - 1]; return x ? x.post : 0; };
    const par = this.parEstereo(tipo, numero);
    return Math.max(ler(numero), par ? ler(par) : 0);
  }

  // Sinal (0..1) que sai do AUX (depois do volume geral). Devolve [esquerda, direita].
  sinalDoAux(numeroAux) {
    const lista = this.vu && this.vu.a;
    if (!lista || Date.now() - this.vuEm > 1500) return [0, 0];
    const ids = this.idsDoAux(numeroAux);
    const ler = (n) => { const x = lista[n]; return x ? x.fader : 0; };
    return [ler(ids[0]), ler(ids[1] != null ? ids[1] : ids[0])];
  }

  // Quanto a proteção está segurando agora, em dB (só a mesa de treino sabe dizer; na de verdade, null).
  reducaoDoAux() { return null; }

  // Registra uma função que será chamada com (chave, valor) a cada mudança.
  aoMudar(funcao) { this.ouvintes.push(funcao); }

  _avisar(chave, valor) { for (const f of this.ouvintes) f(chave, valor); }

  _mudarStatus(novo) {
    this.status = novo;
    this._avisar('__status', novo);
  }

  /* ---------- Enviando (com trava de segurança) ---------- */

  // Depois de chamar travarNoAux(3), este objeto SÓ consegue mexer no AUX 3.
  // Qualquer tentativa de mexer no PA principal ou em outro retorno é bloqueada.
  travarNoAux(numeroAux) { if (this.auxTravado !== numeroAux) this.fila.clear(); this.auxTravado = numeroAux; }

  permitido(chave) {
    if (this.auxTravado == null) return false;
    const auxes = this.idsDoAux(this.auxTravado).map(String);   // inclui o par estéreo
    const m1 = chave.match(/^[ilpf]\.\d+\.aux\.(\d+)\.(value|mute|pan)$/); // envio de canal pro aux (pan só faz efeito em AUX estéreo)
    if (m1) return auxes.includes(m1[1]);
    const m2 = chave.match(/^a\.(\d+)\.(mix|mute)$/);               // volume geral do aux
    if (m2) return auxes.includes(m2[1]);
    const m3 = chave.match(/^a\.(\d+)\.eq\.peak\.([0-9]|[12][0-9]|30)$/); // "Som do meu fone": as 31 bandas do aux
    if (m3) return auxes.includes(m3[1]);
    return this.tecnico && (this.permitidoSaida(chave, auxes) || this.permitidoMesa(chave));
  }

  /* ---------- Telas do técnico (Proteção, Saída, Mesa e Culto) ----------
     Só passam quando o app marcou this.tecnico. Saída: só o AUX que está na tela. */
  permitidoSaida(chave, auxes) {
    const m1 = chave.match(/^a\.(\d+)\.(dyn\.(threshold|ratio|attack|release|outgain|softknee|bypass)|gate\.(thresh|release|bypass)|eq\.bypass|afs\.enabled|delay|invert)$/);
    if (m1) return auxes.includes(m1[1]);
    const m2 = chave.match(/^[ilpf]\.\d+\.aux\.(\d+)\.(post|postproc)$/);
    return !!m2 && auxes.includes(m2[1]);
  }
  // Muda o som da igreja e o de todos os retornos.
  permitidoMesa(chave) {
    return /^hw\.\d+\.(gain|phantom)$/.test(chave)
      || /^[ilp]\.\d+\.(mix|mute|invert|eq\.b[1-4]\.(gain|freq)|eq\.hpf\.freq|eq\.bypass|dyn\.(threshold|ratio|bypass)|gate\.(thresh|bypass))$/.test(chave)
      || /^(m\.mix|m\.dim|mgmask|automix\.[ab]\.on|f\.[0-3]\.bpm)$/.test(chave);
  }
  // Player, gravação e snapshots: comandos sem chave (só o técnico).
  comando(texto) {
    if (!this.tecnico || !/^(MEDIA_(PLAY|PAUSE|STOP|NEXT|PREV|GET_PLISTS)|MEDIA_(SWITCH_PLIST|SWITCH_TRACK|GET_PLIST_TRACKS)\^.+|RECTOGGLE|MTK_REC_TOGGLE|SHOWLIST|(SNAPSHOTLIST|LOADSNAPSHOT|SAVESNAPSHOT)\^.+)$/.test(texto)) {
      console.warn('🚫 Bloqueado (comando):', texto); return;
    }
    this._enviarBruto(texto);
  }

  /* ---------- Fila de envio ----------
     Um fader de tom mexe em até 62 chaves (31 bandas × 2 lados). Manda aos poucos, para não
     afogar o Wi-Fi da mesa; se a mesma chave mudar de novo na espera, vale só o último valor. */
  enfileirar(chave, valor) {
    if (!this.permitido(chave)) { console.warn('🚫 Bloqueado pela trava de segurança:', chave); return; }
    valor = Math.round(valor * 1e5) / 1e5;
    if (this.estado[chave] === valor) return;
    this.estado[chave] = valor;
    this.fila.set(chave, valor);
    if (this.timerFila) return;
    this.timerFila = setInterval(() => {
      let n = 0;
      for (const [k, v] of this.fila) {
        this.fila.delete(k);
        if (this.permitido(k)) this._enviarBruto(`SETD^${k}^${v}`);
        if (++n === 2) break;
      }
      if (!this.fila.size) { clearInterval(this.timerFila); this.timerFila = null; }
    }, 12);
  }

  /* ---------- Reverb dos retornos (só a Área do técnico) ----------
     O reverb dos retornos é um dos 4 efeitos da mesa (FX 1 a 4). O quanto de cada canal
     entra nele e se ele aparece no som da igreja (PA) vale para TODOS, por isso fica fora
     da trava do músico: só estas chaves, e só do efeito escolhido no gerenciador.
       i.0.fx.3.value  -> quanto do canal 1 vai para o FX 4      f.3.mix -> FX 4 no PA
       f.3.fxtype      -> tipo do efeito (0 reverb, 1 delay, 2 chorus, 3 room; só leitura) */
  permitidoTecnico(chave, fx) {
    const m1 = chave.match(/^[ilp]\.\d+\.fx\.(\d+)\.(value|mute)$/);
    if (m1) return Number(m1[1]) === fx - 1;
    const m2 = chave.match(/^f\.(\d+)\.(mix|mute)$/);
    if (m2) return Number(m2[1]) === fx - 1;
    return false;
  }

  enviarTecnico(chave, valor, fx) {
    if (!this.permitidoTecnico(chave, fx)) { console.warn('🚫 Bloqueado (técnico):', chave); return; }
    this._enviarBruto(`SETD^${chave}^${valor}`);
    this.estado[chave] = valor;
  }

  tipoDoEfeito(fx) { const t = this.estado[`f.${fx - 1}.fxtype`]; return t == null ? null : Number(t); }

  // Envio de um canal (e do par estéreo) para o efeito fx (1 a 4).
  chavesDoEnvioFx(tipo, numero, fx, campo) {
    const canais = [numero - 1];
    const par = this.parEstereo(tipo, numero);
    if (par) canais.push(par - 1);
    return canais.map((c) => `${tipo}.${c}.fx.${fx - 1}.${campo}`);
  }

  enviar(chave, valor) {
    if (!this.permitido(chave)) {
      console.warn('🚫 Bloqueado pela trava de segurança:', chave);
      return;
    }
    this._enviarBruto(`SETD^${chave}^${valor}`);
    this.estado[chave] = valor;
  }

  _enviarBruto(comando) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send('3:::' + comando);
  }

  /* ---------- Ajudantes de leitura ---------- */

  get modelo() { return this.estado['model'] || 'ui24'; }

  // Quantos canais de cada tipo o modelo tem (mesmos números da biblioteca oficial da comunidade).
  get capacidades() {
    const tabela = {
      ui12: { i: 8,  l: 2, p: 2, f: 4, a: 4 },
      ui16: { i: 12, l: 2, p: 2, f: 4, a: 6 },
      ui24: { i: 24, l: 2, p: 2, f: 4, a: 10 },
    };
    return tabela[this.modelo] || tabela.ui24;
  }

  nomeDoCanal(tipo, numero) {
    const nome = this.estado[`${tipo}.${numero - 1}.name`];
    if (nome) return nome;
    const padrao = { i: 'CH ', l: 'LINE ', p: 'PLAYER ', f: 'FX ', a: 'AUX ' };
    return (padrao[tipo] || '') + numero;
  }

  temNomePersonalizado(tipo, numero) {
    return !!this.estado[`${tipo}.${numero - 1}.name`];
  }

  // Canais em estéreo: stereoIndex 0 = é o da esquerda (par é o próximo),
  // 1 = é o da direita (par é o anterior), -1 ou vazio = mono.
  parEstereo(tipo, numero) {
    const idx = this.estado[`${tipo}.${numero - 1}.stereoIndex`];
    if (idx === 0) return numero + 1;
    if (idx === 1) return numero - 1;
    return null;
  }

  ehLadoDireitoDeUmPar(tipo, numero) {
    return this.estado[`${tipo}.${numero - 1}.stereoIndex`] === 1;
  }

  auxEhMatrix(numeroAux) { return this.estado[`a.${numeroAux - 1}.matrix`] === 1; }

  // Índices (base 0) do aux escolhido + seu par estéreo, se houver.
  idsDoAux(numeroAux) {
    const ids = [numeroAux - 1];
    const par = this.parEstereo('a', numeroAux);
    if (par) ids.push(par - 1);
    return ids;
  }

  // Todas as chaves que precisam ser alteradas quando o músico mexe em UM canal
  // do retorno dele (cobre canal estéreo e aux estéreo, igual a tela oficial).
  chavesDoEnvio(tipo, numero, numeroAux, campo) {
    const canais = [numero - 1];
    const parCanal = this.parEstereo(tipo, numero);
    if (parCanal) canais.push(parCanal - 1);
    const chaves = [];
    for (const c of canais) for (const a of this.idsDoAux(numeroAux)) chaves.push(`${tipo}.${c}.aux.${a}.${campo}`);
    return chaves;
  }

  // Pan do canal dentro do retorno (só existe quando o AUX é estéreo). Igual à tela oficial:
  // muda o canal principal nos dois lados do AUX.
  chavesDoPan(tipo, numero, numeroAux) {
    return this.idsDoAux(numeroAux).map((a) => `${tipo}.${numero - 1}.aux.${a}.pan`);
  }

  chavesDoMasterAux(numeroAux, campo) {
    return this.idsDoAux(numeroAux).map((a) => `a.${a}.${campo}`);
  }
}

/* ---------------------------------------------------------------------
   Conversão do valor do fader (0 a 1) para dB — mesma curva da mesa.
   0.0 = -∞ dB, ~0.76 ≈ 0 dB, 1.0 = +10 dB
   --------------------------------------------------------------------- */
function faderParaDb(v) {
  const ganho = (v < 0.055 ? Math.sin(28.559933214452666 * v) : 1) *
    Math.exp((23.90844819639692 + (-26.23877598214595 + (12.195249692570245 - 0.4878099877028098 * v) * v) * v) * v) *
    0.0002676529517952372;
  if (ganho < 1e-10) return -Infinity;
  return Math.round(20 * Math.log10(ganho) * 10) / 10;
}

function textoDb(v) {
  const db = faderParaDb(v);
  if (db === -Infinity || db < -99) return '-∞';
  return (db > 0 ? '+' : '') + db.toFixed(1);
}
