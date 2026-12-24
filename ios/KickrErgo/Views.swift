import SwiftUI
import UIKit

extension Color {
    static let ground = Color(red: 0.071, green: 0.149, blue: 0.180)
    static let panel = Color(red: 0.106, green: 0.208, blue: 0.247)
    static let rule = Color(red: 0.184, green: 0.310, blue: 0.357)
    static let soft = Color(red: 0.639, green: 0.725, blue: 0.749)
    static let target = Color(red: 0.961, green: 0.722, blue: 0.239)
    static let watts = Color(red: 0.498, green: 0.816, blue: 0.878)
    static let alarm = Color(red: 1.0, green: 0.612, blue: 0.510)
}

struct BigButton: ButtonStyle {
    var filled = false
    var height: CGFloat = 50
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .fontWeight(filled ? .bold : .medium)
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity, minHeight: height)
            .foregroundColor(filled ? Color(red: 0.11, green: 0.10, blue: 0.06) : .white)
            .background(filled ? Color.target : Color.panel)
            .clipShape(RoundedRectangle(cornerRadius: 10))
            .opacity(enabled ? (configuration.isPressed ? 0.7 : 1) : 0.4)
    }
}

private enum Sheet: String, Identifiable {
    case devices, plan, rides
    var id: String { rawValue }
}

struct RideView: View {
    @EnvironmentObject private var model: AppModel
    @State private var sheet: Sheet?
    @State private var askFinish = false

    private var ride: RideEngine { model.ride }

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                topBar
                Text(model.status)
                    .font(.subheadline)
                    .foregroundColor(model.isError ? .alarm : .soft)
                    .frame(maxWidth: .infinity, alignment: .leading)
                targetControls
                if let s = ride.segment { segmentRow(s) }
                metrics
                RideCharts(points: ride.running ? ChartPoint.thin(Array(ride.samples.suffix(600)), to: 600)
                                                : ChartPoint.thin(ride.samples, to: 400),
                           maxHeart: ride.settings.maxHeart, live: ride.running)
                rideButtons
                if !ride.samples.isEmpty { summary }
                if !ride.running && ride.samples.count >= 10 {
                    ReportView(report: Report(ride.samples, maxHeart: ride.settings.maxHeart, usedPlan: ride.usedPlan),
                               maxHeart: ride.settings.maxHeart, usedPlan: ride.usedPlan)
                }
                modeControls
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .frame(maxWidth: 700)
            .frame(maxWidth: .infinity)
        }
        .background(Color.ground.ignoresSafeArea())
        .sheet(item: $sheet) { s in
            Group {
                switch s {
                case .devices: DevicesView()
                case .plan: PlanView()
                case .rides: RidesView()
                }
            }
            .environmentObject(model)
            .preferredColorScheme(.dark)
        }
        .confirmationDialog("Fahrt beenden?", isPresented: $askFinish, titleVisibility: .visible) {
            Button("Beenden und speichern") { model.finish(keep: true) }
            Button("Verwerfen", role: .destructive) { model.finish(keep: false) }
            Button("Zurück", role: .cancel) {}
        }
        .onChange(of: model.running) { on in
            UIApplication.shared.isIdleTimerDisabled = on
        }
    }

    private var topBar: some View {
        HStack(spacing: 8) {
            Button(model.canRide ? "Geräte" : "Kickr verbinden") { sheet = .devices }
                .buttonStyle(BigButton(filled: !model.canRide))
            Button("Fahrten") { sheet = .rides }
                .buttonStyle(BigButton())
        }
    }

    private func step(_ d: Int) -> some View {
        let pulse = ride.settings.mode == .heart
        let size = pulse ? (abs(d) > 5 ? 5 : 1) : abs(d)
        return Button((d > 0 ? "+" : "−") + "\(size)") { model.change(by: d) }
            .font(.title2)
            .buttonStyle(BigButton(height: 70))
            .accessibilityLabel("\(size) \(pulse ? "Schläge" : "Watt") \(d > 0 ? "mehr" : "weniger")")
            .disabled(ride.settings.mode == .interval && !ride.inPlan)
    }

    private var targetLabel: String {
        if ride.settings.mode == .heart {
            switch ride.regulator?.alarm {
            case .noPulse: return "Kein Puls, Leistung gesenkt"
            case .maxPulse: return "Maximalpuls erreicht, Leistung gesenkt"
            default: return ride.relief ? "Ziel-Puls (Watt gerade halbiert)" : "Ziel-Puls"
            }
        }
        if ride.relief { return "Ziel (gerade halbiert)" }
        if ride.inPlan && ride.offset != 0 {
            return "Ziel (\(ride.offset > 0 ? "+" : "−")\(abs(ride.offset)) W zum Plan)"
        }
        return "Ziel"
    }

    private var targetControls: some View {
        HStack(spacing: 10) {
            VStack(spacing: 10) { step(-5); step(-25) }.frame(width: 76)
            VStack(spacing: 0) {
                Text(targetLabel).foregroundColor(.soft)
                Text("\(ride.settings.mode == .heart ? ride.settings.heartTarget : ride.target)")
                    .font(.system(size: 110, weight: .bold).monospacedDigit())
                    .minimumScaleFactor(0.4)
                    .lineLimit(1)
                    .foregroundColor(.target)
                Text(ride.settings.mode == .heart ? "Schläge/min, gerade \(ride.relief ? ride.target / 2 : ride.target) Watt" : "Watt")
                    .multilineTextAlignment(.center)
                    .foregroundColor(.soft)
            }
            .font(.subheadline)
            .frame(maxWidth: .infinity)
            .accessibilityElement(children: .combine)
            VStack(spacing: 10) { step(5); step(25) }.frame(width: 76)
        }
    }

    private func segmentRow(_ s: Segment) -> some View {
        HStack(alignment: .firstTextBaseline) {
            VStack(alignment: .leading, spacing: 2) {
                Text(s.name).font(.title3.weight(.semibold))
                if let n = ride.nextSegment {
                    Text("Danach \(ride.clamp(n.watts + ride.offset)) W").foregroundColor(.soft)
                }
            }
            Spacer()
            Text("noch " + timeText((s.seconds - ride.segTime).rounded(.up)))
                .font(.title3.weight(.semibold).monospacedDigit())
        }
    }

    private func metric(_ value: String, _ label: String, _ color: Color = .white) -> some View {
        VStack(spacing: 2) {
            Text(value)
                .font(.system(size: 36, weight: .semibold).monospacedDigit())
                .lineLimit(1)
                .minimumScaleFactor(0.5)
                .foregroundColor(color)
            Text(label).font(.footnote).foregroundColor(.soft)
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .combine)
    }

    private var metrics: some View {
        VStack(spacing: 10) {
            Rectangle().fill(Color.rule).frame(height: 1)
            HStack(spacing: 6) {
                metric(ride.smoothPower.map { "\($0)" } ?? "–", "Watt (3 s)", .watts)
                metric(ride.cadence.map { "\(Int($0.rounded()))" } ?? "–", "U/min")
                metric(ride.heart.map { "\($0)" } ?? "–", "Puls")
                metric(timeText(ride.elapsed), "Zeit")
            }
            Rectangle().fill(Color.rule).frame(height: 1)
        }
    }

    private var rideButtons: some View {
        HStack(spacing: 8) {
            Button(ride.running ? "Pause" : (ride.elapsed > 0 ? "Weiter" : "Start")) { model.toggleRide() }
                .buttonStyle(BigButton(filled: true, height: 58))
                .disabled(!model.canRide)
            if ride.inPlan {
                Button("Nächster Abschnitt") { model.skip() }
                    .buttonStyle(BigButton(height: 58))
            }
            if !ride.running && !ride.samples.isEmpty {
                Button("Beenden") { askFinish = true }
                    .buttonStyle(BigButton(height: 58))
            }
        }
    }

    private var summary: some View {
        let km = (ride.distance / 1000).formatted(.number.precision(.fractionLength(1)))
        return Text("Schnitt \(ride.averagePower ?? 0) W, Maximum \(ride.maxPower ?? 0) W, Arbeit \(ride.kilojoules) kJ, \(km) km")
            .font(.subheadline)
            .foregroundColor(.soft)
            .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func number(_ key: WritableKeyPath<Settings, Int>) -> Binding<Int> {
        Binding(get: { ride.settings[keyPath: key] }, set: { v in model.update { $0[keyPath: key] = v } })
    }

    private var heartSettings: some View {
        VStack(alignment: .leading, spacing: 10) {
            Stepper("Höchstens \(ride.settings.heartMaxW) W", value: number(\.heartMaxW), in: 50...800, step: 5)
            Stepper("Mindestens \(ride.settings.heartMinW) W, damit startet die Fahrt", value: number(\.heartMinW), in: 30...400, step: 5)
            Text("Die App passt die Watt alle 10 Sekunden an. Bis der Ziel-Puls erreicht ist, dauert es einige Minuten.")
                .font(.footnote)
                .foregroundColor(.soft)
        }
        .monospacedDigit()
    }

    private var modeControls: some View {
        VStack(spacing: 12) {
            Picker("Modus", selection: Binding(
                get: { ride.settings.mode },
                set: { m in model.setMode(m) }
            )) {
                Text("Feste Leistung").tag(Mode.manual)
                if ride.elapsed == 0 || ride.inPlan { Text("Intervalle").tag(Mode.interval) }
                Text("Nach Puls").tag(Mode.heart)
            }
            .pickerStyle(.segmented)
            .disabled(ride.inPlan)

            if ride.settings.mode == .manual {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 3), spacing: 8) {
                    ForEach([100, 125, 150, 175, 200, 250], id: \.self) { w in
                        Button("\(w) W") { model.update { $0.watts = w } }
                            .buttonStyle(BigButton())
                    }
                }
            } else if ride.settings.mode == .heart {
                heartSettings
            } else if !ride.inPlan {
                Button("Plan bearbeiten (\(timeText(ride.settings.plan().reduce(0) { $0 + $1.seconds })))") { sheet = .plan }
                    .buttonStyle(BigButton())
            }

            Stepper("Dein Maximalpuls: \(ride.settings.maxHeart)", value: number(\.maxHeart), in: 120...230)
                .monospacedDigit()

            Toggle(isOn: Binding(
                get: { ride.settings.guardCadence },
                set: { v in model.update { $0.guardCadence = v } }
            )) {
                Text("Entlasten bei niedriger Trittfrequenz: unter 45 U/min halbiert sich das Ziel, ab 60 U/min gilt es wieder voll.")
                    .font(.subheadline)
                    .foregroundColor(.soft)
            }
        }
    }
}

private let zoneColors: [Color] = [
    Color(red: 0.56, green: 0.65, blue: 0.69), Color(red: 0.42, green: 0.66, blue: 0.94),
    Color(red: 0.44, green: 0.79, blue: 0.55), Color(red: 0.94, green: 0.60, blue: 0.30),
    Color(red: 0.93, green: 0.42, blue: 0.38)
]

/// Ein Punkt der Kurve, bei langen Fahrten der Mittelwert mehrerer Sekunden
struct ChartPoint {
    let second: Int
    let power: Double?
    let heart: Double?
    let target: Double
    let heartTarget: Double?

    static func thin(_ s: [Sample], to n: Int) -> [ChartPoint] {
        func mean(_ v: [Double]) -> Double? { v.isEmpty ? nil : v.reduce(0, +) / Double(v.count) }
        let size = max(1, Int((Double(s.count) / Double(n)).rounded(.up)))
        return stride(from: 0, to: s.count, by: size).map { i in
            let part = s[i..<min(i + size, s.count)]
            return ChartPoint(second: part[i].second,
                              power: mean(part.compactMap { $0.power }.map(Double.init)),
                              heart: mean(part.compactMap { $0.heart }.map(Double.init)),
                              target: mean(part.map { Double($0.target) }) ?? 0,
                              heartTarget: part[i].heartTarget.map(Double.init))
        }
    }
}

struct RideCharts: View {
    let points: [ChartPoint]
    let maxHeart: Int
    let live: Bool

    private var slots: Int { max(points.count, live ? 60 : 2) }

    var body: some View {
        if points.count < 2 {
            Text("Hier erscheinen Leistung und Puls der letzten 10 Minuten.")
                .font(.footnote)
                .foregroundColor(.soft)
                .frame(maxWidth: .infinity, minHeight: 110)
        } else {
            VStack(alignment: .leading, spacing: 4) {
                caption("Leistung in Watt")
                powerPlot.frame(height: 110)
                if points.contains(where: { $0.heart != nil }) {
                    caption("Puls, Farbe nach Zone").padding(.top, 6)
                    heartPlot.frame(height: 110)
                }
                HStack {
                    Text(timeText(Double(points[0].second))).padding(.leading, 34)
                    Spacer()
                    if points.count == slots { Text(timeText(Double(points[points.count - 1].second))) }
                }
                .font(.caption2.monospacedDigit())
                .foregroundColor(.soft)
            }
        }
    }

    private func caption(_ t: String) -> some View { Text(t).font(.caption).foregroundColor(.soft) }

    private struct Scale {
        let size: CGSize, low: Double, high: Double, slots: Int
        func point(_ i: Int, _ v: Double) -> CGPoint {
            let w = Double(size.width), h = Double(size.height)
            return CGPoint(x: 34 + Double(i) / Double(slots - 1) * (w - 34),
                           y: h - 8 - (v - low) / (high - low) * (h - 16))
        }
    }

    private func grid(_ ctx: GraphicsContext, _ s: Scale, _ ticks: [Double]) {
        for v in ticks {
            let y = s.point(0, v).y
            var line = Path()
            line.move(to: CGPoint(x: 34, y: y))
            line.addLine(to: CGPoint(x: s.size.width, y: y))
            ctx.stroke(line, with: .color(.rule), lineWidth: 1)
            ctx.draw(Text("\(Int(v))").font(.caption2).foregroundColor(.soft), at: CGPoint(x: 0, y: y), anchor: .leading)
        }
    }

    private func path(_ s: Scale, _ value: (ChartPoint) -> Double?) -> Path {
        var p = Path()
        var pen = false
        for (i, x) in points.enumerated() {
            guard let v = value(x) else { pen = false; continue }
            if pen { p.addLine(to: s.point(i, v)) } else { p.move(to: s.point(i, v)) }
            pen = true
        }
        return p
    }

    private var powerPlot: some View {
        Canvas { ctx, size in
            let peak = points.map { max($0.power ?? 0, $0.target) }.max() ?? 100
            let top = max(100, (peak / 100).rounded(.up) * 100)
            let s = Scale(size: size, low: 0, high: top, slots: slots)
            grid(ctx, s, [0, top / 2, top])
            ctx.stroke(path(s) { $0.power }, with: .color(.watts), lineWidth: 2)
            ctx.stroke(path(s) { $0.target }, with: .color(.target), lineWidth: 2)
        }
        .accessibilityLabel("Verlauf von Ziel und Leistung")
    }

    private var heartPlot: some View {
        Canvas { ctx, size in
            let all = points.compactMap { $0.heart } + points.compactMap { $0.heartTarget }
            let low = (((all.min() ?? 80) - 4) / 20).rounded(.down) * 20
            let high = max(low + 40, (((all.max() ?? 160) + 4) / 20).rounded(.up) * 20)
            let s = Scale(size: size, low: low, high: high, slots: slots)
            grid(ctx, s, Array(stride(from: low, through: high, by: high - low > 80 ? 40 : 20)))
            ctx.stroke(path(s) { $0.heartTarget }, with: .color(.white),
                       style: StrokeStyle(lineWidth: 1.5, dash: [5, 5]))
            var lines = [Path](repeating: Path(), count: 5)
            for i in points.indices.dropFirst() {
                guard let a = points[i - 1].heart, let b = points[i].heart else { continue }
                let z = Zones.index(Int(b.rounded()), maxHeart)
                lines[z].move(to: s.point(i - 1, a))
                lines[z].addLine(to: s.point(i, b))
            }
            for z in 0..<5 {
                ctx.stroke(lines[z], with: .color(zoneColors[z]), style: StrokeStyle(lineWidth: 2.5, lineCap: .round))
            }
        }
        .accessibilityLabel("Verlauf der Herzfrequenz")
    }
}

struct ReportView: View {
    let report: Report
    let maxHeart: Int
    let usedPlan: Bool

    private func whole(_ v: Double?, _ unit: String = "") -> String { v.map { "\(Int($0.rounded()))\(unit)" } ?? "–" }

    private func fact(_ value: String, _ label: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(value).font(.title3.weight(.semibold).monospacedDigit())
            Text(label).font(.footnote).foregroundColor(.soft)
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .accessibilityElement(children: .combine)
    }

    private var notes: String {
        var n: [String] = []
        if report.normalized == nil { n.append("Normalized Power erscheint ab 10 Minuten Fahrt.") }
        if report.drift != nil {
            n.append("Pulsdrift: so viel weniger Watt pro Herzschlag in der zweiten Hälfte, ohne die ersten 5 Minuten. Unter etwa 5 % gilt als stabil.")
        } else if report.maxHeart != nil {
            n.append(usedPlan ? "Pulsdrift ist bei Intervallen nicht aussagekräftig und entfällt."
                              : "Pulsdrift erscheint ab 25 Minuten gleichmäßiger Fahrt.")
        }
        return n.joined(separator: " ")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Rectangle().fill(Color.rule).frame(height: 1)
            Text("Auswertung").font(.headline)
            HStack(alignment: .top) {
                fact(whole(report.averagePower, " W"), "Durchschnitt")
                fact(whole(report.normalized, " W"), "Normalized Power")
                fact(report.maxPower.map { "\($0) W" } ?? "–", "Maximum")
            }
            HStack(alignment: .top) {
                fact(whole(report.averageHeart), "Puls im Schnitt")
                fact(report.maxHeart.map { "\($0)" } ?? "–", "Höchster Puls")
                fact(report.drift.map { $0.formatted(.number.precision(.fractionLength(1))) + " %" } ?? "–", "Pulsdrift")
            }
            if report.maxHeart != nil {
                Text("Zeit in den Pulszonen").font(.subheadline).foregroundColor(.soft)
                ForEach(0..<5, id: \.self) { i in zoneRow(i) }
            }
            if !notes.isEmpty { Text(notes).font(.footnote).foregroundColor(.soft) }
        }
    }

    private func zoneRow(_ i: Int) -> some View {
        let longest = max(1, report.zones.max() ?? 1)
        return HStack(spacing: 8) {
            VStack(alignment: .leading) {
                Text(Zones.names[i])
                Text(Zones.range(i, maxHeart)).font(.footnote).foregroundColor(.soft)
            }
            .frame(width: 96, alignment: .leading)
            GeometryReader { g in
                RoundedRectangle(cornerRadius: 3)
                    .fill(zoneColors[i])
                    .frame(width: g.size.width * CGFloat(report.zones[i]) / CGFloat(longest))
            }
            .frame(height: 14)
            Text(timeText(Double(report.zones[i])))
                .monospacedDigit()
                .frame(width: 64, alignment: .trailing)
        }
        .font(.subheadline)
        .accessibilityElement(children: .combine)
    }
}

struct DevicesView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                Section("Trainer") {
                    if model.connected {
                        Button("Kickr trennen", role: .destructive) { model.disconnectTrainer() }
                    } else {
                        rows(.trainer, empty: "Suche läuft. Kickr einstecken, kurz antreten und andere Trainings-Apps schließen.")
                    }
                }
                Section("Pulsgurt") {
                    if let n = model.strapName {
                        Text(n)
                        Button("Pulsgurt trennen", role: .destructive) { model.disconnectStrap() }
                    } else {
                        rows(.heart, empty: "Suche läuft. Der Gurt sendet erst, wenn du ihn trägst.")
                    }
                }
                Section {
                    if let n = model.buttonsName {
                        Text(n)
                        Button("Zwift Ride trennen", role: .destructive) { model.disconnectButtons() }
                    } else {
                        rows(.buttons, empty: "Suche läuft. Taste am Lenker drücken und Zwift schließen.")
                    }
                } header: {
                    Text("Tasten am Zwift Ride")
                } footer: {
                    Text("Schalttasten und Hebel: rechts +5 W, links −5 W. Steuerkreuz hoch und runter: ±25 W. A startet und pausiert. Beim Training nach Puls ändern sie den Ziel-Puls um 1 oder 5 Schläge.")
                }
                if !model.connected {
                    Section {
                        Button(model.demo ? "Demo beenden" : "Demo ohne Trainer starten") {
                            if model.demo { model.stopDemo() } else { model.startDemo() }
                            dismiss()
                        }
                    }
                }
            }
            .navigationTitle("Geräte")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Fertig") { dismiss() } } }
        }
        .onAppear { model.startScan() }
        .onDisappear { model.stopScan() }
    }

    @ViewBuilder
    private func rows(_ kind: DeviceKind, empty: String) -> some View {
        let list = model.devices.filter { $0.kind == kind }
        if list.isEmpty {
            Text(empty).foregroundColor(.secondary)
        }
        ForEach(list) { d in
            Button(d.name) {
                model.connect(d)
                if kind == .trainer { dismiss() }
            }
        }
    }
}

struct PlanView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss

    private func bind<T>(_ key: WritableKeyPath<Settings, T>) -> Binding<T> {
        Binding(get: { model.ride.settings[keyPath: key] },
                set: { v in model.update { $0[keyPath: key] = v } })
    }

    private func part(_ title: String, _ min: WritableKeyPath<Settings, Double>, _ w: WritableKeyPath<Settings, Int>) -> some View {
        Section(title) {
            Stepper(value: bind(min), in: 0...180, step: 0.5) {
                Text("\(model.ride.settings[keyPath: min].formatted()) min").monospacedDigit()
            }
            Stepper(value: bind(w), in: 0...1000, step: 5) {
                Text("\(model.ride.settings[keyPath: w]) W").monospacedDigit()
            }
        }
    }

    var body: some View {
        NavigationStack {
            Form {
                part("Einfahren", \.warmMin, \.warmW)
                part("Belastung", \.workMin, \.workW)
                part("Pause", \.restMin, \.restW)
                Section("Wiederholungen") {
                    Stepper("\(model.ride.settings.reps) ×", value: bind(\.reps), in: 1...50)
                }
                part("Ausfahren", \.coolMin, \.coolW)
            }
            .navigationTitle("Gesamt " + timeText(model.ride.settings.plan().reduce(0) { $0 + $1.seconds }))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Fertig") { dismiss() } } }
        }
    }
}

struct RidesView: View {
    @Environment(\.dismiss) private var dismiss
    @State private var files: [URL] = []

    var body: some View {
        NavigationStack {
            List {
                if files.isEmpty {
                    Text("Noch keine Fahrten gespeichert.").foregroundColor(.secondary)
                }
                ForEach(files, id: \.self) { f in
                    ShareLink(item: f) {
                        Label(f.deletingPathExtension().lastPathComponent, systemImage: "square.and.arrow.up")
                    }
                }
                .onDelete { idx in
                    for i in idx { try? FileManager.default.removeItem(at: files[i]) }
                    files.remove(atOffsets: idx)
                }
            }
            .navigationTitle("Fahrten")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Fertig") { dismiss() } } }
        }
        .onAppear { files = AppModel.rides() }
    }
}
