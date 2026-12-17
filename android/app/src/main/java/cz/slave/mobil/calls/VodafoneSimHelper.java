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
        public final String location;
        public final int durationSec;
        public final String direction;

        public CallDetails(String number, String contactName, String location, int durationSec, String direction) {
            this.number = number;
            this.contactName = contactName;
            this.location = location;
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
            return new CallDetails("", "", "", fallbackDurationSec, fallbackDirection);
        }
        long windowStart = callStartedAtMs - 15_000L;
        String[] projection = new String[] {
                CallLog.Calls.NUMBER,
                CallLog.Calls.CACHED_NAME,
                CallLog.Calls.DURATION,
                CallLog.Calls.TYPE,
                CallLog.Calls.DATE,
                CallLog.Calls.GEOCODED_LOCATION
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
                String geocoded = safe(c.getString(5));
                String dir = fallbackDirection;
                if (type == CallLog.Calls.OUTGOING_TYPE) dir = "outgoing";
                else if (type == CallLog.Calls.INCOMING_TYPE) dir = "incoming";
                if (name.isEmpty() && !number.isEmpty()) {
                    name = lookupContactName(ctx, number);
                }
                String location = resolveLocation(ctx, number, geocoded);
                return new CallDetails(number, name, location, duration > 0 ? duration : fallbackDurationSec, dir);
            }
        } catch (Throwable t) {
            Log.w(TAG, "Failed to query CallLog", t);
        }
        return new CallDetails("", "", "", fallbackDurationSec, fallbackDirection);
    }

    private static String resolveLocation(Context ctx, String number, String geocoded) {
        String contactAddr = number.isEmpty() ? "" : lookupContactLocation(ctx, number);
        if (!contactAddr.isEmpty()) return contactAddr;
        String byPrefix = guessLocationFromNumber(number);
        if (!geocoded.isEmpty()) {
            // Pokud máme konkrétnější kraj z české pevné linky než obecné „Česko“, použijeme ho
            if (!byPrefix.isEmpty() && byPrefix.contains("–") && geocoded.length() <= 10) {
                return byPrefix;
            }
            return geocoded;
        }
        return byPrefix;
    }

    private static String lookupContactLocation(Context ctx, String number) {
        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) {
            return "";
        }
        try {
            Uri lookupUri = Uri.withAppendedPath(ContactsContract.PhoneLookup.CONTENT_FILTER_URI, Uri.encode(number));
            String contactId = null;
            try (Cursor c = ctx.getContentResolver().query(lookupUri, new String[] { ContactsContract.PhoneLookup._ID }, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    contactId = c.getString(0);
                }
            }
            if (contactId == null) return "";
            try (Cursor c = ctx.getContentResolver().query(
                    ContactsContract.CommonDataKinds.StructuredPostal.CONTENT_URI,
                    new String[] {
                            ContactsContract.CommonDataKinds.StructuredPostal.CITY,
                            ContactsContract.CommonDataKinds.StructuredPostal.COUNTRY,
                            ContactsContract.CommonDataKinds.StructuredPostal.FORMATTED_ADDRESS
                    },
                    ContactsContract.CommonDataKinds.StructuredPostal.CONTACT_ID + " = ?",
                    new String[] { contactId },
                    null
            )) {
                if (c != null && c.moveToFirst()) {
                    String city = safe(c.getString(0));
                    String country = safe(c.getString(1));
                    String formatted = safe(c.getString(2));
                    if (!city.isEmpty() && !country.isEmpty()) return city + ", " + country;
                    if (!city.isEmpty()) return city;
                    if (!formatted.isEmpty()) return formatted.replace('\n', ' ');
                }
            }
        } catch (Throwable ignored) {}
        return "";
    }

    /**
     * Odhad regionu / státu z telefonní předvolby (české pevné linky podle krajů, CZ mobil, zahraniční předvolby).
     */
    public static String guessLocationFromNumber(String raw) {
        if (raw == null) return "";
        String cleaned = raw.replaceAll("[\\s\\-()]", "");
        if (cleaned.startsWith("00")) cleaned = "+" + cleaned.substring(2);
        if (cleaned.isEmpty()) return "";

        String czNational = null;
        if (cleaned.startsWith("+420")) czNational = cleaned.substring(4);
        else if (!cleaned.startsWith("+") && cleaned.length() == 9) czNational = cleaned;

        if (czNational != null && czNational.length() == 9) {
            if (czNational.startsWith("2")) return "Česko – Praha / Středočeský kraj";
            String p2 = czNational.substring(0, 2);
            switch (p2) {
                case "31": case "32": return "Česko – Středočeský kraj";
                case "35": return "Česko – Karlovarský kraj";
                case "37": return "Česko – Plzeňský kraj";
                case "38": case "39": return "Česko – Jihočeský kraj";
                case "41": case "47": return "Česko – Ústecký kraj";
                case "46": return "Česko – Pardubický kraj";
                case "48": return "Česko – Liberecký kraj";
                case "49": return "Česko – Královéhradecký kraj";
                case "51": case "53": case "54": return "Česko – Jihomoravský kraj";
                case "55": case "59": return "Česko – Moravskoslezský kraj";
                case "56": return "Česko – Vysočina";
                case "57": return "Česko – Zlínský kraj";
                case "58": return "Česko – Olomoucký kraj";
            }
            if (czNational.startsWith("60") || czNational.startsWith("7")) return "Česko (mobil)";
            if (czNational.startsWith("800")) return "Česko (bezplatná linka)";
            if (czNational.startsWith("8") || czNational.startsWith("9")) return "Česko";
            return "Česko";
        }

        if (cleaned.startsWith("+421")) return "Slovensko";
        if (cleaned.startsWith("+49")) return "Německo";
        if (cleaned.startsWith("+43")) return "Rakousko";
        if (cleaned.startsWith("+48")) return "Polsko";
        if (cleaned.startsWith("+44")) return "Velká Británie";
        if (cleaned.startsWith("+33")) return "Francie";
        if (cleaned.startsWith("+39")) return "Itálie";
        if (cleaned.startsWith("+34")) return "Španělsko";
        if (cleaned.startsWith("+31")) return "Nizozemsko";
        if (cleaned.startsWith("+41")) return "Švýcarsko";
        if (cleaned.startsWith("+380")) return "Ukrajina";
        if (cleaned.startsWith("+1")) return "USA / Kanada";
        return "";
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
