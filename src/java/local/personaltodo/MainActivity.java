package local.personaltodo;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.DocumentsContract;
import android.provider.Settings;
import android.util.Log;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import org.json.JSONException;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String HOME = "file:///android_asset/index.html";
    private static final int OPEN_TASKS = 2;
    private WebView view;

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(229, 241, 255));
        getWindow().setNavigationBarColor(Color.WHITE);
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        view = new WebView(this);
        view.getSettings().setJavaScriptEnabled(true);
        view.getSettings().setAllowFileAccess(false);
        view.getSettings().setAllowContentAccess(false);
        view.getSettings().setBlockNetworkLoads(true);
        view.setWebViewClient(new LocalPageClient());
        view.setWebChromeClient(new WebChromeClient());
        view.addJavascriptInterface(new Bridge(), "LocalTodo");
        setContentView(view);
        view.loadUrl(HOME);
    }

    @Override
    public void onBackPressed() {
        view.evaluateJavascript("window.closeReader && window.closeReader()", handled -> {
            if (!"true".equals(handled)) super.onBackPressed();
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        ReminderReceiver.refresh(getApplicationContext());
        reloadTasks();
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != OPEN_TASKS || result != RESULT_OK || data == null || data.getData() == null) return;
        String message;
        try (InputStreamReader reader = new InputStreamReader(
                getContentResolver().openInputStream(data.getData()), StandardCharsets.UTF_8)) {
            StringBuilder json = new StringBuilder();
            char[] buffer = new char[4096];
            int count;
            while ((count = reader.read(buffer)) != -1) json.append(buffer, 0, count);
            int added = TaskStore.importPending(this, new JSONObject(json.toString()).getJSONArray("tasks"));
            ReminderReceiver.refresh(this);
            reloadTasks();
            message = added > 0 ? "已导入 " + added + " 条待办" : "没有可导入的新待办";
        } catch (IOException | JSONException | RuntimeException e) {
            Log.w("LocalTodo", "Import failed: " + e.getClass().getSimpleName());
            message = "导入失败，请选择本地待办 JSON 文件";
        }
        view.evaluateJavascript("showFeedback(" + JSONObject.quote(message) + ")", null);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        ReminderReceiver.refresh(getApplicationContext());
        reloadTasks();
    }

    private void reloadTasks() {
        if (view != null) view.evaluateJavascript("window.refreshTasks && window.refreshTasks()", null);
    }

    private String snapshot() throws JSONException {
        JSONObject data = TaskStore.read(getApplicationContext(), true);
        NotificationManager manager = getSystemService(NotificationManager.class);
        data.put("notificationAccess", manager.areNotificationsEnabled());
        data.put("exactAlarmAccess", ReminderReceiver.canSetExact(this));
        return data.toString();
    }

    private String error(Exception error) {
        Log.w("LocalTodo", "Task operation failed: " + error.getClass().getSimpleName());
        String message = error instanceof IllegalArgumentException ? error.getMessage() : "待办读写失败，请重试";
        return "{\"error\":" + JSONObject.quote(message) + "}";
    }

    private interface Change {
        void apply() throws JSONException;
    }

    private static final class LocalPageClient extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView webView, WebResourceRequest request) {
            return !HOME.equals(request.getUrl().toString());
        }
    }

    public final class Bridge {
        @JavascriptInterface public void openImport() {
            runOnUiThread(() -> startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*")
                    .putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUri(
                            "com.android.externalstorage.documents", "primary:Download")), OPEN_TASKS));
        }

        @JavascriptInterface public String read() {
            try {
                return snapshot();
            } catch (JSONException | RuntimeException e) {
                return error(e);
            }
        }

        @JavascriptInterface public String add(String json) {
            try {
                String id = TaskStore.add(getApplicationContext(), json);
                ReminderReceiver.refresh(getApplicationContext());
                JSONObject result = new JSONObject(snapshot());
                result.put("addedId", id);
                return result.toString();
            } catch (JSONException | RuntimeException e) {
                return error(e);
            }
        }

        @JavascriptInterface public String update(String id, String json) {
            return change(() -> {
                TaskStore.update(getApplicationContext(), id, json);
                ReminderReceiver.cancelTask(getApplicationContext(), id);
            });
        }

        @JavascriptInterface public String editItem(String id, int index, String label) {
            return change(() -> TaskStore.editItem(getApplicationContext(), id, index, label));
        }

        @JavascriptInterface public String setDone(String id, int index, boolean done) {
            return change(() -> {
                if (TaskStore.setDone(getApplicationContext(), id, index, done)) {
                    ReminderReceiver.cancelTask(getApplicationContext(), id);
                }
            });
        }

        @JavascriptInterface public String remove(String id) {
            return change(() -> {
                TaskStore.remove(getApplicationContext(), id);
                ReminderReceiver.cancelTask(getApplicationContext(), id);
            });
        }

        @JavascriptInterface public String setEnabled(boolean enabled) {
            return change(() -> TaskStore.setEnabled(getApplicationContext(), enabled));
        }

        @JavascriptInterface public String setInputTrial(boolean enabled) {
            try {
                TaskStore.setInputTrial(getApplicationContext(), enabled);
                return snapshot();
            } catch (JSONException | RuntimeException e) {
                return error(e);
            }
        }

        @JavascriptInterface public String clearInputTrial() {
            try {
                TaskStore.clearInputTrial(getApplicationContext());
                return snapshot();
            } catch (JSONException | RuntimeException e) {
                return error(e);
            }
        }

        @JavascriptInterface public void openNotificationAccess() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 33 &&
                        checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED &&
                        !getPreferences(MODE_PRIVATE).getBoolean("askedForNotifications", false)) {
                    getPreferences(MODE_PRIVATE).edit().putBoolean("askedForNotifications", true).apply();
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1);
                } else {
                    startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                            .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
                }
            });
        }

        @JavascriptInterface public void openExactAccess() {
            if (Build.VERSION.SDK_INT >= 31) runOnUiThread(() ->
                    startActivity(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                            Uri.parse("package:" + getPackageName()))));
        }

        private String change(Change change) {
            try {
                change.apply();
                ReminderReceiver.refresh(getApplicationContext());
                return snapshot();
            } catch (JSONException | RuntimeException e) {
                return error(e);
            }
        }
    }
}
