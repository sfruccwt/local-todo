package local.personaltodo;

import android.content.Context;
import android.content.SharedPreferences;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class TaskStore {
    private static final String FILE = "local-todo";
    private static final String KEY = "state";
    private static final String TRIAL_ENABLED = "inputTrialEnabled";
    private static final String TRIAL_RECORDS = "inputTrialRecords";
    private static final DateTimeFormatter MINUTE = DateTimeFormatter.ofPattern("uuuu-MM-dd'T'HH:mm");

    private TaskStore() {}

    static JSONObject load(Context context) throws JSONException {
        return new JSONObject(preferences(context).getString(KEY, "{\"enabled\":true,\"tasks\":[]}"));
    }

    static void persist(Context context, JSONObject state) {
        if (!preferences(context).edit().putString(KEY, state.toString()).commit()) {
            throw new IllegalStateException("Unable to save tasks");
        }
    }

    private static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences(FILE, Context.MODE_PRIVATE);
    }

    static synchronized JSONObject read(Context context, boolean includeTrialSetting) throws JSONException {
        JSONObject state = load(context);
        JSONArray tasks = state.getJSONArray("tasks");
        JSONArray result = new JSONArray();
        LocalDate today = LocalDate.now();
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject task = tasks.getJSONObject(i);
            LocalDate occurrence = occurrenceFor(task, today);
            JSONArray items = new JSONArray();
            JSONArray storedItems = task.getJSONArray("items");
            for (int j = 0; j < storedItems.length(); j++) {
                JSONObject item = storedItems.getJSONObject(j);
                items.put(new JSONObject().put("label", item.getString("label"))
                        .put("done", marked(item, task, occurrence)));
            }
            result.put(new JSONObject()
                    .put("id", task.getString("id"))
                    .put("raw", task.getString("raw"))
                    .put("title", task.getString("title"))
                    .put("due", nullable(timeFor(task, "due", occurrence)))
                    .put("reminder", nullable(timeFor(task, "reminder", occurrence)))
                    .put("daily", task.getBoolean("daily"))
                    .put("weekly", task.opt("weekly"))
                    .put("note", task.opt("note"))
                    .put("done", marked(task, task, occurrence))
                    .put("occurrence", interval(task) > 0 ? occurrence.toString() : JSONObject.NULL)
                    .put("items", items));
        }
        JSONObject response = new JSONObject().put("enabled", state.getBoolean("enabled")).put("tasks", result);
        if (includeTrialSetting) {
            JSONArray records = state.optJSONArray(TRIAL_RECORDS);
            response.put(TRIAL_ENABLED, state.optBoolean(TRIAL_ENABLED, true));
            response.put("hasInputTrialRecords", records != null && records.length() > 0);
        }
        return response;
    }

    static synchronized JSONObject readInputTrial(Context context) throws JSONException {
        JSONObject state = load(context);
        JSONArray records = state.optJSONArray(TRIAL_RECORDS);
        return new JSONObject().put("enabled", state.optBoolean(TRIAL_ENABLED, true))
                .put("records", records == null ? new JSONArray() : records);
    }

    static synchronized void setInputTrial(Context context, boolean enabled) throws JSONException {
        JSONObject state = load(context);
        state.put(TRIAL_ENABLED, enabled);
        persist(context, state);
    }

    static synchronized void clearInputTrial(Context context) throws JSONException {
        JSONObject state = load(context);
        state.remove(TRIAL_RECORDS);
        persist(context, state);
    }

    static synchronized String add(Context context, String input) throws JSONException {
        JSONObject data = new JSONObject(input);
        JSONObject state = load(context);
        String id = UUID.randomUUID().toString();
        JSONObject task = newTask(id, data);
        JSONArray items = task.getJSONArray("items");
        JSONArray requestedItems = data.getJSONArray("items");
        for (int i = 0; i < requestedItems.length(); i++) {
            String label = requestedItems.getString(i).trim();
            if (label.isEmpty()) throw new IllegalArgumentException("检查项不能为空");
            items.put(new JSONObject().put("label", label));
        }
        state.getJSONArray("tasks").put(task);
        if (state.optBoolean(TRIAL_ENABLED, true)) {
            JSONArray records = state.optJSONArray(TRIAL_RECORDS);
            if (records == null) {
                records = new JSONArray();
                state.put(TRIAL_RECORDS, records);
            }
            records.put(new JSONObject().put("taskId", id).put("raw", data.getString("raw"))
                    .put("recordedAt", OffsetDateTime.now().toString()).put("initial", inputDetails(task)));
        }
        persist(context, state);
        return id;
    }

    static synchronized int importPending(Context context, JSONArray incoming) throws JSONException {
        JSONObject state = load(context);
        JSONArray tasks = state.getJSONArray("tasks");
        Set<String> ids = new HashSet<>();
        for (int i = 0; i < tasks.length(); i++) ids.add(tasks.getJSONObject(i).getString("id"));

        int added = 0;
        for (int i = 0; i < incoming.length(); i++) {
            JSONObject data = incoming.getJSONObject(i);
            if (data.getBoolean("done")) continue;
            String id = requiredText(data, "id");
            if (!ids.add(id)) continue;
            JSONObject task = newTask(id, data);
            LocalDate occurrence = occurrenceFor(task, LocalDate.now());
            JSONArray items = task.getJSONArray("items");
            JSONArray sourceItems = data.getJSONArray("items");
            for (int j = 0; j < sourceItems.length(); j++) {
                JSONObject source = sourceItems.getJSONObject(j);
                JSONObject item = new JSONObject().put("label", requiredText(source, "label"));
                setMarked(item, task, occurrence, source.getBoolean("done"));
                items.put(item);
            }
            tasks.put(task);
            added++;
        }
        if (added > 0) persist(context, state);
        return added;
    }

    private static JSONObject newTask(String id, JSONObject data) throws JSONException {
        JSONObject task = new JSONObject();
        task.put("id", id);
        requiredText(data, "raw");
        task.put("raw", data.getString("raw"));
        task.put("created", LocalDate.now().toString());
        if (!data.isNull("note")) task.put("note", data.getString("note"));
        task.put("items", new JSONArray());
        updateDetails(task, data);
        return task;
    }

    static synchronized void update(Context context, String id, String input) throws JSONException {
        JSONObject data = new JSONObject(input);
        JSONObject state = load(context);
        JSONObject task = find(state, id);
        LocalDate oldOccurrence = occurrenceFor(task, LocalDate.now());
        boolean taskWasDone = marked(task, task, oldOccurrence);
        JSONArray items = task.getJSONArray("items");
        boolean[] done = new boolean[items.length()];
        for (int i = 0; i < items.length(); i++) {
            done[i] = marked(items.getJSONObject(i), task, oldOccurrence);
        }
        updateDetails(task, data);
        LocalDate newOccurrence = occurrenceFor(task, LocalDate.now());
        if (!oldOccurrence.equals(newOccurrence)) {
            taskWasDone = false;
            for (int i = 0; i < done.length; i++) done[i] = false;
        }
        setMarked(task, task, newOccurrence, taskWasDone);
        for (int i = 0; i < items.length(); i++) {
            setMarked(items.getJSONObject(i), task, newOccurrence, done[i]);
        }
        recordInputEdit(state, task);
        persist(context, state);
    }

    static synchronized void editItem(Context context, String id, int index, String label) throws JSONException {
        if (label.trim().isEmpty()) throw new IllegalArgumentException("检查项不能为空");
        JSONObject state = load(context);
        JSONObject task = find(state, id);
        task.getJSONArray("items").getJSONObject(index).put("label", label.trim());
        recordInputEdit(state, task);
        persist(context, state);
    }

    static synchronized boolean setDone(Context context, String id, int index, boolean value) throws JSONException {
        JSONObject state = load(context);
        JSONObject task = find(state, id);
        LocalDate occurrence = occurrenceFor(task, LocalDate.now());
        JSONArray items = task.getJSONArray("items");
        if (index < 0) {
            for (int i = 0; i < items.length(); i++) {
                setMarked(items.getJSONObject(i), task, occurrence, value);
            }
        } else {
            setMarked(items.getJSONObject(index), task, occurrence, value);
            value = true;
            for (int i = 0; i < items.length(); i++) {
                value &= marked(items.getJSONObject(i), task, occurrence);
            }
        }
        setMarked(task, task, occurrence, value);
        persist(context, state);
        return value;
    }

    static synchronized void remove(Context context, String id) throws JSONException {
        JSONObject state = load(context);
        JSONArray tasks = state.getJSONArray("tasks");
        for (int i = 0; i < tasks.length(); i++) {
            if (tasks.getJSONObject(i).getString("id").equals(id)) {
                tasks.remove(i);
                JSONObject record = findInputRecord(state, id);
                if (record != null) record.put("removedAt", OffsetDateTime.now().toString());
                persist(context, state);
                return;
            }
        }
        throw new IllegalArgumentException("这条待办已被移除");
    }

    static synchronized void setEnabled(Context context, boolean enabled) throws JSONException {
        JSONObject state = load(context);
        state.put("enabled", enabled);
        persist(context, state);
    }

    private static JSONObject findInputRecord(JSONObject state, String taskId) throws JSONException {
        JSONArray records = state.optJSONArray(TRIAL_RECORDS);
        if (!state.optBoolean(TRIAL_ENABLED, true) || records == null) return null;
        for (int i = records.length() - 1; i >= 0; i--) {
            JSONObject record = records.getJSONObject(i);
            if (taskId.equals(record.getString("taskId"))) return record;
        }
        return null;
    }

    private static void recordInputEdit(JSONObject state, JSONObject task) throws JSONException {
        JSONObject record = findInputRecord(state, task.getString("id"));
        if (record == null) return;
        JSONObject before = record.optJSONObject("edited");
        if (before == null) before = record.getJSONObject("initial");
        JSONObject after = inputDetails(task);
        if (!before.toString().equals(after.toString())) {
            record.put("edited", after).put("editedAt", OffsetDateTime.now().toString());
        }
    }

    private static JSONObject inputDetails(JSONObject task) throws JSONException {
        JSONArray storedItems = task.getJSONArray("items");
        JSONArray labels = new JSONArray();
        for (int i = 0; i < storedItems.length(); i++) labels.put(storedItems.getJSONObject(i).getString("label"));
        return new JSONObject().put("title", task.getString("title"))
                .put("due", task.get("due")).put("reminder", task.get("reminder"))
                .put("daily", task.getBoolean("daily")).put("weekly", task.opt("weekly"))
                .put("items", labels);
    }

    private static void updateDetails(JSONObject task, JSONObject data) throws JSONException {
        task.put("title", requiredText(data, "title"));
        task.put("due", nullable(readTime(data, "due")));
        task.put("reminder", nullable(readTime(data, "reminder")));
        boolean weekly = data.optBoolean("weekly");
        task.put("daily", !weekly && data.getBoolean("daily"));
        if (weekly) task.put("weekly", true);
        else task.remove("weekly");
    }

    static String time(JSONObject data, String key) {
        return data.isNull(key) ? null : data.optString(key, null);
    }

    private static String readTime(JSONObject data, String key) {
        String value = time(data, key);
        if (value == null) return null;
        if (value.length() == 10) return LocalDate.parse(value).toString();
        return LocalDateTime.parse(value, MINUTE).format(MINUTE);
    }

    private static Object nullable(String value) {
        return value == null ? JSONObject.NULL : value;
    }

    private static String requiredText(JSONObject data, String key) throws JSONException {
        String value = data.getString(key).trim();
        if (value.isEmpty()) throw new IllegalArgumentException("请输入待办内容");
        return value;
    }

    private static JSONObject find(JSONObject state, String id) throws JSONException {
        JSONArray tasks = state.getJSONArray("tasks");
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject task = tasks.getJSONObject(i);
            if (task.getString("id").equals(id)) return task;
        }
        throw new IllegalArgumentException("找不到这条待办");
    }

    static LocalDate dateOf(String when) {
        return LocalDate.parse(when.substring(0, 10));
    }

    static LocalDate firstOccurrence(JSONObject task) {
        String due = time(task, "due");
        String reminder = time(task, "reminder");
        if (due == null && reminder == null) return LocalDate.parse(task.optString("created"));
        if (due == null) return dateOf(reminder);
        if (reminder == null) return dateOf(due);
        LocalDate dueDate = dateOf(due);
        LocalDate reminderDate = dateOf(reminder);
        return dueDate.isBefore(reminderDate) ? dueDate : reminderDate;
    }

    static int interval(JSONObject task) {
        return task.optBoolean("weekly") ? 7 : task.optBoolean("daily") ? 1 : 0;
    }

    static LocalDate occurrenceFor(JSONObject task, LocalDate date) {
        int days = interval(task);
        return days == 0 ? date : Repeat.next(firstOccurrence(task), date, days);
    }

    static String timeFor(JSONObject task, String field, LocalDate occurrence) {
        String when = time(task, field);
        if (when == null || interval(task) == 0) return when;
        long shift = ChronoUnit.DAYS.between(firstOccurrence(task), occurrence);
        return dateOf(when).plusDays(shift) + when.substring(10);
    }

    private static String progressKey(JSONObject task, LocalDate occurrence) {
        return interval(task) > 0 ? occurrence.toString() : "once";
    }

    static boolean marked(JSONObject item, JSONObject task, LocalDate occurrence) {
        return progressKey(task, occurrence).equals(item.optString("doneFor"));
    }

    private static void setMarked(JSONObject item, JSONObject task, LocalDate occurrence, boolean value)
            throws JSONException {
        if (value) item.put("doneFor", progressKey(task, occurrence));
        else item.remove("doneFor");
    }
}
