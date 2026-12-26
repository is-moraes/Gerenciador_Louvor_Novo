/* =====================================================================
   rede.js — usar o Wi-Fi da mesa mesmo com os dados móveis ligados
   ---------------------------------------------------------------------
   O Wi-Fi da mesa não tem internet. Com os dados móveis ligados, o
   Android manda o tráfego pela operadora e o app não acha a mesa.
   O plugin nativo RedeMesa (app-android/nativo/) prende o app no Wi-Fi.

   Rede.prender()       antes de procurar/conectar na mesa
   Rede.soltar()        ao sair da conta (devolve tudo ao normal)
   Rede.comInternet(fn) chamadas à internet (login, perfil, enviar canais):
                        solta um instante para sair pelos dados móveis e
                        volta para o Wi-Fi. A conexão com a mesa, que já
                        está aberta, continua no Wi-Fi.
   No navegador (teste no PC) e no iPhone o plugin não existe e tudo segue
   como antes (o iPhone já manda a rede local pelo Wi-Fi).
   ===================================================================== */

const Rede = (() => {
  let plug;
  function plugin() {
    if (plug !== undefined) return plug;
    try {
      const C = window.Capacitor;
      plug = (C && C.isNativePlatform && C.isNativePlatform() && (!C.getPlatform || C.getPlatform() === 'android'))
        ? ((C.Plugins && C.Plugins.RedeMesa) || (C.registerPlugin ? C.registerPlugin('RedeMesa') : null))
        : null;
    } catch (e) { plug = null; }
    return plug;
  }

  let presa = false;     // o app está preso no Wi-Fi
  let emUso = 0;         // chamadas à internet em andamento

  async function prender() {
    const p = plugin();
    if (!p) return { ok: false, motivo: 'navegador' };
    try {
      const r = await p.usarWifi();
      presa = true;      // mesmo sem Wi-Fi agora, o pedido fica valendo e prende quando aparecer
      return r || { ok: false, motivo: 'falhou' };
    } catch (e) { return { ok: false, motivo: 'falhou' }; }
  }

  async function soltar() {
    const p = plugin();
    presa = false;
    if (p) { try { await p.soltarWifi(); } catch (e) {} }
  }

  async function comInternet(fn) {
    const p = plugin();
    if (!p || !presa) return fn();
    if (++emUso === 1) { try { await p.liberarInternet(); } catch (e) {} }
    try { return await fn(); }
    finally { if (--emUso === 0 && presa) { try { await p.voltarWifi(); } catch (e) {} } }
  }

  // Avisa quando o Wi-Fi volta (o plugin já prendeu o app nele): dá para reconectar na hora.
  function aoVoltarWifi(fn) {
    const p = plugin();
    if (!p || !p.addListener) return;
    try { p.addListener('wifi', (d) => { if (d && d.ok) fn(); }); } catch (e) {}
  }

  return { prender, soltar, comInternet, aoVoltarWifi, get presa() { return presa; }, get nativo() { return !!plugin(); } };
})();
