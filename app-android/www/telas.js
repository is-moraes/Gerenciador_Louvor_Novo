/* =====================================================================
   telas.js — as telas do retorno (abas embaixo)
   ---------------------------------------------------------------------
   Todo músico:   CANAIS (app.js) · SOM · EFEITOS
   Só o técnico:  PROTEÇÃO · SAÍDA  (só o AUX que está aberto)
                  MESA · CULTO      (muda o som da igreja; pede confirmação)
   Quem deixa ou não mexer é o mesa.js (permitido / this.tecnico): aqui é só a tela.
   O volume GERAL, a cena, o REC e o cadeado continuam visíveis em todas.
   ===================================================================== */
const Telas = (() => {
  let aba = 'canais';
  let porChave = {};          // chave da mesa -> função que atualiza a tela aberta
  let aoLista = null;         // chegou uma lista (snapshots, músicas)
  let laco = null;            // medidor da proteção
  let mesaLiberada = null;    // conexão em que o técnico já confirmou mexer no som da igreja
  let canalMesa = null, parteMesa = 'entrada';

  const ABAS = [
    { id: 'canais', nome: 'Canais' },
    { id: 'som', nome: 'Som', montar: telaSom },
    { id: 'efeitos', nome: 'Efeitos', montar: telaEfeitos },
    { id: 'protecao', nome: 'Proteção', montar: telaProtecao, tecnico: true },
    { id: 'saida', nome: 'Saída', montar: telaSaida, tecnico: true },
    { id: 'mesa', nome: 'Mesa', montar: telaMesa, tecnico: true, pa: true },
    { id: 'culto', nome: 'Culto', montar: telaCulto, tecnico: true, pa: true },
  ];

  const est = (k, padrao) => { const v = mesa.estado[k]; return v == null ? padrao : v; };
  const doAux = (campo) => mesa.chavesDoMasterAux(Number(retornoAtual.aux), campo);
  const ler = (campo, padrao) => est(doAux(campo)[0], padrao);
  const por = (campo, v) => doAux(campo).forEach((k) => mesa.enfileirar(k, v));
  const db = (x) => (x > 0.04 ? '+' : '') + (Math.abs(x) < 0.05 ? '0' : x.toFixed(1));
  const livre = (fn) => (...a) => { if (travado) return avisarTrava(); fn(...a); };

  /* ---------- Abas ---------- */
  function montar() {
    const nav = $('mx-abas');
    const lista = ABAS.filter((a) => !a.tecnico || mesa.tecnico);
    const atual = lista.find((a) => a.id === aba);
    if (!atual || (atual.pa && !mesa.treino && mesaLiberada !== mesa)) aba = 'canais';
    nav.replaceChildren(...lista.map((a) => {
      const b = mk('button', (a.id === aba ? 'sel' : '') + (a.tecnico ? ' tec' : ''), a.nome);
      b.id = 'aba-' + a.id;
      b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', a.id === aba);
      b.onclick = () => abrir(a.id);
      return b;
    }));
    desenhar();
  }
  function abrir(id) {
    const a = ABAS.find((x) => x.id === id);
    if (a.pa && !mesa.treino && mesaLiberada !== mesa) {
      if (!confirm('Esta tela muda o som da igreja e de todos os retornos. Continuar?')) return;
      mesaLiberada = mesa;
    }
    aba = id;
    montar();
    $('aba-' + id).scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function desenhar() {
    porChave = {}; aoLista = null; cancelAnimationFrame(laco);
    const a = ABAS.find((x) => x.id === aba), p = $('mix-painel');
    const rolagem = p.dataset.aba === aba ? p.scrollTop : 0;
    p.dataset.aba = aba;
    $('mix-canais').classList.toggle('escondido', !!a.montar);
    p.classList.toggle('escondido', !a.montar);
    p.replaceChildren();
    if (a.montar) { a.montar(p); p.scrollTop = rolagem; }
  }
  let timerTom = null;
  function mudou(chave) {
    if (chave === '__lista') { if (aoLista) aoLista(); return; }
    if (chave.includes('.eq.peak.')) { if (porChave.tom) { clearTimeout(timerTom); timerTom = setTimeout(() => porChave.tom && porChave.tom(), 60); } return; }
    if (porChave[chave]) porChave[chave]();
  }

  /* ---------- Fader na vertical, estilo mesa analógica ----------
     o = { nome, dica, cor, ler() -> 0..1, texto(p) -> visor, marcas: [[p, 'txt']], centro (0..1), padrao (0..1), mudar(p, inicio), chaves }
     Só anda pegando a capa; dois toques na capa voltam ao padrão. */
  function faderV(o) {
    const el = mk('div', 'fv'); if (o.cor) el.style.setProperty('--cor', o.cor);
    const visor = mk('output', 'fv-visor'), corpo = mk('div', 'fv-corpo'), escala = mk('div', 'fv-escala'), trilho = mk('div', 'fv-trilho'), luz = mk('i');
    const capa = mk('div', 'fv-capa'); capa.append(mk('i'));
    trilho.append(luz); corpo.append(escala, trilho, capa);
    const pe = mk('div', 'fv-pe'); pe.append(mk('b', '', o.nome)); if (o.dica) pe.append(mk('small', '', o.dica));
    el.append(visor, corpo, pe);
    for (const [p, t] of o.marcas || []) { const m = mk('span', p === o.centro ? 'zero' : '', t); m.style.setProperty('--p', p); escala.append(m); }
    capa.tabIndex = 0;
    capa.setAttribute('role', 'slider'); capa.setAttribute('aria-orientation', 'vertical'); capa.setAttribute('aria-label', o.nome);
    capa.setAttribute('aria-valuemin', 0); capa.setAttribute('aria-valuemax', 100);
    // Sem saber o valor atual, mexer poderia dar um salto no som: o fader fica parado.
    const semValor = () => !!o.chaves && mesa.estado[o.chaves[0]] == null;
    let pos = 0, pega = null, soltouEm = 0, tocouEm = 0;
    const mostrar = (p, texto) => {
      pos = limitar(p, 0, 1); el.style.setProperty('--p', pos);
      const c = o.centro || 0; luz.style.bottom = Math.min(pos, c) * 100 + '%'; luz.style.height = Math.abs(pos - c) * 100 + '%';
      visor.textContent = texto != null ? texto : semValor() ? '—' : o.texto(pos);
      capa.setAttribute('aria-valuenow', Math.round(pos * 100)); capa.setAttribute('aria-valuetext', visor.textContent);
    };
    const atualizar = () => { if (!pega && Date.now() - soltouEm > 300) mostrar(o.ler()); };
    const mudar = (p) => { p = limitar(p, 0, 1); o.mudar(p); mostrar(p); };
    capa.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (travado) return avisarTrava();
      if (semValor()) return toast('A mesa não informou este ajuste.');
      const agora = Date.now();
      if (o.padrao != null && agora - tocouEm < 320) { tocouEm = 0; if (o.pegar) o.pegar(); mudar(o.padrao); return; }
      tocouEm = agora;
      try { capa.setPointerCapture(e.pointerId); } catch (x) {}
      pega = { id: e.pointerId, y: e.clientY, p: pos }; if (o.pegar) o.pegar();
      el.classList.add('mexendo');
    });
    capa.addEventListener('pointermove', (e) => {
      if (!pega || e.pointerId !== pega.id) return;
      const curso = Math.max(1, trilho.clientHeight), dy = pega.y - e.clientY;
      if (Math.abs(dy) > 4) tocouEm = 0;
      const p = limitar(pega.p + dy / curso, 0, 1);
      if (Math.abs(p - pos) > 0.0005) mudar(p);
    });
    const soltar = (e) => { if (pega && e.pointerId === pega.id) { pega = null; soltouEm = Date.now(); el.classList.remove('mexendo'); } };
    capa.addEventListener('pointerup', soltar); capa.addEventListener('pointercancel', soltar);
    capa.addEventListener('keydown', livre((e) => {
      if (semValor()) return;
      const d = { ArrowUp: 0.02, ArrowRight: 0.02, ArrowDown: -0.02, ArrowLeft: -0.02 }[e.key];
      if (d) { e.preventDefault(); if (o.pegar) o.pegar(); mudar(pos + d); }
    }));
    (o.chaves || []).slice(0, 1).forEach((k) => { porChave[k] = atualizar; });
    mostrar(o.ler());
    return { el, atualizar, mostrar };
  }
  function grupo(faders, cls) { const g = mk('div', 'fv-grupo ' + (cls || '')); g.append(...faders.map((f) => f.el)); return g; }

  // Fader ligado direto a uma ou mais chaves da mesa. esc = como o valor da mesa vira número; faixa = limites do fader.
  function faderDaMesa(nome, chaves, esc, faixa, unidade, marcas, extra = {}) {
    const valor = () => esc.ler(Number(est(chaves[0], 0)));
    return faderV(Object.assign({
      nome, chaves, marcas, ler: () => faixa.pos(valor()), texto: () => unidade(valor()),
      mudar: (p) => { chaves.forEach((k) => mesa.enfileirar(k, esc.pos(faixa.ler(p)))); if (extra.depois) extra.depois(); },
    }, extra));
  }
  const marcasDe = (faixa, lista, fmt) => lista.map((x) => [faixa.pos(x), fmt ? fmt(x) : (x > 0 ? '+' : '') + x]);

  // Botão liga/desliga. o = { chaves, ligado() , mudar(novo) }
  function chaveLiga(nome, o) {
    const b = mk('button', 'tl-chave', nome);
    const pintar = () => { const l = o.ligado(); b.classList.toggle('sel', l); b.setAttribute('aria-pressed', l); };
    b.onclick = livre(() => { if (o.mudar(!o.ligado()) !== false) pintar(); });
    (o.chaves || []).forEach((k) => { const antes = porChave[k]; porChave[k] = () => { if (antes) antes(); pintar(); }; });
    pintar();
    return b;
  }
  const chaveDaMesa = (nome, chaves, inverso) => chaveLiga(nome, {
    chaves, ligado: () => !!Number(est(chaves[0], 0)) !== !!inverso,
    mudar: (l) => chaves.forEach((k) => mesa.enfileirar(k, l !== !!inverso ? 1 : 0)),
  });
  function botoes(lista) {
    const d = mk('div', 'tl-botoes');
    d.append(...lista.map(([nome, fn]) => { const b = mk('button', 'tl-bt', nome); b.onclick = livre(fn); return b; }));
    return d;
  }
  const titulo = (t, dica) => { const d = mk('div', 'tl-tit'); d.append(mk('h3', '', t)); if (dica) d.append(mk('p', '', dica)); return d; };

  /* ---------- Desenho das curvas ---------- */
  const SVG = 'http://www.w3.org/2000/svg';
  function svg(w, h, cls) { const s = document.createElementNS(SVG, 'svg'); s.setAttribute('viewBox', `0 0 ${w} ${h}`); s.setAttribute('class', cls); s.setAttribute('preserveAspectRatio', 'none'); s.setAttribute('aria-hidden', 'true'); return s; }
  function traco(s, tag, at) { const e = document.createElementNS(SVG, tag); for (const k in at) e.setAttribute(k, at[k]); s.append(e); return e; }

  /* =====================================================================
     SOM — grave, médio e agudo do meu fone (EQ do AUX)
     ===================================================================== */
  const bandasDaMesa = (ch) => Tom.FREQ.map((f, i) => Escala.banda.ler(Number(est(ch('eq.peak.' + i), 0.5))));
  const temTom = () => mesa && retornoAtual && mesa.estado[doAux('eq.peak.0')[0]] != null;
  // Cada lado do AUX estéreo guarda os próprios cortes do técnico; o tom soma igual nos dois.
  function inicioDoTom() { return mesa.idsDoAux(Number(retornoAtual.aux)).map((a) => { const b = bandasDaMesa((c) => `a.${a}.${c}`); return { a, b, tom: Tom.ler(b) }; }); }
  function moverTom(inicio, de, para) {
    for (const l of inicio) Tom.mover(l.b, de, para).forEach((x, i) => mesa.enfileirar(`a.${l.a}.eq.peak.${i}`, Escala.banda.pos(x)));
  }
  function lerTom() { return temTom() ? inicioDoTom()[0].tom.map((x) => Math.round(x * 10) / 10) : null; }
  function definirTom(para) {
    if (!temTom()) return;
    para = para.map((x) => limitar(x, -Tom.MAX, Tom.MAX));
    const ini = inicioDoTom();
    moverTom(ini, ini[0].tom, para);
    if (porChave.tom) porChave.tom();
  }

  const PRONTOS_TOM = [['Plano', [0, 0, 0]], ['+ Grave', [5, 0, 0]], ['+ Voz', [-3, 4, 1]], ['− Brilho', [0, 0, -5]]];
  function telaSom(p) {
    if (!temTom()) { p.append(mk('p', 'tl-aviso', 'Esta mesa não informou o equalizador deste retorno.')); return; }
    p.append(titulo('Som do meu fone', 'Muda só o seu retorno. O som da igreja continua igual.'));
    const curva = svg(310, 80, 'tl-curva');
    traco(curva, 'path', { d: 'M0 40H310', class: 'zero' });
    const area = traco(curva, 'path', { class: 'area' }), linha = traco(curva, 'path', { class: 'linha' });
    p.append(curva);
    const faixa = Escala.linear(-Tom.MAX, Tom.MAX);
    let ini = null, valores = lerTom();
    const pintarCurva = () => {
      const b = bandasDaMesa((c) => doAux(c)[0]);
      const pts = b.map((x, i) => [5 + i * 10, 40 - x * 2.5]);
      // curva macia passando pelo meio de cada par de pontos
      let d = `M${pts[0]}`; for (let i = 1; i < pts.length; i++) d += `Q${pts[i - 1]} ${(pts[i - 1][0] + pts[i][0]) / 2},${(pts[i - 1][1] + pts[i][1]) / 2}`;
      d += `L${pts[30]}`;
      linha.setAttribute('d', d); area.setAttribute('d', d + 'L305,40L5,40Z');
    };
    const fs = [['Grave', 'bumbo, baixo', '#ff9f43'], ['Médio', 'voz, violão', '#ffd166'], ['Agudo', 'pratos, brilho', '#29d9ec']].map(([nome, dica, cor], k) => faderV({
      nome, dica, cor, centro: 0.5, padrao: 0.5, marcas: marcasDe(faixa, [10, 5, 0, -5, -10]),
      ler: () => faixa.pos(valores[k]), texto: (x) => db(faixa.ler(x)),
      pegar: () => { const l = inicioDoTom(); ini = { lados: l, de: l[0].tom }; },
      mudar: (x) => {
        let v = faixa.ler(x); if (Math.abs(v) < 0.4) v = 0;        // encaixa no zero
        const para = ini.de.slice(); para[k] = v; valores[k] = v;
        moverTom(ini.lados, ini.de, para); pintarCurva(); marcarAlterada();
      },
    }));
    p.append(grupo(fs, 'tres'));
    porChave.tom = () => { valores = lerTom(); fs.forEach((f) => f.atualizar()); pintarCurva(); };
    pintarCurva();
    p.append(botoes(PRONTOS_TOM.map(([n, v]) => [n, () => { definirTom(v); valores = v.slice(); fs.forEach((f, k) => f.mostrar(faixa.pos(v[k]))); pintarCurva(); marcarAlterada(); }])));
    const rodape = mk('p', 'tl-nota');
    const pintarRodape = () => {
      rodape.classList.toggle('alerta', !!Number(ler('eq.bypass', 0)));
      rodape.textContent = Number(ler('eq.bypass', 0)) ? 'O equalizador deste retorno está desligado na mesa: os faders não fazem efeito. Peça ao técnico para ligar (tela Saída).'
        : protecaoLigada() ? 'Proteção de ouvido ligada pelo técnico.' : 'Dois toques na capa voltam o fader para o zero.';
    };
    for (const c of ['eq.bypass', 'dyn.bypass', 'dyn.ratio']) porChave[doAux(c)[0]] = pintarRodape;
    pintarRodape();
    p.append(rodape);
  }

  /* =====================================================================
     EFEITOS — quanto de cada efeito entra no meu retorno
     ===================================================================== */
  const CORES_FX = ['#b48cff', '#29d9ec', '#ff7ac6', '#3ddc97'];
  const marcasFader = () => [10, 0, -10, -20, -40].map((d) => [dbParaFader(d), (d > 0 ? '+' : '') + d]);
  function telaEfeitos(p) {
    const aux = Number(retornoAtual.aux), canais = retornoAtual.canais || [];
    const liberado = (n) => mesa.tecnico || canais.includes('f.' + n) || (retornoTemReverb(retornoAtual) && fxReverb() === n);
    const lista = [1, 2, 3, 4].filter((n) => n <= mesa.capacidades.f && liberado(n));
    p.append(titulo('Efeitos no meu fone', 'Quanto de cada efeito você ouve. O som da igreja continua igual.'));
    if (!lista.length) { p.append(mk('p', 'tl-aviso', 'Nenhum efeito liberado para você. Peça ao responsável pela mesa para liberar os canais FX no gerenciador.')); return; }
    p.append(grupo(lista.map((n) => {
      const valor = mesa.chavesDoEnvio('f', n, aux, 'value'), mudo = mesa.chavesDoEnvio('f', n, aux, 'mute');
      const tipo = NOMES_EFEITO[mesa.tipoDoEfeito(n)];
      const f = faderV({
        nome: mesa.nomeDoCanal('f', n), dica: tipo ? tipo.replace(/ \(.*/, '') : 'FX ' + n, cor: CORES_FX[n - 1], marcas: marcasFader(), centro: 0, padrao: 0, chaves: valor,
        ler: () => Number(est(valor[0], 0)), texto: textoDb,
        mudar: (x) => { valor.forEach((k) => mesa.enfileirar(k, x)); espelhar(valor[0]); marcarAlterada(); },
      });
      const m = chaveLiga('Mudo', { chaves: [mudo[0]], ligado: () => !!Number(est(mudo[0], 0)), mudar: (l) => { mudo.forEach((k) => mesa.enfileirar(k, l ? 1 : 0)); espelhar(mudo[0]); marcarAlterada(); } });
      m.classList.add('mudo'); f.el.append(m);
      return f;
    })));
    const comEco = [1, 2, 3, 4].filter((n) => mesa.tipoDoEfeito(n) === 1);
    if (mesa.tecnico && comEco.length) telaBpm(p, comEco);
  }
  // A mesma chave também aparece na tela Canais: mantém as duas iguais.
  function espelhar(chave) { if (faixasPorChave[chave]) faixasPorChave[chave](mesa.estado[chave]); }

  function telaBpm(p, efeitos) {
    p.append(titulo('Andamento do delay', 'Vale para toda a igreja, não só para este retorno.'));
    const linha = mk('div', 'tl-bpm'), chaves = efeitos.map((n) => `f.${n - 1}.bpm`), visor = mk('output', '');
    const pintar = () => { visor.textContent = Math.round(Number(est(chaves[0], 120))) + ' BPM'; };
    const definir = (v) => { chaves.forEach((k) => mesa.enfileirar(k, Math.round(limitar(v, 20, 400)))); pintar(); };
    let toques = [];
    const bt = (t, fn) => { const b = mk('button', 'tl-bt', t); b.onclick = livre(fn); return b; };
    linha.append(bt('−', () => definir(est(chaves[0], 120) - 1)), visor, bt('+', () => definir(est(chaves[0], 120) + 1)), bt('Bater o tempo', () => {
      const t = performance.now(); if (toques.length && t - toques[toques.length - 1] > 2500) toques = [];
      toques.push(t); toques = toques.slice(-6);
      if (toques.length > 2) definir(60000 * (toques.length - 1) / (t - toques[0]));
    }));
    porChave[chaves[0]] = pintar; pintar(); p.append(linha);
  }

  /* =====================================================================
     PROTEÇÃO — compressor do AUX (só o técnico)
     ===================================================================== */
  function protecaoLigada() { return !Number(ler('dyn.bypass', 0)) && Number(ler('dyn.ratio', 1)) < 0.99; }
  const PRONTOS_PROT = {
    Suave: { limite: -12, razao: 3, ataque: 15, soltura: 250 },
    Média: { limite: -18, razao: 5, ataque: 8, soltura: 180 },
    Forte: { limite: -22, razao: 12, ataque: 3, soltura: 120 },
  };
  function aplicarProtecao(c) {
    por('dyn.threshold', Escala.limiar.pos(c.limite)); por('dyn.ratio', Escala.razao.pos(c.razao));
    por('dyn.attack', Escala.ataque.pos(c.ataque)); por('dyn.release', Escala.soltura.pos(c.soltura));
    por('dyn.outgain', Escala.saida.pos(0)); por('dyn.softknee', 1); por('dyn.bypass', 0);
  }
  const ms = (x) => (x < 10 ? x.toFixed(1) : Math.round(x)) + ' ms';
  function telaProtecao(p) {
    if (mesa.estado[doAux('dyn.threshold')[0]] == null) { p.append(mk('p', 'tl-aviso', 'Esta mesa não informou o compressor deste retorno.')); return; }
    p.append(titulo('Proteção de ouvido', 'Segura os picos do retorno de ' + (retornoAtual.nome || 'AUX ' + retornoAtual.aux) + '.'));
    const topo = mk('div', 'tl-prot');
    const curva = svg(120, 120, 'tl-curva quadrada');
    for (const x of [30, 60, 90]) traco(curva, 'path', { d: `M${x} 0V120M0 ${x}H120`, class: 'grade' });
    traco(curva, 'path', { d: 'M0 120L120 0', class: 'zero' });
    const marca = traco(curva, 'path', { class: 'limite' }), linha = traco(curva, 'path', { class: 'linha' });
    const lado = mk('div', 'tl-prot-lado');
    topo.append(curva, lado); p.append(topo);

    const pintar = () => {
      const limite = Escala.limiar.ler(ler('dyn.threshold', 0.875)), razao = Math.max(1, Escala.razao.ler(ler('dyn.ratio', 1)));
      const ganho = Escala.saida.ler(ler('dyn.outgain', 1 / 3)), ligada = protecaoLigada();
      const y = (x) => 120 - (limitar((ligada ? curvaProtecao(x, limite, razao) + ganho : x), -48, 0) + 48) * 2.5;
      let d = ''; for (let x = -48; x <= 0; x += 1) d += (d ? 'L' : 'M') + ((x + 48) * 2.5) + ',' + y(x).toFixed(1);
      linha.setAttribute('d', d); marca.setAttribute('d', `M${(limite + 48) * 2.5} 0V120`);
      curva.classList.toggle('apagada', !ligada);
    };
    const liga = chaveLiga('Proteção', {
      chaves: [doAux('dyn.bypass')[0]], ligado: protecaoLigada,
      mudar: (l) => {
        if (!l) por('dyn.bypass', 1);
        else if (Number(ler('dyn.ratio', 1)) >= 0.99) { aplicarProtecao(PRONTOS_PROT.Suave); refazer(); } // vinha de fábrica, sem efeito
        else { por('dyn.softknee', 1); por('dyn.bypass', 0); }
        pintar();
      },
    });
    liga.classList.add('grande');
    const seg = mk('div', 'tl-red'); const segBarra = mk('i'); const segTxt = mk('span'); seg.append(segBarra, segTxt);
    lado.append(liga, botoes(Object.keys(PRONTOS_PROT).map((n) => [n, () => { aplicarProtecao(PRONTOS_PROT[n]); refazer(); toast('Proteção ' + n.toLowerCase() + ' aplicada.'); }])), seg);

    const L = Escala.linear(-40, 0), R = Escala.log(1, 20), A = Escala.log(1, 100), S = Escala.log(30, 1000), G = Escala.linear(-12, 6);
    const campo = (nome, c, esc, faixa, unid, marcas, extra) => faderDaMesa(nome, doAux(c), esc, faixa, unid, marcas, Object.assign({ depois: pintar }, extra));
    const fs = [
      campo('Limite', 'dyn.threshold', Escala.limiar, L, (x) => x.toFixed(1), marcasDe(L, [0, -10, -20, -30, -40]), { dica: 'segura em', cor: '#ff5d5d' }),
      campo('Força', 'dyn.ratio', Escala.razao, R, (x) => (x > 50 ? '∞' : x.toFixed(1)) + ':1', marcasDe(R, [20, 8, 4, 2, 1], String), { dica: 'razão', cor: '#ff9f43' }),
      campo('Ataque', 'dyn.attack', Escala.ataque, A, ms, marcasDe(A, [100, 30, 10, 3, 1], String), { dica: 'entra em', cor: '#29d9ec' }),
      campo('Soltura', 'dyn.release', Escala.soltura, S, ms, marcasDe(S, [1000, 300, 100, 30], (x) => x === 1000 ? '1 s' : String(x)), { dica: 'volta em', cor: '#29d9ec' }),
      campo('Nível', 'dyn.outgain', Escala.saida, G, db, marcasDe(G, [6, 0, -6, -12]), { dica: 'saída', cor: '#3ddc97', centro: G.pos(0), padrao: G.pos(0) }),
    ];
    function refazer() { fs.forEach((f) => f.atualizar()); liga.classList.toggle('sel', protecaoLigada()); liga.setAttribute('aria-pressed', protecaoLigada()); pintar(); }
    for (const c of ['dyn.threshold', 'dyn.ratio', 'dyn.outgain']) { const k = doAux(c)[0], antes = porChave[k]; porChave[k] = () => { antes(); refazer(); }; }
    p.append(grupo(fs, 'cinco'));
    p.append(mk('p', 'tl-nota', 'A curva é suave: começa a segurar aos poucos, antes do limite. Vem antes do volume GERAL, então não substitui ouvir em volume baixo.'));
    pintar();

    let nv = 0;
    const passo = () => {
      const r = mesa && mesa.reducaoDoAux();
      seg.classList.toggle('escondido', r == null);
      if (r != null) { nv = r > nv ? r : nv * 0.9 + r * 0.1; segBarra.style.width = limitar(nv / 20, 0, 1) * 100 + '%'; segTxt.textContent = nv < 0.3 ? 'Sem segurar agora' : 'Segurando ' + nv.toFixed(0) + ' dB'; }
      if (r != null && document.contains(seg)) laco = requestAnimationFrame(passo);
    };
    passo();
  }

  /* =====================================================================
     SAÍDA — o que sai para o fone ou a caixa deste músico (só o técnico)
     ===================================================================== */
  function telaSaida(p) {
    p.append(titulo('Saída do retorno', 'Só o AUX ' + mesa.idsDoAux(Number(retornoAtual.aux)).map((a) => a + 1).join('+') + '.'));
    const T = Escala.linear(-90, -20), S = Escala.log(5, 2000), D = Escala.linear(0, 100);
    const seg = { ler: (v) => v * 1000, pos: (x) => x / 1000 };   // a mesa guarda o atraso em segundos
    p.append(grupo([
      faderDaMesa('Gate', doAux('gate.thresh'), Escala.limiar, T, (x) => (x <= -89.5 ? 'desl.' : x.toFixed(0) + ' dB'), marcasDe(T, [-20, -40, -60, -80]), { dica: 'corta o ruído', cor: '#ff9f43', padrao: 0 }),
      faderDaMesa('Fecha em', doAux('gate.release'), Escala.solturaGate, S, ms, marcasDe(S, [2000, 500, 100, 20, 5], String), { dica: 'tempo do gate', cor: '#ff9f43' }),
      faderDaMesa('Atraso', doAux('delay'), seg, D, ms, marcasDe(D, [100, 75, 50, 25, 0], String), { dica: 'delay da saída', cor: '#29d9ec', padrao: 0 }),
    ], 'tres'));
    const cs = mk('div', 'tl-chaves');
    cs.append(chaveDaMesa('Equalizador', doAux('eq.bypass'), true), chaveDaMesa('Antimicrofonia', doAux('afs.enabled')), chaveDaMesa('Inverter fase', doAux('invert')));
    p.append(cs);
    if (mesa.treino) p.append(mk('p', 'tl-nota', 'Na mesa de treino, o gate, a antimicrofonia e a fase aparecem na tela, mas não mudam o som.'));

    p.append(titulo('De onde vem cada canal', 'Fader PA: se ligado, o volume do canal na igreja também muda este retorno. EQ do canal: ouvir com ou sem os ajustes do canal.'));
    const lista = mk('div', 'tl-lista'), aux = Number(retornoAtual.aux);
    for (const f of faixas) {
      const li = mk('div', 'tl-item');
      li.append(mk('b', '', f.titulo), chaveDaMesa('Fader PA', mesa.chavesDoEnvio(f.tipo, f.numero, aux, 'post')), chaveDaMesa('EQ do canal', mesa.chavesDoEnvio(f.tipo, f.numero, aux, 'postproc')));
      lista.append(li);
    }
    p.append(lista);
  }

  /* =====================================================================
     MESA — entradas, EQ, dinâmica e som principal (só o técnico, muda o PA)
     ===================================================================== */
  function telaMesa(p) {
    p.append(mk('p', 'tl-pa', 'Muda o som da igreja e de todos os retornos.'));
    const lista = listarCanais().filter((c) => c.tipo !== 'f');
    if (!lista.some((c) => c.id === canalMesa)) canalMesa = lista.length ? lista[0].id : null;
    const partes = mk('div', 'seg');
    for (const [id, nome] of [['entrada', 'Entrada'], ['eq', 'EQ'], ['dinamica', 'Dinâmica'], ['geral', 'Principal']]) {
      const b = mk('button', parteMesa === id ? 'sel' : '', nome); b.onclick = () => { parteMesa = id; desenhar(); }; partes.append(b);
    }
    p.append(partes);
    if (parteMesa === 'geral') return mesaPrincipal(p);
    if (!canalMesa) return;
    const sel = document.createElement('select'); sel.className = 'tl-sel'; sel.setAttribute('aria-label', 'Canal');
    for (const c of lista) sel.append(new Option(c.nome, c.id));
    sel.value = canalMesa; sel.onchange = () => { canalMesa = sel.value; desenhar(); };
    p.append(sel);
    const [tipo, n] = canalMesa.split('.'), num = Number(n), par = mesa.parEstereo(tipo, num);
    const ch = (campo) => [num, par].filter(Boolean).map((x) => `${tipo}.${x - 1}.${campo}`);
    const cs = mk('div', 'tl-chaves');
    if (parteMesa === 'entrada') {
      const fs = [], hw = [num, par].filter(Boolean).map((x) => est(`${tipo}.${x - 1}.src`, '')).filter((s) => /^hw\.\d+$/.test(s));
      if (hw.length && mesa.modelo === 'ui24') fs.push(faderDaMesa('Ganho', hw.map((h) => h + '.gain'), Escala.ganho, Escala.ganho, db, marcasDe(Escala.ganho, [57, 40, 20, 0]), { dica: 'pré da mesa', cor: '#ff5d5d' }));
      const mix = ch('mix');
      fs.push(faderV({ nome: 'Volume', dica: 'na igreja', cor: '#29d9ec', marcas: marcasFader(), chaves: mix, ler: () => Number(est(mix[0], 0)), texto: textoDb, mudar: (x) => mix.forEach((k) => mesa.enfileirar(k, x)) }));
      p.append(grupo(fs, 'tres'));
      const mu = chaveDaMesa('Mudo na igreja', ch('mute')); mu.classList.add('mudo'); cs.append(mu);
      if (tipo !== 'p') cs.append(chaveDaMesa('Inverter fase', ch('invert')));
      if (hw.length) {
        const k48 = hw.map((h) => h + '.phantom');
        cs.append(chaveLiga('48 V', { chaves: [k48[0]], ligado: () => !!Number(est(k48[0], 0)), mudar: (l) => {
          if (!confirm((l ? 'Ligar' : 'Desligar') + ' o 48 V deste canal? Pode dar um estalo: deixe o canal mudo antes.')) return false;
          k48.forEach((k) => mesa.enfileirar(k, l ? 1 : 0));
        } }));
      }
    } else if (parteMesa === 'eq') {
      const G = Escala.linear(-15, 15), H = Escala.log(20, 500), hz = (f) => (f >= 1000 ? (f / 1000).toFixed(1).replace('.0', '') + ' k' : Math.round(f)) + 'Hz';
      const fs = [faderDaMesa('Corte', ch('eq.hpf.freq'), Escala.freq, H, (x) => (x <= 20.5 ? 'desl.' : hz(x)), marcasDe(H, [500, 200, 100, 50, 20], String), { dica: 'de graves', cor: '#ff9f43', padrao: 0 })];
      for (let b = 1; b <= 4; b++) {
        const kf = ch(`eq.b${b}.freq`), f = faderDaMesa('Banda ' + b, ch(`eq.b${b}.gain`), Escala.eqCanal, G, db, marcasDe(G, [15, 8, 0, -8, -15]), { centro: 0.5, padrao: 0.5 });
        const passo = mk('div', 'tl-freq'), txt = mk('span');
        const pintar = () => { txt.textContent = hz(Escala.freq.ler(Number(est(kf[0], 0.5)))); };
        const andar = (m) => livre(() => { const v = Escala.freq.pos(Escala.freq.ler(Number(est(kf[0], 0.5))) * m); kf.forEach((k) => mesa.enfileirar(k, v)); pintar(); });
        const menos = mk('button', '', '◀'), mais = mk('button', '', '▶'); menos.title = 'Frequência mais baixa'; mais.title = 'Frequência mais alta';
        menos.onclick = andar(1 / 1.12); mais.onclick = andar(1.12);
        passo.append(txt, menos, mais); f.el.append(passo); porChave[kf[0]] = pintar; pintar(); fs.push(f);
      }
      p.append(grupo(fs, 'cinco'));
      cs.append(chaveDaMesa('EQ ligado', ch('eq.bypass'), true));
    } else {
      const L = Escala.linear(-60, 6), R = Escala.log(1, 20), T = Escala.linear(-90, 0);
      p.append(grupo([
        faderDaMesa('Gate', ch('gate.thresh'), Escala.limiar, T, (x) => (x <= -89.5 ? 'desl.' : x.toFixed(0) + ' dB'), marcasDe(T, [0, -30, -60, -90]), { dica: 'abre em', cor: '#ff9f43', padrao: 0 }),
        faderDaMesa('Limite', ch('dyn.threshold'), Escala.limiar, L, (x) => x.toFixed(1), marcasDe(L, [0, -20, -40, -60]), { dica: 'compressor', cor: '#ff5d5d' }),
        faderDaMesa('Força', ch('dyn.ratio'), Escala.razao, R, (x) => (x > 50 ? '∞' : x.toFixed(1)) + ':1', marcasDe(R, [20, 8, 4, 2, 1], String), { dica: 'compressor', cor: '#ff5d5d' }),
      ], 'tres'));
      cs.append(chaveDaMesa('Gate ligado', ch('gate.bypass'), true), chaveDaMesa('Compressor ligado', ch('dyn.bypass'), true));
      if (mesa.treino) p.append(mk('p', 'tl-nota', 'Na mesa de treino, estes ajustes aparecem na tela, mas não mudam o som.'));
    }
    p.append(cs);
  }
  function mesaPrincipal(p) {
    p.append(grupo([faderV({ nome: 'Principal', dica: 'som da igreja', cor: '#ff5d5d', marcas: marcasFader(), chaves: ['m.mix'], ler: () => Number(est('m.mix', 0)), texto: textoDb, mudar: (x) => mesa.enfileirar('m.mix', x) })], 'tres'));
    const cs = mk('div', 'tl-chaves');
    cs.append(chaveDaMesa('DIM', ['m.dim']), chaveDaMesa('Automix A', ['automix.a.on']), chaveDaMesa('Automix B', ['automix.b.on']));
    p.append(cs, titulo('Grupos de mudo'));
    const gs = mk('div', 'tl-chaves');
    // A mesa guarda todos num número só: um bit para cada grupo (22 = efeitos, 23 = tudo)
    const mascara = () => Number(est('mgmask', 0)) || 0;
    for (const [nome, bit] of [1, 2, 3, 4, 5, 6].map((n) => [mesa.estado[`mg.${n - 1}.name`] || 'Grupo ' + n, n - 1]).concat([['Efeitos', 22], ['Tudo', 23]])) {
      const b = chaveLiga(nome, { chaves: ['mgmask'], ligado: () => !!(mascara() & (1 << bit)), mudar: (l) => mesa.enfileirar('mgmask', l ? mascara() | (1 << bit) : mascara() & ~(1 << bit)) });
      b.classList.add('mudo'); gs.append(b);
    }
    p.append(gs);
  }

  /* =====================================================================
     CULTO — snapshots, player e gravação (só o técnico)
     ===================================================================== */
  const tempo = (s) => (Number(s) >= 0 ? tempoTexto(Number(s)) : '--:--');
  function telaCulto(p) {
    const seguir = (chaves, fn) => { for (const k of chaves) { const antes = porChave[k]; porChave[k] = () => { if (antes) antes(); fn(); }; } fn(); };

    p.append(titulo('Snapshots', 'Carregar um snapshot muda a mesa inteira, inclusive os retornos.'));
    const atual = mk('p', 'tl-atual'), snaps = mk('div', 'tl-lista'); p.append(atual, snaps);
    const show = () => est('var.currentShow', '');
    const pintarSnaps = () => {
      atual.textContent = show() ? show() + ' · ' + (est('var.currentSnapshot', '') || 'nenhum') : 'Nenhum show carregado na mesa.';
      const nomes = mesa.listas['SNAPSHOTLIST^' + show()] || [];
      snaps.replaceChildren(...nomes.map((n) => {
        const li = mk('div', 'tl-item' + (n === est('var.currentSnapshot', '') ? ' ativo' : '')), b = mk('button', 'tl-bt', 'Carregar');
        b.onclick = livre(() => { if (confirm('Carregar "' + n + '"? A mesa inteira muda agora, inclusive o som da igreja.')) { mesa.comando('LOADSNAPSHOT^' + show() + '^' + n); toast('Carregando "' + n + '"…'); } });
        li.append(mk('b', '', n), b); return li;
      }));
    };
    const pedirSnaps = () => { if (show()) mesa.comando('SNAPSHOTLIST^' + show()); };
    seguir(['var.currentSnapshot'], pintarSnaps);
    porChave['var.currentShow'] = () => { pintarSnaps(); pedirSnaps(); };
    p.append(botoes([['Salvar por cima do atual', () => {
      const s = est('var.currentSnapshot', '');
      if (!show() || !s) return toast('Nenhum snapshot carregado.');
      if (/^\*/.test(s)) return toast('Este snapshot é de fábrica e não pode ser trocado.');
      if (confirm('Salvar a mesa como está agora por cima de "' + s + '"? Não dá para desfazer.')) { mesa.comando('SAVESNAPSHOT^' + show() + '^' + s); toast('Pedido enviado para a mesa.'); }
    }]]));

    p.append(titulo('Player do pendrive'));
    const visor = mk('div', 'tl-player'), nome = mk('b'), relogio = mk('span'); visor.append(nome, relogio); p.append(visor);
    const tocando = () => Number(est('var.currentState', 0)) === 2;
    const ctl = botoes([['⏮', () => mesa.comando('MEDIA_PREV')], ['▶', () => mesa.comando(tocando() ? 'MEDIA_PAUSE' : 'MEDIA_PLAY')], ['⏹', () => mesa.comando('MEDIA_STOP')], ['⏭', () => mesa.comando('MEDIA_NEXT')]]);
    ['Anterior', 'Tocar ou pausar', 'Parar', 'Próxima'].forEach((t, i) => ctl.children[i].setAttribute('aria-label', t));
    p.append(ctl);
    const musicas = mk('div', 'tl-lista'); p.append(musicas);
    const pintarPlayer = () => {
      nome.textContent = est('var.currentTrack', '') || 'Nenhuma música carregada';
      relogio.textContent = tempo(est('var.currentTrackPos', 0)) + ' / ' + tempo(est('var.currentLength', -1));
      ctl.children[1].textContent = tocando() ? '❚❚' : '▶';
    };
    const pintarMusicas = () => musicas.replaceChildren(...(mesa.listas.PLISTS || []).flatMap((l) => (mesa.listas['PLIST_TRACKS^' + l] || []).map((m) => {
      const li = mk('div', 'tl-item' + (m === est('var.currentTrack', '') ? ' ativo' : '')), b = mk('button', 'tl-bt', 'Escolher');
      b.onclick = livre(() => mesa.comando('MEDIA_SWITCH_TRACK^' + l + '^' + m)); li.append(mk('b', '', m), b); return li;
    })));
    seguir(['var.currentState', 'var.currentTrackPos', 'var.currentLength'], pintarPlayer);
    seguir(['var.currentTrack'], () => { pintarPlayer(); pintarMusicas(); });

    p.append(titulo('Gravar no pendrive da mesa'));
    const cs = mk('div', 'tl-chaves');
    for (const [n, k, cmd] of [['Estéreo', 'var.isRecording', 'RECTOGGLE'], ['Multipista', 'var.mtk.rec.currentState', 'MTK_REC_TOGGLE']]) {
      const b = chaveLiga('● ' + n, { chaves: [k], ligado: () => !!Number(est(k, 0)), mudar: (l) => { if (!l && !confirm('Parar a gravação?')) return false; mesa.comando(cmd); return false; } });
      b.classList.add('mudo'); cs.append(b);
    }
    p.append(cs);

    const pedidas = new Set();
    aoLista = () => { (mesa.listas.PLISTS || []).forEach((l) => { if (!pedidas.has(l)) { pedidas.add(l); mesa.comando('MEDIA_GET_PLIST_TRACKS^' + l); } }); pintarSnaps(); pintarMusicas(); };
    pedirSnaps(); mesa.comando('MEDIA_GET_PLISTS');
  }

  return { montar, mudou, lerTom, definirTom };
})();
