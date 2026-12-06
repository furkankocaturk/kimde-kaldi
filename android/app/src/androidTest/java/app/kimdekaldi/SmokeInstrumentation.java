package app.kimdekaldi;

import android.app.Activity;
import android.app.Instrumentation;
import android.app.NotificationManager;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.service.notification.StatusBarNotification;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

public final class SmokeInstrumentation extends Instrumentation {
    @Override
    public void onCreate(Bundle arguments) {
        super.onCreate(arguments);
        start();
    }

    @Override
    public void onStart() {
        Bundle result = new Bundle();
        try {
            runSmoke();
            result.putString("stream", "\nKayıt, yeniden açma, hatırlatma, erteleme ve arşiv doğrulandı.\n");
            finish(Activity.RESULT_OK, result);
        } catch (Exception | AssertionError error) {
            result.putString("stream", "\n" + error + "\n");
            finish(Activity.RESULT_CANCELED, result);
        }
    }

    private void runSmoke() throws Exception {
        var context = getTargetContext();
        boolean loan = context.getApplicationInfo().loadLabel(context.getPackageManager()).toString().equals("Kimde Kaldı?");
        LocalDate day = LocalDate.now();
        String today = day.toString();
        String title = "Android deneme " + Long.toString(System.nanoTime());
        Activity activity = launch();
        WebView web = getWeb(activity);
        until(web, "document.querySelector('#specific select') !== null");

        String name = JSONObject.quote(title);
        String fields = loan
            ? "f.elements.detail.value = 'Örnek kişi'; f.elements.due.value = '" + today + "';"
            : "f.elements.start.value = '" + day.minusDays(1) + "'; f.elements.amount.value = '1';";
        evaluate(web, """
            document.querySelector('#add').click();
            const f = document.querySelector('#entry');
            f.elements.title.value = %s;
            %s
            f.requestSubmit();
            """.formatted(name, fields));
        String row = "Array.from(document.querySelectorAll('.row')).find(row => row.querySelector('h3').textContent === " + name + ")";
        until(web, "Boolean(" + row + ")");
        runOnMainSync(activity::finish);
        waitForIdleSync();
        Activity reopened = launch();
        try {
            web = getWeb(reopened);
            until(web, "Boolean(" + row + ")");
            String id = new JSONArray("[" + evaluate(web, "(" + row + ").dataset.id") + "]").getString(0);
            String key = id + "@" + today;
            var preferences = context.getSharedPreferences("reminders", 0);
            check(preferences.getString("schedule", "[]").contains(id), "Android hatırlatma planı eksik");
            NotificationManager manager = context.getSystemService(NotificationManager.class);
            Instant morning = day.atTime(9, 5).atZone(ZoneId.systemDefault()).toInstant();
            ReminderReceiver.refresh(context, Instant.now().isAfter(morning) ? Instant.now() : morning, true);
            StatusBarNotification notification = waitNotification(manager, key, title);
            check(notification.getNotification().actions.length == 2, "Erteleme seçenekleri eksik");
            notification.getNotification().actions[0].actionIntent.send();
            for (int poll = 0; poll < 40 && !new JSONObject(ReminderReceiver.postponed(context)).has(key); poll++) {
                SystemClock.sleep(100);
            }
            check(new JSONObject(ReminderReceiver.postponed(context)).has(key), "Erteleme kayda geçmedi");

            evaluate(web, "(" + row + ").querySelector('.row-complete').click()");
            until(web, "!(" + row + ")");
            check(!preferences.getString("schedule", "[]").contains(id), "Kapanan kayıt hâlâ bildirim planında");
            check(!new JSONObject(ReminderReceiver.postponed(context)).has(key), "Kapanan kaydın ertelemesi kaldı");
            evaluate(web, "document.querySelector('#archive').click()");
            until(web, "Boolean(" + row + ")");
        } finally {
            runOnMainSync(reopened::finish);
        }
    }

    private Activity launch() {
        return startActivitySync(new Intent(Intent.ACTION_MAIN)
            .setClassName(getTargetContext(), MainActivity.class.getName())
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    private WebView getWeb(Activity activity) {
        AtomicReference<WebView> target = new AtomicReference<>();
        runOnMainSync(() -> target.set(findWeb(activity.findViewById(android.R.id.content))));
        check(target.get() != null, "WebView bulunamadı");
        return target.get();
    }

    private WebView findWeb(View view) {
        if (view instanceof WebView web) return web;
        if (view instanceof ViewGroup group) {
            for (int i = 0; i < group.getChildCount(); i++) {
                WebView found = findWeb(group.getChildAt(i));
                if (found != null) return found;
            }
        }
        return null;
    }

    private String evaluate(WebView web, String script) throws InterruptedException {
        var done = new CountDownLatch(1);
        var value = new AtomicReference<String>();
        runOnMainSync(() -> web.evaluateJavascript(script, result -> {
            value.set(result);
            done.countDown();
        }));
        check(done.await(4, TimeUnit.SECONDS), "WebView yanıt vermedi");
        return value.get();
    }

    private void until(WebView web, String condition) throws InterruptedException {
        for (int i = 0; i < 50; i++) {
            if ("true".equals(evaluate(web, condition))) return;
            SystemClock.sleep(100);
        }
        throw new AssertionError(condition);
    }

    private static StatusBarNotification waitNotification(NotificationManager manager, String key, String title) {
        for (int poll = 0; poll < 40; poll++) {
            for (StatusBarNotification active : manager.getActiveNotifications()) {
                if (key.equals(active.getTag()) && title.contentEquals(
                    active.getNotification().extras.getCharSequence(android.app.Notification.EXTRA_TITLE, ""))) return active;
            }
            SystemClock.sleep(100);
        }
        throw new AssertionError("Beklenen bildirim bulunamadı");
    }

    private static void check(boolean state, String message) {
        if (!state) throw new AssertionError(message);
    }
}
