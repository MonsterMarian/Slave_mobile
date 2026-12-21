package cz.slave.mobil.aktivita;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;

/** Odesílání na pozadí každých 15 min (minimum Androidu). Historie využití zůstává v systému, nic se neztratí. */
public class AktivitaJob extends JobService {
    @Override
    public boolean onStartJob(JobParameters params) {
        new Thread(() -> {
            AktivitaSync.run(this);
            jobFinished(params, false);
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true;
    }

    static void naplanuj(Context c) {
        c.getSystemService(JobScheduler.class).schedule(
                new JobInfo.Builder(1, new ComponentName(c, AktivitaJob.class))
                        .setPeriodic(15 * 60_000L)
                        .setPersisted(true)
                        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                        .build());
    }
}
