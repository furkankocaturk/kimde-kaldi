package app.kimdekaldi;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.service.notification.StatusBarNotification;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

public final class ReminderReceiver extends BroadcastReceiver {
    static final String CHANNEL = "reminders";
    private static final String ALARM = "daybook.alarm";
    private static final String HOUR = "daybook.hour";
    private static final String TOMORROW = "daybook.tomorrow";
    private static final DateTimeFormatter DATE_TEXT =
        DateTimeFormatter.ofPattern("d MMMM", Locale.forLanguageTag("tr-TR"));
    private static final LocalDate LIMIT = LocalDate.of(2100, 12, 31);

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        Instant now = Instant.now();
        if (HOUR.equals(action) || TOMORROW.equals(action)) {
            snooze(context, intent.getStringExtra("key"), HOUR.equals(action), now);
        } else {
            refresh(context, now, ALARM.equals(action));
        }
    }

    static boolean enabled(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(CHANNEL, "İade hatırlatmaları",
            NotificationManager.IMPORTANCE_DEFAULT));
        return manager.areNotificationsEnabled() &&
            manager.getNotificationChannel(CHANNEL).getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("reminders", Context.MODE_PRIVATE);
    }

    static synchronized String postponed(Context context) {
        return prefs(context).getString("postponed", "{}");
    }

    static synchronized void update(Context context, String payload) {
        if (payload == null || payload.length() > 500_000) return;
        try {
            JSONArray incoming = new JSONArray(payload);
            if (incoming.length() > 1000) return;
            parse(incoming);
            if (prefs(context).edit().putString("schedule", incoming.toString()).commit()) {
                refresh(context, Instant.now(), false);
            }
        } catch (JSONException | IllegalArgumentException ignored) {
            // Ignore invalid bridge input and keep the last schedule.
        }
    }

    private static synchronized void snooze(Context context, String key, boolean hour, Instant now) {
        if (key == null || !enabled(context)) return;
        SharedPreferences preferences = prefs(context);
        try {
            Rule rule = readRules(preferences).get(key);
            if (rule == null || rule.date.isAfter(localDay(now))) return;
            long when = hour ? now.plus(1, ChronoUnit.HOURS).toEpochMilli() : atNine(localDay(now).plusDays(1));
            JSONObject postponed = new JSONObject(preferences.getString("postponed", "{}"));
            postponed.put(key, when);
            if (preferences.edit().putString("postponed", postponed.toString()).commit()) {
                context.getSystemService(NotificationManager.class).cancel(key, 1);
                refresh(context, now, false);
            }
        } catch (JSONException | IllegalArgumentException ignored) {
            // A stale notification action has no effect.
        }
    }

    static synchronized void refresh(Context context, Instant now, boolean deliver) {
        SharedPreferences preferences = prefs(context);
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        PendingIntent alarm = PendingIntent.getBroadcast(context, 0,
            new Intent(context, ReminderReceiver.class).setAction(ALARM), PendingIntent.FLAG_IMMUTABLE);
        try {
            Map<String, Rule> rules = readRules(preferences);
            JSONObject postponed = new JSONObject(preferences.getString("postponed", "{}"));
            JSONArray previous = new JSONArray(preferences.getString("delivered", "[]"));
            Set<String> delivered = new HashSet<>();
            for (int i = 0; i < previous.length(); i++) {
                String key = previous.getString(i);
                if (rules.containsKey(key)) delivered.add(key);
            }
            var marks = new ArrayList<String>();
            postponed.keys().forEachRemaining(marks::add);
            for (String key : marks) if (!rules.containsKey(key)) postponed.remove(key);
            for (StatusBarNotification notification : manager.getActiveNotifications()) {
                String tag = notification.getTag();
                if (tag != null && (!rules.containsKey(tag) || postponed.has(tag))) manager.cancel(tag, 1);
            }

            long next = Long.MAX_VALUE;
            if (enabled(context)) {
                LocalDate oldest = localDay(now).minusDays(1);
                for (Map.Entry<String, Rule> entry : rules.entrySet()) {
                    String key = entry.getKey();
                    Rule rule = entry.getValue();
                    boolean deferred = postponed.has(key);
                    if (!deferred && (delivered.contains(key) || rule.date.isBefore(oldest))) continue;
                    long time = deferred ? postponed.getLong(key) : atNine(rule.date);
                    if (deliver && time <= now.toEpochMilli()) {
                        if (post(context, rule, key)) {
                            delivered.add(key);
                            postponed.remove(key);
                        }
                    } else {
                        next = Math.min(next, time);
                    }
                }
            }
            preferences.edit().putString("postponed", postponed.toString())
                .putString("delivered", new JSONArray(delivered).toString()).commit();
            if (next == Long.MAX_VALUE) alarms.cancel(alarm);
            else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,
                Math.max(next, now.toEpochMilli() + 1000), alarm);
        } catch (JSONException | IllegalArgumentException ignored) {
            alarms.cancel(alarm);
        }
    }

    private static Map<String, Rule> readRules(SharedPreferences preferences) throws JSONException {
        return parse(new JSONArray(preferences.getString("schedule", "[]")));
    }

    private static Map<String, Rule> parse(JSONArray input) throws JSONException {
        Map<String, Rule> output = new HashMap<>();
        for (int i = 0; i < input.length(); i++) {
            JSONObject object = input.getJSONObject(i);
            String id = object.getString("id");
            String title = object.getString("title");
            LocalDate date;
            try {
                date = LocalDate.parse(object.getString("start"));
            } catch (java.time.DateTimeException error) {
                throw new IllegalArgumentException("Invalid date", error);
            }
            if (!id.matches("[a-z0-9-]{1,70}") || title.trim().isEmpty() || title.length() > 70 ||
                date.getYear() < 2000 || date.isAfter(LIMIT)) {
                throw new IllegalArgumentException("Invalid reminder");
            }
            if (output.put(id + '@' + date, new Rule(title, date)) != null) {
                throw new IllegalArgumentException("Duplicate reminder");
            }
        }
        return output;
    }

    private static LocalDate localDay(Instant time) {
        return time.atZone(ZoneId.systemDefault()).toLocalDate();
    }

    private static long atNine(LocalDate day) {
        return day.atTime(9, 0).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();
    }

    private static boolean post(Context context, Rule rule, String key) {
        PendingIntent launch = PendingIntent.getActivity(context, 0,
            new Intent(context, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_IMMUTABLE);
        Notification notification = new Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_reminder)
            .setContentTitle(rule.title)
            .setContentText("İade günü · " + DATE_TEXT.format(rule.date))
            .setCategory(Notification.CATEGORY_REMINDER)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setContentIntent(launch)
            .setAutoCancel(true)
            .addAction(new Notification.Action.Builder(null, "1 saat ertele", action(context, key, HOUR)).build())
            .addAction(new Notification.Action.Builder(null, "Yarına ertele", action(context, key, TOMORROW)).build())
            .build();
        try {
            context.getSystemService(NotificationManager.class).notify(key, 1, notification);
            return true;
        } catch (SecurityException ignored) {
            return false;
        }
    }

    private static PendingIntent action(Context context, String key, String verb) {
        Uri data = new Uri.Builder().scheme("daybook-reminder").appendPath(key).build();
        Intent intent = new Intent(context, ReminderReceiver.class).setAction(verb).setData(data).putExtra("key", key);
        return PendingIntent.getBroadcast(context, 0, intent,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private record Rule(String title, LocalDate date) {}
}
