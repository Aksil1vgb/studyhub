package fr.studyhub.telephone;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.OpenableColumns;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

import org.json.JSONObject;

/**
 * Affiche l'interface de StudyHub, contenue dans l'application, et lui donne les cours copiés de l'ordinateur.
 * La page n'a jamais accès au réseau. Seul {@link Meeting} l'utilise, sur le partage de connexion du téléphone.
 */
public final class MainActivity extends Activity {

    private static final String TAG = "StudyHub";
    /** Adresse réservée par Google à cet usage : elle n'existe pas sur Internet, et la page est en contexte sécurisé. */
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/";
    private static final int CHOOSE = 1;
    private static final int EXPORT = 2;
    /** Chrome 119, le plus ancien moteur où le lecteur PDF marche, vérifié avec e2e/telephone/parcours.mjs. */
    private static final int OLDEST_ENGINE = 119;

    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    /** L'écran affiché, ou nul. Un import continue même si l'écran est recréé, par exemple en changeant de thème. */
    private static MainActivity shown;
    private static boolean importing;
    /** Arrêts du moteur web depuis la dernière page affichée. */
    private static int crashes;

    private FrameLayout root;
    private WebView web;
    private View fullscreen;
    private WebChromeClient.CustomViewCallback fullscreenEnd;
    /** Gardés si l'écran est recréé : un échange avec l'ordinateur peut durer plus longtemps que lui. */
    private static CourseCopy copy;
    private static Computer computer;
    private Changes changes;
    private volatile Meeting meeting;
    /** Gardé pendant que la personne va activer le partage de connexion dans les réglages du téléphone. */
    private static String typedCode;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        shown = this;
        root = new FrameLayout(this);
        setContentView(root);
        PackageInfo engine = WebView.getCurrentWebViewPackage();
        if (engine == null || major(engine.versionName) < OLDEST_ENGINE) {
            explain(R.string.old_engine);
            return;
        }
        if (crashes > 2) {
            // Recommencer sans fin viderait la batterie.
            crashes = 0;
            explain(R.string.broken_engine);
            return;
        }
        changes = Changes.of(this);
        if (copy == null) {
            copy = new CourseCopy(getFilesDir());
            copy.recover();
            final Changes list = changes;
            computer = new Computer(getFilesDir(), copy, new Computer.Progression() {
                @Override
                public String all() {
                    return list.all();
                }
            });
        }
        // Seulement dans une version d'essai, construite avec DEBUG=1.
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        web = new WebView(this);
        root.addView(web);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        web.setBackgroundColor(getColor(R.color.background));
        web.setWebViewClient(new Pages(new Site(new Assets(), copy)));
        web.setWebChromeClient(new Fullscreen());
        web.addJavascriptInterface(new Bridge(), "StudyHubAndroid");
        if (state == null || web.restoreState(state) == null) {
            web.loadUrl(HOME);
        }
        keepScreenOn(importing);
    }

    private static int major(String version) {
        try {
            return Integer.parseInt(version.substring(0, version.indexOf('.')));
        } catch (RuntimeException e) {
            // Certains fabricants numérotent autrement leur moteur : mieux vaut essayer.
            return OLDEST_ENGINE;
        }
    }

    private void explain(int message) {
        TextView text = new TextView(this);
        text.setText(message);
        text.setTextSize(18);
        int margin = Math.round(24 * getResources().getDisplayMetrics().density);
        text.setPadding(margin, margin, margin, margin);
        root.addView(text);
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        if (web != null) {
            web.saveState(state);
        }
    }

    @Override
    protected void onStart() {
        super.onStart();
        if (web != null) {
            meeting = new Meeting(this, computer, changes, new Meeting.Listener() {
                @Override
                public void changed() {
                    MainActivity.this.send("ordinateur");
                }

                @Override
                public void coursesChanged() {
                    MainActivity.this.send("ordinateur");
                    MainActivity.this.send("cours");
                }
            });
            if (typedCode != null) {
                meeting.ask(typedCode);
            }
            meeting.start();
        }
    }

    @Override
    protected void onStop() {
        super.onStop();
        if (meeting != null) {
            typedCode = meeting.code();
            meeting.end();
            meeting = null;
        }
    }

    /** Prévient la page, depuis n'importe quel fil. L'écran a pu être recréé entre-temps. */
    private static void send(final String event) {
        MAIN.post(new Runnable() {
            @Override
            public void run() {
                if (shown != null && shown.web != null) {
                    shown.web.evaluateJavascript("window.dispatchEvent(new Event('" + event + "'))", null);
                }
            }
        });
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (web != null) {
            web.onPause();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) {
            web.onResume();
        }
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        if (shown == this) {
            shown = null;
        }
        if (web != null) {
            root.removeView(web);
            web.destroy();
            web = null;
        }
    }

    @Override
    public void onBackPressed() {
        if (fullscreen != null) {
            fullscreenEnd.onCustomViewHidden();
        } else if (web != null && web.canGoBack()) {
            web.goBack();
        } else {
            super.onBackPressed();
        }
    }

    // Import d'une sauvegarde

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == CHOOSE && result == RESULT_OK && data != null && data.getData() != null && copy != null && !importing) {
            importing = true;
            keepScreenOn(true);
            new Import(this, copy, data.getData()).start();
        }
        if (request == EXPORT && result == RESULT_OK && data != null && data.getData() != null && changes != null) {
            new Export(this, changes, data.getData()).start();
        }
    }

    private void keepScreenOn(boolean on) {
        if (on) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        } else {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
    }

    /** Prévient la page, voir `onImport` dans `frontend/src/phone/bridge.ts`. */
    private void tell(String percent, String error) {
        if (web != null) {
            String detail = "{percent:" + percent + ",error:" + (error == null ? "null" : JSONObject.quote(error)) + "}";
            web.evaluateJavascript("window.dispatchEvent(new CustomEvent('import',{detail:" + detail + "}))", null);
        }
    }

    /** Prévient la page que la progression est enregistrée, ou de la cause de l'échec. */
    private void tellExport(String error) {
        if (web != null) {
            String detail = "{error:" + (error == null ? "null" : JSONObject.quote(error)) + "}";
            web.evaluateJavascript("window.dispatchEvent(new CustomEvent('export',{detail:" + detail + "}))", null);
        }
    }

    /** Écrit la progression dans le fichier que la personne vient de choisir. */
    private static final class Export extends Thread {
        private final android.content.Context context;
        private final Changes changes;
        private final Uri file;

        Export(android.content.Context context, Changes changes, Uri file) {
            super("export");
            this.context = context.getApplicationContext();
            this.changes = changes;
            this.file = file;
        }

        @Override
        public void run() {
            String error = null;
            try (OutputStream out = context.getContentResolver().openOutputStream(file, "wt")) {
                if (out == null) {
                    throw new IOException("Fichier impossible à écrire");
                }
                out.write(changes.all().getBytes(StandardCharsets.UTF_8));
            } catch (IOException | RuntimeException e) {
                Log.e(TAG, "Export impossible", e);
                error = "Le téléphone n’a pas pu écrire ce fichier. Choisis un autre dossier, puis réessaie.";
            }
            final String problem = error;
            MAIN.post(new Runnable() {
                @Override
                public void run() {
                    if (shown != null) {
                        shown.tellExport(problem);
                    }
                }
            });
        }
    }

    private static final class Import extends Thread {
        private final android.content.Context context;
        private final CourseCopy copy;
        private final Uri archive;

        Import(android.content.Context context, CourseCopy copy, Uri archive) {
            super("import");
            this.context = context.getApplicationContext();
            this.copy = copy;
            this.archive = archive;
        }

        @Override
        public void run() {
            String error = null;
            try (InputStream in = context.getContentResolver().openInputStream(archive)) {
                if (in == null) {
                    throw new IOException("Fichier impossible à ouvrir");
                }
                copy.replace(in, size(), new CourseCopy.Progress() {
                    @Override
                    public void at(final int percent) {
                        MAIN.post(new Runnable() {
                            @Override
                            public void run() {
                                if (shown != null && importing) {
                                    shown.tell(Integer.toString(percent), null);
                                }
                            }
                        });
                    }
                });
            } catch (CourseCopy.Refused e) {
                error = e.getMessage();
            } catch (IOException | RuntimeException e) {
                Log.e(TAG, "Import impossible", e);
                error = "Le téléphone n’a pas pu lire ce fichier. Copie-le dans la mémoire du téléphone, puis réessaie.";
            }
            final String problem = error;
            MAIN.post(new Runnable() {
                @Override
                public void run() {
                    importing = false;
                    if (shown == null) {
                        return;
                    }
                    shown.keepScreenOn(false);
                    if (problem != null) {
                        shown.tell("null", problem);
                    } else if (shown.web != null) {
                        shown.web.loadUrl(HOME);
                    }
                }
            });
        }

        private long size() {
            try (Cursor file = context.getContentResolver().query(archive, new String[] {OpenableColumns.SIZE}, null, null, null)) {
                return file != null && file.moveToFirst() && !file.isNull(0) ? file.getLong(0) : 0;
            } catch (RuntimeException e) {
                return 0;
            }
        }
    }

    // Lien avec la page

    /** Appelé par la page, sur un autre fil que l'écran. Une exception n'arriverait pas clairement à la page : le résultat le dit. */
    private final class Bridge {
        /** Nul si la lecture échoue. Voir {@link Changes#all}. */
        @JavascriptInterface
        public String changes() {
            try {
                return changes.all();
            } catch (RuntimeException e) {
                Log.e(TAG, "Changements illisibles", e);
                return null;
            }
        }

        /** Faux si rien n'a été enregistré. */
        @JavascriptInterface
        public boolean save(String list) {
            try {
                changes.save(list);
                return true;
            } catch (org.json.JSONException | RuntimeException e) {
                Log.e(TAG, "Changements non enregistrés", e);
                return false;
            }
        }

        @JavascriptInterface
        public void forget(String table, String key) {
            try {
                changes.forget(table, key);
            } catch (RuntimeException e) {
                Log.e(TAG, "Changement non oublié", e);
            }
        }

        /** Demande où enregistrer la progression. L'application ne l'envoie nulle part elle-même. */
        @JavascriptInterface
        public void export(final String name) {
            MAIN.post(new Runnable() {
                @Override
                public void run() {
                    Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                            .setType("application/json").putExtra(Intent.EXTRA_TITLE, name);
                    try {
                        startActivityForResult(intent, EXPORT);
                    } catch (ActivityNotFoundException e) {
                        tellExport("Aucune application de ce téléphone ne permet d’enregistrer un fichier.");
                    }
                }
            });
        }

        /** Voir `ComputerState` dans `frontend/src/phone/bridge.ts`. */
        @JavascriptInterface
        public String computer() {
            Meeting now = meeting;
            try {
                int percent = now == null ? -1 : now.percent();
                String error = now == null ? null : now.error();
                String seen = now == null ? null : now.seen();
                return new JSONObject().put("paired", computer.paired()).put("syncedAt", computer.lastSync())
                        .put("sharing", now != null && now.sharing()).put("pairing", now != null && now.pairing())
                        .put("percent", percent < 0 ? JSONObject.NULL : percent)
                        .put("seen", seen == null ? JSONObject.NULL : seen)
                        .put("error", error == null ? JSONObject.NULL : error).toString();
            } catch (org.json.JSONException e) {
                throw new IllegalStateException(e);
            }
        }

        /** Faux si ce n'est pas un code complet. L'association se fait au prochain appel de l'ordinateur. */
        @JavascriptInterface
        public boolean pair(String code) {
            Meeting now = meeting;
            if (now == null || !Computer.isCode(code)) {
                return false;
            }
            now.ask(code);
            return true;
        }

        @JavascriptInterface
        public void cancelPairing() {
            Meeting now = meeting;
            if (now != null) {
                now.cancelCode();
            }
        }

        @JavascriptInterface
        public void sync() {
            Meeting now = meeting;
            if (now != null) {
                now.ask(null);
            }
        }

        @JavascriptInterface
        public void unpair() {
            computer.forget();
        }

        @JavascriptInterface
        public void choose() {
            MAIN.post(new Runnable() {
                @Override
                public void run() {
                    // Certaines applications de fichiers ne reconnaissent pas les ZIP : on laisse tout choisir.
                    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                    try {
                        startActivityForResult(intent, CHOOSE);
                    } catch (ActivityNotFoundException e) {
                        tell("null", "Aucune application de ce téléphone ne permet de choisir un fichier.");
                    }
                }
            });
        }
    }

    private final class Assets implements Site.Assets {
        @Override
        public InputStream open(String path) throws IOException {
            return getAssets().open("site/" + path);
        }
    }

    private final class Pages extends WebViewClient {
        private final Site site;

        Pages(Site site) {
            this.site = site;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            Site.Answer answer = HOST.equals(url.getHost()) && url.getPath() != null ? site.get(url.getPath()) : new Site.Answer("text/plain", null);
            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "no-store");
            headers.put("X-Content-Type-Options", "nosniff");
            headers.put("Content-Security-Policy", Site.POLICY);
            String charset = answer.type.startsWith("text/") ? "utf-8" : null;
            return answer.body == null
                    ? new WebResourceResponse("text/plain", "utf-8", 404, "Introuvable", headers, new java.io.ByteArrayInputStream(new byte[0]))
                    : new WebResourceResponse(answer.type, charset, 200, "OK", headers, answer.body);
        }

        /** Un lien vers Internet s'ouvre dans le navigateur habituel. */
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (HOST.equals(url.getHost())) {
                return false;
            }
            if ("https".equals(url.getScheme()) || "http".equals(url.getScheme())) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE));
                } catch (ActivityNotFoundException e) {
                    Log.w(TAG, "Aucun navigateur");
                }
            }
            return true;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            crashes = 0;
        }

        /** Android a arrêté le moteur web, souvent par manque de mémoire. */
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            root.removeView(view);
            view.destroy();
            web = null;
            crashes++;
            recreate();
            return true;
        }
    }

    /** Diaporama en plein écran. */
    private final class Fullscreen extends WebChromeClient {
        private static final int HIDDEN_BARS = View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
        private int bars;

        @Override
        public void onShowCustomView(View view, CustomViewCallback callback) {
            if (fullscreen != null) {
                callback.onCustomViewHidden();
                return;
            }
            fullscreen = view;
            fullscreenEnd = callback;
            bars = getWindow().getDecorView().getSystemUiVisibility();
            root.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            web.setVisibility(View.GONE);
            getWindow().getDecorView().setSystemUiVisibility(HIDDEN_BARS);
        }

        @Override
        public void onHideCustomView() {
            if (fullscreen == null) {
                return;
            }
            root.removeView(fullscreen);
            fullscreen = null;
            fullscreenEnd = null;
            if (web != null) {
                web.setVisibility(View.VISIBLE);
            }
            getWindow().getDecorView().setSystemUiVisibility(bars);
        }
    }
}
