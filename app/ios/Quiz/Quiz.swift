import UIKit
import WebKit

@main
final class App: UIResponder, UIApplicationDelegate {}

final class Scene: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private let quiz = Quiz()

    func scene(_ scene: UIScene, willConnectTo _: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        window = UIWindow(windowScene: scene)
        window?.rootViewController = quiz
        window?.makeKeyAndVisible()
        window?.layoutIfNeeded() // the page is drawn once, in its right size
        quiz.open(options.userActivities.first?.webpageURL ?? Quiz.site)
    }

    /// A link to a game, while the app is open.
    func scene(_: UIScene, continue activity: NSUserActivity) {
        if let link = activity.webpageURL { quiz.open(link) }
    }
}

/// The site, as an app: one web view over the whole screen, and only what a page can't do in one by itself.
final class Quiz: UIViewController, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, WKScriptMessageHandler {
    private static let about = Bundle.main.infoDictionary!
    static let site = URL(string: about["Site"] as! String)!

    private lazy var web: WKWebView = {
        let settings = WKWebViewConfiguration()
        settings.allowsInlineMediaPlayback = true
        settings.mediaTypesRequiringUserActionForPlayback = []
        settings.applicationNameForUserAgent = "Mobile/15E148 BibleQuizApp/\(Quiz.about["CFBundleShortVersionString"]!)" // inStoreApp in src/client/route.ts
        // A page on an iPhone has no way to make it tremble: here it has the same one as on Android.
        settings.userContentController.add(self, name: "vibrate")
        settings.userContentController.addUserScript(WKUserScript(source: "navigator.vibrate = (beats) => (webkit.messageHandlers.vibrate.postMessage([beats].flat()), true)", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let web = WKWebView(frame: .zero, configuration: settings)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        web.scrollView.contentInsetAdjustmentBehavior = .never // at the lower edge and the sides the page leaves room itself
        web.scrollView.showsVerticalScrollIndicator = false
        web.scrollView.showsHorizontalScrollIndicator = false
        web.isOpaque = false // blue, as the launch screen, until the page is there
        web.backgroundColor = UIColor(named: "Blue")
        return web
    }()
    private var place: NSKeyValueObservation?
    private var file: URL?
    private let touch = UIImpactFeedbackGenerator()

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }
    override func viewDidLoad() {
        super.viewDidLoad()
        // Blue stays behind the clock, where a page that is scrolled would hide it.
        view.backgroundColor = web.backgroundColor
        view.addSubview(web)
        web.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor), web.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            web.leadingAnchor.constraint(equalTo: view.leadingAnchor), web.trailingAnchor.constraint(equalTo: view.trailingAnchor),
        ])
        // The screen stays lit during a game, as useAwake asks of a browser.
        place = web.observe(\.url) { web, _ in
            UIApplication.shared.isIdleTimerDisabled = web.url?.path.range(of: #"/\d{6}$"#, options: .regularExpression) != nil
        }
    }

    func open(_ url: URL) { web.load(URLRequest(url: url)) }

    /// How long each beat and each rest takes, in turn: an iPhone's beats are all as short.
    func userContentController(_: WKUserContentController, didReceive said: WKScriptMessage) {
        var at = 0.0
        for (n, ms) in (said.body as? [Double] ?? []).enumerated() {
            if n % 2 == 0 { DispatchQueue.main.asyncAfter(deadline: .now() + at / 1000) { self.touch.impactOccurred() } }
            at += ms
        }
    }

    // Links

    func webView(_: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler decide: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, action.targetFrame?.isMainFrame ?? false else { return decide(.allow) }
        if action.shouldPerformDownload { return decide(.download) }
        if ["http", "https"].contains(url.scheme) ? url.host() == Quiz.site.host() : url.scheme != "mailto" { return decide(.allow) }
        decide(.cancel)
        UIApplication.shared.open(url)
    }

    /// A link that wants a window of its own: in the app it belongs to, or the browser. Ours go to the browser too, as an iPhone never sends an app its own links.
    /// SafariServices would show them over the app, but only having it here makes every start 0.9 s longer.
    func webView(_: WKWebView, createWebViewWith _: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures _: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, ["http", "https", "mailto"].contains(url.scheme) { UIApplication.shared.open(url) }
        return nil
    }

    // What may go wrong

    func webView(_: WKWebView, didFailProvisionalNavigation _: WKNavigation!, withError error: Error) {
        let error = error as NSError
        guard error.domain == NSURLErrorDomain, error.code != NSURLErrorCancelled, let url = error.userInfo[NSURLErrorFailingURLErrorKey] as? URL,
              let page = Bundle.main.url(forResource: "offline", withExtension: "html"), let words = try? String(contentsOf: page, encoding: .utf8) else { return }
        web.loadSimulatedRequest(URLRequest(url: url), responseHTML: words)
    }

    /// The phone needed the memory and ended the page.
    func webViewWebContentProcessDidTerminate(_: WKWebView) { web.reload() }

    // A file the page made, or the person's own data: they choose where it goes.

    func webView(_: WKWebView, navigationAction _: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    func download(_: WKDownload, decideDestinationUsing _: URLResponse, suggestedFilename name: String, completionHandler keep: @escaping @MainActor (URL?) -> Void) {
        let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        file = folder.appending(path: name)
        keep(file)
    }
    func downloadDidFinish(_: WKDownload) {
        guard let file else { return }
        let share = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        share.popoverPresentationController?.sourceView = view // an iPad shows it beside something
        share.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 0, height: 0)
        present(share, animated: true)
    }
}
