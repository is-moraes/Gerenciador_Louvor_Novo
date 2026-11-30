/* =====================================================================
   app.js — a parte da TELA (botões, sliders, navegação)
   ---------------------------------------------------------------------
   Usa:  MesaUi (mesa.js)  e  procurarMesas (descoberta.js)

   Configuração salva no aparelho (localStorage):
     ultimoIp        -> IP da última mesa que funcionou
     nome            -> nome do músico (só para exibir)
     aux             -> número do AUX que ele controla (1 a 10)
     canais          -> lista de canais visíveis, ex. ["i.1","i.5","l.1"]
                        (null = escolher automaticamente)
     permitirMaster  -> se ele pode mexer no volume geral do retorno
     ministerioId    -> código do ministério no Um Só Corpo
     pinHash         -> cópia do resumo do PIN (para funcionar sem internet)
   O PIN é criado pelo líder no gerenciador (ver ministerio.js).
   Ele serve para evitar que alguém mude a configuração sem querer.
   ===================================================================== */

const CHAVE_CONFIG = 'meuRetorno.config';
let config = carregarConfig();
let mesa = null;                 // conexão atual (MesaUi)
let faixasPorChave = {};         // "i.0.aux.2.value" -> funções para atualizar a tela
let buscaCancelada = false;

/* ---------- Atalhos ---------- */
const $ = (id) => document.getElementById(id);

function mostrarTela(id) {
  document.querySelectorAll('.tela').forEach((t) => t.classList.remove('ativa'));
  $(id).classList.add('ativa');
  window.scrollTo(0, 0);
}

function carregarConfig() {
  const padrao = { ultimoIp: null, nome: '', aux: null, canais: null, permitirMaster: true, ministerioId: null, pinHash: null };
  try { return Object.assign(padrao, JSON.parse(localStorage.getItem(CHAVE_CONFIG) || '{}')); }
  catch (e) { return padrao; }
}

function salvarConfig() { localStorage.setItem(CHAVE_CONFIG, JSON.stringify(config)); }

/* =====================================================================
   TELA 1 — CONECTAR
   ===================================================================== */

$('btn-procurar').onclick = async () => {
  buscaCancelada = false;
  $('erro-conexao').textContent = '';
  $('lista-mesas').innerHTML = '';
  $('progresso').classList.remove('escondido');
  $('btn-procurar').disabled = true;

  const faixaExtra = $('faixa-extra').value.trim();
  const encontradas = await procurarMesas({
    ultimoIp: config.ultimoIp,
    faixasExtras: faixaExtra ? [faixaExtra] : [],
    cancelado: () => buscaCancelada,
    aoProgresso: (feitos, total, texto) => {
      $('progresso-barra').style.width = Math.round((feitos / Math.max(total, 1)) * 100) + '%';
      $('progresso-texto').textContent = texto;
    },
    aoEncontrar: adicionarMesaNaLista,
  });

  $('progresso').classList.add('escondido');
  $('btn-procurar').disabled = false;
  if (!encontradas.length && !buscaCancelada) {
    $('erro-conexao').textContent =
      'Nenhuma mesa encontrada. Confira se o celular está no mesmo Wi-Fi da mesa, ou digite o IP.';
  }
};

$('btn-cancelar-busca').onclick = () => { buscaCancelada = true; };

function adicionarMesaNaLista({ ip, modelo }) {
  const li = document.createElement('li');
  const texto = document.createElement('span');
  texto.textContent = `${(modelo || 'Ui').toUpperCase()} em ${ip}`;
  const botao = document.createElement('button');
  botao.className = 'btn principal';
  botao.textContent = 'Conectar';
  botao.onclick = () => { buscaCancelada = true; conectarEm(ip); };
  li.append(texto, botao);
  $('lista-mesas').appendChild(li);
}

$('btn-conectar-manual').onclick = () => {
  const ip = $('ip-manual').value.trim();
  if (ip) conectarEm(ip);
};

async function conectarEm(ip) {
  $('erro-conexao').textContent = 'Conectando em ' + ip + '…';
  if (mesa) mesa.desconectar();
  mesa = new MesaUi(ip);
  mesa.aoMudar(aoMudarNaMesa);
  try {
    await mesa.conectar();
  } catch (e) {
    $('erro-conexao').textContent = 'Não consegui conectar em ' + ip + '. (' + e.message + ')';
    mesa = null;
    return;
  }
  $('erro-conexao').textContent = '';
  config.ultimoIp = ip;
  salvarConfig();

  if (!config.aux) {
    // 1ª vez: o técnico precisa do PIN (criado pelo líder no gerenciador) para configurar
    const ok = await pedirPin();
    if (ok) abrirConfig();
    else $('erro-conexao').textContent = 'Conectado. Para configurar este aparelho, toque em Conectar de novo e digite o PIN do técnico.';
  } else {
    abrirMix();
  }
}

/* =====================================================================
   TELA 2 — CONFIGURAÇÃO (técnico)
   ===================================================================== */

// Lista de canais que fazem sentido mandar para um retorno.
function listarCanais() {
  const cap = mesa.capacidades;
  const canais = [];
  for (const tipo of ['i', 'l', 'p', 'f']) {
    for (let n = 1; n <= cap[tipo]; n++) {
      if (mesa.ehLadoDireitoDeUmPar(tipo, n)) continue;   // o par estéreo vira um canal só
      canais.push({ id: `${tipo}.${n}`, tipo, numero: n, nome: rotuloCanal(tipo, n) });
    }
  }
  return canais;
}

function rotuloCanal(tipo, n) {
  const nome = mesa.nomeDoCanal(tipo, n);
  return mesa.parEstereo(tipo, n) ? nome + ' (st)' : nome;
}

// Sem escolha salva: mostra os canais que o técnico batizou na mesa.
// Se nenhum tiver nome, mostra as 24 entradas.
function canaisAutomaticos() {
  const todos = listarCanais();
  const comNome = todos.filter((c) => mesa.temNomePersonalizado(c.tipo, c.numero));
  return (comNome.length ? comNome : todos.filter((c) => c.tipo === 'i')).map((c) => c.id);
}

function abrirConfig() {
  const cap = mesa.capacidades;

  // Lista de AUX
  const select = $('cfg-aux');
  select.innerHTML = '';
  for (let a = 1; a <= cap.a; a++) {
    if (mesa.auxEhMatrix(a) || mesa.ehLadoDireitoDeUmPar('a', a)) continue;
    const opcao = document.createElement('option');
    opcao.value = a;
    const par = mesa.parEstereo('a', a);
    opcao.textContent = `AUX ${a}${par ? '+' + par : ''} — ${mesa.nomeDoCanal('a', a)}`;
    select.appendChild(opcao);
  }
  if (config.aux) select.value = config.aux;

  // Canais (caixinhas)
  const marcados = new Set(config.canais || canaisAutomaticos());
  const grade = $('cfg-canais');
  grade.innerHTML = '';
  for (const canal of listarCanais()) {
    const label = document.createElement('label');
    const caixa = document.createElement('input');
    caixa.type = 'checkbox';
    caixa.value = canal.id;
    caixa.checked = marcados.has(canal.id);
    label.append(caixa, document.createTextNode(canal.nome));
    grade.appendChild(label);
  }

  $('cfg-nome').value = config.nome;
  $('cfg-master').checked = config.permitirMaster;
  $('cfg-ministerio').textContent = 'Ministério vinculado: ' + config.ministerioId;
  mostrarTela('tela-config');
}

$('cfg-marcar-todos').onclick = () => {
  document.querySelectorAll('#cfg-canais input').forEach((c) => { c.checked = true; });
};

$('cfg-salvar').onclick = () => {
  config.nome = $('cfg-nome').value.trim();
  config.aux = Number($('cfg-aux').value);
  config.permitirMaster = $('cfg-master').checked;
  config.canais = [...document.querySelectorAll('#cfg-canais input:checked')].map((c) => c.value);
  salvarConfig();
  abrirMix();
};

$('cfg-desvincular').onclick = () => {
  if (!confirm('Desvincular este aparelho do ministério? Vai ser preciso digitar o código e o PIN de novo.')) return;
  config.ministerioId = null;
  config.pinHash = null;
  config.aux = null;
  salvarConfig();
  if (mesa) mesa.desconectar();
  mesa = null;
  mostrarTela('tela-conectar');
};

$('cfg-cancelar').onclick = () => {
  if (config.aux) abrirMix();
  else mostrarTela('tela-conectar');
};

/* =====================================================================
   TELA 3 — O RETORNO
   ===================================================================== */

function abrirMix() {
  // A TRAVA: a partir daqui, esta conexão só consegue mexer neste AUX.
  mesa.travarNoAux(config.aux);
  montarMix();
  atualizarStatus(mesa.status);
  mostrarTela('tela-mix');
  manterTelaLigada();
}

function montarMix() {
  faixasPorChave = {};
  const aux = config.aux;
  const par = mesa.parEstereo('a', aux);

  $('mix-titulo').textContent = config.nome ? `Retorno de ${config.nome}` : 'Meu retorno';
  $('mix-sub').textContent = `AUX ${aux}${par ? '+' + par : ''} — ${mesa.nomeDoCanal('a', aux)}`;

  // Volume geral do retorno
  const master = $('mix-master');
  master.innerHTML = '';
  master.className = 'faixa master';
  if (config.permitirMaster) {
    criarFaixa(master, 'GERAL DO RETORNO',
      mesa.chavesDoMasterAux(aux, 'mix'), mesa.chavesDoMasterAux(aux, 'mute'));
  } else {
    master.classList.add('escondido');
  }

  // Um por canal
  const lista = $('mix-canais');
  lista.innerHTML = '';
  const ids = config.canais || canaisAutomaticos();
  for (const id of ids) {
    const [tipo, numeroTexto] = id.split('.');
    const numero = Number(numeroTexto);
    if (mesa.ehLadoDireitoDeUmPar(tipo, numero)) continue;
    const div = document.createElement('div');
    div.className = 'faixa';
    lista.appendChild(div);
    criarFaixa(div, rotuloCanal(tipo, numero),
      mesa.chavesDoEnvio(tipo, numero, aux, 'value'),
      mesa.chavesDoEnvio(tipo, numero, aux, 'mute'));
  }
  if (!ids.length) lista.innerHTML = '<p class="dica">Nenhum canal liberado. Peça ao técnico para configurar.</p>';
}

// Cria uma faixa (nome + dB + slider + botão M) e liga ela à mesa.
//  chavesValor: chaves que mudam quando arrasta (1ª é a usada para ler)
//  chavesMute:  chaves que mudam quando aperta M
function criarFaixa(div, titulo, chavesValor, chavesMute) {
  div.innerHTML = '';
  const nome = document.createElement('span'); nome.className = 'nome'; nome.textContent = titulo;
  const db = document.createElement('span'); db.className = 'db';
  const slider = document.createElement('input');
  slider.type = 'range'; slider.min = 0; slider.max = 1; slider.step = 0.001;
  const mute = document.createElement('button'); mute.className = 'mute'; mute.textContent = 'M';
  div.append(nome, db, slider, mute);

  let arrastando = false;
  let timerSoltar = null;

  const mostrarValor = (v) => { slider.value = v; db.textContent = textoDb(v); };
  const mostrarMute = (m) => div.classList.toggle('mutado', !!m);

  mostrarValor(mesa.estado[chavesValor[0]] ?? 0);
  mostrarMute(mesa.estado[chavesMute[0]]);

  // Envia no máximo a cada 40 ms enquanto arrasta (não afoga o Wi-Fi da mesa).
  let pendente = null, agendado = false;
  const enviarSuave = (v) => {
    pendente = v;
    if (agendado) return;
    agendado = true;
    setTimeout(() => {
      agendado = false;
      for (const chave of chavesValor) mesa.enviar(chave, pendente);
    }, 40);
  };

  const comecou = () => { arrastando = true; clearTimeout(timerSoltar); };
  const soltou = () => { clearTimeout(timerSoltar); timerSoltar = setTimeout(() => { arrastando = false; }, 300); };
  slider.addEventListener('pointerdown', comecou);
  slider.addEventListener('touchstart', comecou, { passive: true });
  slider.addEventListener('pointerup', soltou);
  slider.addEventListener('touchend', soltou);
  slider.addEventListener('change', soltou);

  slider.addEventListener('input', () => {
    const v = Math.round(Number(slider.value) * 1000) / 1000;
    db.textContent = textoDb(v);
    enviarSuave(v);
  });

  mute.onclick = () => {
    const novo = div.classList.contains('mutado') ? 0 : 1;
    for (const chave of chavesMute) mesa.enviar(chave, novo);
    mostrarMute(novo);
  };

  // Quando a MESA avisar que mudou (ex.: o técnico mexeu), atualiza a tela.
  faixasPorChave[chavesValor[0]] = (v) => { if (!arrastando) mostrarValor(v); };
  faixasPorChave[chavesMute[0]] = (m) => mostrarMute(m);
}

/* ---------- Mudanças vindas da mesa ---------- */

let timerReconstruir = null;
function aoMudarNaMesa(chave, valor) {
  if (chave === '__status') return atualizarStatus(valor);
  const atualizar = faixasPorChave[chave];
  if (atualizar) atualizar(valor);
  // Técnico renomeou um canal ou ligou/desligou estéreo? Redesenha a tela.
  if ((chave.endsWith('.name') || chave.endsWith('.stereoIndex')) && $('tela-mix').classList.contains('ativa')) {
    clearTimeout(timerReconstruir);
    timerReconstruir = setTimeout(montarMix, 500);
  }
}

function atualizarStatus(status) {
  $('status-bolinha').className = 'bolinha ' + status;
  $('aviso-reconectando').classList.toggle('escondido', status !== 'reconectando');
}

/* ---------- Botões do rodapé ---------- */

$('btn-trocar-mesa').onclick = () => {
  if (mesa) mesa.desconectar();
  mesa = null;
  mostrarTela('tela-conectar');
};

$('btn-tecnico').onclick = () => pedirPin().then((ok) => { if (ok) abrirConfig(); });

/* ---------- PIN (criado pelo líder no gerenciador) ---------- */

// Pega o resumo do PIN: tenta a internet (pega PIN novo, se o líder trocou);
// sem internet, usa a cópia guardada no aparelho.
async function obterPinHash(ministerioId) {
  try {
    const r = await buscarPinDoMinisterio(ministerioId);
    if (r.naoEncontrado) return { erro: 'Código do ministério não encontrado.' };
    if (!r.pinHash) return { erro: 'O líder ainda não criou o PIN. No gerenciador: Configuração → App Meu Retorno.' };
    return { pinHash: r.pinHash, online: true };
  } catch (e) {
    if (ministerioId === config.ministerioId && config.pinHash) return { pinHash: config.pinHash, online: false };
    return { erro: 'Sem internet. Na primeira vez o app precisa de internet (use os dados móveis) para buscar o PIN.' };
  }
}

function pedirPin() {
  return new Promise((resolve) => {
    const jaVinculado = !!config.ministerioId;
    $('pin-bloco-ministerio').classList.toggle('escondido', jaVinculado);
    $('pin-ministerio').value = '';
    $('pin-digitado').value = '';
    $('pin-erro').textContent = '';
    $('pin-dica').textContent = jaVinculado ? 'Ministério: ' + config.ministerioId : 'Peça o código e o PIN ao líder do ministério.';
    $('modal-pin').classList.remove('escondido');
    (jaVinculado ? $('pin-digitado') : $('pin-ministerio')).focus();

    const fechar = (resultado) => { $('modal-pin').classList.add('escondido'); resolve(resultado); };

    $('pin-ok').onclick = async () => {
      const ministerioId = jaVinculado ? config.ministerioId : extrairCodigoMinisterio($('pin-ministerio').value);
      const pin = $('pin-digitado').value.trim();
      if (!ministerioId || !pin) { $('pin-erro').textContent = 'Preencha o código do ministério e o PIN.'; return; }

      $('pin-ok').disabled = true;
      $('pin-erro').textContent = 'Verificando…';
      const r = await obterPinHash(ministerioId);
      $('pin-ok').disabled = false;
      if (r.erro) { $('pin-erro').textContent = r.erro; return; }

      if ((await hashDoPin(ministerioId, pin)) !== r.pinHash) {
        $('pin-erro').textContent = 'PIN incorreto';
        return;
      }
      config.ministerioId = ministerioId;
      config.pinHash = r.pinHash;     // guarda para funcionar sem internet
      salvarConfig();
      fechar(true);
    };
    $('pin-cancelar').onclick = () => fechar(false);
  });
}

// Ao abrir o app, atualiza em silêncio a cópia do PIN (se o líder trocou).
async function atualizarPinEmSegundoPlano() {
  if (!config.ministerioId) return;
  try {
    const r = await buscarPinDoMinisterio(config.ministerioId);
    if (r.pinHash && r.pinHash !== config.pinHash) { config.pinHash = r.pinHash; salvarConfig(); }
  } catch (e) { /* sem internet: segue com a cópia */ }
}

/* ---------- Não deixar a tela apagar durante o culto ---------- */

let travaTela = null;
async function manterTelaLigada() {
  try { if ('wakeLock' in navigator) travaTela = await navigator.wakeLock.request('screen'); } catch (e) {}
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && $('tela-mix').classList.contains('ativa')) manterTelaLigada();
});

/* ---------- Ao abrir o app ---------- */

(function iniciar() {
  if (config.ultimoIp) $('ip-manual').value = config.ultimoIp;
  // Já configurado antes? Tenta reconectar sozinho na última mesa.
  if (config.ultimoIp && config.aux) conectarEm(config.ultimoIp);
  atualizarPinEmSegundoPlano();
})();
