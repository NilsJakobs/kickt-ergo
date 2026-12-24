import CoreBluetooth
import Foundation

private enum ID {
    static let ftms = CBUUID(string: "1826")
    static let power = CBUUID(string: "1818")
    static let heart = CBUUID(string: "180D")
    static let wahoo = CBUUID(string: "A026EE0B-0A7D-4AB3-97FA-F1500F9FEB8B")
    static let ftmsControl = CBUUID(string: "2AD9")
    static let bikeData = CBUUID(string: "2AD2")
    static let powerRange = CBUUID(string: "2AD8")
    static let powerData = CBUUID(string: "2A63")
    static let heartData = CBUUID(string: "2A37")
    static let zwiftRide = CBUUID(string: "FC82")
    static let zwiftOld = CBUUID(string: "00000001-19CA-4651-86E5-FA29DCDD09D1")
    static let zwiftEvents = CBUUID(string: "00000002-19CA-4651-86E5-FA29DCDD09D1")
    static let zwiftWrite = CBUUID(string: "00000003-19CA-4651-86E5-FA29DCDD09D1")
    static let zwiftReply = CBUUID(string: "00000004-19CA-4651-86E5-FA29DCDD09D1")
    static let wahooControl = CBUUID(string: "A026E005-0A7D-4AB3-97FA-F1500F9FEB8B")
}

enum DeviceKind { case trainer, heart, buttons }

struct FoundDevice: Identifiable {
    let id: UUID
    let name: String
    let kind: DeviceKind
    let peripheral: CBPeripheral
}

/// Verbindung zu Trainer und Pulsgurt. Alle Rückmeldungen kommen auf dem Main-Thread.
final class Bluetooth: NSObject, CBCentralManagerDelegate, CBPeripheralDelegate {
    var onStatus: ((String, Bool) -> Void)?
    var onReady: ((String) -> Void)?
    var onLost: ((_ byUser: Bool) -> Void)?
    var onBike: ((BikeData) -> Void)?
    var onPower: ((Data) -> Void)?
    var onHeart: ((Int) -> Void)?
    var onHeartName: ((String?) -> Void)?
    var onButtons: ((Data) -> Void)?
    var onButtonsName: ((String?) -> Void)?
    var onRange: ((Int, Int) -> Void)?
    var onFound: (([FoundDevice]) -> Void)?

    private var central: CBCentralManager!
    private var found: [FoundDevice] = []
    private var wantsScan = false

    private var trainer: CBPeripheral?
    private var strap: CBPeripheral?
    private var handlebar: CBPeripheral?
    private var openServices = 0
    private var chars: [CBUUID: CBCharacteristic] = [:]

    private var proto = TrainerProtocol.ftms
    private var control: CBCharacteristic?
    private var ready = false
    private var setup: [[UInt8]] = []
    private var inflight: (bytes: [UInt8], load: Load?)?
    private var timeout: DispatchWorkItem?
    private var fails = 0
    private var desired: Load?
    private var applied: Load?
    private var rejected: Load?

    override init() {
        super.init()
        central = CBCentralManager(delegate: self, queue: nil)
    }

    // MARK: Suchen und Verbinden

    func startScan() {
        found = []
        onFound?(found)
        wantsScan = true
        guard central.state == .poweredOn else { return }
        for p in central.retrieveConnectedPeripherals(withServices: [ID.ftms, ID.power]) { add(p, p.name, .trainer) }
        for p in central.retrieveConnectedPeripherals(withServices: [ID.heart]) { add(p, p.name, .heart) }
        central.scanForPeripherals(withServices: nil)
    }
    func stopScan() {
        wantsScan = false
        if central.state == .poweredOn { central.stopScan() }
    }
    private func add(_ p: CBPeripheral, _ name: String?, _ kind: DeviceKind) {
        guard !found.contains(where: { $0.id == p.identifier }) else { return }
        found.append(FoundDevice(id: p.identifier, name: name ?? "Unbekanntes Gerät", kind: kind, peripheral: p))
        onFound?(found)
    }

    func connect(_ d: FoundDevice) {
        switch d.kind {
        case .buttons:
            if let old = handlebar, old.identifier != d.id { central.cancelPeripheralConnection(old) }
            handlebar = d.peripheral
            UserDefaults.standard.set(d.id.uuidString, forKey: "handlebar")
        case .heart:
            if let old = strap, old.identifier != d.id { central.cancelPeripheralConnection(old) }
            strap = d.peripheral
            UserDefaults.standard.set(d.id.uuidString, forKey: "strap")
        case .trainer:
            if let old = trainer, old.identifier != d.id { central.cancelPeripheralConnection(old) }
            trainer = d.peripheral
            UserDefaults.standard.set(d.id.uuidString, forKey: "trainer")
            onStatus?("Verbinde mit \(d.name) …", false)
        }
        d.peripheral.delegate = self
        central.connect(d.peripheral)
    }
    func disconnectTrainer() {
        UserDefaults.standard.removeObject(forKey: "trainer")
        guard let p = trainer else { return }
        trainer = nil
        resetLink()
        central.cancelPeripheralConnection(p)
        onLost?(true)
    }
    func disconnectStrap() {
        UserDefaults.standard.removeObject(forKey: "strap")
        guard let p = strap else { return }
        strap = nil
        central.cancelPeripheralConnection(p)
        onHeartName?(nil)
    }
    func disconnectButtons() {
        UserDefaults.standard.removeObject(forKey: "handlebar")
        guard let p = handlebar else { return }
        handlebar = nil
        central.cancelPeripheralConnection(p)
        onButtonsName?(nil)
    }
    private func restore(_ key: String) -> CBPeripheral? {
        guard let s = UserDefaults.standard.string(forKey: key), let id = UUID(uuidString: s) else { return nil }
        return central.retrievePeripherals(withIdentifiers: [id]).first
    }

    func centralManagerDidUpdateState(_ c: CBCentralManager) {
        switch c.state {
        case .poweredOn:
            if trainer == nil { trainer = restore("trainer") }
            if strap == nil { strap = restore("strap") }
            if handlebar == nil { handlebar = restore("handlebar") }
            if let p = trainer {
                p.delegate = self
                c.connect(p)
                onStatus?("Suche \(p.name ?? "Kickr") … Kurz antreten, damit er aufwacht.", false)
            } else {
                onStatus?("Noch nicht verbunden. Kickr einstecken und kurz antreten.", false)
            }
            if let p = strap { p.delegate = self; c.connect(p) }
            if let p = handlebar { p.delegate = self; c.connect(p) }
            if wantsScan { startScan() }
        case .poweredOff:
            dropped()
            onHeartName?(nil)
            onButtonsName?(nil)
            onStatus?("Bluetooth ist ausgeschaltet.", true)
        case .unauthorized:
            onStatus?("Bluetooth ist für die App gesperrt. Bitte in den iPhone-Einstellungen erlauben.", true)
        case .unsupported:
            onStatus?("Dieses Gerät unterstützt kein Bluetooth LE.", true)
        default: break
        }
    }
    private func dropped() {
        let was = ready
        resetLink()
        if was { onLost?(false) }
    }

    func centralManager(_ c: CBCentralManager, didDiscover p: CBPeripheral,
                        advertisementData ad: [String: Any], rssi: NSNumber) {
        let services = ad[CBAdvertisementDataServiceUUIDsKey] as? [CBUUID] ?? []
        let name = ad[CBAdvertisementDataLocalNameKey] as? String ?? p.name
        let upper = (name ?? "").uppercased()
        // Nur die linke Seite (Kennung 8) verbinden, sie meldet auch die rechten Tasten.
        if let m = ad[CBAdvertisementDataManufacturerDataKey] as? Data, m.count >= 3, m[m.startIndex] == 0x4A, m[m.startIndex + 1] == 0x09 {
            if m[m.startIndex + 2] == 0x08 { add(p, name, .buttons) }
            return
        }
        if services.contains(ID.ftms) || services.contains(ID.power) || upper.hasPrefix("KICKR") {
            if !upper.contains("HEADWIND") { add(p, name, .trainer) }
        } else if services.contains(ID.heart) {
            add(p, name, .heart)
        }
    }

    func centralManager(_ c: CBCentralManager, didConnect p: CBPeripheral) {
        if p === trainer {
            resetLink()
            p.discoverServices([ID.ftms, ID.power, ID.wahoo])
        } else if p === strap {
            p.discoverServices([ID.heart])
        } else if p === handlebar {
            p.discoverServices([ID.zwiftRide, ID.zwiftOld])
        }
    }
    func centralManager(_ c: CBCentralManager, didFailToConnect p: CBPeripheral, error: Error?) {
        if p === trainer { onStatus?("Verbindung fehlgeschlagen, neuer Versuch …", true) }
        if p === trainer || p === strap || p === handlebar { c.connect(p) }
    }
    func centralManager(_ c: CBCentralManager, didDisconnectPeripheral p: CBPeripheral, error: Error?) {
        if p === trainer {
            dropped()
            onStatus?("Verbindung verloren, ich verbinde neu …", true)
            c.connect(p)   // wartet, bis der Kickr wieder da ist
        } else if p === strap {
            onHeartName?(nil)
            c.connect(p)
        } else if p === handlebar {
            onButtonsName?(nil)
            c.connect(p)
        }
    }

    // MARK: Dienste

    func peripheral(_ p: CBPeripheral, didDiscoverServices error: Error?) {
        let list = p.services ?? []
        if p === trainer {
            openServices = list.count
            if list.isEmpty { onStatus?("Das Gerät bietet keine Trainersteuerung an.", true) }
        }
        if p === handlebar && list.isEmpty {
            disconnectButtons()
            onStatus?("Der Zwift Ride gibt seine Tasten nicht frei. Ab Firmware 1.3 musst du ihn einmal am Tag in der Zwift-App entsperren und Zwift danach schließen.", true)
        }
        for s in list { p.discoverCharacteristics(nil, for: s) }
    }
    func peripheral(_ p: CBPeripheral, didDiscoverCharacteristicsFor s: CBService, error: Error?) {
        let list = s.characteristics ?? []
        if p === strap {
            if let c = list.first(where: { $0.uuid == ID.heartData }) {
                p.setNotifyValue(true, for: c)
                onHeartName?(p.name ?? "Pulsgurt")
            }
            return
        }
        if p === handlebar {
            for c in list where c.uuid == ID.zwiftEvents || c.uuid == ID.zwiftReply { p.setNotifyValue(true, for: c) }
            return
        }
        guard p === trainer else { return }
        for c in list { chars[c.uuid] = c }
        openServices -= 1
        guard openServices == 0 else { return }
        if let c = chars[ID.powerRange] { p.readValue(for: c) }
        if let c = chars[ID.bikeData] { p.setNotifyValue(true, for: c) }
        if let c = chars[ID.powerData] { p.setNotifyValue(true, for: c) }
        if let c = chars[ID.ftmsControl] { use(c, .ftms) }
        else if let c = chars[ID.wahooControl] { use(c, .wahoo) }
        else { onStatus?("Das Gerät bietet keine Trainersteuerung an.", true) }
    }
    private func use(_ c: CBCharacteristic, _ kind: TrainerProtocol) {
        proto = kind
        control = c
        fails = 0
        setup = kind == .ftms ? [[0x00], [0x07]] : [[0x20, 0xEE, 0xFC]]
        if c.isNotifying { pump() } else { trainer?.setNotifyValue(true, for: c) }
    }
    func peripheral(_ p: CBPeripheral, didUpdateNotificationStateFor c: CBCharacteristic, error: Error?) {
        if p === handlebar, c.uuid == ID.zwiftEvents, error == nil,
           let w = c.service?.characteristics?.first(where: { $0.uuid == ID.zwiftWrite }) {
            p.writeValue(Data("RideOn".utf8), for: w,
                         type: w.properties.contains(.writeWithoutResponse) ? .withoutResponse : .withResponse)
            onButtonsName?(p.name ?? "Zwift Ride")
            return
        }
        guard p === trainer, c.uuid == control?.uuid else { return }
        if let e = error { onStatus?("Steuerung nicht möglich: \(e.localizedDescription)", true) } else { pump() }
    }

    func peripheral(_ p: CBPeripheral, didUpdateValueFor c: CBCharacteristic, error: Error?) {
        guard error == nil, let d = c.value else { return }
        switch c.uuid {
        case ID.heartData: if let h = parseHeartRate(d) { onHeart?(h) }
        case ID.zwiftEvents, ID.zwiftReply: onButtons?(d)
        case ID.bikeData: onBike?(parseIndoorBike(d))
        case ID.powerData: onPower?(d)
        case ID.powerRange:
            var r = ByteReader(d)
            if let lo = r.s16(), let hi = r.s16(), hi > lo, hi >= 100 { onRange?(max(0, lo), hi) }
        case ID.ftmsControl, ID.wahooControl:
            guard c.uuid == control?.uuid, let r = parseReply(d, proto),
                  let i = inflight, i.bytes[0] == r.op else { return }
            done(ok: r.ok, code: r.code, text: "Code \(r.code)")
        default: break
        }
    }
    func peripheral(_ p: CBPeripheral, didWriteValueFor c: CBCharacteristic, error: Error?) {
        if let e = error, p === trainer, inflight != nil { done(ok: false, code: 0, text: e.localizedDescription) }
    }

    // MARK: Befehle, immer nur einer zugleich und nur der neueste Zielwert

    func set(_ load: Load) {
        desired = load
        if rejected != load { rejected = nil }
        pump()
    }

    private func pump() {
        guard inflight == nil, let c = control, c.isNotifying, let p = trainer, p.state == .connected else { return }
        if let first = setup.first {
            send(first, nil, p, c)
        } else if !ready {
            ready = true
            onReady?("Verbunden mit \(p.name ?? "Trainer") (\(proto.rawValue)).")
            pump()
        } else if let d = desired, d != applied, d != rejected {
            send(d.command(proto), d, p, c)
        }
    }
    private func send(_ bytes: [UInt8], _ load: Load?, _ p: CBPeripheral, _ c: CBCharacteristic) {
        inflight = (bytes, load)
        let w = DispatchWorkItem { [weak self] in self?.done(ok: false, code: 0, text: "keine Antwort") }
        timeout = w
        DispatchQueue.main.asyncAfter(deadline: .now() + 3, execute: w)
        p.writeValue(Data(bytes), for: c, type: c.properties.contains(.write) ? .withResponse : .withoutResponse)
    }
    private func done(ok: Bool, code: UInt8, text: String) {
        guard let i = inflight else { return }
        timeout?.cancel()
        timeout = nil
        inflight = nil
        if ok {
            fails = 0
            if let l = i.load { applied = l } else if !setup.isEmpty { setup.removeFirst() }
            pump()
            return
        }
        if i.load == nil && i.bytes == [0x07] {   // „Start“ kennen nicht alle Trainer
            setup.removeFirst()
            pump()
            return
        }
        fails += 1
        if fails > 3 {
            fails = 0
            if let l = i.load {
                rejected = l
                onStatus?("Widerstand konnte nicht gesetzt werden (\(text)). Andere Apps schließen und neu verbinden.", true)
            } else if !ready, proto == .ftms, let c = chars[ID.wahooControl] {
                use(c, .wahoo)
            } else {
                setup = []
                control = nil
                onStatus?("Der Kickr gibt die Steuerung nicht frei (\(text)). Ist er noch mit einer anderen App verbunden?", true)
            }
            return
        }
        if proto == .ftms && code == 5 && i.load != nil { setup = [[0x00]] }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in self?.pump() }
    }
    private func resetLink() {
        timeout?.cancel()
        timeout = nil
        inflight = nil
        control = nil
        ready = false
        setup = []
        chars = [:]
        openServices = 0
        applied = nil
        rejected = nil
        fails = 0
    }
}
