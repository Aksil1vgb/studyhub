package fr.studyhub.telephone;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.DatabaseUtils;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import java.util.UUID;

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
        super(context, "changements.db", null, 2);
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL("create table change (name text not null, id text not null, value text, number integer not null default 0, "
                + "primary key (name, id))");
        install(db);
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int from, int to) {
        // Version 1 : changements sans numéro, gardés dans leur ordre.
        db.execSQL("alter table change add column number integer not null default 0");
        db.execSQL("update change set number = rowid");
        install(db);
    }

    /** Une seule ligne : le nom de cette installation, tiré au sort, et le numéro du dernier changement. */
    private static void install(SQLiteDatabase db) {
        db.execSQL("create table install (id text not null, last integer not null)");
        db.execSQL("insert into install (id, last) select ?, coalesce(max(number), 0) from change",
                new Object[] {UUID.randomUUID().toString()});
    }

    /**
     * { format, device, last, changes: [{ number, table, key, row }] }, `row` nul pour une ligne supprimée.
     * C'est aussi le fichier que lit l'ordinateur, voir `PhoneFile` dans `backend/`.
     */
    synchronized String all() {
        StringBuilder json = new StringBuilder("{\"format\":1");
        // Une transaction : le dernier numéro et la liste vont ensemble.
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try (Cursor install = db.rawQuery("select id, last from install", null);
                Cursor rows = db.rawQuery("select name, id, value, number from change order by number", null)) {
            install.moveToFirst();
            json.append(",\"device\":").append(JSONObject.quote(install.getString(0)))
                    .append(",\"last\":").append(install.getLong(1)).append(",\"changes\":[");
            while (rows.moveToNext()) {
                json.append(rows.isFirst() ? "" : ",").append("{\"number\":").append(rows.getLong(3))
                        .append(",\"table\":").append(JSONObject.quote(rows.getString(0)))
                        .append(",\"key\":").append(JSONObject.quote(rows.getString(1)))
                        .append(",\"row\":").append(rows.isNull(2) ? "null" : rows.getString(2)).append('}');
            }
        } finally {
            db.endTransaction();
        }
        return json.append("]}").toString();
    }

    /** Numéro du dernier changement. */
    synchronized long last() {
        return DatabaseUtils.longForQuery(getReadableDatabase(), "select last from install", null);
    }

    /** Tous les changements, ou aucun. Un numéro ne sert qu'une fois : l'ordinateur sait ainsi ce qu'il a déjà reçu. */
    synchronized void save(String list) throws JSONException {
        JSONArray changes = new JSONArray(list);
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            long last = DatabaseUtils.longForQuery(db, "select last from install", null);
            for (int i = 0; i < changes.length(); i++) {
                JSONObject change = changes.getJSONObject(i);
                ContentValues values = new ContentValues();
                values.put("name", change.getString("table"));
                values.put("id", change.getString("key"));
                values.put("value", change.isNull("row") ? null : change.getJSONObject("row").toString());
                values.put("number", ++last);
                db.insertWithOnConflict("change", null, values, SQLiteDatabase.CONFLICT_REPLACE);
            }
            db.execSQL("update install set last = ?", new Object[] {last});
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }

    synchronized void forget(String table, String key) {
        getWritableDatabase().delete("change", "name = ? and id = ?", new String[] {table, key});
    }
}
