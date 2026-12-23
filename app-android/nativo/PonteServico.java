package br.app.umsocorpo.retorno;

/* Mantém a ponte dos iPhones ligada com a tela apagada: serviço em primeiro plano
   (mostra uma notificação) + Wi-Fi e processador acordados. */

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import java.io.IOException;
import java.net.Inet4Address;
import java.net.InetSocketAddress;
import java.net.Socket;

public class PonteServico extends Service {

    static final int PORTA = 8787;
    private static final String CANAL = "ponte";
    private static ServidorPonte servidor;
    static volatile int porta = 0;

    private WifiManager.WifiLock travaWifi;
    private PowerManager.WakeLock travaCpu;

    /** O servidor é um só para o app inteiro. */
    static synchronized ServidorPonte servidor(Context c) {
        final Context app = c.getApplicationContext();
        if (servidor == null) servidor = new ServidorPonte(
            caminho -> app.getAssets().open("public/" + caminho),
            (host, p, ms) -> {
                // sempre pelo Wi-Fi, mesmo com os dados móveis ligados
                Network w = wifi(app);
                Socket s = w != null ? w.getSocketFactory().createSocket() : new Socket();
                try { s.connect(new InetSocketAddress(host, p), ms); return s; }
                catch (IOException e) { s.close(); throw e; }
            });
        return servidor;
    }

    static Network wifi(Context c) {
        ConnectivityManager cm = (ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return null;
        for (Network n : cm.getAllNetworks()) {
            NetworkCapabilities k = cm.getNetworkCapabilities(n);
            if (k != null && k.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) && !k.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return n;
        }
        return null;
    }

    /** IP deste celular no Wi-Fi (é o endereço que vai no QR Code). */
    static String ip(Context c) {
        ConnectivityManager cm = (ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE);
        Network n = wifi(c);
        LinkProperties lp = n == null || cm == null ? null : cm.getLinkProperties(n);
        if (lp != null) for (LinkAddress a : lp.getLinkAddresses())
            if (a.getAddress() instanceof Inet4Address && !a.getAddress().isLoopbackAddress()) return a.getAddress().getHostAddress();
        return null;
    }

    @Override
    public int onStartCommand(Intent i, int flags, int id) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel(CANAL, "Ponte para iPhones", NotificationManager.IMPORTANCE_LOW));
            b = new Notification.Builder(this, CANAL);
        } else b = new Notification.Builder(this);
        Intent abrir = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        Notification n = b.setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
            .setContentTitle("Meu Retorno: iPhones liberados")
            .setContentText("Deixe este celular no Wi-Fi da mesa até o fim do culto.")
            .setContentIntent(PendingIntent.getActivity(this, 0, abrir, PendingIntent.FLAG_IMMUTABLE))
            .setOngoing(true).build();
        if (Build.VERSION.SDK_INT >= 29) startForeground(71, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE);
        else startForeground(71, n);

        if (!servidor(this).estaLigado()) { stopSelf(); return START_NOT_STICKY; }   // o Android reabriu sozinho, sem dados
        if (travaWifi == null) {
            WifiManager w = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
            travaWifi = w.createWifiLock(Build.VERSION.SDK_INT >= 34 ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY : WifiManager.WIFI_MODE_FULL_HIGH_PERF, "meuretorno:ponte");
            travaWifi.setReferenceCounted(false);
            travaWifi.acquire();
            PowerManager p = (PowerManager) getSystemService(POWER_SERVICE);
            travaCpu = p.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "meuretorno:ponte");
            travaCpu.setReferenceCounted(false);
            travaCpu.acquire(6 * 60 * 60 * 1000L);   // no máximo 6 horas, se alguém esquecer ligado
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        if (travaWifi != null && travaWifi.isHeld()) travaWifi.release();
        if (travaCpu != null && travaCpu.isHeld()) travaCpu.release();
        servidor(this).desligar();
        porta = 0;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent i) { return null; }
}
