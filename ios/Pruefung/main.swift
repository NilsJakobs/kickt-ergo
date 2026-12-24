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
print("Rechenkern in Ordnung")
