package com.repsachess.app;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Window;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.JsResult;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.webkit.WebViewAssetLoader;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

public final class MainActivity extends Activity {
    private static final String APP_HOST = "appassets.androidplatform.net";
    private static final String APP_URL = "https://" + APP_HOST + "/index.html";
    private WebView webView;
    private WebViewAssetLoader assetLoader;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Window window = getWindow();
        // Let Android lay out the WebView inside the available content area.
        // CSS safe-area insets remain for iOS/PWA; Android system bars are handled here.
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(true);
        }
        window.setStatusBarColor(Color.rgb(16, 19, 17));
        window.setNavigationBarColor(Color.rgb(16, 19, 17));
        window.getDecorView().setSystemUiVisibility(0);

        assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        createWebView();
    }

    private void createWebView() {
        WebView view = new WebView(this);
        webView = view;
        WebSettings settings = view.getSettings();
        settings.setUserAgentString(settings.getUserAgentString() + " repsachess/" + BuildConfig.VERSION_NAME +
                " (+https://github.com/repsaaa/repsachess-tal-style)");
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setLoadsImagesAutomatically(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        view.setBackgroundColor(Color.rgb(16, 19, 17));
        view.setHorizontalScrollBarEnabled(false);
        view.setVerticalScrollBarEnabled(false);
        view.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView current, WebResourceRequest request) {
                return handleNavigation(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView current, String url) {
                return handleNavigation(Uri.parse(url));
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView current, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (isLichessCloudEval(uri, request.getMethod()) || isAndroidReleasesApi(uri, request.getMethod())) return null;
                if (!isAppOrigin(uri)) return forbiddenResponse();
                String path = uri.getPath();
                if ("/".equals(path) || "/index.html".equals(path)) {
                    try {
                        Map<String, String> headers = new HashMap<>();
                        headers.put("Content-Security-Policy", "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' https://lichess.org https://api.github.com; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-src 'none'; frame-ancestors 'none'");
                        headers.put("X-Frame-Options", "DENY");
                        headers.put("X-Content-Type-Options", "nosniff");
                        headers.put("Cache-Control", "no-store");
                        InputStream html = getAssets().open("index.html");
                        return new WebResourceResponse("text/html", "UTF-8", 200, "OK", headers, html);
                    } catch (IOException ignored) {
                        return notFoundResponse();
                    }
                }
                if ("/engine/full/stockfish-19-single.wasm".equals(path)) {
                    try {
                        InputStream wasm = getAssets().open(path.substring(1));
                        return new WebResourceResponse("application/wasm", null, wasm);
                    } catch (IOException ignored) {
                        return notFoundResponse();
                    }
                }
                return assetLoader.shouldInterceptRequest(uri);
            }

            @Override
            public boolean onRenderProcessGone(WebView current, RenderProcessGoneDetail detail) {
                if (current == webView) {
                    current.stopLoading();
                    current.destroy();
                    webView = null;
                    createWebView();
                }
                return true;
            }
        });
        view.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onJsConfirm(WebView current, String url, String message, JsResult result) {
                if (!isAppOrigin(Uri.parse(url))) {
                    result.cancel();
                    return true;
                }
                new android.app.AlertDialog.Builder(MainActivity.this)
                        .setTitle("Обновление repsachess")
                        .setMessage(message)
                        .setPositiveButton("Скачать", (dialog, which) -> result.confirm())
                        .setNegativeButton("Отмена", (dialog, which) -> result.cancel())
                        .setOnCancelListener(dialog -> result.cancel())
                        .show();
                return true;
            }
        });

        setContentView(view);
        view.loadUrl(APP_URL);
    }

    private static boolean isAppOrigin(Uri uri) {
        return uri != null && "https".equals(uri.getScheme()) && APP_HOST.equals(uri.getHost()) && uri.getPort() == -1;
    }

    private static boolean isLichessCloudEval(Uri uri, String method) {
        return uri != null && "GET".equalsIgnoreCase(method) && "https".equals(uri.getScheme()) &&
                "lichess.org".equals(uri.getHost()) && uri.getPort() == -1 && "/api/cloud-eval".equals(uri.getPath());
    }

    private static boolean isAndroidReleasesApi(Uri uri, String method) {
        return uri != null && "GET".equalsIgnoreCase(method) && "https".equals(uri.getScheme()) &&
                "api.github.com".equals(uri.getHost()) && uri.getPort() == -1 &&
                "/repos/repsaaa/repsachess-tal-style/releases".equals(uri.getPath()) &&
                "per_page=100".equals(uri.getQuery());
    }

    private static boolean isAndroidApkDownload(Uri uri) {
        return uri != null && "https".equals(uri.getScheme()) && "github.com".equals(uri.getHost()) &&
                uri.getPort() == -1 && uri.getPath() != null &&
                uri.getPath().matches("/repsaaa/repsachess-tal-style/releases/download/v[0-9]+\\.[0-9]+\\.[0-9]+/repsachess-android\\.apk");
    }

    private boolean handleNavigation(Uri uri) {
        if (isAppOrigin(uri)) return false;
        if (isAndroidApkDownload(uri)) {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
            } catch (android.content.ActivityNotFoundException ignored) {
                // Keep external navigation blocked if the device has no download handler.
            }
        }
        return true;
    }

    private static WebResourceResponse forbiddenResponse() {
        return errorResponse(403, "Forbidden");
    }

    private static WebResourceResponse notFoundResponse() {
        return errorResponse(404, "Not found");
    }

    private static WebResourceResponse errorResponse(int status, String reason) {
        byte[] body = reason.getBytes(StandardCharsets.UTF_8);
        return new WebResourceResponse("text/plain", "UTF-8", status, reason, null,
                new ByteArrayInputStream(body));
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.stopLoading();
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
