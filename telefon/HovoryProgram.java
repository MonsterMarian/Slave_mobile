import android.content.AttributionSource;
import android.content.Context;
import android.content.ContextWrapper;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.os.Looper;
import android.os.Process;
import android.telephony.SubscriptionInfo;
import android.telephony.SubscriptionManager;
import android.telephony.TelephonyManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.math.BigInteger;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Program, který v telefonu nahrává hovory z Vodafone SIM přímo z linky (obě strany, bez reproduktoru).
 *
 * Zdroj VOICE_CALL Android obyčejné appce nedá, účtu `shell` ano. Program proto neběží v appce, ale spouští ho
 * přes ADB `npm run hovory` a vydrží do restartu telefonu. Hotovou nahrávku uloží do dat appky přes `run-as`.
 *
 * shortcut: `run-as` pustí jen do debug APK (takové v telefonu je); s release APK by nahrávky musela přebírat appka.
 */
public final class HovoryProgram {
    private static final String APPKA = "cz.slave.mobil";
    private static final String CIL = "files/call_recordings/";
    private static final File DOCASNE = new File("/data/local/tmp/slave-hovory");
    /** Appka se tu ptá, jestli program běží (`src/lib/hovory-program.ts`). */
    private static final int PORT = 47811;
    private static final int HZ = 16_000; // tolik čeká přepis v appce (CallTranscriber)

    private static volatile boolean nahrava = false;

    public static void main(String[] args) throws Exception {
        Looper.prepareMainLooper();
        Class<?> at = Class.forName("android.app.ActivityThread");
        at.getMethod("initializeMainlineModules").invoke(null); // jinak nejsou telefonní služby (SIM, stav hovoru)
        Context system = (Context) at.getMethod("getSystemContext").invoke(at.getMethod("systemMain").invoke(null));
        // Služby ověřují, že jméno balíčku patří volajícímu účtu; systémový kontext by odmítly.
        Context ctx = new ContextWrapper(system.createPackageContext("com.android.shell", 0)) {
            @Override
            public AttributionSource getAttributionSource() { // jinak se nahrávání hlásí jako "android" a systém ho odmítne
                return new AttributionSource.Builder(Process.myUid()).setPackageName("com.android.shell").build();
            }
        };
        DOCASNE.mkdirs();

        if (args.length > 1 && "zkouska".equals(args[0])) {
            long konec = System.currentTimeMillis() + Integer.parseInt(args[1]) * 1000L;
            nahraj(ctx, MediaRecorder.AudioSource.VOICE_RECOGNITION, "test", "Zkouška", () -> System.currentTimeMillis() < konec);
            log(dorucVse() ? "zkouška uložená v appce" : "zkoušku se nepovedlo uložit do appky");
            System.exit(0);
        }

        ServerSocket server = new ServerSocket(PORT, 5, InetAddress.getByName("127.0.0.1")); // druhá instance spadne tady
        new Thread(() -> odpovidej(server), "stav").start();
        log("běží");
        dorucVse();
        hlidej(ctx);
    }

    private static void hlidej(Context ctx) throws InterruptedException {
        boolean zvonilo = false;
        SubscriptionInfo sim = null;
        String posledniSim = "";
        for (long kolo = 0; ; kolo++) {
            try {
                // Po restartu telefonu jsou data appky zamčená až do odemknutí, nahrávka počká a doručí se tady.
                if (kolo % 60 == 59) dorucVse();
                if (sim == null || kolo % 60 == 0) {
                    SubscriptionInfo nova = najdiVodafone(ctx);
                    // po startu telefonu se SIM chvíli jmenuje "Pouze tísňová volání", než se přihlásí do sítě
                    String popis = nova == null ? "SIM Vodafone nenalezena" : "SIM: " + nova.getCarrierName();
                    if (!popis.equals(posledniSim)) log(popis);
                    posledniSim = popis;
                    sim = nova;
                }
                if (sim != null) {
                    TelephonyManager tm = ctx.getSystemService(TelephonyManager.class).createForSubscriptionId(sim.getSubscriptionId());
                    int stav = tm.getCallState();
                    if (stav == TelephonyManager.CALL_STATE_RINGING) zvonilo = true;
                    if (stav == TelephonyManager.CALL_STATE_IDLE) zvonilo = false;
                    if (stav == TelephonyManager.CALL_STATE_OFFHOOK) {
                        if (smiNahravat(zvonilo)) {
                            nahraj(ctx, MediaRecorder.AudioSource.VOICE_CALL, zvonilo ? "incoming" : "outgoing",
                                    String.valueOf(sim.getCarrierName()), () -> tm.getCallState() != TelephonyManager.CALL_STATE_IDLE);
                            dorucVse();
                        } else {
                            while (tm.getCallState() != TelephonyManager.CALL_STATE_IDLE) Thread.sleep(1000);
                        }
                        zvonilo = false;
                    }
                }
            } catch (InterruptedException e) {
                throw e;
            } catch (Throwable t) {
                log("chyba: " + t);
                Thread.sleep(5000);
            }
            Thread.sleep(1000);
        }
    }

    private static SubscriptionInfo najdiVodafone(Context ctx) {
        java.util.List<SubscriptionInfo> simky = ctx.getSystemService(SubscriptionManager.class).getActiveSubscriptionInfoList();
        if (simky == null) return null;
        for (SubscriptionInfo s : simky) {
            String jmeno = (s.getCarrierName() + " " + s.getDisplayName()).toLowerCase(Locale.ROOT);
            if (jmeno.contains("vodafone") || ("230".equals(s.getMccString()) && "03".equals(s.getMncString()))) return s;
        }
        return null;
    }

    /** Řídí se přepínači v appce. Když je nepřečte, radši nahraje, než aby hovor chyběl. */
    private static boolean smiNahravat(boolean prichozi) {
        try {
            String s = new String(vAppce("cat shared_prefs/slave_call_recorder.xml 2>/dev/null; [ -e files/hovory-vypnuto ] && echo VYPNUTO; echo KONEC", null), StandardCharsets.UTF_8);
            if (s.contains("VYPNUTO")) return false;
            return !prichozi || s.contains("name=\"include_incoming\" value=\"true\"");
        } catch (IOException e) {
            log("nastavení appky nejde přečíst: " + e.getMessage());
            return true;
        }
    }

    private interface Dokud { boolean trva(); }

    private static void nahraj(Context ctx, int zdroj, String smer, String sim, Dokud dokud) throws Exception {
        long zacatek = System.currentTimeMillis();
        String jmeno = (smer.equals("test") ? "test_" : "call_") + new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(new Date(zacatek)) + ".wav";
        File wav = new File(DOCASNE, jmeno);
        AudioRecord rec = new AudioRecord.Builder()
                .setContext(ctx)
                .setAudioSource(zdroj)
                .setAudioFormat(new AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(HZ).setChannelMask(AudioFormat.CHANNEL_IN_MONO).build())
                .setBufferSizeInBytes(HZ * 2 * 4) // 4 s, dotaz na stav hovoru se smí zdržet
                .build();
        long bajtu = 0;
        int spicka = 0;
        nahrava = true;
        log("nahrávám " + jmeno);
        try (RandomAccessFile out = new RandomAccessFile(wav, "rw")) {
            out.setLength(0);
            out.write(hlavicka(0));
            rec.startRecording();
            byte[] buf = new byte[HZ * 2 / 2]; // půl vteřiny
            while (dokud.trva()) {
                int n = rec.read(buf, 0, buf.length);
                if (n <= 0) throw new IOException("AudioRecord vrátil " + n);
                out.write(buf, 0, n);
                bajtu += n;
                for (int i = 0; i + 1 < n; i += 2) spicka = Math.max(spicka, Math.abs((short) ((buf[i] & 0xff) | (buf[i + 1] << 8))));
            }
        } catch (IOException e) {
            if (bajtu == 0) { // nerozjelo se: nic neukládat, hlídání to za chvíli zkusí znovu
                wav.delete();
                throw e;
            }
            log("nahrávání skončilo dřív: " + e.getMessage()); // co se stihlo, se uloží
        } finally {
            nahrava = false;
            rec.release();
        }
        try (RandomAccessFile out = new RandomAccessFile(wav, "rw")) {
            out.write(hlavicka(bajtu));
        }
        int vterin = (int) Math.max(1, bajtu / (HZ * 2));
        log("konec " + jmeno + ", " + vterin + " s, špička " + spicka);

        JSONObject z = new JSONObject();
        z.put("id", "call_" + zacatek);
        z.put("timestamp", zacatek);
        z.put("number", smer.equals("test") ? "Test nahrávky" : "");
        z.put("contactName", smer.equals("test") ? "Zkušební záznam" : "");
        z.put("location", "");
        z.put("durationSec", vterin);
        z.put("direction", smer);
        z.put("simName", sim);
        z.put("audioPath", "/data/user/0/" + APPKA + "/" + CIL + jmeno);
        z.put("fileName", jmeno);
        z.put("fileSize", wav.length());
        z.put("audioSource", "PROGRAM");
        z.put("transcript", "");
        z.put("transcriptStatus", spicka == 0 ? "error" : "pending");
        z.put("transcriptError", spicka == 0 ? "Telefon do nahrávky nepustil zvuk hovoru, je v ní ticho." : "");
        if (!smer.equals("test")) doplnZeSeznamuHovoru(z, zacatek);
        Files.write(new File(DOCASNE, jmeno + ".json").toPath(), z.toString().getBytes(StandardCharsets.UTF_8));
    }

    private static void doplnZeSeznamuHovoru(JSONObject z, long zacatek) throws Exception {
        Thread.sleep(1500); // systém zapisuje hovor až po zavěšení
        try {
            String radek = new String(spust(null, "content", "query", "--uri", "content://call_log/calls", "--projection", "duration:type:number:name",
                    "--where", "date>=" + (zacatek - 15_000), "--sort", "date DESC"), StandardCharsets.UTF_8);
            Matcher m = Pattern.compile("^Row: 0 duration=(\\d+), type=(\\d+), number=(.*?), name=(.*)$", Pattern.MULTILINE).matcher(radek);
            if (!m.find()) return;
            if (!m.group(1).equals("0")) z.put("durationSec", Integer.parseInt(m.group(1)));
            z.put("direction", m.group(2).equals("2") ? "outgoing" : "incoming");
            z.put("number", bezNull(m.group(3)));
            z.put("contactName", bezNull(m.group(4)));
        } catch (IOException e) {
            log("seznam hovorů nejde přečíst: " + e.getMessage());
        }
    }

    private static String bezNull(String s) {
        return s.equals("NULL") ? "" : s.trim();
    }

    /** Přenese hotové nahrávky do appky. Co se nepovede, zůstane a zkusí se příště. */
    private static boolean dorucVse() {
        boolean vse = true;
        File[] cekaji = DOCASNE.listFiles((d, n) -> n.endsWith(".json"));
        for (File meta : cekaji == null ? new File[0] : cekaji) {
            try {
                JSONObject z = new JSONObject(new String(Files.readAllBytes(meta.toPath()), StandardCharsets.UTF_8));
                File wav = new File(DOCASNE, z.getString("fileName"));
                String cil = CIL + z.getString("fileName");
                String velikost = new String(vAppce("mkdir -p " + CIL + " && umask 077 && cat > " + cil + " && stat -c %s " + cil, wav), StandardCharsets.UTF_8).trim();
                if (!velikost.equals(String.valueOf(wav.length()))) throw new IOException("přeneslo se " + velikost + " z " + wav.length());
                zapisDoSeznamu(z);
                wav.delete();
                meta.delete();
                log("uloženo do appky: " + wav.getName());
            } catch (Exception e) {
                vse = false;
                log("uložení " + meta.getName() + " do appky selhalo: " + e.getMessage());
            }
        }
        return vse;
    }

    /** Do `calls.json` píše i appka: přepíše se jen soubor, který se od přečtení nezměnil. */
    private static void zapisDoSeznamu(JSONObject z) throws Exception {
        String seznam = CIL + "calls.json", novy = CIL + "calls.program.tmp";
        for (int pokus = 0; pokus < 10; pokus++) {
            byte[] puvodni = vAppce("if [ -f " + seznam + " ]; then cat " + seznam + "; fi", null);
            JSONArray vse = new JSONArray(puvodni.length == 0 ? "[]" : new String(puvodni, StandardCharsets.UTF_8)); // poškozený seznam nepřepisovat
            JSONArray dalsi = new JSONArray().put(z);
            for (int i = 0; i < vse.length(); i++) {
                if (!z.getString("id").equals(vse.getJSONObject(i).optString("id"))) dalsi.put(vse.get(i));
            }
            File tmp = new File(DOCASNE, "calls.tmp");
            Files.write(tmp.toPath(), dalsi.toString(2).getBytes(StandardCharsets.UTF_8));
            String otisk = String.format("%032x", new BigInteger(1, MessageDigest.getInstance("MD5").digest(puvodni)));
            String vysledek = new String(vAppce("umask 077 && cat > " + novy + " && touch " + seznam + " && case \"$(md5sum < " + seznam + ")\" in " + otisk + "*) mv " + novy + " " + seznam
                    + " && echo HOTOVO;; *) rm " + novy + ";; esac", tmp), StandardCharsets.UTF_8);
            tmp.delete();
            if (vysledek.contains("HOTOVO")) return;
            Thread.sleep(300);
        }
        throw new IOException("seznam hovorů se pořád mění");
    }

    private static byte[] vAppce(String prikaz, File vstup) throws IOException {
        return spust(vstup, "run-as", APPKA, "sh", "-c", prikaz);
    }

    private static byte[] spust(File vstup, String... prikaz) throws IOException {
        ProcessBuilder pb = new ProcessBuilder(prikaz);
        pb.environment().remove("CLASSPATH");
        pb.redirectInput(vstup == null ? new File("/dev/null") : vstup);
        pb.redirectError(new File("/dev/null"));
        java.lang.Process p = pb.start();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (InputStream in = p.getInputStream()) {
            byte[] buf = new byte[8192];
            for (int n; (n = in.read(buf)) != -1; ) out.write(buf, 0, n);
        }
        try {
            if (p.waitFor() != 0) throw new IOException(prikaz[0] + " skončil s kódem " + p.exitValue());
        } catch (InterruptedException e) {
            throw new IOException(e);
        }
        return out.toByteArray();
    }

    /** Jen „běžím / nahrávám“, nic o hovorech: na port se zeptá kterákoli appka v telefonu. */
    private static void odpovidej(ServerSocket server) {
        while (true) {
            try (Socket s = server.accept()) {
                s.setSoTimeout(2000);
                s.getInputStream().read(new byte[2048]);
                byte[] telo = ("{\"bezi\":true,\"nahrava\":" + nahrava + "}").getBytes(StandardCharsets.UTF_8);
                OutputStream out = s.getOutputStream();
                out.write(("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nAccess-Control-Allow-Origin: http://localhost\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: " + telo.length + "\r\n\r\n").getBytes(StandardCharsets.UTF_8));
                out.write(telo);
                out.flush();
            } catch (IOException e) {
                if (server.isClosed()) return;
            }
        }
    }

    private static byte[] hlavicka(long bajtu) {
        ByteBuffer b = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN);
        b.put("RIFF".getBytes(StandardCharsets.US_ASCII)).putInt((int) (bajtu + 36)).put("WAVEfmt ".getBytes(StandardCharsets.US_ASCII));
        b.putInt(16).putShort((short) 1).putShort((short) 1).putInt(HZ).putInt(HZ * 2).putShort((short) 2).putShort((short) 16);
        b.put("data".getBytes(StandardCharsets.US_ASCII)).putInt((int) bajtu);
        return b.array();
    }

    private static void log(String s) {
        System.out.println(new SimpleDateFormat("MM-dd HH:mm:ss ", Locale.US).format(new Date()) + s);
    }
}
