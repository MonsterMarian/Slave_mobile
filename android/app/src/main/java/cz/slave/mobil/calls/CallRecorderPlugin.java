package cz.slave.mobil.calls;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Base64;
import android.util.Log;

import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONObject;

import java.io.File;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/**
 * Capacitor plugin pro správu automatického nahrávání hovorů z Vodafone SIM,
 * přehrávání nahraných WAV souborů a spouštění automatického přepisu.
 */
@CapacitorPlugin(
        name = "CallRecorder",
        permissions = {
                @Permission(strings = { Manifest.permission.RECORD_AUDIO }, alias = "audio"),
                @Permission(strings = { Manifest.permission.READ_PHONE_STATE }, alias = "phoneState"),
                @Permission(strings = { Manifest.permission.READ_PHONE_NUMBERS }, alias = "phoneNumbers"),
                @Permission(strings = { Manifest.permission.READ_CALL_LOG }, alias = "callLog"),
                @Permission(strings = { Manifest.permission.READ_CONTACTS }, alias = "contacts"),
                @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications")
        }
)
public class CallRecorderPlugin extends Plugin {
    private static final String TAG = "CallRecorderPlugin";

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final CallStorage.Listener storageListener = this::emitCallsUpdated;

    private MediaPlayer mediaPlayer;
    private String playingId = null;
    private WavAudioRecorder testRecorder;
    private final Runnable progressTicker = new Runnable() {
        @Override
        public void run() {
            MediaPlayer mp = mediaPlayer;
            if (mp != null && playingId != null) {
                try {
                    boolean playing = mp.isPlaying();
                    emitPlaybackState(playingId, playing, mp.getCurrentPosition(), mp.getDuration());
                    if (playing) {
                        mainHandler.postDelayed(this, 250L);
                    }
                } catch (Throwable ignored) {}
            }
        }
    };

    @Override
    public void load() {
        CallStorage.addListener(storageListener);
        Context ctx = getContext();
        if (CallStorage.isMonitoringEnabled(ctx) && hasCorePermissions(ctx) && !CallMonitorService.isRunning()) {
            CallMonitorService.start(ctx);
        }
    }

    @Override
    protected void handleOnDestroy() {
        CallStorage.removeListener(storageListener);
        stopPlayerInternal(false);
        if (testRecorder != null && testRecorder.isRecording()) {
            testRecorder.stop();
        }
        super.handleOnDestroy();
    }

    private boolean hasPerm(Context ctx, String perm) {
        return ContextCompat.checkSelfPermission(ctx, perm) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean hasCorePermissions(Context ctx) {
        return hasPerm(ctx, Manifest.permission.RECORD_AUDIO)
                && hasPerm(ctx, Manifest.permission.READ_PHONE_STATE);
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        Context ctx = getContext();
        JSObject perms = new JSObject();
        perms.put("audio", hasPerm(ctx, Manifest.permission.RECORD_AUDIO));
        perms.put("phoneState", hasPerm(ctx, Manifest.permission.READ_PHONE_STATE));
        perms.put("callLog", hasPerm(ctx, Manifest.permission.READ_CALL_LOG));
        perms.put("contacts", hasPerm(ctx, Manifest.permission.READ_CONTACTS));
        boolean notifGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
                || hasPerm(ctx, Manifest.permission.POST_NOTIFICATIONS);
        perms.put("notifications", notifGranted);

        VodafoneSimHelper.SimInfo sim = VodafoneSimHelper.findVodafoneSim(ctx);
        JSObject simObj = null;
        if (sim != null) {
            simObj = new JSObject();
            simObj.put("subId", sim.subId);
            simObj.put("slotIndex", sim.slotIndex);
            simObj.put("carrierName", sim.carrierName);
            simObj.put("displayName", sim.displayName);
            simObj.put("number", sim.number);
        }

        JSObject ret = new JSObject();
        ret.put("enabled", CallStorage.isMonitoringEnabled(ctx));
        ret.put("monitoring", CallMonitorService.isRunning());
        ret.put("recording", CallMonitorService.isCurrentlyRecording() || (testRecorder != null && testRecorder.isRecording()));
        ret.put("includeIncoming", CallStorage.isIncludeIncoming(ctx));
        ret.put("autoSpeakerphone", CallStorage.isAutoSpeakerphone(ctx));
        ret.put("audioSourceMode", CallStorage.getAudioSourceMode(ctx));
        ret.put("accessibilityEnabled", CallAccessibilityService.isEnabled(ctx));
        ret.put("permissions", perms);
        ret.put("vodafoneSim", simObj);
        ret.put("playingId", playingId);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestAllPermissions(PluginCall call) {
        String[] aliases = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                ? new String[] { "audio", "phoneState", "phoneNumbers", "callLog", "contacts", "notifications" }
                : new String[] { "audio", "phoneState", "phoneNumbers", "callLog", "contacts" };
        requestPermissionForAliases(aliases, call, "onAllPermissionsResult");
    }

    @PermissionCallback
    private void onAllPermissionsResult(PluginCall call) {
        Context ctx = getContext();
        if (CallStorage.isMonitoringEnabled(ctx) && hasCorePermissions(ctx)) {
            CallMonitorService.start(ctx);
        }
        getStatus(call);
    }

    @PluginMethod
    public void openAccessibilitySettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Throwable t) {
            call.reject("Nelze otevřít nastavení Usnadnění: " + t.getMessage());
        }
    }

    @PluginMethod
    public void setMonitoring(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", true));
        Context ctx = getContext();
        CallStorage.setMonitoringEnabled(ctx, enabled);
        if (enabled) {
            CallMonitorService.start(ctx);
        } else {
            CallMonitorService.stop(ctx);
        }
        getStatus(call);
    }

    @PluginMethod
    public void setIncludeIncoming(PluginCall call) {
        boolean include = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        CallStorage.setIncludeIncoming(getContext(), include);
        getStatus(call);
    }

    @PluginMethod
    public void setAutoSpeakerphone(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", true));
        CallStorage.setAutoSpeakerphone(getContext(), enabled);
        getStatus(call);
    }

    @PluginMethod
    public void setAudioSourceMode(PluginCall call) {
        String mode = call.getString("mode", "auto");
        CallStorage.setAudioSourceMode(getContext(), mode);
        getStatus(call);
    }

    @PluginMethod
    public void listCalls(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("calls", buildCallsArray(getContext()));
        call.resolve(ret);
    }

    @PluginMethod
    public void playCall(PluginCall call) {
        String id = call.getString("id", "");
        if (id == null || id.isEmpty()) {
            call.reject("Chybí id hovoru");
            return;
        }
        // Přepnutí play/pause na stejném hovoru bez ztráty pozice na timeline
        if (id.equals(playingId) && mediaPlayer != null) {
            try {
                if (mediaPlayer.isPlaying()) {
                    mediaPlayer.pause();
                    mainHandler.removeCallbacks(progressTicker);
                } else {
                    mediaPlayer.start();
                    mainHandler.removeCallbacks(progressTicker);
                    mainHandler.post(progressTicker);
                }
                boolean isPlaying = mediaPlayer.isPlaying();
                int pos = mediaPlayer.getCurrentPosition();
                int dur = mediaPlayer.getDuration();
                emitPlaybackState(id, isPlaying, pos, dur);
                JSObject ret = new JSObject();
                ret.put("playingId", id);
                ret.put("playing", isPlaying);
                ret.put("positionMs", pos);
                ret.put("durationMs", dur);
                call.resolve(ret);
                return;
            } catch (Throwable ignored) {
                stopPlayerInternal(false);
            }
        }

        JSONObject entry = CallStorage.findById(getContext(), id);
        if (entry == null) {
            call.reject("Hovor nenalezen");
            return;
        }
        String path = entry.optString("audioPath", "");
        File f = new File(path);
        if (!f.exists()) {
            call.reject("Soubor nahrávky neexistuje");
            return;
        }

        stopPlayerInternal(false);
        try {
            MediaPlayer mp = new MediaPlayer();
            mp.setAudioAttributes(new AudioAttributes.Builder()
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .build());
            mp.setDataSource(path);
            mp.setOnCompletionListener(player -> {
                mainHandler.removeCallbacks(progressTicker);
                int dur = 0;
                try { dur = player.getDuration(); } catch (Throwable ignored) {}
                emitPlaybackState(playingId, false, 0, dur);
                try { player.seekTo(0); } catch (Throwable ignored) {}
            });
            mp.setOnErrorListener((player, what, extra) -> {
                stopPlayerInternal(true);
                return true;
            });
            mp.prepare();
            mp.start();
            mediaPlayer = mp;
            playingId = id;
            int dur = mp.getDuration();
            emitPlaybackState(id, true, 0, dur);
            mainHandler.removeCallbacks(progressTicker);
            mainHandler.postDelayed(progressTicker, 250L);

            JSObject ret = new JSObject();
            ret.put("playingId", id);
            ret.put("playing", true);
            ret.put("positionMs", 0);
            ret.put("durationMs", dur);
            call.resolve(ret);
        } catch (Exception e) {
            Log.e(TAG, "Playback failed", e);
            stopPlayerInternal(true);
            call.reject("Přehrávání selhalo: " + e.getMessage());
        }
    }

    @PluginMethod
    public void seekTo(PluginCall call) {
        int positionMs = Math.max(0, call.getInt("positionMs", 0));
        MediaPlayer mp = mediaPlayer;
        if (mp == null || playingId == null) {
            call.resolve();
            return;
        }
        try {
            int dur = mp.getDuration();
            int clamped = Math.min(dur, positionMs);
            mp.seekTo(clamped);
            emitPlaybackState(playingId, mp.isPlaying(), clamped, dur);
            JSObject ret = new JSObject();
            ret.put("playingId", playingId);
            ret.put("playing", mp.isPlaying());
            ret.put("positionMs", clamped);
            ret.put("durationMs", dur);
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("Přetočení selhalo: " + t.getMessage());
        }
    }

    @PluginMethod
    public void stopPlayback(PluginCall call) {
        stopPlayerInternal(true);
        JSObject ret = new JSObject();
        ret.put("playingId", JSONObject.NULL);
        ret.put("playing", false);
        ret.put("positionMs", 0);
        ret.put("durationMs", 0);
        call.resolve(ret);
    }

    @PluginMethod
    public void transcribeCall(PluginCall call) {
        String id = call.getString("id", "");
        if (id == null || id.isEmpty()) {
            call.reject("Chybí id hovoru");
            return;
        }
        CallTranscriber.enqueue(getContext(), id);
        call.resolve();
    }

    @PluginMethod
    public void deleteCall(PluginCall call) {
        String id = call.getString("id", "");
        if (id != null && id.equals(playingId)) {
            stopPlayerInternal(true);
        }
        boolean deleted = CallStorage.delete(getContext(), id);
        JSObject ret = new JSObject();
        ret.put("deleted", deleted);
        call.resolve(ret);
    }

    @PluginMethod
    public void updateCallMeta(PluginCall call) {
        String id = call.getString("id", "");
        if (id == null || id.isEmpty()) {
            call.reject("Chybí id hovoru");
            return;
        }
        JSONObject patch = new JSONObject();
        String[] stringFields = new String[] {
                "outcome", "note", "summary", "transcript", "transcriptStatus", "transcriptError", "audioUrl"
        };
        try {
            for (String field : stringFields) {
                if (call.getData().has(field)) {
                    patch.put(field, call.getString(field, ""));
                }
            }
            if (call.getData().has("tasks")) {
                patch.put("tasks", call.getArray("tasks"));
            }
        } catch (Exception e) {
            call.reject("Neplatná data: " + e.getMessage());
            return;
        }
        boolean ok = CallStorage.updateFields(getContext(), id, patch);
        JSObject ret = new JSObject();
        ret.put("updated", ok);
        call.resolve(ret);
    }

    @PluginMethod
    public void readCallAudioBase64(PluginCall call) {
        String id = call.getString("id", "");
        if (id == null || id.isEmpty()) {
            call.reject("Chybí id hovoru");
            return;
        }
        JSONObject entry = CallStorage.findById(getContext(), id);
        if (entry == null) {
            call.reject("Hovor nenalezen");
            return;
        }
        File f = new File(entry.optString("audioPath", ""));
        if (!f.exists()) {
            call.reject("Soubor nahrávky neexistuje");
            return;
        }
        if (f.length() > 20L * 1024L * 1024L) {
            call.reject("Nahrávka je větší než 20 MB");
            return;
        }
        try (java.io.FileInputStream in = new java.io.FileInputStream(f);
             java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            String b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
            String fileName = entry.optString("fileName", f.getName());
            JSObject ret = new JSObject();
            ret.put("base64", b64);
            ret.put("fileName", fileName);
            ret.put("mimeType", guessAudioMime(fileName));
            ret.put("fileSize", f.length());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Nelze přečíst nahrávku: " + e.getMessage());
        }
    }

    @PluginMethod
    public void shareCall(PluginCall call) {
        String id = call.getString("id", "");
        if (id == null || id.isEmpty()) {
            call.reject("Chybí id hovoru");
            return;
        }
        Context ctx = getContext();
        JSONObject entry = CallStorage.findById(ctx, id);
        if (entry == null) {
            call.reject("Hovor nenalezen");
            return;
        }
        String text = call.getString("text", "");
        File f = new File(entry.optString("audioPath", ""));

        try {
            Intent send = new Intent(Intent.ACTION_SEND);
            if (f.exists()) {
                Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", f);
                send.setType(guessAudioMime(f.getName()));
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } else {
                send.setType("text/plain");
            }
            if (text != null && !text.isEmpty()) {
                send.putExtra(Intent.EXTRA_TEXT, text);
            }
            send.putExtra(Intent.EXTRA_SUBJECT, "Hovor – " + entry.optString("contactName", entry.optString("number", "Vodafone")));
            Intent chooser = Intent.createChooser(send, "Sdílet hovor");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(chooser);
            call.resolve();
        } catch (Throwable t) {
            Log.e(TAG, "Share failed", t);
            call.reject("Sdílení selhalo: " + t.getMessage());
        }
    }

    private static String guessAudioMime(String fileName) {
        String lower = fileName == null ? "" : fileName.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".mp3")) return "audio/mpeg";
        if (lower.endsWith(".m4a") || lower.endsWith(".mp4")) return "audio/mp4";
        if (lower.endsWith(".ogg") || lower.endsWith(".opus")) return "audio/ogg";
        if (lower.endsWith(".amr")) return "audio/amr";
        return "audio/wav";
    }

    /**
     * Nativní HTTPS dotaz na Odorik.cz API v1 (obchází CORS omezení WebView).
     */
    @PluginMethod
    public void odorikRequest(PluginCall call) {
        String method = call.getString("method", "GET");
        String path = call.getString("path", "");
        String query = call.getString("query", "");
        if (path == null || !path.startsWith("/")) {
            call.reject("Neplatná cesta Odorik API");
            return;
        }
        new Thread(() -> {
            java.net.HttpURLConnection conn = null;
            try {
                boolean isPost = "POST".equalsIgnoreCase(method);
                String fullUrl = "https://www.odorik.cz/api/v1" + path + (!isPost && query != null && !query.isEmpty() ? "?" + query : "");
                conn = (java.net.HttpURLConnection) new java.net.URL(fullUrl).openConnection();
                conn.setRequestMethod(isPost ? "POST" : "GET");
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(20000);
                if (isPost) {
                    conn.setDoOutput(true);
                    conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8");
                    byte[] body = (query == null ? "" : query).getBytes(java.nio.charset.StandardCharsets.UTF_8);
                    try (java.io.OutputStream out = conn.getOutputStream()) {
                        out.write(body);
                    }
                }
                int status = conn.getResponseCode();
                java.io.InputStream in = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                String responseBody = "";
                if (in != null) {
                    try (java.io.ByteArrayOutputStream baos = new java.io.ByteArrayOutputStream()) {
                        byte[] buf = new byte[4096];
                        int n;
                        while ((n = in.read(buf)) != -1) baos.write(buf, 0, n);
                        responseBody = baos.toString(java.nio.charset.StandardCharsets.UTF_8.name());
                    }
                }
                JSObject ret = new JSObject();
                ret.put("status", status);
                ret.put("body", responseBody);
                call.resolve(ret);
            } catch (Throwable t) {
                call.reject("Odorik API chyba: " + t.getMessage());
            } finally {
                if (conn != null) conn.disconnect();
            }
        }, "SlaveOdorikHttp").start();
    }

    /**
     * Importuje externí audio soubor (např. MP3/WAV z Odoriku nebo systémového nahrávání)
     * do úložiště hovorů, aby šel přehrát v timeline a přepsat přes Gemini AI.
     */
    @PluginMethod
    public void importCallAudio(PluginCall call) {
        Context ctx = getContext();
        String id = call.getString("id", "imp_" + System.currentTimeMillis());
        long timestamp = call.getLong("timestamp", System.currentTimeMillis());
        String number = call.getString("number", "");
        String contactName = call.getString("contactName", "");
        String location = call.getString("location", "");
        int durationSec = Math.max(1, call.getInt("durationSec", 1));
        String direction = call.getString("direction", "outgoing");
        String simName = call.getString("simName", "Odorik VoIP");
        String fileName = call.getString("fileName", id + ".mp3");
        String base64 = call.getString("base64", "");

        if (base64 == null || base64.isEmpty()) {
            call.reject("Chybí audio data");
            return;
        }
        String safeName = fileName.replaceAll("[^a-zA-Z0-9._-]", "_");
        File outFile = new File(CallStorage.getRecordingsDir(ctx), safeName);
        try {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            try (java.io.FileOutputStream out = new java.io.FileOutputStream(outFile)) {
                out.write(bytes);
            }
            JSONObject obj = new JSONObject();
            obj.put("id", id);
            obj.put("timestamp", timestamp);
            obj.put("number", number == null ? "" : number);
            obj.put("contactName", contactName == null ? "" : contactName);
            obj.put("location", location == null ? "" : location);
            obj.put("durationSec", durationSec);
            obj.put("direction", direction);
            obj.put("simName", simName);
            obj.put("audioPath", outFile.getAbsolutePath());
            obj.put("fileName", outFile.getName());
            obj.put("fileSize", outFile.length());
            obj.put("audioSource", "VOIP_IMPORT");
            obj.put("transcript", "");
            obj.put("transcriptStatus", "done");
            obj.put("transcriptError", "");
            CallStorage.upsert(ctx, obj);

            JSObject ret = new JSObject();
            ret.put("id", id);
            ret.put("fileName", outFile.getName());
            ret.put("fileSize", outFile.length());
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("Import audia selhal: " + t.getMessage());
        }
    }

    /**
     * Krátká zkušební nahrávka (výchozí 4 s) přes mikrofon pro ověření celého řetězce:
     * záznam WAV -> uložení do tabulky -> přehrání -> automatický český přepis.
     */
    @PluginMethod
    public void testRecord(PluginCall call) {
        Context ctx = getContext();
        if (!hasPerm(ctx, Manifest.permission.RECORD_AUDIO)) {
            call.reject("Chybí oprávnění pro mikrofon");
            return;
        }
        if (testRecorder != null && testRecorder.isRecording()) {
            call.reject("Zkušební nahrávání už běží");
            return;
        }
        int durationSec = Math.max(2, Math.min(15, call.getInt("durationSec", 4)));
        long now = System.currentTimeMillis();
        String stamp = new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(new Date(now));
        File outFile = new File(CallStorage.getRecordingsDir(ctx), "test_" + stamp + ".wav");

        WavAudioRecorder rec = new WavAudioRecorder();
        if (!rec.start(outFile)) {
            call.reject("Nepodařilo se spustit nahrávání");
            return;
        }
        testRecorder = rec;

        mainHandler.postDelayed(() -> {
            WavAudioRecorder.Result res = rec.stop();
            testRecorder = null;
            if (res == null) return;
            String id = "call_" + now;
            try {
                VodafoneSimHelper.SimInfo sim = VodafoneSimHelper.findVodafoneSim(ctx);
                JSONObject obj = new JSONObject();
                obj.put("id", id);
                obj.put("timestamp", now);
                obj.put("number", "Test nahrávky");
                obj.put("contactName", "Zkušební záznam");
                obj.put("location", "Česko (test)");
                obj.put("durationSec", Math.max(1, res.durationSec));
                obj.put("direction", "test");
                obj.put("simName", sim != null ? sim.carrierName : "Vodafone CZ");
                obj.put("audioPath", res.file.getAbsolutePath());
                obj.put("fileName", res.file.getName());
                obj.put("fileSize", res.fileSize);
                obj.put("audioSource", res.audioSource);
                obj.put("transcript", "");
                obj.put("transcriptStatus", "pending");
                obj.put("transcriptError", "");
                CallStorage.upsert(ctx, obj);
                CallTranscriber.enqueue(ctx, id);
            } catch (Exception e) {
                Log.e(TAG, "Failed saving test recording", e);
            }
        }, durationSec * 1000L);

        JSObject ret = new JSObject();
        ret.put("started", true);
        ret.put("durationSec", durationSec);
        call.resolve(ret);
    }

    private void stopPlayerInternal(boolean emit) {
        mainHandler.removeCallbacks(progressTicker);
        if (mediaPlayer != null) {
            try {
                if (mediaPlayer.isPlaying()) mediaPlayer.stop();
            } catch (Throwable ignored) {}
            try {
                mediaPlayer.release();
            } catch (Throwable ignored) {}
            mediaPlayer = null;
        }
        String prev = playingId;
        playingId = null;
        if (emit && prev != null) {
            emitPlaybackState(null, false, 0, 0);
        }
    }

    private void emitPlaybackState(String id, boolean playing, int positionMs, int durationMs) {
        JSObject data = new JSObject();
        data.put("playingId", id == null ? JSONObject.NULL : id);
        data.put("playing", playing);
        data.put("positionMs", Math.max(0, positionMs));
        data.put("durationMs", Math.max(0, durationMs));
        notifyListeners("playbackState", data);
    }

    private void emitCallsUpdated() {
        JSObject data = new JSObject();
        data.put("calls", buildCallsArray(getContext()));
        notifyListeners("callsUpdated", data);
    }

    private static JSArray buildCallsArray(Context ctx) {
        List<JSONObject> list = CallStorage.loadAll(ctx);
        JSArray arr = new JSArray();
        for (JSONObject item : list) {
            arr.put(item);
        }
        return arr;
    }
}
