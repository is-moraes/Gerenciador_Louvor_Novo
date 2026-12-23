/* =====================================================================
   ponte.js — usar o Meu Retorno no iPhone pelo Safari, sem instalar nada
   ---------------------------------------------------------------------
   Um Android com este app vira a "ponte": ele entrega a tela para os
   iPhones e liga cada um na mesa (nativo/ServidorPonte.java).

   • No ANDROID (técnico): Área do técnico → "Liberar para iPhones" mostra
     o QR Code e quem está conectado.
   • No IPHONE (window.PONTE, posto pelo servidor): o músico escolhe o nome
     dele e cai direto no próprio retorno. Não pede e-mail nem senha.
   ===================================================================== */
const Ponte = (() => {
  const visitante = !!window.PONTE;
  const CHAVE = 'meuRetorno.ponte';

  /* ---------- No Android: ligar a ponte ---------- */
  let plug, ligada = false, relogio = null, nomeEnviado = '';
  function plugin() {
    if (plug !== undefined) return plug;
    const C = window.Capacitor;
    try { plug = !visitante && C && C.isNativePlatform() && C.getPlatform() === 'android' ? ((C.Plugins && C.Plugins.Ponte) || C.registerPlugin('Ponte')) : null; }
    catch (e) { plug = null; }
    return plug;
  }
  function codigo() {
    let c = lerJson(CHAVE);
    if (!c) {
      const letras = 'abcdefghjkmnpqrstuvwxyz23456789';
      c = Array.from(crypto.getRandomValues(new Uint8Array(10)), (n) => letras[n % letras.length]).join('');
      gravarJson(CHAVE, c);
    }
    return c;
  }
  // Só o necessário para a tela do músico: nada de e-mail.
  function pacote() {
    const musicos = ((perfil && perfil.musicos) || []).filter((m) => m.aux)
      .map((m) => ({ nome: m.nome || 'AUX ' + m.aux, aux: m.aux, canais: m.canais, master: m.master, reverb: m.reverb }));
    return { mesa: mesa.endereco, codigo: codigo(), dados: JSON.stringify({ musicos, reverbFx: (perfil && perfil.reverbFx) || 0 }) };
  }
  const podeLigar = () => !!(plugin() && mesa && !mesa.treino && perfil && perfil.tecnico);

  function prepararTecnico() { $('tec-ponte').classList.toggle('escondido', !podeLigar()); }

  // Mudou músico no gerenciador ou trocou de mesa: a ponte acompanha.
  async function acompanhar() {
    if (!ligada || !podeLigar()) return;
    const p = pacote(), j = JSON.stringify(p);
    if (j === nomeEnviado) return;
    try { await plugin().atualizar(p); nomeEnviado = j; } catch (e) {}
  }

  async function abrir() {
    if (!podeLigar()) return;
    const p = pacote();
    if (JSON.parse(p.dados).musicos.length === 0) { $('tec-ponte-msg').textContent = 'Nenhum músico tem AUX escolhido ainda. Escolha no gerenciador e toque em "Atualizar lista".'; return; }
    $('tec-ponte-msg').textContent = 'Ligando…';
    let e;
    try { e = await plugin().iniciar(p); nomeEnviado = JSON.stringify(p); }
    catch (erro) { $('tec-ponte-msg').textContent = erro.message; return; }
    ligada = e.ligada;
    $('tec-ponte-msg').textContent = 'Ligada. Toque de novo para ver o QR Code.';
    folha(e);
  }

  function folha(e) {
    abrirFolha('Liberar para iPhones', (c) => {
      const caixa = mk('div', 'pt-qr'), end = mk('p', 'pt-end'), quem = mk('p', 'pt-quem'), dica = mk('p', 'dica');
      c.append(caixa, end, quem);
      c.append(mk('p', 'dica', '1. O iPhone entra no Wi-Fi da mesa. 2. Aponta a câmera para o código. 3. O músico escolhe o nome dele.'));
      dica.textContent = 'Deixe este celular no Wi-Fi da mesa e, se puder, na tomada. Pode apagar a tela.';
      c.append(dica);
      const parar = mk('button', 'btn perigo', 'Desligar');
      parar.onclick = async () => {
        if (!confirm('Desligar? Os iPhones conectados perdem o controle do retorno.')) return;
        await plugin().parar(); ligada = false; $('tec-ponte-msg').textContent = 'Desligada.'; fecharFolha();
      };
      c.append(parar);
      let feito = '';
      const pintar = (s) => {
        if (!s.ip) { caixa.replaceChildren(); feito = ''; end.textContent = 'Este celular não está no Wi-Fi. Entre na rede da mesa.'; quem.textContent = ''; return; }
        const base = s.ip + ':' + s.porta, url = 'http://' + base + '/?c=' + codigo();
        if (url !== feito) {
          feito = url;
          const q = qrcode(0, 'M'); q.addData(url); q.make();
          caixa.innerHTML = q.createSvgTag({ cellSize: 6, margin: 24, scalable: true });
          end.textContent = url;
        }
        quem.textContent = s.conectados.length ? 'Conectados: ' + s.conectados.join(', ') : 'Nenhum iPhone conectado ainda.';
      };
      pintar(e);
      clearInterval(relogio);
      relogio = setInterval(async () => {
        if (!document.contains(caixa)) { clearInterval(relogio); return; }
        try { pintar(await plugin().estado()); } catch (x) {}
      }, 2000);
    });
  }

  /* ---------- No iPhone: escolher o nome e entrar ---------- */
  const acesso = new URLSearchParams(location.search).get('c') || '';
  let dados = null, acordado = null;

  function manterAceso() {   // o Safari só deixa segurar a tela acesa (sem https) com um vídeo mudo tocando
    try { acordado = acordado || new NoSleep(); Promise.resolve(acordado.enable()).catch(() => {}); } catch (e) {}
  }
  function aviso(t) { $('ponte-msg').textContent = t || ''; }

  async function escolher() {
    mostrarTela('tela-ponte');
    const lista = $('ponte-lista');
    if (!dados) lista.replaceChildren();
    aviso('');
    try {
      const r = await fetch('/ponte/dados?c=' + encodeURIComponent(acesso), { cache: 'no-store' });
      if (r.status === 403) { aviso('Este link não vale mais. Aponte a câmera para o QR Code de novo.'); return; }
      dados = await r.json();
    } catch (e) { aviso('Não achei o celular do técnico. Confira se você está no Wi-Fi da mesa.'); if (!dados) { lista.append(botaoTentar()); return; } }
    lista.replaceChildren(...dados.musicos.map((m) => {
      const b = mk('button', 'btn grande pt-nome'); b.append(mk('b', '', m.nome), mk('small', '', 'AUX ' + m.aux));
      b.onclick = () => { manterAceso(); entrar(m); };
      return b;
    }));
  }
  function botaoTentar() { const b = mk('button', 'btn grande', 'Tentar de novo'); b.onclick = escolher; return b; }

  async function entrar(m) {
    aviso('Conectando…');
    if (mesa) mesa.desconectar();
    perfil = { ministerioId: 'ponte', tecnico: false, musico: m, musicos: [], reverbFx: dados.reverbFx };
    const nova = new MesaUi(location.host + '/mesa?c=' + encodeURIComponent(acesso) + '&n=' + encodeURIComponent(m.nome));
    mesa = nova;
    nova.aoMudar(aoMudarNaMesa);
    try { await nova.conectar(); }
    catch (e) { if (mesa === nova) { nova.desconectar(); mesa = null; aviso('A mesa não respondeu. Pode ser o limite de aparelhos ou o Wi-Fi. Tente de novo.'); } return; }
    if (mesa !== nova) return;
    try { sessionStorage.setItem(CHAVE, m.nome); } catch (e) {}
    aviso('');
    abrirMix(m);
  }

  async function iniciarVisitante() {
    $('mx-rec').classList.add('escondido');   // gravar precisa de site https
    document.addEventListener('touchend', () => { if (mesa) manterAceso(); }, { once: true });
    await escolher();
    // recarregou a página no meio do culto: volta para o mesmo músico
    let antes = null; try { antes = sessionStorage.getItem(CHAVE); } catch (e) {}
    const m = antes && dados && dados.musicos.find((x) => x.nome === antes);
    if (m) entrar(m);
  }

  return { visitante, prepararTecnico, acompanhar, abrir, escolher, iniciarVisitante };
})();
