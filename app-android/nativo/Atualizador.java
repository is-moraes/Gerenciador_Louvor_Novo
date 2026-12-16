package br.app.umsocorpo.retorno;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.Uri;
import android.os.Environment;
import android.widget.Toast;

import androidx.core.content.ContextCompat;

import java.io.File;

/* Atualiza o app sem desinstalar: baixa o APK novo (DownloadManager, com aviso na barra de notificações)
   e, quando termina, abre o instalador do Android ("Deseja instalar esta atualização?").
   Fora da Play Store o Android sempre pede essa confirmação. Se algo falhar, abre o link no navegador. */
public final class Atualizador {
    private static final String PERMITIDO = "https://github.com/is-moraes/Gerenciador_Louvor_Novo/releases/";
    private static final String TIPO = "application/vnd.android.package-archive";

    private Atualizador() {}

    public static void baixar(final Activity a, final String url, String nome) {
        if (url == null || !url.startsWith(PERMITIDO)) return; // só baixa APK das releases do Um Só Corpo
        try {
            final DownloadManager dm = a.getSystemService(DownloadManager.class);
            File pasta = a.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            if (pasta != null) {
                File velho = new File(pasta, nome);
                if (velho.exists()) velho.delete();
            }
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url))
                .setTitle(nome)
                .setDescription("Baixando a atualização…")
                .setMimeType(TIPO)
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setDestinationInExternalFilesDir(a, Environment.DIRECTORY_DOWNLOADS, nome);
            final long id = dm.enqueue(r);
            BroadcastReceiver fim = new BroadcastReceiver() {
                @Override
                public void onReceive(Context c, Intent i) {
                    if (i.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1) != id) return;
                    try { a.unregisterReceiver(this); } catch (Exception ignorado) {}
                    instalar(a, dm, id, url);
                }
            };
            ContextCompat.registerReceiver(a, fim, new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE), ContextCompat.RECEIVER_EXPORTED);
            Toast.makeText(a, "Baixando a atualização… Quando terminar, o Android pergunta se quer instalar.", Toast.LENGTH_LONG).show();
        } catch (Exception e) {
            abrirNoNavegador(a, url);
        }
    }

    private static void instalar(Activity a, DownloadManager dm, long id, String url) {
        try {
            Uri u = dm.getUriForDownloadedFile(id);
            if (u == null) { abrirNoNavegador(a, url); return; }
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(u, TIPO);
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            a.startActivity(i);
        } catch (Exception e) {
            abrirNoNavegador(a, url);
        }
    }

    private static void abrirNoNavegador(Activity a, String url) {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            a.startActivity(i);
        } catch (Exception ignorado) {}
    }
}
