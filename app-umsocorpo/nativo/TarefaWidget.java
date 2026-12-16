package br.app.umsocorpo.app;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;

/* Atualiza o widget a cada 15 minutos (o menor intervalo que o Android permite para tarefas em segundo plano).
   Só roda com internet; em economia de bateria o Android pode atrasar. Continua depois de reiniciar o celular. */
public class TarefaWidget extends JobService {
    private static final int ID = 4210;
    private static final long INTERVALO = 15 * 60 * 1000L;

    public static void agendar(Context c) {
        JobScheduler js = c.getSystemService(JobScheduler.class);
        if (js == null) return;
        if (WidgetMusicas.quantos(c) == 0) return;
        for (JobInfo j : js.getAllPendingJobs()) {
            if (j.getId() == ID) return; // já está agendada
        }
        JobInfo info = new JobInfo.Builder(ID, new ComponentName(c, TarefaWidget.class))
            .setPeriodic(INTERVALO)
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setPersisted(true)
            .build();
        try { js.schedule(info); } catch (Exception ignorado) {}
    }

    public static void cancelar(Context c) {
        JobScheduler js = c.getSystemService(JobScheduler.class);
        if (js != null) js.cancel(ID);
    }

    @Override
    public boolean onStartJob(final JobParameters p) {
        WidgetMusicas.buscar(this, null, new Runnable() {
            @Override
            public void run() { jobFinished(p, false); }
        });
        return true; // a busca termina numa thread
    }

    @Override
    public boolean onStopJob(JobParameters p) {
        return true; // se o Android interromper, tenta de novo
    }
}
