package br.app.umsocorpo.retorno;

/* =====================================================================
   RedeMesaPlugin — faz o app usar o Wi-Fi da mesa mesmo com os dados
   móveis ligados.
   ---------------------------------------------------------------------
   O problema: o Wi-Fi da mesa não tem internet. Com os dados móveis
   ligados, o Android manda o tráfego do app pela operadora, e o pedido
   para o IP da mesa (10.10.1.1, 192.168.x.x) nunca chega nela.

   A solução: pedir ao Android "uma rede Wi-Fi, mesmo sem internet"
   (isso também segura o Wi-Fi ligado) e prender o app nela
   (bindProcessToNetwork). Conexões abertas enquanto o app está preso
   saem pelo Wi-Fi; as que já estavam abertas continuam onde estão.

   Métodos (chamados pelo www/rede.js):
     usarWifi()        pede o Wi-Fi e prende o app nele
                       -> { ok, motivo: "wifi" | "sem-wifi" | "falhou" }
     soltarWifi()      solta o app e devolve o Wi-Fi para o Android
     liberarInternet() solta o app só por um instante (para uma chamada
                       à internet sair pelos dados móveis), sem largar o Wi-Fi
     voltarWifi()      prende de novo no Wi-Fi depois de liberarInternet()
   ===================================================================== */

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.os.Handler;
import android.os.Looper;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "RedeMesa")
public class RedeMesaPlugin extends Plugin {

    private ConnectivityManager cm;
    private ConnectivityManager.NetworkCallback callback;
    private Network wifi;             // o Wi-Fi que o Android entregou
    private boolean prender = false;  // o app deve ficar preso no Wi-Fi?
    private PluginCall esperando;     // usarWifi() aguardando resposta
    private final Handler principal = new Handler(Looper.getMainLooper());

    @Override
    public void load() {
        cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
    }

    private static JSObject resposta(boolean ok, String motivo) {
        JSObject r = new JSObject();
        r.put("ok", ok);
        r.put("motivo", motivo);
        return r;
    }

    private synchronized void responder(boolean ok, String motivo) {
        if (esperando == null) return;
        esperando.resolve(resposta(ok, motivo));
        esperando = null;
    }

    @PluginMethod
    public void usarWifi(PluginCall call) {
        if (cm == null) { call.resolve(resposta(false, "falhou")); return; }
        prender = true;

        // Já tem o Wi-Fi? Só prende de novo.
        if (wifi != null) {
            boolean ok = cm.bindProcessToNetwork(wifi);
            call.resolve(resposta(ok, ok ? "wifi" : "falhou"));
            return;
        }

        synchronized (this) {
            if (esperando != null) esperando.resolve(resposta(false, "substituido"));
            esperando = call;
        }

        if (callback == null) {
            NetworkRequest pedido = new NetworkRequest.Builder()
                .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
                .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)   // o Wi-Fi da mesa não tem internet
                .build();
            callback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network rede) {
                    wifi = rede;
                    boolean ok = prender && cm.bindProcessToNetwork(rede);
                    responder(ok, ok ? "wifi" : "falhou");
                    notifyListeners("wifi", resposta(true, "disponivel"));
                }

                @Override
                public void onLost(Network rede) {
                    if (!rede.equals(wifi)) return;
                    wifi = null;
                    cm.bindProcessToNetwork(null);
                    notifyListeners("wifi", resposta(false, "perdido"));
                }

                @Override
                public void onUnavailable() {
                    responder(false, "sem-wifi");
                }
            };
            try {
                // O pedido fica valendo: se o Wi-Fi aparecer depois, o app se prende nele sozinho.
                cm.requestNetwork(pedido, callback);
            } catch (Exception e) {
                callback = null;
                responder(false, "falhou");
                return;
            }
        }

        // Sem Wi-Fi em 3 s? Responde para o app seguir (e mostrar a dica certa).
        principal.postDelayed(() -> responder(false, "sem-wifi"), 3000);
    }

    @PluginMethod
    public void soltarWifi(PluginCall call) {
        prender = false;
        if (cm != null) {
            cm.bindProcessToNetwork(null);
            if (callback != null) {
                try { cm.unregisterNetworkCallback(callback); } catch (Exception e) { /* já estava solto */ }
            }
        }
        callback = null;
        wifi = null;
        responder(false, "solto");
        call.resolve(resposta(true, "solto"));
    }

    @PluginMethod
    public void liberarInternet(PluginCall call) {
        if (cm != null) cm.bindProcessToNetwork(null);
        call.resolve(resposta(true, "liberado"));
    }

    @PluginMethod
    public void voltarWifi(PluginCall call) {
        boolean ok = prender && cm != null && wifi != null && cm.bindProcessToNetwork(wifi);
        call.resolve(resposta(ok, ok ? "wifi" : "sem-wifi"));
    }
}
