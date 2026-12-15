import BackgroundTasks
import WidgetKit

final class BackgroundRefreshManager {
    static let shared = BackgroundRefreshManager()

    private let identifier = "com.quantech.filscore.refresh"
    private let appGroup = "group.com.quantech.filscore"

    private init() {}

    func register() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: identifier, using: nil) { task in
            guard let refreshTask = task as? BGAppRefreshTask else {
                task.setTaskCompleted(success: false)
                return
            }
            self.handle(refreshTask)
        }
    }

    func schedule() {
        let request = BGAppRefreshTaskRequest(identifier: identifier)
        request.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
        do {
            try BGTaskScheduler.shared.submit(request)
        } catch {
            UserDefaults(suiteName: appGroup)?
                .set(error.localizedDescription, forKey: "native.backgroundRefreshError")
        }
    }

    private func handle(_ task: BGAppRefreshTask) {
        schedule()
        task.expirationHandler = {
            task.setTaskCompleted(success: false)
        }
        UserDefaults(suiteName: appGroup)?
            .set(Date().timeIntervalSince1970, forKey: "native.backgroundRefreshAt")
        WidgetCenter.shared.reloadAllTimelines()
        task.setTaskCompleted(success: true)
    }
}