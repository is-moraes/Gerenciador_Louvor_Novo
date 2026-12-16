package br.app.umsocorpo.retorno;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/* Botão "Atualizar agora" do app: baixa o APK novo e abre o instalador (ver Atualizador.java). */
@CapacitorPlugin(name = "Atualizador")
public class AtualizadorPlugin extends Plugin {
    @PluginMethod
    public void baixar(PluginCall call) {
        final String url = call.getString("url", "");
        getActivity().runOnUiThread(new Runnable() {
            @Override
            public void run() { Atualizador.baixar(getActivity(), url, "meu-retorno.apk"); }
        });
        call.resolve();
    }
}
