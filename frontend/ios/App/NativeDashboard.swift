import LocalAuthentication
import SwiftUI
import UIKit

private enum DashboardStorage {
    static let appGroup = "group.com.quantech.filscore"
    static let snapshotKey = "watch.financialHealth.snapshot"
}

private struct DashboardBudget {
    let budgetAmount: Double?
    let utilizedAmount: Double?
    let utilizationPercent: Double?
    let remainingAmount: Double?
}

private struct DashboardBills {
    let total: Double?
    let paid: Double?
    let outstanding: Double?
    let lateCount: Int?
    let snapshotMonth: String?
}

private struct NativeDashboardSnapshot {
    let updatedAt: Date?
    let financialHealthScore: Double?
    let budget: DashboardBudget
    let bills: DashboardBills
    let creditHealthScore: Double?
    let wealthScore: Double?
    let netWorth: Double?
    let loanMonitoringScore: Double?

    static func load() -> NativeDashboardSnapshot? {
        guard let data = UserDefaults(suiteName: DashboardStorage.appGroup)?
            .data(forKey: DashboardStorage.snapshotKey),
              let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        else {
            return nil
        }

        let financialHealth = dictionary(root["financialHealth"])
        let budgetUtilization = dictionary(root["budgetUtilization"])
        let billsSection = dictionary(root["bills"])
        let billCalendar = dictionary(root["billCalendar"])
        let creditHealth = dictionary(root["creditHealth"])
        let wealthBuilding = dictionary(root["wealthBuilding"])
        let wealthBalance = dictionary(root["wealthBalance"])
        let netWorthSection = dictionary(root["netWorth"])
        let loanMonitoring = dictionary(root["loanMonitoring"])

        return NativeDashboardSnapshot(
            updatedAt: parseDate(root["updatedAt"] as? String),
            financialHealthScore: number(financialHealth["value"]),
            budget: DashboardBudget(
                budgetAmount: number(budgetUtilization["budgetAmount"]),
                utilizedAmount: number(budgetUtilization["utilizedAmount"]),
                utilizationPercent: number(budgetUtilization["utilizationPercent"]),
                remainingAmount: number(budgetUtilization["remainingAmount"])
            ),
            bills: DashboardBills(
                total: number(billsSection["total"]),
                paid: number(billsSection["paid"]),
                outstanding: number(billsSection["outstanding"]),
                lateCount: number(billCalendar["lateCount"]).map { Int($0) },
                snapshotMonth: billCalendar["snapshotMonth"] as? String
            ),
            creditHealthScore: number(creditHealth["value"])
                ?? number(creditHealth["creditScore"])
                ?? number(creditHealth["creditFilscore"]),
            wealthScore: number(wealthBuilding["value"])
                ?? number(wealthBalance["wealthFoundation"]),
            netWorth: number(netWorthSection["actual"]),
            loanMonitoringScore: number(loanMonitoring["score"])
        )
    }

    private static func dictionary(_ value: Any?) -> [String: Any] {
        value as? [String: Any] ?? [:]
    }

    private static func number(_ value: Any?) -> Double? {
        if let number = value as? NSNumber {
            return number.doubleValue
        }
        if let number = value as? Double {
            return number
        }
        return nil
    }

    private static func parseDate(_ value: String?) -> Date? {
        guard let value else {
            return nil
        }

        let formatter = ISO8601DateFormatter()
        if let date = formatter.date(from: value) {
            return date
        }
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter.date(from: value)
    }
}

@MainActor
private final class NativeDashboardViewModel: ObservableObject {
    @Published private(set) var isUnlocked = false
    @Published private(set) var snapshot: NativeDashboardSnapshot?
    @Published private(set) var biometricName = "Face ID or Touch ID"
    @Published private(set) var authenticationError: String?

    func authenticate() {
        if isUnlocked {
            reload()
            return
        }

        let context = LAContext()
        var evaluationError: NSError?
        guard context.canEvaluatePolicy(
            .deviceOwnerAuthenticationWithBiometrics,
            error: &evaluationError
        ) else {
            authenticationError = evaluationError?.localizedDescription
                ?? "Biometric authentication is not available on this device."
            return
        }

        switch context.biometryType {
        case .faceID:
            biometricName = "Face ID"
        case .touchID:
            biometricName = "Touch ID"
        default:
            biometricName = "Biometric authentication"
        }

        authenticationError = nil
        context.evaluatePolicy(
            .deviceOwnerAuthenticationWithBiometrics,
            localizedReason: "Unlock your private Financial Health dashboard."
        ) { [weak self] success, error in
            DispatchQueue.main.async {
                guard let self else {
                    return
                }

                if success {
                    self.isUnlocked = true
                    self.authenticationError = nil
                    self.reload()
                } else {
                    self.isUnlocked = false
                    self.snapshot = nil
                    self.authenticationError = error?.localizedDescription
                        ?? "Authentication was not completed."
                }
            }
        }
    }

    func reload() {
        guard isUnlocked else {
            return
        }
        snapshot = NativeDashboardSnapshot.load()
    }

    func lock() {
        isUnlocked = false
        snapshot = nil
        authenticationError = nil
    }
}

struct NativeDashboardView: View {
    @Environment(\.scenePhase) private var scenePhase
    @StateObject private var viewModel = NativeDashboardViewModel()

    let onOpenFullApp: () -> Void

    var body: some View {
        ZStack {
            Color(.systemGroupedBackground).ignoresSafeArea()

            ScrollView {
                VStack(spacing: 18) {
                    dashboardHeader

                    if viewModel.isUnlocked {
                        if let snapshot = viewModel.snapshot {
                            FinancialHealthRingCard(score: snapshot.financialHealthScore)
                            BudgetDashboardCard(budget: snapshot.budget)
                            BillsDashboardCard(bills: snapshot.bills)
                            InAGlanceDashboardCard(snapshot: snapshot)
                            lastUpdated(snapshot.updatedAt)
                        } else {
                            emptyState
                        }
                    } else {
                        lockedState
                    }

                    Button(action: onOpenFullApp) {
                        Label("Open Full App", systemImage: "arrow.up.right.square")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.large)
                    .tint(.dashboardGold)
                }
                .padding()
            }
            .refreshable {
                viewModel.reload()
            }
        }
        .onAppear {
            viewModel.authenticate()
        }
        .onChange(of: scenePhase) { phase in
            if phase == .background {
                viewModel.lock()
            }
        }
    }

    private var dashboardHeader: some View {
        HStack(alignment: .top) {
            VStack(alignment: .leading, spacing: 4) {
                Text("FINANCIAL HEALTH FS")
                    .font(.caption.weight(.bold))
                    .foregroundStyle(Color.dashboardGold)
                Text("Native Dashboard")
                    .font(.largeTitle.bold())
                Text("Your private financial position at a glance.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            Spacer()
            Image(systemName: "heart.text.square.fill")
                .font(.system(size: 34))
                .foregroundStyle(Color.dashboardGold)
                .accessibilityHidden(true)
        }
    }

    private var lockedState: some View {
        DashboardCard {
            VStack(spacing: 16) {
                Image(systemName: "lock.shield.fill")
                    .font(.system(size: 46))
                    .foregroundStyle(Color.dashboardGold)
                Text("Dashboard Locked")
                    .font(.title2.bold())
                Text("Authenticate before displaying financial values stored on this iPhone.")
                    .multilineTextAlignment(.center)
                    .foregroundStyle(.secondary)
                if let authenticationError = viewModel.authenticationError {
                    Text(authenticationError)
                        .font(.footnote)
                        .foregroundStyle(.red)
                        .multilineTextAlignment(.center)
                }
                Button("Unlock with \(viewModel.biometricName)") {
                    viewModel.authenticate()
                }
                .buttonStyle(.borderedProminent)
                .tint(.dashboardGold)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 14)
        }
    }

    private var emptyState: some View {
        DashboardCard {
            VStack(spacing: 12) {
                Image(systemName: "chart.pie.fill")
                    .font(.system(size: 40))
                    .foregroundStyle(Color.dashboardGold)
                Text("No dashboard snapshot yet")
                    .font(.headline)
                Text("Open the full app and calculate or refresh Financial Health to populate this native dashboard.")
                    .multilineTextAlignment(.center)
                    .foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 12)
        }
    }

    private func lastUpdated(_ date: Date?) -> some View {
        HStack {
            Image(systemName: "clock")
            Text(date.map {
                "Updated \($0.formatted(date: .abbreviated, time: .shortened))"
            } ?? "Update time unavailable")
            Spacer()
            Button("Refresh") {
                viewModel.reload()
            }
        }
        .font(.footnote)
        .foregroundStyle(.secondary)
    }
}

private struct FinancialHealthRingCard: View {
    let score: Double?

    private var progress: Double {
        min(max((score ?? 0) / 1000, 0), 1)
    }

    var body: some View {
        DashboardCard {
            HStack(spacing: 22) {
                ZStack {
                    Circle()
                        .stroke(Color.dashboardGold.opacity(0.15), lineWidth: 15)
                    Circle()
                        .trim(from: 0, to: progress)
                        .stroke(
                            AngularGradient(
                                colors: [.dashboardGold, .orange, .dashboardGold],
                                center: .center
                            ),
                            style: StrokeStyle(lineWidth: 15, lineCap: .round)
                        )
                        .rotationEffect(.degrees(-90))
                    VStack(spacing: 0) {
                        Text(score.map { String(Int($0.rounded())) } ?? "—")
                            .font(.title.bold())
                        Text("/ 1000")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
                .frame(width: 132, height: 132)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Overall Financial Health")
                .accessibilityValue(score.map { "\(Int($0.rounded())) out of 1000" } ?? "Not available")

                VStack(alignment: .leading, spacing: 8) {
                    Label("Financial Health", systemImage: "heart.circle.fill")
                        .font(.headline)
                    Text(score.map { "\(Int(($0 / 10).rounded()))% overall" } ?? "Complete your profile to calculate the ring.")
                        .font(.title3.weight(.semibold))
                    Text("Your combined financial position.")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
            }
        }
    }
}

private struct BudgetDashboardCard: View {
    let budget: DashboardBudget

    private var progress: Double {
        min(max((budget.utilizationPercent ?? 0) / 100, 0), 1)
    }

    var body: some View {
        DashboardCard {
            VStack(alignment: .leading, spacing: 14) {
                HStack {
                    Label("Budget Utilization", systemImage: "chart.bar.fill")
                        .font(.headline)
                    Spacer()
                    Text(budget.utilizationPercent.map { "\($0.formatted(.number.precision(.fractionLength(1))))%" } ?? "—")
                        .font(.title2.bold())
                        .foregroundStyle((budget.utilizationPercent ?? 0) >= 95 ? .red : Color.dashboardGold)
                }
                ProgressView(value: progress)
                    .tint((budget.utilizationPercent ?? 0) >= 95 ? .red : Color.dashboardGold)
                    .accessibilityLabel("Overall budget utilization")
                    .accessibilityValue(budget.utilizationPercent.map { "\($0)% utilized" } ?? "Not available")
                HStack {
                    MetricText(label: "Used", value: currency(budget.utilizedAmount))
                    Spacer()
                    MetricText(label: "Budget", value: currency(budget.budgetAmount), alignment: .trailing)
                }
                Text(budget.remainingAmount.map { "\(currency($0)) remaining" } ?? "Open Budget & Expense Tracker to calculate utilization.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        }
    }
}

private struct BillsDashboardCard: View {
    let bills: DashboardBills

    var body: some View {
        DashboardCard {
            VStack(alignment: .leading, spacing: 14) {
                HStack {
                    Label("Bills", systemImage: "doc.text.fill")
                        .font(.headline)
                    Spacer()
                    if let snapshotMonth = bills.snapshotMonth {
                        Text(snapshotMonth.prefix(7))
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(.secondary)
                    }
                }

                if bills.total != nil || bills.paid != nil || bills.outstanding != nil {
                    HStack {
                        MetricText(label: "Total", value: currency(bills.total))
                        Spacer()
                        MetricText(label: "Paid", value: currency(bills.paid), alignment: .center)
                        Spacer()
                        MetricText(label: "Outstanding", value: currency(bills.outstanding), alignment: .trailing)
                    }
                }

                HStack {
                    Text("Late payments")
                        .foregroundStyle(.secondary)
                    Spacer()
                    Text(bills.lateCount.map(String.init) ?? "—")
                        .font(.title3.bold())
                        .foregroundStyle((bills.lateCount ?? 0) > 0 ? .red : .green)
                }
                Text("Open In A Glance or Bill Manager in the full app to refresh bill status.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        }
    }
}

private struct InAGlanceDashboardCard: View {
    let snapshot: NativeDashboardSnapshot

    private struct Metric: Identifiable {
        let title: String
        let value: String
        let systemImage: String

        var id: String {
            title
        }
    }

    private var metrics: [Metric] {
        [
            Metric(
                title: "Credit",
                value: score(snapshot.creditHealthScore),
                systemImage: "creditcard.fill"
            ),
            Metric(
                title: "Wealth",
                value: score(snapshot.wealthScore),
                systemImage: "building.columns.fill"
            ),
            Metric(
                title: "Net Worth",
                value: currency(snapshot.netWorth),
                systemImage: "chart.line.uptrend.xyaxis"
            ),
            Metric(
                title: "Loan Monitoring",
                value: score(snapshot.loanMonitoringScore),
                systemImage: "checkmark.shield.fill"
            )
        ]
    }

    var body: some View {
        DashboardCard {
            VStack(alignment: .leading, spacing: 14) {
                Label("In A Glance", systemImage: "square.grid.2x2.fill")
                    .font(.headline)
                LazyVGrid(columns: [
                    GridItem(.flexible(), spacing: 12),
                    GridItem(.flexible(), spacing: 12)
                ], spacing: 12) {
                    ForEach(metrics) { metric in
                        VStack(alignment: .leading, spacing: 7) {
                            Image(systemName: metric.systemImage)
                                .foregroundStyle(Color.dashboardGold)
                            Text(metric.title)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                            Text(metric.value)
                                .font(.headline)
                                .lineLimit(1)
                                .minimumScaleFactor(0.7)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(12)
                        .background(Color(.secondarySystemGroupedBackground))
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                    }
                }
            }
        }
    }
}

private struct DashboardCard<Content: View>: View {
    let content: Content

    init(@ViewBuilder content: () -> Content) {
        self.content = content()
    }

    var body: some View {
        content
            .padding(18)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color(.systemBackground))
            .clipShape(RoundedRectangle(cornerRadius: 18))
            .shadow(color: .black.opacity(0.06), radius: 12, y: 5)
    }
}

private struct MetricText: View {
    let label: String
    let value: String
    var alignment: HorizontalAlignment = .leading

    var body: some View {
        VStack(alignment: alignment, spacing: 3) {
            Text(label)
                .font(.caption)
                .foregroundStyle(.secondary)
            Text(value)
                .font(.subheadline.bold())
        }
    }
}

private func currency(_ value: Double?) -> String {
    guard let value else {
        return "—"
    }
    return value.formatted(
        .currency(code: "PHP")
            .precision(.fractionLength(0))
    )
}

private func score(_ value: Double?) -> String {
    guard let value else {
        return "—"
    }
    return value.formatted(.number.precision(.fractionLength(0...1)))
}

private extension Color {
    static let dashboardGold = Color(red: 0.72, green: 0.51, blue: 0.04)
}

final class NativeDashboardCoordinator {
    weak var navigationController: UINavigationController?

    func openFullApp() {
        let fullApp = FinancialHealthViewController()
        fullApp.title = "Full App"
        fullApp.navigationItem.largeTitleDisplayMode = .never
        navigationController?.pushViewController(fullApp, animated: true)
    }
}
