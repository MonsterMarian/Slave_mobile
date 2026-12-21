package cz.slave.mobil.aktivita;

import android.app.Notification;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

/** Z oznámení přehrávání (YouTube, Spotify…) bere název videa/skladby. Jiná oznámení ignoruje. */
public class MediaListener extends NotificationListenerService {
    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        zapis(sbn);
    }

    @Override
    public void onNotificationRemoved(StatusBarNotification sbn) {
        zapis(sbn); // konec přehrávání = konec záznamu
    }

    private void zapis(StatusBarNotification sbn) {
        Bundle x = sbn.getNotification().extras;
        if (!x.containsKey(Notification.EXTRA_MEDIA_SESSION)) return;
        CharSequence titulek = x.getCharSequence(Notification.EXTRA_TITLE);
        if (titulek == null || titulek.length() == 0) return;
        AktivitaSync.media(this, sbn.getPackageName(), titulek.toString(), System.currentTimeMillis());
    }
}
