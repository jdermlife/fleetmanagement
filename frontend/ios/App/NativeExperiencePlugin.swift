import Capacitor
import ActivityKit
import CoreSpotlight
import MobileCoreServices
import UIKit

@objc(NativeExperiencePlugin)
public class NativeExperiencePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NativeExperiencePlugin"
    public let jsName = "NativeExperience"

    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "haptic", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "share", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "indexSpotlight", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "removeSpotlight", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setBadgeCount", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startLiveActivity", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "updateLiveActivity", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "endLiveActivity", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "consumePendingRoute", returnType: CAPPluginReturnPromise)
    ]

    @objc func haptic(_ call: CAPPluginCall) {
        let style = call.getString("style") ?? "medium"
        DispatchQueue.main.async {
            switch style {
            case "success":
                UINotificationFeedbackGenerator().notificationOccurred(.success)
            case "warning":
                UINotificationFeedbackGenerator().notificationOccurred(.warning)
            case "error":
                UINotificationFeedbackGenerator().notificationOccurred(.error)
            default:
                let impactStyle: UIImpactFeedbackGenerator.FeedbackStyle
                switch style {
                case "light": impactStyle = .light
                case "heavy": impactStyle = .heavy
                default: impactStyle = .medium
                }
                UIImpactFeedbackGenerator(style: impactStyle).impactOccurred()
            }
            call.resolve()
        }
    }

    @objc func share(_ call: CAPPluginCall) {
        guard let urlValue = call.getString("url"), let url = URL(string: urlValue) else {
            call.reject("A valid URL is required.")
            return
        }

        var items: [Any] = [url]
        if let text = call.getString("text"), !text.isEmpty {
            items.insert(text, at: 0)
        }

        DispatchQueue.main.async {
            guard let viewController = self.bridge?.viewController else {
                call.reject("The share sheet is unavailable.")
                return
            }

            let activity = UIActivityViewController(activityItems: items, applicationActivities: nil)
            activity.popoverPresentationController?.sourceView = viewController.view
            activity.popoverPresentationController?.sourceRect = CGRect(
                x: viewController.view.bounds.midX,
                y: viewController.view.bounds.midY,
                width: 0,
                height: 0
            )
            activity.completionWithItemsHandler = { _, completed, _, error in
                if let error {
                    call.reject("Unable to share: \(error.localizedDescription)")
                    return
                }
                call.resolve(["completed": completed])
            }
            viewController.present(activity, animated: true)
        }
    }

    @objc func indexSpotlight(_ call: CAPPluginCall) {
        guard let identifier = call.getString("identifier"), !identifier.isEmpty,
              let title = call.getString("title"), !title.isEmpty,
              let urlValue = call.getString("url"), let url = URL(string: urlValue)
        else {
            call.reject("An identifier, title, and valid URL are required.")
            return
        }

        let attributes = CSSearchableItemAttributeSet(itemContentType: kUTTypeItem as String)
        attributes.title = title
        attributes.contentDescription = call.getString("description")
        attributes.contentURL = url

        let item = CSSearchableItem(
            uniqueIdentifier: identifier,
            domainIdentifier: "com.quantech.filscore.financial",
            attributeSet: attributes
        )
        CSSearchableIndex.default().indexSearchableItems([item]) { error in
            if let error {
                call.reject("Unable to update Spotlight: \(error.localizedDescription)")
                return
            }
            call.resolve()
        }
    }

    @objc func removeSpotlight(_ call: CAPPluginCall) {
        let identifiers = call.getArray("identifiers", String.self) ?? []
        CSSearchableIndex.default().deleteSearchableItems(withIdentifiers: identifiers) { error in
            if let error {
                call.reject("Unable to remove Spotlight items: \(error.localizedDescription)")
                return
            }
            call.resolve()
        }
    }

    @objc func setBadgeCount(_ call: CAPPluginCall) {
        let count = max(0, call.getInt("count") ?? 0)
        DispatchQueue.main.async {
            UIApplication.shared.applicationIconBadgeNumber = count
            call.resolve()
        }
    }

    @objc func startLiveActivity(_ call: CAPPluginCall) {
        guard #available(iOS 16.1, *) else {
            call.reject("Live Activities require iOS 16.1 or later.")
            return
        }
        guard ActivityAuthorizationInfo().areActivitiesEnabled else {
            call.reject("Live Activities are disabled.")
            return
        }

        let attributes = FinancialHealthActivityAttributes(
            title: call.getString("title") ?? "Financial Health",
            route: call.getString("route") ?? "/in-a-glance"
        )
        let state = FinancialHealthActivityAttributes.ContentState(
            message: call.getString("message") ?? "Review your latest update.",
            progress: min(max(call.getDouble("progress") ?? 0, 0), 1),
            endAt: call.getString("endAt").flatMap { ISO8601DateFormatter().date(from: $0) }
        )
        do {
            let activity = try Activity.request(attributes: attributes, contentState: state, pushType: nil)
            call.resolve(["activityIdentifier": activity.id])
        } catch {
            call.reject("Unable to start the Live Activity: \(error.localizedDescription)")
        }
    }

    @objc func updateLiveActivity(_ call: CAPPluginCall) {
        guard #available(iOS 16.1, *) else {
            call.reject("Live Activities require iOS 16.1 or later.")
            return
        }
        guard let identifier = call.getString("activityIdentifier"),
              let activity = Activity<FinancialHealthActivityAttributes>.activities.first(where: { $0.id == identifier })
        else {
            call.reject("The Live Activity was not found.")
            return
        }
        let state = FinancialHealthActivityAttributes.ContentState(
            message: call.getString("message") ?? "Financial status updated.",
            progress: min(max(call.getDouble("progress") ?? 0, 0), 1),
            endAt: call.getString("endAt").flatMap { ISO8601DateFormatter().date(from: $0) }
        )
        Task {
            await activity.update(using: state)
            call.resolve()
        }
    }

    @objc func endLiveActivity(_ call: CAPPluginCall) {
        guard #available(iOS 16.1, *) else {
            call.resolve()
            return
        }
        let identifier = call.getString("activityIdentifier")
        let activities = Activity<FinancialHealthActivityAttributes>.activities
            .filter { identifier == nil || $0.id == identifier }
        Task {
            for activity in activities {
                await activity.end(using: nil, dismissalPolicy: .default)
            }
            call.resolve()
        }
    }

    @objc func consumePendingRoute(_ call: CAPPluginCall) {
        let defaults = UserDefaults(suiteName: "group.com.quantech.filscore")
        let route = defaults?.string(forKey: "native.pendingRoute")
        let refreshAt = defaults?.double(forKey: "native.backgroundRefreshAt") ?? 0
        defaults?.removeObject(forKey: "native.pendingRoute")
        defaults?.removeObject(forKey: "native.backgroundRefreshAt")
        call.resolve([
            "route": route ?? NSNull(),
            "backgroundRefreshRequested": refreshAt > 0
        ])
    }
}

@available(iOS 16.1, *)
private struct FinancialHealthActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        let message: String
        let progress: Double
        let endAt: Date?
    }

    let title: String
    let route: String
}