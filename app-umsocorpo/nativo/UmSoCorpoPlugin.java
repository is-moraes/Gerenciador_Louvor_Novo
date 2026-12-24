package br.app.umsocorpo.app;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.net.Uri;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/* Ponte entre a tela inicial do app (www/index.html: escolher a igreja) e o widget. */
@CapacitorPlugin(name = "UmSoCorpo")
public class UmSoCorpoPlugin extends Plugin {

    /* O portal fala com o app por links umsocorpo://. Tratar aqui evita o app "sair e voltar" a cada link. */
    @Override
    public Boolean shouldOverrideLoad(Uri url) {
        if (!"umsocorpo".equals(url.getScheme()) || !(getActivity() instanceof MainActivity)) return null;
        ((MainActivity) getActivity()).tratarLink(url);
        return true;
    }

    @PluginMethod
    public void estado(PluginCall call) {
        Context c = getContext();
        JSObject r = new JSObject();
        r.put("id", Dados.id(c));
        r.put("widgets", WidgetMusicas.quantos(c));
        r.put("podeFixar", podeFixar());
        call.resolve(r);
    }

    @PluginMethod
    public void salvarId(PluginCall call) {
        Dados.salvarId(getContext(), call.getString("id", ""));
        WidgetMusicas.atualizarTodos(getContext());
        call.resolve();
    }

    @PluginMethod
    public void atualizar(PluginCall call) {
        WidgetMusicas.atualizarTodos(getContext());
        call.resolve();
    }

    /* Android 8+: o próprio sistema mostra "Adicionar widget à tela inicial?" */
    @PluginMethod
    public void pedirWidget(PluginCall call) {
        JSObject r = new JSObject();
        if (!podeFixar()) { r.put("ok", false); call.resolve(r); return; }
        Context c = getContext();
        AppWidgetManager m = c.getSystemService(AppWidgetManager.class);
        boolean ok = m.requestPinAppWidget(new ComponentName(c, WidgetMusicas.class), null, null);
        r.put("ok", ok);
        call.resolve(r);
    }

    private boolean podeFixar() {
        if (Build.VERSION.SDK_INT < 26) return false;
        AppWidgetManager m = getContext().getSystemService(AppWidgetManager.class);
        return m != null && m.isRequestPinAppWidgetSupported();
    }
}
