package br.app.umsocorpo.retorno;

/* Plugin "Ponte" (www/ponte.js): liga e desliga a ponte dos iPhones.
     iniciar({ mesa, dados, codigo })  -> estado
     atualizar({ mesa, dados, codigo }) -> estado   (músicos mudaram no gerenciador ou trocou de mesa)
     parar()                            -> estado
     estado()                           -> { ligada, ip, porta, conectados:[nomes] } */

import android.content.Intent;
import android.os.Build;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "Ponte")
public class PontePlugin extends Plugin {

    private ServidorPonte s() { return PonteServico.servidor(getContext()); }

    private JSObject situacao() {
        JSObject r = new JSObject();
        r.put("ligada", s().estaLigado());
        r.put("ip", PonteServico.ip(getContext()));
        r.put("porta", PonteServico.porta);
        r.put("conectados", new JSArray(s().conectados()));
        return r;
    }

    private boolean configurar(PluginCall call) {
        String mesa = call.getString("mesa"), dados = call.getString("dados"), codigo = call.getString("codigo");
        if (mesa == null || dados == null || codigo == null || codigo.length() < 6) { call.reject("Faltam dados para a ponte."); return false; }
        s().configurar(mesa, dados, codigo);
        return true;
    }

    @PluginMethod
    public void iniciar(PluginCall call) {
        try {
            if (!configurar(call)) return;
            PonteServico.porta = s().ligar(PonteServico.PORTA);
            if (Build.VERSION.SDK_INT >= 33 && getContext().checkSelfPermission("android.permission.POST_NOTIFICATIONS") != android.content.pm.PackageManager.PERMISSION_GRANTED)
                getActivity().requestPermissions(new String[] { "android.permission.POST_NOTIFICATIONS" }, 71);
            Intent i = new Intent(getContext(), PonteServico.class);
            if (Build.VERSION.SDK_INT >= 26) getContext().startForegroundService(i); else getContext().startService(i);
            call.resolve(situacao());
        } catch (Exception e) {
            s().desligar();
            call.reject("Não consegui ligar a ponte: " + e.getMessage());
        }
    }

    @PluginMethod
    public void atualizar(PluginCall call) {
        try { if (configurar(call)) call.resolve(situacao()); }
        catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
    }

    @PluginMethod
    public void parar(PluginCall call) {
        s().desligar();
        getContext().stopService(new Intent(getContext(), PonteServico.class));
        call.resolve(situacao());
    }

    @PluginMethod
    public void estado(PluginCall call) { call.resolve(situacao()); }
}
