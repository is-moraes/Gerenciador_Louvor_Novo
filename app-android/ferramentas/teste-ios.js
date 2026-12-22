/* Teste do app no simulador de iPhone (usado por .github/workflows/ipa-meu-retorno.yml).
   preparar <ip>: põe em www/ (só na máquina do build, não vai para o repositório) um script
                  que testa o app por dentro e manda o resultado por ws:// para o Mac
   esperar:       recebe o resultado; sai com erro se algo falhou ou se nada chegar em 120 s */
const PORTA = 8099;
const [, , modo, ip] = process.argv;

if (modo === 'preparar') {
  if (!/^[0-9.]+$/.test(ip || '')) throw new Error('faltou o IP (só números e pontos)');
  const fs = require('fs');
  const noApp = `setTimeout(async () => {
    const C = window.Capacitor || {};
    const P = C.Plugins || {};
    const mesa = await testarEndereco('${ip}:8080', 8000).catch(() => null);
    const r = {
      noIphone: !!(C.getPlatform && C.getPlatform() === 'ios'),
      mesaPorIp: !!mesa,
      plugins: ['Filesystem', 'Share', 'ScreenOrientation'].every((n) => P[n]),
      gravacao: Gravador.suportado() && !!window.MediaRecorder && MediaRecorder.isTypeSupported('audio/mp4'),
      semAvisoDeApk: !/MeuRetornoApp/.test(navigator.userAgent),
      semPluginsDoAndroid: !Rede.nativo,
      telaLogin: document.getElementById('tela-login').classList.contains('ativa'),
    };
    const ws = new WebSocket('ws://${ip}:${PORTA}');
    ws.onopen = () => ws.send(JSON.stringify(r));
  }, 8000);`;
  fs.writeFileSync('www/teste-ios.js', noApp);
  const html = fs.readFileSync('www/index.html', 'utf8');
  if (!html.includes('</body>')) throw new Error('index.html sem </body>');
  fs.writeFileSync('www/index.html', html.replace('</body>', '<script src="teste-ios.js"></script></body>'));
} else if (modo === 'esperar') {
  const { WebSocketServer } = require('ws');
  setTimeout(() => { console.error('FALHOU: o app não respondeu em 120 s'); process.exit(1); }, 120000);
  new WebSocketServer({ port: PORTA }).on('connection', (ws) => ws.on('message', (m) => {
    const r = JSON.parse(m);
    for (const [k, v] of Object.entries(r)) console.log((v ? 'ok    ' : 'FALHOU') + '  ' + k);
    process.exit(Object.values(r).every(Boolean) ? 0 : 1);
  }));
} else {
  throw new Error('use: preparar <ip> | esperar');
}
