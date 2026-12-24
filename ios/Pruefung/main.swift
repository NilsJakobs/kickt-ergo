import Foundation
// Prüft den Rechenkern vor jedem Build.
func check(_ ok: Bool, _ what: String) { if !ok { print("FEHLER: \(what)"); exit(1) } }

check(Load.erg(300).command(.ftms) == [0x05, 0x2C, 0x01], "ERG FTMS")
check(Load.erg(300).command(.wahoo) == [0x42, 0x2C, 0x01], "ERG Wahoo")
check(parseReply(Data([0x80, 0x05, 0x01]), .ftms) == Reply(op: 5, ok: true, code: 1), "Quittung FTMS")
check(parseReply(Data([0x01, 0x42]), .wahoo) == Reply(op: 0x42, ok: true, code: 1), "Quittung Wahoo")
let b = parseIndoorBike(Data([0x44, 0, 0xB8, 0x0B, 180, 0, 200, 0]))
check(b.speed == 30 && b.cadence == 90 && b.power == 200, "Indoor Bike Data")
var pp = PowerParser()
let t0 = Date(timeIntervalSince1970: 1_800_000_000)
_ = pp.parse(Data([0x20, 0, 200, 0, 1, 0, 0, 0]), now: t0)
let p2 = pp.parse(Data([0x20, 0, 200, 0, 2, 0, 0, 4]), now: t0 + 1)
check(p2.cadence == 60 && p2.power == 200, "Trittfrequenz")

// Zwift Ride: 0x23, Feld 1 = Tastenfeld (Bit 0 = gedrückt), Feld 3 = Hebel
func keys(_ pressed: UInt32, paddle: (UInt8, Int)? = nil) -> Data {
    var d: [UInt8] = [0x23, 0x08]
    var v = UInt64(~pressed)
    repeat { let x = UInt8(v & 0x7F); v >>= 7; d.append(v > 0 ? x | 0x80 : x) } while v > 0
    if let p = paddle {
        let z = p.1 < 0 ? -p.1 * 2 - 1 : p.1 * 2
        var inner: [UInt8] = [0x08, p.0, 0x10]
        if z > 127 { inner += [UInt8(z & 0x7F) | 0x80, UInt8(z >> 7)] } else { inner.append(UInt8(z)) }
        d += [0x1A, UInt8(inner.count)] + inner
    }
    return Data(d)
}
var rb = RideButtonParser()
check(rb.parse(keys(0)) == [], "Ride Ruhe")
check(rb.parse(keys(0x2000)) == [.plus5], "Ride rechts")
check(rb.parse(keys(0x2000, paddle: (1, 100))) == [], "Ride gehalten")
check(rb.parse(keys(0)) == [], "Ride losgelassen")
check(rb.parse(keys(0, paddle: (0, -100))) == [.minus5], "Ride Hebel links")
check(rb.parse(keys(0x2)) == [.plus25], "Ride hoch")
check(rb.parse(keys(0x8)) == [.minus25], "Ride runter")
check(rb.parse(keys(0x10)) == [.toggle], "Ride A")
check(rb.parse(Data([0x15])) == [] && rb.parse(Data([0x23, 0x08])) == [], "Ride andere Daten")

let e = RideEngine()
var now = t0
func go(_ s: Int, cadence: Double) {
    for _ in 0..<(s * 2) { now += 0.5; e.setPower(200, now); e.setCadence(cadence, now); e.tick(now) }
}
e.settings.watts = 200
check(e.load == .free, "vor Start frei")
e.start(now); go(5, cadence: 90)
check(e.load == .erg(200), "ERG aktiv")
go(4, cadence: 30); check(e.load == .erg(100), "Entlastung")
go(1, cadence: 80); check(e.load == .erg(200), "Entlastung vorbei")
e.pause(); check(e.load == .free, "Pause frei")
check(e.samples.count >= 10 && e.averagePower == 200, "Aufzeichnung")
check(makeTCX(e.samples, elapsed: e.elapsed, distance: 0, kilojoules: 1).contains("<Watts>200</Watts>"), "TCX")

e.reset()
e.settings = Settings()
e.settings.mode = .interval
e.settings.warmMin = 0.5; e.settings.workMin = 0.5; e.settings.restMin = 0.5; e.settings.coolMin = 0.5
e.settings.reps = 2
check(e.settings.plan().count == 5, "Plan")
e.start(now); go(31, cadence: 90)
check(e.target == 220, "Belastung"); e.change(by: 5); check(e.target == 225, "Verschiebung")
go(30, cadence: 90); check(e.target == 125, "Pause mit Verschiebung")
go(95, cadence: 90); check(e.finished && !e.running && e.load == .free, "Planende")
// Pulsregelung an einem simulierten Körper: Totzeit, träger Puls, langsame Drift
for (gain, tau, dead) in [(0.3, 60.0, 20), (0.45, 30.0, 5), (0.45, 100.0, 20), (0.65, 60.0, 20)] {
    let r = RideEngine()
    r.settings.heartMaxW = 250
    r.setMode(.heart, now)
    r.start(now)
    check(r.load == .erg(80), "Puls Startleistung")
    var pulse = 95.0, line = [Double](repeating: 80, count: dead), top = 0.0
    for t in 0..<3600 {
        now += 1
        line.append(Double(r.target))
        pulse += (70 + gain * line.removeFirst() + 10 * Double(t) / 3600 - pulse) / tau
        r.setPower(r.target, now); r.setCadence(90, now); r.setHeart(Int(pulse.rounded()), now); r.tick(now)
        top = max(top, pulse)
        if t > 900 { check(abs(pulse - 140) < 5, "Puls bleibt am Ziel") }
    }
    check(top < 144, "Puls schießt nicht über")
    let rep = Report(r.samples, maxHeart: 190, usedPlan: false)
    check((rep.drift ?? 0) > 1, "Pulsdrift")
    check(rep.zones.reduce(0, +) == r.samples.count && rep.zones[2] > 3000, "Zonen")
    let before = r.target
    r.setMode(.manual, now); check(r.target == before && r.running, "Wechsel ohne Sprung")
    r.setMode(.heart, now); check(r.target == before, "Wechsel zurück ohne Sprung")
    for _ in 0..<20 { now += 1; r.setPower(100, now); r.setCadence(90, now); r.tick(now) }
    check(r.target == 80 && r.regulator?.alarm == .noPulse, "Gurt verloren")
    r.setHeart(195, now); r.tick(now)
    check(r.regulator?.alarm == .maxPulse && r.target == 80, "Maximalpuls")
}
check(Zones.index(113, 190) == 0 && Zones.index(114, 190) == 1 && Zones.index(171, 190) == 4, "Zonengrenzen")
let old = try! JSONDecoder().decode(Settings.self, from: Data(#"{"watts":175,"mode":"interval","reps":6}"#.utf8))
check(old.watts == 175 && old.reps == 6 && old.maxHeart == 190, "Alte Einstellungen")
let flat = (0..<1200).map { Sample(time: now, power: 200, cadence: 90, heart: 140, speed: nil, distance: 0, target: 200, heartTarget: nil, second: $0) }
check(abs((Report(flat, maxHeart: 190, usedPlan: false).normalized ?? 0) - 200) < 0.01, "Normalized Power")

print("Rechenkern in Ordnung")
