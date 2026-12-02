/* =====================================================================
   app.js — a parte da TELA (login, botões, sliders, navegação)
   ---------------------------------------------------------------------
   Usa:  MesaUi (mesa.js), procurarMesas (descoberta.js) e Conta (ministerio.js)

   Quem configura o que cada músico pode mexer é o responsável pela mesa,
   no GERENCIADOR (Configuração → Retorno). O músico só entra com o e-mail
   dele e o app mostra o retorno (AUX) e os canais que foram liberados.

   Guardado no aparelho:
     meuRetorno.config -> { ultimoIp }  (IP da última mesa que funcionou)
     + sessão e perfil (ver ministerio.js)
   ===================================================================== */

const CHAVE_CONFIG = 'meuRetorno.config';
let config = carregarConfig();
let mesa = null;                 // conexão atual (MesaUi)
let faixasPorChave = {};         // "i.0.aux.2.value" -> funções para atualizar a tela
let buscaCancelada = false;
let perfil = Conta.perfil;       // { ministerioId, musico, tecnico, musicos }
let retornoAtual = null;         // { nome, aux, canais, master } que está na tela
let modoTeste = false;           // técnico testando o retorno de outro músico

/* ---------- Atalhos ---------- */
const $ = (id) => document.getElementById(id);

function mostrarTela(id) {
  document.querySelectorAll('.tela').forEach((t) => t.classList.remove('ativa'));
  $(id).classList.add('ativa');
  window.scrollTo(0, 0);
}

function carregarConfig() {
  try { return Object.assign({ ultimoIp: null }, JSON.parse(localStorage.getItem(CHAVE_CONFIG) || '{}')); }
  catch (e) { return { ultimoIp: null }; }
}
function salvarConfig() { try { localStorage.setItem(CHAVE_CONFIG, JSON.stringify({ ultimoIp: config.ultimoIp })); } catch (e) {} }

/* =====================================================================
   TELA 0 — ENTRAR
   ===================================================================== */

let modoCriar = false;
function msgLogin(t, ok) { $('login-msg').textContent = t || ''; $('login-msg').style.color = ok ? 'var(--destaque)' : ''; }

function alternarCriar(criar) {
  modoCriar = criar;
  $('login-titulo').textContent = criar ? 'Primeiro acesso' : 'Entrar';
  $('login-explica').textContent = criar
    ? 'Use o e-mail que o responsável pela mesa cadastrou para você e crie a sua senha.'
    : 'Use o e-mail que o responsável pela mesa cadastrou para você.';
  $('login-bloco-senha2').classList.toggle('escondido', !criar);
  $('login-ok').textContent = criar ? 'Criar minha senha' : 'Entrar';
  $('login-alternar').textContent = criar ? 'Já tenho senha: entrar' : 'Primeiro acesso: criar senha';
  $('login-esqueci').classList.toggle('escondido', criar);
  $('login-senha').setAttribute('autocomplete', criar ? 'new-password' : 'current-password');
  msgLogin('');
}
$('login-alternar').onclick = () => alternarCriar(!modoCriar);

$('login-ok').onclick = async () => {
  const email = $('login-email').value.trim().toLowerCase();
  const senha = $('login-senha').value;
  if (!email || !senha) return msgLogin('Preencha o e-mail e a senha.');
  if (modoCriar) {
    if (senha.length < 6) return msgLogin('A senha precisa ter pelo menos 6 caracteres.');
    if (senha !== $('login-senha2').value) return msgLogin('As duas senhas não são iguais.');
  }
  $('login-ok').disabled = true; msgLogin(modoCriar ? 'Criando…' : 'Entrando…', true);
  try {
    if (modoCriar) {
      await Conta.criar(email, senha);
      alternarCriar(false);
      $('login-email').value = email;
      msgLogin('Senha criada! Enviamos um link para ' + email + ' (veja também o spam). Toque no link para confirmar o e-mail e depois entre aqui.', true);
      return;
    }
    const r = await Conta.entrar(email, senha);
    if (r.naoVerificado) {
      msgLogin('Falta confirmar o seu e-mail: enviamos um link para ' + email + ' (veja também o spam). Depois de tocar no link, entre de novo.', true);
      return;
    }
    $('login-senha').value = '';
    await carregarPerfil(true);
  } catch (e) {
    msgLogin(e instanceof SemInternet ? 'Sem internet. Para entrar na primeira vez, use o Wi-Fi da igreja ou os dados móveis.' : e.message);
  } finally { $('login-ok').disabled = false; }
};

$('login-esqueci').onclick = async () => {
  const email = $('login-email').value.trim().toLowerCase();
  if (!email) return msgLogin('Digite o seu e-mail acima e toque de novo em "Esqueci a senha".');
  try { await Conta.esqueci(email); msgLogin('Se este e-mail estiver cadastrado, você vai receber um link para criar uma nova senha (veja também o spam).', true); }
  catch (e) { msgLogin(e instanceof SemInternet ? 'Sem internet.' : e.message); }
};

$('btn-sair').onclick = () => {
  if (!confirm('Sair desta conta neste celular?')) return;
  if (mesa) mesa.desconectar();
  mesa = null; perfil = null; Conta.sair();
  alternarCriar(false);
  mostrarTela('tela-login');
};

// Busca o perfil (o que esta conta pode mexer). Sem internet, usa o guardado.
async function carregarPerfil(irParaConectar) {
  try {
    const r = await Conta.atualizarPerfil();
    perfil = r.perfil;
    $('perfil-aviso').textContent = r.online ? '' : 'Sem internet: usando a última configuração baixada.';
  } catch (e) {
    if (e.status === 401) { Conta.sair(); perfil = null; mostrarTela('tela-login'); msgLogin(e.message); return false; }
    if (irParaConectar) { msgLogin(e.message); mostrarTela('tela-login'); return false; }
    $('perfil-aviso').textContent = e.message;
    return false;
  }
  mostrarQuem();
  if (irParaConectar) mostrarTela('tela-conectar');
  // Se a tela do retorno está aberta e o responsável mudou algo, redesenha.
  if (mesa && $('tela-mix').classList.contains('ativa') && !modoTeste && perfil.musico) abrirMix(perfil.musico);
  return true;
}

function mostrarQuem() {
  const s = Conta.sessao;
  const partes = [];
  if (perfil && perfil.musico && perfil.musico.nome) partes.push(perfil.musico.nome);
  else if (s && s.email) partes.push(s.email);
  if (perfil && perfil.tecnico) partes.push('técnico');
  $('conectar-quem').textContent = partes.join(' · ') || 'Controle do seu fone/monitor na Ui24R';
  $('btn-tecnico').classList.toggle('escondido', !(perfil && perfil.tecnico));
}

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
  irParaInicio();
}

// Depois de conectar: músico vai direto para o retorno dele; técnico sem retorno vai para a área do técnico.
function irParaInicio() {
  modoTeste = false;
  if (perfil && perfil.musico && perfil.musico.aux) return abrirMix(perfil.musico);
  if (perfil && perfil.tecnico) return abrirTecnico();
  $('erro-conexao').textContent = 'Conectado, mas o seu retorno ainda não foi configurado. Peça ao responsável pela mesa para escolher o seu AUX no gerenciador.';
}

/* =====================================================================
   TELA 2 — ÁREA DO TÉCNICO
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

function listarAuxes() {
  const lista = [];
  for (let a = 1; a <= mesa.capacidades.a; a++) {
    if (mesa.auxEhMatrix(a) || mesa.ehLadoDireitoDeUmPar('a', a)) continue;
    lista.push({ n: a, nome: mesa.nomeDoCanal('a', a), par: mesa.parEstereo('a', a) || 0 });
  }
  return lista;
}

function rotuloCanal(tipo, n) {
  const nome = mesa.nomeDoCanal(tipo, n);
  return mesa.parEstereo(tipo, n) ? nome + ' (st)' : nome;
}

function abrirTecnico() {
  if (!mesa) return mostrarTela('tela-conectar');
  modoTeste = false;
  $('tec-sub').textContent = 'Mesa ' + (mesa.modelo || '').toUpperCase() + ' em ' + mesa.endereco;
  $('tec-msg').textContent = '';
  $('tec-meu').classList.toggle('escondido', !(perfil && perfil.musico && perfil.musico.aux));
  preencherMusicos();
  mostrarTela('tela-tecnico');
}

function preencherMusicos() {
  const lista = (perfil && perfil.musicos) || [];
  const sel = $('tec-musico');
  sel.innerHTML = '';
  lista.forEach((m, i) => {
    const o = document.createElement('option');
    o.value = i;
    o.textContent = (m.nome || m.email) + (m.aux ? ' — AUX ' + m.aux : ' — sem AUX');
    sel.appendChild(o);
  });
  $('tec-vazio').classList.toggle('escondido', lista.length > 0);
  sel.classList.toggle('escondido', !lista.length);
  $('tec-abrir').classList.toggle('escondido', !lista.length);
}

$('tec-enviar').onclick = async () => {
  if (!mesa) return;
  $('tec-enviar').disabled = true;
  $('tec-msg').textContent = 'Enviando…';
  try {
    const canais = listarCanais().map((c) => ({ id: c.id, nome: c.nome }));
    const auxes = listarAuxes();
    const dados = { modelo: mesa.modelo, canais, auxes };
    try {
      await Conta.enviarCanais(dados);
      guardarPendente(null);
      $('tec-msg').textContent = `Pronto! ${canais.length} canais e ${auxes.length} retornos enviados. Agora, no gerenciador (Configuração → Retorno), escolha o que cada músico pode mexer.`;
    } catch (e) {
      if (!(e instanceof SemInternet)) throw e;
      guardarPendente(dados);
      $('tec-msg').textContent = `Li ${canais.length} canais e ${auxes.length} retornos da mesa, mas o celular está sem internet (o Wi-Fi da mesa não tem). Guardei: envio sozinho assim que houver internet — por exemplo, ao sair do Wi-Fi da mesa.`;
    }
  } catch (e) {
    $('tec-msg').textContent = e.message;
  } finally { $('tec-enviar').disabled = false; }
};

$('tec-atualizar').onclick = async () => {
  $('tec-msg').textContent = 'Atualizando…';
  const ok = await carregarPerfil(false);
  const semNet = $('perfil-aviso').textContent;
  $('tec-msg').textContent = !ok ? (semNet || 'Não consegui atualizar.')
    : semNet ? 'Sem internet: mostrando a última lista baixada. O Wi-Fi da mesa não tem internet — para atualizar, saia dele um instante (ou deixe os dados móveis assumirem) e toque de novo.'
    : 'Lista atualizada.';
  preencherMusicos();
};

$('tec-abrir').onclick = () => {
  const m = ((perfil && perfil.musicos) || [])[Number($('tec-musico').value)];
  if (!m) return;
  if (!m.aux) { $('tec-msg').textContent = 'Este músico ainda não tem AUX escolhido no gerenciador.'; return; }
  modoTeste = true;
  abrirMix(m);
};
$('tec-meu').onclick = () => { if (perfil && perfil.musico) { modoTeste = false; abrirMix(perfil.musico); } };
$('tec-trocar').onclick = () => { if (mesa) mesa.desconectar(); mesa = null; mostrarTela('tela-conectar'); };

/* =====================================================================
   TELA 3 — O RETORNO
   ===================================================================== */

function abrirMix(retorno) {
  if (!mesa) return mostrarTela('tela-conectar');
  retornoAtual = retorno;
  // A TRAVA: a partir daqui, esta conexão só consegue mexer neste AUX.
  mesa.travarNoAux(Number(retorno.aux));
  montarMix();
  atualizarStatus(mesa.status);
  $('aviso-teste').classList.toggle('escondido', !modoTeste);
  if (modoTeste) $('aviso-teste').textContent = 'Modo teste do técnico: você está vendo o retorno de ' + (retorno.nome || retorno.email);
  mostrarTela('tela-mix');
  manterTelaLigada();
  girar(preferenciaGiro());
}

/* ---------- Girar a tela (opcional; por padrão segue o celular) ---------- */
// Usa o plugin nativo de orientação; se não existir (ex.: no navegador), só ignora.
function pluginOrientacao() {
  try {
    const C = window.Capacitor;
    if (!C || !C.isNativePlatform || !C.isNativePlatform()) return null;
    return (C.Plugins && C.Plugins.ScreenOrientation) || (C.registerPlugin ? C.registerPlugin('ScreenOrientation') : null);
  } catch (e) { return null; }
}
function preferenciaGiro() {
  try { return localStorage.getItem('meuRetorno.giro') || null; } catch (e) { return null; }
}
async function girar(modo) {
  const p = pluginOrientacao();
  try {
    if (p) { if (modo) await p.lock({ orientation: modo }); else await p.unlock(); }
    else if (modo && screen.orientation && screen.orientation.lock) await screen.orientation.lock(modo);
  } catch (e) {}
}
$('btn-girar').onclick = () => {
  // Alterna entre "deitada" e "livre" (segue o celular).
  const novo = preferenciaGiro() === 'landscape' ? null : 'landscape';
  try { if (novo) localStorage.setItem('meuRetorno.giro', novo); else localStorage.removeItem('meuRetorno.giro'); } catch (e) {}
  girar(novo);
};
// Saiu da tela do retorno? Volta a deixar o celular girar livremente.
const _mostrarTelaOriginal = mostrarTela;
mostrarTela = function (id) {
  if (id !== 'tela-mix' && $('tela-mix').classList.contains('ativa')) girar(null);
  _mostrarTelaOriginal(id);
};

function montarMix() {
  faixasPorChave = {};
  const r = retornoAtual;
  const aux = Number(r.aux);
  const par = mesa.parEstereo('a', aux);

  $('mix-titulo').textContent = r.nome ? `Retorno de ${r.nome}` : 'Meu retorno';
  $('mix-sub').textContent = `AUX ${aux}${par ? '+' + par : ''} — ${mesa.nomeDoCanal('a', aux)}`;

  // Volume geral do retorno
  const master = $('mix-master');
  master.innerHTML = '';
  master.className = 'mesa-master';
  if (r.master !== false) {
    const div = document.createElement('div');
    div.className = 'faixa master';
    master.appendChild(div);
    criarFaixa(div, 'GERAL',
      mesa.chavesDoMasterAux(aux, 'mix'), mesa.chavesDoMasterAux(aux, 'mute'));
  } else {
    master.classList.add('escondido');
  }

  // Só os canais liberados pelo responsável pela mesa
  const lista = $('mix-canais');
  lista.innerHTML = '';
  const ids = Array.isArray(r.canais) ? r.canais : [];
  let mostrados = 0;
  for (const id of ids) {
    const [tipo, numeroTexto] = String(id).split('.');
    const numero = Number(numeroTexto);
    if (!mesa.capacidades[tipo] || numero < 1 || numero > mesa.capacidades[tipo]) continue;
    if (mesa.ehLadoDireitoDeUmPar(tipo, numero)) continue;
    const div = document.createElement('div');
    div.className = 'faixa';
    lista.appendChild(div);
    criarFaixa(div, rotuloCanal(tipo, numero),
      mesa.chavesDoEnvio(tipo, numero, aux, 'value'),
      mesa.chavesDoEnvio(tipo, numero, aux, 'mute'));
    mostrados++;
  }
  if (!mostrados) lista.innerHTML = '<p class="dica">Nenhum canal liberado. Peça ao responsável pela mesa para escolher os seus canais no gerenciador.</p>';
}

// Converte dB → posição do fader (0..1), procurando pela curva da própria mesa.
function dbParaFader(db) {
  let a = 0, b = 1;
  for (let k = 0; k < 30; k++) { const m = (a + b) / 2; if (faderParaDb(m) < db) a = m; else b = m; }
  return (a + b) / 2;
}
const MARCAS_DB = [10, 0, -10, -30];

// Cria uma faixa no estilo da Ui24R, deitada (nome, MUTE, fader horizontal, dB) e liga à mesa.
//  chavesValor: chaves que mudam quando arrasta (1ª é a usada para ler)
//  chavesMute:  chaves que mudam quando aperta M
//
// O fader SÓ se mexe quando você pega a "capa" (o botão do fader) e arrasta — e ele anda
// junto com o dedo, sem pular. Encostar na trilha ou arrastar para cima/baixo não muda nada:
// assim dá para rolar a lista de canais sem mexer em volume sem querer.
function criarFaixa(div, titulo, chavesValor, chavesMute) {
  div.innerHTML = '';
  const db = document.createElement('div'); db.className = 'db';
  const mute = document.createElement('button'); mute.className = 'mute'; mute.textContent = 'MUTE';
  const fader = document.createElement('div'); fader.className = 'fader';
  const escala = document.createElement('div'); escala.className = 'escala';
  const trilho = document.createElement('div'); trilho.className = 'trilho';
  const capa = document.createElement('div'); capa.className = 'capa';
  capa.innerHTML = '<i></i><i></i><i></i>';
  const nome = document.createElement('div'); nome.className = 'nome'; nome.textContent = titulo;
  fader.append(escala, trilho, capa);
  div.append(nome, mute, fader, db);

  let valor = 0, arrastando = false;
  const LARG_CAPA = 30;
  const curso = () => Math.max(1, fader.clientWidth - LARG_CAPA);
  const posicionar = () => { capa.style.transform = `translateX(${valor * curso()}px)`; };
  const desenharEscala = () => {
    escala.innerHTML = '';
    for (const d of MARCAS_DB) {
      const x = LARG_CAPA / 2 + dbParaFader(d) * curso();
      const m = document.createElement('span');
      m.style.left = x + 'px';
      m.textContent = d > 0 ? '+' + d : String(d);
      if (d === 0) m.className = 'zero';
      escala.appendChild(m);
    }
  };
  const mostrarValor = (v) => { valor = Math.min(1, Math.max(0, Number(v) || 0)); db.textContent = textoDb(valor); posicionar(); };
  const mostrarMute = (m) => div.classList.toggle('mutado', !!m);

  mostrarValor(mesa.estado[chavesValor[0]] ?? 0);
  mostrarMute(mesa.estado[chavesMute[0]]);
  // A altura só é conhecida depois de desenhar a tela (e muda ao girar o celular).
  const redesenhar = () => { posicionar(); desenharEscala(); };
  requestAnimationFrame(redesenhar);
  if (window.ResizeObserver) new ResizeObserver(redesenhar).observe(fader);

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

  let yInicio = 0, vInicio = 0, idToque = null, timerSoltar = null;
  capa.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    idToque = e.pointerId;
    try { capa.setPointerCapture(e.pointerId); } catch (x) {}
    yInicio = e.clientX; vInicio = valor;
    arrastando = true; clearTimeout(timerSoltar);
    div.classList.add('mexendo');
  });
  capa.addEventListener('pointermove', (e) => {
    if (!arrastando || e.pointerId !== idToque) return;
    const v = Math.round(Math.min(1, Math.max(0, vInicio + (e.clientX - yInicio) / curso())) * 1000) / 1000;
    if (v === valor) return;
    valor = v; db.textContent = textoDb(v); posicionar();
    enviarSuave(v);
  });
  const soltar = (e) => {
    if (e.pointerId !== idToque) return;
    idToque = null;
    div.classList.remove('mexendo');
    clearTimeout(timerSoltar);
    timerSoltar = setTimeout(() => { arrastando = false; }, 300);
  };
  capa.addEventListener('pointerup', soltar);
  capa.addEventListener('pointercancel', soltar);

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

$('btn-tecnico').onclick = () => abrirTecnico();

/* ---------- Não deixar a tela apagar durante o culto ---------- */

let travaTela = null;
async function manterTelaLigada() {
  try { if ('wakeLock' in navigator) travaTela = await navigator.wakeLock.request('screen'); } catch (e) {}
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if ($('tela-mix').classList.contains('ativa')) manterTelaLigada();
  if (Conta.logado()) carregarPerfil(false);   // pega mudanças feitas no gerenciador (se tiver internet)
});

/* ---------- Envio pendente dos canais (quando não havia internet) ---------- */
const CHAVE_PENDENTE = 'meuRetorno.canaisPendentes';
function guardarPendente(d) {
  try { if (d) localStorage.setItem(CHAVE_PENDENTE, JSON.stringify(d)); else localStorage.removeItem(CHAVE_PENDENTE); } catch (e) {}
}
let enviandoPendente = false;
async function tentarEnviarPendente() {
  let d = null; try { d = JSON.parse(localStorage.getItem(CHAVE_PENDENTE) || 'null'); } catch (e) {}
  if (!d || enviandoPendente || !Conta.logado()) return;
  enviandoPendente = true;
  try {
    await Conta.enviarCanais(d);
    guardarPendente(null);
    if ($('tela-tecnico').classList.contains('ativa')) $('tec-msg').textContent = `Pronto! Os ${d.canais.length} canais e ${d.auxes.length} retornos guardados foram enviados ao gerenciador.`;
  } catch (e) {
    if (!(e instanceof SemInternet)) guardarPendente(null);
  } finally { enviandoPendente = false; }
}
setInterval(tentarEnviarPendente, 20000);
window.addEventListener('online', tentarEnviarPendente);
document.addEventListener('visibilitychange', () => { if (!document.hidden) tentarEnviarPendente(); });

/* ---------- Ao abrir o app ---------- */

(function iniciar() {
  if (config.ultimoIp) $('ip-manual').value = config.ultimoIp;
  if (!Conta.logado()) { mostrarTela('tela-login'); return; }
  mostrarQuem();
  mostrarTela('tela-conectar');
  // Atualiza o perfil em segundo plano (sem internet, segue com o guardado).
  tentarEnviarPendente();
  carregarPerfil(false).then(() => {
    // Já tem mesa salva? Tenta reconectar sozinho.
    if (config.ultimoIp && perfil && (perfil.musico || perfil.tecnico)) conectarEm(config.ultimoIp);
  });
})();
