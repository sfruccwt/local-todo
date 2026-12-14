package local.personaltodo;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import org.json.JSONException;

public final class TaskReadProvider extends ContentProvider {
    @Override public boolean onCreate() { return true; }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] args, String sort) {
        try {
            String json;
            if ("/tasks".equals(uri.getPath())) json = TaskStore.read(getContext(), false).toString();
            else if ("/input-trial".equals(uri.getPath())) json = TaskStore.readInputTrial(getContext()).toString();
            else throw new IllegalArgumentException("Use /tasks or /input-trial");
            MatrixCursor cursor = new MatrixCursor(new String[]{"json"}, 1);
            cursor.addRow(new Object[]{json});
            return cursor;
        } catch (JSONException e) {
            throw new IllegalStateException("Unable to read local todo data", e);
        }
    }

    @Override public String getType(Uri uri) { return "application/json"; }
    @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException("Read only"); }
    @Override public int update(Uri uri, ContentValues values, String selection, String[] args) {
        throw new UnsupportedOperationException("Read only");
    }
    @Override public int delete(Uri uri, String selection, String[] args) {
        throw new UnsupportedOperationException("Read only");
    }
}
