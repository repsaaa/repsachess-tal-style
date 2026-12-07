package com.repsachess.app;

import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Window;
import android.view.WindowInsets;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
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
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false);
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
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.R) {
            view.setOnApplyWindowInsetsListener((target, insets) -> {
                android.graphics.Insets systemBars = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                target.setPadding(systemBars.left, systemBars.top, systemBars.right, systemBars.bottom);
                return insets;
            });
        }
        WebSettings settings = view.getSettings();
        settings.setUserAgentString(settings.getUserAgentString() + " repsachess/0.2.17" +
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
                return !isAppOrigin(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView current, String url) {
                return !isAppOrigin(Uri.parse(url));
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView current, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (isLichessCloudEval(uri, request.getMethod())) return null;
                if (!isAppOrigin(uri)) return forbiddenResponse();
                String path = uri.getPath();
                if ("/".equals(path) || "/index.html".equals(path)) {
                    try {
                        Map<String, String> headers = new HashMap<>();
                        headers.put("Content-Security-Policy", "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' https://lichess.org; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-src 'none'; frame-ancestors 'none'");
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
