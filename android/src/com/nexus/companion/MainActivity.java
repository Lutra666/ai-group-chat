package com.nexus.companion;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

public class MainActivity extends Activity {
    public static final int COLOR_CONNECTED = 0xFF22C55E;
    public static final int COLOR_CONNECTING = 0xFFF59E0B;
    public static final int COLOR_DISCONNECTED = 0xFFA0AEC0;
    private static final String PAIR_URL = "file:///android_asset/pair.html";
    private static final int REQ_CAMERA_PERMISSION = 101;
    private static final int REQ_FILE_CHOOSER = 102;

    private WebView webView;
    private NativeBridge nativeBridge;
    private View statusDot;
    private GradientDrawable statusDotDrawable;
    private TextView statusText;

    private String connectedServerUrl = null;
    private String currentPageUrl = null;
    private PermissionRequest pendingPermissionRequest;
    private ValueCallback<Uri[]> filePathCallback;

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Android 15+ (targetSdk 35) 强制全面屏：统一改为自绘安全区，避免原生顶栏与系统状态栏重叠。
        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false);
        } else {
            window.getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                int appearance = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(appearance, appearance);
            }
        } else {
            int flags = window.getDecorView().getSystemUiVisibility();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
            window.getDecorView().setSystemUiVisibility(flags);
        }

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#FAFCFD"));
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                Insets bars = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsets.CONSUMED;
            }
            //noinspection deprecation
            v.setPadding(
                    insets.getSystemWindowInsetLeft(),
                    insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(),
                    insets.getSystemWindowInsetBottom());
            //noinspection deprecation
            return insets.consumeSystemWindowInsets();
        });
        setContentView(root);
        root.requestApplyInsets();

        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setBackgroundColor(Color.parseColor("#FAFCFD"));
        topBar.setPadding(dp(12), 0, dp(6), 0);
        root.addView(topBar, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(50)));

        FrameLayout logoBox = new FrameLayout(this);
        GradientDrawable logoBg = new GradientDrawable();
        logoBg.setShape(GradientDrawable.RECTANGLE);
        logoBg.setCornerRadius(dp(8));
        logoBg.setColor(0xFF4E77E0);
        logoBox.setBackground(logoBg);
        TextView logoLetter = new TextView(this);
        logoLetter.setText("N");
        logoLetter.setTextColor(Color.WHITE);
        logoLetter.setTextSize(15);
        logoLetter.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        logoLetter.setGravity(Gravity.CENTER);
        logoBox.addView(logoLetter, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        LinearLayout.LayoutParams logoLp = new LinearLayout.LayoutParams(dp(30), dp(30));
        logoLp.setMargins(0, 0, dp(8), 0);
        topBar.addView(logoBox, logoLp);

        statusDot = new View(this);
        statusDotDrawable = new GradientDrawable();
        statusDotDrawable.setShape(GradientDrawable.OVAL);
        statusDotDrawable.setColor(COLOR_DISCONNECTED);
        statusDot.setBackground(statusDotDrawable);
        LinearLayout.LayoutParams dotLp = new LinearLayout.LayoutParams(dp(8), dp(8));
        dotLp.setMargins(0, 0, dp(6), 0);
        topBar.addView(statusDot, dotLp);

        statusText = new TextView(this);
        statusText.setText("NEXUS · 请选择电脑");
        statusText.setTextColor(Color.parseColor("#28314E"));
        statusText.setTextSize(12.5f);
        statusText.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        statusText.setSingleLine(true);
        statusText.setMaxLines(1);
        statusText.setEllipsize(TextUtils.TruncateAt.END);
        statusText.setGravity(Gravity.CENTER_VERTICAL);
        statusText.setOnClickListener(v -> {
            if (currentPageUrl != null && currentPageUrl.startsWith("http")) {
                webView.reload();
            }
        });
        LinearLayout.LayoutParams stLp = new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.MATCH_PARENT, 1f);
        stLp.setMargins(0, 0, dp(4), 0);
        topBar.addView(statusText, stLp);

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
        divider.setBackgroundColor(Color.parseColor("#E5F0EE"));
        root.addView(divider, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Math.max(1, dp(1))));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#EEFAF8"));
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setUseWideViewPort(false);
        settings.setLoadWithOverviewMode(false);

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
                String accept = fileChooserParams != null
                        ? TextUtils.join(",", fileChooserParams.getAcceptTypes()) : "";
                intent.setType(accept.contains("image") ? "image/*" : "*/*");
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
                    setStatus(COLOR_CONNECTED, authority);
                } else if (url != null && url.startsWith("file://")) {
                    setStatus(COLOR_DISCONNECTED, "NEXUS · 请选择电脑");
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
                ViewGroup.LayoutParams.WRAP_CONTENT, dp(36));
        lp.setMargins(dp(1), 0, 0, 0);
        return lp;
    }

    private TextView makeTopButton(String label) {
        TextView tv = new TextView(this);
        tv.setText(label);
        tv.setTextColor(Color.parseColor("#4E77E0"));
        tv.setTextSize(12.5f);
        tv.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        tv.setSingleLine(true);
        tv.setGravity(Gravity.CENTER);
        tv.setMinHeight(dp(36));
        tv.setPadding(dp(8), 0, dp(8), 0);
        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.RECTANGLE);
        bg.setCornerRadius(dp(8));
        bg.setColor(Color.parseColor("#EDF3FD"));
        tv.setBackground(new RippleDrawable(
                ColorStateList.valueOf(0x334E77E0), bg, null));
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

    public void goHome() {
        loadPairPage();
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
