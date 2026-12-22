package br.app.umsocorpo.app;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import android.widget.Toast;

import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import java.io.File;
import java.lang.ref.WeakReference;

/* Atualiza o app sem desinstalar.
   Segurança: só baixa o APK oficial (endereço fixo abaixo). O link que chega de fora (portal, site, outro app)
   apenas pede "atualize": ele não escolhe qual arquivo é baixado.
   1) Se o Android ainda não deixa este app instalar atualizações, abre a tela da permissão
      ("Permitir desta fonte") e continua sozinho quando a pessoa volta para o app.
   2) Baixa com o DownloadManager (aparece na barra de notificações).
   3) Terminou: confere se baixou mesmo e abre o instalador ("Deseja atualizar este app?").
      Se o app estiver em segundo plano nessa hora, o instalador abre quando a pessoa voltar para o app.
   Se algo der errado, abre o download no navegador (plano B). */
public final class Atualizador {
    public static final String APK = "https://github.com/is-moraes/Gerenciador_Louvor_Novo/releases/download/app-umsocorpo/um-so-corpo.apk";
    private static final String NOME = "um-so-corpo.apk";
    private static final String TIPO = "application/vnd.android.package-archive";

    private static WeakReference<Activity> naTela = new WeakReference<>(null);

    private Atualizador() {}

    private static SharedPreferences prefs(Context c) {
        return c.getApplicationContext().getSharedPreferences("atualizador", Context.MODE_PRIVATE);
    }

    /* MainActivity avisa quando a tela aparece e some (para saber se dá para abrir o instalador agora) */
    public static void apareceu(Activity a) { naTela = new WeakReference<>(a); aoVoltar(a); }
    public static void sumiu(Activity a) { if (naTela.get() == a) naTela = new WeakReference<>(null); }

    public static void baixar(Activity a) {
        if (Build.VERSION.SDK_INT >= 26 && !a.getPackageManager().canRequestPackageInstalls()) {
            prefs(a).edit().putBoolean("pedirDepois", true).apply();
            try {
                a.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + a.getPackageName())));
                Toast.makeText(a, "Para atualizar: ative \"Permitir desta fonte\" e volte para o app.", Toast.LENGTH_LONG).show();
                return;
            } catch (Exception e) {
                prefs(a).edit().remove("pedirDepois").apply(); // sem a tela de permissão: o próprio instalador pergunta
            }
        }
        iniciar(a);
    }

    /* volta para o app: continua de onde parou (depois da permissão ou do download em segundo plano) */
    private static void aoVoltar(Activity a) {
        SharedPreferences p = prefs(a);
        if (p.getBoolean("pedirDepois", false)) {
            p.edit().remove("pedirDepois").apply();
            if (Build.VERSION.SDK_INT < 26 || a.getPackageManager().canRequestPackageInstalls()) iniciar(a);
            else Toast.makeText(a, "Sem essa permissão o Android não deixa atualizar. Toque em \"Atualizar agora\" para tentar de novo.", Toast.LENGTH_LONG).show();
            return;
        }
        long pronto = p.getLong("pronto", -1);
        if (pronto >= 0) {
            p.edit().remove("pronto").apply();
            instalar(a, pronto);
            return;
        }
        /* o Android pode ter fechado o app durante o download: se já terminou, abre o instalador */
        long baixando = p.getLong("baixando", -1);
        if (baixando >= 0) {
            int st = estado(a.getSystemService(DownloadManager.class), baixando);
            if (st == DownloadManager.STATUS_SUCCESSFUL) { p.edit().remove("baixando").apply(); instalar(a, baixando); }
            else if (st == DownloadManager.STATUS_FAILED || st == -1) p.edit().remove("baixando").apply();
        }
    }

    private static int estado(DownloadManager dm, long id) {
        Cursor c = null;
        try {
            c = dm.query(new DownloadManager.Query().setFilterById(id));
            if (c != null && c.moveToFirst()) return c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
        } catch (Exception ignorado) {
        } finally {
            if (c != null) c.close();
        }
        return -1;
    }

    private static void iniciar(Activity a) {
        final Context app = a.getApplicationContext();
        try {
            final DownloadManager dm = app.getSystemService(DownloadManager.class);
            long anterior = prefs(app).getLong("baixando", -1);
            if (anterior >= 0) {
                int st = estado(dm, anterior);
                if (st == DownloadManager.STATUS_RUNNING || st == DownloadManager.STATUS_PENDING || st == DownloadManager.STATUS_PAUSED) {
                    Toast.makeText(a, "A atualização já está baixando. Veja na barra de notificações.", Toast.LENGTH_LONG).show();
                    return;
                }
            }
            File pasta = app.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            if (pasta != null) {
                File velho = new File(pasta, NOME);
                if (velho.exists()) velho.delete();
            }
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(APK))
                .setTitle("Atualização do app")
                .setDescription("Baixando a versão nova…")
                .setMimeType(TIPO)
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
                .setDestinationInExternalFilesDir(app, Environment.DIRECTORY_DOWNLOADS, NOME);
            final long id = dm.enqueue(r);
            prefs(app).edit().putLong("baixando", id).remove("pronto").apply();
            BroadcastReceiver fim = new BroadcastReceiver() {
                @Override
                public void onReceive(Context c, Intent i) {
                    if (i.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1) != id) return;
                    try { app.unregisterReceiver(this); } catch (Exception ignorado) {}
                    prefs(app).edit().remove("baixando").apply();
                    if (estado(dm, id) != DownloadManager.STATUS_SUCCESSFUL) { abrirNoNavegador(app); return; }
                    Activity tela = naTela.get();
                    if (tela != null && !tela.isFinishing()) instalar(tela, id);
                    else prefs(app).edit().putLong("pronto", id).apply(); // abre o instalador quando voltar ao app
                }
            };
            ContextCompat.registerReceiver(app, fim, new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE), ContextCompat.RECEIVER_EXPORTED);
            Toast.makeText(a, "Baixando a atualização… Quando terminar, o Android pergunta se quer atualizar.", Toast.LENGTH_LONG).show();
        } catch (Exception e) {
            abrirNoNavegador(app);
        }
    }

    private static void instalar(Activity a, long id) {
        try {
            DownloadManager dm = a.getSystemService(DownloadManager.class);
            if (estado(dm, id) != DownloadManager.STATUS_SUCCESSFUL) { abrirNoNavegador(a); return; }
            Uri u = null;
            File pasta = a.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            File f = pasta == null ? null : new File(pasta, NOME);
            if (f != null && f.exists()) {
                try { u = FileProvider.getUriForFile(a, a.getPackageName() + ".fileprovider", f); } catch (Exception ignorado) {}
            }
            if (u == null) u = dm.getUriForDownloadedFile(id);
            if (u == null) { abrirNoNavegador(a); return; }
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(u, TIPO);
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            a.startActivity(i);
        } catch (Exception e) {
            abrirNoNavegador(a);
        }
    }

    private static void abrirNoNavegador(Context c) {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(APK));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            c.startActivity(i);
        } catch (Exception ignorado) {}
    }
}
