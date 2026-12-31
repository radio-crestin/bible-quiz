package ro.versetebiblice.concurs

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Build.VERSION.SDK_INT
import android.os.Bundle
import android.os.Message
import android.provider.MediaStore
import android.util.Base64
import android.view.View
import android.view.WindowInsets.Type
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import org.json.JSONObject.quote

/** The site, as an app: one web view over the whole screen, and only what a page can't do in one by itself. */
class Quiz : Activity() {
    private val site = Uri.parse(BuildConfig.SITE)
    private lateinit var web: WebView
    private var drawn = false
    private var reveal = {}
    private var asked: ValueCallback<Array<Uri>>? = null

    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        web = WebView(this)
        web.setBackgroundColor(getColor(R.color.blue))
        web.isVerticalScrollBarEnabled = false
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            setSupportMultipleWindows(true)
            javaScriptCanOpenWindowsAutomatically = true
            userAgentString += " BibleQuizApp/${BuildConfig.VERSION_NAME}" // inStoreApp in src/client/route.ts
        }
        web.webViewClient = Pages()
        web.webChromeClient = Asks()
        web.addJavascriptInterface(this, "phone")
        // A file the page made, or the person's own data: the page reads it, and save() below keeps it.
        web.setDownloadListener { url, _, about, type, _ ->
            val name = Uri.parse(url).fragment ?: URLUtil.guessFileName(url, about, type)
            web.evaluateJavascript("fetch(${quote(url)}).then((r) => r.blob()).then((file) => Object.assign(new FileReader(), { onload() { phone.save(${quote(name)}, ${quote(type)}, this.result) } }).readAsDataURL(file))", null)
        }
        setContentView(web)
        if (SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false)
            // Blue stays behind the clock, where a page that is scrolled would hide it. At the other edges the page leaves room itself, but web views before 136 don't tell it how much.
            val old = (WebView.getCurrentWebViewPackage()?.versionName?.substringBefore('.')?.toIntOrNull() ?: 0) < 136
            (web.parent as View).setOnApplyWindowInsetsListener { around, room ->
                val ours = room.getInsets(if (old) Type.ime() or Type.systemBars() or Type.displayCutout() else Type.ime() or Type.statusBars())
                around.setPadding(ours.left, ours.top, ours.right, ours.bottom)
                room.inset(ours)
            }
        }
        if (SDK_INT >= 33) onBackInvokedDispatcher.registerOnBackInvokedCallback(0, ::back)
        // The icon stays over the page while that draws itself. (Holding back the window's first frame would do it for any other view, but a web view paints only once the window does.)
        if (SDK_INT >= 31) splashScreen.setOnExitAnimationListener { icon -> if (drawn) icon.remove() else reveal = icon::remove }
        if (saved == null || web.restoreState(saved) == null) open(intent)
    }

    /** Any app on the phone may start this one with an address. Only the site's own are opened: what is in this window can save files. */
    private fun open(intent: Intent) = web.loadUrl((intent.data?.takeIf(::isOurs) ?: site).toString())
    private fun isOurs(url: Uri) = url.scheme == site.scheme && url.authority == site.authority
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (intent.data != null) open(intent)
    }
    override fun onSaveInstanceState(out: Bundle) {
        super.onSaveInstanceState(out)
        web.saveState(out)
    }
    override fun onDestroy() {
        web.destroy()
        super.onDestroy()
    }

    /** The page knows its own way back, open windows too. On the first page the app goes to the background, and is there at once next time. */
    private fun back() { if (web.canGoBack()) web.goBack() else moveTaskToBack(true) }
    @Deprecated("For phones before Android 13") override fun onBackPressed() = back()

    /** Elsewhere: in the app that such a link belongs to, or the browser. Our own pages would come back here, so for them only a browser is asked. */
    private fun outside(url: Uri) {
        if (url.scheme !in listOf("https", "http", "mailto")) return
        val view = Intent(Intent.ACTION_VIEW, url)
        if (url.host == site.host) view.selector = Intent(Intent.ACTION_VIEW, Uri.parse("http:")).addCategory(Intent.CATEGORY_BROWSABLE)
        try { startActivity(view) } catch (_: ActivityNotFoundException) {}
    }

    private inner class Pages : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (isOurs(request.url)) return false
            outside(request.url)
            return true
        }
        override fun onPageCommitVisible(view: WebView, url: String) = look(view)
        override fun onPageFinished(view: WebView, url: String) = look(view)
        /** Until the page has drawn itself, the icon stays. So nobody sees the web view's own page about an error, which comes for a moment before ours. */
        private fun look(view: WebView) = view.evaluateJavascript("!!document.querySelector('#app > *, body > main')") {
            if (!drawn && it == "true") view.postVisualStateCallback(0, object : WebView.VisualStateCallback() {
                override fun onComplete(id: Long) {
                    drawn = true
                    reveal()
                    reportFullyDrawn()
                }
            })
        }
        /** The screen stays lit during a game, as useAwake asks of a browser. */
        override fun doUpdateVisitedHistory(view: WebView, url: String, again: Boolean) {
            view.keepScreenOn = Regex("/\\d{6}$").containsMatchIn(Uri.parse(url).path ?: "")
        }
        /** No internet. Once the site was open, its own service worker answers first: public/sw.js. */
        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (!request.isForMainFrame) return
            val url = request.url.toString()
            view.loadDataWithBaseURL(url, assets.open("offline.html").reader().readText(), "text/html", "utf-8", url)
        }
        /** The phone needed the memory and ended the page. */
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            finish()
            startActivity(Intent(this@Quiz, Quiz::class.java).setData(view.url?.let(Uri::parse)))
            return true
        }
    }

    private inner class Asks : WebChromeClient() {
        /** A link that wants a window of its own. */
        override fun onCreateWindow(view: WebView, dialog: Boolean, touched: Boolean, answer: Message): Boolean {
            val blank = WebView(this@Quiz)
            blank.webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    outside(request.url)
                    view.post { view.destroy() }
                    return true
                }
            }
            (answer.obj as WebView.WebViewTransport).webView = blank
            answer.sendToTarget()
            return true
        }
        override fun onShowFileChooser(view: WebView, answer: ValueCallback<Array<Uri>>, wanted: FileChooserParams): Boolean {
            asked?.onReceiveValue(null)
            asked = answer
            startActivityForResult(wanted.createIntent(), 1)
            return true
        }
    }
    @Deprecated("The newer way needs a library") override fun onActivityResult(request: Int, result: Int, data: Intent?) {
        asked?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data))
        asked = null
    }

    @JavascriptInterface fun save(name: String, type: String, data: String) {
        val about = ContentValues().apply { put(MediaStore.Downloads.DISPLAY_NAME, name); put(MediaStore.Downloads.MIME_TYPE, type) }
        val row = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, about) ?: return
        contentResolver.openOutputStream(row)?.use { it.write(Base64.decode(data.substringAfter(','), Base64.DEFAULT)) }
        runOnUiThread { Toast.makeText(this, getString(R.string.saved, name), Toast.LENGTH_LONG).show() }
    }
}
