package cz.slave.mobil.calls;

import android.annotation.SuppressLint;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.util.Log;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Nahrává zvuk do WAV (16 kHz, 16-bit mono PCM).
 * Formát je rovnou přehratelný v MediaPlayeru i přímo zpracovatelný Android
 * SpeechRecognizerem přes EXTRA_AUDIO_SOURCE bez dekódování.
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
    private Thread writerThread;
    private File outputFile;
    private String usedSource = "MIC";
    private long startedAtMs = 0L;
    private long totalPcmBytes = 0L;

    public boolean isRecording() {
        return recording.get();
    }

    @SuppressLint("MissingPermission")
    public synchronized boolean start(File targetFile) {
        if (recording.get()) return false;
        int minBuf = AudioRecord.getMinBufferSize(SAMPLE_RATE, CHANNEL_CONFIG, AUDIO_FORMAT);
        if (minBuf <= 0) minBuf = SAMPLE_RATE * 2;
        int bufferSize = Math.max(minBuf * 2, SAMPLE_RATE); // ~0.5s buffer

        int[] sources = new int[] {
                MediaRecorder.AudioSource.VOICE_RECOGNITION,
                MediaRecorder.AudioSource.VOICE_COMMUNICATION,
                MediaRecorder.AudioSource.MIC
        };
        String[] sourceNames = new String[] { "VOICE_RECOGNITION", "VOICE_COMMUNICATION", "MIC" };

        AudioRecord candidate = null;
        String pickedName = "MIC";
        for (int i = 0; i < sources.length; i++) {
            try {
                AudioRecord rec = new AudioRecord(sources[i], SAMPLE_RATE, CHANNEL_CONFIG, AUDIO_FORMAT, bufferSize);
                if (rec.getState() == AudioRecord.STATE_INITIALIZED) {
                    candidate = rec;
                    pickedName = sourceNames[i];
                    break;
                } else {
                    rec.release();
                }
            } catch (Throwable t) {
                Log.w(TAG, "AudioSource " + sourceNames[i] + " failed: " + t.getMessage());
            }
        }
        if (candidate == null) {
            Log.e(TAG, "No AudioRecord source initialized");
            return false;
        }

        this.audioRecord = candidate;
        this.usedSource = pickedName;
        this.outputFile = targetFile;
        this.totalPcmBytes = 0L;
        this.startedAtMs = System.currentTimeMillis();

        try {
            audioRecord.startRecording();
        } catch (Throwable t) {
            Log.e(TAG, "startRecording failed", t);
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
                writerThread.join(3000);
            } catch (InterruptedException ignored) {}
            writerThread = null;
        }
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
        Log.i(TAG, "Recording stopped: " + f.getName() + " (" + duration + "s, " + f.length() + " bytes)");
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
        writeIntLE(header, 16, 16); // PCM chunk size
        writeShortLE(header, 20, (short) 1); // PCM format
        writeShortLE(header, 22, (short) 1); // Mono
        writeIntLE(header, 24, SAMPLE_RATE);
        writeIntLE(header, 28, (int) byteRate);
        writeShortLE(header, 32, (short) 2); // block align
        writeShortLE(header, 34, (short) 16); // bits per sample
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
