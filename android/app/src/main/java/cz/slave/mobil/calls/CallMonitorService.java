package cz.slave.mobil.calls;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.telephony.PhoneStateListener;
import android.telephony.TelephonyCallback;
import android.telephony.TelephonyManager;
import android.util.Log;

import androidx.annotation.Nullable;
import androidx.annotation.RequiresApi;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONObject;

import java.io.File;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import cz.slave.mobil.MainActivity;

/**
 * Služba na pozadí, která hlídá stav hovorů konkrétně na SIM kartě Vodafone.
 * Jakmile odstartuje odchozí hovor z Vodafone (případně i příchozí podle nastavení),
 * spustí nahrávání do WAV, po zavěšení doplní číslo/kontakt z CallLogu,
 * uloží záznam do CallStorage a automaticky spustí český přepis.
 */
public class CallMonitorService extends Service {
    private static final String TAG = "CallMonitorService";
    private static final String CHANNEL_ID = "slave_call_monitor";
    private static final int NOTIFICATION_ID = 4201;

    private static volatile CallMonitorService instance;
    private static volatile boolean running = false;

    private final WavAudioRecorder recorder = new WavAudioRecorder();
    private final ExecutorService bgExecutor = Executors.newSingleThreadExecutor();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private TelephonyManager vodafoneTm;
    private Object activeCallback; // TelephonyCallback (API 31+) nebo PhoneStateListener
    private VodafoneSimHelper.SimInfo currentSim;

    private int lastState = TelephonyManager.CALL_STATE_IDLE;
    private boolean sawRinging = false;
    private long callStartedAtMs = 0L;
    private String currentDirection = "outgoing";
    private int savedVoiceVolume = -1;
    private boolean speakerForced = false;
    private final Runnable enableSpeakerTask = this::enableSpeakerphoneNow;

    public static boolean isRunning() {
        return running;
    }

    public static boolean isCurrentlyRecording() {
        CallMonitorService svc = instance;
        return svc != null && svc.recorder.isRecording();
    }

    public static void start(Context ctx) {
        Intent i = new Intent(ctx.getApplicationContext(), CallMonitorService.class);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ctx.getApplicationContext().startForegroundService(i);
            } else {
                ctx.getApplicationContext().startService(i);
            }
        } catch (Throwable t) {
            Log.e(TAG, "Cannot start CallMonitorService", t);
        }
    }

    public static void stop(Context ctx) {
        ctx.getApplicationContext().stopService(new Intent(ctx.getApplicationContext(), CallMonitorService.class));
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        running = true;
        createNotificationChannel();
        startForegroundCompat(false);
        registerVodafoneListener();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        running = true;
        if (vodafoneTm == null) {
            registerVodafoneListener();
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        unregisterVodafoneListener();
        if (recorder.isRecording()) {
            finishRecording(false);
        }
        running = false;
        instance = null;
        bgExecutor.shutdownNow();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID,
                    "Nahrávání hovorů Vodafone",
                    NotificationManager.IMPORTANCE_LOW
            );
            ch.setDescription("Sleduje odchozí hovory z Vodafone SIM pro automatické nahrávání a přepis.");
            ch.setShowBadge(false);
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(ch);
        }
    }

    private void startForegroundCompat(boolean recordingNow) {
        Intent openApp = new Intent(this, MainActivity.class);
        PendingIntent pi = PendingIntent.getActivity(
                this, 0, openApp, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );
        String simLabel = currentSim != null ? currentSim.carrierName : "Vodafone";
        String title = recordingNow ? "Nahrávám hovor (" + simLabel + ")" : "S/_ave hlídá hovory (" + simLabel + ")";
        String text = recordingNow ? "Hovor se ukládá a po skončení se přepíše." : "Odchozí hovory z Vodafone se automaticky nahrají.";

        Notification notification = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setContentTitle(title)
                .setContentText(text)
                .setOngoing(true)
                .setSilent(true)
                .setContentIntent(pi)
                .build();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            int type = ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE;
            if (recordingNow && ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                type = ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
            }
            try {
                startForeground(NOTIFICATION_ID, notification, type);
            } catch (Throwable t) {
                Log.w(TAG, "startForeground with type " + type + " failed, falling back to SPECIAL_USE", t);
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            }
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    @SuppressLint("MissingPermission")
    private void registerVodafoneListener() {
        unregisterVodafoneListener();
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.READ_PHONE_STATE) != PackageManager.PERMISSION_GRANTED) {
            Log.w(TAG, "READ_PHONE_STATE not granted yet");
            return;
        }
        VodafoneSimHelper.SimInfo sim = VodafoneSimHelper.findVodafoneSim(this);
        if (sim == null) {
            Log.w(TAG, "Vodafone SIM not found");
            return;
        }
        currentSim = sim;
        TelephonyManager base = (TelephonyManager) getSystemService(Context.TELEPHONY_SERVICE);
        if (base == null) return;
        vodafoneTm = base.createForSubscriptionId(sim.subId);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            registerCallbackApi31(vodafoneTm);
        } else {
            registerLegacyListener(vodafoneTm);
        }
        startForegroundCompat(false);
        Log.i(TAG, "Monitoring Vodafone SIM subId=" + sim.subId + " (" + sim.carrierName + ", slot " + sim.slotIndex + ")");
    }

    @RequiresApi(api = Build.VERSION_CODES.S)
    private void registerCallbackApi31(TelephonyManager tm) {
        VodafoneCallCallback cb = new VodafoneCallCallback();
        activeCallback = cb;
        tm.registerTelephonyCallback(getMainExecutor(), cb);
    }

    @RequiresApi(api = Build.VERSION_CODES.S)
    private final class VodafoneCallCallback extends TelephonyCallback implements TelephonyCallback.CallStateListener {
        @Override
        public void onCallStateChanged(int state) {
            handleCallStateChanged(state);
        }
    }

    @SuppressWarnings("deprecation")
    private void registerLegacyListener(TelephonyManager tm) {
        PhoneStateListener listener = new PhoneStateListener() {
            @Override
            public void onCallStateChanged(int state, String phoneNumber) {
                handleCallStateChanged(state);
            }
        };
        activeCallback = listener;
        tm.listen(listener, PhoneStateListener.LISTEN_CALL_STATE);
    }

    @SuppressWarnings("deprecation")
    private void unregisterVodafoneListener() {
        if (vodafoneTm != null && activeCallback != null) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && activeCallback instanceof TelephonyCallback) {
                    vodafoneTm.unregisterTelephonyCallback((TelephonyCallback) activeCallback);
                } else if (activeCallback instanceof PhoneStateListener) {
                    vodafoneTm.listen((PhoneStateListener) activeCallback, PhoneStateListener.LISTEN_NONE);
                }
            } catch (Throwable ignored) {}
        }
        activeCallback = null;
        vodafoneTm = null;
    }

    private void handleCallStateChanged(int state) {
        Log.d(TAG, "Vodafone call state: " + lastState + " -> " + state + " (sawRinging=" + sawRinging + ")");
        if (state == TelephonyManager.CALL_STATE_RINGING) {
            sawRinging = true;
        } else if (state == TelephonyManager.CALL_STATE_OFFHOOK) {
            if (!recorder.isRecording() && CallStorage.isMonitoringEnabled(this)) {
                boolean isIncoming = sawRinging;
                if (!isIncoming || CallStorage.isIncludeIncoming(this)) {
                    currentDirection = isIncoming ? "incoming" : "outgoing";
                    beginRecording();
                } else {
                    Log.i(TAG, "Skipping incoming Vodafone call (only outgoing enabled)");
                }
            }
        } else if (state == TelephonyManager.CALL_STATE_IDLE) {
            if (recorder.isRecording()) {
                finishRecording(true);
            }
            sawRinging = false;
        }
        lastState = state;
    }

    private void beginRecording() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            Log.w(TAG, "RECORD_AUDIO missing, cannot record call");
            return;
        }
        callStartedAtMs = System.currentTimeMillis();
        String stamp = new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(new Date(callStartedAtMs));
        File outFile = new File(CallStorage.getRecordingsDir(this), "call_" + stamp + ".wav");
        startForegroundCompat(true);
        boolean started = recorder.start(outFile, CallStorage.getAudioSourceMode(this));
        if (!started) {
            startForegroundCompat(false);
            return;
        }
        if (CallStorage.isAutoSpeakerphone(this)) {
            // Zapneme hlasitý odposlech po ustálení audio routingu hovoru a znovu ověříme po zvednutí
            mainHandler.removeCallbacks(enableSpeakerTask);
            mainHandler.postDelayed(enableSpeakerTask, 1200L);
            mainHandler.postDelayed(enableSpeakerTask, 3500L);
        }
    }

    @SuppressWarnings("deprecation")
    private void enableSpeakerphoneNow() {
        if (!recorder.isRecording() || !CallStorage.isAutoSpeakerphone(this)) return;
        try {
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return;
            if (!speakerForced) {
                savedVoiceVolume = am.getStreamVolume(AudioManager.STREAM_VOICE_CALL);
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                for (AudioDeviceInfo dev : am.getAvailableCommunicationDevices()) {
                    if (dev.getType() == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) {
                        am.setCommunicationDevice(dev);
                        break;
                    }
                }
            }
            am.setSpeakerphoneOn(true);
            int maxVol = am.getStreamMaxVolume(AudioManager.STREAM_VOICE_CALL);
            int targetVol = Math.max(1, (int) Math.round(maxVol * 0.85));
            if (am.getStreamVolume(AudioManager.STREAM_VOICE_CALL) < targetVol) {
                am.setStreamVolume(AudioManager.STREAM_VOICE_CALL, targetVol, 0);
            }
            speakerForced = true;
            Log.i(TAG, "Auto speakerphone enabled (vol=" + targetVol + "/" + maxVol + ")");
        } catch (Throwable t) {
            Log.w(TAG, "Cannot enable speakerphone: " + t.getMessage());
        }
    }

    @SuppressWarnings("deprecation")
    private void restoreAudioRouting() {
        mainHandler.removeCallbacks(enableSpeakerTask);
        if (!speakerForced) return;
        speakerForced = false;
        try {
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                am.clearCommunicationDevice();
            }
            am.setSpeakerphoneOn(false);
            if (savedVoiceVolume >= 0) {
                am.setStreamVolume(AudioManager.STREAM_VOICE_CALL, savedVoiceVolume, 0);
                savedVoiceVolume = -1;
            }
        } catch (Throwable ignored) {}
    }

    private void finishRecording(boolean queryCallLogAndTranscribe) {
        restoreAudioRouting();
        final WavAudioRecorder.Result res = recorder.stop();
        startForegroundCompat(false);
        if (res == null) return;

        final long startedMs = callStartedAtMs > 0 ? callStartedAtMs : System.currentTimeMillis();
        final String direction = currentDirection;
        final String simName = currentSim != null ? currentSim.carrierName : "Vodafone CZ";
        final String id = "call_" + startedMs;

        if (!queryCallLogAndTranscribe) {
            saveEntry(id, startedMs, "", "", "", res.durationSec, direction, simName, res);
            return;
        }

        // Počkáme 1,2 s, aby Android stihl zapsat dokončený hovor do CallLogu
        mainHandler.postDelayed(() -> bgExecutor.execute(() -> {
            VodafoneSimHelper.CallDetails details = VodafoneSimHelper.queryRecentCall(
                    getApplicationContext(), startedMs, res.durationSec, direction
            );
            saveEntry(
                    id,
                    startedMs,
                    details.number,
                    details.contactName,
                    details.location,
                    details.durationSec > 0 ? details.durationSec : res.durationSec,
                    details.direction,
                    simName,
                    res
            );
            CallTranscriber.enqueue(getApplicationContext(), id);
        }), 1200L);
    }

    private void saveEntry(
            String id,
            long timestamp,
            String number,
            String contactName,
            String location,
            int durationSec,
            String direction,
            String simName,
            WavAudioRecorder.Result res
    ) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("id", id);
            obj.put("timestamp", timestamp);
            obj.put("number", number == null ? "" : number);
            obj.put("contactName", contactName == null ? "" : contactName);
            obj.put("location", location == null ? "" : location);
            obj.put("durationSec", Math.max(1, durationSec));
            obj.put("direction", direction);
            obj.put("simName", simName);
            obj.put("audioPath", res.file.getAbsolutePath());
            obj.put("fileName", res.file.getName());
            obj.put("fileSize", res.fileSize);
            obj.put("audioSource", res.audioSource);
            obj.put("transcript", "");
            obj.put("transcriptStatus", "pending");
            obj.put("transcriptError", "");
            CallStorage.upsert(getApplicationContext(), obj);
        } catch (Exception e) {
            Log.e(TAG, "Failed to save call entry", e);
        }
    }
}
