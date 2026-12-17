package cz.slave.mobil.calls;

import android.accessibilityservice.AccessibilityService;
import android.content.Context;
import android.provider.Settings;
import android.util.Log;
import android.view.accessibility.AccessibilityEvent;

/**
 * Lehká AccessibilityService bez čtení obsahu obrazovky.
 * Na Androidu 10–15 (včetně Xiaomi HyperOS) umožňuje spolehlivé nahrávání zvuku
 * během aktivního telefonního hovoru (AudioSource.VOICE_RECOGNITION) a brání
 * systému ve ztlumení mikrofonu na pozadí.
 */
public class CallAccessibilityService extends AccessibilityService {
    private static final String TAG = "CallAccessibilitySvc";

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        Log.i(TAG, "CallAccessibilityService connected");
        if (CallStorage.isMonitoringEnabled(this) && !CallMonitorService.isRunning()) {
            CallMonitorService.start(this);
        }
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        // Nečteme obsah obrazovky; služba slouží jen pro povolení nahrávání hovoru.
    }

    @Override
    public void onInterrupt() {}

    public static boolean isEnabled(Context ctx) {
        try {
            String enabled = Settings.Secure.getString(
                    ctx.getContentResolver(),
                    Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
            );
            if (enabled == null || enabled.isEmpty()) return false;
            String expected = ctx.getPackageName() + "/" + CallAccessibilityService.class.getName();
            String shortName = ctx.getPackageName() + "/.calls.CallAccessibilityService";
            return enabled.contains(expected) || enabled.contains(shortName);
        } catch (Throwable t) {
            return false;
        }
    }
}
