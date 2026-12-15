import AppIntents

@available(iOS 16.0, *)
enum FinancialDestination: String, AppEnum {
    case dashboard
    case bills
    case budget

    static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Financial View")
    static let caseDisplayRepresentations: [FinancialDestination: DisplayRepresentation] = [
        .dashboard: "Financial Health",
        .bills: "Bill Manager",
        .budget: "Budget Tracker"
    ]

    var route: String {
        switch self {
        case .dashboard: return "/in-a-glance"
        case .bills: return "/bill-reminder"
        case .budget: return "/budget-expense-tracker"
        }
    }
}

@available(iOS 16.0, *)
struct OpenFinancialHealthIntent: AppIntent {
    static let title: LocalizedStringResource = "Open Financial Health"
    static let description = IntentDescription("Open a FILSCORE financial view.")
    static let openAppWhenRun = true

    @Parameter(title: "View", default: .dashboard)
    var destination: FinancialDestination

    func perform() async throws -> some IntentResult & ProvidesDialog {
        UserDefaults(suiteName: "group.com.quantech.filscore")?
            .set(destination.route, forKey: "native.pendingRoute")
        return .result(dialog: "Opening FILSCORE.")
    }
}

@available(iOS 16.0, *)
struct FinancialHealthShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: OpenFinancialHealthIntent(),
            phrases: ["Open my financial health in \(.applicationName)"],
            shortTitle: "Financial Health",
            systemImageName: "heart.text.square"
        )
    }
}