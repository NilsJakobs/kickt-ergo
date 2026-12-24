import Foundation

// Rechenkern ohne UI und ohne Bluetooth, damit er separat geprüft werden kann.

// MARK: - Bytes lesen

struct ByteReader {
    let bytes: [UInt8]
    var pos = 0
    init(_ data: Data) { bytes = [UInt8](data) }
    mutating func skip(_ n: Int) { pos += n }
    mutating func u8() -> Int? {
        guard pos < bytes.count else { return nil }
        defer { pos += 1 }
        return Int(bytes[pos])
    }
    mutating func u16() -> Int? {
        guard pos + 1 < bytes.count else { return nil }
        defer { pos += 2 }
        return Int(bytes[pos]) | Int(bytes[pos + 1]) << 8
    }
    mutating func s16() -> Int? {
        guard let v = u16() else { return nil }
        return v > 32767 ? v - 65536 : v
    }
}

// MARK: - Messwerte

struct BikeData: Equatable {
    var speed: Double?      // km/h
    var cadence: Double?    // U/min
    var power: Int?         // W
}

/// FTMS Indoor Bike Data (0x2AD2)
func parseIndoorBike(_ data: Data) -> BikeData {
    var r = ByteReader(data)
    var out = BikeData()
    guard let f = r.u16() else { return out }
    if f & 0x01 == 0 { out.speed = r.u16().map { Double($0) / 100 } }
    if f & 0x02 != 0 { r.skip(2) }
    if f & 0x04 != 0 { out.cadence = r.u16().map { Double($0) / 2 } }
    if f & 0x08 != 0 { r.skip(2) }
    if f & 0x10 != 0 { r.skip(3) }
    if f & 0x20 != 0 { r.skip(2) }
    if f & 0x40 != 0 { out.power = r.s16() }
    return out
}

/// Cycling Power Measurement (0x2A63), berechnet die Trittfrequenz aus Kurbelumdrehungen
struct PowerParser {
    private(set) var hasCrank = false
    private var lastRev: Int?
    private var lastTime = 0
    private var lastEvent = Date.distantPast

    mutating func parse(_ data: Data, now: Date) -> BikeData {
        var r = ByteReader(data)
        var out = BikeData()
        guard let f = r.u16() else { return out }
        out.power = r.s16()
        if f & 0x01 != 0 { r.skip(1) }
        if f & 0x04 != 0 { r.skip(2) }
        if f & 0x10 != 0 { r.skip(6) }
        guard f & 0x20 != 0, let rev = r.u16(), let time = r.u16() else { return out }
        hasCrank = true
        guard let old = lastRev else {
            lastRev = rev; lastTime = time; lastEvent = now
            return out
        }
        let dRev = (rev - old) & 0xFFFF
        let dTime = (time - lastTime) & 0xFFFF
        if dRev > 0 && dTime > 0 {
            let rpm = Double(dRev) * 60 * 1024 / Double(dTime)
            if rpm <= 250 { out.cadence = rpm }
            lastRev = rev; lastTime = time; lastEvent = now
        } else if now.timeIntervalSince(lastEvent) > 2.5 {
            out.cadence = 0
        }
        return out
    }
}

/// Heart Rate Measurement (0x2A37)
func parseHeartRate(_ data: Data) -> Int? {
    var r = ByteReader(data)
    guard let f = r.u8() else { return nil }
    return f & 1 == 0 ? r.u8() : r.u16()
}

// MARK: - Steuerbefehle

enum TrainerProtocol: String { case ftms = "FTMS", wahoo = "Wahoo-Protokoll" }

enum Load: Equatable {
    case free        // ERG aus, leichter Widerstand
    case erg(Int)    // Watt

    func command(_ proto: TrainerProtocol) -> [UInt8] {
        switch (self, proto) {
        case (.free, .ftms): return [0x11, 0, 0, 0, 0, 40, 51]   // Simulation mit 0 % Steigung
        case (.free, .wahoo): return [0x41, 0]                   // Level 0
        case (.erg(let w), _):
            let v = UInt16(min(max(w, 0), 2000))
            return [proto == .ftms ? 0x05 : 0x42, UInt8(v & 0xFF), UInt8(v >> 8)]
        }
    }
}

struct Reply: Equatable { let op: UInt8; let ok: Bool; let code: UInt8 }

func parseReply(_ data: Data, _ proto: TrainerProtocol) -> Reply? {
    let b = [UInt8](data)
    switch proto {
    case .ftms:
        guard b.count >= 3, b[0] == 0x80 else { return nil }
        return Reply(op: b[1], ok: b[2] == 1, code: b[2])
    case .wahoo:
        guard b.count >= 2 else { return nil }
        return Reply(op: b[1], ok: b[0] == 1, code: b[0])
    }
}

// MARK: - Tasten des Zwift Ride

enum RideAction: CaseIterable {
    case plus5, minus5, plus25, minus25, toggle

    /// Bits im Tastenfeld, ein gelöschtes Bit bedeutet gedrückt
    var mask: UInt32 {
        switch self {
        case .plus5: return 0x2000 | 0x4000 | 0x10000   // Schalttasten rechts
        case .minus5: return 0x200 | 0x400 | 0x800      // Schalttasten links
        case .plus25: return 0x2                        // Steuerkreuz hoch
        case .minus25: return 0x8                       // Steuerkreuz runter
        case .toggle: return 0x10                       // A
        }
    }
}

struct RideButtonParser {
    private var held: Set<RideAction> = []

    /// Liefert nur neu gedrückte Tasten, gehaltene lösen nicht erneut aus.
    mutating func parse(_ data: Data) -> [RideAction] {
        let b = [UInt8](data)
        guard b.first == 0x23, let fields = Self.fields(b[1...]) else { return [] }
        var map: UInt32?
        var paddles: [UInt64: Int] = [:]
        for f in fields {
            if f.number == 1, let v = f.value { map = UInt32(truncatingIfNeeded: v) }
            if f.number == 3, let sub = f.bytes, let inner = Self.fields(sub) {
                let place = inner.first { $0.number == 1 }?.value ?? 0
                let raw = inner.first { $0.number == 2 }?.value ?? 0
                paddles[place] = Int(truncatingIfNeeded: (raw >> 1) + (raw & 1))   // Betrag, Zickzack-kodiert
            }
        }
        guard let m = map else { return [] }
        var on = Set(RideAction.allCases.filter { ~m & $0.mask != 0 })
        if paddles[1, default: 0] >= (held.contains(.plus5) ? 20 : 40) { on.insert(.plus5) }
        if paddles[0, default: 0] >= (held.contains(.minus5) ? 20 : 40) { on.insert(.minus5) }
        let fresh = RideAction.allCases.filter { on.contains($0) && !held.contains($0) }
        held = on
        return fresh
    }

    private struct Field { let number: UInt64; var value: UInt64?; var bytes: ArraySlice<UInt8>? }

    private static func fields(_ b: ArraySlice<UInt8>) -> [Field]? {
        var i = b.startIndex
        var out: [Field] = []
        func varint() -> UInt64? {
            var v: UInt64 = 0
            var shift: UInt64 = 0
            while i < b.endIndex, shift < 64 {
                let x = b[i]
                i += 1
                v |= UInt64(x & 0x7F) << shift
                if x & 0x80 == 0 { return v }
                shift += 7
            }
            return nil
        }
        while i < b.endIndex {
            guard let key = varint() else { return nil }
            switch key & 7 {
            case 0:
                guard let v = varint() else { return nil }
                out.append(Field(number: key >> 3, value: v, bytes: nil))
            case 2:
                guard let n = varint(), n <= UInt64(b.endIndex - i) else { return nil }
                let end = i + Int(n)
                out.append(Field(number: key >> 3, value: nil, bytes: b[i..<end]))
                i = end
            default:
                return nil
            }
        }
        return out
    }
}

// MARK: - Einstellungen und Plan

enum Mode: String, Codable { case manual, interval, heart }

struct Settings: Codable, Equatable {
    var watts = 150
    var mode = Mode.manual
    var guardCadence = true
    var warmMin = 10.0, warmW = 120
    var workMin = 4.0, workW = 220
    var restMin = 3.0, restW = 120
    var coolMin = 5.0, coolW = 100
    var reps = 4
    var heartTarget = 140
    var heartMaxW = 200, heartMinW = 80
    var maxHeart = 190

    init() {}

    /// Fehlende Werte aus älteren Versionen bekommen den Standardwert.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        func get<T: Decodable>(_ k: CodingKeys, _ fallback: T) -> T {
            ((try? c.decodeIfPresent(T.self, forKey: k)) ?? nil) ?? fallback
        }
        watts = get(.watts, watts)
        mode = get(.mode, mode)
        guardCadence = get(.guardCadence, guardCadence)
        warmMin = get(.warmMin, warmMin); warmW = get(.warmW, warmW)
        workMin = get(.workMin, workMin); workW = get(.workW, workW)
        restMin = get(.restMin, restMin); restW = get(.restW, restW)
        coolMin = get(.coolMin, coolMin); coolW = get(.coolW, coolW)
        reps = get(.reps, reps)
        heartTarget = get(.heartTarget, heartTarget)
        heartMaxW = get(.heartMaxW, heartMaxW); heartMinW = get(.heartMinW, heartMinW)
        maxHeart = get(.maxHeart, maxHeart)
    }

    mutating func tidy() {
        maxHeart = min(max(maxHeart, 120), 230)
        heartTarget = min(max(heartTarget, 90), maxHeart - 5)
        heartMinW = min(heartMinW, heartMaxW)
    }
    func clampHeartWatts(_ w: Double) -> Double { min(Double(heartMaxW), max(Double(heartMinW), w)) }

    func plan() -> [Segment] {
        var s: [Segment] = []
        func add(_ name: String, _ min: Double, _ w: Int) {
            if min > 0 { s.append(Segment(name: name, seconds: (min * 60).rounded(), watts: w)) }
        }
        let n = min(max(reps, 1), 50)
        add("Einfahren", warmMin, warmW)
        for i in 1...n {
            add("Belastung \(i) von \(n)", workMin, workW)
            if i < n { add("Pause", restMin, restW) }
        }
        add("Ausfahren", coolMin, coolW)
        return s
    }
}

struct Segment: Equatable { let name: String; let seconds: Double; let watts: Int }

struct Sample {
    let time: Date
    let power: Int?
    let cadence: Double?
    let heart: Int?
    let speed: Double?
    let distance: Double
    let target: Int
    let heartTarget: Int?
    let second: Int
}

// MARK: - Pulsregelung

/// PI-Regler in Geschwindigkeitsform, stellt alle 10 Sekunden die Watt nach.
struct HeartController {
    enum Alarm { case none, noPulse, maxPulse }

    private(set) var watts: Double
    private(set) var alarm = Alarm.none
    private var last: Date
    private var previous: Double?
    private var sum = 0.0, count = 0.0
    private var lostSince: Date?

    init(watts: Double, now: Date) { self.watts = watts; last = now }

    mutating func step(heart: Int?, settings s: Settings, mayRaise: Bool, now: Date) {
        watts = s.clampHeartWatts(watts)
        guard let h = heart, h >= 40 else {
            let since = lostSince ?? now
            lostSince = since
            restart(now)
            if now.timeIntervalSince(since) > 10 { alarm = .noPulse; watts = s.clampHeartWatts(0) }
            return
        }
        lostSince = nil
        if h >= s.maxHeart {
            restart(now)
            alarm = .maxPulse
            watts = s.clampHeartWatts(0)
            return
        }
        sum += Double(h)
        count += 1
        guard now.timeIntervalSince(last) >= 10 else { return }
        let mean = sum / count
        let error = Double(s.heartTarget) - mean
        var d = previous.map { -2 * (mean - $0) } ?? 0
        if abs(error) > 1 { d += 0.33 * error }
        d = max(error < -10 ? -20 : -10, min(5, d))
        if d > 0 && !mayRaise { d = 0 }
        watts = s.clampHeartWatts(watts + d)
        restart(now)
        previous = mean
        alarm = .none
    }
    private mutating func restart(_ now: Date) { last = now; previous = nil; sum = 0; count = 0 }
}

// MARK: - Auswertung

enum Zones {
    static let names = ["Erholung", "Grundlage", "Tempo", "Schwelle", "Maximal"]
    static let floors = [0.0, 0.6, 0.7, 0.8, 0.9]

    static func lower(_ i: Int, _ maxHeart: Int) -> Int { Int((floors[i] * Double(maxHeart) - 1e-9).rounded(.up)) }
    static func index(_ heart: Int, _ maxHeart: Int) -> Int {
        floors.indices.last { heart >= lower($0, maxHeart) } ?? 0
    }
    static func range(_ i: Int, _ maxHeart: Int) -> String {
        if i == 4 { return "ab \(lower(4, maxHeart))" }
        let hi = lower(i + 1, maxHeart) - 1
        return i == 0 ? "bis \(hi)" : "\(lower(i, maxHeart))–\(hi)"
    }
}

struct Report {
    var averagePower: Double?
    var normalized: Double?      // ab 10 Minuten
    var maxPower: Int?
    var averageHeart: Double?
    var maxHeart: Int?
    var drift: Double?           // in %, ab 25 Minuten ohne Intervalle
    var zones = [0, 0, 0, 0, 0]  // Sekunden

    init(_ samples: [Sample], maxHeart limit: Int, usedPlan: Bool) {
        func mean(_ v: [Double]) -> Double? { v.isEmpty ? nil : v.reduce(0, +) / Double(v.count) }
        let p = samples.compactMap { $0.power }.map(Double.init)
        let h = samples.compactMap { $0.heart }.filter { $0 > 0 }
        averagePower = mean(p)
        maxPower = samples.compactMap { $0.power }.max()
        averageHeart = mean(h.map(Double.init))
        maxHeart = h.max()
        for x in h { zones[Zones.index(x, limit)] += 1 }
        if p.count >= 600 {
            var sum = 0.0, total = 0.0, n = 0.0
            for i in p.indices {
                sum += p[i]
                if i >= 30 { sum -= p[i - 30] }
                if i >= 29 { total += pow(sum / 30, 4); n += 1 }
            }
            normalized = pow(total / n, 0.25)
        }
        let steady: [(Double, Double)] = samples.compactMap { s in
            guard s.second >= 300, let w = s.power, w > 0, let b = s.heart, b > 0 else { return nil }
            return (Double(w), Double(b))
        }
        if !usedPlan && steady.count >= 1200 {
            func factor(_ part: ArraySlice<(Double, Double)>) -> Double {
                part.reduce(0) { $0 + $1.0 } / part.reduce(0) { $0 + $1.1 }
            }
            let k = steady.count / 2
            drift = (1 - factor(steady[k...]) / factor(steady[..<k])) * 100
        }
    }
}

// MARK: - Fahrt

final class RideEngine {
    var settings = Settings()
    var minW = 0, maxW = 800

    private(set) var running = false
    private(set) var elapsed = 0.0
    private(set) var distance = 0.0
    private(set) var samples: [Sample] = []
    private(set) var segments: [Segment] = []
    private(set) var segIndex = 0
    private(set) var segTime = 0.0
    private(set) var offset = 0
    private(set) var relief = false
    private(set) var finished = false
    private(set) var usedPlan = false
    private(set) var regulator: HeartController?

    private(set) var power: Int?
    private(set) var cadence: Double?
    private(set) var heart: Int?
    private(set) var speed: Double?
    private var seenPower = Date.distantPast, seenCadence = Date.distantPast, seenHeart = Date.distantPast
    private var recent: [(Date, Int)] = []
    private var lastTick = Date.distantPast
    private var lowSince: Date?
    private var lastSecond = -1

    var inPlan: Bool { settings.mode == .interval && !segments.isEmpty }
    var segment: Segment? { inPlan ? segments[segIndex] : nil }
    var nextSegment: Segment? { inPlan && segIndex + 1 < segments.count ? segments[segIndex + 1] : nil }

    func clamp(_ w: Int) -> Int { min(max(w, minW), maxW) }

    var target: Int {
        if settings.mode == .heart {
            return clamp(Int((regulator?.watts ?? settings.clampHeartWatts(0)).rounded()))
        }
        if let s = segment { return clamp(s.watts + offset) }
        if settings.mode == .interval, let first = settings.plan().first { return clamp(first.watts) }
        return clamp(settings.watts)
    }
    var load: Load {
        guard running else { return .free }
        return .erg(relief ? max(minW, target / 2) : target)
    }
    var smoothPower: Int? {
        guard power != nil, !recent.isEmpty else { return nil }
        return Int((Double(recent.reduce(0) { $0 + $1.1 }) / Double(recent.count)).rounded())
    }

    func setPower(_ v: Int, _ now: Date) {
        power = v; seenPower = now
        recent.append((now, v))
        recent.removeAll { now.timeIntervalSince($0.0) > 3 }
    }
    func setCadence(_ v: Double, _ now: Date) { cadence = v; seenCadence = now }
    func setHeart(_ v: Int, _ now: Date) { heart = v; seenHeart = now }
    func setSpeed(_ v: Double) { speed = v }
    func clearTrainerValues() { power = nil; cadence = nil; speed = nil; recent = [] }

    /// Wechselt den Modus, auch während der Fahrt und ohne Sprung in der Leistung.
    func setMode(_ m: Mode, _ now: Date) {
        guard m != settings.mode, !inPlan else { return }
        if m == .interval && elapsed > 0 { return }
        let current = target
        if settings.mode == .heart && m == .manual && elapsed > 0 { settings.watts = current }
        regulator = nil
        settings.mode = m
        if m == .heart && elapsed > 0 {
            regulator = HeartController(watts: settings.clampHeartWatts(Double(current)), now: now)
        }
    }

    func change(by d: Int) {
        if settings.mode == .heart {
            settings.heartTarget += (d > 0 ? 1 : -1) * (abs(d) > 5 ? 5 : 1)
            settings.tidy()
            return
        }
        if settings.mode == .interval {
            if inPlan { offset += d }
        } else {
            settings.watts = clamp(settings.watts + d)
        }
    }

    @discardableResult
    func start(_ now: Date) -> Bool {
        if running { return true }
        if settings.mode == .interval && segments.isEmpty {
            segments = settings.plan(); segIndex = 0; segTime = 0; offset = 0
            if segments.isEmpty { return false }
            usedPlan = true
        }
        if settings.mode == .heart {
            let w = regulator?.watts ?? 0
            regulator = HeartController(watts: settings.clampHeartWatts(w), now: now)
        }
        finished = false; running = true; relief = false; lowSince = nil; lastTick = now
        return true
    }
    func pause() { running = false; relief = false; lowSince = nil }

    func skipSegment() { if inPlan { advance(carry: 0) } }

    private func advance(carry: Double) {
        segTime = carry
        if segIndex + 1 < segments.count {
            segIndex += 1
        } else {
            pause()
            segments = []; segIndex = 0; segTime = 0; offset = 0
            settings.mode = .manual
            finished = true
        }
    }

    func reset() {
        pause()
        elapsed = 0; distance = 0; samples = []; segments = []; segIndex = 0
        segTime = 0; offset = 0; lastSecond = -1; finished = false
        usedPlan = false; regulator = nil
    }

    /// Läuft per Timer und bei jedem Messwert, dadurch auch bei gesperrtem Bildschirm.
    func tick(_ now: Date) {
        if now.timeIntervalSince(seenPower) > 5 { power = nil }
        if now.timeIntervalSince(seenCadence) > 5 { cadence = nil }
        if now.timeIntervalSince(seenHeart) > 5 { heart = nil }
        guard running else { return }
        let dt = max(0, now.timeIntervalSince(lastTick))
        lastTick = now
        elapsed += dt
        distance += (speed ?? 0) / 3.6 * dt

        if inPlan {
            segTime += dt
            while inPlan && segTime >= segments[segIndex].seconds {
                advance(carry: segTime - segments[segIndex].seconds)
            }
            if !running { return }
        }
        if settings.guardCadence, let c = cadence {
            if relief {
                if c >= 60 { relief = false; lowSince = nil }
            } else if c < 45 {
                if let since = lowSince {
                    if now.timeIntervalSince(since) > 2.5 { relief = true; lowSince = nil }
                } else { lowSince = now }
            } else { lowSince = nil }
        } else {
            relief = false; lowSince = nil
        }
        if settings.mode == .heart {
            let pedalling = power.map { Double($0) >= 0.7 * Double(target) } ?? true
            regulator?.step(heart: heart, settings: settings, mayRaise: pedalling && !relief, now: now)
        }
        let second = Int(elapsed)
        if second > lastSecond {
            lastSecond = second
            samples.append(Sample(time: now, power: power, cadence: cadence, heart: heart,
                                  speed: speed, distance: distance, target: target,
                                  heartTarget: settings.mode == .heart ? settings.heartTarget : nil, second: second))
        }
    }

    var averagePower: Int? {
        let p = samples.compactMap { $0.power }
        return p.isEmpty ? nil : p.reduce(0, +) / p.count
    }
    var maxPower: Int? { samples.compactMap { $0.power }.max() }
    var kilojoules: Int { samples.compactMap { $0.power }.reduce(0, +) / 1000 }
}

// MARK: - Export

func makeTCX(_ samples: [Sample], elapsed: Double, distance: Double, kilojoules: Int) -> String {
    guard let first = samples.first else { return "" }
    let iso = ISO8601DateFormatter()
    func num(_ v: Double, _ digits: Int) -> String {
        String(format: "%.\(digits)f", locale: Locale(identifier: "en_US_POSIX"), v)
    }
    var x = """
    <?xml version="1.0" encoding="UTF-8"?>
    <TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities><Activity Sport="Biking"><Id>\(iso.string(from: first.time))</Id><Lap StartTime="\(iso.string(from: first.time))"><TotalTimeSeconds>\(Int(elapsed))</TotalTimeSeconds><DistanceMeters>\(num(distance, 1))</DistanceMeters><Calories>\(min(kilojoules, 65535))</Calories><Intensity>Active</Intensity><TriggerMethod>Manual</TriggerMethod><Track>

    """
    for s in samples {
        x += "<Trackpoint><Time>\(iso.string(from: s.time))</Time><DistanceMeters>\(num(s.distance, 1))</DistanceMeters>"
        if let h = s.heart, h > 0 { x += "<HeartRateBpm><Value>\(min(h, 254))</Value></HeartRateBpm>" }
        if let c = s.cadence { x += "<Cadence>\(min(254, Int(c.rounded())))</Cadence>" }
        x += "<Extensions><TPX xmlns=\"http://www.garmin.com/xmlschemas/ActivityExtension/v2\">"
        if let v = s.speed { x += "<Speed>\(num(v / 3.6, 2))</Speed>" }
        if let p = s.power { x += "<Watts>\(max(0, p))</Watts>" }
        x += "</TPX></Extensions></Trackpoint>\n"
    }
    return x + "</Track></Lap></Activity></Activities></TrainingCenterDatabase>\n"
}

func timeText(_ seconds: Double) -> String {
    let s = max(0, Int(seconds))
    let mm = (s % 3600) / 60, ss = s % 60
    return s >= 3600 ? String(format: "%d:%02d:%02d", s / 3600, mm, ss) : String(format: "%d:%02d", mm, ss)
}
