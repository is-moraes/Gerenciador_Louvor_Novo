package br.app.umsocorpo.app;

/* =====================================================================
   Telinha — o vídeo continua numa janelinha enquanto a pessoa usa o celular
   ---------------------------------------------------------------------
   É o picture-in-picture do Android (8 ou mais novo). O app encolhe inteiro,
   então www/telinha.js esconde o resto do portal e deixa só o vídeo.
     • saiu do app com um vídeo tocando: entra na telinha sozinho;
     • botão "Telinha" no player: entra na hora;
     • na telinha: anterior, tocar/pausar e próxima;
     • fechou a telinha ou apagou a tela: o vídeo pausa.
   O portal (site) não muda: o app põe o telinha.js na página quando ela abre.
   ===================================================================== */

import android.annotation.TargetApi;
import android.app.Activity;
import android.app.PendingIntent;
import android.app.PictureInPictureParams;
import android.app.RemoteAction;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.os.SystemClock;
import android.util.Rational;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import androidx.core.content.ContextCompat;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;

class Telinha {
    private static final String ACAO = "br.app.umsocorpo.app.TELINHA";

    private final Activity tela;
    private final WebView web;
    private final boolean existe;
    private boolean tocando = false, controles = false, anterior = false, proxima = false;
    private boolean dentro = false;
    private long saiuEm = -9999;
    private BroadcastReceiver ouvinte;

    Telinha(Activity tela, WebView web) {
        this.tela = tela;
        this.web = web;
        existe = Build.VERSION.SDK_INT >= 26 && tela.getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE);
        if (!existe) return;
        web.addJavascriptInterface(new Portal(), "UscTelinha");
        ouvinte = new BroadcastReceiver() {
            @Override public void onReceive(Context c, Intent i) {
                String o = i.getStringExtra("o");
                if ("anterior".equals(o) || "tocar".equals(o) || "proxima".equals(o)) comando(o);
            }
        };
        ContextCompat.registerReceiver(tela, ouvinte, new IntentFilter(ACAO), ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    /** O que a página pode pedir. Não recebe endereço nem texto: só liga e desliga a telinha. */
    private class Portal {
        @JavascriptInterface
        public void estado(final boolean t, final boolean c, final boolean a, final boolean p) {
            tela.runOnUiThread(() -> {
                tocando = t; controles = c; anterior = a; proxima = p;
                aplicar();
            });
        }

        @JavascriptInterface
        public void entrar() { tela.runOnUiThread(Telinha.this::entrarAgora); }
    }

    void paginaComecou() {
        tocando = false;
        if (!existe) return;
        aplicar();
        web.postDelayed(this::paginaAbriu, 6000);   // garantia, se o aviso de "página pronta" não vier (pôr duas vezes não faz mal)
    }

    void paginaAbriu() {
        if (!existe) return;
        String u = web.getUrl();
        if (u == null || !u.startsWith("https://louvo-gerent.netlify.app/")) return;
        try (InputStream f = tela.getAssets().open("public/telinha.js")) {
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            byte[] buf = new byte[8192]; int n;
            while ((n = f.read(buf)) > 0) b.write(buf, 0, n);
            web.evaluateJavascript(b.toString("UTF-8"), null);
        } catch (Exception e) { /* sem o arquivo, o app segue como antes */ }
    }

    /** Botão Início, no Android 8 a 11. Do 12 em diante o sistema entra sozinho (setAutoEnterEnabled). */
    void saindo() { if (existe && tocando && Build.VERSION.SDK_INT < 31) entrarAgora(); }

    void mudou(boolean agora) {
        if (!existe) return;
        if (dentro && !agora) saiuEm = SystemClock.elapsedRealtime();
        dentro = agora;
        js("modo(" + agora + ")");
    }

    /** Fechou a telinha ou apagou a tela com ela aberta: pausa. Quem só minimiza o app fica como antes.
        (A ordem dos avisos do Android varia, por isso também vale "saiu da telinha agora há pouco".) */
    void parou() {
        if (existe && (dentro || SystemClock.elapsedRealtime() - saiuEm < 1500)) comando("parar");
    }

    void voltou() {
        if (existe && Build.VERSION.SDK_INT >= 26) comando(tela.isInPictureInPictureMode() ? "voltar" : "reabriu");
    }

    void fim() { if (ouvinte != null) { tela.unregisterReceiver(ouvinte); ouvinte = null; } }

    private void comando(String o) { js("cmd('" + o + "')"); }
    private void js(String s) { web.evaluateJavascript("window.uscTelinha&&uscTelinha." + s, null); }

    private void entrarAgora() {
        if (!existe || Build.VERSION.SDK_INT < 26) return;
        try { tela.enterPictureInPictureMode(params()); } catch (Exception e) { /* desligado nas configurações do app, por exemplo */ }
    }

    private void aplicar() {
        if (Build.VERSION.SDK_INT < 26) return;
        try { tela.setPictureInPictureParams(params()); } catch (Exception e) { /* idem */ }
    }

    @TargetApi(26)
    private PictureInPictureParams params() {
        ArrayList<RemoteAction> l = new ArrayList<>();
        if (controles) {
            l.add(botao(1, "anterior", "Anterior", android.R.drawable.ic_media_previous, anterior));
            l.add(botao(2, "tocar", tocando ? "Pausar" : "Tocar", tocando ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play, true));
            l.add(botao(3, "proxima", "Próxima", android.R.drawable.ic_media_next, proxima));
        }
        PictureInPictureParams.Builder b = new PictureInPictureParams.Builder().setAspectRatio(new Rational(16, 9)).setActions(l);
        if (Build.VERSION.SDK_INT >= 31) b.setAutoEnterEnabled(tocando);
        return b.build();
    }

    @TargetApi(26)
    private RemoteAction botao(int n, String o, String nome, int icone, boolean ligado) {
        Intent i = new Intent(ACAO).setPackage(tela.getPackageName()).putExtra("o", o);
        PendingIntent p = PendingIntent.getBroadcast(tela, 700 + n, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        RemoteAction r = new RemoteAction(Icon.createWithResource(tela, icone), nome, nome, p);
        r.setEnabled(ligado);
        return r;
    }
}
