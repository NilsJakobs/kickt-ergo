# Kickr Ergo

iOS-App (ab iOS 16), die einen Wahoo Kickr im ERG-Modus steuert.

- `KickrErgo/Core.swift`: Messwerte, Befehle, Intervallplan, TCX-Export
- `KickrErgo/Bluetooth.swift`: Verbindung über FTMS, sonst Wahoo-Protokoll
- `KickrErgo/AppModel.swift`, `Views.swift`: Ablauf und Oberfläche
- `Pruefung/main.swift`: Test des Rechenkerns, läuft vor jedem Build

## Bauen ohne Xcode

1. Jeder Push, der `ios/` ändert, startet unter „Actions“ den Build.
2. Im fertigen Lauf unter „Artifacts“ `KickrErgo` laden und entpacken, darin liegt `KickrErgo.ipa`.
3. Die IPA mit SideStore oder Sideloadly und einer Apple-ID installieren.
4. Auf dem iPhone unter Einstellungen > Allgemein > VPN & Geräteverwaltung der Apple-ID vertrauen und unter Datenschutz & Sicherheit den Entwicklermodus einschalten.

Mit kostenloser Apple-ID läuft die App nach 7 Tagen ab. SideStore verlängert sie auf dem iPhone.

## Bauen mit Xcode

`KickrErgo.xcodeproj` öffnen, unter „Signing & Capabilities“ das eigene Team wählen, iPhone anschließen, starten.
