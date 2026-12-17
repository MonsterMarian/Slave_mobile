package cz.slave.mobil.calls;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

/**
 * Po restartu telefonu znovu spustí hlídání odchozích hovorů z Vodafone SIM.
 */
public class BootReceiver extends BroadcastReceiver {
    private static final String TAG = "SlaveBootReceiver";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(action) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            if (CallStorage.isMonitoringEnabled(context)) {
                Log.i(TAG, "Starting CallMonitorService on " + action);
                CallMonitorService.start(context);
            }
        }
    }
}
