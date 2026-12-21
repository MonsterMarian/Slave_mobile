package cz.slave.mobil.aktivita;

import android.content.Intent;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Most k sledování aktivity telefonu (src/lib/aktivita.ts): stav, oprávnění, přihlášení pro odesílání na pozadí.
 * Sběr a odesílání dělá AktivitaSync, na pozadí AktivitaJob každých 15 min.
 */
@CapacitorPlugin(name = "Aktivita")
public class AktivitaPlugin extends Plugin {
    @Override
    public void load() {
        AktivitaJob.naplanuj(getContext());
    }

    @PluginMethod
    public void stav(PluginCall call) {
        try {
            call.resolve(JSObject.fromJSONObject(AktivitaSync.stav(getContext())));
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void prihlasit(PluginCall call) {
        String email = call.getString("email"), heslo = call.getString("heslo");
        if (email == null || heslo == null) {
            call.reject("chybí e-mail nebo heslo");
            return;
        }
        new Thread(() -> {
            try {
                AktivitaSync.prihlasit(getContext(), email, heslo);
                AktivitaSync.run(getContext());
                call.resolve();
            } catch (Exception e) {
                call.reject(e.getMessage());
            }
        }).start();
    }

    @PluginMethod
    public void odhlasit(PluginCall call) {
        AktivitaSync.odhlasit(getContext());
        call.resolve();
    }

    @PluginMethod
    public void odeslat(PluginCall call) {
        new Thread(() -> {
            AktivitaSync.run(getContext());
            call.resolve();
        }).start();
    }

    @PluginMethod
    public void povolitVyuziti(PluginCall call) {
        getActivity().startActivity(new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS));
        call.resolve();
    }

    @PluginMethod
    public void povolitOznameni(PluginCall call) {
        getActivity().startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS));
        call.resolve();
    }
}
