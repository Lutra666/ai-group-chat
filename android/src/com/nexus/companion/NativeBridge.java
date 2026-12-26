package com.nexus.companion;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.SocketException;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

@SuppressLint("SetJavaScriptEnabled")
public class NativeBridge {
    private static final String PREFS_NAME = "nexus_prefs";
    private static final String KEY_SERVER_URL = "server_url";
    private static final String DEFAULT_URL = "http://10.69.211.228:8787";
    private static final int DISCOVERY_PORT = 47888;
    private static final String PROBE_MESSAGE = "NEXUS_DISCOVER_V1";

    private final MainActivity activity;
    private final WebView webView;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Set<DatagramSocket> activeSockets =
            java.util.Collections.synchronizedSet(new LinkedHashSet<DatagramSocket>());
    private volatile boolean destroyed = false;
    private volatile int discoveryGeneration = 0;
    private volatile int apkDownloadGeneration = 0;

    public NativeBridge(MainActivity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
    }

    @JavascriptInterface
    public String getSavedUrl() {
        SharedPreferences prefs = activity.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getString(KEY_SERVER_URL, DEFAULT_URL);
    }

    @JavascriptInterface
    public void connect(String url) {
        final String normalized = normalizeUrl(url);
        if (normalized.isEmpty()) {
            toast("请输入有效的电脑地址");
            return;
        }
        SharedPreferences prefs = activity.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_SERVER_URL, normalized).apply();
        runOnUi(() -> {
            if (destroyed) {
                return;
            }
            activity.onConnecting(normalized);
            webView.loadUrl(normalized);
        });
    }

    @JavascriptInterface
    public void openGuestPage(String baseUrl, String inviteCode) {
        String base = normalizeUrl(baseUrl);
        if (base.isEmpty() || inviteCode == null || inviteCode.trim().isEmpty()) {
            toast("访客地址或邀请码无效");
            return;
        }
        final String target = base + "/join/" + Uri.encode(inviteCode.trim());
        SharedPreferences prefs = activity.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_SERVER_URL, base).apply();
        runOnUi(() -> {
            if (destroyed) {
                return;
            }
            activity.onConnecting(base);
            webView.loadUrl(target);
        });
    }

    @JavascriptInterface
    public void showPairScreen() {
        runOnUi(() -> {
            if (!destroyed) {
                activity.loadPairPage();
            }
        });
    }

    @JavascriptInterface
    public void startDiscovery() {
        final int generation = ++discoveryGeneration;
        Thread worker = new Thread(() -> runUdpDiscovery(generation), "nexus-udp-discovery");
        worker.setDaemon(true);
        worker.start();
    }

    @JavascriptInterface
    public void toast(String msg) {
        runOnUi(() -> Toast.makeText(activity, msg == null ? "" : msg, Toast.LENGTH_SHORT).show());
    }

    @JavascriptInterface
    public String getAppVersion() {
        try {
            return activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "";
        }
    }

    @JavascriptInterface
    public String getAppVersionCode() {
        try {
            long code;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                code = activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0).getLongVersionCode();
            } else {
                //noinspection deprecation
                code = activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0).versionCode;
            }
            return String.valueOf(code);
        } catch (Exception e) {
            return "";
        }
    }

    /**
     * 应用内自更新：后台从电脑主机下载新版 APK（校验 SHA-256）到缓存 updates/，
     * 完成后通过 window.__nexusApkUpdate(JSON字符串) 回调前端。
     */
    @JavascriptInterface
    public void downloadApkUpdate(final String url, final String fileName, final String expectedSha256) {
        final String safeName = sanitizeApkFileName(fileName);
        if (url == null || (!url.startsWith("http://") && !url.startsWith("https://"))) {
            deliverApkUpdateResult("{\"ok\":false,\"error\":\"下载地址无效\"}", apkDownloadGeneration);
            return;
        }
        final int generation = ++apkDownloadGeneration;
        Thread worker = new Thread(() -> {
            HttpURLConnection conn = null;
            File tmp = null;
            try {
                File dir = new File(activity.getCacheDir(), "updates");
                if (!dir.exists() && !dir.mkdirs()) {
                    throw new IllegalStateException("无法创建缓存目录");
                }
                File[] oldFiles = dir.listFiles();
                if (oldFiles != null) {
                    for (File f : oldFiles) {
                        String fn = f.getName();
                        if (!fn.equals(safeName) && !fn.equals(safeName + ".part") && (fn.endsWith(".apk") || fn.endsWith(".part"))) {
                            //noinspection ResultOfMethodCallIgnored
                            f.delete();
                        }
                    }
                }
                File out = new File(dir, safeName);
                tmp = new File(dir, safeName + ".part");
                conn = (HttpURLConnection) new URL(url).openConnection();
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(30000);
                conn.setInstanceFollowRedirects(true);
                int code = conn.getResponseCode();
                if (code != HttpURLConnection.HTTP_OK) {
                    throw new IllegalStateException("HTTP " + code);
                }
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                long total = 0;
                byte[] buf = new byte[65536];
                try (InputStream in = conn.getInputStream(); FileOutputStream fos = new FileOutputStream(tmp)) {
                    int n;
                    while (!destroyed && (n = in.read(buf)) > 0) {
                        fos.write(buf, 0, n);
                        digest.update(buf, 0, n);
                        total += n;
                    }
                }
                if (destroyed) {
                    return;
                }
                String actualSha = toHex(digest.digest());
                if (expectedSha256 != null && !expectedSha256.isEmpty() && !actualSha.equalsIgnoreCase(expectedSha256)) {
                    //noinspection ResultOfMethodCallIgnored
                    tmp.delete();
                    throw new IllegalStateException("安装包校验失败（SHA-256 不一致）");
                }
                if (out.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    out.delete();
                }
                if (!tmp.renameTo(out)) {
                    throw new IllegalStateException("保存安装包失败");
                }
                JSONObject ret = new JSONObject();
                ret.put("ok", true);
                ret.put("path", out.getAbsolutePath());
                ret.put("size", total);
                ret.put("sha256", actualSha);
                deliverApkUpdateResult(ret.toString(), generation);
            } catch (Exception e) {
                if (tmp != null) {
                    //noinspection ResultOfMethodCallIgnored
                    tmp.delete();
                }
                String msg = e.getMessage();
                JSONObject ret = new JSONObject();
                try {
                    ret.put("ok", false);
                    ret.put("error", msg != null && !msg.isEmpty() ? msg : "下载安装包失败");
                } catch (Exception ignored) {
                }
                deliverApkUpdateResult(ret.toString(), generation);
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        }, "nexus-apk-update");
        worker.setDaemon(true);
        worker.start();
    }

    private void deliverApkUpdateResult(String json, int generation) {
        if (destroyed || generation != apkDownloadGeneration) {
            return;
        }
        final String script = "window.__nexusApkUpdate && window.__nexusApkUpdate("
                + JSONObject.quote(json) + ")";
        mainHandler.post(() -> webView.post(() -> {
            if (!destroyed && generation == apkDownloadGeneration) {
                webView.evaluateJavascript(script, null);
            }
        }));
    }

    /**
     * 调起系统安装界面：通过只读 ContentProvider 授权 APK 文件 URI；
     * 返回 started / need_permission / missing:... / error:...
     */
    @JavascriptInterface
    public String installApk(String path) {
        if (path == null || path.trim().isEmpty()) {
            return "error:缺少安装包路径";
        }
        File file;
        String updatesBase;
        try {
            file = new File(path).getCanonicalFile();
            updatesBase = new File(activity.getCacheDir(), "updates").getCanonicalPath() + File.separator;
        } catch (Exception e) {
            return "error:路径无效";
        }
        if (!file.getAbsolutePath().startsWith(updatesBase) || !file.getName().endsWith(".apk")) {
            return "error:安装包路径非法";
        }
        if (!file.exists()) {
            return "missing:安装包不存在，请重新下载";
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !activity.getPackageManager().canRequestPackageInstalls()) {
            runOnUi(() -> {
                try {
                    Intent settingsIntent = new Intent(
                            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:" + activity.getPackageName()));
                    settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    activity.startActivity(settingsIntent);
                } catch (Exception e) {
                    toast("请前往系统设置允许安装未知应用");
                }
            });
            return "need_permission";
        }
        try {
            Uri apkUri = Uri.parse("content://" + ApkFileProvider.AUTHORITY + "/" + Uri.encode(file.getName()));
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(apkUri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            runOnUi(() -> {
                try {
                    activity.startActivity(intent);
                } catch (Exception e) {
                    toast("无法启动安装：" + (e.getMessage() != null ? e.getMessage() : "未知错误"));
                }
            });
            return "started";
        } catch (Exception e) {
            return "error:" + (e.getMessage() != null ? e.getMessage() : "无法启动安装");
        }
    }

    private static String sanitizeApkFileName(String rawName) {
        String base = rawName == null ? "" : new File(rawName.trim()).getName();
        if (base.isEmpty() || !base.endsWith(".apk")) {
            base = "nexus-update.apk";
        }
        return base.replaceAll("[^A-Za-z0-9._-]", "_");
    }

    private static String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.US, "%02x", b));
        }
        return sb.toString();
    }

    public void shutdown() {
        destroyed = true;
        discoveryGeneration++;
        apkDownloadGeneration++;
        synchronized (activeSockets) {
            for (DatagramSocket socket : activeSockets) {
                try {
                    socket.close();
                } catch (Exception ignored) {
                }
            }
            activeSockets.clear();
        }
    }

    private void runUdpDiscovery(int generation) {
        List<String> urls = new ArrayList<>();
        Set<String> dedup = new LinkedHashSet<>();
        DatagramSocket socket = null;
        WifiManager.MulticastLock multicastLock = null;
        boolean socketClosedByUs = false;

        try {
            Context appContext = activity.getApplicationContext();
            WifiManager wifiManager = (WifiManager) appContext.getSystemService(Context.WIFI_SERVICE);
            if (wifiManager != null) {
                multicastLock = wifiManager.createMulticastLock("nexus-discovery");
                multicastLock.setReferenceCounted(true);
                multicastLock.acquire();
            }

            socket = new DatagramSocket();
            socket.setBroadcast(true);
            socket.setSoTimeout(120);
            activeSockets.add(socket);

            byte[] probe = PROBE_MESSAGE.getBytes(StandardCharsets.UTF_8);
            InetAddress broadcastAddress = InetAddress.getByName("255.255.255.255");
            DatagramPacket probePacket = new DatagramPacket(
                    probe, probe.length, broadcastAddress, DISCOVERY_PORT);

            long start = System.currentTimeMillis();
            long deadline = start + 2800L;

            for (int i = 0; i < 3 && !destroyed; i++) {
                try {
                    socket.send(probePacket);
                } catch (Exception sendError) {
                    // Continue listening even if one broadcast send fails.
                }

                long windowEnd = (i < 2) ? (start + (i + 1) * 600L) : deadline;
                while (!destroyed && System.currentTimeMillis() < windowEnd) {
                    long remaining = windowEnd - System.currentTimeMillis();
                    socket.setSoTimeout((int) Math.max(1, Math.min(150L, remaining)));
                    byte[] buffer = new byte[8192];
                    DatagramPacket reply = new DatagramPacket(buffer, buffer.length);
                    try {
                        socket.receive(reply);
                        String text = new String(reply.getData(), reply.getOffset(),
                                reply.getLength(), StandardCharsets.UTF_8).trim();
                        JSONObject json = new JSONObject(text);
                        String httpUrl = json.optString("httpUrl", "").trim();
                        String app = json.optString("app", "NEXUS");
                        if (!httpUrl.isEmpty() && ("NEXUS".equalsIgnoreCase(app) || app.isEmpty())) {
                            if (dedup.add(httpUrl)) {
                                urls.add(httpUrl);
                            }
                        }
                    } catch (SocketTimeoutException timeout) {
                        // Keep collecting replies until the 2.8s window expires.
                    } catch (SocketException closed) {
                        socketClosedByUs = true;
                        break;
                    } catch (Exception badPacket) {
                        // Ignore non-JSON or malformed LAN packets.
                    }
                }
            }
        } catch (Exception ignored) {
            // Network unavailable: fall through and report whatever we found (or empty list).
        } finally {
            if (socket != null) {
                try {
                    socket.close();
                } catch (Exception ignored) {
                }
                activeSockets.remove(socket);
            }
            if (multicastLock != null) {
                try {
                    multicastLock.release();
                } catch (Exception ignored) {
                }
            }
        }

        if (!destroyed && !socketClosedByUs && generation == discoveryGeneration) {
            final String jsonArray = new JSONArray(urls).toString();
            final String script = "window.onNexusDiscovered && window.onNexusDiscovered("
                    + JSONObject.quote(jsonArray) + ")";
            mainHandler.post(() -> webView.post(() -> {
                if (!destroyed && generation == discoveryGeneration) {
                    webView.evaluateJavascript(script, null);
                }
            }));
        }
    }

    private void runOnUi(Runnable action) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            action.run();
        } else {
            mainHandler.post(action);
        }
    }

    static String normalizeUrl(String raw) {
        if (raw == null) {
            return "";
        }
        String value = raw.trim();
        if (value.isEmpty()) {
            return "";
        }
        if (!value.startsWith("http://") && !value.startsWith("https://")) {
            value = "http://" + value;
        }
        while (value.endsWith("/") && value.length() > "http://".length()) {
            value = value.substring(0, value.length() - 1);
        }
        return value;
    }
}
