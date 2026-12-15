package br.app.umsocorpo.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

// Copiado pelo workflow do APK (app-umsocorpo/nativo/).
// O portal abre o app por umsocorpo://widget?id=<ministério>: a igreja já vem escolhida.
public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(UmSoCorpoPlugin.class);
        lerLink(getIntent());
        super.onCreate(savedInstanceState);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (lerLink(intent) && getBridge() != null) getBridge().triggerWindowJSEvent("umsocorpoIgreja");
    }

    private boolean lerLink(Intent intent) {
        if (intent == null) return false;
        Uri u = intent.getData();
        if (u == null || !"umsocorpo".equals(u.getScheme())) return false;
        String id = u.getQueryParameter("id");
        if (id == null || id.trim().isEmpty()) return false;
        Dados.salvarId(this, id);
        WidgetMusicas.atualizarTodos(this);
        return true;
    }
}
