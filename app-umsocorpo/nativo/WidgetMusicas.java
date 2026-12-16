package br.app.umsocorpo.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.text.style.StyleSpan;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.Locale;

/* =====================================================================
   Widget "Um Só Corpo": músicas e escala do culto que o líder publicou
   por último (o mesmo que o portal mostra ao abrir).
   - Lê ministerios/{id}.programacao direto do Firestore (leitura pública,
     igual ao portal), sem login.
   - Atualiza a cada 15 min (TarefaWidget, mínimo do Android), sempre que o app abre
     e no botão ↻ do próprio widget.
   - Guarda a última resposta: sem internet, mostra a última lista.
   - Tocar no widget abre o app, já no portal da igreja.
   ===================================================================== */
public class WidgetMusicas extends AppWidgetProvider {
    public static final String PORTAL = "https://louvo-gerent.netlify.app/front.html?id=";
    private static final String BANCO =
        "https://firestore.googleapis.com/v1/projects/ministerio-de-louvor-e2eb3/databases/(default)/documents/ministerios/";
    private static final String[][] GRUPOS = {
        {"vocal", "Vocal"}, {"instrumental", "Instrumental"}, {"multimidia", "Multimídia"}, {"midia", "Mídia/Som"}
    };
    private static final int COR_NUM = Color.parseColor("#8EA2FF");
    private static final int COR_ROT = Color.parseColor("#A2ABC8");

    /* toque no ↻ do widget */
    public static final String ACAO_ATUALIZAR = "br.app.umsocorpo.app.ATUALIZAR_WIDGET";

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        desenhar(c, m, ids);
        TarefaWidget.agendar(c);
        buscar(c, goAsync(), null);
    }

    @Override
    public void onReceive(Context c, Intent intent) {
        if (intent != null && ACAO_ATUALIZAR.equals(intent.getAction())) {
            int[] ids = ids(c);
            if (ids.length > 0) {
                RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.widget_musicas);
                rv.setTextViewText(R.id.tvRodape, "Atualizando…");
                AppWidgetManager.getInstance(c).partiallyUpdateAppWidget(ids, rv);
            }
            buscar(c, goAsync(), null);
            return;
        }
        super.onReceive(c, intent);
    }

    // primeiro widget colocado: liga a atualização a cada 15 min; último retirado: desliga
    @Override
    public void onEnabled(Context c) { TarefaWidget.agendar(c); }

    @Override
    public void onDisabled(Context c) { TarefaWidget.cancelar(c); }

    public static int quantos(Context c) {
        return ids(c).length;
    }

    private static int[] ids(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        return m.getAppWidgetIds(new ComponentName(c, WidgetMusicas.class));
    }

    public static void atualizarTodos(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        desenhar(c, m, ids(c));
        TarefaWidget.agendar(c);
        buscar(c, null, null);
    }

    /* busca a programação no banco e redesenha; "fim" avisa quem pediu (a tarefa de 15 min) */
    static void buscar(Context c, final PendingResult pr, final Runnable fim) {
        final Context app = c.getApplicationContext();
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    String id = Dados.id(app);
                    if (!id.isEmpty()) {
                        String json = baixar(BANCO + Uri.encode(id) + "?mask.fieldPaths=programacao");
                        if (json != null) Dados.salvarJson(app, json);
                    }
                } catch (Exception e) {
                    // sem internet: fica a última lista guardada
                } finally {
                    desenhar(app, AppWidgetManager.getInstance(app), ids(app));
                    if (pr != null) pr.finish();
                    if (fim != null) fim.run();
                }
            }
        }).start();
    }

    private static String baixar(String endereco) throws Exception {
        HttpURLConnection con = (HttpURLConnection) new URL(endereco).openConnection();
        con.setConnectTimeout(8000);
        con.setReadTimeout(8000);
        try {
            if (con.getResponseCode() != 200) return null;
            InputStream in = con.getInputStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] b = new byte[8192];
            int n;
            while ((n = in.read(b)) > 0) out.write(b, 0, n);
            return out.toString("UTF-8");
        } finally {
            con.disconnect();
        }
    }

    /* ── leitura do formato do Firestore (REST) ── */
    private static class Culto {
        int semana;
        List<String> musicas = new ArrayList<>();
        List<String[]> escala = new ArrayList<>();
    }

    private static String texto(JSONObject v) {
        if (v == null) return "";
        if (v.has("stringValue")) return v.optString("stringValue", "");
        if (v.has("integerValue")) return v.optString("integerValue", "");
        return "";
    }

    private static JSONArray lista(JSONObject campos, String chave) {
        JSONObject v = campos == null ? null : campos.optJSONObject(chave);
        JSONObject a = v == null ? null : v.optJSONObject("arrayValue");
        JSONArray vs = a == null ? null : a.optJSONArray("values");
        return vs == null ? new JSONArray() : vs;
    }

    private static Culto ler(String json) {
        try {
            JSONObject raiz = new JSONObject(json);
            JSONObject f = raiz.optJSONObject("fields");
            JSONObject prog = f == null ? null : f.optJSONObject("programacao");
            JSONObject mv = prog == null ? null : prog.optJSONObject("mapValue");
            JSONObject campos = mv == null ? null : mv.optJSONObject("fields");
            Culto c = new Culto();
            if (campos == null) return c;
            try { c.semana = Integer.parseInt(texto(campos.optJSONObject("semana"))); } catch (Exception e) { c.semana = 0; }
            JSONArray rep = lista(campos, "repertorio");
            for (int i = 0; i < rep.length(); i++) {
                JSONObject m = rep.optJSONObject(i);
                JSONObject mf = m == null || m.optJSONObject("mapValue") == null ? null : m.optJSONObject("mapValue").optJSONObject("fields");
                String nome = mf == null ? "" : texto(mf.optJSONObject("nome")).trim();
                if (!nome.isEmpty()) c.musicas.add(nome);
            }
            for (String[] g : GRUPOS) {
                JSONArray p = lista(campos, g[0]);
                StringBuilder nomes = new StringBuilder();
                for (int i = 0; i < p.length(); i++) {
                    String n = texto(p.optJSONObject(i)).trim();
                    if (n.isEmpty()) continue;
                    if (nomes.length() > 0) nomes.append(", ");
                    nomes.append(n);
                }
                if (nomes.length() > 0) c.escala.add(new String[]{g[1], nomes.toString()});
            }
            return c;
        } catch (Exception e) {
            return null;
        }
    }

    /* domingo da semana ISO (igual ao portal: domingoISO) */
    private static String domingo(int semana) {
        Calendar j4 = Calendar.getInstance();
        int ano = j4.get(Calendar.YEAR);
        j4.clear();
        j4.set(ano, Calendar.JANUARY, 4, 12, 0, 0);
        int d4 = (j4.get(Calendar.DAY_OF_WEEK) + 5) % 7; // segunda = 0
        j4.add(Calendar.DAY_OF_MONTH, -d4 + (semana - 1) * 7 + 6);
        return String.format(Locale.US, "%02d/%02d", j4.get(Calendar.DAY_OF_MONTH), j4.get(Calendar.MONTH) + 1);
    }

    private static CharSequence textoMusicas(List<String> ms) {
        SpannableStringBuilder s = new SpannableStringBuilder();
        for (int i = 0; i < ms.size(); i++) {
            if (i > 0) s.append("\n");
            int ini = s.length();
            s.append(String.valueOf(i + 1)).append("  ");
            s.setSpan(new ForegroundColorSpan(COR_NUM), ini, s.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            s.setSpan(new StyleSpan(Typeface.BOLD), ini, s.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            s.append(ms.get(i));
        }
        return s;
    }

    private static CharSequence textoEscala(List<String[]> es) {
        SpannableStringBuilder s = new SpannableStringBuilder();
        for (int i = 0; i < es.size(); i++) {
            if (i > 0) s.append("\n");
            int ini = s.length();
            s.append(es.get(i)[0]).append(": ");
            s.setSpan(new ForegroundColorSpan(COR_ROT), ini, s.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            s.append(es.get(i)[1]);
        }
        return s;
    }

    static void desenhar(Context c, AppWidgetManager m, int[] ids) {
        if (ids == null || ids.length == 0) return;
        String id = Dados.id(c);
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.widget_musicas);
        // tocar no widget abre o app (que mostra o portal da igreja)
        Intent abrir = new Intent(Intent.ACTION_VIEW, Uri.parse("umsocorpo://portal"), c, MainActivity.class);
        if (id.isEmpty()) {
            rv.setTextViewText(R.id.tvData, "");
            rv.setTextViewText(R.id.tvMusicas, "Abra o app Um Só Corpo para escolher a sua igreja.");
            rv.setTextViewText(R.id.tvEscala, "");
            rv.setTextViewText(R.id.tvRodape, "Toque para abrir o app");
        } else {
            String json = Dados.json(c);
            Culto cu = json.isEmpty() ? null : ler(json);
            if (cu == null) {
                rv.setTextViewText(R.id.tvData, "");
                rv.setTextViewText(R.id.tvMusicas, json.isEmpty() ? "Carregando…" : "Não consegui ler a programação.");
                rv.setTextViewText(R.id.tvEscala, "");
            } else {
                rv.setTextViewText(R.id.tvData, cu.semana > 0 ? "Domingo " + domingo(cu.semana) : "");
                rv.setTextViewText(R.id.tvMusicas, cu.musicas.isEmpty() ? "O repertório ainda não foi publicado." : textoMusicas(cu.musicas));
                rv.setTextViewText(R.id.tvEscala, cu.escala.isEmpty() ? "A escala ainda não foi publicada." : textoEscala(cu.escala));
            }
            long em = Dados.em(c);
            String hora = "";
            if (em > 0) {
                Calendar k = Calendar.getInstance();
                k.setTimeInMillis(em);
                hora = String.format(Locale.US, " · atualizado %02d:%02d", k.get(Calendar.HOUR_OF_DAY), k.get(Calendar.MINUTE));
            }
            rv.setTextViewText(R.id.tvRodape, "Toque para abrir o app" + hora);
        }
        abrir.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent pi = PendingIntent.getActivity(c, 0, abrir, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        rv.setOnClickPendingIntent(R.id.raiz, pi);
        Intent atualizar = new Intent(c, WidgetMusicas.class).setAction(ACAO_ATUALIZAR);
        PendingIntent pa = PendingIntent.getBroadcast(c, 1, atualizar, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        rv.setOnClickPendingIntent(R.id.btAtualizar, pa);
        m.updateAppWidget(ids, rv);
    }
}
