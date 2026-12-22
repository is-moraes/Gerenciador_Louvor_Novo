/* Teste do Meu Retorno no simulador de iPhone (usado por .github/workflows/ipa-meu-retorno.yml).
   Fica em .github/ (e não em app-android/) para que mexer nele não dispare o APK do Android.
   Roda a partir da pasta app-android/.

   preparar <ip>: põe em www/ (só na máquina do build, não vai para o repositório) um script
                  que testa o app por dentro e manda o resultado para o Mac
   esperar:       recebe o resultado; sai com erro se algo falhou ou se nada chegar em 150 s

   O resultado volta por ws://127.0.0.1 (o simulador enxerga o Mac por esse endereço), e o teste
   da mesa é feito duas vezes: pelo IP do Mac na rede (como no Wi-Fi da igreja) e por 127.0.0.1
   (controle). Se só o IP falhar, o problema é a conexão por IP do iPhone, não o app. */
const PORTA = 8099;
const [, , modo, ip] = process.argv;

if (modo === 'preparar') {
  if (!/^[0-9.]+$/.test(ip || '')) throw new Error('faltou o IP (só números e pontos)');
  const fs = require('fs');
  const noApp = `setTimeout(async () => {
    const C = window.Capacitor || {};
    const P = C.Plugins || {};
    const info = {};
    async function mesaEm(end) {
      const t0 = Date.now();
      for (let i = 1; i <= 3; i++) {
        const m = await testarEndereco(end, 6000).catch(() => null);
        if (m) { info[end] = 'achou na tentativa ' + i + ' (' + (Date.now() - t0) + ' ms)'; return true; }
      }
      info[end] = 'não achou em 3 tentativas (' + (Date.now() - t0) + ' ms)';
      return false;
    }
    const r = {
      noIphone: !!(C.getPlatform && C.getPlatform() === 'ios'),
      mesaPorIp: await mesaEm('${ip}:8080'),
      mesaPor127: await mesaEm('127.0.0.1:8080'),
      plugins: ['Filesystem', 'Share', 'ScreenOrientation'].every((n) => P[n]),
      gravacao: Gravador.suportado() && !!window.MediaRecorder && MediaRecorder.isTypeSupported('audio/mp4'),
      semAvisoDeApk: !/MeuRetornoApp/.test(navigator.userAgent),
      semPluginsDoAndroid: !Rede.nativo,
      telaLogin: document.getElementById('tela-login').classList.contains('ativa'),
    };
    const msg = JSON.stringify({ r, info, ua: navigator.userAgent });
    function mandar(end, depois) {
      try {
        const ws = new WebSocket('ws://' + end + ':${PORTA}');
        const t = setTimeout(() => { try { ws.close(); } catch (e) {} if (depois) depois(); }, 5000);
        ws.onopen = () => { clearTimeout(t); ws.send(msg); };
        ws.onerror = () => { clearTimeout(t); if (depois) depois(); };
      } catch (e) { if (depois) depois(); }
    }
    mandar('127.0.0.1', () => mandar('${ip}'));
  }, 8000);`;
  fs.writeFileSync('www/teste-ios.js', noApp);
  const html = fs.readFileSync('www/index.html', 'utf8');
  if (!html.includes('</body>')) throw new Error('index.html sem </body>');
  fs.writeFileSync('www/index.html', html.replace('</body>', '<script src="teste-ios.js"></script></body>'));
} else if (modo === 'esperar') {
  // o pacote "ws" está em app-android/node_modules (a pasta onde o teste roda)
  const { WebSocketServer } = require(require.resolve('ws', { paths: [process.cwd()] }));
  setTimeout(() => { console.error('FALHOU: o app não respondeu em 150 s'); process.exit(1); }, 150000);
  new WebSocketServer({ port: PORTA }).on('connection', (ws, req) => ws.on('message', (m) => {
    const { r, info, ua } = JSON.parse(m);
    console.log('Resultado recebido de ' + req.socket.remoteAddress);
    for (const [k, v] of Object.entries(r)) console.log((v ? 'ok    ' : 'FALHOU') + '  ' + k);
    for (const [k, v] of Object.entries(info)) console.log('        mesa em ' + k + ': ' + v);
    console.log('        user agent: ' + ua);
    process.exit(Object.values(r).every(Boolean) ? 0 : 1);
  }));
} else {
  throw new Error('use: preparar <ip> | esperar');
}
