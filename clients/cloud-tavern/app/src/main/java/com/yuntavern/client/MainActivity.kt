package com.yuntavern.client

import android.app.Activity
import android.app.AlertDialog
import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.text.InputType
import android.util.Base64
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.WindowInsets
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.HttpAuthHandler
import android.webkit.JavascriptInterface
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebViewDatabase
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.Charset
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID
import java.util.concurrent.Executors

class MainActivity : Activity() {

    companion object {
        private const val REQ_FILE = 1001
        private const val REQ_EXPORT = 1002
        private const val REQ_CHAT_EXPORT = 1003
    }

    private lateinit var root: FrameLayout
    private lateinit var webView: WebView
    private lateinit var pageLayout: PageZoomLayout
    private lateinit var startOverlay: View
    private lateinit var urlInput: EditText
    private lateinit var chip: TextView
    private lateinit var panelOverlay: View
    private lateinit var statusTv: TextView
    private lateinit var pageTv: TextView
    private lateinit var diag: DiagStore
    private lateinit var secure: SecureStore
    private var runtimeCacheChanged = false
    @Volatile private var exportPickerOpen = false
    private lateinit var storyTexts: StoryTextStore
    private var automaticPreparationStarted = false
    private lateinit var nativeExport: NativeExportFile
    private lateinit var restore: RestoreStore
    private lateinit var staticCache: StaticCache
    private val packExecutor = java.util.concurrent.Executors.newSingleThreadExecutor()
    @Volatile private var packPaused = false
    private var packRunning = false
    private var packStatus = ""
    private var packButton: Button? = null
    private val restoreToken = UUID.randomUUID().toString()
    @Volatile private var restoreCount = -1
    @Volatile private var restoreLast = 0L
    private var textZoom = 100
    @Volatile private var pageZoom = 150
    @Volatile private var autoAuthCount = 0
    @Volatile private var zoomStatus = ""
    @Volatile private var webViewUserAgent = ""
    private var userAgent = ""

    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pageStartAt = 0L
    private var lastLoadMs = -1L
    private var sessionStartAt = 0L
    @Volatile private var lastMsg = -1
    @Volatile private var lastMounted = -1
    @Volatile private var lastDom = -1
    @Volatile private var lastHeap = -1L
    @Volatile private var lastPanelMs = -1
    @Volatile private var lastRestoreMs = -1L
    @Volatile private var lastRestoreFloor = -1
    @Volatile private var ltCount = 0
    @Volatile private var ltTotal = 0L
    private var cacheBytes = -1L
    private var webViewVersion = "—"
    private var webViewProvider = "—"
    @Volatile private var capLine = "检测中…"
    @Volatile private var webCacheZero = -1
    @Volatile private var webCacheSaved = -1L
    private var panelVisible = false
    private var fullscreen = false

    private val ui = Handler(Looper.getMainLooper())
    private val io = Executors.newSingleThreadExecutor()
    private var rateStart = 0L
    private var rateCount = 0

    private val ticker = object : Runnable {
        override fun run() {
            if (panelVisible) updateStatus()
            ui.postDelayed(this, 1000)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        diag = DiagStore(this)
        secure = SecureStore(this)
        restore = RestoreStore(this)
        nativeExport = NativeExportFile(filesDir)
        staticCache = StaticCache(this, secure, { record -> diag.log(record) }, { webViewUserAgent }) { url ->
            cookieFor(url)
        }
        storyTexts = StoryTextStore(File(filesDir, "story_texts"))
        staticCache.attachStoryStore(storyTexts)
        packExecutor.execute { storyTexts.restore() }
        runtimeCacheChanged = prefs().getInt("runtime_cache_version", 0) != BuildConfig.VERSION_CODE
        if (runtimeCacheChanged) {
            staticCache.invalidateScripts()
            prefs().edit().putInt("runtime_cache_version", BuildConfig.VERSION_CODE).apply()
        }
        sessionStartAt = System.currentTimeMillis()
        initZooms()
        if (BuildConfig.DEBUG) {
            val debugUser = intent?.getStringExtra("debug_user")
            val debugPass = intent?.getStringExtra("debug_pass")
            if (!debugUser.isNullOrEmpty() && !debugPass.isNullOrEmpty()) {
                secure.save(debugUser, debugPass)
            }
        }
        primeSavedAuth()
        try {
            val pkg = WebView.getCurrentWebViewPackage()
            webViewVersion = pkg?.versionName ?: "—"
            webViewProvider = pkg?.packageName ?: "—"
        } catch (e: Exception) {
            webViewVersion = "—"
        }
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)
        buildUi()
        diag.log(
            JSONObject()
                .put("event", "app_start")
                .put("app", BuildConfig.VERSION_NAME)
                .put("model", Build.MODEL)
                .put("android", Build.VERSION.RELEASE)
                .put("webview", webViewVersion)
        )
        val debugUrl = if (BuildConfig.DEBUG) intent?.getStringExtra("debug_url") else null
        val saved = prefs().getString("base_url", null)
        if (!debugUrl.isNullOrBlank()) {
            loadUrl(debugUrl)
        } else if (!saved.isNullOrBlank()) {
            loadUrl(saved)
        }
        ui.post(ticker)
    }

    private fun buildUi() {
        root = FrameLayout(this)
        setContentView(root)

        webView = WebView(this)
        pageLayout = PageZoomLayout(this).apply {
            zoomPercent = pageZoom
            addView(webView, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        }
        root.addView(pageLayout, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        configureWebView()

        chip = TextView(this).apply {
            text = "≡"
            textSize = 22f
            setTextColor(0xFFFFFFFF.toInt())
            setPadding(dp(12), dp(2), dp(12), dp(8))
            setBackgroundColor(0x99000000.toInt())
        }
        chip.setOnClickListener { showPanel() }
        root.addView(chip, FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            Gravity.TOP or Gravity.END
        ).apply {
            topMargin = dp(8)
            rightMargin = dp(8)
        })

        panelOverlay = buildPanel()
        root.addView(panelOverlay, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))

        startOverlay = buildStart()
        root.addView(startOverlay, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        if (prefs().getString("base_url", null).isNullOrBlank()) {
            startOverlay.visibility = View.VISIBLE
        }
        applySafeArea()
        applyFullscreen()
    }

    /**
     * Keeps the ≡ chip clear of the status bar and a notch. When the window already reserves the
     * system bars the insets arrive as zero, so this never double-pads.
     */
    private fun applySafeArea() {
        root.setOnApplyWindowInsetsListener { _, insets ->
            val top: Int
            val left: Int
            val right: Int
            if (Build.VERSION.SDK_INT >= 30) {
                val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                top = bars.top
                left = bars.left
                right = bars.right
            } else {
                @Suppress("DEPRECATION")
                top = insets.systemWindowInsetTop
                @Suppress("DEPRECATION")
                left = insets.systemWindowInsetLeft
                @Suppress("DEPRECATION")
                right = insets.systemWindowInsetRight
            }
            if (::chip.isInitialized) {
                (chip.layoutParams as? FrameLayout.LayoutParams)?.let { lp ->
                    val wantTop = dp(8) + top
                    val wantRight = dp(8) + right
                    if (lp.topMargin != wantTop || lp.rightMargin != wantRight) {
                        lp.topMargin = wantTop
                        lp.rightMargin = wantRight
                        chip.layoutParams = lp
                    }
                }
            }
            insets
        }
    }

    private fun applyFullscreen() {
        fullscreen = prefs().getBoolean("fullscreen", false)
        applySystemUi()
    }

    private fun setFullscreen(on: Boolean) {
        fullscreen = on
        prefs().edit().putBoolean("fullscreen", on).apply()
        applySystemUi()
        toast(if (on) "已进入全屏阅读，按返回键恢复工具栏" else "已退出全屏阅读")
        diag.log(JSONObject().put("event", "marker").put("what", "fullscreen").put("value", on))
    }

    private fun applySystemUi() {
        try {
            val v = window.decorView
            if (fullscreen) {
                @Suppress("DEPRECATION")
                v.systemUiVisibility = (
                    View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or
                        View.SYSTEM_UI_FLAG_FULLSCREEN or
                        View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
                        View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
                        View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
                        View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    )
            } else {
                @Suppress("DEPRECATION")
                v.systemUiVisibility = View.SYSTEM_UI_FLAG_VISIBLE
            }
        } catch (e: Exception) {
        }
        // In fullscreen the page may reach the physical edges, so let it use the notch area;
        // outside fullscreen keep the default so the system reserves a safe area.
        if (Build.VERSION.SDK_INT >= 28) {
            try {
                window.attributes = window.attributes.apply {
                    layoutInDisplayCutoutMode = if (fullscreen) {
                        WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
                    } else {
                        WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT
                    }
                }
            } catch (e: Exception) {
            }
        }
        if (::chip.isInitialized) {
            chip.visibility = if (fullscreen) View.GONE else View.VISIBLE
        }
    }

    private fun cookieFor(url: String): String? {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            return try {
                CookieManager.getInstance().getCookie(url)
            } catch (e: Exception) {
                null
            }
        }
        var result: String? = null
        val latch = java.util.concurrent.CountDownLatch(1)
        val posted = ui.post {
            try {
                result = CookieManager.getInstance().getCookie(url)
            } catch (e: Exception) {
            }
            latch.countDown()
        }
        if (posted) {
            try {
                latch.await(2, java.util.concurrent.TimeUnit.SECONDS)
            } catch (e: InterruptedException) {
            }
        }
        return result
    }

    @Suppress("SetJavaScriptEnabled")
    private fun configureWebView() {
        val s = webView.settings
        s.javaScriptEnabled = true
        s.domStorageEnabled = true
        s.databaseEnabled = true
        s.allowFileAccess = false
        s.allowContentAccess = true
        s.javaScriptCanOpenWindowsAutomatically = false
        s.mediaPlaybackRequiresUserGesture = true
        s.useWideViewPort = true
        s.loadWithOverviewMode = false
        s.cacheMode = WebSettings.LOAD_DEFAULT
        s.safeBrowsingEnabled = true
        s.textZoom = textZoom
        s.setSupportZoom(false)
        s.builtInZoomControls = false
        s.displayZoomControls = false

        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(webView, true)
        }

        webViewUserAgent = try {
            s.userAgentString ?: ""
        } catch (e: Exception) {
            ""
        }

        webView.settings.userAgentString = webView.settings.userAgentString + " YunTavern/0.11.0"
        if (runtimeCacheChanged) webView.clearCache(true)
        webView.addJavascriptInterface(DiagBridge(), "YtDiag")
        webView.addJavascriptInterface(RestoreBridge(), "YtRestore")
        webView.addJavascriptInterface(StoryTextBridge(), "YtStoryText")
        webView.webViewClient = Client()
        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView,
                callback: ValueCallback<Array<Uri>>,
                params: WebChromeClient.FileChooserParams
            ): Boolean {
                filePathCallback?.onReceiveValue(null)
                filePathCallback = callback
                val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "*/*"
                    putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE)
                }
                return try {
                    @Suppress("DEPRECATION")
                    startActivityForResult(Intent.createChooser(intent, "选择文件"), REQ_FILE)
                    true
                } catch (e: Exception) {
                    filePathCallback = null
                    false
                }
            }
        }
        webView.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            try {
                val request = DownloadManager.Request(Uri.parse(url))
                if (!mimeType.isNullOrBlank()) request.setMimeType(mimeType)
                if (!userAgent.isNullOrBlank()) request.addRequestHeader("User-Agent", userAgent)
                CookieManager.getInstance().getCookie(url)?.let { request.addRequestHeader("Cookie", it) }
                val name = URLUtil.guessFileName(url, contentDisposition, mimeType)
                request.setTitle(name)
                request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
                (getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager).enqueue(request)
                toast("开始下载：$name")
                diag.log(JSONObject().put("event", "download").put("name", name))
            } catch (e: Exception) {
                toast("下载失败：${e.message}")
            }
        }
    }

    private fun buildStart(): View {
        val overlay = FrameLayout(this).apply {
            setBackgroundColor(0xFFF7F4EE.toInt())
            visibility = View.GONE
        }
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
        }
        box.addView(TextView(this).apply {
            text = "云酒馆"
            textSize = 30f
            setTextColor(0xFF2A2A2A.toInt())
        })
        box.addView(TextView(this).apply {
            text = "安卓专用客户端 · 诊断版 v" + BuildConfig.VERSION_NAME
            textSize = 13f
            setTextColor(0xFF777777.toInt())
            setPadding(0, dp(6), 0, dp(24))
        })
        box.addView(TextView(this).apply {
            text = "云酒馆地址"
            textSize = 14f
            setTextColor(0xFF555555.toInt())
        })
        urlInput = EditText(this).apply {
            hint = "https://你的酒馆地址"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            setSingleLine(true)
            setText(prefs().getString("base_url", "") ?: "")
        }
        urlInput.setOnEditorActionListener { _, _, _ ->
            loadUrl(urlInput.text.toString())
            true
        }
        box.addView(urlInput, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            topMargin = dp(6)
        })
        val open = Button(this).apply {
            text = "打开"
            isAllCaps = false
            setOnClickListener { loadUrl(urlInput.text.toString()) }
        }
        box.addView(open, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            topMargin = dp(12)
        })
        box.addView(TextView(this).apply {
            text = "登录信息只保存在本机。诊断日志只记耗时、楼层数、内存和按钮标识，不记聊天正文。\n右上角 ≡ 打开诊断与重开面板。"
            textSize = 12f
            setTextColor(0xFF888888.toInt())
            setPadding(0, dp(18), 0, 0)
        })
        val wrap = FrameLayout(this)
        val width = minOf(dp(520), resources.displayMetrics.widthPixels - dp(64))
        wrap.addView(box, FrameLayout.LayoutParams(width, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER).apply {
            setMargins(dp(16), dp(16), dp(16), dp(16))
        })
        overlay.addView(wrap, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        return overlay
    }

    private fun buildPanel(): View {
        val overlay = FrameLayout(this).apply {
            setBackgroundColor(0x99000000.toInt())
            visibility = View.GONE
            isClickable = true
            setOnClickListener { hidePanel() }
        }
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(16), dp(20), dp(16))
            setBackgroundColor(0xFFFDFDFD.toInt())
            isClickable = true
        }
        card.addView(TextView(this).apply {
            text = "诊断与重开"
            textSize = 18f
            setTextColor(0xFF222222.toInt())
        })
        statusTv = TextView(this).apply {
            textSize = 12.5f
            setTextColor(0xFF333333.toInt())
            setPadding(0, dp(10), 0, dp(10))
            typeface = Typeface.MONOSPACE
        }
        card.addView(statusTv)

        val zoomRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        zoomRow.addView(Button(this).apply {
            text = "−"
            isAllCaps = false
            textSize = 18f
            setOnClickListener { changePageZoom(-10) }
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        pageTv = TextView(this).apply {
            text = "缩放 $pageZoom%"
            textSize = 15f
            gravity = Gravity.CENTER
            setTextColor(0xFF222222.toInt())
        }
        zoomRow.addView(pageTv, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 2f))
        zoomRow.addView(Button(this).apply {
            text = "+"
            isAllCaps = false
            textSize = 18f
            setOnClickListener { changePageZoom(10) }
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        card.addView(zoomRow)

        addAction(card, "刷新页面（保留缓存与登录）") {
            mark("reload")
            webView.reload()
        }
        addAction(card, "清 HTTP 缓存后重开（保留登录与网页数据）") {
            mark("reload_clear_http")
            webView.clearCache(true)
            webView.reload()
        }
        addAction(card, "清网页数据后重开（登录保留，剧情包会重下）") {
            confirmClearData()
        }
        packButton = addAction(card, "下载完整剧情包") { togglePackDownload() }
        updatePackButton()
        addAction(card, "导出诊断记录") { exportDiag() }
        addAction(card, "清除阅读位置与草稿（不动云端存档）") { confirmClearRestore() }
        addAction(card, "清除本机缓存（剧情包与静态资源）") { confirmClearStatic() }
        addAction(card, if (fullscreen) "退出全屏阅读" else "全屏阅读（隐藏工具栏与系统栏）") {
            setFullscreen(!fullscreen)
            hidePanel()
        }
        addAction(card, "修改酒馆地址") {
            hidePanel()
            urlInput.setText(prefs().getString("base_url", "") ?: "")
            startOverlay.visibility = View.VISIBLE
        }
        addAction(card, "设置保存的账号密码") { showCredentialDialog() }
        addAction(card, "填入已保存的账号密码") { fillSavedCredentials() }
        addAction(card, "忘记已保存的登录") { confirmForgetLogin() }
        addAction(card, "关闭") { hidePanel() }
        card.addView(TextView(this).apply {
            text = "每次清缓存或清数据前都会自动记一条标记，导出后可对照“哪一步恢复了”。"
            textSize = 11.5f
            setTextColor(0xFF888888.toInt())
            setPadding(0, dp(10), 0, 0)
        })
        val scroll = ScrollView(this).apply { addView(card) }
        overlay.addView(scroll, FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ).apply {
            setMargins(dp(24), dp(36), dp(24), dp(36))
        })
        return overlay
    }

    private fun addAction(parent: LinearLayout, label: String, action: () -> Unit): Button {
        val b = Button(this).apply {
            text = label
            textSize = 13f
            isAllCaps = false
            setOnClickListener { action() }
        }
        parent.addView(b, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            topMargin = dp(4)
        })
        return b
    }

    private fun updatePackButton() {
        packButton?.text = when {
            packRunning && packPaused -> "正在暂停下载…"
            packRunning -> "暂停下载 $packStatus"
            packStatus.isNotBlank() -> packStatus
            else -> "下载完整剧情包"
        }
    }

    private fun togglePackDownload() {
        if (packRunning) {
            packPaused = true
            updatePackButton()
            return
        }
        val url = prefs().getString("base_url", null) ?: return toast("请先设置酒馆地址")
        packRunning = true
        packPaused = false
        packStatus = ""
        updatePackButton()
        packExecutor.execute {
            val result = try {
                staticCache.downloadStory(url, { packPaused || isDestroyed }) { bytes, total ->
                    ui.post {
                        packStatus = if (bytes == total) "校验并准备原文" else "${bytes * 100 / total}%"
                        updatePackButton()
                    }
                }
                "剧情包及原文索引已在本机"
            } catch (_: InterruptedException) {
                "继续下载剧情包"
            } catch (e: Exception) {
                android.util.Log.w("CloudTavern", "Story download failed", e)
                "下载未完成 · 点击重试"
            }
            ui.post {
                packRunning = false
                packStatus = result
                updatePackButton()
                if (panelVisible) updateStatus()
            }
        }
    }

    private fun confirmClearData() {
        AlertDialog.Builder(this)
            .setTitle("清网页缓存后重开？")
            .setMessage("会清除网页缓存并重新打开页面。本机待上传存档、阅读位置和草稿会保留。")
            .setPositiveButton("清除并重开") { _, _ ->
                mark("reload_clear_data")
                webView.clearCache(true)
                webView.clearFormData()
                webView.reload()
            }
            .setNegativeButton("取消", null)
            .show()
    }

    private fun confirmClearRestore() {
        AlertDialog.Builder(this)
            .setTitle("清除阅读位置与草稿？")
            .setMessage("只删除本机记录的上次阅读楼层、所选回复位置和未发送草稿，不影响云端聊天、预设、登录与诊断日志。")
            .setPositiveButton("清除") { _, _ ->
                val n = restore.clear()
                restoreCount = 0
                restoreLast = 0L
                if (panelVisible) updateStatus()
                toast("已清除 $n 条本机恢复记录")
            }
            .setNegativeButton("取消", null)
            .show()
    }

    private fun confirmClearStatic() {
        AlertDialog.Builder(this)
            .setTitle("清除本机缓存？")
            .setMessage("会删除本机已校验的剧情数据包和已缓存的脚本、样式与图片，下次打开会按需重新下载。不影响登录、网页存档与阅读记录。")
            .setPositiveButton("清除") { _, _ ->
                val n = staticCache.clear()
                packExecutor.execute { storyTexts.clear(); ui.post { automaticPreparationStarted = false; webView.reload() } }
                if (panelVisible) updateStatus()
                toast("已清除 $n 个缓存条目")
            }
            .setNegativeButton("取消", null)
            .show()
    }

    private fun initZooms() {
        val p = prefs()
        pageZoom = p.getInt("page_zoom", 150).coerceIn(80, 200)
        textZoom = 100
    }

    private fun changePageZoom(delta: Int) {
        pageZoom = (pageZoom + delta).coerceIn(80, 200)
        prefs().edit().putInt("page_zoom", pageZoom).apply()
        textZoom = 100
        webView.settings.textZoom = 100
        if (::pageTv.isInitialized) pageTv.text = "缩放 $pageZoom%"
        applyZoom()
        diag.log(JSONObject().put("event", "marker").put("what", "zoom").put("value", pageZoom))
    }

    private fun showPanel() {
        val t0 = SystemClock.uptimeMillis()
        panelVisible = true
        panelOverlay.visibility = View.VISIBLE
        panelOverlay.viewTreeObserver.addOnPreDrawListener(object : ViewTreeObserver.OnPreDrawListener {
            override fun onPreDraw(): Boolean {
                if (panelOverlay.viewTreeObserver.isAlive) {
                    panelOverlay.viewTreeObserver.removeOnPreDrawListener(this)
                }
                lastPanelMs = (SystemClock.uptimeMillis() - t0).toInt()
                diag.log(JSONObject().put("event", "panel_open").put("ms", lastPanelMs))
                return true
            }
        })
        refreshCacheSize()
        updateStatus()
    }

    private fun hidePanel() {
        panelVisible = false
        panelOverlay.visibility = View.GONE
    }

    private fun updateStatus() {
        val secs = (System.currentTimeMillis() - sessionStartAt) / 1000
        val sb = StringBuilder()
        sb.append("页面：").append(safeHost(webView.url)).append('\n')
        sb.append("消息：").append(if (lastMsg >= 0) "$lastMsg 楼" else "—")
        sb.append("（已挂载 ").append(if (lastMounted >= 0) lastMounted else "—").append(" 楼）\n")
        sb.append("DOM 节点：").append(if (lastDom >= 0) lastDom else "—").append('\n')
        sb.append("JS 堆：").append(if (lastHeap > 0) fmtMb(lastHeap) else "—").append('\n')
        sb.append("长任务：").append(ltCount).append(" 次 / ").append(ltTotal).append(" ms\n")
        sb.append("上次页面加载：").append(if (lastLoadMs >= 0) "$lastLoadMs ms" else "—").append('\n')
        sb.append("本次打开：").append(String.format(Locale.US, "%d:%02d", secs / 60, secs % 60)).append('\n')
        sb.append("网页数据：").append(if (cacheBytes >= 0) fmtMb(cacheBytes) else "统计中…").append('\n')
        sb.append("恢复记录：").append(if (restoreCount >= 0) "$restoreCount 个会话" else "统计中…")
        if (restoreLast > 0) {
            sb.append("（最后 ").append(SimpleDateFormat("HH:mm", Locale.US).format(Date(restoreLast))).append("）")
        }
        sb.append('\n')
        if (lastRestoreMs >= 0) {
            sb.append("上次恢复：").append(lastRestoreMs).append(" ms")
            if (lastRestoreFloor >= 0) sb.append("（第 ").append(lastRestoreFloor).append(" 楼）")
            sb.append('\n')
        }
        if (lastPanelMs >= 0) {
            sb.append("面板打开：").append(lastPanelMs).append(" ms\n")
        }
        sb.append("本机缓存：").append(staticCache.summaryLine()).append('\n')
        sb.append("  ").append(staticCache.pinnedLine()).append(" · ").append(staticCache.assetsLine()).append('\n')
        if (webCacheZero > 0) {
            sb.append("网页缓存：复用 ").append(webCacheZero).append(" 个")
            if (webCacheSaved > 0) sb.append(" / 省 ").append(fmtMb(webCacheSaved))
            sb.append('\n')
        }
        sb.append("全屏阅读：").append(if (fullscreen) "开（返回键退出）" else "关").append('\n')
        sb.append("缩放：").append(
            when {
                pageZoom == 100 -> "关闭（100%）"
                zoomStatus.isNotBlank() -> zoomStatus
                else -> "等待页面加载"
            }
        ).append('\n')
        sb.append("WebView：").append(webViewVersion).append("（").append(webViewProvider).append("）\n")
        sb.append("能力：").append(capLine)
        statusTv.text = sb.toString()
    }

    private fun refreshCacheSize() {
        io.execute {
            val total = sizeOf(File(dataDir, "app_webview")) + sizeOf(cacheDir)
            val stats = restore.stats()
            cacheBytes = total
            restoreCount = stats.optInt("count")
            restoreLast = stats.optLong("last")
            if (panelVisible) ui.post { updateStatus() }
        }
    }

    private fun sizeOf(f: File?): Long {
        if (f == null || !f.exists()) return 0L
        return try {
            f.walkBottomUp().filter { it.isFile }.sumOf { it.length() }
        } catch (e: Exception) {
            0L
        }
    }

    private fun mark(what: String) {
        diag.log(
            JSONObject()
                .put("event", "marker")
                .put("what", what)
                .put("msg", lastMsg)
                .put("dom", lastDom)
                .put("lt", ltCount)
        )
    }

    private fun exportDiag() {
        val name = "yuntavern-diag-" + SimpleDateFormat("yyyyMMdd-HHmm", Locale.US).format(Date()) + ".txt"
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "text/plain"
            putExtra(Intent.EXTRA_TITLE, name)
        }
        try {
            @Suppress("DEPRECATION")
            startActivityForResult(intent, REQ_EXPORT)
        } catch (e: Exception) {
            toast("无法打开保存对话框")
        }
    }

    private fun headerText(): String {
        val sb = StringBuilder()
        sb.append("# 云酒馆安卓诊断\n")
        sb.append("导出时间: ").append(SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(Date())).append('\n')
        sb.append("应用: ").append(BuildConfig.VERSION_NAME).append(" (").append(BuildConfig.VERSION_CODE).append(")\n")
        sb.append("设备: ").append(Build.MODEL).append(" / Android ").append(Build.VERSION.RELEASE).append(" (API ").append(Build.VERSION.SDK_INT).append(")\n")
        sb.append("WebView: ").append(webViewVersion).append('\n')
        sb.append("站点: ").append(safeHost(webView.url)).append('\n')
        sb.append("本次启动: ").append(SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(Date(sessionStartAt))).append('\n')
        sb.append("----\n")
        return sb.toString()
    }

    private fun injectDiag() {
        try {
            val js = assets.open("diag.js").bufferedReader().use { it.readText() }
            webView.evaluateJavascript(js, null)
        } catch (e: Exception) {
        }
    }

    private fun injectCap() {
        try {
            val js = assets.open("cap.js").bufferedReader().use { it.readText() }
            webView.evaluateJavascript(js, null)
        } catch (e: Exception) {
        }
    }

    private fun injectSession() {
        try {
            val js = assets.open("session.js").bufferedReader().use { it.readText() }
            val token = "window.__ytRestoreToken=" + JSONObject.quote(restoreToken) + ";\n"
            val client = "window.__YT_TABLET__=true; import('/scripts/extensions/third-party/mmddj/clients/cloud-tavern/sync/tablet-adapter.mjs?v=0.10.0').catch(function(e){console.warn('客户端同步暂不可用',e)});\n"
            webView.evaluateJavascript(token + js + client, null)
        } catch (e: Exception) {
        }
    }

    private fun applyZoom() {
        pageLayout.zoomPercent = pageZoom
        zoomStatus = "已应用整页 $pageZoom%"
        if (panelVisible) updateStatus()
    }

    private fun loadUrl(raw: String) {
        val url = normalizeUrl(raw)
        if (url == null) {
            toast("地址无效，请输入 http:// 或 https:// 开头的完整网址")
            return
        }
        prefs().edit().putString("base_url", url).apply()
        startOverlay.visibility = View.GONE
        diag.log(JSONObject().put("event", "user_open").put("host", safeHost(url)))
        webView.loadUrl(url)
    }

    private fun normalizeUrl(raw: String): String? {
        var s = raw.trim()
        if (s.isEmpty()) return null
        if (!s.startsWith("http://") && !s.startsWith("https://")) s = "https://$s"
        val uri = Uri.parse(s)
        val scheme = uri.scheme ?: return null
        if (scheme != "http" && scheme != "https") return null
        if (uri.host.isNullOrBlank()) return null
        return s
    }

    private fun safeHost(url: String?): String {
        if (url.isNullOrBlank()) return "—"
        return try {
            Uri.parse(url).host ?: "—"
        } catch (e: Exception) {
            "—"
        }
    }

    private fun handleAuth(handler: HttpAuthHandler, host: String, realm: String) {
        prefs().edit().putString("auth_realm", realm).apply()
        val saved = secure.load()
        if (saved != null && autoAuthCount < 100) {
            autoAuthCount++
            primeAuth(host, realm, saved.first, saved.second)
            diag.log(JSONObject().put("event", "auth_auto"))
            handler.proceed(saved.first, saved.second)
            return
        }
        askAuth(handler, host, realm, saved?.first)
    }

    private fun primeAuth(host: String, realm: String, user: String, pass: String) {
        try {
            WebViewDatabase.getInstance(this).setHttpAuthUsernamePassword(host, realm, user, pass)
        } catch (e: Exception) {
        }
    }

    private fun primeSavedAuth() {
        val creds = secure.load() ?: return
        val host = Uri.parse(prefs().getString("base_url", "") ?: "").host ?: return
        val realm = prefs().getString("auth_realm", "SillyTavern") ?: "SillyTavern"
        primeAuth(host, realm, creds.first, creds.second)
    }

    private fun askAuth(handler: HttpAuthHandler, host: String, realm: String, knownUser: String?) {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(8), dp(20), dp(8))
        }
        val user = EditText(this).apply {
            hint = "用户名"
            inputType = InputType.TYPE_CLASS_TEXT
            if (!knownUser.isNullOrBlank()) setText(knownUser)
        }
        val pass = EditText(this).apply {
            hint = "密码"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
        }
        val remember = CheckBox(this).apply {
            text = "记住账号密码"
            isChecked = true
        }
        box.addView(user)
        box.addView(pass)
        box.addView(remember)
        AlertDialog.Builder(this)
            .setTitle("需要登录：$host")
            .setView(box)
            .setPositiveButton("确定") { _, _ ->
                val u = user.text.toString()
                val p = pass.text.toString()
                if (remember.isChecked) {
                    secure.save(u, p)
                    primeAuth(host, realm, u, p)
                }
                diag.log(JSONObject().put("event", "auth_dialog").put("remember", remember.isChecked))
                handler.proceed(u, p)
            }
            .setNegativeButton("取消") { _, _ -> handler.cancel() }
            .setOnCancelListener { handler.cancel() }
            .show()
    }

    private fun showCredentialDialog() {
        val saved = secure.load()
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(8), dp(20), dp(8))
        }
        val user = EditText(this).apply {
            hint = "用户名"
            inputType = InputType.TYPE_CLASS_TEXT
            setText(saved?.first ?: "")
        }
        val pass = EditText(this).apply {
            hint = "密码"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            setText(saved?.second ?: "")
        }
        box.addView(user)
        box.addView(pass)
        AlertDialog.Builder(this)
            .setTitle("保存账号密码")
            .setMessage("只保存在本机，用于 HTTP 登录自动验证或登录页一键填入。")
            .setView(box)
            .setPositiveButton("保存") { _, _ ->
                val u = user.text.toString()
                val p = pass.text.toString()
                secure.save(u, p)
                val host = Uri.parse(prefs().getString("base_url", "") ?: "").host
                val realm = prefs().getString("auth_realm", "SillyTavern") ?: "SillyTavern"
                if (!host.isNullOrBlank()) primeAuth(host, realm, u, p)
                toast("已保存账号密码")
            }
            .setNegativeButton("取消", null)
            .show()
    }

    private fun autoFillLogin() {
        val creds = secure.load() ?: return
        val u = JSONObject.quote(creds.first)
        val p = JSONObject.quote(creds.second)
        val js = "(function(u,p){try{" +
            "var ps=Array.prototype.slice.call(document.querySelectorAll('input[type=password]'));" +
            "if(!ps.length)return;" +
            "var pw=ps[0];if(pw.offsetParent===null)return;" +
            "var form=pw.form||document;" +
            "var us=form.querySelector('input[type=text],input[type=email],input:not([type])');" +
            "if(us&&!us.value){us.value=u;us.dispatchEvent(new Event('input',{bubbles:true}));us.dispatchEvent(new Event('change',{bubbles:true}));}" +
            "if(!pw.value){pw.value=p;pw.dispatchEvent(new Event('input',{bubbles:true}));pw.dispatchEvent(new Event('change',{bubbles:true}));}" +
            "}catch(e){}})($u,$p)"
        webView.evaluateJavascript(js, null)
    }

    private fun fillSavedCredentials() {
        val creds = secure.load()
        if (creds == null) {
            toast("还没有保存过账号密码")
            return
        }
        val u = JSONObject.quote(creds.first)
        val p = JSONObject.quote(creds.second)
        val js = "(function(u,p){try{" +
            "var ps=Array.prototype.slice.call(document.querySelectorAll('input[type=password]'));" +
            "if(!ps.length)return 'nofield';" +
            "var pw=ps[0];var form=pw.form||document;" +
            "var us=form.querySelector('input[type=text],input[type=email],input:not([type])');" +
            "if(us){us.value=u;us.dispatchEvent(new Event('input',{bubbles:true}));us.dispatchEvent(new Event('change',{bubbles:true}));}" +
            "pw.value=p;pw.dispatchEvent(new Event('input',{bubbles:true}));pw.dispatchEvent(new Event('change',{bubbles:true}));" +
            "return 'ok';}catch(e){return 'err';}})($u,$p)"
        webView.evaluateJavascript(js) { result ->
            toast(if (result != null && result.contains("ok")) "已填入，点登录即可" else "页面上没找到登录框")
        }
    }

    private fun confirmForgetLogin() {
        AlertDialog.Builder(this)
            .setTitle("忘记已保存的登录？")
            .setMessage("只删除应用里保存的账号密码，不影响网页登录状态和云端存档。")
            .setPositiveButton("删除") { _, _ ->
                secure.clear()
                try {
                    WebViewDatabase.getInstance(this).clearHttpAuthUsernamePassword()
                } catch (e: Exception) {
                }
                toast("已删除保存的账号密码")
            }
            .setNegativeButton("取消", null)
            .show()
    }

    private fun prefs() = getSharedPreferences("app", Context.MODE_PRIVATE)

    private fun dp(v: Int): Int = TypedValue.applyDimension(
        TypedValue.COMPLEX_UNIT_DIP,
        v.toFloat(),
        resources.displayMetrics
    ).toInt()

    private fun fmtMb(bytes: Long): String = String.format(Locale.US, "%.1f MB", bytes / 1048576.0)

    private fun toast(msg: String) {
        Toast.makeText(this, msg, Toast.LENGTH_SHORT).show()
    }

    private inner class Client : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val url = request.url
            val scheme = url.scheme ?: return true
            if (scheme == "http" || scheme == "https") return false
            return try {
                startActivity(Intent(Intent.ACTION_VIEW, url))
                true
            } catch (e: Exception) {
                true
            }
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
            pageStartAt = System.currentTimeMillis()
            autoAuthCount = 0
            staticCache.resetPrefetchBudget()
            diag.log(JSONObject().put("event", "page_start").put("host", safeHost(url)))
        }

        override fun onPageFinished(view: WebView, url: String?) {
            if (pageStartAt > 0) lastLoadMs = System.currentTimeMillis() - pageStartAt
            diag.log(
                JSONObject()
                    .put("event", "page_finish")
                    .put("host", safeHost(url))
                    .put("load_ms", lastLoadMs)
            )
            injectDiag()
            injectCap()
            injectSession()
            if (!automaticPreparationStarted && !packRunning && !packPaused) {
                automaticPreparationStarted = true
                togglePackDownload()
            }
            ui.postDelayed({ autoFillLogin() }, 1200)
            applyZoom()
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame) {
                diag.log(
                    JSONObject()
                        .put("event", "page_error")
                        .put("code", error.errorCode)
                        .put("desc", error.description?.toString() ?: "")
                )
            }
        }

        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            try {
                if (request.method != "GET") return null
                val base = prefs().getString("base_url", null) ?: return null
                val b = Uri.parse(base)
                val origin = "${b.scheme}://${b.authority}"
                val nativeIndex = Regex("/__yt_story_cache/([0-9a-f]{64})/index.json").matchEntire(request.url.path.orEmpty())
                if (request.url.scheme == b.scheme && request.url.authority == b.authority && nativeIndex != null) {
                    val stream = storyTexts.openIndex(nativeIndex.groupValues[1]) ?: return null
                    return WebResourceResponse("application/json", "UTF-8", stream)
                }
                val resp = staticCache.handle(request, origin)
                if (resp != null && panelVisible) ui.post { updateStatus() }
                return resp
            } catch (e: Exception) {
                return null
            }
        }

        override fun onReceivedHttpAuthRequest(view: WebView, handler: HttpAuthHandler, host: String, realm: String) {
            handleAuth(handler, host, realm)
        }
    }

    private inner class StoryTextBridge {
        @JavascriptInterface
        fun indexUrl(packUrl: String, version: String): String {
            val base = Uri.parse(prefs().getString("base_url", "") ?: "")
            val url = Uri.parse(packUrl)
            if (base.scheme != url.scheme || base.authority != url.authority) return ""
            val hash = storyTexts.indexHash(packUrl, version)
            return if (hash.isBlank()) "" else "${base.scheme}://${base.authority}/__yt_story_cache/$hash/index.json"
        }
        @JavascriptInterface
        fun readText(packHash: String, textHash: String): String = storyTexts.readText(packHash, textHash)
    }

    private inner class RestoreBridge {
        private fun userTag(): String = try {
            secure.load()?.first ?: ""
        } catch (e: Exception) {
            ""
        }

        private fun allowedHost(host: String): Boolean {
            val base = prefs().getString("base_url", null) ?: return false
            return Uri.parse(base).authority == host
        }

        @JavascriptInterface
        fun save(token: String, payload: String) {
            if (token != restoreToken) return
            val record = try { JSONObject(payload) } catch (_: Exception) { return }
            val requestId = JSONObject.quote(record.optString("requestId"))
            val host = record.optString("host")
            if (!allowedHost(host)) return
            restore.save(userTag(), payload) { saved ->
                val count = if (saved) restore.stats().optInt("count") else restoreCount
                ui.post {
                    if (saved) {
                        restoreLast = System.currentTimeMillis()
                        restoreCount = count
                        if (panelVisible) updateStatus()
                    } else {
                        diag.log(JSONObject().put("event", "local_draft_save_failed"))
                    }
                    webView.evaluateJavascript(
                        "window.__ytSession && window.__ytSession.ack($requestId, $saved)", null
                    )
                }
            }
        }

        @JavascriptInterface
        fun load(token: String, host: String, characterId: String, groupId: String, chatId: String): String {
            if (token != restoreToken) return ""
            if (!allowedHost(host)) return ""
            return restore.load(host, userTag(), characterId, groupId, chatId) ?: ""
        }

        @JavascriptInterface
        fun beginExport(token: String, bytes: Long): Boolean = token == restoreToken && !exportPickerOpen && nativeExport.begin(bytes)

        @JavascriptInterface
        fun appendExport(token: String, encoded: String): Boolean = token == restoreToken && nativeExport.append(encoded)

        @JavascriptInterface
        fun finishExport(token: String): Boolean {
            if (token != restoreToken || !nativeExport.finish()) return false
            exportPickerOpen = true
            ui.post {
                val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "application/json"
                    putExtra(Intent.EXTRA_TITLE, "云酒馆本机存档.json")
                }
                try { startActivityForResult(intent, REQ_CHAT_EXPORT) }
                catch (_: Exception) { exportPickerOpen = false; toast("无法打开保存窗口，本机存档仍保留") }
            }
            return true
        }

        @JavascriptInterface
        fun toast(token: String, msg: String) {
            if (token != restoreToken) return
            val text = msg.take(120)
            ui.post { this@MainActivity.toast(text) }
        }
    }

    private inner class DiagBridge {
        @JavascriptInterface
        fun post(json: String) {
            if (json.length > 8192) return
            val now = System.currentTimeMillis()
            synchronized(this) {
                if (now - rateStart > 1000L) {
                    rateStart = now
                    rateCount = 0
                }
                rateCount++
                if (rateCount > 150) return
            }
            diag.logJs(json)
            try {
                val o = JSONObject(json)
                when (o.optString("type")) {
                    "snap" -> {
                        lastMsg = o.optInt("msg", -1)
                        lastMounted = o.optInt("mounted", -1)
                        lastDom = o.optInt("dom", -1)
                        lastHeap = o.optLong("heap", -1L)
                    }
                    "longtask" -> {
                        ltCount++
                        ltTotal += o.optLong("dur", 0L)
                    }
                    "restore" -> {
                        lastRestoreMs = o.optLong("ms", -1L)
                        lastRestoreFloor = o.optInt("mesid", -1)
                        if (panelVisible) ui.post { updateStatus() }
                    }
                    "cap" -> {
                        val mark = { ok: Boolean -> if (ok) "✓" else "✗" }
                        capLine = buildString {
                            append("模块").append(mark(o.optBoolean("esm")))
                            append(" 动态导入").append(mark(o.optString("dimport") == "ok"))
                            append(" iframe").append(mark(o.optBoolean("iframe")))
                            append(" IndexedDB").append(mark(o.optString("idb") == "ok"))
                            append(" 解压").append(mark(o.optBoolean("ds")))
                            append(" · SW ").append(if (o.optBoolean("ctrl")) "接管中" else if (o.optBoolean("sw")) "未接管" else "无")
                        }
                        diag.log(
                            JSONObject().put("event", "capability")
                                .put("esm", o.optBoolean("esm"))
                                .put("dimport", o.optString("dimport"))
                                .put("iframe", o.optBoolean("iframe"))
                                .put("idb", o.optString("idb"))
                                .put("ds", o.optBoolean("ds"))
                                .put("sw", o.optBoolean("sw"))
                                .put("ctrl", o.optBoolean("ctrl"))
                                .put("webview", webViewVersion)
                                .put("provider", webViewProvider)
                        )
                        if (panelVisible) ui.post { updateStatus() }
                    }
                    "res" -> {
                        webCacheZero = o.optInt("zero", -1)
                        webCacheSaved = o.optLong("saved", -1L)
                        if (panelVisible) ui.post { updateStatus() }
                    }
                }
            } catch (e: Exception) {
            }
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (panelOverlay.visibility == View.VISIBLE) {
            hidePanel()
            return
        }
        if (fullscreen) {
            setFullscreen(false)
            return
        }
        if (startOverlay.visibility == View.VISIBLE && webView.url != null) {
            startOverlay.visibility = View.GONE
            return
        }
        if (webView.canGoBack()) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        diag.log(JSONObject().put("event", "config_change"))
        applyZoom()
    }

    override fun onResume() {
        super.onResume()
        diag.log(JSONObject().put("event", "app_resume"))
    }

    override fun onPause() {
        super.onPause()
        try {
            webView.evaluateJavascript(
                "(function(){try{window.__ytSession&&window.__ytSession.flush()}catch(e){}})()",
                null
            )
        } catch (e: Exception) {
        }
        CookieManager.getInstance().flush()
        diag.log(JSONObject().put("event", "app_pause"))
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == REQ_FILE) {
            val cb = filePathCallback ?: return
            filePathCallback = null
            var results: Array<Uri>? = null
            if (resultCode == RESULT_OK && data != null) {
                val clip = data.clipData
                results = if (clip != null) {
                    Array(clip.itemCount) { clip.getItemAt(it).uri }
                } else {
                    data.data?.let { arrayOf(it) }
                }
            }
            cb.onReceiveValue(results)
            return
        }
        if (requestCode == REQ_EXPORT) {
            if (resultCode == RESULT_OK) {
                data?.data?.let { uri ->
                    diag.exportTo(uri, headerText()) { ok ->
                        ui.post { toast(if (ok) "诊断已导出" else "导出失败") }
                    }
                }
            }
            return
        }
        if (requestCode == REQ_CHAT_EXPORT) {
            if (resultCode != RESULT_OK || data?.data == null) exportPickerOpen = false
            if (resultCode == RESULT_OK) {
                data?.data?.let { uri ->
                    io.execute {
                        val saved = try {
                            contentResolver.openOutputStream(uri, "wt")?.use { out ->
                                nativeExport.ready.inputStream().use { it.copyTo(out) }
                            } ?: throw IllegalStateException("export_open_failed")
                            true
                        } catch (_: Exception) { false }
                        exportPickerOpen = false
                        ui.post { toast(if (saved) "本机存档已导出" else "导出失败，本机存档仍保留") }
                    }
                }
            }
            return
        }
        super.onActivityResult(requestCode, resultCode, data)
    }

    override fun onDestroy() {
        nativeExport.abort()
        packPaused = true
        packExecutor.shutdown()
        ui.removeCallbacksAndMessages(null)
        io.shutdown()
        super.onDestroy()
    }
}
