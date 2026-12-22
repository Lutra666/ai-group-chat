package com.nexus.companion;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Handler;
import android.os.Looper;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.SocketException;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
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

    public void shutdown() {
        destroyed = true;
        discoveryGeneration++;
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
