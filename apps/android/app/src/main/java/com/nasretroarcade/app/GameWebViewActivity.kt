package com.nasretroarcade.app

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

class GameWebViewActivity : AppCompatActivity() {

    companion object {
        const val EXTRA_URL = "extra_url"
        const val EXTRA_IS_LOCAL_HOST = "extra_is_local_host"
        const val EXTRA_LAN_URL = "extra_lan_url"
    }

    private lateinit var webView: WebView
    private lateinit var txtModeBadge: TextView
    private lateinit var btnBackLauncher: Button
    private lateinit var btnReload: Button
    private lateinit var errorOverlay: LinearLayout
    private lateinit var txtErrorDetail: TextView
    private lateinit var btnRetry: Button
    private lateinit var btnReturnFromError: Button

    private var targetUrl: String = ""
    private var lastBackPressAt = 0L
    private var filePathCallback: ValueCallback<Array<Uri>>? = null

    // Native Android file picker so <input type="file"> works for ROM, Cover, BIOS & Local Instant Play!
    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val cb = filePathCallback
        filePathCallback = null
        if (cb == null) return@registerForActivityResult

        if (result.resultCode == Activity.RESULT_OK && result.data != null) {
            val data = result.data!!
            val clip = data.clipData
            val uris = if (clip != null && clip.itemCount > 0) {
                Array(clip.itemCount) { i -> clip.getItemAt(i).uri }
            } else {
                data.data?.let { arrayOf(it) }
            }
            cb.onReceiveValue(uris)
        } else {
            cb.onReceiveValue(null)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_webview)

        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }
        val rootView = findViewById<View>(R.id.webviewRoot)
        ViewCompat.setOnApplyWindowInsetsListener(rootView) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }

        targetUrl = intent.getStringExtra(EXTRA_URL) ?: "http://127.0.0.1:3001"
        val isLocalHost = intent.getBooleanExtra(EXTRA_IS_LOCAL_HOST, false)
        val lanUrl = intent.getStringExtra(EXTRA_LAN_URL) ?: targetUrl

        webView = findViewById(R.id.gameWebView)
        txtModeBadge = findViewById(R.id.txtModeBadge)
        btnBackLauncher = findViewById(R.id.btnBackLauncher)
        btnReload = findViewById(R.id.btnReload)
        errorOverlay = findViewById(R.id.errorOverlay)
        txtErrorDetail = findViewById(R.id.txtErrorDetail)
        btnRetry = findViewById(R.id.btnRetry)
        btnReturnFromError = findViewById(R.id.btnReturnFromError)

        txtModeBadge.text = if (isLocalHost) {
            "📡 本机怀旧服务端 · 好友连 $lanUrl"
        } else {
            "🌐 客户端 · $targetUrl"
        }

        btnBackLauncher.setOnClickListener { finish() }
        btnReload.setOnClickListener {
            errorOverlay.visibility = View.GONE
            webView.reload()
        }
        btnRetry.setOnClickListener {
            errorOverlay.visibility = View.GONE
            webView.loadUrl(targetUrl)
        }
        btnReturnFromError.setOnClickListener { finish() }

        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(webView, true)
        }

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = true
            allowContentAccess = true
            mediaPlaybackRequiresUserGesture = false
            useWideViewPort = true
            loadWithOverviewMode = true
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            cacheMode = WebSettings.LOAD_DEFAULT
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            userAgentString = "$userAgentString NASRetroArcadeAPK/1.0"
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                this@GameWebViewActivity.filePathCallback?.onReceiveValue(null)
                this@GameWebViewActivity.filePathCallback = filePathCallback

                val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "*/*"
                }
                return try {
                    fileChooserLauncher.launch(Intent.createChooser(intent, "选择 ROM / 封面 / BIOS 文件"))
                    true
                } catch (_: Exception) {
                    this@GameWebViewActivity.filePathCallback?.onReceiveValue(null)
                    this@GameWebViewActivity.filePathCallback = null
                    false
                }
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                // Allow WebRTC media stream playback inside WebView
                request?.grant(request.resources)
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                if (request?.isForMainFrame == true) {
                    errorOverlay.visibility = View.VISIBLE
                    txtErrorDetail.text = "无法连接到 $targetUrl\n请检查 NAS / 好友手机服务端是否在线，或切换模式。"
                }
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                CookieManager.getInstance().flush()
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                    return
                }
                val now = System.currentTimeMillis()
                if (now - lastBackPressAt < 1800L) {
                    finish()
                } else {
                    lastBackPressAt = now
                    Toast.makeText(this@GameWebViewActivity, "再按一次返回切换 S/C 模式", Toast.LENGTH_SHORT).show()
                }
            }
        })

        webView.loadUrl(targetUrl)
    }

    override fun onDestroy() {
        filePathCallback?.onReceiveValue(null)
        filePathCallback = null
        webView.destroy()
        super.onDestroy()
    }
}
