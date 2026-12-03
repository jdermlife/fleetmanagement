import Capacitor
import UserNotifications

@objc(FinancialThresholdNotificationsPlugin)
public class FinancialThresholdNotificationsPlugin: CAPPlugin, CAPBridgedPlugin, UNUserNotificationCenterDelegate {
    public let identifier = "FinancialThresholdNotificationsPlugin"
    public let jsName = "FinancialThresholdNotifications"

    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "notify", returnType: CAPPluginReturnPromise)
    ]

    private let categoryIdentifier = "FINANCIAL_THRESHOLD"
    private let deliveredKeyPrefix = "financial-threshold-alert:"

    override public func load() {
        super.load()

        let center = UNUserNotificationCenter.current()
        center.delegate = self
        center.setNotificationCategories([
            UNNotificationCategory(
                identifier: categoryIdentifier,
                actions: [],
                intentIdentifiers: [],
                options: [.allowAnnouncement]
            )
        ])
    }

    @objc func notify(_ call: CAPPluginCall) {
        guard let dedupeKey = call.getString("dedupeKey"), !dedupeKey.isEmpty,
              let title = call.getString("title"), !title.isEmpty,
              let body = call.getString("body"), !body.isEmpty
        else {
            call.reject("A dedupe key, title, and body are required.")
            return
        }

        let deliveredKey = deliveredKeyPrefix + dedupeKey
        guard !UserDefaults.standard.bool(forKey: deliveredKey) else {
            call.resolve([
                "delivered": false,
                "reason": "alreadyDelivered"
            ])
            return
        }

        let center = UNUserNotificationCenter.current()
        center.requestAuthorization(options: [.alert, .sound, .badge]) { granted, error in
            if let error {
                call.reject("Unable to request notification permission: \(error.localizedDescription)")
                return
            }

            guard granted else {
                call.resolve([
                    "delivered": false,
                    "reason": "permissionDenied"
                ])
                return
            }

            let content = UNMutableNotificationContent()
            content.title = title
            content.body = body
            content.sound = .default
            content.categoryIdentifier = self.categoryIdentifier

            let request = UNNotificationRequest(
                identifier: "financial-threshold-\(dedupeKey)",
                content: content,
                trigger: UNTimeIntervalNotificationTrigger(timeInterval: 1, repeats: false)
            )

            center.add(request) { error in
                if let error {
                    call.reject("Unable to schedule the notification: \(error.localizedDescription)")
                    return
                }

                UserDefaults.standard.set(true, forKey: deliveredKey)
                call.resolve(["delivered": true])
            }
        }
    }

    public func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        completionHandler([.banner, .list, .sound])
    }
}
