/* =====================================================================
   app.js — a parte da TELA (login, botões, sliders, navegação)
   ---------------------------------------------------------------------
   Usa:  MesaUi (mesa.js), procurarMesas (descoberta.js) e Conta (ministerio.js)

   Quem configura o que cada músico pode mexer é o responsável pela mesa,
   no GERENCIADOR (Configuração → Retorno). O músico só entra com o e-mail
   dele e o app mostra o retorno (AUX) e os canais que foram liberados.

   Guardado no aparelho:
     meuRetorno.config -> { ultimoIp, mesas:[{ip,modelo,em}], emails:[...] }
       ultimoIp = última mesa que funcionou (o app conecta sozinho nela)
       mesas    = mesas já usadas, viram botões na tela Conectar (até 6)
       emails   = e-mails que já entraram, viram botões no login (até 4)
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
let modoDemo = false;            // demonstração: entrou com demo/demo, só a mesa de treino

/* ---------- Atalhos ---------- */
const $ = (id) => document.getElementById(id);

function mostrarTela(id) {
  document.querySelectorAll('.tela').forEach((t) => t.classList.remove('ativa'));
  $(id).classList.add('ativa');
  window.scrollTo(0, 0);
}

function carregarConfig() {
  let c;
  try { c = Object.assign({ ultimoIp: null, mesas: [], emails: [] }, JSON.parse(localStorage.getItem(CHAVE_CONFIG) || '{}')); }
  catch (e) { c = { ultimoIp: null, mesas: [], emails: [] }; }
  if (!Array.isArray(c.mesas)) c.mesas = [];
  if (!Array.isArray(c.emails)) c.emails = [];
  // Quem vinha da versão antiga só tinha o ultimoIp: vira a primeira mesa salva.
  if (c.ultimoIp && !c.mesas.some((m) => m.ip === c.ultimoIp)) c.mesas.unshift({ ip: c.ultimoIp, modelo: null, em: Date.now() });
  // E o e-mail da sessão atual vira o primeiro e-mail salvo.
  const s = Conta.sessao;
  if (s && s.email && !c.emails.includes(s.email)) c.emails.unshift(s.email);
  return c;
}
function salvarConfig() {
  try { localStorage.setItem(CHAVE_CONFIG, JSON.stringify({ ultimoIp: config.ultimoIp, mesas: config.mesas, emails: config.emails })); } catch (e) {}
}
function lembrarMesa(ip, modelo) {
  const antiga = config.mesas.find((m) => m.ip === ip);
  config.mesas = [{ ip, modelo: modelo || (antiga && antiga.modelo) || null, em: Date.now() }]
    .concat(config.mesas.filter((m) => m.ip !== ip)).slice(0, 6);
  config.ultimoIp = ip;
  salvarConfig();
}
function esquecerMesa(ip) {
  config.mesas = config.mesas.filter((m) => m.ip !== ip);
  if (config.ultimoIp === ip) config.ultimoIp = config.mesas.length ? config.mesas[0].ip : null;
  salvarConfig();
}
function lembrarEmail(email) {
  config.emails = [email].concat(config.emails.filter((e) => e !== email)).slice(0, 4);
  salvarConfig();
}
function esquecerEmail(email) { config.emails = config.emails.filter((e) => e !== email); salvarConfig(); }

// Toque = ação; segurar ~0,7 s = outra ação (ex.: apagar o salvo).
function tocarOuSegurar(el, aoTocar, aoSegurar) {
  let timer = null, segurou = false;
  const soltar = () => { clearTimeout(timer); timer = null; };
  el.addEventListener('pointerdown', () => { segurou = false; timer = setTimeout(() => { segurou = true; aoSegurar(); }, 700); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => el.addEventListener(ev, soltar));
  el.addEventListener('click', (e) => { if (segurou) { e.preventDefault(); return; } aoTocar(); });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}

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

// E-mails que já entraram neste celular viram botões: toca e só digita a senha.
function montarEmailsSalvos() {
  const caixa = $('login-salvos');
  caixa.innerHTML = '';
  config.emails.forEach((email) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip-salvo' + ($('login-email').value.trim().toLowerCase() === email ? ' ativo' : '');
    b.textContent = email;
    tocarOuSegurar(b,
      () => { $('login-email').value = email; montarEmailsSalvos(); $('login-senha').focus(); },
      () => { if (confirm('Tirar ' + email + ' dos e-mails salvos neste celular?')) { esquecerEmail(email); montarEmailsSalvos(); } });
    caixa.appendChild(b);
  });
  $('login-bloco-salvos').classList.toggle('escondido', !config.emails.length);
}
function abrirLogin() {
  // Só um e-mail salvo? Já deixa preenchido.
  if (!$('login-email').value && config.emails.length) $('login-email').value = config.emails[0];
  montarEmailsSalvos();
  mostrarTela('tela-login');
}
$('login-email').addEventListener('input', montarEmailsSalvos);

$('login-ok').onclick = async () => {
  const email = $('login-email').value.trim().toLowerCase();
  const senha = $('login-senha').value;
  if (!email || !senha) return msgLogin('Preencha o e-mail e a senha.');
  if (!modoCriar && ehDemo(email, senha)) return entrarDemo();   // sem servidor (tem que ser já no toque: libera o áudio)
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
    lembrarEmail(email);
    tentouSozinho = false;
    if (await carregarPerfil(true)) conectarSozinho();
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
  Rede.soltar();
  alternarCriar(false);
  abrirLogin();
};

// Busca o perfil (o que esta conta pode mexer). Sem internet, usa o guardado.
async function carregarPerfil(irParaConectar) {
  try {
    const r = await Conta.atualizarPerfil();
    perfil = r.perfil;
    $('perfil-aviso').textContent = r.online ? '' : 'Sem internet: usando a última configuração baixada.';
  } catch (e) {
    if (e.status === 401) { Conta.sair(); perfil = null; abrirLogin(); msgLogin(e.message); return false; }
    if (irParaConectar) { msgLogin(e.message); abrirLogin(); return false; }
    $('perfil-aviso').textContent = e.message;
    return false;
  }
  mostrarQuem();
  Ponte.acompanhar();
  if (irParaConectar) abrirConectar();
  // Se a tela do retorno está aberta e o responsável mudou algo, redesenha.
  if (mesa && !mesa.treino && $('tela-mix').classList.contains('ativa') && !modoTeste && perfil.musico) abrirMix(perfil.musico);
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

  const rede = await Rede.prender();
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
    $('erro-conexao').textContent = rede.motivo === 'sem-wifi'
      ? 'O celular não está em nenhum Wi-Fi. Ligue o Wi-Fi e entre na rede da mesa.'
      : 'Nenhuma mesa encontrada. Confira se o celular está no mesmo Wi-Fi da mesa, ou digite o IP.';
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
  botao.onclick = () => { buscaCancelada = true; conectarEm(ip, modelo); };
  li.append(texto, botao);
  $('lista-mesas').appendChild(li);
}

$('btn-conectar-manual').onclick = () => {
  const ip = $('ip-manual').value.trim();
  if (ip) conectarEm(ip);
};

/* ---------- Mesas salvas (viram botões) ---------- */

function nomeMesa(m) {
  const mod = String(m.modelo || 'ui24').toLowerCase();
  return { ui24: 'Ui24R', ui16: 'Ui16', ui12: 'Ui12' }[mod] || mod.toUpperCase();
}

function abrirConectar() {
  if (Ponte.visitante) { Ponte.escolher(); return; }   // iPhone pela ponte: volta para a lista de nomes
  if (modoDemo) return sairDemo();   // na demonstração não existe mesa de verdade
  montarMesasSalvas();
  mostrarTela('tela-conectar');
}

function montarMesasSalvas() {
  const caixa = $('mesas-salvas');
  caixa.innerHTML = '';
  config.mesas.forEach((m, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mesa-salva' + (m.ip === config.ultimoIp ? ' ultima' : '');
    b.innerHTML = '<span class="ms-txt"><b></b><small></small></span>' + icone('seta');
    b.querySelector('b').textContent = nomeMesa(m) + ' (' + m.ip + ')';
    b.querySelector('small').textContent = m.ip === config.ultimoIp ? 'Último acesso' : 'Usada antes';
    tocarOuSegurar(b,
      () => { buscaCancelada = true; conectarEm(m.ip, m.modelo); },
      () => { if (confirm('Apagar a mesa ' + m.ip + ' deste celular?')) { esquecerMesa(m.ip); montarMesasSalvas(); } });
    caixa.appendChild(b);
  });
  $('cartao-salvas').classList.toggle('escondido', !config.mesas.length);
  $('ip-manual').value = '';
}

/* ---------- Conectar ---------- */

let tentativa = 0;   // cada conexão nova invalida a anterior (ex.: tocou em Cancelar)

function mostrarConectando(ip) {
  $('auto-texto').textContent = 'Conectando em ' + ip + '…';
  $('auto-conexao').classList.toggle('escondido', !ip);
  document.querySelectorAll('.mesa-salva').forEach((b) => { b.disabled = !!ip; });
}

async function conectarEm(ip, modelo) {
  if (modoDemo) return false;
  const minha = ++tentativa;
  $('erro-conexao').textContent = '';
  mostrarConectando(ip);
  if (mesa) mesa.desconectar();
  // Usa o Wi-Fi da mesa mesmo com os dados móveis ligados (o Wi-Fi da mesa não tem internet).
  const rede = await Rede.prender();
  if (minha !== tentativa) return;
  const nova = new MesaUi(ip);
  mesa = nova;
  nova.aoMudar(aoMudarNaMesa);
  try {
    await nova.conectar();
  } catch (e) {
    if (minha !== tentativa) return;          // foi cancelada ou trocada
    mostrarConectando(null);
    $('erro-conexao').textContent = rede.motivo === 'sem-wifi'
      ? 'O celular não está em nenhum Wi-Fi. Ligue o Wi-Fi, entre na rede da mesa e tente de novo.'
      : 'Não consegui conectar em ' + ip + '. (' + e.message + ')' + (Rede.nativo ? '' : ' Se os dados móveis estiverem ligados, desligue e tente de novo.');
    mesa = null;
    return false;
  }
  if (minha !== tentativa) { nova.desconectar(); return; }
  mostrarConectando(null);
  lembrarMesa(ip, nova.modelo || modelo);
  irParaInicio();
  return true;
}

$('btn-cancelar-auto').onclick = () => {
  tentativa++;
  if (mesa) mesa.desconectar();
  mesa = null;
  mostrarConectando(null);
  $('erro-conexao').textContent = 'Conexão cancelada. Toque numa mesa salva ou procure de novo.';
};

// Abre o app (ou acabou de entrar): vai sozinho para a última mesa que funcionou.
// Se ela não responder, ficam os botões das mesas salvas e a busca.
let tentouSozinho = false;   // só uma vez por abertura do app (ou por login)
async function conectarSozinho() {
  if (tentouSozinho || mesa) return;
  if (!config.ultimoIp || !perfil || !(perfil.musico || perfil.tecnico)) return;
  tentouSozinho = true;
  const ok = await conectarEm(config.ultimoIp);
  if (ok === false) $('erro-conexao').textContent += ' Toque em outra mesa salva, procure na rede ou tente de novo.';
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
  if (!mesa) return abrirConectar();
  modoTeste = false;
  $('tec-sub').textContent = 'Mesa ' + (mesa.modelo || '').toUpperCase() + ' em ' + mesa.endereco;
  $('tec-msg').textContent = '';
  $('tec-meu').classList.toggle('escondido', !(perfil && perfil.musico && perfil.musico.aux));
  preencherMusicos();
  mostrarReverbTecnico();
  Ponte.prepararTecnico();
  Ponte.acompanhar();
  mostrarTela('tela-tecnico');
}

function mostrarReverbTecnico() {
  const fx = fxReverb();
  $('tec-rv-fx').textContent = fx ? 'Efeito escolhido no gerenciador: FX ' + fx + (mesa ? ' (' + mesa.nomeDoCanal('f', fx) + ')' : '') + '.'
    : 'Nenhum efeito escolhido ainda. No gerenciador: Configuração → Retorno → Reverb dos retornos.';
  $('tec-rv-msg').textContent = '';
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
  mostrarReverbTecnico();
};

$('tec-ponte-abrir').onclick = Ponte.abrir;

$('tec-abrir').onclick = () => {
  const m = ((perfil && perfil.musicos) || [])[Number($('tec-musico').value)];
  if (!m) return;
  if (!m.aux) { $('tec-msg').textContent = 'Este músico ainda não tem AUX escolhido no gerenciador.'; return; }
  modoTeste = true;
  abrirMix(m);
};
$('tec-meu').onclick = () => { if (perfil && perfil.musico) { modoTeste = false; abrirMix(perfil.musico); } };
$('tec-trocar').onclick = () => { if (mesa) mesa.desconectar(); mesa = null; abrirConectar(); };

/* =====================================================================
   TELA 3 — O RETORNO
   ===================================================================== */

function abrirMix(retorno) {
  if (!mesa) return abrirConectar();
  retornoAtual = retorno;
  // A TRAVA: a partir daqui, esta conexão só consegue mexer neste AUX.
  mesa.travarNoAux(Number(retorno.aux));
  mesa.tecnico = modoDemo || !!(!Ponte.visitante && perfil && perfil.tecnico);
  travar(false, true);
  montarMix();
  atualizarStatus(mesa.status);
  $('aviso-teste').classList.toggle('escondido', !modoTeste);
  if (modoTeste) $('aviso-teste').textContent = 'Modo teste do técnico: você está vendo o retorno de ' + (retorno.nome || retorno.email);
  mostrarTreino();
  mostrarTela('tela-mix');
  manterTelaLigada();
  girar(preferenciaGiro());
  iniciarMedidores();
}

// No app do iPhone (os textos de ajuda mudam: "Ajustes" em vez de "Configurações do Android")
function noIphone() {
  try { const C = window.Capacitor; return !!(C && C.getPlatform && C.getPlatform() === 'ios'); } catch (e) { return false; }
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
function alternarGiro() {
  // Alterna entre "deitada" e "livre" (segue o celular).
  const novo = preferenciaGiro() === 'landscape' ? null : 'landscape';
  try { if (novo) localStorage.setItem('meuRetorno.giro', novo); else localStorage.removeItem('meuRetorno.giro'); } catch (e) {}
  girar(novo);
  return novo;
}
$('btn-girar').onclick = alternarGiro;
// Saiu da tela do retorno? Volta a deixar o celular girar livremente.
const _mostrarTelaOriginal = mostrarTela;
mostrarTela = function (id) {
  if (id !== 'tela-mix' && $('tela-mix').classList.contains('ativa')) girar(null);
  _mostrarTelaOriginal(id);
};

/* =====================================================================
   Preferências e dados guardados no aparelho
     meuRetorno.prefs                  -> { tam: 'P'|'M'|'G', medidores, entrada }
     meuRetorno.local.<min>|<quem>|<aux> -> { cores, fixos, cenas, cenaAtiva, cenaAlterada }
   ===================================================================== */
const CHAVE_PREFS = 'meuRetorno.prefs';
function lerJson(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
function gravarJson(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
// pos: faders deitados (um canal embaixo do outro) ou em pé, como na Ui24R
let prefs = Object.assign({ tam: 'M', pos: 'deitado', medidores: true, entrada: null }, lerJson(CHAVE_PREFS) || {});
function salvarPrefs() { gravarJson(CHAVE_PREFS, prefs); }

function chaveLocal() {
  const r = retornoAtual || {};
  return 'meuRetorno.local.' + ((perfil && perfil.ministerioId) || '') + '|' + (r.email || r.nome || 'eu') + '|' + r.aux;
}
let local = null;
function carregarLocal() {
  local = Object.assign({ cores: {}, fixos: [], cenas: [], cenaAtiva: null, cenaAlterada: false }, lerJson(chaveLocal()) || {});
  for (const id in local.cores) local.cores[id] = CORES_ANTIGAS[local.cores[id]] || local.cores[id];
}
function salvarLocal() { gravarJson(chaveLocal(), local); }

// Cores da Ui24R: laranja = canais, vermelho = linha, magenta = player, azul = efeitos.
const CORES = ['#c8693a', '#c43d2f', '#b01c58', '#8a3fb4', '#2f76bd', '#1f8f8a', '#2f9a35', '#b5a02c'];
const COR_PADRAO = { i: '#c8693a', l: '#c43d2f', p: '#b01c58', f: '#2f76bd' };
// Quem já tinha escolhido uma cor na versão anterior fica com a mais parecida.
const CORES_ANTIGAS = { '#29d9ec': '#1f8f8a', '#3ddc97': '#2f9a35', '#ffd166': '#b5a02c', '#ff9f43': '#c8693a', '#ff5d5d': '#c43d2f', '#b48cff': '#8a3fb4', '#ff7ac6': '#b01c58', '#e9ecf1': '#2f76bd' };

/* ---------- Atalhos de tela ---------- */
// Desenhos no começo do index.html (<symbol id="ic-...">)
function icone(nome) { return '<svg class="ic" aria-hidden="true"><use href="#ic-' + nome + '"/></svg>'; }
function mk(tag, cls, texto) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (texto != null) e.textContent = texto;
  return e;
}
let timerToast = null;
function toast(msg) {
  const t = $('mx-toast');
  t.textContent = msg; t.classList.add('vis');
  clearTimeout(timerToast); timerToast = setTimeout(() => t.classList.remove('vis'), 2200);
}

/* ---------- Painel que sobe de baixo ---------- */
let folhaAoFechar = null;
function abrirFolha(titulo, montar) {
  if (folhaAoFechar) { const f = folhaAoFechar; folhaAoFechar = null; f(); }
  $('folha-titulo').textContent = titulo;
  const corpo = $('folha-corpo');
  corpo.innerHTML = '';
  montar(corpo);
  const folha = $('folha');
  folha.classList.remove('escondido');
  requestAnimationFrame(() => folha.classList.add('aberta'));
}
function fecharFolha() {
  const folha = $('folha');
  if (folha.classList.contains('escondido')) return;
  folha.classList.remove('aberta');
  setTimeout(() => { if (!folha.classList.contains('aberta')) folha.classList.add('escondido'); }, 220);
  if (folhaAoFechar) { const f = folhaAoFechar; folhaAoFechar = null; f(); }
}
$('folha-fundo').onclick = fecharFolha;
$('folha-fechar').onclick = fecharFolha;
// Botão "voltar" do Android fecha o painel primeiro.
document.addEventListener('backbutton', (e) => { if (!$('folha').classList.contains('escondido')) { e.preventDefault(); fecharFolha(); } });

/* =====================================================================
   TELA 3 — O RETORNO
   ===================================================================== */
let faixas = [];          // faixas dos canais (na ordem da tela)
let faixaMaster = null;   // volume geral do retorno (se liberado)
let auxEstereo = false;

function montarMix() {
  faixasPorChave = {};
  faixas = [];
  faixaMaster = null;
  dimDe = null;
  carregarLocal();
  const r = retornoAtual;
  const aux = Number(r.aux);
  const par = mesa.parEstereo('a', aux);
  auxEstereo = !!par;

  $('mix-titulo').textContent = r.nome || 'Meu retorno';
  $('mix-sub').textContent = `AUX ${aux}${par ? '+' + par + ' (estéreo)' : ''} ${mesa.nomeDoCanal('a', aux)}, ${mesa.treino ? 'mesa simulada' : (mesa.modelo || '').toUpperCase() + ' ' + (Ponte.visitante ? 'pela ponte' : mesa.endereco)}`;
  const area = $('mesa-area');
  area.dataset.tam = prefs.tam;
  area.dataset.pos = prefs.pos;
  area.classList.toggle('sem-medidor', !prefs.medidores);

  // Só os canais liberados pelo responsável pela mesa (os fixados pelo músico vêm primeiro)
  const lista = $('mix-canais');
  lista.innerHTML = '';
  const validos = [];
  for (const id of (Array.isArray(r.canais) ? r.canais : [])) {
    const [tipo, numeroTexto] = String(id).split('.');
    const numero = Number(numeroTexto);
    if (!mesa.capacidades[tipo] || numero < 1 || numero > mesa.capacidades[tipo]) continue;
    if (mesa.ehLadoDireitoDeUmPar(tipo, numero)) continue;
    validos.push({ id: `${tipo}.${numero}`, tipo, numero });
  }
  const fxRv = retornoTemReverb(r) ? fxReverb() : 0;
  if (fxRv) { const i = validos.findIndex((c) => c.id === 'f.' + fxRv); if (i >= 0) validos.splice(i, 1); }
  const fixos = local.fixos.filter((id) => validos.some((c) => c.id === id));
  const ordem = [...fixos.map((id) => validos.find((c) => c.id === id)), ...validos.filter((c) => !fixos.includes(c.id))];
  for (const c of ordem) {
    const div = mk('div');
    lista.appendChild(div);
    faixas.push(criarFaixa(div, {
      id: c.id, tipo: c.tipo, numero: c.numero,
      titulo: rotuloCanal(c.tipo, c.numero),
      cor: local.cores[c.id] || COR_PADRAO[c.tipo], colorida: !!local.cores[c.id],
      fixo: fixos.includes(c.id),
      chavesValor: mesa.chavesDoEnvio(c.tipo, c.numero, aux, 'value'),
      chavesMute: mesa.chavesDoEnvio(c.tipo, c.numero, aux, 'mute'),
      chavesPan: auxEstereo ? mesa.chavesDoPan(c.tipo, c.numero, aux) : null,
    }));
  }
  if (!faixas.length && !fxRv) lista.innerHTML = '<p class="dica">Nenhum canal liberado. Peça ao responsável pela mesa para escolher os seus canais no gerenciador.</p>';
  if (fxRv) faixas.push(criarFaixaReverb(lista, fxRv, aux));

  // Volume geral do retorno (fica fixo embaixo, perto do polegar)
  const master = $('mix-master');
  master.innerHTML = '';
  master.classList.toggle('escondido', r.master === false);
  if (r.master !== false) {
    const div = mk('div');
    master.appendChild(div);
    faixaMaster = criarFaixa(div, {
      id: 'master', master: true, titulo: 'Geral',
      chavesValor: mesa.chavesDoMasterAux(aux, 'mix'), chavesMute: mesa.chavesDoMasterAux(aux, 'mute'),
    });
  }
  montarRegua();
  atualizarCena();
  Telas.montar();
}

/* ---------- Reverb do retorno ----------
   O reverb é um dos efeitos da mesa (FX 1 a 4), escolhido no gerenciador. O músico mexe só em
   QUANTO desse reverb entra no ouvido dele (o retorno do efeito dentro do AUX dele). Quanto de cada
   canal vai para o reverb é igual para todos e fica com o técnico ("Preparar reverb do retorno"). */
const PRESETS_REVERB = [['Seco', -Infinity], ['Pouco', -18], ['Médio', -10], ['Muito', -4]];
function fxReverb() { const n = Number(perfil && perfil.reverbFx) || (mesa && mesa.treino ? mesa.reverbFx : 0); return n >= 1 && n <= 4 ? n : 0; }
function retornoTemReverb(r) { return !!fxReverb() && !!r && r.reverb !== false; }
function criarFaixaReverb(lista, fx, aux) {
  const div = mk('div');
  lista.appendChild(div);
  const botoes = [];
  const marcar = (f) => {
    const d = f.mutado ? -Infinity : faderParaDb(f.valor);
    let melhor = -1;
    PRESETS_REVERB.forEach(([, alvo], i) => {
      if (alvo === -Infinity ? (d === -Infinity || d < -60) : Math.abs(d - alvo) <= 1.5) melhor = i;
    });
    botoes.forEach((b, i) => b.classList.toggle('sel', i === melhor));
  };
  const f = criarFaixa(div, {
    id: 'f.' + fx, tipo: 'f', numero: fx, reverb: true,
    titulo: 'Reverb', cor: local.cores['f.' + fx] || COR_PADRAO.f, colorida: !!local.cores['f.' + fx],
    chavesValor: mesa.chavesDoEnvio('f', fx, aux, 'value'),
    chavesMute: mesa.chavesDoEnvio('f', fx, aux, 'mute'),
    aoMostrar: marcar,
  });
  const linha = mk('div', 'rv-presets');
  for (const [rot, db] of PRESETS_REVERB) {
    const b = mk('button', 'rv-pre', rot);
    b.onclick = () => {
      if (travado) return avisarTrava();
      if (db === -Infinity) f.definir(0);
      else { if (f.mutado) f.definirMute(0); f.definir(dbParaFader(db)); }
      marcar(f); marcarAlterada();
    };
    botoes.push(b); linha.append(b);
  }
  const ajuda = mk('button', 'rv-ajuda', '?');
  ajuda.title = 'Como funciona o reverb';
  ajuda.onclick = () => abrirAjudaReverb(fx);
  linha.append(ajuda);
  div.append(linha);
  marcar(f);
  return f;
}
function abrirAjudaReverb(fx) {
  abrirFolha('Reverb no meu retorno', (c) => {
    c.append(mk('p', 'dica', 'Deixa o som do seu retorno menos "seco". O reverb vem do efeito FX ' + fx + ' da mesa e você escolhe quanto dele entra no SEU ouvido: Seco, Pouco, Médio, Muito, ou ajuste no fader.'));
    c.append(mk('p', 'dica', 'O som da igreja não muda. O quanto de cada voz e instrumento vai para o reverb é o mesmo para todos os músicos e fica com o técnico.'));
    c.append(mk('p', 'dica', 'Subiu e não ouviu nada? Peça ao técnico: no app, em Opções, Área do técnico, "Preparar reverb do retorno".'));
  });
}

/* ---------- Área do técnico: preparar o reverb dos retornos ---------- */
const NOMES_EFEITO = { 0: 'Reverb', 1: 'Delay', 2: 'Chorus', 3: 'Room (reverb de sala)' };
const ENVIO_REVERB = [['Pouco', -15], ['Médio', -10], ['Muito', -5]];
function sugereReverb(nome) { return /voz|vocal|back|bgv|coro|coral|ministr|viol|teclad|piano|key|synth|pad|guit|acoust/i.test(nome || ''); }
function abrirPrepararReverb() {
  const fx = fxReverb();
  if (!mesa) return abrirConectar();
  if (!fx) {
    $('tec-rv-msg').textContent = 'Primeiro escolha no gerenciador (Configuração → Retorno → Reverb dos retornos) qual efeito da mesa é o reverb. Depois toque em "Atualizar lista" aqui.';
    return;
  }
  const canais = listarCanais().filter((c) => c.tipo !== 'f');
  const envioAtual = (c) => Number(mesa.estado[`${c.tipo}.${c.numero - 1}.fx.${fx - 1}.value`]) || 0;
  let nivel = -10;
  abrirFolha('Preparar reverb do retorno', (corpo) => {
    const tipo = mesa.tipoDoEfeito(fx);
    corpo.append(mk('p', 'dica', 'Usa o efeito FX ' + fx + ' (' + mesa.nomeDoCanal('f', fx) + ') como reverb só dos retornos. Cada músico escolhe quanto ouve no app dele. Isto muda a mesa para todos os retornos.'));
    if (tipo != null && tipo !== 0 && tipo !== 3) {
      const av = mk('p', 'aviso-rv', 'O FX ' + fx + ' está como ' + (NOMES_EFEITO[tipo] || 'outro efeito') + '. Para soar como reverb, mude o tipo dele para Reverb (ou Room) no painel da mesa.');
      corpo.append(av);
    }
    const mixPa = Number(mesa.estado[`f.${fx - 1}.mix`]) || 0;
    const lbPa = mk('label', 'rv-check');
    const cbPa = document.createElement('input'); cbPa.type = 'checkbox'; cbPa.checked = true;
    lbPa.append(cbPa, mk('span', '', 'Tirar este efeito do som da igreja (PA). Hoje está em ' + textoDb(mixPa) + ' dB no PA.'));
    corpo.append(lbPa);

    corpo.append(mk('h3', 'aj-tit', 'Quanto de cada canal vai para o reverb'));
    const niv = mk('div', 'aj-passos');
    const bts = [];
    for (const [rot, d] of ENVIO_REVERB) {
      const b = mk('button', 'btn' + (d === nivel ? ' principal' : ''), rot);
      b.onclick = () => { nivel = d; bts.forEach((x, i) => x.classList.toggle('principal', ENVIO_REVERB[i][1] === d)); };
      bts.push(b); niv.append(b);
    }
    corpo.append(niv);

    corpo.append(mk('h3', 'aj-tit', 'Canais que entram no reverb'));
    corpo.append(mk('p', 'dica', 'Já vêm marcados as vozes e os instrumentos que costumam ficar bem com reverb (e os que já estavam mandando). Bateria e baixo em geral ficam de fora.'));
    const lista = mk('div', 'rv-canais');
    const marcados = [];
    for (const c of canais) {
      const atual = envioAtual(c);
      const lb = mk('label', 'rv-check');
      const cb = document.createElement('input'); cb.type = 'checkbox';
      cb.checked = atual > 0.02 || sugereReverb(c.nome);
      lb.append(cb, mk('span', '', c.nome + (atual > 0.02 ? ' (hoje ' + textoDb(atual) + ' dB)' : '')));
      lista.append(lb);
      marcados.push({ c, cb, atual });
    }
    corpo.append(lista);

    const aplicar = mk('button', 'btn principal grande', 'Aplicar na mesa');
    aplicar.onclick = () => {
      const comandos = [];
      for (const { c, cb, atual } of marcados) {
        if (cb.checked) {
          for (const k of mesa.chavesDoEnvioFx(c.tipo, c.numero, fx, 'value')) comandos.push([k, Math.round(dbParaFader(nivel) * 1000) / 1000]);
          for (const k of mesa.chavesDoEnvioFx(c.tipo, c.numero, fx, 'mute')) comandos.push([k, 0]);
        } else if (atual > 0.02) {
          for (const k of mesa.chavesDoEnvioFx(c.tipo, c.numero, fx, 'value')) comandos.push([k, 0]);
        }
      }
      if (cbPa.checked) comandos.push([`f.${fx - 1}.mix`, 0]);
      if (!confirm('Mandar ' + comandos.length + ' ajustes para a mesa? Vale para todos os retornos.')) return;
      aplicar.disabled = true;
      comandos.forEach(([k, v], i) => setTimeout(() => mesa.enviarTecnico(k, v, fx), 25 * i));
      setTimeout(() => {
        const n = marcados.filter((x) => x.cb.checked).length;
        $('tec-rv-msg').textContent = 'Pronto: ' + n + ' canais mandando para o FX ' + fx + (cbPa.checked ? ', fora do som da igreja' : '') + '. Agora cada músico ajusta o REVERB no retorno dele.';
        fecharFolha();
        toast('Reverb do retorno preparado.');
      }, 25 * comandos.length + 150);
    };
    corpo.append(aplicar);
  });
}
$('tec-reverb').onclick = abrirPrepararReverb;

// Converte dB → posição do fader (0..1), procurando pela curva da própria mesa.
function dbParaFader(db) {
  if (db === -Infinity) return 0;
  let a = 0, b = 1;
  for (let k = 0; k < 30; k++) { const m = (a + b) / 2; if (faderParaDb(m) < db) a = m; else b = m; }
  return (a + b) / 2;
}
const MARCAS_DB = { P: [10, 0, -10, -30], M: [10, 0, -10, -20, -30, -50], G: [10, 5, 0, -5, -10, -20, -30, -50] };

function textoPan(p) {
  const c = Math.round((p - 0.5) * 200);
  if (Math.abs(c) < 3) return 'C';
  return (c < 0 ? 'E' : 'D') + Math.abs(c);
}

// Cria uma faixa (nome, M, ajustes, dB e o fader deitado na largura toda) e liga à mesa.
//
// O fader SÓ se mexe quando você pega a "capa" (o botão do fader) e arrasta — e ele anda
// junto com o dedo, sem pular. Encostar na trilha ou arrastar para cima/baixo não muda nada:
// assim dá para rolar a lista de canais sem mexer em volume sem querer.
function criarFaixa(div, o) {
  div.innerHTML = '';
  div.className = 'faixa' + (o.master ? ' master' : '') + (o.fixo ? ' fixa' : '') + (o.reverb ? ' reverb' : '');
  if (o.cor) div.style.setProperty('--cor', o.cor);
  if (o.colorida) div.classList.add('colorida');   // cor escolhida pelo músico pinta a faixa inteira
  const f = {
    id: o.id, tipo: o.tipo, numero: o.numero, titulo: o.titulo, master: !!o.master, reverb: !!o.reverb,
    chavesValor: o.chavesValor, chavesMute: o.chavesMute, chavesPan: o.chavesPan || null,
    el: div, valor: 0, mutado: false, pan: 0.5, nv: 0, nvR: 0,
  };

  const cab = mk('div', 'fx-cab');
  const nome = mk('button', 'nome pe-nome');
  nome.append(mk('span', 'fx-nome-txt', o.titulo));
  let panBtn = null, dimBtn = null;
  if (f.chavesPan) { panBtn = mk('button', 'fx-pan'); cab.append(panBtn); }
  if (f.master) { dimBtn = mk('button', 'fx-dim', 'Dim'); cab.append(dimBtn); }
  const mute = mk('button', 'mute', 'Mudo');
  cab.append(mute);
  if (!f.master) { const aj = mk('button', 'fx-aj'); aj.innerHTML = icone('opcoes'); aj.title = 'Ajustes do canal'; aj.setAttribute('aria-label', 'Ajustes de ' + o.titulo); aj.onclick = () => abrirAjuste(f); cab.append(aj); }
  const db = mk('div', 'db');
  cab.append(db);

  const fader = mk('div', 'fader');
  const med = mk('div', 'medidor' + (f.master ? ' l' : '')); const medCapa = mk('i', 'med-capa'); med.append(medCapa);
  fader.append(med);
  if (f.master) { const medR = mk('div', 'medidor r'); f.medCapaR = mk('i', 'med-capa'); medR.append(f.medCapaR); fader.append(medR); }
  const escala = mk('div', 'escala');
  const trilho = mk('div', 'trilho');
  const capa = mk('div', 'capa'); capa.append(mk('i'));
  const regua = mk('div', 'med-num'); for (const d of [0, -10, -20, -30, -40, -50]) { const n = mk('span', '', String(d)); n.style.bottom = (d + 60) / 60 * 100 + '%'; regua.append(n); }
  fader.append(regua, escala, trilho, capa);
  div.append(cab, fader, nome);   // o nome fica no pé da faixa, como na mesa
  f.medCapa = medCapa;

  // Em pé (como na Ui24R) o fader sobe e desce; deitado, anda para os lados. A conta é a mesma.
  const emPe = prefs.pos !== 'deitado';
  let arrastando = false, larguraCapa = 34;
  const curso = () => Math.max(1, (emPe ? fader.clientHeight : fader.clientWidth) - larguraCapa);
  const posicionar = () => {
    const x = f.valor * curso();
    capa.style.transform = emPe ? `translateY(${-x}px)` : `translateX(${x}px)`;
  };
  const desenharEscala = () => {
    larguraCapa = (emPe ? capa.offsetHeight : capa.offsetWidth) || 34;
    fader.style.setProperty('--meia', (larguraCapa / 2) + 'px');
    escala.innerHTML = '';
    for (const d of MARCAS_DB[prefs.tam] || MARCAS_DB.M) {
      const m = mk('span', d === 0 ? 'zero' : '', d > 0 ? '+' + d : String(d));
      m.style[emPe ? 'bottom' : 'left'] = (larguraCapa / 2 + dbParaFader(d) * curso()) + 'px';
      escala.appendChild(m);
    }
  };
  const mostrarValor = (v) => { f.valor = Math.min(1, Math.max(0, Number(v) || 0)); db.textContent = textoDb(f.valor) + (emPe && f.valor > 0 ? ' dB' : ''); posicionar(); if (o.aoMostrar) o.aoMostrar(f); };
  const mostrarMute = (m) => { f.mutado = !!m; div.classList.toggle('mutado', f.mutado); if (o.aoMostrar) o.aoMostrar(f); };
  const mostrarPan = (p) => { f.pan = Math.min(1, Math.max(0, Number(p))); if (!isFinite(f.pan)) f.pan = 0.5; if (panBtn) { panBtn.style.setProperty('--pan', f.pan); panBtn.setAttribute('aria-label', 'Pan ' + textoPan(f.pan)); panBtn.dataset.txt = textoPan(f.pan); }; };
  f.mostrarValor = mostrarValor;

  mostrarValor(mesa.estado[f.chavesValor[0]] ?? 0);
  mostrarMute(mesa.estado[f.chavesMute[0]]);
  if (f.chavesPan) mostrarPan(mesa.estado[f.chavesPan[0]] ?? 0.5);
  // A largura só é conhecida depois de desenhar a tela (e muda ao girar o celular).
  const redesenhar = () => { desenharEscala(); posicionar(); };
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
      for (const chave of f.chavesValor) mesa.enviar(chave, pendente);
    }, 40);
  };

  // Usado pelas cenas, pelo ajuste fino e pelo DIM
  f.definir = (v) => { mostrarValor(Math.round(v * 1000) / 1000); for (const chave of f.chavesValor) mesa.enviar(chave, f.valor); };
  f.definirMute = (m) => { m = m ? 1 : 0; for (const chave of f.chavesMute) mesa.enviar(chave, m); mostrarMute(m); };
  f.definirPan = (p) => { if (!f.chavesPan) return; p = Math.round(Math.min(1, Math.max(0, p)) * 1000) / 1000; for (const chave of f.chavesPan) mesa.enviar(chave, p); mostrarPan(p); };

  const eixo = (e) => (emPe ? -e.clientY : e.clientX);
  let xInicio = 0, vInicio = 0, idToque = null, timerSoltar = null;
  capa.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (travado) return avisarTrava();
    idToque = e.pointerId;
    try { capa.setPointerCapture(e.pointerId); } catch (x) {}
    xInicio = eixo(e); vInicio = f.valor;
    arrastando = true; clearTimeout(timerSoltar);
    div.classList.add('mexendo');
  });
  capa.addEventListener('pointermove', (e) => {
    if (!arrastando || e.pointerId !== idToque) return;
    const v = Math.round(Math.min(1, Math.max(0, vInicio + (eixo(e) - xInicio) / curso())) * 1000) / 1000;
    if (v === f.valor) return;
    mostrarValor(v);
    enviarSuave(v);
    if (f.master) cancelarDim();
    marcarAlterada();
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
    if (travado) return avisarTrava();
    f.definirMute(f.mutado ? 0 : 1);
    marcarAlterada();
  };
  if (panBtn) panBtn.onclick = () => abrirAjuste(f);
  nome.onclick = () => { if (f.master) abrirOpcoes(); else abrirAjuste(f); };
  if (dimBtn) dimBtn.onclick = () => { if (travado) return avisarTrava(); alternarDim(); };

  // Quando a MESA avisar que mudou (ex.: o técnico mexeu), atualiza a tela.
  faixasPorChave[f.chavesValor[0]] = (v) => { if (!arrastando) mostrarValor(v); };
  faixasPorChave[f.chavesMute[0]] = (m) => mostrarMute(m);
  if (f.chavesPan) faixasPorChave[f.chavesPan[0]] = (p) => mostrarPan(p);
  return f;
}

/* ---------- Medidores de sinal (cada canal e a saída do retorno) ---------- */
let loopVu = null;
function nivelMedidor(v) {
  if (!v) return 0;
  const db = v * 80 - 80;               // 0..1 da mesa = -80..0 dB
  return Math.max(0, Math.min(1, (db + 60) / 60));   // mostra de -60 a 0 dB
}
function suavizar(atual, alvo) { return alvo > atual ? alvo : atual * 0.88 + alvo * 0.12; }
function desenharMedidor(capa, nv, deitado = prefs.pos === 'deitado') { capa.style.transform = `scale${deitado ? 'X' : 'Y'}(${(1 - nv).toFixed(3)})`; }

/* Régua de medidores, como a da Ui24R: mostra todos os canais de uma vez; tocar num deles leva até ele. */
function montarRegua() {
  $('mx-regua').replaceChildren(...faixas.map((f, i) => {
    const b = mk('button', ''), m = mk('i', 'rg-med'); f.regua = mk('i', 'med-capa'); m.append(f.regua);
    b.append(m, mk('span', '', f.reverb ? 'RV' : String(i + 1))); b.style.setProperty('--cor', f.el.style.getPropertyValue('--cor'));
    b.setAttribute('aria-label', 'Ir para ' + f.titulo);
    b.onclick = () => { Telas.abrir('canais'); f.el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' }); };
    return b;
  }));
}
$('mix-canais').addEventListener('wheel', (e) => { if (prefs.pos !== 'deitado' && !e.deltaX) { $('mix-canais').scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
function iniciarMedidores() {
  if (loopVu) return;
  const passo = () => {
    if (!$('tela-mix').classList.contains('ativa') || !mesa) { loopVu = null; return; }
    if (prefs.medidores) {
      for (const f of faixas) {
        const nv = suavizar(f.nv, nivelMedidor(mesa.sinalDoCanal(f.tipo, f.numero)));
        if (Math.abs(nv - f.nv) > 0.004 || (nv === 0 && f.nv !== 0)) { f.nv = nv < 0.004 ? 0 : nv; desenharMedidor(f.medCapa, f.nv); f.regua.style.transform = `scaleY(${(1 - f.nv).toFixed(3)})`; }
      }
      if (faixaMaster) {
        const [l, r] = mesa.sinalDoAux(Number(retornoAtual.aux));
        faixaMaster.nv = suavizar(faixaMaster.nv, nivelMedidor(l));
        faixaMaster.nvR = suavizar(faixaMaster.nvR, nivelMedidor(r));
        desenharMedidor(faixaMaster.medCapa, faixaMaster.nv);
        desenharMedidor(faixaMaster.medCapaR, faixaMaster.nvR);
      }
    }
    loopVu = requestAnimationFrame(passo);
  };
  loopVu = requestAnimationFrame(passo);
}

/* ---------- Trava (evita mexer sem querer durante o culto) ---------- */
let travado = false;
function travar(sim, silencioso) {
  travado = !!sim;
  $('tela-mix').classList.toggle('travada', travado);
  if (!silencioso) toast(travado ? 'Tela travada. Para destravar, segure o cadeado.' : 'Tela destravada.');
}
function avisarTrava() { toast('Tela travada: segure o cadeado para destravar.'); }
(function ligarCadeado() {
  const b = $('mx-trava');
  let timer = null;
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (!travado) { travar(true); return; }
    b.classList.add('segurando');
    timer = setTimeout(() => { timer = null; b.classList.remove('segurando'); travar(false); }, 700);
  });
  const parar = () => { if (timer) { clearTimeout(timer); timer = null; avisarTrava(); } b.classList.remove('segurando'); };
  b.addEventListener('pointerup', parar);
  b.addEventListener('pointercancel', parar);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
})();

/* ---------- DIM: baixa o volume geral 20 dB por um momento (ex.: para conversar) ---------- */
let dimDe = null;
function alternarDim() {
  if (!faixaMaster) return;
  if (dimDe == null) {
    dimDe = faixaMaster.valor;
    const db = faderParaDb(dimDe);
    faixaMaster.definir(db === -Infinity ? 0 : dbParaFader(Math.max(-70, db - 20)));
    faixaMaster.el.classList.add('dim');
  } else {
    const volta = dimDe;
    dimDe = null;
    faixaMaster.definir(volta);
    faixaMaster.el.classList.remove('dim');
  }
}
function cancelarDim() { if (dimDe != null) { dimDe = null; if (faixaMaster) faixaMaster.el.classList.remove('dim'); } }

/* ---------- Cenas: guardar e voltar o mix do músico (fica no celular) ---------- */
function lerMixAtual() {
  const v = {};
  for (const f of faixas) v[f.id] = { v: f.valor, m: f.mutado ? 1 : 0, p: f.chavesPan ? f.pan : null };
  if (faixaMaster) v.master = { v: dimDe != null ? dimDe : faixaMaster.valor, m: faixaMaster.mutado ? 1 : 0 };
  const tom = Telas.lerTom();
  if (tom) v.tom = tom;                 // grave, médio e agudo do fone
  return v;
}
function aplicarCena(c) {
  let k = 0;
  const lista = faixaMaster ? [...faixas, faixaMaster] : faixas;
  cancelarDim();
  for (const f of lista) {
    const x = c.valores[f.id];
    if (!x) continue;
    // Um pouquinho de intervalo entre os canais para não afogar o Wi-Fi da mesa
    setTimeout(() => {
      f.definir(x.v);
      if (!!x.m !== f.mutado) f.definirMute(x.m);
      if (f.chavesPan && x.p != null) f.definirPan(x.p);
    }, 25 * k++);
  }
  if (c.valores.tom) setTimeout(() => Telas.definirTom(c.valores.tom), 25 * k);
  local.cenaAtiva = c.nome; local.cenaAlterada = false; salvarLocal();
  atualizarCena();
  toast('Cena "' + c.nome + '" aplicada.');
}
function marcarAlterada() {
  if (!local || !local.cenaAtiva || local.cenaAlterada) return;
  local.cenaAlterada = true; salvarLocal(); atualizarCena();
}
function atualizarCena() {
  const el = $('mx-cena-nome');
  if (!local || !local.cenaAtiva) { el.textContent = local && local.cenas.length ? 'Escolher cena' : 'Sem cena'; $('mx-cena').classList.remove('alterada'); return; }
  el.textContent = '* ' + local.cenaAtiva + ' *';
  $('mx-cena').classList.toggle('alterada', !!local.cenaAlterada);
  $('mx-cena').title = local.cenaAlterada ? 'Cena alterada depois de aplicada' : 'Cenas do meu retorno';
}
function abrirCenas() {
  abrirFolha('Cenas do meu retorno', (c) => {
    c.append(mk('p', 'dica', 'Guarde o seu mix (ensaio, culto, só voz e violão…) e volte a ele com um toque. Fica salvo neste celular.'));
    const salvar = mk('button', 'btn principal grande', 'Salvar o mix atual como cena');
    salvar.onclick = () => {
      const nome = (prompt('Nome da cena (ex.: Culto domingo):', '') || '').trim().slice(0, 24);
      if (!nome) return;
      const existe = local.cenas.find((x) => x.nome.toLowerCase() === nome.toLowerCase());
      if (existe && !confirm('Já existe a cena "' + existe.nome + '". Substituir pelo mix atual?')) return;
      const nova = { nome: existe ? existe.nome : nome, em: Date.now(), valores: lerMixAtual() };
      if (existe) Object.assign(existe, nova); else local.cenas.push(nova);
      local.cenaAtiva = nova.nome; local.cenaAlterada = false; salvarLocal(); atualizarCena();
      toast('Cena "' + nova.nome + '" salva.');
      abrirCenas();
    };
    c.append(salvar);
    if (local.cenaAtiva && local.cenaAlterada) {
      const at = mk('button', 'btn grande', 'Atualizar "' + local.cenaAtiva + '" com o mix atual');
      at.style.marginTop = '8px';
      at.onclick = () => {
        const x = local.cenas.find((y) => y.nome === local.cenaAtiva);
        if (x) { x.valores = lerMixAtual(); x.em = Date.now(); }
        local.cenaAlterada = false; salvarLocal(); atualizarCena(); toast('Cena atualizada.'); abrirCenas();
      };
      c.append(at);
    }
    if (!local.cenas.length) { c.append(mk('p', 'dica', 'Nenhuma cena salva ainda.')); return; }
    const ul = mk('div', 'fl-lista');
    for (const cena of local.cenas) {
      const li = mk('div', 'fl-item' + (cena.nome === local.cenaAtiva ? ' ativo' : ''));
      const info = mk('div', 'fl-info');
      info.append(mk('b', '', cena.nome), mk('small', '', 'Salva em ' + new Date(cena.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })));
      const usar = mk('button', 'btn mini principal', 'Aplicar');
      usar.onclick = () => { if (travado) return avisarTrava(); aplicarCena(cena); fecharFolha(); };
      const apagar = mk('button', 'btn mini', 'Apagar');
      apagar.onclick = () => {
        if (!confirm('Apagar a cena "' + cena.nome + '"?')) return;
        local.cenas = local.cenas.filter((x) => x !== cena);
        if (local.cenaAtiva === cena.nome) { local.cenaAtiva = null; local.cenaAlterada = false; }
        salvarLocal(); atualizarCena(); abrirCenas();
      };
      li.append(info, usar, apagar);
      ul.append(li);
    }
    c.append(ul);
  });
}
$('mx-cena').onclick = abrirCenas;

/* ---------- Ajustes de um canal (ajuste fino, pan, cor, fixar no topo) ---------- */
function abrirAjuste(f) {
  if (travado) return avisarTrava();
  abrirFolha(f.titulo, (c) => {
    const visor = mk('div', 'aj-visor');
    const valorTxt = mk('b', '', textoDb(f.valor) + ' dB');
    visor.append(mk('small', '', 'Volume no meu retorno'), valorTxt);
    c.append(visor);
    const passos = mk('div', 'aj-passos');
    const mudar = (d) => {
      let atual = faderParaDb(f.valor);
      if (atual === -Infinity) atual = -60;
      f.definir(dbParaFader(Math.min(10, Math.max(-70, atual + d))));
      valorTxt.textContent = textoDb(f.valor) + ' dB';
      marcarAlterada();
    };
    for (const [rot, d] of [['−3', -3], ['−1', -1], ['0 dB', null], ['+1', 1], ['+3', 3]]) {
      const b = mk('button', 'btn' + (d == null ? ' principal' : ''), rot);
      b.onclick = () => {
        if (d == null) { f.definir(dbParaFader(0)); valorTxt.textContent = textoDb(f.valor) + ' dB'; marcarAlterada(); }
        else mudar(d);
      };
      passos.append(b);
    }
    c.append(passos);

    const mudo = mk('button', 'btn grande' + (f.mutado ? ' perigo' : ''), f.mutado ? 'Canal mudo (toque para ligar)' : 'Silenciar este canal');
    mudo.onclick = () => { f.definirMute(f.mutado ? 0 : 1); marcarAlterada(); abrirAjuste(f); };
    c.append(mudo);

    if (f.reverb) {
      c.append(mk('h3', 'aj-tit', 'Atalhos'));
      const pr = mk('div', 'aj-passos');
      for (const [rot, d] of PRESETS_REVERB) {
        const b = mk('button', 'btn', rot);
        b.onclick = () => { if (d === -Infinity) f.definir(0); else { if (f.mutado) f.definirMute(0); f.definir(dbParaFader(d)); } valorTxt.textContent = textoDb(f.valor) + ' dB'; marcarAlterada(); };
        pr.append(b);
      }
      c.append(pr);
      c.append(mk('p', 'dica', 'Este é o reverb do efeito FX ' + f.numero + ' da mesa, só no seu retorno. O som da igreja não muda.'));
      return;
    }
    // Pan (só quando o retorno é estéreo)
    c.append(mk('h3', 'aj-tit', 'Pan (esquerda / direita)'));
    if (f.chavesPan) {
      const linha = mk('div', 'aj-pan');
      const rot = mk('b', '', textoPan(f.pan));
      const r = document.createElement('input');
      r.type = 'range'; r.min = 0; r.max = 100; r.step = 1; r.value = Math.round(f.pan * 100);
      r.oninput = () => { f.definirPan(Number(r.value) / 100); rot.textContent = textoPan(f.pan); marcarAlterada(); };
      const centro = mk('button', 'btn mini', 'Centro');
      centro.onclick = () => { r.value = 50; f.definirPan(0.5); rot.textContent = 'C'; marcarAlterada(); };
      linha.append(mk('span', '', 'E'), r, mk('span', '', 'D'), rot, centro);
      c.append(linha);
    } else {
      c.append(mk('p', 'dica', 'O pan aparece quando o seu retorno é estéreo (dois AUX em par, ex.: in-ear estéreo). Fale com o responsável pela mesa.'));
    }

    // Cor e fixar no topo (só neste celular)
    c.append(mk('h3', 'aj-tit', 'Cor e posição'));
    const cores = mk('div', 'aj-cores');
    const atual = local.cores[f.id] || COR_PADRAO[f.tipo];
    for (const cor of CORES) {
      const b = mk('button', 'aj-cor' + (cor === atual ? ' sel' : ''));
      b.style.background = cor;
      b.title = 'Usar esta cor';
      b.onclick = () => { local.cores[f.id] = cor; salvarLocal(); f.el.style.setProperty('--cor', cor); f.el.classList.add('colorida'); montarRegua(); abrirAjuste(f); };
      cores.append(b);
    }
    c.append(cores);
    const fixo = local.fixos.includes(f.id);
    const bf = mk('button', 'btn grande', fixo ? 'Desafixar do topo' : 'Fixar no topo da lista');
    bf.onclick = () => {
      local.fixos = fixo ? local.fixos.filter((x) => x !== f.id) : [...local.fixos, f.id];
      salvarLocal(); fecharFolha(); montarMix();
    };
    c.append(bf);
  });
}

/* ---------- Menu de opções (opções do retorno) ---------- */
function abrirOpcoes() {
  abrirFolha('Opções', (c) => {
    c.append(mk('h3', 'aj-tit', 'Faders'));
    const pos = mk('div', 'seg');
    for (const [v, rot] of [['deitado', 'Deitados'], ['pe', 'Em pé, como na mesa']]) {
      const b = mk('button', prefs.pos === v ? 'sel' : '', rot);
      b.onclick = () => { prefs.pos = v; salvarPrefs(); montarMix(); abrirOpcoes(); };
      pos.append(b);
    }
    c.append(pos);
    c.append(mk('h3', 'aj-tit', 'Tamanho das faixas'));
    const tam = mk('div', 'seg');
    for (const [v, rot] of [['P', 'Compacto'], ['M', 'Médio'], ['G', 'Grande']]) {
      const b = mk('button', prefs.tam === v ? 'sel' : '', rot);
      b.onclick = () => { prefs.tam = v; salvarPrefs(); montarMix(); abrirOpcoes(); };
      tam.append(b);
    }
    c.append(tam);
    c.append(mk('p', 'dica', 'Compacto mostra mais canais na tela; Grande deixa o fader maior e mais fácil de pegar.'));

    const med = mk('button', 'btn grande', prefs.medidores ? 'Medidores de sinal: ligados' : 'Medidores de sinal: desligados');
    med.onclick = () => { prefs.medidores = !prefs.medidores; salvarPrefs(); $('mesa-area').classList.toggle('sem-medidor', !prefs.medidores); abrirOpcoes(); };
    c.append(med);

    if (!Ponte.visitante) {
    const gir = mk('button', 'btn grande', preferenciaGiro() === 'landscape' ? 'Tela deitada (toque para liberar)' : 'Deitar a tela');
    gir.onclick = () => { alternarGiro(); abrirOpcoes(); };
    c.append(gir);

    const grav = mk('button', 'btn grande', 'Minhas gravações (' + Gravador.lista().length + ')');
    grav.onclick = abrirGravacoes;
    c.append(grav);
    }

    if (local && (Object.keys(local.cores).length || local.fixos.length)) {
      const rest = mk('button', 'btn grande', 'Voltar cores e ordem ao padrão');
      rest.onclick = () => { local.cores = {}; local.fixos = []; salvarLocal(); fecharFolha(); montarMix(); };
      c.append(rest);
    }
    if (perfil && perfil.tecnico) {
      const tec = mk('button', 'btn grande', 'Área do técnico');
      tec.onclick = () => { fecharFolha(); abrirTecnico(); };
      c.append(tec);
    }
    const troca = mk('button', 'btn grande', Ponte.visitante ? 'Trocar de músico' : modoDemo ? 'Sair da demonstração' : 'Trocar mesa');
    troca.onclick = () => { fecharFolha(); if (mesa) mesa.desconectar(); mesa = null; abrirConectar(); };
    c.append(troca);
  });
}
$('mx-menu').onclick = abrirOpcoes;

/* =====================================================================
   GRAVAR O RETORNO
   A Ui24R não manda áudio pelo Wi-Fi (só os comandos). Então o app grava o
   que ENTRA no celular: com um cabo vindo do retorno (fone/receptor do in-ear
   ou saída AUX) numa interface/adaptador USB-C, grava exatamente o que o
   músico ouve; sem cabo, grava pelo microfone (som do ambiente).
   ===================================================================== */
function tempoTexto(s) {
  s = Math.max(0, Math.floor(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : String(m).padStart(2, '0')) + ':' + String(x).padStart(2, '0');
}
function tamanhoTexto(b) { return b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' kB'; }

let timerRec = null;
function atualizarBotaoRec() {
  const b = $('mx-rec');
  b.classList.toggle('gravando', Gravador.gravando);
  $('mx-rec-tempo').textContent = Gravador.gravando ? tempoTexto(Gravador.tempo()) : 'REC';
}
function nomeDaGravacao() {
  const r = retornoAtual || {};
  const quando = new Date().toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  return 'Retorno' + (r.nome ? ' ' + r.nome : '') + ' ' + quando;
}

function abrirGravacao() {
  if (!Gravador.suportado()) { toast('Este celular não permite gravar áudio pelo app.'); return; }
  abrirFolha('Gravar meu retorno', (c) => {
    let loop = null;
    const visor = mk('div', 'gv-visor');
    const tempo = mk('b', 'gv-tempo', Gravador.gravando ? tempoTexto(Gravador.tempo()) : '00:00');
    const medidor = mk('div', 'gv-medidor'); const medCapa = mk('i', 'med-capa'); medidor.append(medCapa);
    const estado = mk('small', 'gv-estado', Gravador.gravando ? 'Gravando' : 'Pronto para gravar');
    if (Gravador.gravando) estado.classList.add('gravando');
    visor.append(estado, tempo, medidor);
    c.append(visor);
    const alerta = mk('p', 'gv-alerta');
    c.append(alerta);

    if (Gravador.gravando) {
      const parar = mk('button', 'btn perigo grande', 'Parar e salvar');
      parar.onclick = async () => {
        parar.disabled = true; parar.textContent = 'Salvando…';
        clearInterval(timerRec); timerRec = null;
        const g = await Gravador.parar();
        atualizarBotaoRec();
        if (g && g.erro) toast('A gravação foi salva com problema: ' + g.erro);
        else toast('Gravação salva (' + tempoTexto(g ? g.dur : 0) + ').');
        abrirGravacoes();
      };
      c.append(parar);
      c.append(mk('p', 'dica', 'Deixe o app aberto nesta tela até terminar: se o celular sair do app, a gravação pode parar.'));
    } else {
      c.append(mk('label', '', 'De onde vem o som'));
      const sel = document.createElement('select');
      sel.append(new Option('Procurando entradas…', ''));
      c.append(sel);
      const ini = mk('button', 'btn principal grande', 'Começar a gravar');
      ini.style.marginTop = '10px';
      ini.disabled = true;
      ini.onclick = async () => {
        try {
          await Gravador.iniciar(nomeDaGravacao());
          clearInterval(timerRec);
          timerRec = setInterval(atualizarBotaoRec, 500);
          atualizarBotaoRec();
          manterTelaLigada();
          abrirGravacao();
        } catch (e) { alerta.textContent = 'Não consegui começar: ' + (e.message || e); }
      };
      c.append(ini);
      const ajuda = mk('details', 'gv-ajuda');
      ajuda.innerHTML = '<summary>Como ligar o cabo para gravar o que eu ouço?</summary>' +
        '<p>A mesa não manda o som pelo Wi-Fi, então o som precisa entrar no celular por cabo:</p>' +
        '<ul><li><b>In-ear sem fio:</b> do fone de saída do receptor (bodypack), use um cabo divisor (Y): um lado no seu fone, o outro numa <b>interface de áudio USB-C</b> ou adaptador com entrada de microfone ligado no celular.</li>' +
        '<li><b>Fone com fio / amplificador de fone:</b> mesma ideia, dividindo a saída que vai para o seu fone.</li>' +
        '<li><b>Direto da mesa:</b> o técnico pode mandar uma saída AUX para a interface ligada no celular.</li></ul>' +
        '<p>Saída de fone é mais forte que microfone: comece com o volume baixo e suba até o medidor ficar verde/amarelo, sem chegar no vermelho.</p>' +
        '<p>Sem cabo, o app grava pelo microfone do celular (som do ambiente).</p>';
      c.append(ajuda);

      const preencher = async () => {
        try {
          await Gravador.abrirEntrada(prefs.entrada);
        } catch (e) {
          try { prefs.entrada = null; salvarPrefs(); await Gravador.abrirEntrada(null); }
          catch (e2) { sel.innerHTML = ''; sel.append(new Option('Sem acesso ao microfone', '')); alerta.textContent = 'Permita o acesso ao microfone para o app gravar (' + (noIphone() ? 'Ajustes → Meu Retorno → Microfone' : 'Configurações do Android → Apps → Meu Retorno → Permissões') + ').'; return; }
        }
        const entradas = await Gravador.listarEntradas();
        sel.innerHTML = '';
        sel.append(new Option('Automático (cabo, se estiver ligado)', ''));
        for (const x of entradas) if (x.id && x.id !== 'default') sel.append(new Option(x.nome, x.id));
        sel.value = prefs.entrada && entradas.some((x) => x.id === prefs.entrada) ? prefs.entrada : '';
        ini.disabled = false;
      };
      sel.onchange = async () => {
        prefs.entrada = sel.value || null; salvarPrefs();
        try { await Gravador.abrirEntrada(prefs.entrada); alerta.textContent = ''; }
        catch (e) { alerta.textContent = 'Não consegui abrir esta entrada: ' + (e.message || e); }
      };
      preencher();
    }

    const lista = mk('button', 'btn link', 'Minhas gravações (' + Gravador.lista().length + ')');
    lista.onclick = abrirGravacoes;
    c.append(lista);

    // Medidor da entrada enquanto o painel está aberto
    let pico = 0, nv = 0, picoEm = 0;
    const passo = () => {
      const n = Gravador.nivel();
      const alvo = n.pico > 0 ? Math.max(0, Math.min(1, (20 * Math.log10(n.pico) + 60) / 60)) : 0;
      nv = suavizar(nv, alvo);
      desenharMedidor(medCapa, nv, true);
      if (n.pico > 0.98) { pico = 1; picoEm = Date.now(); }
      else if (Date.now() - picoEm > 1500) pico = 0;
      alerta.textContent = pico ? 'Sinal alto demais (vai distorcer): abaixe o volume da saída que entra no celular.' : (alerta.textContent.startsWith('Sinal alto') ? '' : alerta.textContent);
      if (Gravador.gravando) tempo.textContent = tempoTexto(Gravador.tempo());
      loop = requestAnimationFrame(passo);
    };
    loop = requestAnimationFrame(passo);
    folhaAoFechar = () => { cancelAnimationFrame(loop); if (!Gravador.gravando) Gravador.fecharEntrada(); };
  });
}
$('mx-rec').onclick = abrirGravacao;

let audioTocando = null;
function abrirGravacoes() {
  abrirFolha('Minhas gravações', (c) => {
    const lista = Gravador.lista();
    if (!lista.length) { c.append(mk('p', 'dica', 'Nenhuma gravação ainda. Toque em REC, no alto da tela do retorno, para gravar.')); return; }
    c.append(mk('p', 'dica', 'Ficam guardadas neste celular. Use "Enviar" para mandar pelo WhatsApp, salvar no Drive etc.'));
    const ul = mk('div', 'fl-lista');
    for (const g of lista) {
      const li = mk('div', 'fl-item gv-item');
      const info = mk('div', 'fl-info');
      const det = [new Date(g.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })];
      if (g.dur) det.push(tempoTexto(g.dur));
      if (g.bytes) det.push(tamanhoTexto(g.bytes));
      if (g.andamento) det.push(Gravador.gravando && Gravador.idAtual() === g.id ? 'gravando…' : 'interrompida');
      info.append(mk('b', '', g.nome), mk('small', '', det.join(', ')));
      const botoes = mk('div', 'gv-botoes');
      const ouvir = mk('button', 'btn mini', 'Ouvir');
      const enviar = mk('button', 'btn mini principal', 'Enviar');
      const apagar = mk('button', 'btn mini', 'Apagar');
      const emAndamento = Gravador.gravando && Gravador.idAtual() === g.id;
      ouvir.disabled = enviar.disabled = apagar.disabled = emAndamento;
      ouvir.onclick = async () => {
        try {
          const url = await Gravador.urlPara(g);
          if (audioTocando) audioTocando.pause();
          const a = li.querySelector('audio') || document.createElement('audio');
          a.controls = true; a.src = url; li.append(a); a.play().catch(() => {});
          audioTocando = a;
        } catch (e) { toast('Não consegui abrir: ' + (e.message || e)); }
      };
      enviar.onclick = async () => { try { await Gravador.compartilhar(g); } catch (e) { if (!/cancel/i.test(String(e && e.message))) toast('Não consegui enviar: ' + (e.message || e)); } };
      apagar.onclick = async () => {
        if (!confirm('Apagar "' + g.nome + '"?')) return;
        await Gravador.apagar(g);
        abrirGravacoes();
      };
      botoes.append(ouvir, enviar, apagar);
      li.append(info, botoes);
      ul.append(li);
    }
    c.append(ul);
    folhaAoFechar = () => { if (audioTocando) { audioTocando.pause(); audioTocando = null; } };
  });
}

/* ---------- Mudanças vindas da mesa ---------- */

let timerReconstruir = null;
function aoMudarNaMesa(chave, valor) {
  if (chave === '__status') return atualizarStatus(valor);
  const atualizar = faixasPorChave[chave];
  if (atualizar) atualizar(valor);
  Telas.mudou(chave);
  // Técnico renomeou um canal ou ligou/desligou estéreo? Redesenha a tela.
  if ((chave.endsWith('.name') || chave.endsWith('.stereoIndex')) && $('tela-mix').classList.contains('ativa')) {
    clearTimeout(timerReconstruir);
    timerReconstruir = setTimeout(montarMix, 500);
  }
}

/* ---------- Queda de conexão com a mesa ----------
   O mesa.js já reconecta sozinho (e percebe quando a mesa para de responder).
   Aqui: aviso grande com botão "Reconectar", contagem do tempo sem conexão e,
   depois de 20 s, o atalho "Trocar mesa". */
let timerQueda = null;
function atualizarStatus(status) {
  $('status-bolinha').className = 'bolinha ' + status;
  const caiu = status === 'reconectando';
  $('aviso-reconectando').classList.toggle('escondido', !caiu);
  $('tela-mix').classList.toggle('sem-conexao', caiu);
  clearInterval(timerQueda);
  if (caiu) { mostrarQueda(); timerQueda = setInterval(mostrarQueda, 1000); }
  else if (status === 'conectado' && $('tela-mix').classList.contains('ativa') && $('queda-texto').dataset.caiu) toast('Reconectado à mesa.');
  if (!caiu) delete $('queda-texto').dataset.caiu;
}
function mostrarQueda() {
  if (!mesa || !mesa.caiuEm) return;
  const s = Math.round((Date.now() - mesa.caiuEm) / 1000);
  $('queda-texto').dataset.caiu = '1';
  $('queda-texto').textContent = s < 20
    ? (s < 3 ? 'Conexão caiu… reconectando' : 'Reconectando… ' + s + ' s')
    : 'Sem a mesa há ' + s + ' s. Confira o Wi-Fi da mesa.';
  $('btn-queda-trocar').classList.toggle('escondido', s < 20);
  $('btn-queda-trocar').textContent = Ponte.visitante ? 'Trocar de músico' : 'Trocar mesa';
}
function reconectar() {
  if (!mesa || mesa.treino) return abrirConectar();
  Rede.prender().then(() => { if (mesa && !mesa.treino) mesa.reconectarAgora(); });
  toast('Reconectando…');
}
$('btn-reconectar').onclick = reconectar;
$('btn-queda-trocar').onclick = () => { if (mesa) mesa.desconectar(); mesa = null; abrirConectar(); };
// Tocar na bolinha de status também reconecta.
$('status-bolinha').onclick = () => { if (mesa && !mesa.treino && mesa.status !== 'conectado') reconectar(); };
// O Wi-Fi voltou? Reconecta na hora, sem esperar a próxima tentativa.
Rede.aoVoltarWifi(() => { if (mesa && !mesa.treino && mesa.status === 'reconectando') setTimeout(() => mesa && mesa.reconectarAgora(), 300); });
// Voltou para o app (tela ligou de novo)? Se a conexão caiu nesse meio-tempo, tenta já.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && mesa && !mesa.treino && mesa.status === 'reconectando') mesa.reconectarAgora();
});

/* ---------- Botões antigos (continuam funcionando pelo menu) ---------- */

$('btn-trocar-mesa').onclick = () => {
  if (mesa) mesa.desconectar();
  mesa = null;
  abrirConectar();
};

$('btn-tecnico').onclick = () => abrirTecnico();

/* =====================================================================
   MESA DE TREINO — o celular vira uma Ui24R de mentira (treino.js)
   Toca uma música e mistura o AUX da tela no fone. Não usa Wi-Fi e não
   mexe em nada da igreja; as cenas do treino ficam separadas.
   ===================================================================== */
function retornoDeTreino() {
  const m = perfil && perfil.musico;
  return { nome: (m && m.nome) || '', email: '__treino', aux: Number(m && m.aux) || 1, canais: mesa.todosCanais(), master: true, reverb: true };
}
async function abrirTreino() {
  tentativa++;
  if (mesa) mesa.desconectar();
  const nova = new MesaTreino();
  nova.reverbFx = Number(perfil && perfil.reverbFx) || 4;
  nova.prepararAudio();                       // precisa ser já no toque do botão
  mesa = nova;
  nova.aoMudar(aoMudarNaMesa);
  nova.aoTrocarMusica = () => { if (mesa === nova && $('tela-mix').classList.contains('ativa')) abrirMix(retornoDeTreino()); };
  $('erro-conexao').textContent = '';
  $('auto-texto').textContent = 'Preparando a mesa de treino…';
  $('auto-conexao').classList.remove('escondido');
  try {
    await nova.conectar();
  } catch (e) {
    $('auto-conexao').classList.add('escondido');
    if (mesa === nova) mesa = null;
    $('erro-conexao').textContent = 'Não consegui abrir a mesa de treino (' + e.message + ').';
    return;
  }
  $('auto-conexao').classList.add('escondido');
  if (mesa !== nova) return;
  modoTeste = false;
  abrirMix(retornoDeTreino());
  toast('Coloque o fone. Mexa nos volumes e ouça a diferença.');
}
function mostrarTreino() {
  const t = !!(mesa && mesa.treino);
  $('aviso-treino').classList.toggle('escondido', !t);
  if (!t) return;
  $('tr-titulo').textContent = modoDemo ? 'Demonstração' : 'Mesa de treino';
  $('tr-sair').textContent = 'Sair';
  $('tr-sair').title = modoDemo ? 'Sair da demonstração' : 'Sair do treino';
  $('tr-musica').textContent = mesa.musica ? mesa.musica.nome : '';
  $('tr-tocar').innerHTML = icone(mesa.tocando ? 'pausa' : 'tocar');
  $('tr-tocar').setAttribute('aria-label', mesa.tocando ? 'Pausar' : 'Tocar');
}
$('btn-treino').onclick = abrirTreino;
// Apagou a tela ou saiu do app: o treino pausa (não fica tocando escondido).
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' && mesa && mesa.treino && mesa.tocando) { mesa.pausar(); mostrarTreino(); }
});
$('tr-tocar').onclick = () => {
  if (!mesa || !mesa.treino) return;
  if (mesa.tocando) mesa.pausar(); else mesa.continuar();
  mostrarTreino();
};
$('tr-sair').onclick = () => { if (mesa) mesa.desconectar(); mesa = null; abrirConectar(); };
$('tr-musica-btn').onclick = () => {
  if (!mesa || !mesa.treino) return;
  abrirFolha('Música do treino', (c) => {
    const b1 = mk('button', 'btn grande', 'Música de treino (gerada no app)');
    b1.onclick = () => { fecharFolha(); mesa.trocarMusica(gerarMusicaTreino()); };
    if (musicaIncluida) {
      const b0 = mk('button', 'btn grande', musicaIncluida.nome);
      b0.onclick = () => { fecharFolha(); mesa.trocarMusica(musicaIncluida); };
      c.append(b0);
    }
    c.append(b1);
    c.append(mk('p', 'dica', 'Bateria, baixo, violão, guitarra, teclado (estéreo), voz, back e click. Tom G, 90 BPM, verso e refrão.'));
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'audio/*,.mp3,.wav,.m4a,.ogg'; inp.multiple = true; inp.style.display = 'none';
    const b2 = mk('button', 'btn grande', 'Usar faixas do celular…');
    b2.onclick = () => inp.click();
    const msg = mk('p', 'dica', 'Escolha vários arquivos de uma vez, um por instrumento (ex.: as faixas do Multitrack baixadas do Drive). Cada arquivo vira um canal. Usa o primeiro 1min30.');
    inp.onchange = async () => {
      if (!inp.files || !inp.files.length) return;
      msg.textContent = 'Lendo ' + inp.files.length + ' arquivo(s)…';
      b1.disabled = b2.disabled = true;
      try {
        const m = await lerFaixasTreino(inp.files);
        fecharFolha();
        await mesa.trocarMusica(m);
      } catch (e) {
        msg.textContent = 'Não consegui ler esses arquivos (' + (e.message || e) + '). Use MP3 ou WAV.';
        b1.disabled = b2.disabled = false;
      }
    };
    c.append(b2, inp, msg);
  });
};


/* =====================================================================
   MODO DEMONSTRAÇÃO — para testar o app sem conta, sem igreja e sem mesa
   (testadores e a revisão da Apple/TestFlight). Na tela de entrar:
       e-mail  demo   (ou demo@umsocorpo.app.br)
       senha   demo
   Abre a mesa de treino (treino.js) com um retorno de exemplo no AUX 1.
   Não fala com o servidor, não guarda sessão nem e-mail e não deixa
   conectar em mesa de verdade. Fechar o app ou tocar em Sair volta ao login.
   ===================================================================== */
function ehDemo(email, senha) { return (email === 'demo' || email === 'demo@umsocorpo.app.br') && senha === 'demo'; }
function entrarDemo() {
  modoDemo = true;
  perfil = {
    ministerioId: '__demo', tecnico: false, musicos: [], reverbFx: 4,
    musico: { nome: 'Demonstração', aux: 1, canais: [], master: true, reverb: true }
  };
  $('login-senha').value = '';
  $('login-email').value = '';
  msgLogin('Abrindo a demonstração…', true);
  const p = abrirTreino();   // chamado direto no toque (o áudio precisa disso)
  p.then(() => {
    if (mesa && mesa.treino) { msgLogin(''); toast('Demonstração: uma mesa de mentira tocando uma música. Coloque o fone e mexa à vontade.'); return; }
    const erro = $('erro-conexao').textContent;
    sairDemo();
    msgLogin('Não consegui abrir a demonstração. ' + erro);
  });
}
function sairDemo() {
  if (mesa) mesa.desconectar();
  mesa = null;
  modoDemo = false;
  perfil = Conta.perfil;   // sem conta: null
  abrirLogin();
}

/* ---------- Não deixar a tela apagar durante o culto ---------- */

let travaTela = null;
async function manterTelaLigada() {
  try { if ('wakeLock' in navigator) travaTela = await navigator.wakeLock.request('screen'); } catch (e) {}
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if ($('tela-mix').classList.contains('ativa') || Gravador.gravando) manterTelaLigada();
  if ($('tela-mix').classList.contains('ativa')) iniciarMedidores();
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
  if (Ponte.visitante) { Ponte.iniciarVisitante(); return; }
  salvarConfig();   // grava a conversão da versão antiga (ultimoIp -> mesas salvas)
  if (!Conta.logado()) { abrirLogin(); return; }
  mostrarQuem();
  abrirConectar();
  tentarEnviarPendente();
  // Já tem a configuração guardada? Conecta na última mesa na hora, sem esperar a internet.
  if (perfil) conectarSozinho();
  // Atualiza o perfil em segundo plano (sem internet, segue com o guardado).
  carregarPerfil(false).then((ok) => { if (ok) conectarSozinho(); });
})();
