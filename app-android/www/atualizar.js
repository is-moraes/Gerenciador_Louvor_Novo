/* =====================================================================
   Aviso de versão nova do Meu Retorno (sem desinstalar o app).
   - A versão instalada vem do user agent ("MeuRetornoApp/1.0.N", posto pelo workflow do APK).
   - A versão mais nova vem da última release do GitHub (tag meu-retorno-v1.0.N), guardada por 3 horas.
   - Só aparece fora da tela de mixagem: nunca atrapalha o músico no meio do culto.
   - "Atualizar agora" baixa o APK novo e abre o instalador do Android (plugin Atualizador).
   ===================================================================== */
(function () {
  var m = /MeuRetornoApp\/1\.0\.(\d+)/.exec(navigator.userAgent);
  if (!m) return; // fora do app (ou versão antiga, sem o plugin)
  var ATUAL = +m[1];
  var APK = 'https://github.com/is-moraes/Gerenciador_Louvor_Novo/releases/latest/download/meu-retorno.apk';
  var API = 'https://api.github.com/repos/is-moraes/Gerenciador_Louvor_Novo/releases/latest';
  var novaVersao = 0;

  function ler(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function gravar(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  function plugin() {
    try {
      var C = window.Capacitor;
      return C && ((C.Plugins && C.Plugins.Atualizador) || (C.registerPlugin ? C.registerPlugin('Atualizador') : null));
    } catch (e) { return null; }
  }

  function naMixagem() {
    var t = document.getElementById('tela-mix');
    return !!(t && t.classList.contains('ativa'));
  }

  function checar() {
    if (navigator.onLine === false) return;
    var c = null;
    try { c = JSON.parse(ler('mr_ultima') || 'null'); } catch (e) {}
    if (c && Date.now() - c.em < 3 * 3600e3) { avaliar(c.n); return; }
    fetch(API, { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        var t = j && /meu-retorno-v1\.0\.(\d+)/.exec(j.tag_name || '');
        if (!t) return;
        gravar('mr_ultima', JSON.stringify({ n: +t[1], em: Date.now() }));
        avaliar(+t[1]);
      })
      .catch(function () {}); // sem internet (ex.: no Wi-Fi da mesa): tenta outra hora
  }

  function avaliar(n) {
    if (!(n > ATUAL)) return;
    novaVersao = n;
    var adiado = +(ler('mr_adiar_' + n) || 0);
    if (Date.now() - adiado < 20 * 3600e3) return; // "Depois": volta a avisar no dia seguinte
    mostrar();
  }

  function estilo() {
    if (document.getElementById('mr-atu-css')) return;
    var s = document.createElement('style');
    s.id = 'mr-atu-css';
    s.textContent =
      '.mr-atu{position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:9999;' +
      'background:var(--cartao,#1b1e24);border:1px solid var(--borda,#2a2e36);border-left:4px solid var(--destaque,#3ddc97);' +
      'border-radius:var(--raio,14px);padding:14px;box-shadow:0 10px 30px rgba(0,0,0,.5);color:var(--texto,#e9ecf1);' +
      'font-size:14px;line-height:1.4;animation:mrSobe .25s ease}' +
      '@keyframes mrSobe{from{transform:translateY(30px);opacity:0}}' +
      '.mr-atu b{display:block;font-size:15px;margin-bottom:2px}' +
      '.mr-atu p{margin:0;color:var(--fraco,#8b93a1);font-size:13px}' +
      '.mr-atu .bts{display:flex;gap:8px;margin-top:12px}' +
      '.mr-atu button{flex:1;height:42px;border-radius:10px;font:inherit;font-weight:700;cursor:pointer}' +
      '.mr-atu .ok{background:var(--destaque,#3ddc97);color:#07140e;border:0}' +
      '.mr-atu .dps{background:none;border:1px solid var(--borda,#2a2e36);color:var(--texto,#e9ecf1)}';
    document.head.appendChild(s);
  }

  function mostrar() {
    if (document.getElementById('mr-atu')) return;
    if (naMixagem()) return; // espera sair da mixagem
    estilo();
    var d = document.createElement('div');
    d.className = 'mr-atu'; d.id = 'mr-atu'; d.setAttribute('role', 'dialog');
    d.innerHTML = '<b>Nova versão do Meu Retorno</b>' +
      '<p>A versão 1.0.' + novaVersao + ' está disponível. Não precisa desinstalar: suas configurações continuam.</p>' +
      '<div class="bts"><button class="dps" type="button">Depois</button><button class="ok" type="button">Atualizar agora</button></div>';
    document.body.appendChild(d);
    d.querySelector('.dps').onclick = function () { gravar('mr_adiar_' + novaVersao, String(Date.now())); d.remove(); };
    d.querySelector('.ok').onclick = function () {
      var p = plugin();
      if (p && p.baixar) p.baixar({ url: APK });
      else window.open(APK, '_system');
      d.remove();
    };
  }

  setTimeout(checar, 3000);
  // ao voltar para o app (ou sair da mixagem), confere de novo
  document.addEventListener('visibilitychange', function () { if (!document.hidden) setTimeout(checar, 1500); });
  document.addEventListener('click', function () { if (novaVersao && !naMixagem() && !document.getElementById('mr-atu')) avaliar(novaVersao); }, true);
})();
