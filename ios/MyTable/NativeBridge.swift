import AVFoundation
import Speech
import UIKit
import WebKit

/// The native half of bridge.js.
///
/// Listening uses Apple's on-device speech recognition, which doesn't time out
/// after a pause the way Safari's does. A pause of about a second ends a
/// hands-free phrase (the page then starts the next listen); hold-to-talk runs
/// until the page calls stop. Speaking uses AVSpeechSynthesizer, so replies
/// don't need a tap to unlock and always come out of the speaker. Keeping the
/// screen awake is the idle timer.
final class NativeBridge: NSObject, WKScriptMessageHandler, AVSpeechSynthesizerDelegate {
    weak var webView: WKWebView?

    // MARK: Listening state
    private let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "en-US"))
    private let engine = AVAudioEngine()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var tapInstalled = false
    private var currentId: Int?
    private var continuous = false
    private var lastText = ""
    private var silenceTimer: Timer?
    private var noSpeechTimer: Timer?

    /// Silence that ends a hands-free phrase.
    private let phraseGap: TimeInterval = 1.1
    /// How long a hands-free listen waits for any words before handing back.
    private let noSpeechAfter: TimeInterval = 8

    // MARK: Speaking state
    private let synth = AVSpeechSynthesizer()
    private var speechIds: [ObjectIdentifier: Int] = [:]
    private lazy var voice: AVSpeechSynthesisVoice? = {
        let english = AVSpeechSynthesisVoice.speechVoices().filter { $0.language == "en-US" }
        return english.max { $0.quality.rawValue < $1.quality.rawValue } ?? AVSpeechSynthesisVoice(language: "en-US")
    }()

    override init() {
        super.init()
        synth.delegate = self
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        let id = (body["id"] as? NSNumber)?.intValue ?? 0
        switch type {
        case "listen.start":
            startListening(id: id, continuous: (body["continuous"] as? Bool) ?? false)
        case "listen.stop":
            if id == currentId { finish(sendFinal: true) }
        case "listen.abort":
            if id == currentId { finish(sendFinal: false) }
        case "speak":
            speak(id: id, text: body["text"] as? String ?? "", rate: (body["rate"] as? NSNumber)?.floatValue ?? 1, volume: (body["volume"] as? NSNumber)?.floatValue ?? 1)
        case "speak.cancel":
            speechIds.removeAll()
            synth.stopSpeaking(at: .immediate)
        case "awake":
            UIApplication.shared.isIdleTimerDisabled = (body["on"] as? Bool) ?? false
        default:
            break
        }
    }

    /// The app is going to the background: end any listen so the page isn't left waiting.
    func stopAll() {
        if currentId != nil { finish(sendFinal: false) }
    }

    // MARK: - Listening

    private func startListening(id: Int, continuous: Bool) {
        if currentId != nil { finish(sendFinal: false) }
        currentId = id
        self.continuous = continuous
        lastText = ""
        authorize { [weak self] error in
            guard let self, self.currentId == id else { return }
            if let error { return self.fail(id: id, error: error) }
            do {
                try self.beginAudio(id: id)
            } catch {
                self.fail(id: id, error: "audio-capture")
            }
        }
    }

    /// Asks for speech and microphone access the first time; calls back on the main queue
    /// with nil, or the Web Speech error name the page already understands.
    private func authorize(_ done: @escaping (String?) -> Void) {
        SFSpeechRecognizer.requestAuthorization { status in
            DispatchQueue.main.async {
                guard status == .authorized else { return done("service-not-allowed") }
                AVAudioApplication.requestRecordPermission { granted in
                    DispatchQueue.main.async { done(granted ? nil : "not-allowed") }
                }
            }
        }
    }

    private func beginAudio(id: Int) throws {
        guard let recognizer else { return fail(id: id, error: "language-not-supported") }
        guard recognizer.isAvailable else { return fail(id: id, error: "network") }

        try prepareSession()
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        if recognizer.supportsOnDeviceRecognition { request.requiresOnDeviceRecognition = true }
        request.contextualStrings = ["next step", "next", "go back", "repeat that", "set a timer", "how much", "walk me through this"]

        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { return fail(id: id, error: "audio-capture") }
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak request] buffer, _ in
            request?.append(buffer)
        }
        tapInstalled = true
        engine.prepare()
        try engine.start()
        self.request = request

        task = recognizer.recognitionTask(with: request) { [weak self] result, error in
            DispatchQueue.main.async { self?.handle(id: id, result: result, error: error) }
        }

        if !continuous {
            noSpeechTimer = Timer.scheduledTimer(withTimeInterval: noSpeechAfter, repeats: false) { [weak self] _ in
                guard let self, self.currentId == id, self.lastText.isEmpty else { return }
                self.emit(["type": "error", "id": id, "error": "no-speech"])
                self.finish(sendFinal: false)
            }
        }
    }

    private func handle(id: Int, result: SFSpeechRecognitionResult?, error: Error?) {
        guard currentId == id else { return }
        if let result {
            let text = result.bestTranscription.formattedString
            if !text.isEmpty, text != lastText {
                lastText = text
                noSpeechTimer?.invalidate()
                emit(["type": "result", "id": id, "text": text, "isFinal": false])
                if !continuous {
                    silenceTimer?.invalidate()
                    silenceTimer = Timer.scheduledTimer(withTimeInterval: phraseGap, repeats: false) { [weak self] _ in
                        guard let self, self.currentId == id else { return }
                        self.finish(sendFinal: true)
                    }
                }
            }
            if result.isFinal { finish(sendFinal: true) }
        } else if error != nil {
            if lastText.isEmpty { emit(["type": "error", "id": id, "error": "no-speech"]) }
            finish(sendFinal: true)
        }
    }

    private func fail(id: Int, error: String) {
        emit(["type": "error", "id": id, "error": error])
        if currentId == id { finish(sendFinal: false) } else { emit(["type": "end", "id": id]) }
    }

    /// Stops the mic, sends the last words as final (if asked), then "end".
    private func finish(sendFinal: Bool) {
        guard let id = currentId else { return }
        currentId = nil
        silenceTimer?.invalidate()
        noSpeechTimer?.invalidate()
        stopAudio()
        task?.cancel()
        task = nil
        if sendFinal, !lastText.isEmpty {
            emit(["type": "result", "id": id, "text": lastText, "isFinal": true])
        }
        emit(["type": "end", "id": id])
    }

    private func stopAudio() {
        if engine.isRunning { engine.stop() }
        if tapInstalled {
            engine.inputNode.removeTap(onBus: 0)
            tapInstalled = false
        }
        request?.endAudio()
        request = nil
    }

    /// One session for both directions; replies go to the speaker, not the earpiece.
    private func prepareSession() throws {
        let session = AVAudioSession.sharedInstance()
        if session.category != .playAndRecord {
            try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetoothA2DP])
        }
        try session.setActive(true, options: .notifyOthersOnDeactivation)
    }

    // MARK: - Speaking

    private func speak(id: Int, text: String, rate: Float, volume: Float) {
        // The page's silent "unlock" utterance: nothing to say, but it still ends.
        guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, volume > 0 else {
            emit(["type": "speak.end", "id": id])
            return
        }
        try? prepareSession()
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = voice
        utterance.rate = AVSpeechUtteranceDefaultSpeechRate * min(max(rate, 0.5), 2)
        utterance.volume = volume
        speechIds[ObjectIdentifier(utterance)] = id
        synth.speak(utterance)
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didStart utterance: AVSpeechUtterance) {
        DispatchQueue.main.async { [self] in
            if let id = speechIds[ObjectIdentifier(utterance)] { emit(["type": "speak.start", "id": id]) }
        }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        DispatchQueue.main.async { [self] in
            if let id = speechIds.removeValue(forKey: ObjectIdentifier(utterance)) { emit(["type": "speak.end", "id": id]) }
        }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        DispatchQueue.main.async { [self] in
            speechIds.removeValue(forKey: ObjectIdentifier(utterance))
        }
    }

    // MARK: - To the page

    private func emit(_ event: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: event),
              let json = String(data: data, encoding: .utf8) else { return }
        webView?.evaluateJavaScript("window.__myTableNative && window.__myTableNative.receive(\(json))", completionHandler: nil)
    }
}
