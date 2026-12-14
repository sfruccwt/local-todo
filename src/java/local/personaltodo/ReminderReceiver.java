package local.personaltodo;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.util.Log;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public final class ReminderReceiver extends BroadcastReceiver {
    private static final String CHANNEL = "silent-reminders";
    private static final String ALARM = "local.personaltodo.REMINDER";
    private static final long WINDOW = TimeUnit.MINUTES.toMillis(30);
    private static final int NOTICE = 1;

    @Override
    public void onReceive(Context context, Intent intent) {
        long next = refresh(context);
        if (Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) {
            Log.i("LocalTodoAlarm", "BOOT_COMPLETED next=" + next);
        }
    }

    static boolean canSetExact(Context context) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        return Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms();
    }

    static void cancelTask(Context context, String id) {
        context.getSystemService(NotificationManager.class).cancel(id, NOTICE);
    }

    static long refresh(Context context) {
        synchronized (TaskStore.class) {
            try {
                return schedule(context);
            } catch (JSONException | IllegalStateException e) {
                Log.e("LocalTodoAlarm", "Unable to load reminder schedule", e);
                return 0;
            }
        }
    }

    private static long schedule(Context context) throws JSONException {
        JSONObject state = TaskStore.load(context);
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        NotificationManager notices = context.getSystemService(NotificationManager.class);
        PendingIntent alarm = PendingIntent.getBroadcast(context, 0,
                new Intent(context, ReminderReceiver.class).setAction(ALARM),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        if (!state.getBoolean("enabled") || !notices.areNotificationsEnabled()) {
            alarms.cancel(alarm);
            if (!state.getBoolean("enabled")) notices.cancelAll();
            return 0;
        }
        createChannel(notices);
        long now = System.currentTimeMillis();
        ZoneId zone = ZoneId.systemDefault();
        LocalDate today = Instant.ofEpochMilli(now).atZone(zone).toLocalDate();
        JSONArray tasks = state.getJSONArray("tasks");
        long next = Long.MAX_VALUE;
        boolean posted = false;
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject task = tasks.getJSONObject(i);
            String template = TaskStore.time(task, "reminder");
            if (template == null || template.length() == 10) continue;
            String id = task.getString("id");
            LocalDateTime first = LocalDateTime.parse(template);
            int interval = TaskStore.interval(task);
            LocalDate day = interval == 0 ? first.toLocalDate() : Repeat.next(first.toLocalDate(), today, interval);
            long offset = ChronoUnit.DAYS.between(TaskStore.firstOccurrence(task), first.toLocalDate());
            LocalDateTime slot = day.atTime(first.toLocalTime());
            long due = slot.atZone(zone).toInstant().toEpochMilli();
            long expiry = due + WINDOW;
            if (interval > 0) expiry = Math.min(expiry, day.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli());
            String key = slot.toString();
            boolean done = TaskStore.marked(task, task, day.minusDays(offset));
            boolean sent = key.equals(task.optString("sentFor"));
            if (due <= now && now < expiry && !done && !sent) {
                post(context, notices, id, task.getString("title"), due, expiry - now);
                task.put("sentFor", key);
                posted = true;
                sent = true;
            }
            if (due > now && !done && !sent) {
                next = Math.min(next, due);
            } else if (interval > 0) {
                long following = slot.plusDays(interval).atZone(zone).toInstant().toEpochMilli();
                next = Math.min(next, following);
            }
        }
        if (posted) TaskStore.persist(context, state);
        if (next == Long.MAX_VALUE) {
            alarms.cancel(alarm);
            return 0;
        }
        if (canSetExact(context)) {
            try {
                alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, alarm);
                return next;
            } catch (SecurityException ignored) {
                // Special alarm access can change between the check and the request.
            }
        }
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, alarm);
        return next;
    }

    private static void createChannel(NotificationManager notices) {
        NotificationChannel channel = new NotificationChannel(CHANNEL, "静音待办提醒",
                NotificationManager.IMPORTANCE_DEFAULT);
        channel.setSound(null, null);
        channel.enableVibration(false);
        channel.enableLights(false);
        channel.setShowBadge(false);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        notices.createNotificationChannel(channel);
    }

    private static void post(Context context, NotificationManager notices,
            String id, String title, long due, long remaining) {
        PendingIntent open = PendingIntent.getActivity(context, 1,
                new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification notice = new Notification.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_reminder)
                .setContentTitle(title)
                .setStyle(new Notification.BigTextStyle().bigText(title))
                .setWhen(due)
                .setShowWhen(true)
                .setCategory(Notification.CATEGORY_REMINDER)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setOnlyAlertOnce(true)
                .setAutoCancel(true)
                .setTimeoutAfter(remaining)
                .setContentIntent(open)
                .build();
        notices.notify(id, NOTICE, notice);
    }
}
