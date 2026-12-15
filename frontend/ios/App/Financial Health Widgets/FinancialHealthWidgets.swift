import ActivityKit
import SwiftUI
import WidgetKit

private let appGroup = "group.com.quantech.filscore"
private let snapshotKey = "watch.financialHealth.snapshot"

private struct FinancialWidgetSnapshot {
    let score: Int?
    let budgetPercent: Int?
    let outstanding: Double?
    let updatedAt: Date?

    static func load() -> FinancialWidgetSnapshot {
        guard let data = UserDefaults(suiteName: appGroup)?.data(forKey: snapshotKey),
              let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        else {
            return FinancialWidgetSnapshot(score: nil, budgetPercent: nil, outstanding: nil, updatedAt: nil)
        }

        let financialHealth = root["financialHealth"] as? [String: Any]
        let budget = root["budgetUtilization"] as? [String: Any]
        let bills = root["bills"] as? [String: Any]
        let updatedAt = (root["updatedAt"] as? String).flatMap { ISO8601DateFormatter().date(from: $0) }
        return FinancialWidgetSnapshot(
            score: (financialHealth?["value"] as? NSNumber)?.intValue,
            budgetPercent: (budget?["utilizationPercent"] as? NSNumber)?.intValue,
            outstanding: (bills?["outstanding"] as? NSNumber)?.doubleValue,
            updatedAt: updatedAt
        )
    }
}

private struct FinancialHealthEntry: TimelineEntry {
    let date: Date
    let snapshot: FinancialWidgetSnapshot
}

private struct FinancialHealthProvider: TimelineProvider {
    func placeholder(in context: Context) -> FinancialHealthEntry {
        FinancialHealthEntry(
            date: Date(),
            snapshot: FinancialWidgetSnapshot(score: 760, budgetPercent: 62, outstanding: 1250, updatedAt: Date())
        )
    }

    func getSnapshot(in context: Context, completion: @escaping (FinancialHealthEntry) -> Void) {
        completion(FinancialHealthEntry(date: Date(), snapshot: .load()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<FinancialHealthEntry>) -> Void) {
        let entry = FinancialHealthEntry(date: Date(), snapshot: .load())
        completion(Timeline(entries: [entry], policy: .after(Date().addingTimeInterval(30 * 60))))
    }
}

private struct FinancialHealthWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: FinancialHealthEntry

    var body: some View {
        switch family {
        case .accessoryCircular:
            Gauge(value: Double(entry.snapshot.score ?? 0), in: 300...900) {
                Image(systemName: "heart.text.square")
            } currentValueLabel: {
                Text(entry.snapshot.score.map(String.init) ?? "--")
                    .privacySensitive()
            }
            .gaugeStyle(.accessoryCircular)
        case .accessoryInline:
            Text("Financial Health \(entry.snapshot.score.map(String.init) ?? "--")")
                .privacySensitive()
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 2) {
                Text("Financial Health").font(.headline)
                Text("Score \(entry.snapshot.score.map(String.init) ?? "--") · Budget \(entry.snapshot.budgetPercent.map { "\($0)%" } ?? "--")")
                    .privacySensitive()
            }
        default:
            VStack(alignment: .leading, spacing: 8) {
                Label("Financial Health", systemImage: "heart.text.square.fill")
                    .font(.headline)
                Text(entry.snapshot.score.map(String.init) ?? "--")
                    .font(.system(size: 38, weight: .bold, design: .rounded))
                    .privacySensitive()
                HStack {
                    Label(entry.snapshot.budgetPercent.map { "\($0)%" } ?? "--", systemImage: "chart.pie")
                    Spacer()
                    if family == .systemMedium {
                        Text(entry.snapshot.outstanding.map { value in
                            value.formatted(.currency(code: "PHP").precision(.fractionLength(0)))
                        } ?? "--")
                        .privacySensitive()
                    }
                }
                .font(.caption)
            }
            .modifier(WidgetSurface())
        }
    }
}

private struct WidgetSurface: ViewModifier {
    @ViewBuilder
    func body(content: Content) -> some View {
        if #available(iOSApplicationExtension 17.0, *) {
            content.containerBackground(.background, for: .widget)
        } else {
            content.padding().background(Color(.systemBackground))
        }
    }
}

struct FinancialHealthWidget: Widget {
    let kind = "FinancialHealthWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: FinancialHealthProvider()) { entry in
            FinancialHealthWidgetView(entry: entry)
                .widgetURL(URL(string: "https://filscore-ai.quantech.international/in-a-glance"))
        }
        .configurationDisplayName("Financial Health")
        .description("See a privacy-protected financial health snapshot.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}

struct FinancialHealthActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        let message: String
        let progress: Double
        let endAt: Date?
    }

    let title: String
    let route: String
}

@available(iOSApplicationExtension 16.1, *)
struct FinancialHealthLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: FinancialHealthActivityAttributes.self) { context in
            VStack(alignment: .leading, spacing: 8) {
                Text(context.attributes.title).font(.headline)
                Text(context.state.message).privacySensitive()
                ProgressView(value: min(max(context.state.progress, 0), 1))
                if let endAt = context.state.endAt {
                    Text(timerInterval: Date()...endAt, countsDown: true)
                        .font(.caption)
                }
            }
            .padding()
            .activityBackgroundTint(.black)
            .activitySystemActionForegroundColor(.yellow)
            .widgetURL(URL(string: "https://filscore-ai.quantech.international\(context.attributes.route)"))
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Image(systemName: "heart.text.square.fill")
                }
                DynamicIslandExpandedRegion(.center) {
                    Text(context.attributes.title).font(.headline)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    Text(context.state.message).privacySensitive()
                }
            } compactLeading: {
                Image(systemName: "heart.fill")
            } compactTrailing: {
                Text("\(Int(context.state.progress * 100))%")
            } minimal: {
                Image(systemName: "heart.fill")
            }
            .widgetURL(URL(string: "https://filscore-ai.quantech.international\(context.attributes.route)"))
            .keylineTint(.yellow)
        }
    }
}

@main
struct FinancialHealthWidgetBundle: WidgetBundle {
    var body: some Widget {
        FinancialHealthWidget()
        if #available(iOSApplicationExtension 16.1, *) {
            FinancialHealthLiveActivity()
        }
    }
}