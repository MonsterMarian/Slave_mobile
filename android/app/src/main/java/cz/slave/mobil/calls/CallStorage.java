package cz.slave.mobil.calls;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * Trvalé úložiště nahraných hovorů a nastavení na straně Androidu.
 * Ukládá metadata do `filesDir/call_recordings/calls.json`, takže hovory
 * přežijí i tehdy, když WebView / appka při volání vůbec neběžela.
 */
public final class CallStorage {
    private static final String TAG = "CallStorage";
    private static final String PREFS = "slave_call_recorder";
    private static final String KEY_ENABLED = "monitoring_enabled";
    private static final String KEY_INCLUDE_INCOMING = "include_incoming";
    private static final String KEY_AUTO_SPEAKER = "auto_speakerphone";
    private static final String KEY_AUDIO_SOURCE = "audio_source_mode";
    private static final String DIR_NAME = "call_recordings";
    private static final String INDEX_FILE = "calls.json";

    public interface Listener {
        void onCallsChanged();
    }

    private static final Object LOCK = new Object();
    private static final CopyOnWriteArrayList<Listener> LISTENERS = new CopyOnWriteArrayList<>();

    private CallStorage() {}

    public static void addListener(Listener l) {
        LISTENERS.addIfAbsent(l);
    }

    public static void removeListener(Listener l) {
        LISTENERS.remove(l);
    }

    private static void notifyListeners() {
        for (Listener l : LISTENERS) {
            try {
                l.onCallsChanged();
            } catch (Throwable t) {
                Log.w(TAG, "Listener failed", t);
            }
        }
    }

    public static boolean isMonitoringEnabled(Context ctx) {
        return prefs(ctx).getBoolean(KEY_ENABLED, true);
    }

    public static void setMonitoringEnabled(Context ctx, boolean enabled) {
        prefs(ctx).edit().putBoolean(KEY_ENABLED, enabled).apply();
    }

    public static boolean isIncludeIncoming(Context ctx) {
        return prefs(ctx).getBoolean(KEY_INCLUDE_INCOMING, false);
    }

    public static void setIncludeIncoming(Context ctx, boolean include) {
        prefs(ctx).edit().putBoolean(KEY_INCLUDE_INCOMING, include).apply();
    }

    public static boolean isAutoSpeakerphone(Context ctx) {
        return prefs(ctx).getBoolean(KEY_AUTO_SPEAKER, true);
    }

    public static void setAutoSpeakerphone(Context ctx, boolean enabled) {
        prefs(ctx).edit().putBoolean(KEY_AUTO_SPEAKER, enabled).apply();
    }

    public static String getAudioSourceMode(Context ctx) {
        return prefs(ctx).getString(KEY_AUDIO_SOURCE, "auto");
    }

    public static void setAudioSourceMode(Context ctx, String mode) {
        prefs(ctx).edit().putString(KEY_AUDIO_SOURCE, mode == null || mode.isEmpty() ? "auto" : mode).apply();
    }

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static File getRecordingsDir(Context ctx) {
        File dir = new File(ctx.getApplicationContext().getFilesDir(), DIR_NAME);
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    private static File getIndexFile(Context ctx) {
        return new File(getRecordingsDir(ctx), INDEX_FILE);
    }

    public static List<JSONObject> loadAll(Context ctx) {
        synchronized (LOCK) {
            File f = getIndexFile(ctx);
            if (!f.exists()) return new ArrayList<>();
            try (FileInputStream in = new FileInputStream(f);
                 ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buf = new byte[4096];
                int n;
                while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
                String text = out.toString(StandardCharsets.UTF_8.name());
                JSONArray arr = new JSONArray(text);
                List<JSONObject> list = new ArrayList<>(arr.length());
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject obj = arr.optJSONObject(i);
                    if (obj != null) list.add(obj);
                }
                Collections.sort(list, (a, b) -> Long.compare(b.optLong("timestamp", 0), a.optLong("timestamp", 0)));
                return list;
            } catch (Exception e) {
                Log.e(TAG, "Failed to read calls.json", e);
                return new ArrayList<>();
            }
        }
    }

    public static JSONObject findById(Context ctx, String id) {
        if (id == null) return null;
        for (JSONObject item : loadAll(ctx)) {
            if (id.equals(item.optString("id"))) return item;
        }
        return null;
    }

    public static void upsert(Context ctx, JSONObject entry) {
        String id = entry.optString("id");
        if (id.isEmpty()) return;
        synchronized (LOCK) {
            List<JSONObject> list = loadAll(ctx);
            boolean replaced = false;
            for (int i = 0; i < list.size(); i++) {
                if (id.equals(list.get(i).optString("id"))) {
                    list.set(i, entry);
                    replaced = true;
                    break;
                }
            }
            if (!replaced) list.add(0, entry);
            writeAllLocked(ctx, list);
        }
        notifyListeners();
    }

    public static void updateTranscript(Context ctx, String id, String status, String transcript, String error) {
        JSONObject patch = new JSONObject();
        try {
            patch.put("transcriptStatus", status);
            if (transcript != null) patch.put("transcript", transcript);
            patch.put("transcriptError", error == null ? "" : error);
        } catch (Exception e) {
            Log.e(TAG, "Failed to build transcript patch", e);
            return;
        }
        updateFields(ctx, id, patch);
    }

    public static boolean updateFields(Context ctx, String id, JSONObject patch) {
        if (id == null || id.isEmpty() || patch == null) return false;
        boolean changed = false;
        synchronized (LOCK) {
            List<JSONObject> list = loadAll(ctx);
            for (JSONObject item : list) {
                if (id.equals(item.optString("id"))) {
                    try {
                        java.util.Iterator<String> keys = patch.keys();
                        while (keys.hasNext()) {
                            String k = keys.next();
                            item.put(k, patch.get(k));
                        }
                        changed = true;
                    } catch (Exception e) {
                        Log.e(TAG, "Failed to patch call fields", e);
                    }
                    break;
                }
            }
            if (changed) writeAllLocked(ctx, list);
        }
        if (changed) notifyListeners();
        return changed;
    }

    public static boolean delete(Context ctx, String id) {
        String audioPath = null;
        boolean removed = false;
        synchronized (LOCK) {
            List<JSONObject> list = loadAll(ctx);
            List<JSONObject> next = new ArrayList<>(list.size());
            for (JSONObject item : list) {
                if (id.equals(item.optString("id"))) {
                    audioPath = item.optString("audioPath", "");
                    removed = true;
                } else {
                    next.add(item);
                }
            }
            if (removed) writeAllLocked(ctx, next);
        }
        if (audioPath != null && !audioPath.isEmpty()) {
            File f = new File(audioPath);
            if (f.exists()) {
                //noinspection ResultOfMethodCallIgnored
                f.delete();
            }
        }
        if (removed) notifyListeners();
        return removed;
    }

    private static void writeAllLocked(Context ctx, List<JSONObject> list) {
        JSONArray arr = new JSONArray();
        for (JSONObject item : list) arr.put(item);
        File target = getIndexFile(ctx);
        File tmp = new File(target.getParentFile(), INDEX_FILE + ".tmp");
        try (FileOutputStream out = new FileOutputStream(tmp)) {
            out.write(arr.toString(2).getBytes(StandardCharsets.UTF_8));
            out.getFD().sync();
        } catch (Exception e) {
            Log.e(TAG, "Failed to write calls.json.tmp", e);
            return;
        }
        if (!tmp.renameTo(target)) {
            // Fallback on filesystems where rename over existing fails
            try (FileOutputStream out = new FileOutputStream(target)) {
                out.write(arr.toString(2).getBytes(StandardCharsets.UTF_8));
            } catch (Exception e) {
                Log.e(TAG, "Failed to write calls.json", e);
            }
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
        }
    }
}
