/* =====================================================================
   ministerio.js — conta do músico/técnico no Um Só Corpo
   ---------------------------------------------------------------------
   O login é feito pela função do site (/api/retorno), que conversa com o
   Firebase. Quem pode ver/mudar o quê continua decidido pelas regras do
   Firestore — o app só mostra o que a conta da pessoa pode ler.

   Fica guardado no aparelho (para funcionar SEM internet no Wi-Fi da mesa):
     meuRetorno.sessao  -> { idToken, refreshToken, expiraEm, email }
     meuRetorno.perfil  -> { ministerioId, musico:{nome,aux,canais,master}, tecnico, musicos:[...] }
   ===================================================================== */

// Endereço do site (troque aqui quando mudar para umsocorpo.app.br)
const API_RETORNO = 'https://louvo-gerent.netlify.app/api/retorno';
const CHAVE_SESSAO = 'meuRetorno.sessao';
const CHAVE_PERFIL = 'meuRetorno.perfil';

function lerGuardado(chave) { try { return JSON.parse(localStorage.getItem(chave) || 'null'); } catch (e) { return null; } }
function guardar(chave, v) { try { if (v == null) localStorage.removeItem(chave); else localStorage.setItem(chave, JSON.stringify(v)); } catch (e) {} }

class SemInternet extends Error {}

async function chamarApi(corpo, tempoMs = 12000) {
  const controle = new AbortController();
  const timer = setTimeout(() => controle.abort(), tempoMs);
  let r;
  try {
    // Preso no Wi-Fi da mesa? Esta chamada sai pelos dados móveis (ver rede.js).
    r = await Rede.comInternet(() => fetch(API_RETORNO, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo), signal: controle.signal }));
  } catch (e) {
    throw new SemInternet('Sem internet.');
  } finally { clearTimeout(timer); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(d.erro || ('Erro ' + r.status)); e.status = r.status; throw e; }
  return d;
}

const Conta = {
  get sessao() { return lerGuardado(CHAVE_SESSAO); },
  get perfil() { return lerGuardado(CHAVE_PERFIL); },
  logado() { return !!(this.sessao && this.sessao.refreshToken); },

  async entrar(email, senha) {
    const d = await chamarApi({ acao: 'entrar', email, senha });
    if (d.naoVerificado) return d;
    guardar(CHAVE_SESSAO, d.sessao);
    return d;
  },
  criar(email, senha) { return chamarApi({ acao: 'criar', email, senha }); },
  esqueci(email) { return chamarApi({ acao: 'esqueci', email }); },

  sair() { guardar(CHAVE_SESSAO, null); guardar(CHAVE_PERFIL, null); },

  // Devolve um idToken válido (renova pela internet quando venceu).
  async token() {
    const s = this.sessao;
    if (!s) throw Object.assign(new Error('Entre de novo.'), { status: 401 });
    if (s.idToken && s.expiraEm > Date.now()) return s.idToken;
    const d = await chamarApi({ acao: 'renovar', refreshToken: s.refreshToken });
    guardar(CHAVE_SESSAO, Object.assign({}, s, d.sessao));
    return d.sessao.idToken;
  },

  // Busca o perfil na internet e guarda. Sem internet, devolve o guardado.
  async atualizarPerfil() {
    try {
      const p = await chamarApi({ acao: 'perfil', idToken: await this.token() });
      guardar(CHAVE_PERFIL, p);
      return { perfil: p, online: true };
    } catch (e) {
      if (e instanceof SemInternet && this.perfil) return { perfil: this.perfil, online: false };
      throw e;
    }
  },

  async enviarCanais(dados) {
    const p = this.perfil;
    return chamarApi(Object.assign({ acao: 'enviarCanais', idToken: await this.token(), ministerioId: p && p.ministerioId }, dados));
  },
};
