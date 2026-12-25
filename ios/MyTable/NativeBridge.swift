import AVFoundation
import Speech
import UIKit
import WebKit

/// The input has no usable format (yet).
private struct NoMicrophoneInput: Error {}

/// The native half of bridge.js.
///
/// Listening uses Apple's on-device speech recognition, which doesn't time out
/// after a pause the way Safari's does. A pause of about a second ends a
/// phrase, and the page starts the next listen once it has answered. Speaking
/// uses AVSpeechSynthesizer, so replies don't need a tap to unlock. Only one of
/// the two happens at a time, each with its own audio session: a playback session
/// for replies (full volume, heard with the Silent switch on), a recording one
/// for the microphone. Keeping the screen awake is the idle timer.
final class NativeBridge: NSObject, WKScriptMessageHandler, AVSpeechSynthesizerDelegate {
    weak var webView: WKWebView?

    // MARK: Listening state
    private let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "en-US"))
    /// A new one for every listen: an old one can hold on to the format of the session before.
    private var engine = AVAudioEngine()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var tapInstalled = false
    private var currentId: Int?
    private var continuous = false
    /// The recipe's ingredient names, so "gochujang" is likelier to be heard right.
    private var hints: [String] = []
    private var lastText = ""
    private var silenceTimer: Timer?
    private var noSpeechTimer: Timer?
    private var aliveTimer: Timer?
    /// When the microphone last delivered sound, silence included.
    private var lastBuffer = Date.distantPast
    /// When the page last heard how loud it is.
    private var lastLevel = Date.distantPast
    /// Bumped by every start and finish, so a pending retry knows it was cancelled.
    private var listenGeneration = 0
    /// A listen waiting for the app to be active again.
    private var pendingStart: (() -> Void)?

    /// Silence that ends a phrase. The page asks for less once it has a whole question.
    private let phraseGap: TimeInterval = 0.9
    /// How long a listen waits for any words before handing back for a fresh one.
    private let noSpeechAfter: TimeInterval = 45
    /// How often the page hears that the microphone is still working.
    private let aliveEvery: TimeInterval = 4

    private let health = HealthReader()

    // MARK: Speaking state
    private struct Speech {
        let id: Int
        let text: String
        let rate: Float
        let volume: Float
    }
    private var synth = AVSpeechSynthesizer()
    private var voice: AVSpeechSynthesisVoice?
    /// Replies come in sentence groups, said one after another.
    private var waiting: [Speech] = []
    private var speaking: Speech?
    private var utterance: AVSpeechUtterance?
    private var startTimer: Timer?
    private var startedAt = Date.distantPast
    private var isRetry = false
    /// Why the playback session couldn't be set up, if it couldn't.
    private var sessionProblem: String?
    /// An utterance that hasn't started by now isn't going to.
    private let startWithin: TimeInterval = 1.5

    override init() {
        super.init()
        synth.delegate = self
        let center = NotificationCenter.default
        // A call or Siri takes the microphone: end the listen so the page isn't left waiting.
        center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
            guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
                  AVAudioSession.InterruptionType(rawValue: raw) == .began else { return }
            self?.stopAll()
            self?.speechFailed("interrupted")
        }
        // AirPods in or out: the engine stops itself. Hand over what was heard; the page listens again.
        center.addObserver(forName: .AVAudioEngineConfigurationChange, object: nil, queue: .main) { [weak self] note in
            guard let self, note.object as AnyObject? === self.engine, self.currentId != nil, self.tapInstalled, !self.engine.isRunning else { return }
            self.finish(sendFinal: true)
        }
        // Permission prompts and Control Center only make the app inactive; a listen
        // asked for meanwhile starts once it's back.
        center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
            let start = self?.pendingStart
            self?.pendingStart = nil
            start?()
        }
        center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
            self?.stopAll()
            self?.releaseSession()
        }
        // Listing the voices is slow the first time, so not on the main queue and not when a reply is waiting.
        DispatchQueue.global(qos: .utility).async { [weak self] in
            let best = Self.bestVoice()
            DispatchQueue.main.async { self?.voice = best }
        }
    }

    /// The page was replaced (reload or crash): nothing from the old one carries over.
    func reset() {
        stopAll()
        cancelSpeech()
        UIApplication.shared.isIdleTimerDisabled = false
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        let id = (body["id"] as? NSNumber)?.intValue ?? 0
        switch type {
        case "listen.start":
            hints = (body["hints"] as? [String]) ?? []
            startListening(id: id, continuous: (body["continuous"] as? Bool) ?? false)
        case "listen.stop":
            if id == currentId { finish(sendFinal: true) }
        case "listen.abort":
            if id == currentId { finish(sendFinal: false) }
        case "speak":
            enqueue(id: id, text: body["text"] as? String ?? "", rate: (body["rate"] as? NSNumber)?.floatValue ?? 1, volume: (body["volume"] as? NSNumber)?.floatValue ?? 1)
        case "speak.cancel":
            cancelSpeech()
        case "awake":
            let on = (body["on"] as? Bool) ?? false
            UIApplication.shared.isIdleTimerDisabled = on
            // A moment later, once the page has also stopped listening and talking.
            if !on { DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in self?.releaseSession() } }
        case "print":
            printPage()
        case "health.read":
            // Health data goes to My Table's own page and nowhere else.
            guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.host == siteURL.host else { return }
            health.read { [weak self] result in
                self?.emit(result.merging(["type": "health.result", "id": id]) { _, new in new })
            }
        default:
            break
        }
    }

    /// window.print() does nothing in a web view, so the app opens the print sheet.
    private func printPage() {
        guard let webView else { return }
        let controller = UIPrintInteractionController.shared
        controller.printFormatter = webView.viewPrintFormatter()
        controller.present(animated: true, completionHandler: nil)
    }

    /// End any listen so the page isn't left waiting.
    func stopAll() {
        if currentId != nil { finish(sendFinal: false) }
    }

    // MARK: - Listening

    private func startListening(id: Int, continuous: Bool) {
        if currentId != nil { finish(sendFinal: false) }
        currentId = id
        listenGeneration += 1
        let generation = listenGeneration
        self.continuous = continuous
        lastText = ""
        authorize { [weak self] error in
            guard let self, self.listenGeneration == generation else { return }
            if let error { return self.fail(id: id, error: error) }
            self.startAudio(id: id, generation: generation, canRetry: true)
        }
    }

    /// Right after speech the audio session can still be switching and the engine
    /// won't start: rebuild it and try once more before giving up.
    private func startAudio(id: Int, generation: Int, canRetry: Bool) {
        guard listenGeneration == generation else { return }
        guard UIApplication.shared.applicationState == .active else {
            pendingStart = { [weak self] in self?.startAudio(id: id, generation: generation, canRetry: canRetry) }
            return
        }
        do {
            try beginAudio(id: id)
        } catch {
            guard canRetry else { return fail(id: id, error: "audio-capture") }
            // The tap has to go first: installing a second one crashes.
            stopAudio()
            engine.reset()
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
                self?.startAudio(id: id, generation: generation, canRetry: false)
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

        try prepareRecording()
        engine = AVAudioEngine()
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        if recognizer.supportsOnDeviceRecognition { request.requiresOnDeviceRecognition = true }
        request.contextualStrings = ["next step", "next", "go back", "repeat that", "set a timer", "how much", "walk me through this"] + hints

        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { throw NoMicrophoneInput() }
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self, weak request] buffer, _ in
            request?.append(buffer)
            let level = Self.loudness(of: buffer)
            DispatchQueue.main.async { self?.heard(level: level, id: id) }
        }
        tapInstalled = true
        engine.prepare()
        try engine.start()
        self.request = request

        task = recognizer.recognitionTask(with: request) { [weak self] result, error in
            DispatchQueue.main.async { self?.handle(id: id, result: result, error: error) }
        }

        lastBuffer = Date()
        aliveTimer = Timer.scheduledTimer(withTimeInterval: aliveEvery, repeats: true) { [weak self] _ in
            guard let self, self.currentId == id else { return }
            // No sound at all isn't a quiet kitchen, it's a dead microphone: end, and the page opens a new one.
            if Date().timeIntervalSince(self.lastBuffer) > 2 { return self.finish(sendFinal: true) }
            self.emit(["type": "alive", "id": id])
        }

        if !continuous {
            noSpeechTimer = Timer.scheduledTimer(withTimeInterval: noSpeechAfter, repeats: false) { [weak self] _ in
                guard let self, self.currentId == id, self.lastText.isEmpty else { return }
                self.emit(["type": "error", "id": id, "error": "no-speech"])
                self.finish(sendFinal: false)
            }
        }
    }

    /// Sound arrived: the microphone works, and the orb moves with it (about twelve times a second).
    private func heard(level: Double, id: Int) {
        let now = Date()
        lastBuffer = now
        guard currentId == id, now.timeIntervalSince(lastLevel) > 0.08 else { return }
        lastLevel = now
        emit(["type": "level", "id": id, "level": level])
    }

    /// 0 for a quiet room, 1 for a voice close by.
    private static func loudness(of buffer: AVAudioPCMBuffer) -> Double {
        let count = Int(buffer.frameLength)
        guard count > 0, let samples = buffer.floatChannelData?[0] else { return 0 }
        var sum: Float = 0
        for i in 0..<count { sum += samples[i] * samples[i] }
        let decibels = 20 * log10(max(sqrt(sum / Float(count)), 0.000_01))
        return Double(min(max((decibels + 50) / 35, 0), 1))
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
            if lastText.isEmpty { emit(["type": "error", "id": id, "error": Self.reason(error! as NSError)]) }
            finish(sendFinal: true)
        }
    }

    /// Only real silence counts as silence: the page keeps listening after that, but stops and explains anything else.
    private static func reason(_ error: NSError) -> String {
        switch (error.domain, error.code) {
        case ("kAFAssistantErrorDomain", 1110), ("kAFAssistantErrorDomain", 203): return "no-speech"
        // "Siri and Dictation are disabled"
        case ("kLSRErrorDomain", 201): return "dictation-off"
        default: return "recognizer"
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
        listenGeneration += 1
        silenceTimer?.invalidate()
        noSpeechTimer?.invalidate()
        aliveTimer?.invalidate()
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

    /// The microphone needs a session that can record.
    private func prepareRecording() throws {
        let session = AVAudioSession.sharedInstance()
        if session.category != .playAndRecord || !session.categoryOptions.contains(.defaultToSpeaker) {
            try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetoothA2DP])
        }
        try session.setActive(true, options: .notifyOthersOnDeactivation)
    }

    /// Done with voice: let music or a podcast from another app carry on.
    private func releaseSession() {
        guard currentId == nil, speaking == nil else { return }
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    // MARK: - Speaking

    private func enqueue(id: Int, text: String, rate: Float, volume: Float) {
        // The page's silent "unlock" utterance: nothing to say, but it still ends.
        guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, volume > 0 else {
            emit(["type": "speak.end", "id": id])
            return
        }
        waiting.append(Speech(id: id, text: text, rate: rate, volume: volume))
        if speaking == nil { speakNext() }
    }

    private func speakNext() {
        guard !waiting.isEmpty else { return }
        say(waiting.removeFirst(), retry: false)
    }

    /// Says one piece. If the phone hasn't started within a moment, tries once more
    /// from scratch with the plain system voice before telling the page.
    private func say(_ speech: Speech, retry: Bool) {
        stopAll()
        speaking = speech
        isRetry = retry
        do {
            sessionProblem = nil
            try preparePlayback()
        } catch {
            sessionProblem = "session \((error as NSError).code)"
        }
        let utterance = AVSpeechUtterance(string: speech.text)
        utterance.voice = (retry ? nil : voice) ?? AVSpeechSynthesisVoice(language: "en-US")
        utterance.rate = AVSpeechUtteranceDefaultSpeechRate * min(max(speech.rate, 0.5), 2)
        utterance.volume = speech.volume
        self.utterance = utterance
        startTimer?.invalidate()
        startTimer = Timer.scheduledTimer(withTimeInterval: startWithin, repeats: false) { [weak self] _ in
            guard let self, self.utterance === utterance else { return }
            if retry { return self.speechFailed("never started") }
            self.sayPlainly(speech)
        }
        synth.speak(utterance)
    }

    /// The chosen voice didn't work: start over with the plain system voice, for this reply and the ones after.
    private func sayPlainly(_ speech: Speech) {
        utterance = nil
        voice = nil
        replaceSynth()
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        say(speech, retry: true)
    }

    private func preparePlayback() throws {
        let session = AVAudioSession.sharedInstance()
        if session.category != .playback { try session.setCategory(.playback, mode: .default) }
        try session.setActive(true)
    }

    private func replaceSynth() {
        synth.delegate = nil
        synth.stopSpeaking(at: .immediate)
        synth = AVSpeechSynthesizer()
        synth.delegate = self
    }

    /// The page asked for quiet; it has already forgotten these replies.
    private func cancelSpeech() {
        let wasSpeaking = speaking != nil
        clearSpeech()
        if wasSpeaking { synth.stopSpeaking(at: .immediate) }
    }

    private func clearSpeech() {
        startTimer?.invalidate()
        waiting = []
        speaking = nil
        utterance = nil
    }

    /// Tells the page that a reply wasn't heard, and what the phone's sound was set to.
    private func speechFailed(_ reason: String) {
        guard let speech = speaking else { return }
        let ids = [speech.id] + waiting.map(\.id)
        let session = AVAudioSession.sharedInstance()
        let output = session.currentRoute.outputs.first?.portName ?? "no output"
        let detail = [reason, sessionProblem, output, "volume \(Int(session.outputVolume * 100))%"].compactMap { $0 }.joined(separator: ", ")
        cancelSpeech()
        for id in ids { emit(["type": "speak.error", "id": id, "detail": detail]) }
    }

    /// The best English voice on the phone, never one of the joke voices.
    private static func bestVoice() -> AVSpeechSynthesisVoice? {
        AVSpeechSynthesisVoice.speechVoices()
            .filter { $0.language == "en-US" && !$0.voiceTraits.contains(.isNoveltyVoice) && !$0.voiceTraits.contains(.isPersonalVoice) && !$0.identifier.contains("eloquence") }
            .max { ($0.quality.rawValue, $0.name == "Samantha" ? 1 : 0) < ($1.quality.rawValue, $1.name == "Samantha" ? 1 : 0) }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didStart utterance: AVSpeechUtterance) {
        DispatchQueue.main.async { [self] in
            guard utterance === self.utterance, let speech = speaking else { return }
            startTimer?.invalidate()
            startedAt = Date()
            emit(["type": "speak.start", "id": speech.id, "muted": AVAudioSession.sharedInstance().outputVolume < 0.05])
        }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        DispatchQueue.main.async { [self] in
            guard utterance === self.utterance, let speech = speaking else { return }
            startTimer?.invalidate()
            // iOS lists voices whose files it has since removed, and one of those may "finish" without a sound. Nobody
            // talks at 100 letters a second (short replies are left alone: they really are over quickly).
            if Double(speech.text.count) > 20, Date().timeIntervalSince(startedAt) < Double(speech.text.count) / 100 {
                return isRetry ? speechFailed("finished without a sound") : sayPlainly(speech)
            }
            speaking = nil
            self.utterance = nil
            emit(["type": "speak.end", "id": speech.id])
            speakNext()
        }
    }

    /// Stopped by the phone: anything the page cancelled is already forgotten here.
    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        DispatchQueue.main.async { [self] in
            if utterance === self.utterance { speechFailed("cut off") }
        }
    }

    // MARK: - To the page

    private func emit(_ event: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: event),
              let json = String(data: data, encoding: .utf8) else { return }
        webView?.evaluateJavaScript("window.__myTableNative && window.__myTableNative.receive(\(json))", completionHandler: nil)
    }
}
