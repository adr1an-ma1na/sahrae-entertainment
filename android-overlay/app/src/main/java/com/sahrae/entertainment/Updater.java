package com.sahrae.entertainment;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;

import androidx.core.content.FileProvider;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.Signature;
import java.security.cert.CertificateFactory;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Updates from inside the app (owner, 2026-12-12: no more sending APK files and
 * asking people to delete the old one).
 *
 * Every build publishes a short signed note, update.txt, beside two files: the
 * app's pages (a zip of a few MB) and the whole APK. Almost every release only
 * changes the pages, so the app swaps those in by itself and reloads, with no
 * Android prompt. When the native part changed (the "shell" id differs), the
 * APK is downloaded instead and handed to Android's installer, over the top of
 * the installed app, so nobody loses their sign-in.
 *
 * Safety:
 *  - the note is signed with the key the APK itself is signed with, and checked
 *    against this app's own certificate, so nobody else can publish an update;
 *  - both files must match the SHA-256 in the note;
 *  - new pages are on trial until they report that the app is up
 *    (/__update?do=ok). If they never do, the previous ones come back and that
 *    build is not offered again;
 *  - anything that fails leaves the app exactly as it was.
 */
final class Updater {
    private Updater() {}

    private static final String BASE = "https://github.com/adr1an-ma1na/sahrae-entertainment/releases/download/";
    private static final String PREFS = "sahrae.update";
    /** Starts the new pages get to show they work, before the old ones return. */
    private static final int TRIAL_STARTS = 2;
    private static final long TRIAL_MS = 90_000;

    private static volatile String phase = "idle";   // idle | loading | opening | installing | cancelled | error | none
    private static volatile String problem = "";     // network | space | bad | install
    private static volatile int percent = 0;
    private static volatile boolean busy = false;

    // ── What is installed ────────────────────────────────────────────────

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }
    private static File webRoot(Context c) { return new File(c.getFilesDir(), "web"); }
    private static File webDir(Context c, int build) { return new File(webRoot(c), String.valueOf(build)); }
    private static File downloads(Context c) { File d = new File(c.getCacheDir(), "update"); d.mkdirs(); return d; }

    @SuppressWarnings("deprecation")
    private static int apkBuild(Context c) {
        try { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionCode; } catch (Throwable t) { return 0; }
    }

    private static int currentBuild(Context c) {
        return Math.max(apkBuild(c), prefs(c).getInt("web", 0));
    }

    private static JSONObject stamp;
    /** The shell id and channels written into the APK by CI. Null in a local build: no updates there. */
    private static synchronized JSONObject stamp(Context c) {
        if (stamp == null) {
            try (InputStream in = c.getAssets().open("sahrae-build.json")) {
                stamp = new JSONObject(new String(readAll(in), StandardCharsets.UTF_8));
            } catch (Throwable t) { return null; }
        }
        return stamp;
    }

    /**
     * The folder of downloaded pages to open, or null for the ones in the APK.
     * Called once per start, before the page loads.
     */
    static String pagesAtStart(Context c) {
        try {
            SharedPreferences p = prefs(c);
            int web = p.getInt("web", 0);
            if (web == 0) return null;
            // A newer APK carries its own pages.
            if (p.getInt("apk", 0) != apkBuild(c)) { forgetPages(c); return null; }
            if (p.getBoolean("trial", false)) {
                int starts = p.getInt("starts", 0) + 1;
                if (starts > TRIAL_STARTS) { web = rollBack(c); if (web == 0) return null; }
                else p.edit().putInt("starts", starts).commit();
            }
            File dir = webDir(c, web);
            if (!new File(dir, "index.html").isFile()) { forgetPages(c); return null; }
            return dir.getAbsolutePath();
        } catch (Throwable t) { return null; }
    }

    private static void forgetPages(Context c) {
        prefs(c).edit().remove("web").remove("prev").remove("trial").remove("starts").remove("known").commit();
        deleteTree(webRoot(c));
        deleteTree(downloads(c));
    }

    /** The pages on trial never came up: the ones before them return. Gives the build now in use (0 = the APK's). */
    private static int rollBack(Context c) {
        SharedPreferences p = prefs(c);
        int bad = p.getInt("web", 0), prev = p.getInt("prev", 0);
        if (prev != 0 && !new File(webDir(c, prev), "index.html").isFile()) prev = 0;
        p.edit().putInt("web", prev).putInt("bad", Math.max(bad, p.getInt("bad", 0)))
            .remove("prev").remove("trial").remove("starts").remove("known").commit();
        deleteTree(webDir(c, bad));
        return prev;
    }

    // ── The bridge (/__update?do=…), called by src/services/updates.ts ────

    static String bridge(MainActivity a, Uri u) {
        Context c = a.getApplicationContext();
        String what = u.getQueryParameter("do");
        try {
            if ("known".equals(what)) return offer(c, read(c, prefs(c).getString("known", null))).toString();
            if ("check".equals(what)) return offer(c, latest(c)).toString();
            if ("start".equals(what)) start(a);
            else if ("ok".equals(what)) working(c);
        } catch (Throwable ignore) { /* answered with the status below */ }
        return "{\"phase\":\"" + phase + "\",\"percent\":" + percent + ",\"problem\":\"" + problem + "\"}";
    }

    private static JSONObject offer(Context c, JSONObject note) throws Exception {
        JSONObject o = new JSONObject();
        o.put("build", currentBuild(c));
        if (!isNewer(c, note)) return o;
        boolean app = needsApk(c, note);
        o.put("next", note.getInt("build"));
        o.put("kind", app ? "app" : "pages");
        o.put("bytes", note.getLong(app ? "apkBytes" : "webBytes"));
        // Android asks once, the first time Sahrae installs its own update; the page says so beforehand.
        if (app && Build.VERSION.SDK_INT >= 26) o.put("ask", !c.getPackageManager().canRequestPackageInstalls());
        return o;
    }

    private static boolean needsApk(Context c, JSONObject note) {
        JSONObject s = stamp(c);
        return s == null || !note.optString("shell").equals(s.optString("shell"));
    }

    private static boolean isNewer(Context c, JSONObject note) {
        if (note == null) return false;
        int b = note.optInt("build", 0);
        if (b <= currentBuild(c)) return false;
        return needsApk(c, note) || b > prefs(c).getInt("bad", 0);
    }

    /** The pages are up and running: the trial is over and older ones can go. */
    private static void working(Context c) {
        SharedPreferences p = prefs(c);
        if (!p.getBoolean("trial", false)) return;
        p.edit().putBoolean("trial", false).remove("starts").remove("prev").commit();
        int web = p.getInt("web", 0);
        File[] all = webRoot(c).listFiles();
        if (all != null) for (File f : all) if (!f.getName().equals(String.valueOf(web))) deleteTree(f);
        deleteTree(downloads(c));
    }

    /** Back from Android's installer with the same app still running: it was not installed. */
    static void onResume() { if ("installing".equals(phase)) phase = "cancelled"; }

    // ── The note ─────────────────────────────────────────────────────────

    /** The newest note of this app's channels, remembered for the next start. Null when none could be read. */
    private static JSONObject latest(Context c) {
        JSONObject s = stamp(c);
        if (s == null) return null;
        JSONArray channels = s.optJSONArray("channels");
        JSONObject best = null;
        String bestRaw = null;
        for (int i = 0; channels != null && i < channels.length(); i++) {
            try {
                String raw = new String(fetchSmall(BASE + channels.getString(i) + "/update.txt"), StandardCharsets.UTF_8);
                JSONObject n = read(c, raw);
                if (n != null && (best == null || n.getInt("build") > best.getInt("build"))) { best = n; bestRaw = raw; }
            } catch (Throwable ignore) { /* offline, or nothing published there */ }
        }
        if (best != null) prefs(c).edit().putString("known", bestRaw).apply();
        return best;
    }

    /** Two lines: the signature, then the JSON it signs. Null unless it is ours and for this app. */
    private static JSONObject read(Context c, String raw) {
        if (raw == null) return null;
        try {
            int nl = raw.indexOf('\n');
            String json = raw.substring(nl + 1).trim();
            Signature v = Signature.getInstance("SHA256withRSA");
            v.initVerify(ownKey(c));
            v.update(json.getBytes(StandardCharsets.UTF_8));
            if (!v.verify(Base64.decode(raw.substring(0, nl).trim(), Base64.DEFAULT))) return null;
            JSONObject n = new JSONObject(json);
            return c.getPackageName().equals(n.optString("app")) ? n : null;
        } catch (Throwable t) { return null; }
    }

    @SuppressWarnings("deprecation")
    private static PublicKey ownKey(Context c) throws Exception {
        PackageInfo pi = c.getPackageManager().getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNATURES);
        return CertificateFactory.getInstance("X.509")
            .generateCertificate(new ByteArrayInputStream(pi.signatures[0].toByteArray())).getPublicKey();
    }

    // ── Doing it ─────────────────────────────────────────────────────────

    private static synchronized void start(final MainActivity a) {
        if (busy) return;
        busy = true; phase = "loading"; problem = ""; percent = 0;
        final Context c = a.getApplicationContext();
        new Thread(() -> {
            try { run(a, c); }
            catch (Problem e) { problem = e.getMessage(); phase = "error"; }
            catch (Throwable t) { problem = "network"; phase = "error"; }
            finally { busy = false; }
        }, "sahrae-update").start();
    }

    private static final class Problem extends Exception { Problem(String m) { super(m); } }

    private static void run(MainActivity a, Context c) throws Exception {
        JSONObject n = latest(c);
        if (n == null) n = read(c, prefs(c).getString("known", null));
        if (n == null) throw new Problem("network");
        if (!isNewer(c, n)) { phase = "none"; return; }
        final int build = n.getInt("build");
        final boolean app = needsApk(c, n);
        File file = new File(downloads(c), app ? "Sahrae-" + build + ".apk" : "pages-" + build + ".zip");
        File[] old = downloads(c).listFiles();
        if (old != null) for (File f : old) if (!f.getName().startsWith(file.getName())) f.delete();
        String tag = n.getString("tag");
        fetchFile(BASE + tag + "/" + n.getString(app ? "apk" : "web"), file,
            n.getLong(app ? "apkBytes" : "webBytes"), n.getString(app ? "apkSha" : "webSha"));
        percent = 100;

        if (app) {
            Uri uri = FileProvider.getUriForFile(c, c.getPackageName() + ".fileprovider", file);
            Intent i = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            a.runOnUiThread(() -> {
                try { a.startActivity(i); phase = "installing"; }
                catch (Throwable t) { problem = "install"; phase = "error"; }
            });
            return;
        }

        File dir = webDir(c, build), tmp = new File(webRoot(c), build + ".new");
        deleteTree(tmp); deleteTree(dir);
        unzip(file, tmp);
        if (!new File(tmp, "index.html").isFile() || !tmp.renameTo(dir)) { deleteTree(tmp); throw new Problem("bad"); }
        file.delete();
        SharedPreferences p = prefs(c);
        p.edit().putInt("prev", p.getInt("web", 0)).putInt("web", build).putInt("apk", apkBuild(c))
            .putBoolean("trial", true).putInt("starts", 1).remove("known").commit();
        phase = "opening";
        a.runOnUiThread(() -> a.openPages(dir.getAbsolutePath()));
        // Still on trial a minute and a half later, with the app on screen: the old pages return.
        new Handler(Looper.getMainLooper()).postDelayed(() -> {
            phase = "idle";
            if (!MainActivity.onScreen() || prefs(c).getInt("web", 0) != build || !prefs(c).getBoolean("trial", false)) return;
            int back = rollBack(c);
            a.openPages(back == 0 ? null : webDir(c, back).getAbsolutePath());
        }, TRIAL_MS);
    }

    // ── Files and network ────────────────────────────────────────────────

    private static HttpURLConnection open(String url, int readMs) throws IOException {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        h.setConnectTimeout(8000);
        h.setReadTimeout(readMs);
        h.setUseCaches(false);
        h.setRequestProperty("Accept-Encoding", "identity");
        return h;
    }

    private static byte[] fetchSmall(String url) throws IOException {
        HttpURLConnection h = open(url + "?t=" + System.currentTimeMillis() / 60000, 8000);
        try {
            if (h.getResponseCode() != 200) throw new IOException("HTTP " + h.getResponseCode());
            try (InputStream in = h.getInputStream()) { return readAll(in); }
        } finally { h.disconnect(); }
    }

    /** Downloads with a resume after a dropped connection; done only when the bytes match the note. */
    private static void fetchFile(String url, File out, long size, String sha) throws Exception {
        if (out.isFile() && out.length() == size && sha.equals(sha256(out))) return;
        if (out.getParentFile().getUsableSpace() < size * 3) throw new Problem("space");
        File part = new File(out.getPath() + ".part");
        for (int attempt = 0; attempt < 5 && part.length() < size; attempt++) {
            if (attempt > 0) Thread.sleep(1500L * attempt);
            long have = part.length();
            HttpURLConnection h = null;
            try {
                h = open(url, 20000);
                if (have > 0) h.setRequestProperty("Range", "bytes=" + have + "-");
                int code = h.getResponseCode();
                if (code != 200 && code != 206) throw new IOException("HTTP " + code);
                if (code == 200) have = 0;
                try (InputStream in = h.getInputStream(); FileOutputStream o = new FileOutputStream(part, code == 206)) {
                    byte[] b = new byte[1 << 15];
                    for (int r; (r = in.read(b)) > 0; ) {
                        o.write(b, 0, r);
                        have += r;
                        if (have > size) throw new Problem("bad");
                        percent = (int) (have * 99 / Math.max(1, size));
                    }
                }
            } catch (IOException e) {
                if (attempt == 4) { throw new Problem("network"); }
            } finally { if (h != null) h.disconnect(); }
        }
        if (part.length() < size) throw new Problem("network");
        if (!sha.equals(sha256(part))) { part.delete(); throw new Problem("bad"); }
        out.delete();
        if (!part.renameTo(out)) throw new Problem("space");
    }

    private static String sha256(File f) throws Exception {
        MessageDigest d = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(f)) {
            byte[] b = new byte[1 << 15];
            for (int r; (r = in.read(b)) > 0; ) d.update(b, 0, r);
        }
        StringBuilder s = new StringBuilder();
        for (byte x : d.digest()) s.append(String.format("%02x", x));
        return s.toString();
    }

    private static void unzip(File zip, File into) throws Exception {
        String root = into.getCanonicalPath() + File.separator;
        into.mkdirs();
        try (ZipInputStream z = new ZipInputStream(new BufferedInputStream(new FileInputStream(zip)))) {
            byte[] b = new byte[1 << 15];
            for (ZipEntry e; (e = z.getNextEntry()) != null; ) {
                File f = new File(into, e.getName());
                if (!(f.getCanonicalPath() + File.separator).startsWith(root)) throw new Problem("bad");
                if (e.isDirectory()) { f.mkdirs(); continue; }
                f.getParentFile().mkdirs();
                try (FileOutputStream o = new FileOutputStream(f)) {
                    for (int r; (r = z.read(b)) > 0; ) o.write(b, 0, r);
                }
            }
        } catch (IOException e) { deleteTree(into); throw new Problem("space"); }
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        byte[] b = new byte[4096];
        for (int r; (r = in.read(b)) > 0; ) { o.write(b, 0, r); if (o.size() > 65536) throw new IOException("too long"); }
        return o.toByteArray();
    }

    private static void deleteTree(File f) {
        File[] all = f.listFiles();
        if (all != null) for (File x : all) deleteTree(x);
        f.delete();
    }
}
