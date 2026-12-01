/* =====================================================================
   descoberta.js — procura a mesa na rede Wi-Fi
   ---------------------------------------------------------------------
   Ideia: tentar abrir um WebSocket em cada endereço da rede. Quem
   responder com mensagens no formato da Ui (SETD^ / SETS^) é uma mesa.

   Ordem da busca:
     1. O último IP que funcionou (salvo no aparelho)
     2. 10.10.1.1 = IP padrão do Wi-Fi próprio (hotspot) da Ui24R
     3. A faixa da rede do celular (se der pra descobrir) e faixas comuns
        de roteador: 192.168.0.x a 192.168.5.x, .10, .15, .88, .100, 10.0.0.x ...
   ===================================================================== */

// Testa um endereço. Resolve com { ip, modelo } se for uma mesa Ui, ou null.
function testarEndereco(ip, tempoMs = 1500) {
  return new Promise((resolve) => {
    let ws;
    let ehMesa = false;
    let modelo = null;
    let terminou = false;

    const terminar = (resultado) => {
      if (terminou) return;
      terminou = true;
      clearTimeout(timer);
      try { ws.close(); } catch (e) {}   // fecha logo: a mesa aceita no máx. 10 conexões
      resolve(resultado);
    };

    const timer = setTimeout(() => terminar(ehMesa ? { ip, modelo } : null), tempoMs);

    try { ws = new WebSocket('ws://' + ip); ws.binaryType = 'arraybuffer'; } catch (e) { return terminar(null); }

    ws.onmessage = (evento) => {
      let dados = evento.data;
      if (typeof dados !== 'string') { try { dados = new TextDecoder().decode(dados); } catch (e) { dados = ''; } }
      if (dados === '2::') { try { ws.send('2::'); } catch (e) {} return; }
      if (dados.startsWith('1::')) {   // saudação típica da Ui (protocolo socket.io antigo)
        try { ws.send('3:::ALIVE'); } catch (e) {}
        if (!ehMesa) { ehMesa = true; setTimeout(() => terminar({ ip, modelo }), 700); }
        return;
      }
      if (dados.startsWith('3:::')) dados = dados.slice(4);
      if (/(^|\n)(SETD|SETS)\^/.test(dados)) {
        const achouModelo = dados.match(/SETS\^model\^([a-z0-9]+)/i);
        if (achouModelo) modelo = achouModelo[1];
        if (!ehMesa) {
          ehMesa = true;
          // Espera um pouquinho pra tentar pegar o modelo, depois encerra.
          setTimeout(() => terminar({ ip, modelo }), 400);
        }
        if (modelo) terminar({ ip, modelo });
      }
    };
    ws.onerror = () => terminar(ehMesa ? { ip, modelo } : null);
    ws.onclose = () => terminar(ehMesa ? { ip, modelo } : null);
  });
}

// Tenta descobrir o IP do próprio celular (truque com WebRTC).
// Nem todo aparelho permite; se não der, devolve null e usamos faixas comuns.
function descobrirIpLocal() {
  return new Promise((resolve) => {
    try {
      const pc = new RTCPeerConnection({ iceServers: [] });
      pc.createDataChannel('x');
      const fim = (ip) => { try { pc.close(); } catch (e) {} resolve(ip); };
      const timer = setTimeout(() => fim(null), 1500);
      pc.onicecandidate = (e) => {
        if (!e.candidate) return;
        const m = e.candidate.candidate.match(/(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})/);
        if (m && !m[1].startsWith('0.') && !m[1].startsWith('127.')) { clearTimeout(timer); fim(m[1]); }
      };
      pc.createOffer().then((o) => pc.setLocalDescription(o)).catch(() => fim(null));
    } catch (e) { resolve(null); }
  });
}

// Busca completa.
//  opcoes.faixasExtras: ex. ["192.168.10"] (digitadas pelo usuário)
//  opcoes.aoProgresso(feitos, total, textoAtual)
//  opcoes.aoEncontrar({ ip, modelo })
//  opcoes.cancelado(): devolve true se o usuário cancelou
async function procurarMesas(opcoes) {
  const { faixasExtras = [], ultimoIp, aoProgresso = () => {}, aoEncontrar = () => {}, cancelado = () => false } = opcoes;
  const encontradas = [];
  const jaTestados = new Set();

  const registrar = (r) => {
    if (r && !encontradas.some((e) => e.ip === r.ip)) { encontradas.push(r); aoEncontrar(r); }
  };

  // 1 e 2: endereços prioritários (rápidos)
  const prioritarios = [ultimoIp, '10.10.1.1', '127.0.0.1:8080' /* mesa simulada p/ testes */].filter(Boolean);
  aoProgresso(0, 1, 'Testando endereços conhecidos…');
  const rapidos = await Promise.all(prioritarios.map((ip) => { jaTestados.add(ip); return testarEndereco(ip, 1200); }));
  rapidos.forEach(registrar);
  if (cancelado()) return encontradas;
  if (encontradas.length) { aoProgresso(1, 1, 'Mesa encontrada'); return encontradas; }

  // 3: varredura das faixas
  const faixas = [];
  const ipLocal = await descobrirIpLocal();
  if (ipLocal) faixas.push(ipLocal.split('.').slice(0, 3).join('.'));
  faixas.push(...faixasExtras, '192.168.0', '192.168.1', '192.168.2', '192.168.3', '192.168.4', '192.168.5', '192.168.10', '192.168.15', '192.168.88', '192.168.100', '10.0.0', '10.0.1', '10.1.1');
  const faixasUnicas = [...new Set(faixas.filter((f) => /^\d+\.\d+\.\d+$/.test(f)))];

  const total = faixasUnicas.length * 254;
  let feitos = 0;
  const LOTE = 40; // quantos endereços testamos ao mesmo tempo

  for (const faixa of faixasUnicas) {
    const enderecos = [];
    for (let final = 1; final <= 254; final++) {
      const ip = `${faixa}.${final}`;
      if (!jaTestados.has(ip)) { jaTestados.add(ip); enderecos.push(ip); }
    }
    for (let i = 0; i < enderecos.length; i += LOTE) {
      if (cancelado()) return encontradas;
      const lote = enderecos.slice(i, i + LOTE);
      aoProgresso(feitos, total, `Procurando em ${faixa}.x …`);
      const resultados = await Promise.all(lote.map((ip) => testarEndereco(ip)));
      resultados.forEach(registrar);
      feitos += lote.length;
    }
    feitos = Math.max(feitos, faixasUnicas.indexOf(faixa) * 254 + 254);
    // Já achou alguma mesa nesta faixa? Não precisa varrer as outras.
    if (encontradas.length) break;
  }
  aoProgresso(total, total, 'Busca concluída');
  return encontradas;
}
