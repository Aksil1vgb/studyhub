package fr.studyhub.telephone;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Ce qui a changé sur le téléphone, à part des cours copiés : une nouvelle copie n'y touche pas. */
final class Changes extends SQLiteOpenHelper {

    private static Changes instance;

    /** Une seule connexion, même si l'écran est recréé. */
    static synchronized Changes of(Context context) {
        if (instance == null) {
            instance = new Changes(context.getApplicationContext());
        }
        return instance;
    }

    private Changes(Context context) {
        super(context, "changements.db", null, 1);
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL("create table change (name text not null, id text not null, value text, primary key (name, id))");
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int from, int to) {
        // Première version : rien à convertir.
    }

    /** Tableau JSON de { table, key, row }, `row` nul pour une ligne supprimée. */
    synchronized String all() {
        StringBuilder json = new StringBuilder("[");
        try (Cursor rows = getReadableDatabase().rawQuery("select name, id, value from change order by rowid", null)) {
            while (rows.moveToNext()) {
                json.append(json.length() > 1 ? "," : "").append("{\"table\":").append(JSONObject.quote(rows.getString(0)))
                        .append(",\"key\":").append(JSONObject.quote(rows.getString(1)))
                        .append(",\"row\":").append(rows.isNull(2) ? "null" : rows.getString(2)).append('}');
            }
        }
        return json.append(']').toString();
    }

    /** Tous les changements, ou aucun. */
    synchronized void save(String list) throws JSONException {
        JSONArray changes = new JSONArray(list);
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            for (int i = 0; i < changes.length(); i++) {
                JSONObject change = changes.getJSONObject(i);
                ContentValues values = new ContentValues();
                values.put("name", change.getString("table"));
                values.put("id", change.getString("key"));
                values.put("value", change.isNull("row") ? null : change.getJSONObject("row").toString());
                db.insertWithOnConflict("change", null, values, SQLiteDatabase.CONFLICT_REPLACE);
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }

    synchronized void forget(String table, String key) {
        getWritableDatabase().delete("change", "name = ? and id = ?", new String[] {table, key});
    }
}
