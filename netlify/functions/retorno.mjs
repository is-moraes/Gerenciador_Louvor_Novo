/*
 * Um Só Corpo — login e configuração do app "Meu Retorno" (mesa Soundcraft Ui24R)
 * Endereço: /api/retorno   (o app chama aqui)
 *
 * O app não usa o SDK do Firebase: esta função faz o login (Firebase Authentication)
 * e lê/grava no Firestore COM O LOGIN DA PRÓPRIA PESSOA — quem decide o que ela pode
 * ver ou mudar continuam sendo as regras do Firestore.
 *
 * Ações (POST JSON):
 *   { acao:'entrar',   email, senha }              → { sessao } ou { naoVerificado:true }
 *   { acao:'criar',    email, senha }              → { criado:true }  (manda o e-mail de confirmação)
 *   { acao:'esqueci',  email }                     → { ok:true }      (manda o e-mail para trocar a senha)
 *   { acao:'renovar',  refreshToken }              → { sessao }
 *   { acao:'perfil',   idToken }                   → { ministerioId, nome, musico, tecnico, musicos, reverbFx }
 *   { acao:'enviarCanais', idToken, ministerioId, modelo, canais, auxes } → { ok:true }
 */

const PROJETO = 'ministerio-de-louvor-e2eb3';
const CHAVE = 'AIzaSyASRX7kZJUmp7jfx_C7buYnLfpz0reby4E';   // chave pública do Firebase (a mesma do site)
const SITE = 'https://louvo-gerent.netlify.app/';
const DOCS = `https://firestore.googleapis.com/v1/projects/${PROJETO}/databases/(default)/documents`;

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (dados, status = 200) => new Response(JSON.stringify(dados), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } });

const MSGS = {
  EMAIL_NOT_FOUND: 'E-mail ou senha incorretos.',
  INVALID_PASSWORD: 'E-mail ou senha incorretos.',
  INVALID_LOGIN_CREDENTIALS: 'E-mail ou senha incorretos.',
  USER_DISABLED: 'Esta conta foi desativada.',
  EMAIL_EXISTS: 'Este e-mail já tem senha. Use "Entrar" (ou "Esqueci a senha").',
  WEAK_PASSWORD: 'Senha fraca: use pelo menos 6 caracteres.',
  INVALID_EMAIL: 'E-mail inválido.',
  TOO_MANY_ATTEMPTS_TRY_LATER: 'Muitas tentativas. Espere alguns minutos e tente de novo.',
  TOKEN_EXPIRED: 'Sua sessão expirou. Entre de novo.',
  INVALID_REFRESH_TOKEN: 'Sua sessão expirou. Entre de novo.',
  INVALID_ID_TOKEN: 'Sua sessão expirou. Entre de novo.',
  USER_NOT_FOUND: 'Sua sessão expirou. Entre de novo.',
};
function msgGoogle(d, padrao) {
  const m = String((d && d.error && d.error.message) || '').split(' ')[0].split(':')[0];
  return MSGS[m] || padrao || ('Erro no login (' + (m || 'desconhecido') + ').');
}

async function auth(caminho, corpo) {
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/${caminho}?key=${CHAVE}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Referer: SITE }, body: JSON.stringify(corpo)
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw [r.status === 400 ? 400 : 502, msgGoogle(d)];
  return d;
}

/* ── Firestore pela API REST, com o login da pessoa ── */
function valor(f) {
  if (!f) return undefined;
  if ('stringValue' in f) return f.stringValue;
  if ('booleanValue' in f) return f.booleanValue;
  if ('integerValue' in f) return Number(f.integerValue);
  if ('doubleValue' in f) return f.doubleValue;
  if ('timestampValue' in f) return Date.parse(f.timestampValue);
  if ('nullValue' in f) return null;
  if ('arrayValue' in f) return (f.arrayValue.values || []).map(valor);
  if ('mapValue' in f) { const o = {}; const c = f.mapValue.fields || {}; for (const k in c) o[k] = valor(c[k]); return o; }
  return undefined;
}
function campos(doc) { const o = {}; const c = (doc && doc.fields) || {}; for (const k in c) o[k] = valor(c[k]); return o; }
function paraFirestore(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(paraFirestore) } };
  const fields = {}; for (const k in v) fields[k] = paraFirestore(v[k]); return { mapValue: { fields } };
}
async function ler(caminho, idToken) {
  const r = await fetch(`${DOCS}/${caminho}`, { headers: { Referer: SITE, ...(idToken ? { Authorization: 'Bearer ' + idToken } : {}) } });
  if (r.status === 404 || r.status === 403) return null;
  if (r.status === 401) throw [401, 'Sua sessão expirou. Entre de novo.'];
  if (!r.ok) throw [502, 'Não consegui ler os dados (' + r.status + ').'];
  return campos(await r.json());
}
async function listar(caminho, idToken) {
  const r = await fetch(`${DOCS}/${caminho}?pageSize=200`, { headers: { Referer: SITE, Authorization: 'Bearer ' + idToken } });
  if (!r.ok) return [];
  const d = await r.json();
  return (d.documents || []).map((doc) => ({ id: decodeURIComponent(doc.name.split('/').pop()), ...campos(doc) }));
}
async function gravar(caminho, idToken, dados) {
  const fields = {}; for (const k in dados) fields[k] = paraFirestore(dados[k]);
  const r = await fetch(`${DOCS}/${caminho}`, {
    method: 'PATCH', headers: { Referer: SITE, Authorization: 'Bearer ' + idToken, 'Content-Type': 'application/json' }, body: JSON.stringify({ fields })
  });
  if (r.status === 403) throw [403, 'Sem permissão. Só o líder ou quem tem a área "Mesa de som" pode fazer isso.'];
  if (!r.ok) throw [502, 'Não consegui gravar (' + r.status + ').'];
}

function sessaoDe(d) {
  return { idToken: d.idToken || d.id_token, refreshToken: d.refreshToken || d.refresh_token, expiraEm: Date.now() + (Number(d.expiresIn || d.expires_in || 3600) - 120) * 1000, email: String(d.email || '').toLowerCase(), uid: d.localId || d.user_id };
}

export default async (req) => {
  if (req.method === 'OPTIONS') return new Response('', { headers: CORS });
  if (req.method !== 'POST') return json({ erro: 'Use POST.' }, 405);
  let p; try { p = await req.json(); } catch (e) { return json({ erro: 'Pedido inválido.' }, 400); }
  const email = String(p.email || '').trim().toLowerCase();

  try {
    if (p.acao === 'entrar') {
      if (!email || !p.senha) throw [400, 'Preencha o e-mail e a senha.'];
      const d = await auth('accounts:signInWithPassword', { email, password: String(p.senha), returnSecureToken: true });
      const info = await auth('accounts:lookup', { idToken: d.idToken });
      const u = info.users && info.users[0];
      /* o líder do ministério (conta criada pelo admin) entra sem precisar confirmar o e-mail */
      const ehLider = !!(u && !u.emailVerified && (await ler(`lideres/${d.localId}`, d.idToken).catch(() => null)));
      if (!u || (!u.emailVerified && !ehLider)) {
        await auth('accounts:sendOobCode', { requestType: 'VERIFY_EMAIL', idToken: d.idToken }).catch(() => {});
        return json({ naoVerificado: true, email });
      }
      return json({ sessao: sessaoDe(d) });
    }

    if (p.acao === 'criar') {
      if (!email || !p.senha) throw [400, 'Preencha o e-mail e a senha.'];
      if (String(p.senha).length < 6) throw [400, 'A senha precisa ter pelo menos 6 caracteres.'];
      const d = await auth('accounts:signUp', { email, password: String(p.senha), returnSecureToken: true });
      await auth('accounts:sendOobCode', { requestType: 'VERIFY_EMAIL', idToken: d.idToken }).catch(() => {});
      return json({ criado: true, email });
    }

    if (p.acao === 'esqueci') {
      if (!email) throw [400, 'Digite o seu e-mail.'];
      await auth('accounts:sendOobCode', { requestType: 'PASSWORD_RESET', email }).catch(() => {});
      return json({ ok: true });   // não diz se o e-mail existe
    }

    if (p.acao === 'renovar') {
      if (!p.refreshToken) throw [401, 'Sua sessão expirou. Entre de novo.'];
      const r = await fetch(`https://securetoken.googleapis.com/v1/token?key=${CHAVE}`, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: SITE },
        body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(p.refreshToken)
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw [401, msgGoogle(d, 'Sua sessão expirou. Entre de novo.')];
      const info = await auth('accounts:lookup', { idToken: d.id_token });
      const u = info.users && info.users[0];
      return json({ sessao: { ...sessaoDe(d), email: String((u && u.email) || '').toLowerCase() } });
    }

    if (p.acao === 'perfil' || p.acao === 'enviarCanais') {
      if (!p.idToken) throw [401, 'Sua sessão expirou. Entre de novo.'];
      const info = await auth('accounts:lookup', { idToken: p.idToken }).catch(() => { throw [401, 'Sua sessão expirou. Entre de novo.']; });
      const u = info.users && info.users[0];
      if (!u) throw [401, 'Sua sessão expirou. Entre de novo.'];
      const meuEmail = String(u.email || '').toLowerCase(), uid = u.localId;
      const tok = p.idToken;

      if (p.acao === 'enviarCanais') {
        const mid = String(p.ministerioId || '');
        if (!/^[A-Za-z0-9_-]{1,128}$/.test(mid)) throw [400, 'Ministério inválido.'];
        const canais = (Array.isArray(p.canais) ? p.canais : []).slice(0, 80).map((c) => ({ id: String(c.id).slice(0, 12), nome: String(c.nome || '').slice(0, 40) }));
        const auxes = (Array.isArray(p.auxes) ? p.auxes : []).slice(0, 20).map((a) => ({ n: Number(a.n) || 0, nome: String(a.nome || '').slice(0, 40), par: a.par ? Number(a.par) : 0 }));
        await gravar(`ministerios/${mid}/retorno/canais`, tok, { modelo: String(p.modelo || '').slice(0, 10), canais, auxes, em: Date.now(), por: meuEmail });
        return json({ ok: true, canais: canais.length, auxes: auxes.length });
      }

      /* perfil: de qual ministério, se é músico (e o retorno dele) e se é técnico */
      const lid = await ler(`lideres/${uid}`, tok);
      if (!u.emailVerified && !lid) throw [403, 'Confirme o seu e-mail antes de entrar (veja o link que enviamos).'];
      let mid = null;
      const conv = await ler(`retorno_convites/${encodeURIComponent(meuEmail)}`, tok);
      if (conv && conv.ministerioId && !u.emailVerified) {
        /* Foi cadastrado como músico, mas o e-mail ainda não foi confirmado: sem isso a mesa
           não libera o retorno dele. Manda o link de confirmação e explica. */
        await auth('accounts:sendOobCode', { requestType: 'VERIFY_EMAIL', idToken: tok }).catch(() => {});
        throw [403, 'Você foi cadastrado no retorno, mas precisa confirmar o seu e-mail. Enviamos um link para ' + meuEmail + ' (veja também o spam). Depois de confirmar, toque em Sair e entre de novo.'];
      }
      if (conv && conv.ministerioId) mid = conv.ministerioId;
      if (!mid && lid && lid.ministerioId) mid = lid.ministerioId;
      if (!mid) { const ce = await ler(`convites/${encodeURIComponent(meuEmail)}`, tok); if (ce && ce.ministerioId) mid = ce.ministerioId; }
      if (!mid) throw [404, 'Seu e-mail ainda não foi cadastrado no retorno. Peça ao responsável pela mesa para cadastrar você no gerenciador.'];

      const min = await ler(`ministerios/${mid}`, null) || {};
      if (min.ativo !== true || !(min.expiracao > Date.now())) throw [403, 'O plano deste ministério está inativo ou vencido. Fale com o líder.'];
      if (min.recursos && min.recursos.retorno === false) throw [403, 'O plano deste ministério não inclui o app Meu Retorno. Fale com o líder.'];
      let tecnico = min.liderUid === uid;
      if (!tecnico) { const ac = await ler(`ministerios/${mid}/acessos/${encodeURIComponent(meuEmail)}`, tok); tecnico = !!(ac && ac.permissoes && ac.permissoes.mesa === true); }
      const musico = await ler(`ministerios/${mid}/retorno_musicos/${encodeURIComponent(meuEmail)}`, tok);
      let musicos = [];
      if (tecnico) musicos = (await listar(`ministerios/${mid}/retorno_musicos`, tok)).map((m) => ({ email: m.id, nome: m.nome, aux: m.aux, canais: m.canais, master: m.master !== false, reverb: m.reverb !== false }));
      if (!tecnico && !musico) throw [404, 'Seu e-mail ainda não foi cadastrado no retorno. Peça ao responsável pela mesa para cadastrar você no gerenciador.'];
      return json({
        ministerioId: mid, email: meuEmail,
        musico: musico ? { nome: musico.nome || '', aux: Number(musico.aux) || null, canais: Array.isArray(musico.canais) ? musico.canais : [], master: musico.master !== false, reverb: musico.reverb !== false } : null,
        reverbFx: [1, 2, 3, 4].includes(Number(min.retorno && min.retorno.reverbFx)) ? Number(min.retorno.reverbFx) : 0,
        tecnico, musicos, atualizadoEm: Date.now()
      });
    }

    return json({ erro: 'Ação desconhecida.' }, 400);
  } catch (e) {
    if (Array.isArray(e)) return json({ erro: e[1] }, e[0]);
    console.error(e);
    return json({ erro: 'Erro inesperado. Tente de novo.' }, 500);
  }
};

export const config = { path: '/api/retorno' };
