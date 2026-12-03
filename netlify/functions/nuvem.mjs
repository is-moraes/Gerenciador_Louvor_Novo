/*
 * Um Só Corpo — separação de faixas "Na nuvem" (Replicate / Demucs)
 * Endereço: /api/nuvem   (o separador.html chama aqui)
 *
 * Variáveis no Netlify (Site configuration → Environment variables):
 *   REPLICATE_API_TOKEN   (obrigatória) chave secreta do Replicate — só existe aqui, nunca no site
 *   LIMITE_NUVEM          (opcional) separações por igreja por mês. Padrão: 20
 *   REPLICATE_VERSAO      (opcional) versão do modelo ryan5453/demucs
 *   MVSEP_API_TOKEN       (opcional) chave do MVSep — liga a opção "separar o violão da guitarra" (6 faixas)
 *
 * Custo na cota do mês: normal = 1 · alta qualidade = 3 · violão separado = +1
 *
 * Ações (POST JSON):
 *   { acao:'cota',    idToken, ministerioId }                       → { usados, limite, restantes }
 *   { acao:'iniciar', idToken, ministerioId, audioUrl, modelo, alta, violao } → { id, restantes }
 *   { acao:'status',  idToken, ministerioId, id }                    → { status, faixas:{nome:url}, erro }
 *   { acao:'baixar',  idToken, ministerioId, id, faixa }             → arquivo MP3 (se o navegador não puder baixar direto)
 */
import { getStore } from '@netlify/blobs';

const PROJETO = 'ministerio-de-louvor-e2eb3';
const FIREBASE_KEY = 'AIzaSyASRX7kZJUmp7jfx_C7buYnLfpz0reby4E';      // chave pública do Firebase (a mesma do site)
const SITE = 'https://louvo-gerent.netlify.app/';
const VERSAO = process.env.REPLICATE_VERSAO || '5a7041cc9b82e5a558fea6b3d7b12dea89625e89da33f0447bd727c2d0ab9e77';
const LIMITE = parseInt(process.env.LIMITE_NUVEM || '20', 10);
const MODELOS = { '4': 'htdemucs', '6': 'htdemucs_6s' };
const CUSTO_ALTA = 3;      // htdemucs_ft + 2 passadas ≈ 3x o custo do normal
const MVSEP = 'https://mvsep.com/api/separation/';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (dados, status = 200) => new Response(JSON.stringify(dados), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } });
const erro = (msg, status = 400) => json({ erro: msg }, status);

function mesAtual() {
  const d = new Date(Date.now() - 3 * 3600 * 1000);   // horário de Brasília
  return d.toISOString().slice(0, 7);
}

/* confere o login do líder (token do Firebase) */
async function verificarLogin(idToken) {
  if (!idToken) throw [401, 'Faça login de novo no gerenciador e abra o separador pelo botão.'];
  const r = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + FIREBASE_KEY, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Referer: SITE }, body: JSON.stringify({ idToken })
  });
  const d = await r.json().catch(() => ({}));
  const u = d.users && d.users[0];
  if (!r.ok || !u) throw [401, 'Seu login expirou. Volte ao gerenciador e clique em "Separar faixas" de novo.'];
  return { uid: u.localId, email: String(u.email || '').toLowerCase(), verificado: u.emailVerified === true };
}

function valor(f) {
  if (!f) return undefined;
  if ('stringValue' in f) return f.stringValue;
  if ('booleanValue' in f) return f.booleanValue;
  if ('integerValue' in f) return Number(f.integerValue);
  if ('doubleValue' in f) return f.doubleValue;
  if ('timestampValue' in f) return Date.parse(f.timestampValue);
  if ('mapValue' in f) { const o = {}; const c = f.mapValue.fields || {}; for (const k in c) o[k] = valor(c[k]); return o; }
  return undefined;
}

/* confere se é o líder daquele ministério, se está em dia e se tem o recurso */
async function verificarMinisterio(usuario, ministerioId, idToken) {
  const uid = usuario.uid;
  if (!ministerioId || !/^[A-Za-z0-9_-]{1,128}$/.test(ministerioId)) throw [400, 'Ministério inválido.'];
  const r = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJETO}/databases/(default)/documents/ministerios/${ministerioId}`, { headers: { Referer: SITE } });
  if (!r.ok) throw [404, 'Ministério não encontrado.'];
  const doc = await r.json(); const f = doc.fields || {};
  if (valor(f.liderUid) !== uid) {
    /* pessoa da equipe: precisa ter a área Multitrack liberada pelo líder e o e-mail confirmado */
    let ok = false;
    if (usuario.email && usuario.verificado) {
      const ra = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJETO}/databases/(default)/documents/ministerios/${ministerioId}/acessos/${encodeURIComponent(usuario.email)}`,
        { headers: { Referer: SITE, Authorization: 'Bearer ' + idToken } });
      if (ra.ok) { const ac = await ra.json(); const pm = valor((ac.fields || {}).permissoes) || {}; ok = pm.multitrack === true; }
    }
    if (!ok) throw [403, 'Só o líder ou quem tem a área Multitrack liberada pode usar a separação na nuvem.'];
  }
  if (valor(f.ativo) !== true || !(valor(f.expiracao) > Date.now())) throw [403, 'O plano deste ministério está inativo ou vencido.'];
  const recursos = valor(f.recursos) || {};
  if (recursos.separador !== true) throw [403, 'O plano deste ministério não inclui o Multitrack.'];
  if (recursos.nuvem === false) throw [403, 'O plano deste ministério não inclui a separação na nuvem.'];
  const limite = Number.isFinite(recursos.nuvemLimite) ? recursos.nuvemLimite : LIMITE;   // o admin pode mudar por igreja
  return { limite };
}

async function replicate(caminho, opcoes = {}) {
  const r = await fetch('https://api.replicate.com/v1/' + caminho, {
    ...opcoes, headers: { Authorization: 'Bearer ' + process.env.REPLICATE_API_TOKEN, 'Content-Type': 'application/json', ...(opcoes.headers || {}) }
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw [502, 'O serviço de separação recusou o pedido (' + (d.detail || d.title || r.status) + ').'];
  return d;
}

const NOMES = { vocals: 'voz', drums: 'bateria', bass: 'baixo', guitar: 'guitarra', piano: 'piano', other: 'outros' };
function faixasDaSaida(saida) {
  const out = {};
  if (saida && typeof saida === 'object' && !Array.isArray(saida)) {
    for (const k in saida) if (saida[k] && NOMES[k]) out[NOMES[k]] = saida[k];
  } else if (Array.isArray(saida)) {
    for (const u of saida) { const m = /\/(vocals|drums|bass|guitar|piano|other)\.[a-z0-9]+(\?|$)/i.exec(String(u)); if (m) out[NOMES[m[1].toLowerCase()]] = u; }
  }
  return out;
}

/* MVSep: violão (acoustic-guitar) × guitarra (o resto da faixa de guitarra) */
async function etapaViolao(dono, id, urlGuitarra, store) {
  if (dono.mvFaixas) return { pronto: true, faixas: dono.mvFaixas };
  if (dono.mvFalhou) return { pronto: true, faixas: {}, aviso: dono.mvFalhou };
  const salvar = () => store.setJSON(`pred/${id}`, dono);
  const desistir = async (msg) => {
    dono.mvFalhou = 'Não deu para separar o violão (' + msg + '). A guitarra veio junto com o violão.';
    /* devolve o +1 do violão na cota */
    if (dono.chaveUso && !dono.devolvidoViolao) {
      const u2 = (await store.get(dono.chaveUso, { type: 'json' })) || { qtd: 0, itens: [] };
      u2.qtd = Math.max(0, u2.qtd - 1); await store.setJSON(dono.chaveUso, u2); dono.devolvidoViolao = true;
    }
    await salvar(); return { pronto: true, faixas: {}, aviso: dono.mvFalhou };
  };
  try {
    if (!dono.mvHash) {
      const f = new FormData();
      f.append('api_token', process.env.MVSEP_API_TOKEN);
      f.append('url', urlGuitarra);
      f.append('remote_type', 'direct');
      f.append('sep_type', '66');          // MVSep Acoustic Guitar (acoustic-guitar, other)
      f.append('add_opt2', '0');           // a entrada já é só a guitarra
      f.append('output_format', '0');      // MP3 320 kbps
      const r = await fetch(MVSEP + 'create', { method: 'POST', body: f });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success || !d.data || !d.data.hash) return desistir((d.data && d.data.message) || ('HTTP ' + r.status));
      dono.mvHash = d.data.hash; dono.mvEm = Date.now(); await salvar();
      return { pronto: false };
    }
    const r = await fetch(MVSEP + 'get?hash=' + encodeURIComponent(dono.mvHash));
    const d = await r.json().catch(() => ({}));
    if (d.status === 'failed' || d.status === 'not_found') return desistir((d.data && d.data.message) || d.status);
    if (d.status !== 'done') {
      if (Date.now() - (dono.mvEm || 0) > 15 * 60 * 1000) return desistir('demorou demais');
      return { pronto: false };
    }
    const arquivos = (d.data && d.data.files) || [];
    const out = {};
    for (const a of arquivos) {
      const u = String(a.url || '').replace(/\\\//g, '/'), nome = String(a.download || a.type || u);
      if (/acoustic/i.test(nome)) out['violão'] = u;
      else if (/other|instrum/i.test(nome)) out.guitarra = u;
    }
    if (!out['violão']) return desistir('o serviço não devolveu o violão');
    dono.mvFaixas = out; await salvar();
    return { pronto: true, faixas: out };
  } catch (e) {
    return desistir('erro de conexão');
  }
}

export default async (req) => {
  if (req.method === 'OPTIONS') return new Response('', { headers: CORS });
  if (req.method !== 'POST') return erro('Use POST.', 405);
  if (!process.env.REPLICATE_API_TOKEN) return erro('A separação na nuvem ainda não foi configurada (falta a chave do Replicate no Netlify).', 503);

  let p; try { p = await req.json(); } catch (e) { return erro('Pedido inválido.'); }
  const store = getStore('usc-nuvem');

  try {
    const usuario = await verificarLogin(p.idToken);
    const { limite } = await verificarMinisterio(usuario, p.ministerioId, p.idToken);
    const chaveUso = `uso/${p.ministerioId}/${mesAtual()}`;
    const uso = (await store.get(chaveUso, { type: 'json' })) || { qtd: 0, itens: [] };

    if (p.acao === 'cota') return json({ usados: uso.qtd, limite, restantes: Math.max(0, limite - uso.qtd), alta: true, custoAlta: CUSTO_ALTA, violao: !!process.env.MVSEP_API_TOKEN });

    if (p.acao === 'iniciar') {
      const seis = p.modelo === '6';
      const alta = !seis && p.alta === true;                       // não existe versão "ft" do modelo de 6 faixas
      const violao = seis && p.violao === true && !!process.env.MVSEP_API_TOKEN;
      const custo = (alta ? CUSTO_ALTA : 1) + (violao ? 1 : 0);
      if (uso.qtd >= limite) throw [429, `Vocês já usaram as ${limite} separações na nuvem deste mês. Use a opção "No meu computador" ou aguarde o próximo mês.`];
      if (uso.qtd + custo > limite) throw [429, `Esta separação conta como ${custo} e restam só ${limite - uso.qtd} este mês. Desmarque "Alta qualidade"/"violão" ou use "No meu computador".`];
      const url = String(p.audioUrl || '');
      if (!/^https:\/\/(drive\.usercontent\.google\.com|drive\.google\.com)\//.test(url)) throw [400, 'Endereço do áudio inválido.'];
      /* confere se o Google entrega o arquivo para quem não está logado (senão a nuvem não consegue ler) */
      const teste = await fetch(url, { headers: { Range: 'bytes=0-63' }, redirect: 'follow' }).catch(() => null);
      const tipo = teste ? (teste.headers.get('content-type') || '') : '';
      if (!teste || !teste.ok || /text\/html/i.test(tipo)) throw [400, 'A nuvem não conseguiu ler o áudio no Drive. Confira se a pasta Multitracks continua liberada para "qualquer pessoa com o link".'];
      try { teste.body && teste.body.cancel(); } catch (e) {}

      const pred = await replicate('predictions', {
        method: 'POST',
        body: JSON.stringify({ version: VERSAO, input: {
          audio: url, model: alta ? 'htdemucs_ft' : (MODELOS[p.modelo] || 'htdemucs'),
          output_format: 'mp3', mp3_bitrate: 320, clip_mode: 'rescale',
          ...(alta ? { shifts: 2, overlap: 0.25 } : {})
        } })
      });
      uso.qtd += custo; uso.itens.push({ id: pred.id, em: Date.now(), modelo: p.modelo, alta, violao, custo, musica: String(p.musica || '').slice(0, 120) });
      await store.setJSON(chaveUso, uso);
      await store.setJSON(`pred/${pred.id}`, { ministerioId: p.ministerioId, em: Date.now(), chaveUso, custo, violao });
      return json({ id: pred.id, restantes: Math.max(0, limite - uso.qtd) });
    }

    if (p.acao === 'status' || p.acao === 'baixar') {
      if (!p.id || !/^[a-z0-9]+$/i.test(p.id)) throw [400, 'Pedido inválido.'];
      const dono = await store.get(`pred/${p.id}`, { type: 'json' });
      if (!dono || dono.ministerioId !== p.ministerioId) throw [403, 'Esta separação não pertence ao seu ministério.'];
      const pred = await replicate('predictions/' + p.id);
      let faixas = faixasDaSaida(pred.output);
      let status = pred.status, etapa = null, aviso = null;

      /* se a nuvem falhar, a separação não conta na cota */
      if ((pred.status === 'failed' || pred.status === 'canceled') && !dono.devolvido && dono.chaveUso) {
        const u2 = (await store.get(dono.chaveUso, { type: 'json' })) || { qtd: 0, itens: [] };
        u2.qtd = Math.max(0, u2.qtd - (dono.custo || 1)); await store.setJSON(dono.chaveUso, u2);
        dono.devolvido = true; await store.setJSON(`pred/${p.id}`, dono);
      }

      /* 2ª etapa (opcional): separar o violão da guitarra no MVSep, usando a faixa "guitarra" do Demucs */
      if (pred.status === 'succeeded' && dono.violao && faixas.guitarra) {
        const r = await etapaViolao(dono, p.id, faixas.guitarra, store);
        if (r.pronto) { faixas = { ...faixas, ...r.faixas }; aviso = r.aviso || null; }
        else { status = 'processing'; etapa = 'violao'; }
      }

      if (p.acao === 'status') {
        return json({ status, etapa, aviso, faixas, erro: pred.status === 'failed' ? String(pred.error || 'falhou').slice(0, 300) : null, tempo: pred.metrics && pred.metrics.predict_time });
      }
      const u = faixas[p.faixa];
      if (!u) throw [404, 'Faixa não encontrada.'];
      const arq = await fetch(u);
      if (!arq.ok) throw [502, 'Não consegui baixar a faixa da nuvem.'];
      return new Response(arq.body, { headers: { ...CORS, 'Content-Type': arq.headers.get('content-type') || 'audio/mpeg', 'Cache-Control': 'no-store' } });
    }

    return erro('Ação desconhecida.');
  } catch (e) {
    if (Array.isArray(e)) return erro(e[1], e[0]);
    console.error(e);
    return erro('Erro inesperado na separação na nuvem. Tente de novo.', 500);
  }
};

export const config = { path: '/api/nuvem' };
