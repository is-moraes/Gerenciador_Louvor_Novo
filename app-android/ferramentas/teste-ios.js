/* Teste do app no simulador de iPhone (usado por ipa-meu-retorno.yml).
   preparar <ip>: põe em www/ um script que testa o app por dentro e manda o resultado por ws://
   esperar:       recebe o resultado; sai com erro se algo falhou ou se não chegar em 90 s */
const PORTA = 8099;
const [, , modo, ip] = process.argv;

if (modo === 'preparar') {
  if (!ip) throw new Error('faltou o IP');
  const fs = require('fs');
  const noApp = `setTimeout(async () => {
    const mesa = await testarEndereco('${ip}:8080', 8000).catch(() => null);
    const P = (window.Capacitor && Capacitor.Plugins) || {};
    const r = {
      mesaPorIp: !!mesa,
      plugins: ['Filesystem', 'Share', 'ScreenOrientation'].every((n) => P[n]),
      gravacao: Gravador.suportado() && MediaRecorder.isTypeSupported('audio/mp4'),
      semAvisoDeApk: !/MeuRetornoApp/.test(navigator.userAgent),
      telaLogin: document.getElementById('tela-login').classList.contains('ativa'),
    };
    const ws = new WebSocket('ws://${ip}:${PORTA}');
    ws.onopen = () => ws.send(JSON.stringify(r));
  }, 8000);`;
  fs.writeFileSync('www/teste-ios.js', noApp);
  const html = fs.readFileSync('www/index.html', 'utf8');
  fs.writeFileSync('www/index.html', html.replace('</body>', '<script src="teste-ios.js"></script></body>'));
} else if (modo === 'esperar') {
  const { WebSocketServer } = require('ws');
  setTimeout(() => { console.error('FALHOU: o app não respondeu'); process.exit(1); }, 90000);
  new WebSocketServer({ port: PORTA }).on('connection', (ws) => ws.on('message', (m) => {
    const r = JSON.parse(m);
    console.log(r);
    process.exit(Object.values(r).every(Boolean) ? 0 : 1);
  }));
} else {
  throw new Error('use: preparar <ip> | esperar');
}
