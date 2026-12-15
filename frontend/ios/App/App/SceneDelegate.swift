import UIKit
import Capacitor
import SwiftUI

class SceneDelegate: UIResponder, UIWindowSceneDelegate {

    var window: UIWindow?

    func scene(
        _ scene: UIScene,
        willConnectTo session: UISceneSession,
        options connectionOptions: UIScene.ConnectionOptions
    ) {
        guard let windowScene = scene as? UIWindowScene else {
            return
        }

        window = UIWindow(windowScene: windowScene)

        let coordinator = NativeDashboardCoordinator()
        let dashboard = UIHostingController(
            rootView: NativeDashboardView {
                coordinator.openFullApp()
            }
        )
        dashboard.title = "Dashboard"

        let navigationController = UINavigationController(
            rootViewController: dashboard
        )
        navigationController.navigationBar.prefersLargeTitles = false
        navigationController.navigationBar.tintColor = UIColor(
            red: 0.72,
            green: 0.51,
            blue: 0.04,
            alpha: 1
        )
        coordinator.navigationController = navigationController

        window?.rootViewController = navigationController

        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(
            scene,
            willConnectTo: session,
            options: connectionOptions
        )
    }

    func scene(
        _ scene: UIScene,
        openURLContexts URLContexts: Set<UIOpenURLContext>
    ) {
        SceneDelegateProxy.shared.scene(
            scene,
            openURLContexts: URLContexts
        )
    }

    func scene(
        _ scene: UIScene,
        continue userActivity: NSUserActivity
    ) {
        SceneDelegateProxy.shared.scene(
            scene,
            continue: userActivity
        )
    }
}


// MARK: - Capacitor View Controller

class FinancialHealthViewController: CAPBridgeViewController {

    override func capacitorDidLoad() {
        super.capacitorDidLoad()

        bridge?.registerPluginInstance(
            WatchSyncPlugin()
        )
        bridge?.registerPluginInstance(
            PromotedPurchasesPlugin()
        )
        bridge?.registerPluginInstance(
            ReceiptScannerPlugin()
        )
        bridge?.registerPluginInstance(
            FinancialThresholdNotificationsPlugin()
        )
        bridge?.registerPluginInstance(
            NativeExperiencePlugin()
        )
        bridge?.registerPluginInstance(
            NativeProductivityPlugin()
        )
    }
}
