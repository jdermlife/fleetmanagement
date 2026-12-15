import AVFoundation
import Capacitor
import EventKit
import QuickLook
import Security
import Speech
import UIKit

@objc(NativeProductivityPlugin)
public class NativeProductivityPlugin: CAPPlugin, CAPBridgedPlugin, QLPreviewControllerDataSource {
    public let identifier = "NativeProductivityPlugin"
    public let jsName = "NativeProductivity"

    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "addCalendarEvent", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startSpeechRecognition", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopSpeechRecognition", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "previewDocument", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "shareDocument", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setSecureValue", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getSecureValue", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "removeSecureValue", returnType: CAPPluginReturnPromise)
    ]

    private let eventStore = EKEventStore()
    private let audioEngine = AVAudioEngine()
    private var recognitionTask: SFSpeechRecognitionTask?
    private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
    private var previewURL: URL?
    private let keychainService = "com.quantech.filscore.secure"

    @objc func addCalendarEvent(_ call: CAPPluginCall) {
        guard let title = call.getString("title"), !title.isEmpty,
              let startValue = call.getString("startAt"),
              let startAt = ISO8601DateFormatter().date(from: startValue)
        else {
            call.reject("A title and ISO-8601 start date are required.")
            return
        }

        requestCalendarAccess { granted, error in
            if let error {
                call.reject("Unable to request calendar access: \(error.localizedDescription)")
                return
            }
            guard granted else {
                call.reject("Calendar access was not granted.")
                return
            }

            let event = EKEvent(eventStore: self.eventStore)
            event.title = title
            event.startDate = startAt
            event.endDate = call.getString("endAt")
                .flatMap { ISO8601DateFormatter().date(from: $0) }
                ?? startAt.addingTimeInterval(60 * 60)
            event.notes = call.getString("notes")
            event.isAllDay = call.getBool("isAllDay") ?? false
            event.calendar = self.eventStore.defaultCalendarForNewEvents
            if let urlValue = call.getString("url") {
                event.url = URL(string: urlValue)
            }
            if let minutes = call.getInt("reminderMinutesBefore"), minutes >= 0 {
                event.addAlarm(EKAlarm(relativeOffset: TimeInterval(-minutes * 60)))
            }

            do {
                try self.eventStore.save(event, span: .thisEvent, commit: true)
                call.resolve(["eventIdentifier": event.eventIdentifier ?? ""])
            } catch {
                call.reject("Unable to save the calendar event: \(error.localizedDescription)")
            }
        }
    }

    private func requestCalendarAccess(completion: @escaping (Bool, Error?) -> Void) {
        if #available(iOS 17.0, *) {
            eventStore.requestFullAccessToEvents(completion: completion)
        } else {
            eventStore.requestAccess(to: .event, completion: completion)
        }
    }

    @objc func startSpeechRecognition(_ call: CAPPluginCall) {
        guard !audioEngine.isRunning else {
            call.reject("Speech recognition is already active.")
            return
        }

        let locale = Locale(identifier: call.getString("locale") ?? "en-US")
        SFSpeechRecognizer.requestAuthorization { status in
            guard status == .authorized else {
                call.reject("Speech recognition permission was not granted.")
                return
            }
            AVAudioSession.sharedInstance().requestRecordPermission { granted in
                guard granted else {
                    call.reject("Microphone permission was not granted.")
                    return
                }
                DispatchQueue.main.async {
                    self.beginSpeechRecognition(locale: locale, call: call)
                }
            }
        }
    }

    private func beginSpeechRecognition(locale: Locale, call: CAPPluginCall) {
        guard let recognizer = SFSpeechRecognizer(locale: locale), recognizer.isAvailable else {
            call.reject("Speech recognition is unavailable for this language.")
            return
        }

        recognitionTask?.cancel()
        recognitionTask = nil
        recognitionRequest = SFSpeechAudioBufferRecognitionRequest()
        recognitionRequest?.shouldReportPartialResults = true
        guard let request = recognitionRequest else {
            call.reject("Unable to start speech recognition.")
            return
        }

        let inputNode = audioEngine.inputNode
        inputNode.removeTap(onBus: 0)
        let format = inputNode.outputFormat(forBus: 0)
        inputNode.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in
            request.append(buffer)
        }

        recognitionTask = recognizer.recognitionTask(with: request) { [weak self] result, error in
            if let result {
                self?.notifyListeners("speechResult", data: [
                    "transcript": result.bestTranscription.formattedString,
                    "isFinal": result.isFinal
                ])
            }
            if let error {
                self?.notifyListeners("speechError", data: ["message": error.localizedDescription])
                self?.stopSpeechSession()
            } else if result?.isFinal == true {
                self?.stopSpeechSession()
            }
        }

        do {
            try AVAudioSession.sharedInstance().setCategory(.record, mode: .measurement, options: .duckOthers)
            try AVAudioSession.sharedInstance().setActive(true, options: .notifyOthersOnDeactivation)
            audioEngine.prepare()
            try audioEngine.start()
            call.resolve(["started": true])
        } catch {
            stopSpeechSession()
            call.reject("Unable to start the microphone: \(error.localizedDescription)")
        }
    }

    @objc func stopSpeechRecognition(_ call: CAPPluginCall) {
        stopSpeechSession()
        call.resolve()
    }

    private func stopSpeechSession() {
        if audioEngine.isRunning {
            audioEngine.stop()
            audioEngine.inputNode.removeTap(onBus: 0)
        }
        recognitionRequest?.endAudio()
        recognitionTask?.cancel()
        recognitionRequest = nil
        recognitionTask = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    @objc func previewDocument(_ call: CAPPluginCall) {
        if let base64 = call.getString("base64"),
           let data = Data(base64Encoded: base64),
           let localURL = writeTemporaryDocument(data: data, fileName: call.getString("fileName")) {
            presentPreview(url: localURL, call: call)
            return
        }

        guard let value = call.getString("url"), let sourceURL = URL(string: value) else {
            call.reject("A valid document URL or base64 payload is required.")
            return
        }

        if sourceURL.isFileURL {
            presentPreview(url: sourceURL, call: call)
            return
        }

        URLSession.shared.downloadTask(with: sourceURL) { temporaryURL, response, error in
            if let error {
                call.reject("Unable to download the document: \(error.localizedDescription)")
                return
            }
            guard let temporaryURL else {
                call.reject("The document download returned no file.")
                return
            }
            let fileName = response?.suggestedFilename ?? sourceURL.lastPathComponent
            let destination = FileManager.default.temporaryDirectory
                .appendingPathComponent(fileName.isEmpty ? "document.pdf" : fileName)
            try? FileManager.default.removeItem(at: destination)
            do {
                try FileManager.default.moveItem(at: temporaryURL, to: destination)
                self.presentPreview(url: destination, call: call)
            } catch {
                call.reject("Unable to prepare the document: \(error.localizedDescription)")
            }
        }.resume()
    }

    private func presentPreview(url: URL, call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let viewController = self.bridge?.viewController else {
                call.reject("Document preview is unavailable.")
                return
            }
            self.previewURL = url
            let preview = QLPreviewController()
            preview.dataSource = self
            viewController.present(preview, animated: true) {
                call.resolve(["presented": true])
            }
        }
    }

    @objc func shareDocument(_ call: CAPPluginCall) {
        guard let base64 = call.getString("base64"),
              let data = Data(base64Encoded: base64),
              let localURL = writeTemporaryDocument(data: data, fileName: call.getString("fileName"))
        else {
            call.reject("A valid base64 document is required.")
            return
        }

        DispatchQueue.main.async {
            guard let viewController = self.bridge?.viewController else {
                call.reject("Document sharing is unavailable.")
                return
            }
            let activity = UIActivityViewController(activityItems: [localURL], applicationActivities: nil)
            activity.popoverPresentationController?.sourceView = viewController.view
            activity.popoverPresentationController?.sourceRect = CGRect(
                x: viewController.view.bounds.midX,
                y: viewController.view.bounds.midY,
                width: 0,
                height: 0
            )
            activity.completionWithItemsHandler = { _, completed, _, error in
                if let error {
                    call.reject("Unable to share the document: \(error.localizedDescription)")
                } else {
                    call.resolve(["completed": completed])
                }
            }
            viewController.present(activity, animated: true)
        }
    }

    private func writeTemporaryDocument(data: Data, fileName: String?) -> URL? {
        let safeName = URL(fileURLWithPath: fileName ?? "document.pdf").lastPathComponent
        let destination = FileManager.default.temporaryDirectory
            .appendingPathComponent(safeName.isEmpty ? "document.pdf" : safeName)
        do {
            try data.write(to: destination, options: .atomic)
            return destination
        } catch {
            return nil
        }
    }

    public func numberOfPreviewItems(in controller: QLPreviewController) -> Int {
        previewURL == nil ? 0 : 1
    }

    public func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
        previewURL! as NSURL
    }

    @objc func setSecureValue(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), !key.isEmpty,
              let value = call.getString("value"), let data = value.data(using: .utf8)
        else {
            call.reject("A key and value are required.")
            return
        }
        let query = keychainQuery(key: key)
        SecItemDelete(query as CFDictionary)
        var attributes = query
        attributes[kSecValueData as String] = data
        attributes[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(attributes as CFDictionary, nil)
        status == errSecSuccess ? call.resolve() : call.reject("Keychain write failed (\(status)).")
    }

    @objc func getSecureValue(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), !key.isEmpty else {
            call.reject("A key is required.")
            return
        }
        var query = keychainQuery(key: key)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound {
            call.resolve(["value": NSNull()])
            return
        }
        guard status == errSecSuccess, let data = result as? Data else {
            call.reject("Keychain read failed (\(status)).")
            return
        }
        call.resolve(["value": String(data: data, encoding: .utf8) ?? ""])
    }

    @objc func removeSecureValue(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), !key.isEmpty else {
            call.reject("A key is required.")
            return
        }
        let status = SecItemDelete(keychainQuery(key: key) as CFDictionary)
        if status == errSecSuccess || status == errSecItemNotFound {
            call.resolve()
        } else {
            call.reject("Keychain removal failed (\(status)).")
        }
    }

    private func keychainQuery(key: String) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: keychainService,
            kSecAttrAccount as String: key
        ]
    }
}