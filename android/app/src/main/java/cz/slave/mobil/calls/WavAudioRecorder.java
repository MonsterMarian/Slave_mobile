package cz.slave.mobil.calls;

import android.annotation.SuppressLint;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.media.audiofx.AcousticEchoCanceler;
import android.media.audiofx.NoiseSuppressor;
import android.os.Build;
import android.util.Log;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Nahrává zvuk do WAV (16 kHz, 16-bit mono PCM).
 * Používá UNPROCESSED / MIC bez hardwarového rušení ozvěny (AEC), aby nebyla
 * potlačená druhá strana hovoru, a po skončení nahrávky provede dynamické
 * zesílení tichých pasáží (AGC), takže jsou zřetelně slyšet oba mluvčí.
 */
public final class WavAudioRecorder {
    private static final String TAG = "WavAudioRecorder";
    public static final int SAMPLE_RATE = 16_000;
    public static final int CHANNEL_CONFIG = AudioFormat.CHANNEL_IN_MONO;
    public static final int AUDIO_FORMAT = AudioFormat.ENCODING_PCM_16BIT;
    public static final int WAV_HEADER_BYTES = 44;

    public static final class Result {
        public final File file;
        public final int durationSec;
        public final long fileSize;
        public final String audioSource;

        public Result(File file, int durationSec, long fileSize, String audioSource) {
            this.file = file;
            this.durationSec = durationSec;
            this.fileSize = fileSize;
            this.audioSource = audioSource;
        }
    }

    private final AtomicBoolean recording = new AtomicBoolean(false);
    private AudioRecord audioRecord;
    private AcousticEchoCanceler aec;
    private NoiseSuppressor ns;
    private Thread writerThread;
    private File outputFile;
    private String usedSource = "MIC";
    private long startedAtMs = 0L;
    private long totalPcmBytes = 0L;

    public boolean isRecording() {
        return recording.get();
    }

    public synchronized boolean start(File targetFile) {
        return start(targetFile, "auto");
    }

    @SuppressLint("MissingPermission")
    public synchronized boolean start(File targetFile, String preferredMode) {
        if (recording.get()) return false;
        int minBuf = AudioRecord.getMinBufferSize(SAMPLE_RATE, CHANNEL_CONFIG, AUDIO_FORMAT);
        if (minBuf <= 0) minBuf = SAMPLE_RATE * 2;
        int bufferSize = Math.max(minBuf * 2, SAMPLE_RATE);

        List<int[]> candidates = buildCandidates(preferredMode);
        AudioRecord candidate = null;
        String pickedName = "MIC";
        for (int[] pair : candidates) {
            int src = pair[0];
            String name = sourceName(src);
            try {
                AudioRecord rec = new AudioRecord(src, SAMPLE_RATE, CHANNEL_CONFIG, AUDIO_FORMAT, bufferSize);
                if (rec.getState() == AudioRecord.STATE_INITIALIZED) {
                    candidate = rec;
                    pickedName = name;
                    break;
                } else {
                    rec.release();
                }
            } catch (Throwable t) {
                Log.w(TAG, "AudioSource " + name + " failed: " + t.getMessage());
            }
        }
        if (candidate == null) {
            Log.e(TAG, "No AudioRecord source initialized");
            return false;
        }

        // Vypnout hardwarové rušení ozvěny a šumu - jinak systém vymaže hlas druhé strany z reproduktoru
        disableEchoCancellation(candidate.getAudioSessionId());

        this.audioRecord = candidate;
        this.usedSource = pickedName;
        this.outputFile = targetFile;
        this.totalPcmBytes = 0L;
        this.startedAtMs = System.currentTimeMillis();

        try {
            audioRecord.startRecording();
        } catch (Throwable t) {
            Log.e(TAG, "startRecording failed", t);
            releaseEffects();
            audioRecord.release();
            audioRecord = null;
            return false;
        }

        recording.set(true);
        final AudioRecord rec = this.audioRecord;
        final int readBufSize = Math.max(minBuf, 3200);
        writerThread = new Thread(() -> writeLoop(rec, targetFile, readBufSize), "SlaveWavRecorder");
        writerThread.start();
        Log.i(TAG, "Recording started (" + pickedName + ") -> " + targetFile.getName());
        return true;
    }

    private void disableEchoCancellation(int sessionId) {
        try {
            if (AcousticEchoCanceler.isAvailable()) {
                aec = AcousticEchoCanceler.create(sessionId);
                if (aec != null) aec.setEnabled(false);
            }
        } catch (Throwable ignored) {}
        try {
            if (NoiseSuppressor.isAvailable()) {
                ns = NoiseSuppressor.create(sessionId);
                if (ns != null) ns.setEnabled(false);
            }
        } catch (Throwable ignored) {}
    }

    private void releaseEffects() {
        if (aec != null) {
            try { aec.release(); } catch (Throwable ignored) {}
            aec = null;
        }
        if (ns != null) {
            try { ns.release(); } catch (Throwable ignored) {}
            ns = null;
        }
    }

    private static List<int[]> buildCandidates(String mode) {
        List<int[]> list = new ArrayList<>();
        String m = mode == null ? "auto" : mode;
        if ("VOICE_CALL".equals(m)) {
            list.add(new int[] { MediaRecorder.AudioSource.VOICE_CALL });
        } else if ("MIC".equals(m)) {
            list.add(new int[] { MediaRecorder.AudioSource.MIC });
        } else if ("UNPROCESSED".equals(m) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            list.add(new int[] { MediaRecorder.AudioSource.UNPROCESSED });
        } else if ("VOICE_COMMUNICATION".equals(m)) {
            list.add(new int[] { MediaRecorder.AudioSource.VOICE_COMMUNICATION });
        }
        // Android 10–15: VOICE_RECOGNITION je jediný zdroj, který AudioFlinger při aktivním hovoru
        // s AccessibilityService neztlumí na samé nuly. V kombinaci s auto-reproduktorem a AGC zachytí obě strany.
        list.add(new int[] { MediaRecorder.AudioSource.VOICE_RECOGNITION });
        list.add(new int[] { MediaRecorder.AudioSource.VOICE_COMMUNICATION });
        list.add(new int[] { MediaRecorder.AudioSource.MIC });
        return list;
    }

    private static String sourceName(int src) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && src == MediaRecorder.AudioSource.UNPROCESSED) return "UNPROCESSED";
        switch (src) {
            case MediaRecorder.AudioSource.VOICE_CALL: return "VOICE_CALL";
            case MediaRecorder.AudioSource.VOICE_RECOGNITION: return "VOICE_RECOGNITION";
            case MediaRecorder.AudioSource.VOICE_COMMUNICATION: return "VOICE_COMMUNICATION";
            case MediaRecorder.AudioSource.MIC: return "MIC";
            default: return "SRC_" + src;
        }
    }

    private void writeLoop(AudioRecord rec, File file, int readBufSize) {
        byte[] buf = new byte[readBufSize];
        long written = 0L;
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(new byte[WAV_HEADER_BYTES]); // placeholder
            while (recording.get()) {
                int n = rec.read(buf, 0, buf.length);
                if (n > 0) {
                    out.write(buf, 0, n);
                    written += n;
                } else if (n < 0) {
                    Log.w(TAG, "AudioRecord.read returned " + n);
                    break;
                }
            }
            out.flush();
        } catch (IOException e) {
            Log.e(TAG, "Error writing WAV", e);
        }
        totalPcmBytes = written;
        patchWavHeader(file, written);
        if (written > 3200) {
            normalizeWavInPlace(file, written);
        }
    }

    /**
     * Dynamické zesílení (windowed AGC, 200 ms okna) přímo na PCM datech v souboru WAV.
     * Tiché pasáže (např. hlas druhé strany ze sluchátka/reproduktoru) plynule zesílí až 8×,
     * hlasité pasáže nechá bez ořezu díky měkkému limiteru.
     */
    private static void normalizeWavInPlace(File file, long pcmBytes) {
        final int windowSamples = SAMPLE_RATE / 5; // 200 ms = 3200 vzorků
        final int windowBytes = windowSamples * 2;
        final double targetRms = 6500.0;
        final double noiseFloorRms = 80.0;
        final double maxGain = 8.0;

        byte[] buf = new byte[windowBytes];
        double smoothGain = 1.0;

        try (RandomAccessFile raf = new RandomAccessFile(file, "rw")) {
            long pos = WAV_HEADER_BYTES;
            long end = WAV_HEADER_BYTES + pcmBytes;
            while (pos < end) {
                int toRead = (int) Math.min(windowBytes, end - pos);
                toRead -= (toRead % 2);
                if (toRead <= 0) break;

                raf.seek(pos);
                int n = raf.read(buf, 0, toRead);
                if (n <= 0) break;
                int samples = n / 2;

                double sumSq = 0.0;
                for (int i = 0; i < samples; i++) {
                    short s = (short) ((buf[i * 2] & 0xff) | (buf[i * 2 + 1] << 8));
                    sumSq += (double) s * s;
                }
                double rms = Math.sqrt(sumSq / samples);
                double desiredGain = rms > noiseFloorRms
                        ? Math.min(maxGain, Math.max(1.0, targetRms / rms))
                        : 1.0;

                // Plynulý přechod zesílení bez lupání mezi okny
                smoothGain = desiredGain < smoothGain
                        ? smoothGain * 0.4 + desiredGain * 0.6
                        : smoothGain * 0.75 + desiredGain * 0.25;

                if (smoothGain > 1.05) {
                    for (int i = 0; i < samples; i++) {
                        short s = (short) ((buf[i * 2] & 0xff) | (buf[i * 2 + 1] << 8));
                        double boosted = s * smoothGain;
                        // Měkký limiter přes tanh, aby nedošlo k praskání při špičkách
                        if (Math.abs(boosted) > 26000.0) {
                            boosted = Math.signum(boosted) * (26000.0 + 6000.0 * Math.tanh((Math.abs(boosted) - 26000.0) / 12000.0));
                        }
                        short outSample = (short) Math.max(-32768, Math.min(32767, Math.round(boosted)));
                        buf[i * 2] = (byte) (outSample & 0xff);
                        buf[i * 2 + 1] = (byte) ((outSample >> 8) & 0xff);
                    }
                    raf.seek(pos);
                    raf.write(buf, 0, samples * 2);
                }
                pos += n;
            }
        } catch (Throwable t) {
            Log.w(TAG, "AGC normalize skipped: " + t.getMessage());
        }
    }

    public synchronized Result stop() {
        if (!recording.getAndSet(false)) return null;
        try {
            if (audioRecord != null) {
                audioRecord.stop();
            }
        } catch (Throwable ignored) {}
        if (writerThread != null) {
            try {
                writerThread.join(4000);
            } catch (InterruptedException ignored) {}
            writerThread = null;
        }
        releaseEffects();
        try {
            if (audioRecord != null) {
                audioRecord.release();
                audioRecord = null;
            }
        } catch (Throwable ignored) {}

        File f = outputFile;
        outputFile = null;
        if (f == null || !f.exists()) return null;

        int durationFromBytes = (int) Math.round(totalPcmBytes / (double) (SAMPLE_RATE * 2));
        int durationFromClock = (int) Math.max(1, Math.round((System.currentTimeMillis() - startedAtMs) / 1000.0));
        int duration = durationFromBytes > 0 ? durationFromBytes : durationFromClock;
        Log.i(TAG, "Recording stopped: " + f.getName() + " (" + duration + "s, " + f.length() + " bytes, " + usedSource + ")");
        return new Result(f, duration, f.length(), usedSource);
    }

    private static void patchWavHeader(File file, long totalAudioLen) {
        long totalDataLen = totalAudioLen + 36;
        long byteRate = SAMPLE_RATE * 2L;
        byte[] header = new byte[WAV_HEADER_BYTES];
        header[0] = 'R'; header[1] = 'I'; header[2] = 'F'; header[3] = 'F';
        writeIntLE(header, 4, (int) totalDataLen);
        header[8] = 'W'; header[9] = 'A'; header[10] = 'V'; header[11] = 'E';
        header[12] = 'f'; header[13] = 'm'; header[14] = 't'; header[15] = ' ';
        writeIntLE(header, 16, 16);
        writeShortLE(header, 20, (short) 1);
        writeShortLE(header, 22, (short) 1);
        writeIntLE(header, 24, SAMPLE_RATE);
        writeIntLE(header, 28, (int) byteRate);
        writeShortLE(header, 32, (short) 2);
        writeShortLE(header, 34, (short) 16);
        header[36] = 'd'; header[37] = 'a'; header[38] = 't'; header[39] = 'a';
        writeIntLE(header, 40, (int) totalAudioLen);
        try (RandomAccessFile raf = new RandomAccessFile(file, "rw")) {
            raf.seek(0);
            raf.write(header);
        } catch (IOException e) {
            Log.e(TAG, "Failed to write WAV header", e);
        }
    }

    private static void writeIntLE(byte[] buf, int offset, int v) {
        buf[offset] = (byte) (v & 0xff);
        buf[offset + 1] = (byte) ((v >> 8) & 0xff);
        buf[offset + 2] = (byte) ((v >> 16) & 0xff);
        buf[offset + 3] = (byte) ((v >> 24) & 0xff);
    }

    private static void writeShortLE(byte[] buf, int offset, short v) {
        buf[offset] = (byte) (v & 0xff);
        buf[offset + 1] = (byte) ((v >> 8) & 0xff);
    }
}
