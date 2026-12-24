package br.app.umsocorpo.app;

import android.appwidget.AppWidgetManager;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebView;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

// Copiado pelo workflow do APK (app-umsocorpo/nativo/).
// O app abre o PORTAL da igreja (front.html?id=...) dentro dele, como aplicativo.
// Conversa com o portal por links umsocorpo://...:
//   umsocorpo://widget?id=X        o portal (no navegador) abre o app já com a igreja
//   umsocorpo://portal             toque no widget: abre o app no portal
//   umsocorpo://app?id=X&tema=T    o portal (dentro do app) avisa a igreja e o tema
//   umsocorpo://pedir-widget       o portal pede para pôr o widget na tela inicial
//   umsocorpo://abrir?u=intent://… abre outro app (ex.: Meu Retorno), com plano B
//   umsocorpo://atualizar?u=<APK>   baixa a versão nova do app e abre o instalador (sem desinstalar)
//
// Segurança (12/2026): qualquer site ou app pode abrir um link umsocorpo://, então tudo que chega
// por ele é conferido: o id da igreja só pode ter letras, números, _ e -; "atualizar" baixa só o APK
// oficial (o endereço que vem no link é ignorado); "abrir" não deixa repassar permissões de arquivos
// deste app para outro app nem abrir arquivos (content://, file://).
public class MainActivity extends BridgeActivity {
    private static final java.util.regex.Pattern ID_OK = java.util.regex.Pattern.compile("^[A-Za-z0-9_-]{1,128}$");
    private boolean pronto = false;
    private Telinha telinha;   // vídeo na janelinha (picture-in-picture)

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(UmSoCorpoPlugin.class);
        tratar(getIntent(), false);
        super.onCreate(savedInstanceState);
        pronto = true;
        aplicarTema();
        if (getBridge() != null && getBridge().getWebView() != null) {
            telinha = new Telinha(this, getBridge().getWebView());
            getBridge().addWebViewListener(new WebViewListener() {
                @Override public void onPageStarted(WebView w) { telinha.paginaComecou(); }
                @Override public void onPageLoaded(WebView w) { telinha.paginaAbriu(); }
            });
        }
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
        Atualizador.apareceu(this);
    }

    @Override
    public void onPause() {
        Atualizador.sumiu(this);
        super.onPause();
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (telinha != null) telinha.saindo();
    }

    @Override
    public void onPictureInPictureModeChanged(boolean dentro, Configuration c) {
        super.onPictureInPictureModeChanged(dentro, c);
        if (telinha != null) telinha.mudou(dentro);
    }

    @Override
    public void onStart() {
        super.onStart();
        if (telinha != null) telinha.voltou();
    }

    @Override
    public void onStop() {
        if (telinha != null) telinha.parou();
        super.onStop();
    }

    @Override
    public void onDestroy() {
        if (telinha != null) telinha.fim();
        super.onDestroy();
    }

    /** Links umsocorpo:// do próprio portal: resolve aqui dentro, sem sair do app e voltar. */
    void tratarLink(Uri u) { tratar(new Intent(Intent.ACTION_VIEW, u), true); }

    private void tratar(Intent intent, boolean aberto) {
        if (intent == null) return;
        Uri u = intent.getData();
        if (u == null || !"umsocorpo".equals(u.getScheme())) return;
        String acao = u.getHost() == null ? "" : u.getHost();
        String id = u.getQueryParameter("id");
        if (id != null) id = id.trim();
        boolean temId = id != null && ID_OK.matcher(id).matches();

        if ("app".equals(acao)) {
            String tema = u.getQueryParameter("tema");
            if (tema != null) Dados.salvarTema(this, tema);
            aplicarTema();
            if (temId && !id.equals(Dados.id(this))) {
                Dados.salvarId(this, id);
                WidgetMusicas.atualizarTodos(this);
            }
            return;
        }
        if ("pedir-widget".equals(acao)) { pedirWidget(); return; }
        if ("abrir".equals(acao)) { abrirOutroApp(u.getQueryParameter("u")); return; }
        if ("atualizar".equals(acao)) { Atualizador.baixar(this); return; }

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
        // mesmo cuidado do Chrome com links intent://: só abre telas "de navegador" e não repassa permissões
        i.addCategory(Intent.CATEGORY_BROWSABLE);
        i.setComponent(null);
        i.setSelector(null);
        i.setClipData(null);
        i.setFlags(i.getFlags() & ~(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION));
        Uri dado = i.getData();
        String esq = dado == null || dado.getScheme() == null ? "" : dado.getScheme().toLowerCase(java.util.Locale.ROOT);
        if (esq.equals("content") || esq.equals("file") || esq.equals("javascript") || esq.equals("data")) return;
        String plano = i.getStringExtra("browser_fallback_url");
        try {
            startActivity(i);
        } catch (ActivityNotFoundException e) {
            if (plano != null && plano.startsWith("https://")) {
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(plano)).addCategory(Intent.CATEGORY_BROWSABLE)); } catch (Exception ignorado) {}
            }
        } catch (Exception ignorado) {}
    }
}
