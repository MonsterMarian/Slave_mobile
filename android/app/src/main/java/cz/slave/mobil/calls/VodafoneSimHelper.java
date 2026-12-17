package cz.slave.mobil.calls;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.CallLog;
import android.provider.ContactsContract;
import android.telephony.SubscriptionInfo;
import android.telephony.SubscriptionManager;
import android.util.Log;

import androidx.core.content.ContextCompat;

import java.util.List;
import java.util.Locale;

/**
 * Vyhledání SIM karty Vodafone a doplnění metadat posledního hovoru z CallLogu.
 */
public final class VodafoneSimHelper {
    private static final String TAG = "VodafoneSimHelper";

    public static final class SimInfo {
        public final int subId;
        public final int slotIndex;
        public final String carrierName;
        public final String displayName;
        public final String number;

        public SimInfo(int subId, int slotIndex, String carrierName, String displayName, String number) {
            this.subId = subId;
            this.slotIndex = slotIndex;
            this.carrierName = carrierName;
            this.displayName = displayName;
            this.number = number;
        }
    }

    public static final class CallDetails {
        public final String number;
        public final String contactName;
        public final int durationSec;
        public final String direction;

        public CallDetails(String number, String contactName, int durationSec, String direction) {
            this.number = number;
            this.contactName = contactName;
            this.durationSec = durationSec;
            this.direction = direction;
        }
    }

    private VodafoneSimHelper() {}

    @SuppressLint("MissingPermission")
    public static SimInfo findVodafoneSim(Context ctx) {
        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_PHONE_STATE) != PackageManager.PERMISSION_GRANTED) {
            return null;
        }
        try {
            SubscriptionManager sm = (SubscriptionManager) ctx.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE);
            if (sm == null) return null;
            List<SubscriptionInfo> list = sm.getActiveSubscriptionInfoList();
            if (list == null) return null;
            for (SubscriptionInfo info : list) {
                if (isVodafone(info)) {
                    String carrier = info.getCarrierName() != null ? info.getCarrierName().toString() : "Vodafone";
                    String display = info.getDisplayName() != null ? info.getDisplayName().toString() : carrier;
                    String number = "";
                    try {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                            number = sm.getPhoneNumber(info.getSubscriptionId());
                        } else {
                            //noinspection deprecation
                            number = info.getNumber();
                        }
                    } catch (Throwable ignored) {}
                    return new SimInfo(
                            info.getSubscriptionId(),
                            info.getSimSlotIndex(),
                            carrier,
                            display,
                            number == null ? "" : number
                    );
                }
            }
        } catch (Throwable t) {
            Log.w(TAG, "Failed to query active SIMs", t);
        }
        return null;
    }

    private static boolean isVodafone(SubscriptionInfo info) {
        String carrier = info.getCarrierName() != null ? info.getCarrierName().toString().toLowerCase(Locale.ROOT) : "";
        String display = info.getDisplayName() != null ? info.getDisplayName().toString().toLowerCase(Locale.ROOT) : "";
        if (carrier.contains("vodafone") || display.contains("vodafone")) return true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            String mcc = info.getMccString();
            String mnc = info.getMncString();
            // Vodafone CZ = MCC 230, MNC 03
            if ("230".equals(mcc) && ("03".equals(mnc) || "3".equals(mnc))) return true;
        }
        return false;
    }

    /**
     * Přečte nejnovější záznam z CallLogu po skončení hovoru (hledá záznam, který začal
     * přibližně v čase `callStartedAtMs`).
     */
    @SuppressLint("MissingPermission")
    public static CallDetails queryRecentCall(Context ctx, long callStartedAtMs, int fallbackDurationSec, String fallbackDirection) {
        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_CALL_LOG) != PackageManager.PERMISSION_GRANTED) {
            return new CallDetails("", "", fallbackDurationSec, fallbackDirection);
        }
        long windowStart = callStartedAtMs - 15_000L;
        String[] projection = new String[] {
                CallLog.Calls.NUMBER,
                CallLog.Calls.CACHED_NAME,
                CallLog.Calls.DURATION,
                CallLog.Calls.TYPE,
                CallLog.Calls.DATE
        };
        try (Cursor c = ctx.getContentResolver().query(
                CallLog.Calls.CONTENT_URI,
                projection,
                CallLog.Calls.DATE + " >= ?",
                new String[] { String.valueOf(windowStart) },
                CallLog.Calls.DATE + " DESC"
        )) {
            if (c != null && c.moveToFirst()) {
                String number = safe(c.getString(0));
                String name = safe(c.getString(1));
                int duration = c.getInt(2);
                int type = c.getInt(3);
                String dir = fallbackDirection;
                if (type == CallLog.Calls.OUTGOING_TYPE) dir = "outgoing";
                else if (type == CallLog.Calls.INCOMING_TYPE) dir = "incoming";
                if (name.isEmpty() && !number.isEmpty()) {
                    name = lookupContactName(ctx, number);
                }
                return new CallDetails(number, name, duration > 0 ? duration : fallbackDurationSec, dir);
            }
        } catch (Throwable t) {
            Log.w(TAG, "Failed to query CallLog", t);
        }
        return new CallDetails("", "", fallbackDurationSec, fallbackDirection);
    }

    private static String lookupContactName(Context ctx, String number) {
        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) {
            return "";
        }
        try {
            Uri uri = Uri.withAppendedPath(ContactsContract.PhoneLookup.CONTENT_FILTER_URI, Uri.encode(number));
            try (Cursor c = ctx.getContentResolver().query(uri, new String[] { ContactsContract.PhoneLookup.DISPLAY_NAME }, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    return safe(c.getString(0));
                }
            }
        } catch (Throwable ignored) {}
        return "";
    }

    private static String safe(String s) {
        return s == null ? "" : s.trim();
    }
}
