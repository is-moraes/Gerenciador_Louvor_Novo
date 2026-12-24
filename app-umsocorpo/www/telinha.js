/* =====================================================================
   telinha.js — o vídeo numa janelinha (o Android está em nativo/Telinha.java)
   ---------------------------------------------------------------------
   O app põe este arquivo no portal quando a página abre. Aqui:
     • avisa o app quando há vídeo tocando (para entrar na telinha ao sair);
     • põe o botão "Telinha" no Tocar Tudo e no vídeo avulso;
     • na telinha, deixa só o vídeo aparecendo.
   Depende do front.html: playerOverlay, ytModalOverlay, _ytPlayer, playerNext…
   Se algo mudar de nome lá, a telinha some, mas o portal continua funcionando.
   ===================================================================== */
(function () {
  if (window.uscTelinha || !window.UscTelinha) return;
  var el = function (i) { return document.getElementById(i); };
  if (!el('playerOverlay') || !el('ytModalOverlay')) return;
  var aberto = function (i) { return el(i).classList.contains('aberto'); };
  var pausouSozinho = false, antes = '', comErro = null, srcGuardado = '', outroApp = 0;

  var css = document.createElement('style');
  css.textContent =
    '.tl-bt{display:inline-flex;align-items:center;gap:.4rem;height:36px;padding:0 .75rem;border:0;border-radius:8px;background:rgba(255,255,255,.1);color:#f0f0f0;font:600 .8rem system-ui,sans-serif;white-space:nowrap;cursor:pointer}' +
    '.player-header .tl-bt{margin:0 .5rem 0 auto}.player-header .player-close{flex-shrink:0}' +
    'html.tl-on,html.tl-on body{background:#000!important;overflow:hidden!important}' +
    'html.tl-on body>*:not(#playerOverlay):not(#ytModalOverlay){visibility:hidden!important}' +
    'html.tl-on .player-overlay.aberto,html.tl-on .yt-modal-overlay.aberto{padding:0!important;background:#000!important;opacity:1!important;z-index:99999!important;backdrop-filter:none!important}' +
    'html.tl-on .player-box,html.tl-on .yt-modal-box{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;margin:0!important;border:0!important;border-radius:0!important;transform:none!important;transition:none!important;animation:none!important;background:#000!important}' +
    'html.tl-on .player-box>*:not(.player-video-wrap),html.tl-on .yt-modal-box>*:not(.yt-player-wrap){display:none!important}' +
    'html.tl-on .player-video-wrap,html.tl-on .yt-player-wrap{width:100vw!important;height:100vh!important;padding:0!important}';
  document.head.appendChild(css);

  function botao(antesDe, pai) {
    if (!pai) return;
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'tl-bt'; b.title = 'Ver o vídeo numa telinha e continuar usando o celular';
    b.innerHTML = '<i class="fa-solid fa-window-restore"></i>Telinha';
    b.onclick = function (e) { e.stopPropagation(); modo(true); UscTelinha.entrar(); setTimeout(function () { conferir(b); }, 1500); };
    pai.insertBefore(b, antesDe);
  }
  botao(document.querySelector('.player-header .player-close'), document.querySelector('.player-header'));
  var acoes = document.querySelector('.yt-modal-actions');
  botao(acoes && acoes.firstChild, acoes);

  function modo(on) { document.documentElement.classList.toggle('tl-on', !!on); }
  /* o celular não deixou entrar (opção desligada nos ajustes do app): devolve a tela normal */
  function conferir(b) {
    if (window.innerWidth < 300 || window.innerHeight < 400) return;
    modo(false);
    var h = b.innerHTML;
    b.textContent = 'Libere nos ajustes do app';
    setTimeout(function () { b.innerHTML = h; }, 4000);
  }
  /* "Abrir no YouTube" e Spotify levam a outro app: aí a telinha não entra, senão tocam os dois */
  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('#ytOpenApp,#pctrlSpotify')) { outroApp = Date.now() + 3000; avisar(); }
  }, true);

  function tem(de, passo) {
    var l = window._playerLista || [];
    for (var i = de + passo; i >= 0 && i < l.length; i += passo) if (l[i].ytId) return true;
    return false;
  }
  function situacao() {
    var s = verPlayer();
    if (Date.now() < outroApp) s[0] = false;
    return s;
  }
  function verPlayer() {
    if (aberto('playerOverlay')) {
      var i = window._playerIdx || 0, prox = tem(i, 1), e = -9;
      try { e = _ytPlayer.getPlayerState(); } catch (x) {}
      return [!!window._playerTocando && !(e === 0 && !prox), true, tem(i, -1), prox];
    }
    return [aberto('ytModalOverlay'), false, false, false];
  }
  function avisar() {
    ouvirErros();
    var s = situacao(), j = s.join();
    if (j !== antes) { antes = j; UscTelinha.estado(s[0], s[1], s[2], s[3]); }
  }

  /* vídeo que o dono não deixa tocar fora do YouTube, ou apagado: passa para o próximo */
  function ouvirErros() {
    var p = window._ytPlayer;
    if (!p || p === comErro || !p.addEventListener) return;
    comErro = p;
    p.addEventListener('onError', function () {
      var idx = window._playerIdx;
      setTimeout(function () { if (aberto('playerOverlay') && window._playerIdx === idx && tem(idx, 1)) playerNext(true); }, 2500);
    });
  }

  function cmd(o) {
    var seq = aberto('playerOverlay');
    if (o === 'proxima' && seq) playerNext();
    else if (o === 'anterior' && seq) playerPrev();
    else if (o === 'tocar' && seq) playerTogglePlay();
    else if (o === 'parar') {
      if (seq) { if (window._playerTocando && window._ytPlayer && _ytPlayer.pauseVideo) { pausouSozinho = true; _ytPlayer.pauseVideo(); } }
      else if (aberto('ytModalOverlay') && !srcGuardado) { srcGuardado = el('ytIframe').src; el('ytIframe').src = 'about:blank'; }
    } else if (o === 'voltar') {   /* a tela acendeu com a telinha ainda aberta */
      if (seq && pausouSozinho) _ytPlayer.playVideo();
      if (srcGuardado && aberto('ytModalOverlay')) el('ytIframe').src = srcGuardado;
      pausouSozinho = false; srcGuardado = '';
    } else if (o === 'reabriu') {  /* fechou a telinha e abriu o app de novo: fica pausado */
      if (srcGuardado && aberto('ytModalOverlay')) fecharYtModal();
      pausouSozinho = false; srcGuardado = '';
    }
    setTimeout(avisar, 60);
  }

  window.uscTelinha = { modo: modo, cmd: cmd };
  setInterval(avisar, 400);
  avisar();
})();
