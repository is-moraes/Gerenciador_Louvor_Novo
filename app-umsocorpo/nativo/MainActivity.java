package br.app.umsocorpo.app;

import android.appwidget.AppWidgetManager;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebView;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

// Copiado pelo workflow do APK (app-umsocorpo/nativo/).
// O app abre o PORTAL da igreja (front.html?id=...) dentro dele, como aplicativo.
// Conversa com o portal por links umsocorpo://...:
//   umsocorpo://widget?id=X        o portal (no navegador) abre o app já com a igreja
//   umsocorpo://portal             toque no widget: abre o app no portal
//   umsocorpo://app?id=X&tema=T    o portal (dentro do app) avisa a igreja e o tema
//   umsocorpo://pedir-widget       o portal pede para pôr o widget na tela inicial
//   umsocorpo://abrir?u=intent://… abre outro app (ex.: Meu Retorno), com plano B
//   umsocorpo://atualizar?u=<APK>   baixa a versão nova do app e abre o instalador (sem desinstalar)
public class MainActivity extends BridgeActivity {
    private boolean pronto = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(UmSoCorpoPlugin.class);
        tratar(getIntent(), false);
        super.onCreate(savedInstanceState);
        pronto = true;
        aplicarTema();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        tratar(intent, true);
    }

    @Override
    public void onResume() {
        super.onResume();
        aplicarTema();
    }

    private void tratar(Intent intent, boolean aberto) {
        if (intent == null) return;
        Uri u = intent.getData();
        if (u == null || !"umsocorpo".equals(u.getScheme())) return;
        String acao = u.getHost() == null ? "" : u.getHost();
        String id = u.getQueryParameter("id");
        boolean temId = id != null && !id.trim().isEmpty();

        if ("app".equals(acao)) {
            String tema = u.getQueryParameter("tema");
            if (tema != null) Dados.salvarTema(this, tema);
            aplicarTema();
            if (temId && !id.trim().equals(Dados.id(this))) {
                Dados.salvarId(this, id);
                WidgetMusicas.atualizarTodos(this);
            }
            return;
        }
        if ("pedir-widget".equals(acao)) { pedirWidget(); return; }
        if ("abrir".equals(acao)) { abrirOutroApp(u.getQueryParameter("u")); return; }
        if ("atualizar".equals(acao)) { Atualizador.baixar(this, u.getQueryParameter("u"), "um-so-corpo.apk"); return; }

        // "widget" (vindo do portal no navegador) ou "portal" (toque no widget)
        if (temId) {
            Dados.salvarId(this, id);
            WidgetMusicas.atualizarTodos(this);
        }
        if (aberto) carregarPortal();
    }

    private void carregarPortal() {
        String id = Dados.id(this);
        if (getBridge() == null) return;
        WebView w = getBridge().getWebView();
        if (w == null) return;
        w.loadUrl(id.isEmpty() ? "https://localhost/" : WidgetMusicas.PORTAL + Uri.encode(id));
    }

    // ícones da barra de status claros no tema escuro e escuros no tema claro
    private void aplicarTema() {
        if (!pronto) return;
        boolean claro = "claro".equals(Dados.tema(this));
        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        c.setAppearanceLightStatusBars(claro);
        c.setAppearanceLightNavigationBars(claro);
    }

    private void pedirWidget() {
        if (Build.VERSION.SDK_INT < 26) return;
        AppWidgetManager m = getSystemService(AppWidgetManager.class);
        if (m != null && m.isRequestPinAppWidgetSupported()) {
            m.requestPinAppWidget(new ComponentName(this, WidgetMusicas.class), null, null);
        }
    }

    private void abrirOutroApp(String link) {
        if (link == null || link.isEmpty()) return;
        Intent i;
        try {
            i = Intent.parseUri(link, Intent.URI_INTENT_SCHEME);
        } catch (Exception e) {
            return;
        }
        try {
            i.addCategory(Intent.CATEGORY_BROWSABLE);
            i.setComponent(null);
            startActivity(i);
        } catch (ActivityNotFoundException e) {
            String plano = i.getStringExtra("browser_fallback_url");
            if (plano != null && !plano.isEmpty()) {
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(plano))); } catch (Exception ignorado) {}
            }
        }
    }
}
