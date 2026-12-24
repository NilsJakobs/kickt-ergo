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
                PowerChart(samples: Array(ride.samples.suffix(600))).frame(height: 120)
                rideButtons
                if !ride.samples.isEmpty { summary }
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
        Button(d > 0 ? "+\(d)" : "−\(-d)") { model.change(by: d) }
            .font(.title2)
            .buttonStyle(BigButton(height: 70))
            .accessibilityLabel(d > 0 ? "\(d) Watt mehr" : "\(-d) Watt weniger")
            .disabled(ride.settings.mode == .interval && !ride.inPlan)
    }

    private var targetLabel: String {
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
                Text("\(ride.target)")
                    .font(.system(size: 110, weight: .bold).monospacedDigit())
                    .minimumScaleFactor(0.4)
                    .lineLimit(1)
                    .foregroundColor(.target)
                Text("Watt").foregroundColor(.soft)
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

    private var modeControls: some View {
        VStack(spacing: 12) {
            Picker("Modus", selection: Binding(
                get: { ride.settings.mode },
                set: { m in model.update { $0.mode = m } }
            )) {
                Text("Feste Leistung").tag(Mode.manual)
                Text("Intervalle").tag(Mode.interval)
            }
            .pickerStyle(.segmented)
            .disabled(ride.elapsed > 0)

            if ride.settings.mode == .manual {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 3), spacing: 8) {
                    ForEach([100, 125, 150, 175, 200, 250], id: \.self) { w in
                        Button("\(w) W") { model.update { $0.watts = w } }
                            .buttonStyle(BigButton())
                    }
                }
            } else if !ride.inPlan {
                Button("Plan bearbeiten (\(timeText(ride.settings.plan().reduce(0) { $0 + $1.seconds })))") { sheet = .plan }
                    .buttonStyle(BigButton())
            }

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

struct PowerChart: View {
    let samples: [Sample]

    var body: some View {
        if samples.count < 2 {
            Text("Hier erscheint der Verlauf der letzten 10 Minuten.")
                .font(.footnote)
                .foregroundColor(.soft)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            Canvas { ctx, size in
                let peak = samples.map { max($0.power ?? 0, $0.target) }.max() ?? 100
                let top = Double(max(100, (peak + 99) / 100 * 100))
                let left = 34.0
                let w = Double(size.width), h = Double(size.height)
                let count = Double(max(samples.count, 60) - 1)
                func x(_ i: Int) -> Double { left + Double(i) / count * (w - left) }
                func y(_ v: Double) -> Double { h - 8 - v / top * (h - 16) }

                for v in [0, top / 2, top] {
                    var grid = Path()
                    grid.move(to: CGPoint(x: left, y: y(v)))
                    grid.addLine(to: CGPoint(x: w, y: y(v)))
                    ctx.stroke(grid, with: .color(.rule), lineWidth: 1)
                    ctx.draw(Text("\(Int(v))").font(.caption2).foregroundColor(.soft),
                             at: CGPoint(x: 0, y: y(v)), anchor: .leading)
                }
                var power = Path(), goal = Path()
                var pen = false
                for (i, s) in samples.enumerated() {
                    let g = CGPoint(x: x(i), y: y(Double(s.target)))
                    if i == 0 { goal.move(to: g) } else { goal.addLine(to: g) }
                    if let v = s.power {
                        let p = CGPoint(x: x(i), y: y(Double(v)))
                        if pen { power.addLine(to: p) } else { power.move(to: p) }
                        pen = true
                    } else { pen = false }
                }
                ctx.stroke(power, with: .color(.watts), lineWidth: 2)
                ctx.stroke(goal, with: .color(.target), lineWidth: 2)
            }
            .accessibilityLabel("Verlauf von Ziel und Leistung")
        }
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
                    Text("Schalttasten und Hebel: rechts +5 W, links −5 W. Steuerkreuz hoch und runter: ±25 W. A startet und pausiert.")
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
