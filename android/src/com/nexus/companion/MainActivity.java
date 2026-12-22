package com.nexus.companion;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

public class MainActivity extends Activity {
    public static final int COLOR_CONNECTED = 0xFF22C55E;
    public static final int COLOR_CONNECTING = 0xFFF59E0B;
    public static final int COLOR_DISCONNECTED = 0xFF9AA0A6;
    private static final String PAIR_URL = "file:///android_asset/pair.html";
    private static final int REQ_CAMERA_PERMISSION = 101;
    private static final int REQ_FILE_CHOOSER = 102;

    private WebView webView;
    private NativeBridge nativeBridge;
    private View statusDot;
    private GradientDrawable statusDotDrawable;
    private TextView statusText;
    private TextView zoomToggleButton;

    private String connectedServerUrl = null;
    private String currentPageUrl = null;
    private boolean useWideViewport = true;
    private PermissionRequest pendingPermissionRequest;
    private ValueCallback<Uri[]> filePathCallback;

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#FAF9F6"));
        setContentView(root);

        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setBackgroundColor(Color.parseColor("#FAF9F6"));
        int padH = dp(10);
        topBar.setPadding(padH, 0, dp(4), 0);
        root.addView(topBar, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(48)));

        statusDot = new View(this);
        statusDotDrawable = new GradientDrawable();
        statusDotDrawable.setShape(GradientDrawable.OVAL);
        statusDotDrawable.setColor(COLOR_DISCONNECTED);
        statusDot.setBackground(statusDotDrawable);
        LinearLayout.LayoutParams dotLp = new LinearLayout.LayoutParams(dp(10), dp(10));
        dotLp.setMargins(0, 0, dp(8), 0);
        topBar.addView(statusDot, dotLp);

        statusText = new TextView(this);
        statusText.setText("NEXUS · 未连接");
        statusText.setTextColor(Color.parseColor("#1F2329"));
        statusText.setTextSize(13);
        statusText.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        statusText.setSingleLine(true);
        statusText.setEllipsize(TextUtils.TruncateAt.END);
        statusText.setGravity(Gravity.CENTER_VERTICAL);
        statusText.setOnClickListener(v -> {
            if (currentPageUrl != null && currentPageUrl.startsWith("http")) {
                webView.reload();
            }
        });
        LinearLayout.LayoutParams stLp = new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.MATCH_PARENT, 1f);
        topBar.addView(statusText, stLp);

        zoomToggleButton = makeTopButton("自适应");
        zoomToggleButton.setOnClickListener(v -> toggleViewportMode());
        topBar.addView(zoomToggleButton, makeButtonLp());

        TextView scanBtn = makeTopButton("扫码");
        scanBtn.setOnClickListener(v -> startScan());
        topBar.addView(scanBtn, makeButtonLp());

        TextView switchBtn = makeTopButton("换电脑");
        switchBtn.setOnClickListener(v -> loadPairPage());
        topBar.addView(switchBtn, makeButtonLp());

        TextView refreshBtn = makeTopButton("刷新");
        refreshBtn.setOnClickListener(v -> {
            if (isRemoteConnected()) {
                webView.reload();
            } else if (nativeBridge != null) {
                nativeBridge.startDiscovery();
            } else {
                loadPairPage();
            }
        });
        topBar.addView(refreshBtn, makeButtonLp());

        View divider = new View(this);
        divider.setBackgroundColor(Color.parseColor("#E6E4DE"));
        root.addView(divider, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Math.max(1, dp(1))));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#F3F1EC"));
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);

        nativeBridge = new NativeBridge(this, webView);
        webView.addJavascriptInterface(nativeBridge, "AndroidBridge");

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> handlePermissionRequest(request));
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                            FileChooserParams fileChooserParams) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                try {
                    startActivityForResult(Intent.createChooser(intent, "选择文件"), REQ_FILE_CHOOSER);
                    return true;
                } catch (ActivityNotFoundException e) {
                    filePathCallback = null;
                    return false;
                }
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUrlOverride(request.getUrl().toString());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUrlOverride(url);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                currentPageUrl = url;
                if (url != null && (url.startsWith("http://") || url.startsWith("https://"))) {
                    String authority = formatAuthority(Uri.parse(url));
                    connectedServerUrl = url;
                    setStatus(COLOR_CONNECTED, authority + " · 已连接");
                } else if (url != null && url.startsWith("file://")) {
                    setStatus(COLOR_DISCONNECTED, "NEXUS · 未连接");
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request,
                                        WebResourceError error) {
                if (request.isForMainFrame()) {
                    setStatus(COLOR_CONNECTING, "NEXUS · 连接中断/重连中");
                }
            }
        });

        root.addView(webView, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        if (savedInstanceState != null && webView.restoreState(savedInstanceState) != null) {
            currentPageUrl = webView.getUrl();
        } else {
            loadPairPage();
        }
    }

    private LinearLayout.LayoutParams makeButtonLp() {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, dp(40));
        lp.setMargins(dp(1), 0, 0, 0);
        return lp;
    }

    private TextView makeTopButton(String label) {
        TextView tv = new TextView(this);
        tv.setText(label);
        tv.setTextColor(Color.parseColor("#E84624"));
        tv.setTextSize(12);
        tv.setGravity(Gravity.CENTER);
        tv.setPadding(dp(6), 0, dp(6), 0);
        tv.setBackgroundColor(Color.TRANSPARENT);
        return tv;
    }

    private void handlePermissionRequest(PermissionRequest request) {
        boolean wantsVideo = false;
        for (String resource : request.getResources()) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) {
                wantsVideo = true;
                break;
            }
        }
        if (!wantsVideo) {
            request.deny();
            return;
        }
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        } else {
            if (pendingPermissionRequest != null) {
                pendingPermissionRequest.deny();
            }
            pendingPermissionRequest = request;
            requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA_PERMISSION);
        }
    }

    private boolean handleUrlOverride(String url) {
        if (url == null) {
            return false;
        }
        if (url.startsWith("file:///android_asset/") || url.startsWith("about:")) {
            return false;
        }
        if (url.startsWith("http://") || url.startsWith("https://")) {
            Uri uri = Uri.parse(url);
            Uri currentServer = connectedServerUrl != null ? Uri.parse(connectedServerUrl) : null;
            if (currentServer != null && uri.getHost() != null
                    && uri.getHost().equals(currentServer.getHost())) {
                return false;
            }
            if (isRemoteConnected()) {
                // Keep same-server SPA navigation inside WebView.
                return false;
            }
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
                return true;
            } catch (ActivityNotFoundException e) {
                return false;
            }
        }
        return true;
    }

    private void toggleViewportMode() {
        useWideViewport = !useWideViewport;
        webView.getSettings().setUseWideViewPort(useWideViewport);
        webView.getSettings().setLoadWithOverviewMode(useWideViewport);
        webView.getSettings().setBuiltInZoomControls(!useWideViewport);
        webView.getSettings().setDisplayZoomControls(false);
        zoomToggleButton.setText(useWideViewport ? "自适应" : "原尺寸");
        webView.reload();
    }

    private boolean isRemoteConnected() {
        return currentPageUrl != null
                && (currentPageUrl.startsWith("http://") || currentPageUrl.startsWith("https://"));
    }

    private String formatAuthority(Uri uri) {
        String host = uri.getHost();
        if (host == null) {
            return "NEXUS";
        }
        int port = uri.getPort();
        if (port == -1) {
            port = "https".equalsIgnoreCase(uri.getScheme()) ? 443 : 80;
        }
        return host + ":" + port;
    }

    public void setStatus(int color, String text) {
        if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) {
            applyStatus(color, text);
        } else {
            runOnUiThread(() -> applyStatus(color, text));
        }
    }

    private void applyStatus(int color, String text) {
        if (statusDotDrawable != null) {
            statusDotDrawable.setColor(color);
        }
        if (statusText != null) {
            statusText.setText(text);
        }
    }

    public void onConnecting(String serverUrl) {
        connectedServerUrl = serverUrl;
        currentPageUrl = null;
        String label = serverUrl;
        try {
            label = formatAuthority(Uri.parse(serverUrl));
        } catch (Exception ignored) {
        }
        setStatus(COLOR_CONNECTING, "连接中… " + label);
    }

    public void loadPairPage() {
        runOnUiThread(() -> {
            connectedServerUrl = null;
            currentPageUrl = PAIR_URL;
            setStatus(COLOR_DISCONNECTED, "NEXUS · 请选择电脑");
            if (webView != null) {
                webView.loadUrl(PAIR_URL);
            }
        });
    }

    public void startScan() {
        loadPairPage();
        webView.postDelayed(() -> webView.evaluateJavascript(
                "window.openScanner && window.openScanner()", null), 650);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions,
                                           int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_CAMERA_PERMISSION && pendingPermissionRequest != null) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                pendingPermissionRequest.grant(
                        new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            } else {
                pendingPermissionRequest.deny();
            }
            pendingPermissionRequest = null;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE_CHOOSER && filePathCallback != null) {
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                results = new Uri[]{data.getData()};
            }
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) {
            webView.saveState(outState);
        }
    }

    @Override
    public void onBackPressed() {
        if (isRemoteConnected()) {
            if (webView.canGoBack()) {
                webView.goBack();
            } else {
                loadPairPage();
            }
        } else {
            moveTaskToBack(true);
        }
    }

    @Override
    protected void onDestroy() {
        if (nativeBridge != null) {
            nativeBridge.shutdown();
        }
        if (webView != null) {
            ViewGroup parent = (ViewGroup) webView.getParent();
            if (parent != null) {
                parent.removeView(webView);
            }
            webView.stopLoading();
            webView.removeJavascriptInterface("AndroidBridge");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
