import Capacitor
import UIKit
import Vision
import VisionKit

@objc(ReceiptScannerPlugin)
public class ReceiptScannerPlugin: CAPPlugin, CAPBridgedPlugin, VNDocumentCameraViewControllerDelegate {
    public let identifier = "ReceiptScannerPlugin"
    public let jsName = "ReceiptScanner"

    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "scan", returnType: CAPPluginReturnPromise)
    ]

    private var pendingCall: CAPPluginCall?

    @objc func scan(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard VNDocumentCameraViewController.isSupported else {
                call.reject("Document scanning is not supported on this device.")
                return
            }

            guard self.pendingCall == nil else {
                call.reject("A receipt scan is already in progress.")
                return
            }

            guard let presentingViewController = self.bridge?.viewController else {
                call.reject("Unable to present the receipt scanner.")
                return
            }

            self.pendingCall = call
            let scanner = VNDocumentCameraViewController()
            scanner.delegate = self
            presentingViewController.present(scanner, animated: true)
        }
    }

    public func documentCameraViewControllerDidCancel(
        _ controller: VNDocumentCameraViewController
    ) {
        controller.dismiss(animated: true)
        pendingCall?.resolve(["cancelled": true])
        pendingCall = nil
    }

    public func documentCameraViewController(
        _ controller: VNDocumentCameraViewController,
        didFailWithError error: Error
    ) {
        controller.dismiss(animated: true)
        pendingCall?.reject("Receipt scanning failed: \(error.localizedDescription)")
        pendingCall = nil
    }

    public func documentCameraViewController(
        _ controller: VNDocumentCameraViewController,
        didFinishWith scan: VNDocumentCameraScan
    ) {
        let call = pendingCall
        pendingCall = nil
        controller.dismiss(animated: true)

        DispatchQueue.global(qos: .userInitiated).async {
            do {
                let lines = try self.recognizeText(in: scan)
                let result = self.extractReceiptFields(from: lines)

                DispatchQueue.main.async {
                    var payload: JSObject = [
                        "cancelled": false,
                        "pageCount": scan.pageCount,
                        "rawText": lines.joined(separator: "\n"),
                        "merchant": result.merchant,
                        "date": result.date
                    ]
                    payload["amount"] = result.amount as Any? ?? NSNull()
                    call?.resolve(payload)
                }
            } catch {
                DispatchQueue.main.async {
                    call?.reject("Unable to read the receipt: \(error.localizedDescription)")
                }
            }
        }
    }

    private func recognizeText(in scan: VNDocumentCameraScan) throws -> [String] {
        var lines: [String] = []

        for pageIndex in 0..<scan.pageCount {
            guard let cgImage = scan.imageOfPage(at: pageIndex).cgImage else {
                continue
            }

            let request = VNRecognizeTextRequest()
            request.recognitionLevel = .accurate
            request.usesLanguageCorrection = true
            request.recognitionLanguages = ["en-US"]

            try VNImageRequestHandler(cgImage: cgImage).perform([request])

            let observations = (request.results ?? []).sorted {
                if abs($0.boundingBox.midY - $1.boundingBox.midY) > 0.01 {
                    return $0.boundingBox.midY > $1.boundingBox.midY
                }
                return $0.boundingBox.minX < $1.boundingBox.minX
            }

            lines.append(contentsOf: observations.compactMap {
                $0.topCandidates(1).first?.string.trimmingCharacters(in: .whitespacesAndNewlines)
            }.filter { !$0.isEmpty })
        }

        return lines
    }

    private func extractReceiptFields(from lines: [String]) -> (
        merchant: String,
        date: String,
        amount: NSNumber?
    ) {
        let merchant = lines.prefix(8).first(where: isLikelyMerchant) ?? ""
        let date = lines.compactMap(extractDate).first ?? ""

        let preferredTotal = lines.reversed().first(where: { line in
            let normalized = line.lowercased()
            let isTotal = normalized.contains("grand total")
                || normalized.contains("amount due")
                || normalized.contains("total due")
                || normalized.hasPrefix("total")
            return isTotal
                && !normalized.contains("subtotal")
                && !normalized.contains("change")
        }).flatMap(extractAmount)

        let fallbackAmount = lines.reversed().compactMap(extractAmount).first
        let amount = preferredTotal ?? fallbackAmount

        return (
            merchant,
            date,
            amount.map { NSNumber(value: $0) }
        )
    }

    private func isLikelyMerchant(_ line: String) -> Bool {
        let normalized = line.lowercased()
        let excludedWords = [
            "receipt", "invoice", "official receipt", "tax", "vat",
            "date", "time", "total", "cash", "change"
        ]
        let letterCount = line.unicodeScalars.filter {
            CharacterSet.letters.contains($0)
        }.count

        return letterCount >= 3
            && !excludedWords.contains(where: normalized.contains)
            && extractAmount(from: line) == nil
            && extractDate(from: line) == nil
    }

    private func extractAmount(from line: String) -> Double? {
        let pattern = #"(?i)(?:PHP|₱|P)?\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{2})|[0-9]+\.[0-9]{2})\b"#
        guard let expression = try? NSRegularExpression(pattern: pattern) else {
            return nil
        }

        let range = NSRange(line.startIndex..., in: line)
        guard let match = expression.matches(in: line, range: range).last,
              let valueRange = Range(match.range(at: 1), in: line)
        else {
            return nil
        }

        return Double(line[valueRange].replacingOccurrences(of: ",", with: ""))
    }

    private func extractDate(from line: String) -> String? {
        let pattern = #"\b(?:\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}[/-]\d{1,2}[/-]\d{1,2})\b"#
        guard let expression = try? NSRegularExpression(pattern: pattern) else {
            return nil
        }

        let range = NSRange(line.startIndex..., in: line)
        guard let match = expression.firstMatch(in: line, range: range),
              let dateRange = Range(match.range, in: line)
        else {
            return nil
        }

        let recognizedDate = String(line[dateRange])
        let formats = [
            "MM/dd/yyyy", "M/d/yyyy", "MM-dd-yyyy", "M-d-yyyy",
            "dd/MM/yyyy", "d/M/yyyy", "dd-MM-yyyy", "d-M-yyyy",
            "yyyy/MM/dd", "yyyy/M/d", "yyyy-MM-dd", "yyyy-M-d",
            "MM/dd/yy", "M/d/yy", "dd/MM/yy", "d/M/yy"
        ]

        let parser = DateFormatter()
        parser.locale = Locale(identifier: "en_US_POSIX")
        parser.isLenient = false

        for format in formats {
            parser.dateFormat = format
            if let parsed = parser.date(from: recognizedDate) {
                parser.dateFormat = "yyyy-MM-dd"
                return parser.string(from: parsed)
            }
        }

        return ""
    }
}
