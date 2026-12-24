import Combine
import Foundation

final class AppModel: ObservableObject {
    let ride = RideEngine()
    private let bt = Bluetooth()

    @Published var status = "Bluetooth startet …"
    @Published var isError = false
    @Published var connected = false
    @Published var demo = false
    @Published var devices: [FoundDevice] = []
    @Published var strapName: String?
    @Published var buttonsName: String?
    @Published var running = false

    private var powerParser = PowerParser()
    private var buttonParser = RideButtonParser()
    private var hasPowerService = false
    private var resume = false
    private var timer: Timer?
    private var demoPower = 90.0
    private var demoTicks = 0
    private var demoHeart = 80.0
    private static let needsPulse = "Für das Training nach Puls bitte zuerst den Pulsgurt verbinden und anlegen."
    private var savedSeconds = 0

    var canRide: Bool { connected || demo }

    init() {
        if let d = UserDefaults.standard.data(forKey: "settings"),
           let s = try? JSONDecoder().decode(Settings.self, from: d) { ride.settings = s }
        bt.onStatus = { [weak self] text, err in
            guard let self = self, !self.demo else { return }
            self.say(text, err)
        }
        bt.onReady = { [weak self] text in
            guard let self = self else { return }
            if self.demo { self.stopDemo() }
            self.connected = true
            self.say(text)
            if self.resume { self.resume = false; self.ride.start(Date()) }
            self.apply()
        }
        bt.onLost = { [weak self] byUser in
            guard let self = self else { return }
            self.connected = false
            self.resume = !byUser && (self.ride.running || self.resume)
            self.ride.tick(Date())
            self.ride.pause()
            self.writeFile()
            self.ride.clearTrainerValues()
            self.powerParser = PowerParser()
            self.hasPowerService = false
            if byUser { self.say("Verbindung getrennt.") }
            self.apply()
        }
        bt.onRange = { [weak self] lo, hi in self?.ride.minW = lo; self?.ride.maxW = hi }
        bt.onBike = { [weak self] d in
            guard let self = self, !self.demo else { return }
            let now = Date()
            if let v = d.speed { self.ride.setSpeed(v) }
            if let p = d.power, !self.hasPowerService { self.ride.setPower(p, now) }
            if let c = d.cadence, !self.powerParser.hasCrank { self.ride.setCadence(c, now) }
            self.step(now)
        }
        bt.onPower = { [weak self] data in
            guard let self = self, !self.demo else { return }
            let now = Date(), d = self.powerParser.parse(data, now: now)
            self.hasPowerService = true
            if let p = d.power { self.ride.setPower(p, now) }
            if let c = d.cadence { self.ride.setCadence(c, now) }
            self.step(now)
        }
        bt.onHeart = { [weak self] h in self?.ride.setHeart(h, Date()) }
        bt.onHeartName = { [weak self] n in self?.strapName = n }
        bt.onButtonsName = { [weak self] n in
            self?.buttonParser = RideButtonParser()
            self?.buttonsName = n
        }
        bt.onButtons = { [weak self] data in
            guard let self = self else { return }
            for a in self.buttonParser.parse(data) {
                switch a {
                case .plus5: self.change(by: 5)
                case .minus5: self.change(by: -5)
                case .plus25: self.change(by: 25)
                case .minus25: self.change(by: -25)
                case .toggle: if self.canRide { self.toggleRide() }
                }
            }
        }
        bt.onFound = { [weak self] d in self?.devices = d }
        let t = Timer(timeInterval: 0.25, repeats: true) { [weak self] _ in self?.timerTick() }
        RunLoop.main.add(t, forMode: .common)
        timer = t
        if ProcessInfo.processInfo.arguments.contains("--demo") {   // für Screenshots im Simulator
            startDemo()
            if ProcessInfo.processInfo.arguments.contains("--puls") {
                ride.setHeart(80, Date())
                setMode(.heart)
            }
            toggleRide()
        }
    }

    private func say(_ text: String, _ err: Bool = false) { status = text; isError = err }

    private func timerTick() {
        let now = Date()
        if demo {
            demoTicks += 1
            if demoTicks % 2 == 0 {
                var goal = 90.0
                if case .erg(let w) = ride.load { goal = Double(w) }
                demoPower += (goal - demoPower) * 0.35
                ride.setPower(Int(demoPower + Double.random(in: -5...5)), now)
                ride.setCadence(Double.random(in: 86...91), now)
                demoHeart += (68 + 0.45 * demoPower - demoHeart) * 0.012
                ride.setHeart(Int(demoHeart.rounded()), now)
                ride.setSpeed(31)
            }
        }
        step(now)
        objectWillChange.send()
    }

    private func step(_ now: Date) {
        let wasFinished = ride.finished
        ride.tick(now)
        if ride.finished && !wasFinished {
            say("Training fertig. Der Widerstand ist gelöst.")
            persist()
        }
        if ride.running && ride.samples.count >= savedSeconds + 60 { writeFile() }
        apply()
    }

    private func apply() {
        if connected { bt.set(ride.load) }
        if running != ride.running { running = ride.running }
    }

    private func persist() {
        if let d = try? JSONEncoder().encode(ride.settings) { UserDefaults.standard.set(d, forKey: "settings") }
    }

    // MARK: Aktionen

    func update(_ change: (inout Settings) -> Void) {
        change(&ride.settings)
        ride.settings.tidy()
        persist()
        apply()
        objectWillChange.send()
    }
    func change(by d: Int) {
        ride.change(by: d)
        persist()
        apply()
        objectWillChange.send()
    }
    func setMode(_ m: Mode) {
        if m == .heart && ride.running && ride.heart == nil {
            say(Self.needsPulse, true)
        } else {
            ride.setMode(m, Date())
            if isError && canRide { say(m == .heart ? "Training nach Puls gewählt." : "Modus geändert.") }
        }
        persist()
        apply()
        objectWillChange.send()
    }
    func toggleRide() {
        if !ride.running && ride.settings.mode == .heart && ride.heart == nil {
            say(Self.needsPulse, true)
            return
        }
        if ride.running {
            ride.tick(Date())
            ride.pause()
            writeFile()
        } else if !ride.start(Date()) {
            say("Der Plan ist leer. Trag mindestens einen Abschnitt mit Minuten ein.", true)
        } else if isError {
            say("Fahrt läuft.")
        }
        apply()
        objectWillChange.send()
    }
    func skip() {
        ride.skipSegment()
        if ride.finished { say("Training fertig. Der Widerstand ist gelöst."); persist() }
        apply()
        objectWillChange.send()
    }
    func finish(keep: Bool) {
        ride.pause()
        resume = false
        if keep {
            writeFile()
            say(demo ? "Demofahrt beendet, sie wird nicht gespeichert." : "Fahrt gespeichert. Du findest sie unter „Fahrten“.")
        } else if let u = fileURL {
            try? FileManager.default.removeItem(at: u)
        }
        ride.reset()
        savedSeconds = 0
        apply()
        objectWillChange.send()
    }
    func startScan() { bt.startScan() }
    func stopScan() { bt.stopScan() }
    func connect(_ d: FoundDevice) {
        if demo && d.kind == .trainer { stopDemo() }
        bt.connect(d)
    }
    func disconnectTrainer() {
        ride.pause()
        apply()   // erst den Widerstand lösen, dann trennen
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in self?.bt.disconnectTrainer() }
    }
    func disconnectStrap() { bt.disconnectStrap() }
    func disconnectButtons() { bt.disconnectButtons() }
    func startDemo() {
        guard !connected else { return }
        guard ride.samples.isEmpty else {
            say("Bitte zuerst die aktuelle Fahrt beenden.", true)
            return
        }
        demo = true
        demoPower = 90
        demoHeart = 80
        say("Demo: simulierte Werte, kein Trainer verbunden.")
    }
    func stopDemo() {
        ride.reset()
        ride.clearTrainerValues()
        savedSeconds = 0
        demo = false
        say("Demo beendet.")
        apply()
    }

    // MARK: Dateien

    static var folder: URL { FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0] }

    private var fileURL: URL? {
        guard let first = ride.samples.first else { return nil }
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd_HH-mm-ss"
        return Self.folder.appendingPathComponent("Kickr_\(f.string(from: first.time)).tcx")
    }
    private func writeFile() {
        guard !demo, let u = fileURL else { return }
        savedSeconds = ride.samples.count
        let x = makeTCX(ride.samples, elapsed: ride.elapsed, distance: ride.distance, kilojoules: ride.kilojoules)
        do {
            try Data(x.utf8).write(to: u, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        } catch {
            say("Fahrt konnte nicht gespeichert werden: \(error.localizedDescription)", true)
        }
    }
    static func rides() -> [URL] {
        let all = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
        return all.filter { $0.pathExtension == "tcx" }.sorted { $0.lastPathComponent > $1.lastPathComponent }
    }
}
