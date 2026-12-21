package cz.slave.mobil.aktivita;

import android.app.AppOpsManager;
import android.app.NotificationManager;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.os.Build;
import android.os.Process;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/** Sbírá používání aplikací a názvy přehrávaných médií a posílá je do Supabase (tabulka aktivita). */
final class AktivitaSync {
    // Stejný projekt a klíč jako src/lib/supabase.ts. Publishable klíč je veřejný z principu, data hlídá RLS.
    // Vlastní relace (ne ta z WebView): refresh token rotuje a odesílání běží na pozadí i bez appky.
    private static final String SB = "https://mgxbvayypbrrbdzurgcj.supabase.co";
    private static final String KEY = "sb_publishable_ejAce0IsaPlrg8CyrzsePQ_LrDDn4ll";
    private static final long DEN = 86_400_000L;
    /** Jedno odesílání najednou: refresh token rotuje, dvě obnovy naráz by se odhlásily. */
    private static final Object SIT = new Object();
    /** Fronta médií; MediaListener do ní píše z hlavního vlákna, nesmí čekat na síť. */
    private static final Object MEDIA = new Object();

    private AktivitaSync() {}

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("aktivita", Context.MODE_PRIVATE);
    }

    static void prihlasit(Context c, String email, String heslo) throws IOException, JSONException {
        synchronized (SIT) {
            JSONObject s = new JSONObject(post("/auth/v1/token?grant_type=password",
                    new JSONObject().put("email", email).put("password", heslo).toString(), KEY));
            prefs(c).edit().putString("rt", s.getString("refresh_token"))
                    .putString("uid", s.getJSONObject("user").getString("id")).remove("chyba").commit();
        }
    }

    static void odhlasit(Context c) {
        synchronized (SIT) {
            prefs(c).edit().remove("rt").remove("uid").commit();
        }
    }

    static boolean vyuzitiPovoleno(Context c) {
        AppOpsManager ops = c.getSystemService(AppOpsManager.class);
        return ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), c.getPackageName())
                == AppOpsManager.MODE_ALLOWED;
    }

    static JSONObject stav(Context c) throws JSONException {
        SharedPreferences p = prefs(c);
        return new JSONObject()
                .put("prihlasen", p.contains("rt"))
                .put("vyuziti", vyuzitiPovoleno(c))
                .put("oznameni", c.getSystemService(NotificationManager.class)
                        .isNotificationListenerAccessGranted(new ComponentName(c, MediaListener.class)))
                .put("posledni", p.getLong("posledni", 0))
                .put("chyba", p.getString("chyba", ""));
    }

    /** Zapíše přehrávané médium; opakované oznámení téhož titulu jen prodlouží konec. */
    static void media(Context c, String pkg, String titulek, long t) {
        synchronized (MEDIA) {
            try {
                JSONArray q = new JSONArray(prefs(c).getString("media", "[]"));
                JSONObject posl = q.length() > 0 ? q.getJSONObject(q.length() - 1) : null;
                if (posl != null && posl.getString("pkg").equals(pkg) && posl.getString("titulek").equals(titulek)) {
                    posl.put("konec", t);
                } else {
                    q.put(new JSONObject().put("pkg", pkg).put("titulek", titulek).put("start", t).put("konec", t));
                }
                while (q.length() > 500) q.remove(0); // nepřihlášený telefon frontu neodešle
                prefs(c).edit().putString("media", q.toString()).apply();
            } catch (JSONException e) {
                throw new IllegalStateException(e);
            }
        }
    }

    /** Odešle vše od minulého odeslání. Při chybě se nic neposune a příště se pošle znovu (upsert). */
    static void run(Context c) {
        synchronized (SIT) {
            SharedPreferences p = prefs(c);
            if (!p.contains("rt")) return;
            long ted = System.currentTimeMillis();
            try {
                Map<String, JSONObject> radky = new LinkedHashMap<>();
                String uid = p.getString("uid", ""), zar = Build.MANUFACTURER + " " + Build.MODEL;
                long od = p.getLong("od", ted - DEN), dalsiOd = od;
                if (vyuzitiPovoleno(c)) {
                    dalsiOd = relace(c, od, ted, uid, zar, radky);
                }
                JSONArray media;
                synchronized (MEDIA) {
                    media = new JSONArray(p.getString("media", "[]"));
                }
                for (int i = 0; i < media.length(); i++) {
                    JSONObject m = media.getJSONObject(i);
                    pridej(radky, uid, zar, jmeno(c, m.getString("pkg")), m.getString("titulek"), "media",
                            m.getLong("start"), m.getLong("konec"));
                }
                if (!radky.isEmpty()) {
                    post("/rest/v1/aktivita?on_conflict=user_id,zarizeni,start,app,druh",
                            new JSONArray(radky.values()).toString(), token(c));
                }
                synchronized (MEDIA) { // poslední médium může dál běžet, zbytek je odeslaný
                    JSONArray q = new JSONArray(p.getString("media", "[]"));
                    for (int i = 0; i < media.length() - 1; i++) q.remove(0);
                    p.edit().putString("media", q.toString()).apply();
                }
                p.edit().putLong("od", dalsiOd).putLong("posledni", ted).remove("chyba").commit();
            } catch (IOException | JSONException | RuntimeException e) {
                p.edit().putString("chyba", String.valueOf(e.getMessage())).commit();
            }
        }
    }

    /**
     * Sestaví souvislé úseky aplikací v popředí. Přechody mezi aktivitami téže aplikace (pauza a návrat do 5 s)
     * se slijí. Vrací, odkud se má příště číst: začátek ještě otevřeného úseku, ať se příště prodlouží.
     */
    private static long relace(Context c, long od, long ted, String uid, String zar, Map<String, JSONObject> out)
            throws JSONException {
        UsageEvents ev = c.getSystemService(UsageStatsManager.class).queryEvents(od, ted);
        UsageEvents.Event e = new UsageEvents.Event();
        Set<String> vynechat = vynechane(c);
        String cur = null;
        long start = 0, konec = -1;
        while (ev.hasNextEvent()) {
            ev.getNextEvent(e);
            int typ = e.getEventType();
            long t = e.getTimeStamp();
            String pkg = e.getPackageName();
            if (typ == UsageEvents.Event.ACTIVITY_RESUMED) {
                if (pkg.equals(cur) && (konec < 0 || t - konec < 5000)) {
                    konec = -1;
                    continue;
                }
                if (cur != null) usek(c, vynechat, out, uid, zar, cur, start, konec < 0 ? t : konec);
                cur = pkg;
                start = t;
                konec = -1;
            } else if (typ == UsageEvents.Event.ACTIVITY_PAUSED && pkg.equals(cur)) {
                konec = t;
            } else if (typ == UsageEvents.Event.SCREEN_NON_INTERACTIVE && cur != null) {
                usek(c, vynechat, out, uid, zar, cur, start, konec < 0 ? t : konec);
                cur = null;
            }
        }
        if (cur == null) return ted;
        usek(c, vynechat, out, uid, zar, cur, start, konec < 0 ? ted : konec);
        return start;
    }

    private static void usek(Context c, Set<String> vynechat, Map<String, JSONObject> out, String uid, String zar,
                             String pkg, long start, long konec) throws JSONException {
        if (!vynechat.contains(pkg)) pridej(out, uid, zar, jmeno(c, pkg), "", "okno", start, konec);
    }

    /** Plocha a systémové UI nejsou „co jsem dělal“: jen by přidávaly řádky mezi aplikacemi. */
    private static Set<String> vynechane(Context c) {
        Set<String> s = new HashSet<>();
        s.add("com.android.systemui");
        ResolveInfo plocha = c.getPackageManager().resolveActivity(
                new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), PackageManager.MATCH_DEFAULT_ONLY);
        if (plocha != null) s.add(plocha.activityInfo.packageName);
        return s;
    }

    /** druh: "okno" = aplikace v popředí (počítá se do času), "media" = co hrálo (jen název videa/skladby). */
    private static void pridej(Map<String, JSONObject> out, String uid, String zar, String app, String titulek,
                               String druh, long start, long konec) throws JSONException {
        // médium bez dalšího oznámení má start == konec, i tak nese název videa
        if (konec - start < 1000 && druh.equals("okno")) return;
        String s = Instant.ofEpochMilli(start).toString();
        // stejný klíč jako unique v DB; dvakrát v jedné dávce by upsert odmítl
        out.put(s + "|" + app + "|" + druh, new JSONObject().put("user_id", uid).put("zarizeni", zar).put("start", s)
                .put("konec", Instant.ofEpochMilli(konec).toString()).put("app", app).put("titulek", titulek)
                .put("druh", druh));
    }

    /** Jen pod zámkem SIT (volá ho jen run). Jména aplikací se mění zřídka, mezipaměť drží po dobu procesu. */
    private static final Map<String, String> JMENA = new HashMap<>();

    private static String jmeno(Context c, String pkg) {
        String j = JMENA.get(pkg);
        if (j != null) return j;
        PackageManager pm = c.getPackageManager();
        try {
            j = pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString();
        } catch (PackageManager.NameNotFoundException e) {
            j = pkg; // odinstalovaná aplikace
        }
        JMENA.put(pkg, j);
        return j;
    }

    private static String token(Context c) throws IOException, JSONException {
        SharedPreferences p = prefs(c);
        JSONObject s = new JSONObject(post("/auth/v1/token?grant_type=refresh_token",
                new JSONObject().put("refresh_token", p.getString("rt", "")).toString(), KEY));
        p.edit().putString("rt", s.getString("refresh_token")).commit();
        return s.getString("access_token");
    }

    private static String post(String cesta, String telo, String token) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(SB + cesta).openConnection();
        try {
            c.setRequestMethod("POST");
            c.setConnectTimeout(20_000);
            c.setReadTimeout(30_000);
            c.setDoOutput(true);
            c.setRequestProperty("apikey", KEY);
            c.setRequestProperty("Authorization", "Bearer " + token);
            c.setRequestProperty("Content-Type", "application/json");
            c.setRequestProperty("Prefer", "resolution=merge-duplicates,return=minimal");
            try (OutputStream o = c.getOutputStream()) {
                o.write(telo.getBytes(StandardCharsets.UTF_8));
            }
            int kod = c.getResponseCode();
            InputStream in = kod < 400 ? c.getInputStream() : c.getErrorStream();
            String odpoved = in == null ? "" : precti(in);
            if (kod >= 400) throw new IOException("Supabase " + kod + ": " + odpoved);
            return odpoved;
        } finally {
            c.disconnect();
        }
    }

    static String precti(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        for (int n; (n = in.read(buf)) > 0; ) b.write(buf, 0, n);
        return b.toString("UTF-8");
    }
}
