/* =====================================================================
   mesa-simulada.js — uma "Ui24R de mentira" para testar em casa
   ---------------------------------------------------------------------
   Como usar (no computador, dentro da pasta do projeto):
       npm install
       npm run mesa-simulada
   Depois abra o arquivo www/index.html no Chrome do computador e
   conecte no IP  127.0.0.1:8080
   (ou, no celular no mesmo Wi-Fi, use o IP do computador + ":8080").

   Ela imita o que a mesa de verdade faz:
     • manda o estado inicial (nomes de canais, auxes, volumes)
     • recebe os comandos e mostra no terminal o que o app mandou
     • repassa as mudanças para os outros aparelhos conectados
     • AVISA se chegar algum comando que NÃO seja de retorno (aux)
   ===================================================================== */

const { WebSocketServer } = require('ws');
const PORTA = Number(process.env.PORTA || 8080);

// Estado inicial parecido com uma igreja
const estado = { model: 'ui24', firmware: '3.3.8293-ui24' };
const nomes = ['Bumbo', 'Caixa', 'Over L', 'Over R', 'Baixo', 'Guitarra', 'Violão', 'Teclado L', 'Teclado R',
  'Voz Ministro', 'Back 1', 'Back 2'];
nomes.forEach((n, i) => { estado[`i.${i}.name`] = n; });
estado['i.7.stereoIndex'] = 0; estado['i.8.stereoIndex'] = 1;   // teclado em estéreo (canais 8 e 9)
['Ministro', 'Bateria', 'Baixo', 'Guitarra', 'Teclado', 'Backs', 'In-ear L', 'In-ear R'].forEach((n, i) => { estado[`a.${i}.name`] = n; });
estado['a.6.stereoIndex'] = 0; estado['a.7.stereoIndex'] = 1;   // AUX 7+8 em estéreo (in-ear) para testar o pan
for (let a = 0; a < 10; a++) {
  estado[`a.${a}.mix`] = 0.75;
  estado[`a.${a}.mute`] = 0;
  for (let c = 0; c < 24; c++) { estado[`i.${c}.aux.${a}.value`] = 0.5; estado[`i.${c}.aux.${a}.mute`] = 0; estado[`i.${c}.aux.${a}.pan`] = 0.5; }
  for (const t of ['l', 'p']) for (let c = 0; c < 2; c++) estado[`${t}.${c}.aux.${a}.value`] = 0;
  for (let c = 0; c < 4; c++) { estado[`f.${c}.aux.${a}.value`] = 0.3; estado[`f.${c}.aux.${a}.mute`] = 0; }
}
// Efeitos: FX 1 reverb, FX 2 delay, FX 3 chorus, FX 4 room; todos no PA; ninguém mandando para o FX 4
['Reverb', 'Delay', 'Chorus', 'Room'].forEach((n, c) => { estado[`f.${c}.name`] = n; estado[`f.${c}.fxtype`] = c; estado[`f.${c}.mix`] = 0.6; });
for (let c = 0; c < 24; c++) for (let f = 0; f < 4; f++) estado[`i.${c}.fx.${f}.value`] = f === 3 ? 0 : 0.3;

// Saída dos AUX (31 bandas, compressor, gate) e alguns ajustes da mesa, como saem de fábrica
for (let a = 0; a < 10; a++) {
  for (let b = 0; b < 31; b++) estado[`a.${a}.eq.peak.${b}`] = 0.5;
  Object.assign(estado, { [`a.${a}.eq.bypass`]: 0, [`a.${a}.dyn.bypass`]: 0, [`a.${a}.dyn.threshold`]: 0.875, [`a.${a}.dyn.ratio`]: 1, [`a.${a}.dyn.attack`]: 0.34375,
    [`a.${a}.dyn.release`]: 0.48877, [`a.${a}.dyn.outgain`]: 0.33333, [`a.${a}.dyn.softknee`]: 0, [`a.${a}.gate.thresh`]: 0, [`a.${a}.gate.release`]: 0.31507, [`a.${a}.delay`]: 0 });
}
Object.assign(estado, { 'm.mix': 0.76, 'm.dim': 0, mgmask: 0, 'var.currentShow': 'Culto', 'var.currentSnapshot': 'Domingo', 'var.currentState': 0 });
for (let c = 0; c < 24; c++) { estado[`i.${c}.src`] = `hw.${c}`; estado[`hw.${c}.gain`] = 0.4; estado[`i.${c}.mix`] = 0.7; }

const servidor = new WebSocketServer({ port: PORTA });
console.log(`🎛️  Mesa simulada ouvindo em ws://127.0.0.1:${PORTA}`);

servidor.on('connection', (ws, req) => {
  console.log(`📱 Aparelho conectou (${req.socket.remoteAddress}). Total: ${servidor.clients.size}`);

  // Manda o estado inicial em pedaços (como a mesa real faz)
  const linhas = Object.entries(estado).map(([k, v]) => `${typeof v === 'string' ? 'SETS' : 'SETD'}^${k}^${v}`);
  for (let i = 0; i < linhas.length; i += 50) ws.send('3:::' + linhas.slice(i, i + 50).join('\n'));

  ws.on('message', (bruto) => {
    const msg = bruto.toString();
    if (!msg.startsWith('3:::')) return;
    const cmd = msg.slice(4);
    if (cmd === 'ALIVE') return;
    const m = cmd.match(/^(SETD|SETS)\^([^^]+)\^(.*)$/);
    if (/^SNAPSHOTLIST/.test(cmd)) ws.send('3:::' + cmd + '^Domingo^Ensaio');
    if (cmd === 'MEDIA_GET_PLISTS') ws.send('3:::PLISTS^');
    if (!m) return console.log('▶️  COMANDO:', cmd);
    const [, tipo, chave, valor] = m;
    estado[chave] = tipo === 'SETD' ? Number(valor) : valor;

    const ehRetorno = /^[ilpf]\.\d+\.aux\.\d+\.(value|mute|pan)$/.test(chave) || /^a\.\d+\.(mix|mute|eq\.peak\.\d+)$/.test(chave);
    const ehReverb = /^[ilp]\.\d+\.fx\.\d+\.(value|mute)$/.test(chave) || /^f\.\d+\.(mix|mute)$/.test(chave);
    console.log(`${ehRetorno ? '🎚️ ' : ehReverb ? '〰️  TÉCNICO (reverb):' : '⚠️  FORA DO RETORNO:'} ${chave} = ${valor}`);

    // Repassa para os outros aparelhos
    for (const outro of servidor.clients) if (outro !== ws && outro.readyState === 1) outro.send('3:::' + cmd);
  });

  ws.on('close', () => console.log(`👋 Aparelho saiu. Total: ${servidor.clients.size}`));
});

// Medidores de sinal de mentira (formato "VU2^" + base64, igual à mesa): ~12 vezes por segundo.
let t = 0;
setInterval(() => {
  t += 1;
  const qtd = { i: 24, p: 2, sub: 0, f: 4, a: 10, m: 2, l: 2 };
  const bytes = [qtd.i, qtd.p, qtd.sub, qtd.f, qtd.a, qtd.m, qtd.l, 0];
  const nivel = (k, mudo) => (mudo ? 0 : Math.max(0, Math.min(255, Math.round(170 + 50 * Math.sin(t / 6 + k) + 25 * (Math.random() - 0.5)))));
  for (let c = 0; c < qtd.i; c++) { const v = c < 12 ? nivel(c) : 0; bytes.push(v, v, v, 0, 0, 0); }
  for (let c = 0; c < qtd.p; c++) bytes.push(0, 0, 0, 0, 0, 0);
  for (let c = 0; c < qtd.f; c++) { const v = nivel(c + 30) - 40; bytes.push(v, v, v, v, 0, 0, 0); }
  for (let a = 0; a < qtd.a; a++) { const v = Math.round(nivel(a + 50) * (estado[`a.${a}.mute`] ? 0 : estado[`a.${a}.mix`] || 0)); bytes.push(v, v, 0, 0, 0); }
  for (let m = 0; m < qtd.m; m++) bytes.push(nivel(m + 70), nivel(m + 70), 0, 0, 0);
  for (let c = 0; c < qtd.l; c++) bytes.push(0, 0, 0, 0, 0, 0);
  const msg = '3:::VU2^' + Buffer.from(bytes.map((b) => Math.max(0, b))).toString('base64');
  for (const ws of servidor.clients) if (ws.readyState === 1) ws.send(msg);
}, 80);
