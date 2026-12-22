package br.app.umsocorpo.app;

import android.content.Context;
import android.content.SharedPreferences;

/* Guarda no aparelho a igreja escolhida, o tema do portal e a última resposta do banco (para o widget mostrar mesmo sem internet). */
public final class Dados {
    private static final String ARQ = "umsocorpo";

    private Dados() {}

    private static SharedPreferences p(Context c) {
        return c.getApplicationContext().getSharedPreferences(ARQ, Context.MODE_PRIVATE);
    }

    public static String id(Context c) { return p(c).getString("ministerioId", ""); }

    public static void salvarId(Context c, String id) {
        String novo = id == null ? "" : id.trim();
        if (!novo.isEmpty() && !novo.matches("[A-Za-z0-9_-]{1,128}")) return; // id de igreja inválido: ignora
        if (!novo.equals(id(c))) p(c).edit().putString("ministerioId", novo).remove("json").remove("em").apply();
    }

    public static String json(Context c) { return p(c).getString("json", ""); }

    public static long em(Context c) { return p(c).getLong("em", 0L); }

    public static String tema(Context c) { return p(c).getString("tema", "escuro"); }

    public static void salvarTema(Context c, String tema) {
        p(c).edit().putString("tema", "claro".equals(tema) ? "claro" : "escuro").apply();
    }

    public static void salvarJson(Context c, String json) {
        p(c).edit().putString("json", json).putLong("em", System.currentTimeMillis()).apply();
    }
}
