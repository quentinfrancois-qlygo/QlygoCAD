// Appli iPad QLYGO — qlygo.fr dans une vue web PLEIN ÉCRAN : pas de barre Safari, pas de barre d'état.
//   • connexion QLYGO gardée d'une ouverture à l'autre (cookies de l'appli) ;
//   • window.__qlygoIPad = true dans chaque page (QlygoCAD sait qu'il tourne dans l'appli : pas de ⛶) ;
//   • alertes / confirmations JavaScript (« Enregistrer avant de quitter ? »…) en vraies fenêtres iOS ;
//   • fichiers téléchargés (PDF, ZIP…) proposés au partage (Enregistrer dans Fichiers, AirDrop…) ;
//   • liens externes (tél., mail, autres sites) ouverts dans l'appli du système ;
//   • sans réseau : QLYGO marche avec ce que la page a gardé (service worker, permis à une appli seulement si elle se limite
//     à ses propres sites : WKAppBoundDomains dans Info.plist + limitsNavigationsToAppBoundDomains) ; rien de gardé : page « Pas de connexion » ;
//   • glisser 3 doigts vers le bas = recharger la page.
import UIKit
import WebKit

final class WebViewController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    private let home = URL(string: "https://qlygo.fr/app")!
    private let hosts: Set<String> = ["qlygo.fr", "www.qlygo.fr"]
    private var web: WKWebView!
    private var downloadURL: URL?
    private let fond = UIColor(red: 13 / 255, green: 17 / 255, blue: 23 / 255, alpha: 1)

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .bottom }

    override func loadView() {
        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .default()
        cfg.limitsNavigationsToAppBoundDomains = true   // sans ça, pas de service worker : la fiche ne se rouvre pas sans réseau
        cfg.allowsInlineMediaPlayback = true
        cfg.mediaTypesRequiringUserActionForPlayback = []
        cfg.applicationNameForUserAgent = "QlygoIPad/1.0"
        cfg.userContentController.addUserScript(WKUserScript(source: "window.__qlygoIPad = true;",
                                                             injectionTime: .atDocumentStart, forMainFrameOnly: false))
        web = WKWebView(frame: .zero, configuration: cfg)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = false   // pas de retour arrière involontaire en glissant depuis le bord (plan non enregistré)
        web.allowsLinkPreview = false
        web.isOpaque = false
        web.backgroundColor = fond
        web.scrollView.backgroundColor = fond
        web.scrollView.contentInsetAdjustmentBehavior = .never
        if #available(iOS 16.4, *) { web.isInspectable = true }
        let recharger = UISwipeGestureRecognizer(target: self, action: #selector(reload))
        recharger.direction = .down
        recharger.numberOfTouchesRequired = 3
        web.addGestureRecognizer(recharger)
        view = web
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        web.load(URLRequest(url: home))
    }

    @objc private func reload() {
        if web.url == nil || web.url?.scheme == "about" { web.load(URLRequest(url: home)) } else { web.reload() }
    }

    // ---------- navigation ----------
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url, let scheme = url.scheme?.lowercased() else { return decisionHandler(.allow) }
        if #available(iOS 14.5, *), navigationAction.shouldPerformDownload { return decisionHandler(.download) }
        // un autre site dans toute la fenêtre (paiement, mairie…) : l'appli est limitée à qlygo.fr, il s'ouvre dans Safari
        if ["http", "https"].contains(scheme), navigationAction.targetFrame?.isMainFrame == true, !hosts.contains(url.host?.lowercased() ?? "") {
            UIApplication.shared.open(url)
            return decisionHandler(.cancel)
        }
        if ["http", "https", "about", "blob", "data"].contains(scheme) { return decisionHandler(.allow) }
        UIApplication.shared.open(url)   // tel:, mailto:, maps:… -> l'appli du système
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if #available(iOS 14.5, *), !navigationResponse.canShowMIMEType { return decisionHandler(.download) }
        if #available(iOS 14.5, *), let r = navigationResponse.response as? HTTPURLResponse,
           let cd = r.value(forHTTPHeaderField: "Content-Disposition"), cd.lowercased().hasPrefix("attachment") {
            return decisionHandler(.download)
        }
        decisionHandler(.allow)
    }

    // lien « nouvel onglet » (target=_blank / window.open) : même vue si c'est QLYGO, sinon l'appli du système
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url {
            if url.scheme == "blob" || hosts.contains(url.host?.lowercased() ?? "") { webView.load(navigationAction.request) }
            else { UIApplication.shared.open(url) }
        }
        return nil
    }

    #if targetEnvironment(simulator)
    // contrôle à la construction (simulateur seulement, absent de l'appli livrée) : le service worker de QLYGO démarre-t-il dans l'appli ?
    private let verif = ProcessInfo.processInfo.arguments.contains("-verif")
    private func note(_ t: String) {   // écrit dans Documents/verif.txt, lu par le workflow
        let f = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("verif.txt")
        let avant = (try? String(contentsOf: f, encoding: .utf8)) ?? ""
        try? (avant + t + "\n").write(to: f, atomically: true, encoding: .utf8)
    }
    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        if verif { note("ouverture \(webView.url?.host ?? "?")") }
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard verif else { return }
        note("page \(webView.url?.absoluteString ?? "?")")
        let js = "if (!('serviceWorker' in navigator)) return 'absent'; const r = await navigator.serviceWorker.register('/sw.js'); for (let i = 0; i < 80; i++) { if (r.active) return 'pret'; await new Promise(x => setTimeout(x, 500)); } return 'inactif';"
        webView.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { r in
            switch r { case .success(let v): self.note("VERIF_SW=\(v)"); case .failure(let e): self.note("VERIF_SW=erreur \(e)") }
        }
    }
    #endif

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { horsLigne(error) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { print("QLYGO : \(error.localizedDescription)") }
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

    private func horsLigne(_ error: Error) {
        let e = error as NSError
        if e.code == NSURLErrorCancelled || e.code == 102 /* chargement remplacé par un téléchargement */ { return }
        #if targetEnvironment(simulator)
        if verif { note("echec \(e.domain) \(e.code)") }
        #endif
        let msg = e.localizedDescription.replacingOccurrences(of: "<", with: "&lt;")
        let html = """
        <html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>
        body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#0D1117;color:#F0F0F0;font:17px -apple-system,sans-serif;text-align:center}
        a{display:inline-block;margin-top:22px;padding:14px 28px;border-radius:12px;background:#EDA020;color:#111;font-weight:700;text-decoration:none}
        small{color:#8892B0}</style></head><body><div><div style="font-size:46px">📡</div><h2>Pas de connexion à QLYGO</h2>
        <small>\(msg)</small><br><a href="\(home.absoluteString)">Réessayer</a></div></body></html>
        """
        web.loadHTMLString(html, baseURL: nil)
    }

    // ---------- alertes / confirmations / saisies JavaScript ----------
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        presentOrElse(a) { completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "Annuler", style: .cancel) { _ in completionHandler(false) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        presentOrElse(a) { completionHandler(false) }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let a = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        a.addTextField { $0.text = defaultText }
        a.addAction(UIAlertAction(title: "Annuler", style: .cancel) { _ in completionHandler(nil) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(a.textFields?.first?.text) })
        presentOrElse(a) { completionHandler(nil) }
    }

    private func presentOrElse(_ vc: UIViewController, otherwise: () -> Void) {
        if presentedViewController == nil { present(vc, animated: true) } else { otherwise() }
    }

    // micro / caméra demandés par la page (messages vocaux, photos) : on laisse iOS poser la question
    @available(iOS 15.0, *)
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(hosts.contains(origin.host.lowercased()) ? .grant : .prompt)
    }

    // ---------- téléchargements (PDF, ZIP, exports) -> feuille de partage ----------
    @available(iOS 14.5, *)
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    @available(iOS 14.5, *)
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }

    @available(iOS 14.5, *)
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
                  completionHandler: @escaping (URL?) -> Void) {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("telechargements", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let nom = suggestedFilename.isEmpty ? "fichier" : suggestedFilename
        let dest = dir.appendingPathComponent(nom)
        try? FileManager.default.removeItem(at: dest)
        downloadURL = dest
        completionHandler(dest)
    }

    @available(iOS 14.5, *)
    func downloadDidFinish(_ download: WKDownload) {
        guard let url = downloadURL else { return }
        let share = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        if let pop = share.popoverPresentationController {
            pop.sourceView = view
            pop.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
            pop.permittedArrowDirections = []
        }
        present(share, animated: true)
    }

    @available(iOS 14.5, *)
    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        let a = UIAlertController(title: "Téléchargement impossible", message: error.localizedDescription, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default))
        presentOrElse(a) {}
    }
}
