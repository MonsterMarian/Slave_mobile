package cz.slave.mobil.calls;

import android.content.Context;
import android.content.Intent;
import android.media.AudioFormat;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.util.Log;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Automatický přepis nahraného WAV souboru (16 kHz, 16-bit mono PCM) do češtiny
 * přes Android 13+ SpeechRecognizer (EXTRA_AUDIO_SOURCE + EXTRA_SEGMENTED_SESSION).
 */
public final class CallTranscriber {
    private static final String TAG = "CallTranscriber";
    private static final ExecutorService QUEUE = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "SlaveCallTranscriber");
        t.setDaemon(true);
        return t;
    });
    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    private CallTranscriber() {}

    public static void enqueue(Context ctx, String callId) {
        final Context appCtx = ctx.getApplicationContext();
        QUEUE.execute(() -> transcribeBlocking(appCtx, callId));
    }

    private static void transcribeBlocking(Context ctx, String callId) {
        JSONObject entry = CallStorage.findById(ctx, callId);
        if (entry == null) return;
        String audioPath = entry.optString("audioPath", "");
        File wavFile = new File(audioPath);
        if (!wavFile.exists() || wavFile.length() <= WavAudioRecorder.WAV_HEADER_BYTES + 640) {
            CallStorage.updateTranscript(ctx, callId, "error", "", "Nahrávka je prázdná.");
            return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            CallStorage.updateTranscript(ctx, callId, "error", "", "Automatický přepis ze souboru vyžaduje Android 13+.");
            return;
        }

        CallStorage.updateTranscript(ctx, callId, "transcribing", null, "");

        // 1. Zkusíme on-device recognizer (rychlý, funguje i offline, podporuje EXTRA_AUDIO_SOURCE)
        AttemptResult res = null;
        if (SpeechRecognizer.isOnDeviceRecognitionAvailable(ctx)) {
            res = runRecognizer(ctx, wavFile, true);
        }
        // 2. Když on-device selže (např. chybí offline cs-CZ balík), zkusíme systémový recognizer
        if (res == null || (!res.ok && res.shouldFallback)) {
            AttemptResult fallback = runRecognizer(ctx, wavFile, false);
            if (fallback != null && (fallback.ok || res == null)) {
                res = fallback;
            }
        }

        if (res != null && res.ok) {
            String text = res.text.trim();
            CallStorage.updateTranscript(
                    ctx,
                    callId,
                    "done",
                    text.isEmpty() ? "(bez rozpoznané řeči)" : text,
                    ""
            );
        } else {
            String err = res != null && !res.error.isEmpty() ? res.error : "Přepis se nepodařil.";
            CallStorage.updateTranscript(ctx, callId, "error", null, err);
        }
    }

    private static final class AttemptResult {
        final boolean ok;
        final String text;
        final String error;
        final boolean shouldFallback;

        AttemptResult(boolean ok, String text, String error, boolean shouldFallback) {
            this.ok = ok;
            this.text = text;
            this.error = error;
            this.shouldFallback = shouldFallback;
        }
    }

    private static AttemptResult runRecognizer(Context ctx, File wavFile, boolean onDevice) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return new AttemptResult(false, "", "Vyžaduje Android 13+", false);
        }

        final ParcelFileDescriptor[] pipe;
        try {
            pipe = ParcelFileDescriptor.createPipe();
        } catch (Exception e) {
            return new AttemptResult(false, "", "Nelze otevřít audio pipe: " + e.getMessage(), false);
        }
        final ParcelFileDescriptor readEnd = pipe[0];
        final ParcelFileDescriptor writeEnd = pipe[1];

        final CountDownLatch done = new CountDownLatch(1);
        final List<String> segments = new ArrayList<>();
        final AtomicReference<String> lastPartial = new AtomicReference<>("");
        final AtomicReference<Integer> errorCode = new AtomicReference<>(null);
        final AtomicBoolean finished = new AtomicBoolean(false);
        final AtomicReference<SpeechRecognizer> srRef = new AtomicReference<>();

        Thread feeder = new Thread(() -> feedPcmToPipe(wavFile, writeEnd, finished), "SlavePcmFeeder");

        MAIN.post(() -> {
            try {
                SpeechRecognizer sr = onDevice
                        ? SpeechRecognizer.createOnDeviceSpeechRecognizer(ctx)
                        : SpeechRecognizer.createSpeechRecognizer(ctx);
                srRef.set(sr);
                sr.setRecognitionListener(new RecognitionListener() {
                    @Override public void onReadyForSpeech(Bundle params) {}
                    @Override public void onBeginningOfSpeech() {}
                    @Override public void onRmsChanged(float rmsdB) {}
                    @Override public void onBufferReceived(byte[] buffer) {}
                    @Override public void onEndOfSpeech() {}
                    @Override public void onEvent(int eventType, Bundle params) {}

                    @Override
                    public void onPartialResults(Bundle partialResults) {
                        String best = pickBest(partialResults);
                        if (!best.isEmpty()) lastPartial.set(best);
                    }

                    @Override
                    public void onSegmentResults(Bundle segmentResults) {
                        String best = pickBest(segmentResults);
                        if (!best.isEmpty()) {
                            synchronized (segments) {
                                segments.add(best);
                            }
                            lastPartial.set("");
                        }
                    }

                    @Override
                    public void onEndOfSegmentedSession() {
                        finished.set(true);
                        done.countDown();
                    }

                    @Override
                    public void onResults(Bundle results) {
                        String best = pickBest(results);
                        if (!best.isEmpty()) {
                            synchronized (segments) {
                                segments.add(best);
                            }
                            lastPartial.set("");
                        }
                        finished.set(true);
                        done.countDown();
                    }

                    @Override
                    public void onError(int error) {
                        errorCode.set(error);
                        finished.set(true);
                        done.countDown();
                    }
                });

                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "cs-CZ");
                intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                intent.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE, readEnd);
                intent.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_CHANNEL_COUNT, 1);
                intent.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_ENCODING, AudioFormat.ENCODING_PCM_16BIT);
                intent.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_SAMPLING_RATE, WavAudioRecorder.SAMPLE_RATE);
                intent.putExtra(RecognizerIntent.EXTRA_SEGMENTED_SESSION, RecognizerIntent.EXTRA_AUDIO_SOURCE);

                sr.startListening(intent);
                feeder.start();
            } catch (Throwable t) {
                Log.e(TAG, "Failed to start SpeechRecognizer (onDevice=" + onDevice + ")", t);
                errorCode.set(-1);
                finished.set(true);
                done.countDown();
            }
        });

        // Timeout: alespoň 45 s, nebo 2× délka nahrávky
        long audioSec = Math.max(10, wavFile.length() / (WavAudioRecorder.SAMPLE_RATE * 2L));
        long timeoutSec = Math.min(600, Math.max(45, audioSec * 2 + 20));
        try {
            done.await(timeoutSec, TimeUnit.SECONDS);
        } catch (InterruptedException ignored) {}

        finished.set(true);
        try { writeEnd.close(); } catch (Throwable ignored) {}
        try { readEnd.close(); } catch (Throwable ignored) {}

        MAIN.post(() -> {
            SpeechRecognizer sr = srRef.getAndSet(null);
            if (sr != null) {
                try { sr.cancel(); } catch (Throwable ignored) {}
                try { sr.destroy(); } catch (Throwable ignored) {}
            }
        });

        StringBuilder sb = new StringBuilder();
        synchronized (segments) {
            for (String s : segments) {
                if (sb.length() > 0) sb.append(' ');
                sb.append(s.trim());
            }
        }
        String partial = lastPartial.get();
        if (sb.length() == 0 && partial != null && !partial.isEmpty()) {
            sb.append(partial.trim());
        }

        Integer err = errorCode.get();
        if (sb.length() > 0) {
            return new AttemptResult(true, sb.toString(), "", false);
        }
        if (err == null || err == SpeechRecognizer.ERROR_NO_MATCH || err == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
            // Ticho / žádná řeč není tvrdá chyba, ale zkusíme fallback jen u on-device
            if (onDevice && err != null) {
                return new AttemptResult(false, "", errorText(err), true);
            }
            return new AttemptResult(true, "", "", false);
        }
        boolean fallback = onDevice;
        return new AttemptResult(false, "", errorText(err), fallback);
    }

    private static void feedPcmToPipe(File wavFile, ParcelFileDescriptor writeEnd, AtomicBoolean finished) {
        try (FileInputStream in = new FileInputStream(wavFile);
             FileOutputStream out = new FileOutputStream(writeEnd.getFileDescriptor())) {
            long skipped = in.skip(WavAudioRecorder.WAV_HEADER_BYTES);
            if (skipped < WavAudioRecorder.WAV_HEADER_BYTES) {
                return;
            }
            byte[] buf = new byte[3200]; // 100 ms při 16 kHz mono 16-bit
            int n;
            while (!finished.get() && (n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
                out.flush();
                // 20 ms na 100 ms zvuku (~5× real-time): rychlé, ale nepřeteče buffer recognizeru
                try {
                    Thread.sleep(20);
                } catch (InterruptedException e) {
                    break;
                }
            }
        } catch (Throwable t) {
            Log.d(TAG, "PCM pipe feeder ended: " + t.getMessage());
        } finally {
            try { writeEnd.close(); } catch (Throwable ignored) {}
        }
    }

    private static String pickBest(Bundle bundle) {
        if (bundle == null) return "";
        ArrayList<String> list = bundle.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (list == null || list.isEmpty()) return "";
        String first = list.get(0);
        return first == null ? "" : first.trim();
    }

    private static String errorText(int code) {
        switch (code) {
            case SpeechRecognizer.ERROR_AUDIO: return "Chyba čtení zvuku (ERROR_AUDIO)";
            case SpeechRecognizer.ERROR_CLIENT: return "Chyba klienta rozpoznávání";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: return "Chybí oprávnění pro mikrofon";
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT: return "Chyba sítě při přepisu";
            case SpeechRecognizer.ERROR_NO_MATCH: return "Nebyla rozpoznána žádná řeč";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY: return "Rozpoznávání je zaneprázdněné";
            case SpeechRecognizer.ERROR_SERVER: return "Chyba serveru rozpoznávání";
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT: return "V nahrávce nebyla rozpoznána řeč";
            case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED: return "Čeština není podporovaná pro offline přepis";
            case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE: return "Jazykový balík češtiny není stažený";
            default: return "Chyba přepisu (kód " + code + ")";
        }
    }
}
