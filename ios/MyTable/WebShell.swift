import SwiftUI
import UIKit
import WebKit

/// A full-screen web view of the site. Everything the web can't do well on an
/// iPhone (listening without cutting out, speaking, keeping the screen on) is
/// handed to NativeBridge through bridge.js, which stands in for the browser's
/// own speech and wake-lock APIs, so the site's code needs no changes.
struct WebShell: UIViewRepresentable {
    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.applicationNameForUserAgent = "Mobile/15E148 MyTableApp/1.0"

        let bridge = context.coordinator.bridge
        let content = WKUserContentController()
        content.add(bridge, name: "myTable")
        if let url = Bundle.main.url(forResource: "bridge", withExtension: "js"),
           let source = try? String(contentsOf: url, encoding: .utf8) {
            content.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        config.userContentController = content

        let webView = WKWebView(frame: .zero, configuration: config)
        bridge.webView = webView
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = true
        webView.isOpaque = false
        webView.backgroundColor = .white
        webView.scrollView.backgroundColor = .white
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        #if DEBUG
        if #available(iOS 16.4, *) { webView.isInspectable = true }
        #endif
        webView.load(URLRequest(url: siteURL))
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        let bridge = NativeBridge()

        /// Other sites open in Safari; the app stays on My Table.
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            // Mail, phone and message links belong to their own apps.
            if let url = action.request.url, ["mailto", "tel", "sms"].contains(url.scheme ?? "") {
                UIApplication.shared.open(url)
                return decisionHandler(.cancel)
            }
            if let url = action.request.url, action.navigationType == .linkActivated,
               let host = url.host, host != siteURL.host, url.scheme?.hasPrefix("http") == true {
                UIApplication.shared.open(url)
                return decisionHandler(.cancel)
            }
            decisionHandler(.allow)
        }

        /// target="_blank" links.
        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let url = action.request.url {
                if url.host == siteURL.host { webView.load(action.request) } else { UIApplication.shared.open(url) }
            }
            return nil
        }

        func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
            decisionHandler(origin.host == siteURL.host ? .grant : .prompt)
        }

        /// alert() and confirm(). Without these, confirm() is silently "no".
        func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
            present(alert, over: webView, otherwise: completionHandler)
        }

        func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
            alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
            present(alert, over: webView) { completionHandler(false) }
        }

        private func present(_ alert: UIAlertController, over webView: WKWebView, otherwise: () -> Void) {
            var top = webView.window?.rootViewController
            while let next = top?.presentedViewController { top = next }
            guard let top else { return otherwise() }
            top.present(alert, animated: true)
        }

        func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
            bridge.reset()
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            let code = (error as NSError).code
            if code == NSURLErrorCancelled { return }
            webView.loadHTMLString(Self.offlinePage, baseURL: nil)
        }

        #if DEBUG
        /// Prints whether bridge.js really replaced the browser's own APIs (WebKit
        /// keeps its own if a property can't be redefined, and nothing else would show it).
        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            let probe = "JSON.stringify({bridge: typeof window.__myTableNative, recognition: String(window.webkitSpeechRecognition).includes('NativeSpeech'), speech: window.speechSynthesis.getVoices().length === 0 && 'speaking' in window.speechSynthesis, wakeLock: String(navigator.wakeLock && navigator.wakeLock.request).includes('awake')})"
            webView.evaluateJavaScript(probe) { value, error in
                print("[MyTable] shim check:", value ?? error ?? "nil")
            }
        }
        #endif

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            bridge.reset()
            webView.load(URLRequest(url: siteURL))
        }

        static let offlinePage = """
        <!doctype html><meta name=viewport content="width=device-width,initial-scale=1">
        <body style="font:17px -apple-system;color:#222;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;margin:0;gap:16px;text-align:center;padding:24px;box-sizing:border-box">
        <div>Can't reach My Table.<br>Check your connection.</div>
        <button onclick="location.href='\(siteURL.absoluteString)'" style="font:inherit;padding:12px 24px;border-radius:999px;border:0;background:#4b4e6d;color:#fff">Try again</button>
        </body>
        """
    }
}
