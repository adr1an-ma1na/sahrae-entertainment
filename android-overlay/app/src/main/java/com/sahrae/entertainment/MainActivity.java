package com.sahrae.entertainment;

import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.TrafficStats;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Process;
import android.os.Message;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.BridgeWebViewClient;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.zip.GZIPInputStream;

/**
 * Sahrae Entertainment — Android shell with SIX LAYERS of pop-up / ad
 * protection. The streaming-embed servers (vidrock, vidzee, vidlink, etc.)
 * monetise by injecting popunder ads via several different mechanisms;
 * each layer blocks one class of attack.
 *
 *  L1 — Network blocklist: shouldInterceptRequest drops any request to a
 *       known ad / popunder / tracker host. Subresource and top-frame.
 *
 *  L1.5 — DOM-level eradication (THE BIG ONE): shouldInterceptRequest fetches
 *       the embed's *HTML document* itself, strips its Content-Security-Policy
 *       / X-Frame-Options headers, and injects an aggressive anti-popup shim
 *       as the very first thing in <head> — so it runs *inside* the hostile
 *       cross-origin iframe, BEFORE the embed's own ad scripts, and neuters
 *       window.open / anchor-popunder / location tricks at the source. This is
 *       what L4 (below) could never reach, because L4 only runs in the top
 *       frame.
 *
 *  L2 — Top-frame navigation whitelist: shouldOverrideUrlLoading refuses to
 *       navigate the WebView's top frame to anywhere outside our trusted
 *       host set. The most common popup technique is `top.location = ad`;
 *       this blocks it cold no matter which ad host is targeted.
 *
 *  L3 — Popup window refusal: WebChromeClient.onCreateWindow returns false
 *       so JS-initiated `window.open()` never spawns a new window.
 *
 *  L4 — JS shim injection on the top frame: when our React app finishes
 *       loading, we override window.open / location setters so even
 *       in-app callsites can't accidentally trigger a popup.
 *
 *  L5 — WebSettings lockdown: file:// isolation, no multiple windows, no
 *       JS-opened windows, Safe Browsing on.
 */
public class MainActivity extends BridgeActivity {

    /** Hosts the top frame is allowed to navigate to. Everything else is refused. */
    private static final Set<String> TRUSTED_MAIN_FRAME_HOSTS = new HashSet<>(Arrays.asList(
        "localhost",                  // Capacitor's bundled app
        "firebaseapp.com",            // Firebase auth + hosting (matches *.firebaseapp.com)
        "google.com",                 // accounts.google.com, etc. (Google sign-in redirect)
        "googleapis.com",             // Firebase Auth REST endpoints
        "gstatic.com",                // Google CDN
        "googleusercontent.com"       // Sometimes hit by Google services
    ));

    /**
     * The streaming-embed providers we actually use (see PlayerModal SERVERS).
     * A sub-frame (iframe) may navigate freely among these; a *gesture-driven*
     * navigation to anything outside this + the trusted set is treated as an
     * on-click popunder/redirect and refused.
     */
    private static final Set<String> EMBED_HOSTS = new HashSet<>(Arrays.asList(
        // PlayerModal SERVERS (re-audited 16 Oct 2026): a server missing here
        // has its player rewritten (L1.5) and refuses to play.
        "vidlink.pro","vidzee.wtf","vidrock.to","vidsrc.to","2embed.cc","vidsrc.me","smashystream.com",
        // ...and the hosts those servers now redirect or hand off to. VidRock
        // moved from .ru to .to; the others answer from a sister domain.
        "vidrock.ru","vsembed.ru","2embed.skin","vidsrc.sh","anyembed.xyz",
        // Pool servers added 21 Oct 2026 (src/data/servers.json).
        "vidsrc.wtf","viduki.net",
        // VixSrc, added 25 Oct 2026 (src/data/servers.json).
        "vixsrc.to",
        // Added 26 Oct 2026.
        "vidfast.vc","vidfast.pro","vidnest.fun","vidlove.cc","111movies.net",
        // The owner's list of 21 Oct 2026 (src/data/servers.json).
        "autoembed.co","autoembed.me","mappletv.uk","cinemaos.tech","vidcore.to","vidcore.io","vidcore.net","vidsrc.su","vidsrc.io","vidsrc.pm","multiembed.mov","streamingnow.mov","vidjoy.pro",
        // Download source (behind the Download button, not a stream server)
        "vidvault.ru","vidvault.to",
        "youtube-nocookie.com","youtube.com","ytimg.com",   // trailer player
        // Live Sports (Streamed API + its stream embed hosts)
        "streamed.pk","streamed.su","streamed.st",
        "embed.st","embedme.top","embedsports.top","embedstreams.top","rr.buytommy.top"
    ));

    /**
     * Core, always-present blocklist of ad/popunder/tracker hosts. At startup
     * we ALSO fold in a large bundled host list (assets/adhosts.txt, fetched in
     * CI from a maintained ad/malware list) for near-total coverage — see
     * loadBundledBlocklistAsync(). Reads go through the volatile {@link #adHosts}
     * reference so the swap-in is thread-safe.
     */
    private static final Set<String> CORE_AD_HOSTS = new HashSet<>(Arrays.asList(
        // Popunder / aggressive redirect networks
        "popads.net","popcash.net","popunder.net","propellerads.com","propellerads.net","propu.sh",
        "adsterra.com","adsterra.net","ad-maven.com","admaven.com","trafficjunky.net","trafficjunky.com",
        "exoclick.com","exosrv.com","ero-advertising.com","yllix.com",
        "hilltopads.com","clickadu.com","oclasrv.com","onclkds.com","onclickads.net",
        "onclickperformance.com","trafficstars.com","trafficfactory.biz",
        "runative.com","ranatv.com","juicyads.com","go2cloud.org","go2affise.com",
        "admixer.net","clksite.com","oktrkme.com","historyoftrust.com","adcash.com",
        "airpush.com","popmyads.com","popunderjs.com","popmonster.net","validclick.com",
        "voluumtrk.com","voluumtrk2.com","voluumtrk3.com","evadav.com","vrtzads.com",
        "highperformancecpm.com","highperformanceformat.com","smartclickexpress.com",
        "a-ads.com","ad-delivery.net","adskeeper.com","adskeeper.co.uk","push.house",
        "mgcash.com","clickaine.com","clickwinkals.com","luckyforbet.com","bestadbid.com",
        "adservetx.media","servedby-buysellads.com","poptm.com","popunder.io",
        // Major ad networks
        "doubleclick.net","googlesyndication.com","googleadservices.com",
        "googletagmanager.com","googletagservices.com","amazon-adsystem.com",
        "adnxs.com","rubiconproject.com","openx.net","pubmatic.com","bidswitch.net",
        // Trackers / analytics
        "google-analytics.com","scorecardresearch.com","quantserve.com","criteo.com",
        "chartbeat.com","newrelic.com","mc.yandex.ru","histats.com",
        // Content-recommendation chum
        "outbrain.com","taboola.com","mgid.com","revcontent.com","zergnet.com","nativeads.com",
        // Adult popunder redirect targets piracy embeds commonly use
        "chaturbate.com","livejasmin.com","bongacams.com","stripchat.com","camsoda.com"
    ));

    /** Live blocklist used for lookups. Starts as the core set, swapped for the
     *  full (core + bundled) set once the asset loads. Volatile = safe to swap. */
    private static volatile Set<String> adHosts = CORE_AD_HOSTS;

    /**
     * Match a host against the blocklist using a progressive suffix walk:
     * for "a.b.tracker.com" we test "a.b.tracker.com", "b.tracker.com",
     * "tracker.com", "com" — at most a handful of O(1) HashSet lookups,
     * so a 150k-entry blocklist stays fast (no linear scan).
     */
    private static boolean isAdHost(String host) {
        if (host == null) return false;
        String h = host.toLowerCase();
        return hostInSet(h, adHosts);
    }

    /** EasyList's own domain rules ("||ads.example^"), loaded only on phones with room for them. */
    private static boolean isEasyListHost(String host) {
        if (host == null) return false;
        Set<String> easy = easyListHosts;
        return !easy.isEmpty() && hostInSet(host.toLowerCase(), easy);
    }

    private static boolean hostInSet(String h, Set<String> set) {
        int idx = 0;
        while (idx >= 0 && idx < h.length()) {
            if (set.contains(idx == 0 ? h : h.substring(idx))) return true;
            int dot = h.indexOf('.', idx);
            idx = (dot < 0) ? -1 : dot + 1;
        }
        return false;
    }

    /**
     * Load the bundled host list (assets/adhosts.txt) off the UI thread, fold it
     * into a fresh set together with the core hosts, then atomically swap it in.
     * Each line is a bare domain (lines starting with '#' or blank are skipped).
     */
    private void loadBundledBlocklistAsync() {
        new Thread(() -> {
            try {
                Set<String> full = new HashSet<>(CORE_AD_HOSTS);
                java.io.InputStream is = getAssets().open("adhosts.txt");
                java.io.BufferedReader br = new java.io.BufferedReader(
                    new java.io.InputStreamReader(is, StandardCharsets.UTF_8), 1 << 16);
                String line;
                while ((line = br.readLine()) != null) {
                    line = line.trim();
                    if (line.isEmpty() || line.charAt(0) == '#') continue;
                    full.add(line.toLowerCase());
                }
                br.close();
                adHosts = full; // atomic swap — readers see core or full, never a torn set
            } catch (Exception ignore) {
                // No bundled list (e.g. local build) — core set stays in effect.
            }
        }, "adhosts-loader").start();
    }

    /** EasyList's plain "||domain^" rules, kept apart from adHosts so neither loader overwrites the other. */
    private static volatile Set<String> easyListHosts = new HashSet<>();

    /**
     * The EasyList rule engine (see AdFilter), parsed on a background thread once
     * the first screen has been drawn, so it never competes with start-up.
     * Tens of thousands of rules are tens of megabytes of heap while parsing, so a
     * phone under ~4.5 GB, or with a small per-app heap, keeps the hostname list
     * alone: the popup, navigation and dialog guards still apply in full.
     */
    private void loadEasyListAsync() {
        int memClass = 0;
        boolean lowRam = true;
        try {
            android.app.ActivityManager am = (android.app.ActivityManager) getSystemService(ACTIVITY_SERVICE);
            memClass = am.getMemoryClass();
            lowRam = am.isLowRamDevice();
        } catch (Throwable ignore) {}
        if (lowRam || isSmallMemoryDevice() || memClass < 256) return;

        new Thread(() -> {
            try {
                AdFilter f = new AdFilter();
                f.loadFromAsset(getApplicationContext(), "easylist.txt");
                if (f.size() > 0 || !f.domainRules().isEmpty()) {
                    easyListHosts = new HashSet<>(f.domainRules());
                    adFilter = f;
                }
            } catch (Throwable ignore) {
                // Rule engine unavailable (or out of memory) — hostname blocking continues alone.
            }
        }, "easylist-loader").start();
    }

    private static boolean isTrustedMainFrameHost(String host) {
        if (host == null) return false;
        String h = host.toLowerCase();
        if (TRUSTED_MAIN_FRAME_HOSTS.contains(h)) return true;
        for (String t : TRUSTED_MAIN_FRAME_HOSTS) {
            if (h.endsWith("." + t)) return true;
        }
        return false;
    }

    private static boolean isEmbedHost(String host) {
        if (host == null) return false;
        String h = host.toLowerCase();
        if (EMBED_HOSTS.contains(h) || EXTRA_EMBED_HOSTS.contains(h)) return true;
        for (String e : EMBED_HOSTS) {
            if (h.endsWith("." + e)) return true;
        }
        for (String e : EXTRA_EMBED_HOSTS) {
            if (h.endsWith("." + e)) return true;
        }
        return false;
    }

    /**
     * Server hosts the page reported from the live server pool (/__embedhosts),
     * so a server added to the pool after this APK was built plays like the
     * built-in ones instead of being treated as a stranger. Only our own page
     * can call the bridge, only plain host names are accepted, and the list is
     * capped, so it cannot be used to whitelist arbitrary sites in bulk.
     */
    private static final Set<String> EXTRA_EMBED_HOSTS = ConcurrentHashMap.newKeySet();
    private static final int EXTRA_EMBED_HOSTS_MAX = 64;
    private static final java.util.regex.Pattern HOST_NAME =
        java.util.regex.Pattern.compile("^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$");

    private static int addEmbedHosts(String csv) {
        if (csv == null) return 0;
        int added = 0;
        for (String raw : csv.split(",")) {
            String h = raw.trim().toLowerCase();
            if (h.isEmpty() || h.length() > 100 || !HOST_NAME.matcher(h).matches()) continue;
            if (EXTRA_EMBED_HOSTS.size() >= EXTRA_EMBED_HOSTS_MAX) break;
            if (EXTRA_EMBED_HOSTS.add(h)) added++;
        }
        return added;
    }

    /** Safely extract the host from a URL string (null on any parse failure). */
    private static String uriHost(String url) {
        if (url == null) return null;
        try {
            return Uri.parse(url).getHost();
        } catch (Exception e) {
            return null;
        }
    }

    /** Our own Capacitor app shell — never intercept/rewrite it. */
    private static boolean isLocalAppHost(String host) {
        if (host == null) return false;
        String h = host.toLowerCase();
        return h.equals("localhost") || h.endsWith(".localhost");
    }

    /** Does an EasyList {@code @@} exception protect this request? */
    private static boolean isExceptedByRule(WebResourceRequest request, String host) {
        AdFilter f = adFilter;
        if (f == null || !f.isReady() || host == null) return false;
        try {
            Uri uri = request.getUrl();
            String docHost = null;
            Map<String, String> h = request.getRequestHeaders();
            if (h != null) {
                String ref = h.get("Referer");
                if (ref == null) ref = h.get("referer");
                if (ref != null) docHost = uriHost(ref);
            }
            return f.isExcepted(uri.toString(), host.toLowerCase(),
                                docHost, AdFilter.typeOf(request, uri));
        } catch (Throwable t) {
            return false;
        }
    }

    /**
     * EasyList rule engine. Volatile so the background loader can publish it
     * atomically; null until (and unless) a list is successfully parsed.
     */
    private static volatile AdFilter adFilter = null;

    /**
     * Rule-based ad check, layered on top of the hostname blocklist.
     *
     * Guarded hard against breaking playback, because an over-blocking rule is
     * indistinguishable from a dead player:
     *   • our own app origin is never filtered;
     *   • main-frame and sub-frame DOCUMENTS are never blocked, so an embed can
     *     always load — popups are stopped by onCreateWindow and the navigation
     *     guards, not by refusing the page;
     *   • MEDIA (the actual video segments and playlists) is never blocked.
     */
    private static boolean isAdByRule(WebResourceRequest request, String host) {
        AdFilter f = adFilter;
        if (f == null || !f.isReady() || host == null) return false;
        try {
            Uri uri = request.getUrl();
            if (isLocalAppHost(host)) return false;

            int type = AdFilter.typeOf(request, uri);
            if (type == AdFilter.TYPE_DOCUMENT || type == AdFilter.TYPE_SUBDOCUMENT) return false;
            if (type == AdFilter.TYPE_MEDIA) return false;

            String docHost = null;
            Map<String, String> h = request.getRequestHeaders();
            if (h != null) {
                String ref = h.get("Referer");
                if (ref == null) ref = h.get("referer");
                if (ref != null) docHost = uriHost(ref);
            }
            return f.shouldBlock(uri.toString(), host.toLowerCase(), docHost, type);
        } catch (Throwable t) {
            return false; // never let the filter itself break a request
        }
    }

    /**
     * A stream player's own traffic: what a known player site (EMBED_HOSTS, and
     * the feed and server sites the page reports) fetches from its own site,
     * or anything shaped like a piece of video. It passes the EasyList rules,
     * as it does on the website; ad and tracker networks are still stopped by
     * the hostname list (L1), and pop-ups by onCreateWindow. Those rules were
     * judging every few seconds of a live match: StreamFree names its video
     * pieces "1179.js", read here as scripts, and a match that played on the
     * website stuttered on the TV (owner, 2026-11-02).
     */
    private static boolean isPlayerTraffic(String initiator, String host, Uri url) {
        if (initiator == null || host == null || !isEmbedHost(initiator)) return false;
        if (siteOf(host).equals(siteOf(initiator))) return true;
        String p = url != null ? url.getPath() : null;
        if (p == null) return false;
        String lp = p.toLowerCase();
        // Not an advert dressed as a piece of video.
        if (lp.contains("/ad/") || lp.contains("/ads/") || lp.contains("banner")) return false;
        return MEDIA_PIECE.matcher(lp).matches();
    }

    /** "a.b.example.com" → "example.com": near enough to tell a site's own servers. */
    private static String siteOf(String h) {
        String[] p = h.toLowerCase().split("[.]");
        int n = p.length;
        return n >= 2 ? p[n - 2] + "." + p[n - 1] : h.toLowerCase();
    }

    /** A numbered piece of a stream, under any disguise ("seg-12.ts", "1179.js", "4.png"). */
    private static final java.util.regex.Pattern MEDIA_PIECE = java.util.regex.Pattern.compile(
        ".*/[^/]*[0-9][^/]*[.](ts|m4s|mp4|aac|m3u8|key|js|png|jpe?g|gif|webp|css|html?|txt)$");

    /** Host of the document that made this request (Referer, else Origin), or null. */
    private static String initiatorHost(WebResourceRequest request) {
        Map<String, String> h = request.getRequestHeaders();
        if (h == null) return null;
        String src = h.get("Referer");
        if (src == null) src = h.get("referer");
        if (src == null) src = h.get("Origin");
        if (src == null) src = h.get("origin");
        return src != null ? uriHost(src) : null;
    }


    /**
     * Hosts /__openext is allowed to hand to the external browser. Deliberately
     * tiny: only the download portal the Download button uses. Anything else is
     * refused, so the endpoint cannot be turned back into an arbitrary-URL popup.
     */
    private static final Set<String> DOWNLOAD_HOSTS = new HashSet<>(Arrays.asList(
        "vidvault.ru",
        // Our own sites, e.g. Sahrae Predictor from the Matchday screen.
        "adr1an-ma1na.github.io",
        // Bestseller audiobooks (2026-11-17): the library (Libby / OverDrive) and
        // the stores that sell them. Sahrae cannot stream them; these open the
        // book there, in the browser or the store's own app.
        "overdrive.com",
        "libbyapp.com",
        "audible.com",
        "play.google.com",
        "open.spotify.com",
        // Sharing "Your month in Sauti" to WhatsApp (2026-12-05): wa.me hands the text to the WhatsApp app.
        "wa.me"
    ));

    private static boolean isAllowedDownloadHost(String host) {
        if (host == null) return false;
        String h = host.toLowerCase();
        if (DOWNLOAD_HOSTS.contains(h)) return true;
        for (String d : DOWNLOAD_HOSTS) if (h.endsWith("." + d)) return true;
        return false;
    }

    /**
     * Open an allow-listed download page in the external browser, where the
     * provider's real file download completes. Any non-allow-listed or malformed
     * URL is dropped — this is the strict-allow-list gate the earlier, removed
     * /__openext lacked.
     */
    private void openDownloadUrl(String url) {
        if (url == null) return;
        final String u = url.trim();
        if (!(u.startsWith("http://") || u.startsWith("https://"))) return;
        if (!isAllowedDownloadHost(uriHost(u))) return;
        runOnUiThread(() -> {
            try {
                android.content.Intent i = new android.content.Intent(
                    android.content.Intent.ACTION_VIEW, android.net.Uri.parse(u));
                i.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
            } catch (Throwable ignore) {}
        });
    }

    /**
     * L0 — FIRST-PARTY GATE on the private {@code /__*} bridge.
     *
     * {@link WebView#shouldInterceptRequest} fires for EVERY frame, including the
     * hostile third-party streaming embeds we deliberately load. Without this
     * check any ad script inside vidsrc/multiembed/etc. could simply
     * {@code fetch("https://localhost/__ddfetch?u=…")} and use the device as an
     * open proxy on the user's home network (SSRF from a residential IP), read
     * their download list, or trigger side effects — the bridge was reachable by
     * anything that could reach the URL.
     *
     * Our own code always calls the bridge from the top document at
     * {@code https://localhost}. A same-origin GET sends either no Origin header
     * or {@code Origin: https://localhost}; a call from an embed always carries
     * that embed's origin. Referer is checked the same way as a second signal.
     * So: allow only requests that prove they came from our own origin.
     */
    private static boolean isFirstPartyBridgeCall(WebResourceRequest request) {
        Map<String, String> h = request.getRequestHeaders();
        if (h == null) return true; // no headers to inspect — same-origin navigation
        String origin = h.get("Origin");
        if (origin == null) origin = h.get("origin");
        if (origin != null && !origin.isEmpty() && !"null".equalsIgnoreCase(origin)) {
            String o = origin.trim().toLowerCase();
            if (!o.equals("https://localhost") && !o.equals("http://localhost")) return false;
        }
        String referer = h.get("Referer");
        if (referer == null) referer = h.get("referer");
        if (referer != null && !referer.isEmpty()) {
            String host = uriHost(referer);
            if (!isLocalAppHost(host)) return false;
        }
        return true;
    }

    /** 403 for a {@code /__*} bridge call that did not come from our own origin. */
    private static WebResourceResponse bridgeForbidden() {
        Map<String, String> h = new HashMap<>();
        h.put("Access-Control-Allow-Origin", "https://localhost");
        h.put("Cache-Control", "no-store");
        return new WebResourceResponse("application/json", "utf-8", 403, "Forbidden", h,
            new ByteArrayInputStream("{\"error\":\"forbidden\"}".getBytes(StandardCharsets.UTF_8)));
    }

    /**
     * The aggressive shim injected INTO the embed iframes (L1.5). Runs before
     * the embed's own scripts, in the embed's own origin, so it can actually
     * stop the popunders at their source.
     */
    private static final String EMBED_SHIM =
        "<script>(function(){try{" +
          "var noop=function(){return null;};" +
          // 1) Kill window.open at every touchpoint (instance + prototype).
          "try{Object.defineProperty(window,'open',{value:noop,writable:false,configurable:false});}catch(e){try{window.open=noop;}catch(_){ }}" +
          "try{Object.defineProperty(Window.prototype,'open',{value:noop,writable:false,configurable:false});}catch(e){}" +
          // 2) Kill the 'create an <a target=_blank> and .click() it' popunder.
          //    Swallow programmatic clicks on blank/parent/top anchors and on
          //    anchors not attached to the document (classic popunder pattern).
          "try{var _click=HTMLElement.prototype.click;HTMLElement.prototype.click=function(){try{if(this&&this.tagName==='A'){var t=((this.target||'')+'').toLowerCase();var inDoc=document.documentElement&&document.documentElement.contains(this);if(t==='_blank'||t==='_top'||t==='_parent'||!inDoc){return;}}}catch(_){ }return _click.apply(this,arguments);};}catch(e){}" +
          // 3) On real user clicks, force any _blank/_top/_parent anchor to _self
          //    so it can't break out of the frame.
          "document.addEventListener('click',function(e){try{var n=e.target;while(n&&n!==document){if(n.tagName==='A'){var t=((n.target||'')+'').toLowerCase();if(t==='_blank'||t==='_top'||t==='_parent'){n.target='_self';}}n=n.parentNode;}}catch(_){ }},true);" +
          // 4) Defeat beforeunload/unload/pagehide redirect traps. We leave the
          //    frame's OWN location alone so the actual video can still load.
          "['beforeunload','unload','pagehide'].forEach(function(ev){try{window.addEventListener(ev,function(e){try{e.preventDefault();e.stopImmediatePropagation();}catch(_){ }return undefined;},true);}catch(_){ }});" +
        "}catch(err){}})();</script>";

    /** JS that runs on every page-load in the top frame. Neuters popup APIs. */
    private static final String ANTI_POPUP_SHIM =
        "(function(){try{" +
          // Disable window.open at multiple touchpoints — some scripts cache the original.
          "var noop=function(){return null;};" +
          "try{Object.defineProperty(window,'open',{value:noop,writable:false,configurable:false});}catch(e){window.open=noop;}" +
          "try{Object.defineProperty(Window.prototype,'open',{value:noop,writable:false,configurable:false});}catch(e){}" +
          // Neuter beforeunload/unload-based redirect tricks.
          "['beforeunload','unload','pagehide'].forEach(function(ev){" +
            "window.addEventListener(ev,function(e){try{e.preventDefault();e.stopImmediatePropagation();}catch(_){ } return false;},true);" +
          "});" +
          // Rewrite any <a target=_blank> to target=_self at click time so they go through
          // Capacitor's normal nav path (which our WebViewClient then arbitrates).
          "document.addEventListener('click',function(e){" +
            "var n=e.target;while(n&&n!==document){if(n.tagName==='A'&&(n.target==='_blank'||n.target==='_top')){n.target='_self';}n=n.parentNode;}" +
          "},true);" +
        "}catch(err){}})();";

    private static WebResourceResponse blockedResponse() {
        return new WebResourceResponse(
            "text/plain", "utf-8",
            new ByteArrayInputStream(new byte[0])
        );
    }

    private static int indexOfIgnoreCase(String haystack, String needle, int from) {
        if (haystack == null) return -1;
        String h = haystack.toLowerCase();
        return h.indexOf(needle.toLowerCase(), Math.max(0, from));
    }

    private static Charset charsetFromContentType(String contentType) {
        if (contentType != null) {
            String ct = contentType.toLowerCase();
            int i = ct.indexOf("charset=");
            if (i >= 0) {
                String cs = contentType.substring(i + 8).trim();
                int sc = cs.indexOf(';');
                if (sc >= 0) cs = cs.substring(0, sc).trim();
                cs = cs.replace("\"", "").replace("'", "").trim();
                try {
                    if (cs.length() > 0 && Charset.isSupported(cs)) return Charset.forName(cs);
                } catch (Exception ignore) {}
            }
        }
        return StandardCharsets.UTF_8;
    }

    private static byte[] readAll(InputStream in) throws Exception {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) != -1) bos.write(buf, 0, n);
        return bos.toByteArray();
    }

    /**
     * The name Sahrae gives to every site: this device's own, as ordinary Chrome on it would
     * say it. The web view's markers ("; wv", "Version/4.0") are left out, as some sports
     * players refuse them. It used to be a made-up one (Pixel 7, Chrome 127) on every
     * device: YouTube saw it did not fit and cut songs off after about 45 seconds (6 plays
     * of 12; with this one 0 of 9, 2026-12-29). That one stays only for a device that
     * cannot say its own.
     */
    private static volatile String sAgent =
        "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Mobile Safari/537.36";

    /**
     * Same-origin HLS proxy. The premium live-sports streams (DaddyLive via
     * world-proxifier) are CORS-locked and sometimes referer-gated, and the
     * WebView/JS can't set a Referer header. So we fetch the playlist/segment
     * here (native, from the device's own IP), rewrite every child URL back
     * through this same proxy, and re-serve it from https://localhost so hls.js
     * can play it as if it were same-origin.
     *
     * URL form: https://localhost/__hlsproxy?u={encoded target}&r={encoded referer?}
     */
    private static WebResourceResponse hlsProxy(Uri uri) {
        HttpURLConnection conn = null;
        boolean streaming = false;
        try {
            String target = uri.getQueryParameter("u");
            if (target == null || target.isEmpty()) return null;
            String ref = uri.getQueryParameter("r");

            conn = (HttpURLConnection) new URL(target).openConnection();
            conn.setInstanceFollowRedirects(true);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(20000);
            conn.setRequestProperty("User-Agent", sAgent);
            conn.setRequestProperty("Accept", "*/*");
            conn.setRequestProperty("Accept-Encoding", "identity");
            if (ref != null && !ref.isEmpty()) {
                conn.setRequestProperty("Referer", ref);
                String origin = originOf(ref);
                if (origin != null) conn.setRequestProperty("Origin", origin);
            }

            int code = conn.getResponseCode();
            if (code < 200 || code >= 400) return null;

            String contentType = conn.getContentType();
            String finalUrl = conn.getURL().toString();
            // Peek at the start: some playlists come without .m3u8 or a playlist type (VixSrc's /playlist/).
            java.io.BufferedInputStream in = new java.io.BufferedInputStream(conn.getInputStream(), 65536);
            in.mark(16);
            byte[] head = new byte[7];
            int got = 0;
            while (got < 7) { int n = in.read(head, got, 7 - got); if (n < 0) break; got += n; }
            in.reset();

            boolean isPlaylist =
                (contentType != null && contentType.toLowerCase().contains("mpegurl"))
                || finalUrl.toLowerCase().contains(".m3u8")
                || (got == 7 && new String(head, 0, 7, StandardCharsets.UTF_8).startsWith("#EXTM3U"));

            Map<String, String> headers = new HashMap<>();
            headers.put("Access-Control-Allow-Origin", "*");
            headers.put("Cache-Control", "no-cache");

            if (isPlaylist) {
                byte[] body = readAll(in);
                in.close();
                String rewritten = rewriteM3u8(new String(body, StandardCharsets.UTF_8), finalUrl, ref);
                return new WebResourceResponse(
                    "application/vnd.apple.mpegurl", "utf-8", 200, "OK", headers,
                    new ByteArrayInputStream(rewritten.getBytes(StandardCharsets.UTF_8)));
            }
            // A video segment is handed over as it arrives, not after all of it has.
            // Reading each segment in full first (several MB at 1080p) held every one
            // back until its last byte, and a TV's player waited on that each time.
            // Closing the stream, not disconnecting, lets the connection be reused
            // for the next segment from the same server.
            String mime = (contentType != null) ? contentType.split(";")[0].trim() : "application/octet-stream";
            String len = conn.getHeaderField("Content-Length");
            if (len != null) headers.put("Content-Length", len);
            streaming = true;
            return new WebResourceResponse(mime, null, 200, "OK", headers, in);
        } catch (Exception e) {
            return null;
        } finally {
            if (conn != null && !streaming) try { conn.disconnect(); } catch (Exception ignore) {}
        }
    }

    private static String rewriteM3u8(String text, String baseUrl, String ref) {
        StringBuilder sb = new StringBuilder(text.length() + 256);
        for (String line : text.split("\n", -1)) {
            String t = line.trim();
            if (t.isEmpty()) { sb.append(line).append('\n'); continue; }
            if (t.charAt(0) == '#') {
                sb.append(rewriteUriAttr(line, baseUrl, ref)).append('\n');
            } else {
                sb.append(proxyUrl(resolveUrl(baseUrl, t), ref)).append('\n');
            }
        }
        return sb.toString();
    }

    /** Rewrite a URI="..." attribute (EXT-X-KEY / EXT-X-MEDIA / EXT-X-MAP). */
    private static String rewriteUriAttr(String line, String baseUrl, String ref) {
        int i = line.indexOf("URI=\"");
        if (i < 0) return line;
        int start = i + 5;
        int end = line.indexOf('"', start);
        if (end < 0) return line;
        String inner = line.substring(start, end);
        return line.substring(0, start) + proxyUrl(resolveUrl(baseUrl, inner), ref) + line.substring(end);
    }

    private static String resolveUrl(String baseUrl, String rel) {
        try {
            return new URL(new URL(baseUrl), rel).toString();
        } catch (Exception e) {
            return rel;
        }
    }

    private static String proxyUrl(String abs, String ref) {
        try {
            String u = URLEncoder.encode(abs, "UTF-8").replace("+", "%20");
            String r = (ref != null && !ref.isEmpty())
                ? "&r=" + URLEncoder.encode(ref, "UTF-8").replace("+", "%20") : "";
            return "https://localhost/__hlsproxy?u=" + u + r;
        } catch (Exception e) {
            return abs;
        }
    }

    private static String originOf(String url) {
        try {
            URL u = new URL(url);
            return u.getProtocol() + "://" + u.getHost() + (u.getPort() > 0 ? ":" + u.getPort() : "");
        } catch (Exception e) {
            return null;
        }
    }

    // ─────────────────────────────────────────────────────────────
    //  On-device embed resolver (THE fix for IP-locked sports streams).
    //
    //  streamed.su/embed.st hands out .m3u8 tokens that are LOCKED to the IP
    //  that resolved them — so a stream resolved in CI 403s on the user's phone.
    //  The embed's playlist URL is computed by a 510 KB obfuscated JWPlayer
    //  bundle, so we can't replicate it natively. Instead — exactly like Cricfy —
    //  we spin up a throwaway WebView HERE on the device, load the embed as a
    //  TOP-LEVEL page (no anti-framing), let its JS run, and capture the .m3u8 it
    //  requests. Because the device's own IP did the handshake, the token is
    //  valid for this device, and the HLS proxy can then play it.
    //
    //  URL form: https://localhost/__embed2m3u8?u={encoded embed url}
    //  Returns:  {"m3u8":"<url>"}  (or {"m3u8":null} on failure → app falls back)
    // ─────────────────────────────────────────────────────────────
    private static final Map<String, String> EMBED_CACHE = new ConcurrentHashMap<>();
    private static final Map<String, Long> EMBED_EXPIRY = new ConcurrentHashMap<>();

    /** Kick playback in the throwaway WebView so the player requests its stream. */
    private static final String PLAY_KICK =
        "(function(){try{document.querySelectorAll('video').forEach(function(v){try{v.muted=true;var p=v.play();if(p&&p.catch)p.catch(function(){});}catch(e){}});" +
        "var b=document.querySelector('.vjs-big-play-button,.play-button,[class*=\"play\"],button');" +
        "try{(b||document.getElementById('player')||document.body).click();}catch(e){}}catch(e){}})();";

    /** True for HLS playlist URLs (incl. extensionless streamed /secure/ masters), false for segments/assets. */
    private static boolean looksLikeStreamUrl(String u) {
        if (u == null) return false;
        String l = u.toLowerCase();
        if (l.matches(".*\\.(ts|m4s|mp4|aac|mpd|jpg|jpeg|png|gif|webp|ico|css|js|woff2?|svg|json|html?|txt|map)(\\?.*)?$")) return false;
        return l.contains(".m3u8") || l.contains("/secure/");
    }

    private static String jsonStr(String s) {
        StringBuilder b = new StringBuilder("\"");
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '"' || c == '\\') b.append('\\').append(c);
            else if (c == '\n') b.append("\\n");
            else if (c == '\r') b.append("\\r");
            else if (c == '\t') b.append("\\t");
            else if (c < 0x20) b.append(String.format("\\u%04x", (int) c));
            else b.append(c);
        }
        return b.append('"').toString();
    }

    private static WebResourceResponse jsonResponse(String body) {
        Map<String, String> h = new HashMap<>();
        h.put("Access-Control-Allow-Origin", "https://localhost");
        h.put("Cache-Control", "no-cache");
        return new WebResourceResponse("application/json", "utf-8", 200, "OK", h,
            new ByteArrayInputStream(body.getBytes(StandardCharsets.UTF_8)));
    }

    private static final Set<String> EMBED_RUNNING = ConcurrentHashMap.newKeySet();
    private static final Map<String, Long> EMBED_FAILED = new ConcurrentHashMap<>();

    private WebResourceResponse embedResolve(Uri uri) {
        final String embed = uri.getQueryParameter("u");
        if (embed == null || embed.isEmpty()) return null;

        // ?async=1 (newer pages): answer at once and look on another thread,
        // as films do, instead of holding a WebView request thread for up to
        // 14 s while the hidden page needs those threads itself.
        if ("1".equals(uri.getQueryParameter("async"))) {
            Long e2 = EMBED_EXPIRY.get(embed);
            String hit = (e2 != null && e2 > System.currentTimeMillis()) ? EMBED_CACHE.get(embed) : null;
            if (hit != null) return jsonResponse("{\"m3u8\":" + jsonStr(hit) + refererJson(hit) + "}");
            if (EMBED_RUNNING.contains(embed)) return jsonResponse("{\"pending\":true}");
            Long failed = EMBED_FAILED.remove(embed);
            if (failed != null && System.currentTimeMillis() - failed < 30000) return jsonResponse("{\"m3u8\":null}");
            EMBED_RUNNING.add(embed);
            new Thread(() -> {
                try {
                    String r = runEmbedResolver(embed);
                    if (r != null) {
                        EMBED_CACHE.put(embed, r);
                        EMBED_EXPIRY.put(embed, System.currentTimeMillis() + 120000);
                    } else {
                        EMBED_FAILED.put(embed, System.currentTimeMillis());
                    }
                } catch (Throwable t) {
                    EMBED_FAILED.put(embed, System.currentTimeMillis());
                } finally {
                    EMBED_RUNNING.remove(embed);
                }
            }, "sahrae-sport-lookup").start();
            return jsonResponse("{\"pending\":true}");
        }

        Long exp = EMBED_EXPIRY.get(embed);
        String m3u8 = (exp != null && exp > System.currentTimeMillis()) ? EMBED_CACHE.get(embed) : null;
        if (m3u8 == null) {
            m3u8 = runEmbedResolver(embed);
            if (m3u8 != null) {
                EMBED_CACHE.put(embed, m3u8);
                EMBED_EXPIRY.put(embed, System.currentTimeMillis() + 120000); // 2 min
            }
        }
        return jsonResponse(m3u8 != null ? "{\"m3u8\":" + jsonStr(m3u8) + refererJson(m3u8) + "}" : "{\"m3u8\":null}");
    }

    private static String refererJson(String m3u8) {
        String r = EMBED_REFERER.get(m3u8);
        return r != null ? ",\"referer\":" + jsonStr(r) : "";
    }

    /** Load the embed in a hidden WebView and capture the first playlist URL it fetches. */
    /** The Referer each resolved sports playlist was requested with (the relay must send the same). */
    private static final Map<String, String> EMBED_REFERER = new ConcurrentHashMap<>();

    private String runEmbedResolver(final String embed) {
        final String[] result = new String[1];
        final WebView[] holder = new WebView[1];
        final CountDownLatch latch = new CountDownLatch(1);

        runOnUiThread(() -> {
            try {
                WebView wv = new WebView(MainActivity.this);
                holder[0] = wv;
                WebSettings s = wv.getSettings();
                s.setJavaScriptEnabled(true);
                s.setDomStorageEnabled(true);
                s.setMediaPlaybackRequiresUserGesture(false);
                s.setUserAgentString(sAgent);
                try { s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW); } catch (Exception ignore) {}
                wv.setWebChromeClient(new WebChromeClient());
                wv.setWebViewClient(new WebViewClient() {
                    // A hidden resolver loads a third-party streaming page, the
                    // heaviest thing the app ever renders. If that takes the shared
                    // renderer down, give up on this lookup — never the whole app.
                    @Override
                    public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail detail) {
                        recordRecovery("Background stream lookup " + (detail != null && detail.didCrash() ? "crashed" : "was closed for memory") + "; handled.");
                        try {
                            ViewGroup parent = (ViewGroup) v.getParent();
                            if (parent != null) parent.removeView(v);
                            v.destroy();
                        } catch (Throwable ignore) {}
                        if (holder[0] == v) holder[0] = null;
                        latch.countDown();
                        return true;
                    }

                    @Override
                    public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
                        try {
                            if (req != null && req.getUrl() != null) {
                                String us = req.getUrl().toString();
                                if (isAdHost(req.getUrl().getHost())) return blockedResponse();
                                if (result[0] == null && looksLikeStreamUrl(us)) {
                                    result[0] = us;
                                    try {
                                        Map<String, String> rh = req.getRequestHeaders();
                                        if (rh != null) for (Map.Entry<String, String> e : rh.entrySet()) {
                                            if (e.getKey() != null && e.getKey().equalsIgnoreCase("Referer") && e.getValue() != null) EMBED_REFERER.put(us, e.getValue());
                                        }
                                    } catch (Throwable ignore) {}
                                    latch.countDown();
                                    return blockedResponse(); // don't waste bandwidth in the throwaway view
                                }
                            }
                        } catch (Exception ignore) {}
                        return null;
                    }
                    @Override
                    public void onPageFinished(WebView v, String url) {
                        try {
                            v.evaluateJavascript(PLAY_KICK, null);
                            v.postDelayed(() -> { try { v.evaluateJavascript(PLAY_KICK, null); } catch (Exception e) {} }, 1500);
                            v.postDelayed(() -> { try { v.evaluateJavascript(PLAY_KICK, null); } catch (Exception e) {} }, 4000);
                        } catch (Exception ignore) {}
                    }
                });
                // Attach off-screen (1x1, transparent) so the player gets a real
                // surface and actually initialises + fetches its manifest.
                try {
                    ViewGroup root = findViewById(android.R.id.content);
                    if (root != null) {
                        wv.setLayoutParams(new ViewGroup.LayoutParams(1, 1));
                        wv.setAlpha(0f);
                        wv.setEnabled(false);
                        root.addView(wv);
                    }
                } catch (Exception ignore) {}

                Map<String, String> hdrs = new HashMap<>();
                hdrs.put("Referer", "https://streamed.pk/");
                wv.loadUrl(embed, hdrs);
            } catch (Exception e) {
                latch.countDown();
            }
        });

        try { latch.await(14, TimeUnit.SECONDS); } catch (InterruptedException ignore) {}
        runOnUiThread(() -> {
            try {
                if (holder[0] != null) {
                    holder[0].stopLoading();
                    holder[0].loadUrl("about:blank");
                    ViewGroup parent = (ViewGroup) holder[0].getParent();
                    if (parent != null) parent.removeView(holder[0]);
                    holder[0].destroy();
                }
            } catch (Exception ignore) {}
        });
        return result[0];
    }

    // ─────────────────────────────────────────────────────────────
    //  Film and episode streams for Sahrae's own player.
    //
    //  The film servers' pages carry their adverts (pop-ups, fake "not a robot"
    //  cards) and pick their own quality, often starting at 480p. Here their
    //  page runs out of sight, exactly like the sports resolver above, and the
    //  HLS playlist it asks for is handed to the app, which plays it in its own
    //  player through /__hlsproxy: no provider page on screen, so none of its
    //  adverts, and the app chooses the sharpest rendition.
    //
    //  URL form: https://localhost/__filmstream?u={encoded embed url}
    //  Returns:  {"m3u8":"<url>","referer":"<url>"}  or {"m3u8":null}: the
    //            app then shows the provider's own player as before.
    // ─────────────────────────────────────────────────────────────
    private static final Map<String, String[]> FILM_CACHE = new ConcurrentHashMap<>();
    private static final Map<String, Long> FILM_EXPIRY = new ConcurrentHashMap<>();

    /** An HLS playlist, but not a DASH manifest (the app's player is hls.js). */
    private static boolean looksLikeFilmPlaylist(String u) {
        if (u == null) return false;
        String l = u.toLowerCase();
        int q = l.indexOf('?');
        String p = q >= 0 ? l.substring(0, q) : l;
        if (p.endsWith(".m3u8") || p.contains(".m3u8/")) return true;
        // VixSrc serves its master as /playlist/<id>?token=…; its audio and
        // subtitle playlists carry type=… and are not the one to play.
        return p.contains("/playlist/") && (q < 0 || !l.substring(q).contains("type="));
    }

    /** Lookups in progress, and ones that just found nothing (with when). */
    private static final Set<String> FILM_RUNNING = ConcurrentHashMap.newKeySet();
    private static final Map<String, Long> FILM_FAILED = new ConcurrentHashMap<>();

    /**
     * Answers at once. The lookup runs on its own thread and the page asks
     * again every second: {"pending":true} until there is an answer. Waiting
     * here instead held one of the WebView's request threads for up to 24 s,
     * while the hidden page itself needed those threads to fetch its player.
     */
    private WebResourceResponse filmResolve(Uri uri) {
        final String embed = uri.getQueryParameter("u");
        if (embed == null || embed.isEmpty() || !embed.startsWith("https://")) return jsonResponse("{\"m3u8\":null,\"why\":\"bad address\"}");
        Long exp = FILM_EXPIRY.get(embed);
        String[] got = (exp != null && exp > System.currentTimeMillis()) ? FILM_CACHE.get(embed) : null;
        if (got != null) return jsonResponse("{\"m3u8\":" + jsonStr(got[0]) + ",\"referer\":" + jsonStr(got[1]) + "}");
        if (FILM_RUNNING.contains(embed)) return jsonResponse("{\"pending\":true}");
        Long failed = FILM_FAILED.remove(embed);
        if (failed != null && System.currentTimeMillis() - failed < 60000) {
            return jsonResponse("{\"m3u8\":null,\"why\":\"the page asked for no stream within 15 s\"}");
        }
        FILM_RUNNING.add(embed);
        new Thread(() -> {
            try {
                String[] r = runFilmResolver(embed);
                if (r != null) {
                    FILM_CACHE.put(embed, r);
                    FILM_EXPIRY.put(embed, System.currentTimeMillis() + 10 * 60 * 1000L);
                } else {
                    FILM_FAILED.put(embed, System.currentTimeMillis());
                }
            } catch (Throwable t) {
                FILM_FAILED.put(embed, System.currentTimeMillis());
            } finally {
                FILM_RUNNING.remove(embed);
            }
        }, "sahrae-film-lookup").start();
        return jsonResponse("{\"pending\":true}");
    }

    /** Load the film page out of sight; return {playlist, referer} of the first HLS playlist it fetches. */
    private String[] runFilmResolver(final String embed) {
        final String[] result = new String[2];
        final WebView[] holder = new WebView[1];
        final CountDownLatch latch = new CountDownLatch(1);
        final String fallbackRef = originOf(embed) != null ? originOf(embed) + "/" : embed;

        runOnUiThread(() -> {
            try {
                WebView wv = new WebView(MainActivity.this);
                holder[0] = wv;
                WebSettings s = wv.getSettings();
                s.setJavaScriptEnabled(true);
                s.setDomStorageEnabled(true);
                s.setMediaPlaybackRequiresUserGesture(false);
                s.setUserAgentString(sAgent);
                // No second windows: the page's pop-ups have nowhere to open.
                s.setSupportMultipleWindows(false);
                s.setJavaScriptCanOpenWindowsAutomatically(false);
                wv.setWebChromeClient(new WebChromeClient());
                wv.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail detail) {
                        recordRecovery("Background film lookup " + (detail != null && detail.didCrash() ? "crashed" : "was closed for memory") + "; handled.");
                        try {
                            ViewGroup parent = (ViewGroup) v.getParent();
                            if (parent != null) parent.removeView(v);
                            v.destroy();
                        } catch (Throwable ignore) {}
                        if (holder[0] == v) holder[0] = null;
                        latch.countDown();
                        return true;
                    }

                    @Override
                    public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                        // A redirect to an advert instead of the player: stay put.
                        return req != null && req.isForMainFrame()
                            && (req.hasGesture() || (req.getUrl() != null && isAdHost(req.getUrl().getHost())));
                    }

                    @Override
                    public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
                        try {
                            if (req != null && req.getUrl() != null) {
                                String us = req.getUrl().toString();
                                if (isAdHost(req.getUrl().getHost())) return blockedResponse();
                                if (result[0] == null && looksLikeFilmPlaylist(us)) {
                                    String ref = null;
                                    Map<String, String> h = req.getRequestHeaders();
                                    if (h != null) for (Map.Entry<String, String> e : h.entrySet()) {
                                        if (e.getKey() != null && e.getKey().equalsIgnoreCase("Referer")) ref = e.getValue();
                                    }
                                    result[0] = us;
                                    result[1] = (ref != null && !ref.isEmpty()) ? ref : fallbackRef;
                                    latch.countDown();
                                    return blockedResponse();
                                }
                                // Video and pictures are not needed to find the playlist.
                                String l = us.toLowerCase();
                                if (l.matches(".*\\.(ts|m4s|mp4|jpg|jpeg|png|gif|webp)(\\?.*)?$")) return blockedResponse();
                            }
                        } catch (Exception ignore) {}
                        return null;
                    }

                    @Override
                    public void onPageFinished(WebView v, String url) {
                        try {
                            v.evaluateJavascript(PLAY_KICK, null);
                            v.postDelayed(() -> { try { v.evaluateJavascript(PLAY_KICK, null); } catch (Exception e) {} }, 2000);
                            v.postDelayed(() -> { try { v.evaluateJavascript(PLAY_KICK, null); } catch (Exception e) {} }, 5000);
                            v.postDelayed(() -> { try { v.evaluateJavascript(PLAY_KICK, null); } catch (Exception e) {} }, 9000);
                        } catch (Exception ignore) {}
                    }
                });
                try {
                    ViewGroup root = findViewById(android.R.id.content);
                    if (root != null) {
                        wv.setLayoutParams(new ViewGroup.LayoutParams(1, 1));
                        wv.setAlpha(0f);
                        wv.setEnabled(false);
                        root.addView(wv);
                    }
                } catch (Exception ignore) {}
                wv.loadUrl(embed);
            } catch (Exception e) {
                latch.countDown();
            }
        });

        // Every server that hands over a stream did so within 3.2 s on the emulators
        // (2026-10-26); waiting 24 s only delayed the fallback for the ones that never do.
        try { latch.await(15, TimeUnit.SECONDS); } catch (InterruptedException ignore) {}
        runOnUiThread(() -> {
            try {
                if (holder[0] != null) {
                    holder[0].stopLoading();
                    holder[0].loadUrl("about:blank");
                    ViewGroup parent = (ViewGroup) holder[0].getParent();
                    if (parent != null) parent.removeView(holder[0]);
                    holder[0].destroy();
                }
            } catch (Exception ignore) {}
        });
        return result[0] != null ? result : null;
    }

    //  On-device YouTube AUDIO resolver (powers background playback + downloads).
    //  Piped audio URLs are flaky/CORS-locked on-device, so we load the YouTube
    //  embed in a hidden WebView (residential IP), autoplay it muted, and capture
    //  the first audio-only googlevideo stream it fetches: a real, IP-bound URL
    //  that plays in an <audio> element and downloads via /__ddfetch.
    //  URL form: https://localhost/__ytaudio?v={videoId}  ->  {"url":"..."} | {"url":null}
    private static final Map<String, String> YT_AUDIO_CACHE = new ConcurrentHashMap<>();
    private static final Map<String, Long> YT_AUDIO_EXPIRY = new ConcurrentHashMap<>();

    private static boolean looksLikeYtAudio(String u) {
        if (u == null) return false;
        String l = u.toLowerCase();
        if (!l.contains("googlevideo.com/videoplayback")) return false;
        // Adaptive audio-only (mime=audio: itags 139/140/251) OR a combined
        // progressive stream (itag 18/22) which still carries the audio track —
        // both play in an <audio> element and download fine. Avoid video-only DASH.
        return l.contains("mime=audio") || l.contains("itag=18&") || l.contains("itag=22&");
    }

    private WebResourceResponse ytAudioResolve(Uri uri) {
        final String vid = uri.getQueryParameter("v");
        if (vid == null || vid.isEmpty()) return jsonResponse("{\"url\":null}");
        Long exp = YT_AUDIO_EXPIRY.get(vid);
        String url = (exp != null && exp > System.currentTimeMillis()) ? YT_AUDIO_CACHE.get(vid) : null;
        if (url == null) {
            url = runYtAudioResolver(vid);
            if (url != null) {
                YT_AUDIO_CACHE.put(vid, url);
                YT_AUDIO_EXPIRY.put(vid, System.currentTimeMillis() + 90 * 60 * 1000L); // ~90 min
            }
        }
        return jsonResponse(url != null ? "{\"url\":" + jsonStr(url) + "}" : "{\"url\":null}");
    }

    private String runYtAudioResolver(final String vid) {
        final String[] result = new String[1];
        final WebView[] holder = new WebView[1];
        final CountDownLatch latch = new CountDownLatch(1);
        runOnUiThread(() -> {
            try {
                WebView wv = new WebView(MainActivity.this);
                holder[0] = wv;
                WebSettings s = wv.getSettings();
                s.setJavaScriptEnabled(true);
                s.setDomStorageEnabled(true);
                s.setMediaPlaybackRequiresUserGesture(false);
                s.setUserAgentString(sAgent);
                try { s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW); } catch (Exception ignore) {}
                wv.setWebChromeClient(new WebChromeClient());
                wv.setWebViewClient(new WebViewClient() {
                    // A hidden resolver loads a third-party streaming page, the
                    // heaviest thing the app ever renders. If that takes the shared
                    // renderer down, give up on this lookup — never the whole app.
                    @Override
                    public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail detail) {
                        recordRecovery("Background stream lookup " + (detail != null && detail.didCrash() ? "crashed" : "was closed for memory") + "; handled.");
                        try {
                            ViewGroup parent = (ViewGroup) v.getParent();
                            if (parent != null) parent.removeView(v);
                            v.destroy();
                        } catch (Throwable ignore) {}
                        if (holder[0] == v) holder[0] = null;
                        latch.countDown();
                        return true;
                    }

                    @Override
                    public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
                        try {
                            if (req != null && req.getUrl() != null) {
                                String us = req.getUrl().toString();
                                if (result[0] == null && looksLikeYtAudio(us)) {
                                    result[0] = us;
                                    latch.countDown();
                                    return blockedResponse(); // capture only; don't pull the whole stream
                                }
                            }
                        } catch (Exception ignore) {}
                        return null;
                    }
                    @Override
                    public void onPageFinished(WebView v, String url) {
                        try {
                            v.evaluateJavascript(PLAY_KICK, null);
                            v.postDelayed(() -> { try { v.evaluateJavascript(PLAY_KICK, null); } catch (Exception e) {} }, 1500);
                            v.postDelayed(() -> { try { v.evaluateJavascript(PLAY_KICK, null); } catch (Exception e) {} }, 4000);
                        } catch (Exception ignore) {}
                    }
                });
                try {
                    ViewGroup root = findViewById(android.R.id.content);
                    if (root != null) {
                        // YouTube's player won't start at 1x1, so give it a real
                        // surface but keep it off-screen + near-transparent.
                        wv.setLayoutParams(new ViewGroup.LayoutParams(320, 180));
                        wv.setTranslationX(-10000f);
                        wv.setAlpha(0.01f);
                        root.addView(wv);
                    }
                } catch (Exception ignore) {}
                wv.loadUrl("https://www.youtube.com/embed/" + vid + "?autoplay=1&mute=1&playsinline=1");
            } catch (Exception e) {
                latch.countDown();
            }
        });
        try { latch.await(15, TimeUnit.SECONDS); } catch (InterruptedException ignore) {}
        runOnUiThread(() -> {
            try {
                if (holder[0] != null) {
                    holder[0].stopLoading();
                    holder[0].loadUrl("about:blank");
                    ViewGroup parent = (ViewGroup) holder[0].getParent();
                    if (parent != null) parent.removeView(holder[0]);
                    holder[0].destroy();
                }
            } catch (Exception ignore) {}
        });
        return result[0];
    }

    /** Passthrough fetch (raw bytes, CORS *) — used for the no-CORS schedule JSON. */
    private static WebResourceResponse passthroughFetch(Uri uri) {
        HttpURLConnection conn = null;
        try {
            String target = uri.getQueryParameter("u");
            if (target == null || target.isEmpty()) return null;
            String ref = uri.getQueryParameter("r");
            conn = (HttpURLConnection) new URL(target).openConnection();
            conn.setInstanceFollowRedirects(true);
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(30000); // large podcast RSS feeds can be MBs
            conn.setRequestProperty("User-Agent", sAgent);
            conn.setRequestProperty("Accept", "*/*");
            conn.setRequestProperty("Accept-Encoding", "identity");
            if (ref != null && !ref.isEmpty()) conn.setRequestProperty("Referer", ref);
            int code = conn.getResponseCode();
            if (code < 200 || code >= 400) return null;
            byte[] body = readAll(conn.getInputStream());
            String ct = conn.getContentType();
            String mime = (ct != null) ? ct.split(";")[0].trim() : "application/json";
            Map<String, String> h = new HashMap<>();
            h.put("Access-Control-Allow-Origin", "https://localhost");
            h.put("Cache-Control", "no-cache");
            return new WebResourceResponse(mime, "utf-8", 200, "OK", h, new ByteArrayInputStream(body));
        } catch (Exception e) {
            return null;
        } finally {
            if (conn != null) try { conn.disconnect(); } catch (Exception ignore) {}
        }
    }

    /**
     * L1.5 — fetch a 3rd-party HTML *document*, inject the embed shim into its
     * <head>, strip CSP/X-Frame-Options so the shim runs and the frame embeds,
     * and hand the rewritten document back to the WebView. Returns null to fall
     * back to normal loading for anything that isn't a plain HTML document.
     */
    private WebResourceResponse maybeRewriteEmbedHtml(WebResourceRequest request, String host) {
        HttpURLConnection conn = null;
        try {
            if (request.getMethod() != null && !"GET".equalsIgnoreCase(request.getMethod())) return null;

            Uri uri = request.getUrl();
            String scheme = uri.getScheme();
            if (scheme == null) return null;
            scheme = scheme.toLowerCase();
            if (!scheme.equals("http") && !scheme.equals("https")) return null;

            // Never rewrite our own shell, the trusted auth/Google pages, ad
            // hosts, or our KNOWN embed providers. Several player embeds run an
            // anti-tamper check and refuse to play ("Remove sandbox attributes
            // on the iframe tag") if their document was modified — so we leave
            // every allow-listed provider completely untouched and rely on the
            // blocklist + nav guards + JS-dialog suppression for ad protection.
            if (isLocalAppHost(host) || isTrustedMainFrameHost(host)
                || isAdHost(host) || isEmbedHost(host)) return null;

            Map<String, String> headers = request.getRequestHeaders();
            String accept = null;
            if (headers != null) {
                accept = headers.get("Accept");
                if (accept == null) accept = headers.get("accept");
                if (headers.containsKey("Range") || headers.containsKey("range")) return null; // media
            }
            // Only document loads advertise text/html. XHR/fetch/media/css/js do not,
            // so this cleanly targets just the top-frame + iframe navigations.
            if (accept == null || !accept.toLowerCase().contains("text/html")) return null;

            String urlStr = uri.toString();
            conn = (HttpURLConnection) new URL(urlStr).openConnection();
            conn.setInstanceFollowRedirects(false); // let the WebView follow redirects itself
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(20000);
            conn.setRequestMethod("GET");

            if (headers != null) {
                for (Map.Entry<String, String> e : headers.entrySet()) {
                    String k = e.getKey();
                    if (k == null) continue;
                    String lk = k.toLowerCase();
                    if (lk.equals("accept-encoding") || lk.equals("connection")
                        || lk.equals("host") || lk.equals("range") || lk.equals("content-length")) continue;
                    try { conn.setRequestProperty(k, e.getValue()); } catch (Exception ignore) {}
                }
            }
            conn.setRequestProperty("Accept-Encoding", "identity"); // we want plaintext to rewrite

            int code = conn.getResponseCode();
            // Redirect or error — bail and let the WebView do its own normal load
            // (it follows redirects natively; we'll catch the final document then).
            if (code < 200 || code >= 300) return null;

            String contentType = conn.getContentType();
            if (contentType == null || !contentType.toLowerCase().contains("text/html")) return null;

            String enc = conn.getContentEncoding();
            InputStream raw = conn.getInputStream();
            InputStream in = (enc != null && enc.toLowerCase().contains("gzip"))
                ? new GZIPInputStream(raw) : raw;

            byte[] bodyBytes = readAll(in);
            Charset cs = charsetFromContentType(contentType);
            String html = new String(bodyBytes, cs);

            // Inject the shim as the FIRST thing inside <head> (before embed scripts).
            int insertAt = -1;
            int headIdx = indexOfIgnoreCase(html, "<head", 0);
            if (headIdx >= 0) {
                int gt = html.indexOf('>', headIdx);
                if (gt >= 0) insertAt = gt + 1;
            }
            if (insertAt < 0) {
                int htmlIdx = indexOfIgnoreCase(html, "<html", 0);
                if (htmlIdx >= 0) {
                    int gt = html.indexOf('>', htmlIdx);
                    if (gt >= 0) insertAt = gt + 1;
                }
            }
            if (insertAt < 0) insertAt = 0;
            String rewritten = html.substring(0, insertAt) + EMBED_SHIM + html.substring(insertAt);

            byte[] outBytes = rewritten.getBytes(cs);

            // Build response headers: drop CSP / framing / encoding / length, keep the rest.
            Map<String, String> respHeaders = new HashMap<>();
            for (Map.Entry<String, List<String>> e : conn.getHeaderFields().entrySet()) {
                String k = e.getKey();
                if (k == null) continue;
                String lk = k.toLowerCase();
                if (lk.equals("set-cookie")) {
                    try {
                        for (String c : e.getValue()) CookieManager.getInstance().setCookie(urlStr, c);
                    } catch (Exception ignore) {}
                    continue;
                }
                if (lk.equals("content-encoding") || lk.equals("content-length")
                    || lk.equals("transfer-encoding") || lk.equals("content-type")
                    || lk.equals("content-security-policy")
                    || lk.equals("content-security-policy-report-only")
                    || lk.equals("x-frame-options")) continue;
                StringBuilder sb = new StringBuilder();
                for (String v : e.getValue()) {
                    if (v == null) continue;
                    if (sb.length() > 0) sb.append(", ");
                    sb.append(v);
                }
                if (sb.length() > 0) respHeaders.put(k, sb.toString());
            }

            String csName = cs.name().toLowerCase();
            WebResourceResponse resp = new WebResourceResponse(
                "text/html", csName, 200, "OK",
                respHeaders, new ByteArrayInputStream(outBytes)
            );
            return resp;
        } catch (Exception e) {
            return null; // any failure → fall back to normal loading
        } finally {
            if (conn != null) {
                try { conn.disconnect(); } catch (Exception ignore) {}
            }
        }
    }


    /** True while a video/element is in WebView fullscreen, so Back can exit it. */
    private boolean inFullscreen = false;
    /** The movie/series player is on screen (reported by the page via /__player). */
    private static volatile boolean sPlayerOpen = false;

    /**
     * A helper planted in every frame Sahrae's page embeds (a live match's or a
     * film server's own player), at document start. It starts the player
     * (play(), muted only if refused), tells Sahrae when the picture is really
     * moving ({sahrae:'frame-playing'}) and when it has stopped for 15 s while
     * meant to be playing ({sahrae:'frame-stalled'}), and answers Sahrae's {sahrae:'play'}
     * and {sahrae:'toggle'} (the remote's OK), passing them on to frames
     * inside it. Only frames whose top window is Sahrae's own page
     * (https://localhost) run it; the stream resolvers' hidden WebViews never
     * do. Replaces guessing from outside: a tap at the middle could not tell a
     * player waiting from one already playing (owner, TV, 2026-11-01).
     */
    private static final String FRAME_HELPER = "(function(){try{if(window===window.top)return;if(/(^|[.])youtube(-nocookie)?[.]com$/.test(location.hostname))return;var ao=location.ancestorOrigins;if(!ao||!ao.length||ao[ao.length-1]!=='https://localhost')return;var said=false,tries=0;function vids(){return [].slice.call(document.querySelectorAll('video'));}function on(v){return !v.paused&&!v.ended&&v.readyState>2&&v.currentTime>0;}function up(m){try{parent.postMessage(m,'*');}catch(e){}}function report(){if(!said){said=true;up({sahrae:'frame-playing'});}}function jw(){try{return window.jwplayer?window.jwplayer():null;}catch(e){return null;}}function play(){var p=jw();try{if(p&&p.play)p.play(true);}catch(e){}vids().forEach(function(v){if(!v.currentSrc&&!v.src&&!v.querySelector('source'))return;try{var r=v.play();if(r&&r.catch)r.catch(function(x){if(x&&x.name==='NotAllowedError'){v.muted=true;v.play().catch(function(){});}});}catch(e){}});}function pause(){var p=jw();try{if(p&&p.pause)p.pause(true);}catch(e){}vids().forEach(function(v){try{v.pause();}catch(e){}});}function kids(m){[].slice.call(document.querySelectorAll('iframe')).forEach(function(f){try{f.contentWindow.postMessage(m,'*');}catch(e){}});}function kick(){tries++;if(vids().some(on)){report();return;}play();if(tries===9||tries===18){var b=document.querySelector('.jw-display-icon-display,.jw-icon-display,.vjs-big-play-button,.plyr__control--overlaid,.play-button,[aria-label=Play]');if(b){try{b.click();}catch(e){}}}if(tries<45)setTimeout(kick,tries<18?300:1600);}window.addEventListener('message',function(e){var d=e.data;if(!d||typeof d!=='object'||typeof d.sahrae!=='string')return;if(e.source===parent){if(d.sahrae==='play'){said=false;tries=0;kick();}else if(d.sahrae==='toggle'){var v=vids();if(v.length){if(v.some(on)){held=true;pause();}else{held=false;play();}}}kids(d);}else if(d.sahrae==='frame-playing'){report();}else if(d.sahrae==='frame-stalled'){up({sahrae:'frame-stalled'});}});var last=-1,still=0,told=false,had=false,held=false,touched=0;['pointerdown','keydown','touchstart'].forEach(function(t){document.addEventListener(t,function(){touched=Date.now();},true);});document.addEventListener('pause',function(e){if(e.target&&e.target.tagName==='VIDEO'&&Date.now()-touched<1500)held=true;},true);document.addEventListener('play',function(e){if(e.target&&e.target.tagName==='VIDEO')held=false;},true);setInterval(function(){if(!said||held||document.hidden)return;var all=vids();if(all.some(on))had=true;if(!had)return;var v=all.filter(function(x){return !x.paused&&!x.ended;})[0];if(v&&Math.abs(v.currentTime-last)>0.2){last=v.currentTime;still=0;told=false;return;}still+=2;if(still>=8&&!told){told=true;up({sahrae:'frame-stalled'});}},2000);document.addEventListener('playing',function(e){if(e.target&&e.target.tagName==='VIDEO')report();},true);if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',function(){setTimeout(kick,150);});else setTimeout(kick,150);}catch(e){}})();";
    private static volatile boolean sFrameHelper = false;

    /**
     * Quality, sound and the feed waiting out of sight: public/frame-options.js. It comes
     * with the app's pages (owner, 2026-12-24: updates without installing the app again),
     * so a change to it arrives with a pages update. From the downloaded pages when the
     * app runs on them, otherwise from the pages inside the APK.
     */
    private static androidx.webkit.ScriptHandler sPlayerHelper;
    /** The web view it was planted in. Taking it out of one already destroyed crashes the whole
     *  app in native code, which no catch stops (after Android closed the page, 2026-12-29). */
    private static java.lang.ref.WeakReference<WebView> sPlayerHelperIn;
    static void installPlayerHelper(WebView wv, String pagesDir) {
        try {
            byte[] code = null;
            if (pagesDir != null) {
                java.io.File f = new java.io.File(pagesDir, "frame-options.js");
                if (f.isFile()) try (java.io.InputStream in = new java.io.FileInputStream(f)) { code = readAll(in); }
            }
            if (code == null) try (java.io.InputStream in = wv.getContext().getAssets().open("public/frame-options.js")) { code = readAll(in); }
            if (sPlayerHelper != null && sPlayerHelperIn != null && sPlayerHelperIn.get() == wv) { try { sPlayerHelper.remove(); } catch (Throwable ignore) {} }
            java.util.Set<String> anyOrigin = new java.util.HashSet<>();
            anyOrigin.add("*");
            sPlayerHelper = androidx.webkit.WebViewCompat.addDocumentStartJavaScript(wv, new String(code, "UTF-8"), anyOrigin);
            sPlayerHelperIn = new java.lang.ref.WeakReference<>(wv);
        } catch (Throwable ignore) {}
    }
    private static void installFrameHelper(WebView wv) {
        try {
            if (androidx.webkit.WebViewFeature.isFeatureSupported(androidx.webkit.WebViewFeature.DOCUMENT_START_SCRIPT)) {
                java.util.Set<String> anyOrigin = new java.util.HashSet<>();
                anyOrigin.add("*");
                androidx.webkit.WebViewCompat.addDocumentStartJavaScript(wv, FRAME_HELPER, anyOrigin);
                installPlayerHelper(wv, Updater.pagesAtStartCached());
                sFrameHelper = true;
                java.util.Set<String> youtube = new java.util.HashSet<>(Arrays.asList(
                    "https://www.youtube.com", "https://youtube.com", "https://www.youtube-nocookie.com"));
                androidx.webkit.WebViewCompat.addDocumentStartJavaScript(wv, YT_BACKGROUND, youtube);
            }
        } catch (Throwable ignore) {}
    }

    /**
     * Songs keep playing when you leave the app (owner, 2026-11-03), as in a
     * browser with background play (Brave, Samsung Internet). YouTube's player
     * pauses itself when its page reports it is hidden; inside Sahrae's own
     * song player (an /embed frame whose top window is Sahrae's page) it is
     * always told the page is visible, and the hide events never reach it.
     */
    private static final String YT_BACKGROUND = "(function(){try{if(window===window.top)return;if(location.pathname.indexOf('/embed')!==0)return;var ao=location.ancestorOrigins;if(!ao||!ao.length||ao[ao.length-1]!=='https://localhost')return;if(location.pathname.indexOf('/embed/live_stream')!==0){try{var cc=document.createElement('style');cc.textContent='.ytp-caption-window-container,.caption-window{display:none!important}';(document.head||document.documentElement).appendChild(cc);}catch(e){}}var p=function(n,v){try{Object.defineProperty(document,n,{get:function(){return v},configurable:true});}catch(e){}};p('hidden',false);p('webkitHidden',false);p('visibilityState','visible');p('webkitVisibilityState','visible');try{document.hasFocus=function(){return true};}catch(e){}var stop=function(e){if(e.type!=='blur'||e.target===window)e.stopImmediatePropagation();};['visibilitychange','webkitvisibilitychange','blur'].forEach(function(t){window.addEventListener(t,stop,true);});}catch(e){}})();";
    /** Data Saver: the page's switch (/__datasaver). Caps films and episodes at 480p. */
    private static volatile boolean sDataSaver = false;
    /** Data Saver's ceiling, in pixel rows. */
    private static final int DATA_SAVER_MAX_HEIGHT = 480;
    /**
     * Picture floor in pixel rows (/__quality): 720 by default (HD), 1080 for
     * Best, 0 for none. Adaptive players otherwise start low on mobile data and
     * often stay there, which is why films looked soft. Data Saver wins over it.
     * Best is the ladder (HlsCap.ladderFloor): 1080p is the floor only on a menu
     * with 4K; otherwise 720p, so the player can step down instead of stalling.
     */
    private static volatile int sQualityFloor = 720;
    /** The current player's menu of qualities has been handled; its later playlists load untouched. */
    private static volatile boolean sMenuHandled = false;
    /** When the page was last told a player fetched its video, so it is told at most every 1.5 s. */
    private static volatile long sLastStreamSignal = 0;

    /**
     * Does this request look like a player fetching video: an HLS playlist, a
     * DASH manifest or a media segment? Only checked for third-party frames
     * while the movie player is open, so trailers, music, live TV and our own
     * page never count.
     */
    private static boolean isVideoFetch(Uri u) {
        String p = u.getPath();
        if (p == null) return false;
        p = p.toLowerCase();
        return p.endsWith(".m3u8") || p.endsWith(".mpd") || p.endsWith(".ts") || p.endsWith(".m4s")
            || p.endsWith(".mp4") || p.contains(".m3u8/") || p.endsWith(".m3u");
    }

    /** Tell the page "the player is fetching its video": proof the server works. */
    private static void signalStream(WebView view) {
        long now = System.currentTimeMillis();
        if (now - sLastStreamSignal < 1500) return;
        sLastStreamSignal = now;
        try {
            view.post(() -> {
                try { view.evaluateJavascript("window.dispatchEvent(new Event('sahrae:embed-media'))", null); }
                catch (Throwable ignore) {}
            });
        } catch (Throwable ignore) {}
    }

    /**
     * Picture quality for a player's playlist: fetch it here with the player's
     * own headers and cookies, and when it is a menu of qualities (an HLS
     * master or a DASH manifest) hand back the menu with Data Saver's cap or
     * the HD floor applied (HlsCap). Anything going wrong, or a redirect
     * (relative addresses in the playlist would then point at the wrong
     * place), returns null, and the WebView fetches it itself as if nothing
     * happened.
     */
    private static WebResourceResponse dataSaverPlaylist(WebResourceRequest req) {
        if (!"GET".equalsIgnoreCase(req.getMethod())) return null;
        HttpURLConnection conn = null;
        try {
            String url = req.getUrl().toString();
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setInstanceFollowRedirects(true);
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(15000);
            Map<String, String> h = req.getRequestHeaders();
            String origin = null;
            if (h != null) {
                for (Map.Entry<String, String> e : h.entrySet()) {
                    if (e.getKey() == null || e.getValue() == null) continue;
                    if (e.getKey().equalsIgnoreCase("Accept-Encoding")) continue;
                    if (e.getKey().equalsIgnoreCase("Origin")) origin = e.getValue();
                    conn.setRequestProperty(e.getKey(), e.getValue());
                }
            }
            conn.setRequestProperty("Accept-Encoding", "identity");
            String cookie = CookieManager.getInstance().getCookie(url);
            if (cookie != null && !cookie.isEmpty()) conn.setRequestProperty("Cookie", cookie);

            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) return null;
            if (!url.equals(conn.getURL().toString())) return null;
            byte[] body = readAll(conn.getInputStream());
            String text = new String(body, StandardCharsets.UTF_8);
            boolean saver = sDataSaver;
            int floor = sQualityFloor == 1080 ? HlsCap.ladderFloor(text) : sQualityFloor;
            if (HlsCap.isDash(text)) {
                sMenuHandled = true;
                String out = saver ? HlsCap.capDash(text, DATA_SAVER_MAX_HEIGHT) : floor > 0 ? HlsCap.floorDash(text, floor) : text;
                return playlistResponse(out.getBytes(StandardCharsets.UTF_8), conn.getContentType(), origin);
            }
            if (!HlsCap.isMaster(text)) {
                // Not a menu of qualities: hand back exactly what came, since it is already fetched.
                return playlistResponse(body, conn.getContentType(), origin);
            }
            sMenuHandled = true;
            String out = saver ? HlsCap.cap(text, DATA_SAVER_MAX_HEIGHT) : floor > 0 ? HlsCap.floor(text, floor) : text;
            return playlistResponse(out.getBytes(StandardCharsets.UTF_8), conn.getContentType(), origin);
        } catch (Throwable t) {
            return null;
        } finally {
            if (conn != null) try { conn.disconnect(); } catch (Throwable ignore) {}
        }
    }

    private static WebResourceResponse playlistResponse(byte[] body, String contentType, String origin) {
        Map<String, String> headers = new HashMap<>();
        // The player fetched this cross-origin; answer as its own server would.
        headers.put("Access-Control-Allow-Origin", origin != null ? origin : "*");
        if (origin != null) headers.put("Access-Control-Allow-Credentials", "true");
        headers.put("Cache-Control", "no-cache");
        String mime = contentType != null ? contentType.split(";")[0].trim() : "application/vnd.apple.mpegurl";
        return new WebResourceResponse(mime, "utf-8", 200, "OK", headers, new ByteArrayInputStream(body));
    }
    private WebChromeClient.CustomViewCallback fsCallback;

    /**
     * The oldest WebView (Chromium major version) the web app runs on.
     *
     * The UI is built with Tailwind CSS v4, whose output needs Chrome 111+
     * (cascade layers, :is/:where, color-mix), and the JavaScript uses syntax an
     * older engine cannot parse. Below this the page does not degrade — it stays
     * blank. Verified on an Android 9 emulator whose WebView is Chrome 69: the app
     * process ran for 45 seconds and never drew a pixel.
     */
    private static final int MIN_WEBVIEW_MAJOR = 111;

    /** Major version of the WebView this app will render with, or -1 if unknown. */
    private int webViewMajor(String[] outPackage) {
        PackageInfo info = null;
        if (Build.VERSION.SDK_INT >= 26) {
            try { info = WebView.getCurrentWebViewPackage(); } catch (Throwable ignore) {}
        }
        if (info == null) {
            // Android 5–7 has no API for the active provider. Take the newest of the
            // candidates: overestimating only means no warning, and the page's own
            // start-up watchdog still catches a blank screen.
            PackageManager pm = getPackageManager();
            for (String pkg : new String[]{ "com.google.android.webview", "com.android.webview", "com.android.chrome" }) {
                try {
                    PackageInfo p = pm.getPackageInfo(pkg, 0);
                    if (info == null || majorOf(p.versionName) > majorOf(info.versionName)) info = p;
                } catch (Throwable ignore) {}
            }
        }
        if (info == null) return -1;
        outPackage[0] = info.packageName;
        return majorOf(info.versionName);
    }

    private static int majorOf(String versionName) {
        if (versionName == null) return -1;
        try {
            int dot = versionName.indexOf('.');
            return Integer.parseInt(dot > 0 ? versionName.substring(0, dot) : versionName);
        } catch (NumberFormatException e) {
            return -1;
        }
    }

    private void warnIfWebViewTooOld() {
        final String[] pkg = new String[]{ "com.google.android.webview" };
        final int major = webViewMajor(pkg);
        if (major < 0 || major >= MIN_WEBVIEW_MAJOR) return;

        final String provider = pkg[0];
        final String name = "com.android.chrome".equals(provider) ? "Google Chrome" : "Android System WebView";
        try {
            new android.app.AlertDialog.Builder(this)
                .setTitle("One quick update needed")
                .setMessage("Sahrae needs a newer version of " + name + " to show its screens. "
                    + "This phone has version " + major + "; Sahrae needs " + MIN_WEBVIEW_MAJOR + " or newer.\n\n"
                    + "Tap Update, install the update from the Play Store (it's free), then open Sahrae again.")
                .setCancelable(false)
                .setPositiveButton("Update", (d, w) -> {
                    try {
                        startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW,
                            Uri.parse("market://details?id=" + provider)));
                    } catch (Throwable noStore) {
                        try {
                            startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW,
                                Uri.parse("https://play.google.com/store/apps/details?id=" + provider)));
                        } catch (Throwable ignore) {}
                    }
                    // The WebView version is fixed when the process starts, so the update
                    // only takes effect on a fresh launch.
                    finishAffinity();
                })
                .setNegativeButton("Try anyway", (d, w) -> d.dismiss())
                .show();
        } catch (Throwable ignore) {}
    }

    // ── Crash resilience and diagnosis ────────────────────────────────────────
    //
    // Every WebView in an app shares one renderer process. When Android kills it
    // to reclaim memory, or a page crashes it, each WebView gets
    // onRenderProcessGone; if ANY of them does not handle it, Android kills the
    // whole app. Nothing here handled it — including the hidden WebViews that load
    // third-party streaming pages, the heaviest pages the app ever opens. On a
    // phone with little memory that is an app that "closes by itself".
    //
    // And because it happened on people's phones and never on test machines,
    // there was no way to see why. The pieces below record the reason and offer
    // it back on the next launch.

    private static final String CRASH_FILE = "last_crash.txt";
    private static final String DIAG_PREFS = "sahrae.diagnostics";

    /**
     * Phones that cannot hold the full home screen in a WebView renderer.
     *
     * Measured on a 3 GB Nokia C32: the app installed and started, then Android
     * killed the renderer repeatedly because a full-resolution backdrop plus a
     * screenful of posters is hundreds of megabytes of decoded bitmap. Below
     * this line the app asks for smaller artwork and drops the decoration.
     * `isLowRamDevice` alone is not enough — it is only true on Android Go.
     */
    private boolean isSmallMemoryDevice() {
        try {
            android.app.ActivityManager am = (android.app.ActivityManager) getSystemService(ACTIVITY_SERVICE);
            if (am.isLowRamDevice()) return true;
            android.app.ActivityManager.MemoryInfo mi = new android.app.ActivityManager.MemoryInfo();
            am.getMemoryInfo(mi);
            // 4.5 GB, so a phone sold as "4 GB" (which reports ~3.7) counts.
            return mi.totalMem > 0 && mi.totalMem < 4_500_000_000L;
        } catch (Throwable ignore) {
            return false;
        }
    }

    /** Timestamps of recent renderer losses, to stop a reload loop. */
    private static final java.util.ArrayDeque<Long> sRendererLosses = new java.util.ArrayDeque<>();

    private String deviceSummary() {
        String[] pkg = new String[]{ "?" };
        int wv = webViewMajor(pkg);
        String version = "?";
        try { version = getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Throwable ignore) {}
        return "Sahrae " + version
            + "\nDevice: " + Build.MANUFACTURER + " " + Build.MODEL
            + "\nAndroid: " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ")"
            + "\nWebView: " + pkg[0] + " " + wv;
    }

    /** Append a note to the report that the next launch will show. */
    private void recordIncident(String what) { appendNote(CRASH_FILE, what); }

    /**
     * A problem the app recovered from by itself. Not worth interrupting anyone
     * for — on a low-memory phone it can happen routinely — but kept, and
     * attached to the report if a real crash follows.
     */
    private void recordRecovery(String what) { appendNote(RECOVERY_FILE, what); }

    private static final String RECOVERY_FILE = "recoveries.txt";

    private void appendNote(String file, String what) {
        try {
            java.io.File f = new java.io.File(getFilesDir(), file);
            try (java.io.FileWriter w = new java.io.FileWriter(f, true)) {
                w.write(new java.util.Date() + "  " + what + "\n");
            }
        } catch (Throwable ignore) {}
    }

    /** Write any uncaught Java exception to disk before the default handler kills us. */
    private void installCrashRecorder() {
        final Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, error) -> {
            try {
                java.io.StringWriter sw = new java.io.StringWriter();
                error.printStackTrace(new java.io.PrintWriter(sw));
                String trace = sw.toString();
                if (trace.length() > 6000) trace = trace.substring(0, 6000);
                recordIncident("Crash on thread " + thread.getName() + ":\n" + trace);
            } catch (Throwable ignore) {}
            if (previous != null) previous.uncaughtException(thread, error);
        });
    }

    /**
     * Android 11+ keeps the reason for each of the app's past exits, including
     * the ones no Java handler can see: native crashes, the system killing it
     * for memory, "app not responding". Report an abnormal one once.
     */
    private void collectLastExitReason() {
        if (Build.VERSION.SDK_INT < 30) return;
        try {
            android.app.ActivityManager am = (android.app.ActivityManager) getSystemService(ACTIVITY_SERVICE);
            java.util.List<android.app.ApplicationExitInfo> exits = am.getHistoricalProcessExitReasons(getPackageName(), 0, 1);
            if (exits == null || exits.isEmpty()) return;
            android.app.ApplicationExitInfo last = exits.get(0);
            android.content.SharedPreferences prefs = getSharedPreferences(DIAG_PREFS, MODE_PRIVATE);
            if (prefs.getLong("lastExitSeen", 0) >= last.getTimestamp()) return;
            prefs.edit().putLong("lastExitSeen", last.getTimestamp()).apply();

            String reason;
            switch (last.getReason()) {
                case android.app.ApplicationExitInfo.REASON_CRASH: reason = "crashed (Java)"; break;
                case android.app.ApplicationExitInfo.REASON_CRASH_NATIVE: reason = "crashed (native code)"; break;
                case android.app.ApplicationExitInfo.REASON_ANR: reason = "stopped responding"; break;
                case android.app.ApplicationExitInfo.REASON_LOW_MEMORY:
                    // Routine for an app sitting in the background; only a
                    // problem if it happened on screen.
                    if (last.getImportance() > android.app.ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND) return;
                    reason = "was closed by Android to free memory"; break;
                case android.app.ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE: reason = "was closed for using too many resources"; break;
                case android.app.ApplicationExitInfo.REASON_INITIALIZATION_FAILURE: reason = "failed to start"; break;
                case android.app.ApplicationExitInfo.REASON_SIGNALED:
                    // The system kills background apps this way routinely; only
                    // worth reporting if it happened while the person was using it.
                    if (last.getImportance() > android.app.ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND) return;
                    reason = "was stopped by the system (signal " + last.getStatus() + ")"; break;
                default: return; // user closed it, app exited itself, update, etc.
            }
            String desc = last.getDescription();
            recordIncident("Previous session " + reason + (desc != null ? ": " + desc : ""));
        } catch (Throwable ignore) {}
    }

    /** If the last session ended badly, say so and offer to share the details. */
    private void offerIncidentReport() {
        final java.io.File f = new java.io.File(getFilesDir(), CRASH_FILE);
        if (!f.exists()) return;
        String body;
        try {
            byte[] bytes = new byte[(int) Math.min(f.length(), 12000)];
            try (java.io.FileInputStream in = new java.io.FileInputStream(f)) { int n = in.read(bytes); body = new String(bytes, 0, Math.max(n, 0), StandardCharsets.UTF_8); }
        } catch (Throwable t) {
            body = "(report unreadable)";
        }
        //noinspection ResultOfMethodCallIgnored
        f.delete();
        // Silent recoveries before the crash are often the lead-up to it.
        String recoveries = "";
        java.io.File rf = new java.io.File(getFilesDir(), RECOVERY_FILE);
        if (rf.exists()) {
            try {
                byte[] bytes = new byte[(int) Math.min(rf.length(), 4000)];
                try (java.io.FileInputStream in = new java.io.FileInputStream(rf)) { int n = in.read(bytes); recoveries = new String(bytes, 0, Math.max(n, 0), StandardCharsets.UTF_8); }
            } catch (Throwable ignore) {}
            //noinspection ResultOfMethodCallIgnored
            rf.delete();
        }
        final String report = deviceSummary() + "\n\n" + body
            + (recoveries.isEmpty() ? "" : "\nEarlier recoveries:\n" + recoveries);
        try {
            new android.app.AlertDialog.Builder(this)
                .setTitle("Sahrae closed unexpectedly")
                .setMessage("Sorry about that. Sahrae has recovered. If this keeps happening, tap Share and send the details to the Sahrae team so it can be fixed.")
                .setPositiveButton("Share details", (d, w) -> {
                    try {
                        android.content.Intent send = new android.content.Intent(android.content.Intent.ACTION_SEND);
                        send.setType("text/plain");
                        send.putExtra(android.content.Intent.EXTRA_SUBJECT, "Sahrae crash report");
                        send.putExtra(android.content.Intent.EXTRA_TEXT, report);
                        startActivity(android.content.Intent.createChooser(send, "Share crash details"));
                    } catch (Throwable ignore) {}
                })
                .setNegativeButton("Dismiss", null)
                .show();
        } catch (Throwable ignore) {}
    }

    // ── Breadcrumbs from the page (/__crumb) and the report a renderer loss
    //    produces. The report is shown on screen, so a screenshot of it says
    //    why the screen engine stopped on a phone no test device reproduces.
    private static final long sProcessStart = android.os.SystemClock.elapsedRealtime();
    private static final java.util.ArrayDeque<String> sCrumbs = new java.util.ArrayDeque<>();

    static void addCrumb(String stage, String heapMb) {
        if (stage == null) return;
        long t = (android.os.SystemClock.elapsedRealtime() - sProcessStart) / 1000;
        String line = "+" + t + "s " + stage + (heapMb != null ? " (js " + heapMb + " MB)" : "");
        synchronized (sCrumbs) {
            // Consecutive heartbeats collapse into the latest one.
            if (stage.equals("tick") && !sCrumbs.isEmpty() && sCrumbs.peekLast().contains(" tick")) sCrumbs.pollLast();
            sCrumbs.addLast(line);
            while (sCrumbs.size() > 12) sCrumbs.pollFirst();
        }
    }

    /** True between onResume and onPause: the person is looking at the app. */
    private static volatile boolean sOnScreen = false;

    // ── Music in other apps: a short timeline of what happened to the player
    //    while Sahrae was off screen. Profile → Music report shares it, so a song
    //    that stops on a phone no test device reproduces says where it stopped.
    private static final java.util.ArrayDeque<String> sBgLog = new java.util.ArrayDeque<>();

    static void bgLog(String what) {
        if (what == null) return;
        String t = new java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.US).format(new java.util.Date());
        synchronized (sBgLog) {
            sBgLog.addLast(t + "  " + (what.length() > 200 ? what.substring(0, 200) : what));
            while (sBgLog.size() > 100) sBgLog.pollFirst();
        }
    }

    private String bgReport() {
        StringBuilder b = new StringBuilder("Sahrae music report\n");
        b.append("Phone: ").append(Build.MANUFACTURER).append(' ').append(Build.MODEL)
         .append(", Android ").append(Build.VERSION.RELEASE).append('\n');
        if (Build.VERSION.SDK_INT >= 26) {
            try {
                android.content.pm.PackageInfo p = WebView.getCurrentWebViewPackage();
                if (p != null) b.append("Web engine: ").append(p.packageName).append(' ').append(p.versionName).append('\n');
            } catch (Throwable ignore) {}
        }
        try {
            android.os.PowerManager pm = (android.os.PowerManager) getSystemService(POWER_SERVICE);
            b.append("Battery saver: ").append(pm.isPowerSaveMode() ? "on" : "off");
            if (Build.VERSION.SDK_INT >= 23) {
                b.append(", battery optimisation for Sahrae: ")
                 .append(pm.isIgnoringBatteryOptimizations(getPackageName()) ? "off" : "on");
            }
            b.append('\n');
        } catch (Throwable ignore) {}
        if (Build.VERSION.SDK_INT >= 28) {
            try {
                android.app.ActivityManager am = (android.app.ActivityManager) getSystemService(ACTIVITY_SERVICE);
                b.append("Background use restricted: ").append(am.isBackgroundRestricted() ? "YES" : "no").append('\n');
            } catch (Throwable ignore) {}
        }
        b.append("Media service running: ").append(MediaPlaybackService.isRunning() ? "yes" : "no").append("\n\n");
        synchronized (sBgLog) {
            if (sBgLog.isEmpty()) b.append("Nothing recorded yet. Play a song, switch to another app for a minute, come back, then share this.");
            for (String l : sBgLog) b.append(l).append('\n');
        }
        return b.toString();
    }

    /** The page cannot see that Sahrae is off screen while it is kept awake: tell it. */
    private void tellPageAway(boolean away) {
        try {
            final WebView w = bridge != null ? bridge.getWebView() : null;
            if (w == null) return;
            w.evaluateJavascript("try{window.__sahraeAway=" + away + ";window.dispatchEvent(new Event('sahrae:away'))}catch(e){}", null);
        } catch (Throwable ignore) {}
    }

    // ── Music and podcasts outside the app (MediaPlaybackService) ──
    private static java.lang.ref.WeakReference<MainActivity> sSelf = new java.lang.ref.WeakReference<>(null);

    /**
     * A media button (earbuds, the notification, the lock screen, a car) for the
     * page's player: play, pause, next, prev, stop, or seek:<ms>.
     */
    static void mediaCommand(String cmd) {
        MainActivity a = sSelf.get();
        if (a == null || a.bridge == null || cmd == null) return;
        final WebView w = a.bridge.getWebView();
        if (w == null) return;
        String call;
        if (cmd.startsWith("seek:")) {
            long ms;
            try { ms = Long.parseLong(cmd.substring(5)); } catch (Throwable t) { return; }
            call = "seek(" + (ms / 1000.0) + ")";
        } else if (cmd.equals("play") || cmd.equals("pause") || cmd.equals("next") || cmd.equals("prev") || cmd.equals("stop")) {
            call = cmd + "()";
        } else {
            return;
        }
        final String js = "try{window.__sauti&&window.__sauti." + call + "}catch(e){}";
        w.post(() -> { try { w.evaluateJavascript(js, null); } catch (Throwable ignore) {} });
    }

    /**
     * While Sauti has a track loaded (playing or paused), the page carries on
     * as if on screen when Sahrae is not: its renderer keeps full priority, so
     * Android does not cut the sound for memory, and the WebView is not told
     * its window is hidden (SahraeWebView), which would make the web engine
     * pause the song. Held through pauses and track changes, so an earbud
     * press or the next song in the queue can still start; released when the
     * player is closed.
     */
    private void keepPlayerAwake(WebView view, boolean on) {
        if (view == null) return;
        boolean was = SahraeWebView.sKeepPlaying;
        SahraeWebView.sKeepPlaying = on;
        if (was != on) bgLog(on ? "Song loaded: the page stays awake off screen" : "Player closed: the page may sleep off screen");
        runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= 26) {
                try { view.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, !on); } catch (Throwable ignore) {}
            }
            // Closed from the notification while away: now the page may be hidden.
            if (was && !on && !sOnScreen) {
                try { view.dispatchWindowVisibilityChanged(View.GONE); } catch (Throwable ignore) {}
            }
        });
    }

    private static int intParam(Uri u, String name) {
        try { return Integer.parseInt(u.getQueryParameter(name)); } catch (Throwable t) { return 0; }
    }

    // ── Sauti DJ's voice ─────────────────────────────────────────────────────
    // Made on first use, on the main thread; a line asked for before it is ready waits for it.
    private android.speech.tts.TextToSpeech tts;
    private volatile boolean ttsReady = false;
    private volatile boolean ttsMissing = false;
    private String ttsPending;

    private void djSpeak(String line) {
        if (ttsMissing) return;
        if (tts == null) {
            ttsPending = line;
            tts = new android.speech.tts.TextToSpeech(getApplicationContext(), status -> {
                if (status != android.speech.tts.TextToSpeech.SUCCESS) {
                    ttsMissing = true;
                    bgLog("DJ voice: this phone has no text-to-speech");
                    return;
                }
                ttsReady = true;
                try {
                    int lang = tts.setLanguage(java.util.Locale.UK);
                    if (lang < 0) tts.setLanguage(java.util.Locale.ENGLISH);
                    tts.setSpeechRate(1.03f);
                    tts.setAudioAttributes(new android.media.AudioAttributes.Builder()
                        .setUsage(android.media.AudioAttributes.USAGE_MEDIA)
                        .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build());
                } catch (Throwable ignore) {}
                String waiting = ttsPending;
                ttsPending = null;
                if (waiting != null) tts.speak(waiting, android.speech.tts.TextToSpeech.QUEUE_FLUSH, null, "dj");
            });
            return;
        }
        if (ttsReady) tts.speak(line, android.speech.tts.TextToSpeech.QUEUE_FLUSH, null, "dj");
        else ttsPending = line;
    }

    @Override
    public void onDestroy() {
        // The page is going with the app: nothing is left to play.
        try { MediaPlaybackService.stop(getApplicationContext()); } catch (Throwable ignore) {}
        AudioFx.release();
        try { if (tts != null) { tts.stop(); tts.shutdown(); } } catch (Throwable ignore) {}
        tts = null;
        super.onDestroy();
    }
    /** The renderer went while the app was in the background: reload on return. */
    private boolean reloadOnReturn = false;

    static boolean onScreen() { return sOnScreen; }
    /** An update is opening other pages (openPages). */
    private static volatile boolean sSwapping = false;

    /** Open other pages: a folder an update unpacked, or (null) the ones in the APK. */
    void openPages(String dir) {
        // The "leave this page?" guard below refuses every departure; this one is ours.
        sSwapping = true;
        bridge.getWebView().postDelayed(() -> sSwapping = false, 15000);
        try {
            // The player helper of the pages being opened, before they load.
            if (sFrameHelper) installPlayerHelper(bridge.getWebView(), dir);
            if (dir == null) bridge.setServerAssetPath(Bridge.DEFAULT_WEB_ASSET_DIR);
            else bridge.setServerBasePath(dir);
        } catch (Throwable ignore) {}
    }

    @Override
    public void onResume() {
        super.onResume();
        Updater.onResume();
        sOnScreen = true;
        bgLog("Sahrae back on screen");
        tellPageAway(false);
        if (reloadOnReturn) {
            reloadOnReturn = false;
            recreate();
        }
    }

    @Override
    public void onPause() {
        sOnScreen = false;
        bgLog("Sahrae left the screen" + (SahraeWebView.sKeepPlaying ? " (song loaded)" : ""));
        tellPageAway(true);
        super.onPause();
    }

    @Override
    public void onStop() {
        bgLog("Sahrae is in the background (another app, or the screen is locked)");
        super.onStop();
    }

    private static String priorityName(int p) {
        switch (p) {
            case WebView.RENDERER_PRIORITY_WAIVED: return "waived (treated as background)";
            case WebView.RENDERER_PRIORITY_BOUND: return "bound";
            case WebView.RENDERER_PRIORITY_IMPORTANT: return "important (foreground)";
            default: return String.valueOf(p);
        }
    }

    /** What is known at the moment the screen engine went. */
    private String lossReport(android.webkit.RenderProcessGoneDetail detail, boolean onScreen) {
        StringBuilder b = new StringBuilder();
        boolean crashed = detail != null && detail.didCrash();
        b.append("Screen engine ").append(crashed ? "CRASHED" : "was ENDED by Android (not a crash)");
        if (detail != null && Build.VERSION.SDK_INT >= 26) {
            b.append("\nIts priority then: ").append(priorityName(detail.rendererPriorityAtExit()));
        }
        b.append("\nSahrae on screen: ").append(onScreen ? "yes" : "no (in the background)");
        b.append("\nRunning for: ").append((android.os.SystemClock.elapsedRealtime() - sProcessStart) / 1000).append(" s");
        try {
            android.app.ActivityManager am = (android.app.ActivityManager) getSystemService(ACTIVITY_SERVICE);
            android.app.ActivityManager.MemoryInfo mi = new android.app.ActivityManager.MemoryInfo();
            am.getMemoryInfo(mi);
            b.append("\nPhone memory: ").append(mi.totalMem >> 20).append(" MB, free ")
             .append(mi.availMem >> 20).append(" MB").append(mi.lowMemory ? " (LOW)" : "");
            android.os.Debug.MemoryInfo dm = new android.os.Debug.MemoryInfo();
            android.os.Debug.getMemoryInfo(dm);
            b.append("\nSahrae itself: ").append(dm.getTotalPss() >> 10).append(" MB");
        } catch (Throwable ignore) {}
        b.append("\nLast steps:");
        synchronized (sCrumbs) {
            if (sCrumbs.isEmpty()) b.append(" none reported (it went before the page started)");
            for (String c : sCrumbs) b.append("\n  ").append(c);
        }
        return b.toString();
    }

    private void shareText(String subject, String text) {
        try {
            android.content.Intent send = new android.content.Intent(android.content.Intent.ACTION_SEND);
            send.setType("text/plain");
            send.putExtra(android.content.Intent.EXTRA_SUBJECT, subject);
            send.putExtra(android.content.Intent.EXTRA_TEXT, text);
            startActivity(android.content.Intent.createChooser(send, "Share details"));
        } catch (Throwable ignore) {}
    }

    /**
     * The main WebView's renderer is gone. Returning true from
     * onRenderProcessGone already stopped Android closing the app; here the
     * screen comes back.
     *
     * In the background this is routine (Android ends the screen engine of apps
     * nobody is looking at), so it is not counted: the app reloads when the
     * person returns. On screen, it reloads at once, in the lighter layout from
     * then on. Only a third loss within a minute stops reloading, and then the
     * report is shown rather than a guess about the cause.
     */
    private void onMainRendererGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
        final boolean onScreen = sOnScreen;
        final String report = lossReport(detail, onScreen);
        bgLog(report.split("\n")[0]);
        recordRecovery(report.replace('\n', '|'));
        try {
            getSharedPreferences(DIAG_PREFS, MODE_PRIVATE).edit()
                .putBoolean("liteForced", true)
                .putBoolean("safeGraphics", true)
                .apply();
        } catch (Throwable ignore) {}
        try {
            ViewGroup parent = (ViewGroup) view.getParent();
            if (parent != null) parent.removeView(view);
            view.destroy();
        } catch (Throwable ignore) {}

        if (!onScreen) {
            reloadOnReturn = true;
            return;
        }

        long now = System.currentTimeMillis();
        int recent;
        synchronized (sRendererLosses) {
            while (!sRendererLosses.isEmpty() && now - sRendererLosses.peekFirst() > 60_000) sRendererLosses.pollFirst();
            sRendererLosses.addLast(now);
            recent = sRendererLosses.size();
        }
        if (recent < 3) {
            recreate();
            return;
        }
        final String full = deviceSummary() + "\n\n" + report;
        try {
            android.widget.TextView body = new android.widget.TextView(this);
            body.setText("Sahrae's screen stopped " + recent + " times in a minute, so it has paused reloading.\n\n"
                + "Tap Try again to reload it. If it stops again, tap Share details and send the report: "
                + "it records exactly how it stopped.\n\n" + full);
            body.setTextIsSelectable(true);
            body.setTextSize(13);
            int pad = (int) (20 * getResources().getDisplayMetrics().density);
            body.setPadding(pad, pad / 2, pad, 0);
            android.widget.ScrollView scroll = new android.widget.ScrollView(this);
            scroll.addView(body);
            new android.app.AlertDialog.Builder(this)
                .setTitle("Sahrae's screen stopped")
                .setView(scroll)
                .setCancelable(false)
                .setPositiveButton("Try again", (d, w) -> {
                    synchronized (sRendererLosses) { sRendererLosses.clear(); }
                    recreate();
                })
                .setNegativeButton("Share details", (d, w) -> {
                    synchronized (sRendererLosses) { sRendererLosses.clear(); }
                    reloadOnReturn = true;
                    shareText("Sahrae screen report", full);
                })
                .show();
        } catch (Throwable t) {
            recreate();
        }
    }

    /**
     * Last resort when the app cannot start at all.
     *
     * Everything the app shows lives in a WebView, and creating one fails
     * outright on a phone where Android System WebView is disabled, missing, or
     * mid-update. That failure happens inside Capacitor's own onCreate, before
     * any Sahrae screen exists, so the app simply vanished the instant it was
     * tapped, with nothing on screen and nothing to send anyone. This replaces
     * that with a plain native screen that names the cause and can share it.
     */
    private void showStartupFailure(Throwable error) {
        String kind = String.valueOf(error);
        boolean webViewMissing = kind.contains("WebView") || kind.contains("webview");
        String advice = webViewMissing
            ? "Sahrae draws its screens with Android System WebView, and this phone cannot start it.\n\n"
              + "Open Settings, then Apps, find \"Android System WebView\" (and \"Chrome\"), and make sure both are enabled and updated in the Play Store. Then open Sahrae again."
            : "Sahrae could not start on this phone.\n\nTap Share details and send the report so this can be fixed.";

        java.io.StringWriter sw = new java.io.StringWriter();
        error.printStackTrace(new java.io.PrintWriter(sw));
        final String report = deviceSummary() + "\n\nStart-up failure:\n" + sw;
        recordIncident("Start-up failure:\n" + sw);

        try {
            android.widget.LinearLayout root = new android.widget.LinearLayout(this);
            root.setOrientation(android.widget.LinearLayout.VERTICAL);
            root.setBackgroundColor(0xFF09090B);
            int pad = (int) (24 * getResources().getDisplayMetrics().density);
            root.setPadding(pad, pad * 3, pad, pad);

            android.widget.TextView title = new android.widget.TextView(this);
            title.setText("SAHRAE");
            title.setTextColor(0xFFFBBF24);
            title.setTextSize(24);
            root.addView(title);

            android.widget.TextView body = new android.widget.TextView(this);
            body.setText(advice);
            body.setTextColor(0xFFF5F5F7);
            body.setTextSize(15);
            body.setPadding(0, pad, 0, pad);
            root.addView(body);

            android.widget.Button share = new android.widget.Button(this);
            share.setText("Share details");
            share.setOnClickListener(v -> {
                try {
                    android.content.Intent send = new android.content.Intent(android.content.Intent.ACTION_SEND);
                    send.setType("text/plain");
                    send.putExtra(android.content.Intent.EXTRA_SUBJECT, "Sahrae cannot start");
                    send.putExtra(android.content.Intent.EXTRA_TEXT, report);
                    startActivity(android.content.Intent.createChooser(send, "Share details"));
                } catch (Throwable ignore) {}
            });
            root.addView(share);

            if (webViewMissing) {
                android.widget.Button fix = new android.widget.Button(this);
                fix.setText("Open Play Store");
                fix.setOnClickListener(v -> {
                    try {
                        startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW,
                            Uri.parse("market://details?id=com.google.android.webview")));
                    } catch (Throwable noStore) {
                        try {
                            startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW,
                                Uri.parse("https://play.google.com/store/apps/details?id=com.google.android.webview")));
                        } catch (Throwable ignore) {}
                    }
                });
                root.addView(fix);
            }

            android.widget.ScrollView scroller = new android.widget.ScrollView(this);
            scroller.addView(root);
            setContentView(scroller);
        } catch (Throwable ignore) {
            // Even the fallback screen failed: a toast is better than silence.
            try { Toast.makeText(this, "Sahrae cannot start on this phone.", Toast.LENGTH_LONG).show(); } catch (Throwable ignore2) {}
        }
    }

    private boolean firstPaintSeen = false;

    /** The first screen is drawn: only now load the EasyList rules, so they never compete with start-up. */
    private void onFirstPaint(WebView webView) {
        if (firstPaintSeen) return;
        firstPaintSeen = true;
        loadEasyListAsync();
    }

    /** Works out sAgent and hands it to Capacitor, which sets it before the first page loads. */
    private void nameItself() {
        try {
            String own = android.webkit.WebSettings.getDefaultUserAgent(getApplicationContext());
            if (own == null || !own.contains("Chrome/")) return;
            own = own.replaceAll(" Build/[^;)]*", "").replace("; wv)", ")").replaceAll(" Version/[0-9.]+", "");
            if (!own.contains(" Mobile ")) own = own.replace(" Safari/", " Mobile Safari/"); // a TV: the players' touch layout, as before
            com.getcapacitor.CapConfig c = com.getcapacitor.CapConfig.loadDefault(getApplicationContext());
            java.lang.reflect.Field f = com.getcapacitor.CapConfig.class.getDeclaredField("overriddenUserAgentString");
            f.setAccessible(true);
            f.set(c, own);
            this.config = c;
            sAgent = own;
        } catch (Throwable ignore) {
            // capacitor.config.ts overrideUserAgent, the same fallback name.
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        installCrashRecorder();
        collectLastExitReason();
        // Said outright: starting the web view this early left Android's own title bar on, over the page.
        try { requestWindowFeature(android.view.Window.FEATURE_NO_TITLE); } catch (Throwable ignore) {}
        nameItself();
        // Pages an update brought (Updater.java); without one, the pages in the APK.
        String pages = Updater.pagesAtStart(getApplicationContext());
        if (pages != null) bridgeBuilder.setServerPath(new com.getcapacitor.ServerPath(com.getcapacitor.ServerPath.PathType.BASE_PATH, pages));
        try {
            super.onCreate(savedInstanceState);
        } catch (Throwable startupFailure) {
            showStartupFailure(startupFailure);
            return;
        }
        // Capacitor can return from onCreate without a usable WebView on a phone
        // whose WebView provider is being updated. Everything below would then
        // throw, so stop here with something on screen instead.
        if (this.bridge == null || this.bridge.getWebView() == null) {
            showStartupFailure(new IllegalStateException("No WebView after start-up (provider missing, disabled or updating)"));
            return;
        }

        // An outdated system WebView cannot run the app at all, and the result is
        // a silent white screen that looks exactly like "the app doesn't open".
        warnIfWebViewTooOld();
        offerIncidentReport();

        // Fold the large bundled ad/tracker blocklist in off the UI thread.
        loadBundledBlocklistAsync();

        final Bridge bridge = this.bridge;
        final WebView webView = bridge.getWebView();
        sSelf = new java.lang.ref.WeakReference<>(this);
        // Never wait forever on a page that does not report its first paint.
        webView.postDelayed(() -> onFirstPaint(webView), 20000);

        // In-app downloads: a file the WebView is asked to download is saved into
        // the app's own storage and listed on the Downloads screen via /__dllist.
        webView.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) -> {
            try {
                DownloadStore.enqueue(getApplicationContext(), url, userAgent, contentDisposition, mimetype);
                runOnUiThread(() -> Toast.makeText(
                    getApplicationContext(), "Saving to your in-app Downloads…", Toast.LENGTH_SHORT).show());
            } catch (Throwable t) {
                runOnUiThread(() -> Toast.makeText(
                    getApplicationContext(), "Couldn't start the download.", Toast.LENGTH_SHORT).show());
            }
        });

        // ── L1 + L1.5 + L2 — custom WebViewClient
        webView.setWebViewClient(new BridgeWebViewClient(bridge) {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (request != null && request.getUrl() != null) {
                    String host = request.getUrl().getHost();

                    // HLS proxy — premium live-sports streams (DaddyLive/world-proxifier)
                    // are fetched here from the device with the right headers and
                    // re-served same-origin, so they play despite CORS / referer locks.
                    String path = request.getUrl().getPath();
                    if (path != null && path.startsWith("/__") && "localhost".equals(host)) {
                        // The bridge is private to our own page. An embed iframe
                        // reaching it would be an open proxy on the user's network.
                        if (!isFirstPartyBridgeCall(request)) return bridgeForbidden();
                        Uri u = request.getUrl();
                        if (path.startsWith("/__hlsproxy")) {
                            WebResourceResponse proxied = hlsProxy(u);
                            if (proxied != null) return proxied;
                        } else if (path.startsWith("/__embed2m3u8")) {
                            // Sports stream resolver (IP-locked embeds resolved on the phone).
                            WebResourceResponse r = embedResolve(u);
                            if (r != null) return r;
                        } else if (path.startsWith("/__filmstream")) {
                            // Films and episodes in Sahrae's own player, without the provider's page.
                            return filmResolve(u);
                        } else if (path.startsWith("/__ytaudio")) {
                            // Song downloads: the audio stream of a YouTube track.
                            return ytAudioResolve(u);
                        } else if (path.startsWith("/__ddfetch")) {
                            // Download bytes / feeds the page cannot fetch itself (CORS).
                            WebResourceResponse r = passthroughFetch(u);
                            if (r != null) return r;
                        } else if (path.startsWith("/__dllist")) {
                            return DownloadStore.json(DownloadStore.listJson(getApplicationContext()));
                        } else if (path.startsWith("/__dlremove")) {
                            try { DownloadStore.remove(getApplicationContext(), Long.parseLong(u.getQueryParameter("id"))); } catch (Throwable ignore) {}
                            return DownloadStore.json("{\"ok\":true}");
                        } else if (path.startsWith("/__dltitle")) {
                            DownloadStore.setPendingTitle(u.getQueryParameter("t"));
                            return DownloadStore.json("{\"ok\":true}");
                        } else if (path.startsWith("/__tap")) {
                            // A TV remote's OK on a stream site's player. The play button is
                            // inside another site's frame, which a D-pad cannot reach, so the
                            // page asks for a real tap at that point (fractions of the page).
                            try {
                                final float fx = Float.parseFloat(u.getQueryParameter("fx"));
                                final float fy = Float.parseFloat(u.getQueryParameter("fy"));
                                if (fx >= 0f && fx <= 1f && fy >= 0f && fy <= 1f) runOnUiThread(() -> tapAt(view, fx, fy));
                            } catch (Throwable ignore) {}
                            return DownloadStore.json("{\"ok\":true}");
                        } else if (path.startsWith("/__bgaudio")) {
                            // What Sauti is playing, for the notification, lock screen and earbuds.
                            if ("1".equals(u.getQueryParameter("on"))) {
                                boolean playing = "1".equals(u.getQueryParameter("playing"));
                                long pos = 0, dur = 0;
                                try { pos = Long.parseLong(u.getQueryParameter("pos")); } catch (Throwable ignore) {}
                                try { dur = Long.parseLong(u.getQueryParameter("dur")); } catch (Throwable ignore) {}
                                MediaPlaybackService.update(getApplicationContext(),
                                    u.getQueryParameter("title"), u.getQueryParameter("artist"), u.getQueryParameter("art"),
                                    playing, pos, dur);
                                keepPlayerAwake(view, true);
                                AudioFx.playing(playing);
                            } else {
                                MediaPlaybackService.stop(getApplicationContext());
                                keepPlayerAwake(view, false);
                                AudioFx.playing(false);
                            }
                            return DownloadStore.json("{\"ok\":true}");
                        } else if (path.startsWith("/__eq")) {
                            // The equaliser's settings; the answer says whether this phone can apply them.
                            int[] gains = new int[5];
                            for (int i = 0; i < 5; i++) gains[i] = intParam(u, "b" + i);
                            AudioFx.set("1".equals(u.getQueryParameter("on")), gains, intParam(u, "bass"), intParam(u, "virt"), intParam(u, "loud"), intParam(u, "treble"), intParam(u, "boost"));
                            return DownloadStore.json("{\"ok\":true,\"fx\":" + AudioFx.capable() + "}");
                        } else if (path.startsWith("/__tts")) {
                            // Sauti DJ's voice (src/services/dj.ts): the phone's own text-to-speech.
                            if ("1".equals(u.getQueryParameter("stop"))) {
                                runOnUiThread(() -> { try { if (tts != null) tts.stop(); } catch (Throwable ignore) {} });
                                return DownloadStore.json("{\"ok\":true}");
                            }
                            final String djLine = u.getQueryParameter("text");
                            if (djLine == null || djLine.trim().isEmpty() || ttsMissing) return DownloadStore.json("{\"ok\":false}");
                            runOnUiThread(() -> djSpeak(djLine.length() > 400 ? djLine.substring(0, 400) : djLine));
                            return DownloadStore.json("{\"ok\":true}");
                        } else if (path.startsWith("/__bglog")) {
                            // The music report: lines from the page, or the whole report to share.
                            String add = u.getQueryParameter("add");
                            if (add != null) { bgLog(add); return DownloadStore.json("{\"ok\":true}"); }
                            final String report = bgReport();
                            if ("1".equals(u.getQueryParameter("share"))) {
                                runOnUiThread(() -> shareText("Sahrae music report", report));
                                return DownloadStore.json("{\"ok\":true}");
                            }
                            return new WebResourceResponse("text/plain", "utf-8",
                                new java.io.ByteArrayInputStream(report.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
                        } else if (path.startsWith("/__player")) {
                            sPlayerOpen = "1".equals(u.getQueryParameter("open"));
                            sMenuHandled = false;
                            return DownloadStore.json("{\"ok\":true}");
                        } else if (path.startsWith("/__quality")) {
                            try {
                                int fl = Integer.parseInt(u.getQueryParameter("floor"));
                                sQualityFloor = (fl == 0 || fl == 720 || fl == 1080) ? fl : 720;
                            } catch (Throwable ignore) {}
                            // Sent again whenever the player loads a new server or episode: its menu is new too.
                            sMenuHandled = false;
                            return DownloadStore.json("{\"ok\":true,\"floor\":" + sQualityFloor + "}");
                        } else if (path.startsWith("/__datasaver")) {
                            sDataSaver = "1".equals(u.getQueryParameter("on"));
                            return DownloadStore.json("{\"ok\":true,\"on\":" + sDataSaver + "}");
                        } else if (path.startsWith("/__remind")) {
                            // A kick-off reminder. Android 13+ asks the viewer once.
                            boolean ok = false;
                            try {
                                int id = Integer.parseInt(u.getQueryParameter("id"));
                                long at = Long.parseLong(u.getQueryParameter("at"));
                                String title = u.getQueryParameter("title");
                                String text = u.getQueryParameter("text");
                                if (title != null && title.length() > 120) title = title.substring(0, 120);
                                if (text != null && text.length() > 160) text = text.substring(0, 160);
                                ok = KickoffReminder.schedule(getApplicationContext(), id, at, title, text);
                                if (ok && Build.VERSION.SDK_INT >= 33
                                    && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
                                    runOnUiThread(() -> {
                                        try { requestPermissions(new String[] { "android.permission.POST_NOTIFICATIONS" }, 7301); } catch (Throwable ignore) {}
                                    });
                                }
                            } catch (Throwable ignore) {}
                            return DownloadStore.json("{\"ok\":" + ok + "}");
                        } else if (path.startsWith("/__unremind")) {
                            try { KickoffReminder.cancel(getApplicationContext(), Integer.parseInt(u.getQueryParameter("id"))); } catch (Throwable ignore) {}
                            return DownloadStore.json("{\"ok\":true}");
                        } else if (path.startsWith("/__embedhosts")) {
                            int n = addEmbedHosts(u.getQueryParameter("h"));
                            return DownloadStore.json("{\"ok\":true,\"added\":" + n + "}");
                        } else if (path.startsWith("/__update")) {
                            // Updates from inside the app (Updater.java, src/services/updates.ts).
                            return DownloadStore.json(Updater.bridge(MainActivity.this, u));
                        } else if (path.startsWith("/__traffic")) {
                            // Bytes this app has received since the phone started: the page
                            // takes the difference over a viewing to show what it cost.
                            long rx = TrafficStats.getUidRxBytes(Process.myUid());
                            return DownloadStore.json("{\"rx\":" + rx + "}");
                        } else if (path.startsWith("/__immersive")) {
                            if ("1".equals(u.getQueryParameter("on"))) enterImmersiveFullscreen();
                            else exitImmersiveFullscreen();
                            return DownloadStore.json("{\"ok\":true}");
                        } else if (path.startsWith("/__crumb")) {
                            addCrumb(u.getQueryParameter("s"), u.getQueryParameter("h"));
                            return DownloadStore.json("{\"ok\":true}");
                        } else if (path.startsWith("/__openext")) {
                            // A movie download page, opened in the browser. Allow-listed hosts only.
                            openDownloadUrl(u.getQueryParameter("url"));
                            return DownloadStore.json("{\"ok\":true}");
                        }
                    }

                    // Any other /__ path is a bridge this shell does not have (the web
                    // app also calls /__eq, /__bgsync, ...). Without this the
                    // local server answers with the app's own index.html and a 200, so the
                    // app would parse a web page as a podcast feed instead of falling
                    // back to a direct request the way the PWA does.
                    if (path != null && path.startsWith("/__") && "localhost".equals(host)) {
                        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                            new HashMap<String, String>(), new ByteArrayInputStream(new byte[0]));
                    }

                    // L1 — network blocklist
                    if (isAdHost(host)) return blockedResponse();

                    // L1.2 — EasyList (domain rules + rule matching), the mechanism
                    // Brave and uBlock use: it can stop an ad script served from a
                    // streaming provider's own domain without touching the player.
                    // Only what a third-party frame loads is filtered. Our own page's
                    // requests (catalog, posters, sign-in, fonts) never are, and a
                    // request whose initiator is unknown is left alone.
                    String initiator = initiatorHost(request);
                    if (initiator != null && !isLocalAppHost(initiator) && !isPlayerTraffic(initiator, host, request.getUrl())) {
                        if (isEasyListHost(host) && !isExceptedByRule(request, host)) return blockedResponse();
                        if (isAdByRule(request, host)) return blockedResponse();
                    }

                    // A movie player fetching its video: tell the page (proof the
                    // server works), and set its quality menu (Data Saver cap or
                    // HD floor) the first time it asks for one.
                    if (sPlayerOpen && initiator != null && !isLocalAppHost(initiator) && isVideoFetch(request.getUrl())) {
                        signalStream(view);
                        if ((sDataSaver || sQualityFloor > 0) && !sMenuHandled) {
                            String p = request.getUrl().getPath();
                            if (p != null && (p.toLowerCase().contains(".m3u8") || p.toLowerCase().endsWith(".mpd"))) {
                                WebResourceResponse capped = dataSaverPlaylist(request);
                                if (capped != null) return capped;
                            }
                        }
                    }

                    // L1.5 — DOM-level eradication: rewrite embed HTML documents,
                    // injecting the anti-popup shim inside the hostile iframe.
                    WebResourceResponse rewritten = maybeRewriteEmbedHtml(request, host);
                    if (rewritten != null) return rewritten;
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (request != null && request.getUrl() != null) {
                    String host = request.getUrl().getHost();

                    // L1 again at navigation time
                    if (isAdHost(host)) return true;

                    if (request.isForMainFrame()) {
                        // L2 — top-frame navigation whitelist. The embeds must NEVER
                        // replace our shell, so embed hosts are deliberately NOT trusted
                        // here — only the real app/auth hosts are.
                        if (!isTrustedMainFrameHost(host)) {
                            // Try Capacitor's external-intent handling first (target="_blank"
                            // to a real external app, custom schemes, etc.)
                            boolean handledByBridge = super.shouldOverrideUrlLoading(view, request);
                            if (handledByBridge) return true;
                            // Bridge wouldn't intercept this — that means it would replace
                            // our app shell with whatever the iframe asked for. Refuse.
                            return true;
                        }
                    } else {
                        // L2.5 — sub-frame (iframe) popunder / on-click redirect killer.
                        //
                        // The embeds plant ad redirects that fire SYNCHRONOUSLY on your
                        // tap (they need the user gesture to dodge popup blockers) and
                        // navigate an iframe to a fresh ad host. The actual video plays
                        // *in place* via media/XHR requests — NOT via a frame navigation —
                        // so refusing gesture-driven frame navigations to anything that
                        // isn't a known embed/trusted host kills the ad while leaving
                        // playback untouched. Non-gesture frame loads (the player wiring
                        // up its own CDN iframes during page load) are always allowed.
                        boolean okHost = isTrustedMainFrameHost(host) || isEmbedHost(host);
                        if (!okHost && request.hasGesture()) {
                            return true; // refuse the on-click ad redirect
                        }
                    }
                }
                return super.shouldOverrideUrlLoading(view, request);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                // Release the loading screen once this state is actually on screen.
                if (!firstPaintSeen) {
                    if (Build.VERSION.SDK_INT >= 23) {
                        view.postVisualStateCallback(1, new WebView.VisualStateCallback() {
                            @Override public void onComplete(long requestId) { onFirstPaint(view); }
                        });
                    } else {
                        view.postDelayed(() -> onFirstPaint(view), 500);
                    }
                }
                // L4 — only inject into the top frame (this callback only fires there)
                view.evaluateJavascript(ANTI_POPUP_SHIM, null);

                // What this shell can do for the page: signal a player's video
                // fetches (as proof only: 'streams' stays unset, because a player
                // with disguised segment names would look silent and be switched
                // away from while playing), measure data used, cap video quality.
                view.evaluateJavascript(
                    "window.__sahraeCaps=Object.assign(window.__sahraeCaps||{},{mediaSignal:true,media:true,traffic:true,dataSaver:true,embedHosts:true,reminders:true,quality:true,filmStream:true,tap:true" + (sFrameHelper ? ",frameKick:true" : "") + "});"
                    + "window.dispatchEvent(new Event('sahrae:caps'))", null);

                // This phone has lost its screen engine before: flatten the heavy
                // compositing. `low-gfx` is the switch the app's graphics tier uses,
                // and the localStorage flag keeps it on from the next launch.
                boolean safe = false;
                try { safe = getSharedPreferences(DIAG_PREFS, MODE_PRIVATE).getBoolean("safeGraphics", false); } catch (Throwable ignore) {}
                if (safe) {
                    view.evaluateJavascript(
                        "document.documentElement.classList.add('low-gfx');"
                        + "try{localStorage.setItem('sahrae.gfx.safe.v1','1')}catch(e){}", null);
                }

                // Lite mode on a small phone. The page can only guess at memory
                // (navigator.deviceMemory rounds to a power of two); here we know.
                boolean liteForced = false;
                try { liteForced = getSharedPreferences(DIAG_PREFS, MODE_PRIVATE).getBoolean("liteForced", false); } catch (Throwable ignore) {}
                if (liteForced || isSmallMemoryDevice()) {
                    view.evaluateJavascript(
                        "document.documentElement.classList.add('lite');"
                        + "try{localStorage.setItem('sahrae.lite.v1','1')}catch(e){}", null);
                }
            }

            // The screen engine (renderer) was closed for memory or crashed.
            // Returning true stops Android killing the whole app; we reload instead.
            @Override
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                onMainRendererGone(view, detail);
                return true;
            }
        });

        // ── L3 — refuse every JS popup at the WebView level.
        // IMPORTANT: subclass Capacitor's BridgeWebChromeClient instead of
        // replacing it with a bare WebChromeClient — the bridge client provides
        // onShowCustomView/onHideCustomView (HTML5 fullscreen), the file chooser,
        // permission prompts, etc. A bare client silently breaks fullscreen.
        webView.setWebChromeClient(new BridgeWebChromeClient(bridge) {
            /** No page or embed gets the camera or microphone: the app has no feature that uses them. */
            @Override
            public void onPermissionRequest(final android.webkit.PermissionRequest request) {
                try { request.deny(); } catch (Throwable ignore) {}
            }

            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog,
                                          boolean isUserGesture, Message resultMsg) {
                return false;
            }

            // ── Kill the embeds' JS dialog spam.
            // The "Confirm Navigation / Changes you made may not be saved" box is
            // a beforeunload dialog the ad fires to interrupt you — always cancel
            // it so it never appears. alert()/confirm()/prompt() are suppressed
            // when they come from an embed (non-localhost) frame, but still allowed
            // from our own app UI (localhost) so legitimate messages work.
            @Override
            public boolean onJsBeforeUnload(WebView view, String url, String message, JsResult result) {
                if (sSwapping) { result.confirm(); return true; } // our own pages are being replaced
                result.cancel(); // stay on the page, show nothing
                return true;
            }

            @Override
            public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
                if (isLocalAppHost(uriHost(url))) return super.onJsAlert(view, url, message, result);
                result.cancel();
                return true;
            }

            @Override
            public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
                if (isLocalAppHost(uriHost(url))) return super.onJsConfirm(view, url, message, result);
                result.cancel();
                return true;
            }

            @Override
            public boolean onJsPrompt(WebView view, String url, String message,
                                      String defaultValue, JsPromptResult result) {
                if (isLocalAppHost(uriHost(url))) {
                    return super.onJsPrompt(view, url, message, defaultValue, result);
                }
                result.cancel();
                return true;
            }

            // ── Edge-to-edge fullscreen (fill the screen like Netflix).
            // Capacitor adds the fullscreen view but leaves the status / nav
            // bars showing and doesn't draw under the notch — that's the grey
            // bar at the top. We hide the system bars (immersive) and extend
            // under the display cutout while a video is fullscreen, then undo
            // it when fullscreen ends.
            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (sPlayerOpen) {
                    // A movie/series provider asked for full screen from inside
                    // its iframe. Shown as asked, it would cover Sahrae's player
                    // bar (and some providers leave it on pause, so the bar
                    // flickered). Decline it and let the player itself fill the
                    // screen instead, bar included, with the system bars hidden.
                    webView.post(() -> { try { callback.onCustomViewHidden(); } catch (Throwable ignore) {} });
                    enterImmersiveFullscreen();
                    webView.post(() -> webView.evaluateJavascript(
                        "window.__sahraePlayerFullscreen&&window.__sahraePlayerFullscreen(true)", null));
                    return;
                }
                fsCallback = callback;
                inFullscreen = true;
                super.onShowCustomView(view, callback);
                enterImmersiveFullscreen();
            }

            @Override
            public void onHideCustomView() {
                inFullscreen = false;
                fsCallback = null;
                super.onHideCustomView();
                exitImmersiveFullscreen();
            }
        });

        // ── L5 — low-level lockdown
        webView.getSettings().setAllowFileAccessFromFileURLs(false);
        webView.getSettings().setAllowUniversalAccessFromFileURLs(false);
        webView.getSettings().setSupportMultipleWindows(false);
        webView.getSettings().setJavaScriptCanOpenWindowsAutomatically(false);
        webView.getSettings().setSafeBrowsingEnabled(true);

        // ── Single-tap playback: don't demand a fresh user gesture for every
        //    <video>, so a movie/sport starts on the first tap instead of 3-4.
        //    (The clean Chrome user-agent that gets embeds to play is set in
        //    capacitor.config.ts via overrideUserAgent, applied at WebView init.)
        webView.getSettings().setMediaPlaybackRequiresUserGesture(false);
        // Dynamic type (owner, 2026-12-08: "the font dynamic for the whole platform"): on a
        // phone the text follows the size chosen in Android's own settings, as a native app's
        // does, held between 85% and 130% so the largest setting cannot break a layout. A TV
        // keeps its own 10-foot scale (index.css, html.tv-mode).
        try {
            android.app.UiModeManager ui = (android.app.UiModeManager) getSystemService(UI_MODE_SERVICE);
            boolean tvUi = ui != null && ui.getCurrentModeType() == android.content.res.Configuration.UI_MODE_TYPE_TELEVISION;
            float scale = getResources().getConfiguration().fontScale;
            webView.getSettings().setTextZoom(tvUi ? 100 : Math.round(Math.max(0.85f, Math.min(1.3f, scale)) * 100));
        } catch (Throwable ignored) { /* the WebView's own default */ }
        installFrameHelper(webView);

        // Allow drawing under the display cutout ONCE, up front. Toggling this
        // per fullscreen-transition forced a full window relayout each time,
        // which is what caused the lag when exiting fullscreen. Setting it once
        // means enter/exit only flips the lightweight system-UI flags.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
    }

    /** A finger tap at (fx, fy), as fractions of the WebView: down, then up 60 ms later. */
    private static void tapAt(WebView v, float fx, float fy) {
        try {
            final float x = fx * v.getWidth();
            final float y = fy * v.getHeight();
            final long t = android.os.SystemClock.uptimeMillis();
            android.view.MotionEvent down = android.view.MotionEvent.obtain(t, t, android.view.MotionEvent.ACTION_DOWN, x, y, 0);
            down.setSource(android.view.InputDevice.SOURCE_TOUCHSCREEN);
            v.dispatchTouchEvent(down);
            down.recycle();
            v.postDelayed(() -> {
                try {
                    long t2 = android.os.SystemClock.uptimeMillis();
                    android.view.MotionEvent up = android.view.MotionEvent.obtain(t, t2, android.view.MotionEvent.ACTION_UP, x, y, 0);
                    up.setSource(android.view.InputDevice.SOURCE_TOUCHSCREEN);
                    v.dispatchTouchEvent(up);
                    up.recycle();
                } catch (Throwable ignore) {}
            }, 60);
        } catch (Throwable ignore) {}
    }

    /** Hide the status + navigation bars — true edge-to-edge (snappy, no relayout). */
    private void enterImmersiveFullscreen() {
        final Window window = getWindow();
        if (window == null) return;
        runOnUiThread(() -> {
            try {
                window.getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                );
                window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            } catch (Exception ignore) {}
        });
    }

    /** Restore the normal UI when leaving fullscreen. */
    private void exitImmersiveFullscreen() {
        final Window window = getWindow();
        if (window == null) return;
        runOnUiThread(() -> {
            try {
                window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
                window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            } catch (Exception ignore) {}
        });
    }


    /**
     * Hardware Back / gesture: if a video is fullscreen, exit fullscreen instead
     * of closing the player — a guaranteed escape even when the embed's own
     * video element grabbed fullscreen (where the in-page button can't reach it).
     */
    @Override
    public void onBackPressed() {
        if (inFullscreen) {
            try {
                WebView wv = (this.bridge != null) ? this.bridge.getWebView() : null;
                if (wv != null) {
                    wv.evaluateJavascript(
                        "(function(){try{if(document.fullscreenElement&&document.exitFullscreen){document.exitFullscreen();}}catch(e){}})();",
                        null);
                }
            } catch (Exception ignore) {}
            WebChromeClient.CustomViewCallback cb = fsCallback;
            if (cb != null) {
                try { cb.onCustomViewHidden(); } catch (Exception ignore) {}
            }
            return;
        }
        // Ask the web layer to close any open modal/sheet/player first; only if
        // nothing was open do we perform the default Back (navigate / exit).
        WebView wv = (this.bridge != null) ? this.bridge.getWebView() : null;
        if (wv != null) {
            try {
                wv.evaluateJavascript(
                    "(function(){try{if(window.__sahraeExitPlayerFs&&window.__sahraeExitPlayerFs())return 1;return (window.__sahraeBack&&window.__sahraeBack())?1:0;}catch(e){return 0;}})();",
                    value -> {
                        if (value == null || value.indexOf('1') < 0) {
                            try { MainActivity.super.onBackPressed(); } catch (Exception ignore) {}
                        }
                    });
                return;
            } catch (Exception ignore) {}
        }
        super.onBackPressed();
    }
}
