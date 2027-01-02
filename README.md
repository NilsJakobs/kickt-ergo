# Kickr Ergometer

Web-App, die einen Wahoo Kickr per Bluetooth im ERG-Modus steuert.

Adresse: https://nilsjakobs.github.io/kickt-ergo/

- iPhone: in der App „Bluefy“ öffnen
- Android, Windows, Mac: in Chrome oder Edge öffnen

Tasten am Zwift Ride: rechts schalten +5 W, links −5 W, Steuerkreuz hoch/runter ±25 W, A startet und pausiert.
Beim Training nach Puls ändern sie den Ziel-Puls. Dafür ist ein Bluetooth-Pulsgurt nötig.
Ab Firmware 1.3 muss der Zwift Ride einmal am Tag in der Zwift-App entsperrt werden.

Trainings lassen sich benennen und speichern. Der FTP-Test ist ein Stufentest, die FTP ergibt sich aus 75 % der besten Minute. Beim Training nach Puls steigt der Ziel-Puls in der eingestellten Einfahrzeit langsam an.

Eigene Trainings entstehen im Editor aus Abschnitten, Rampen und Wiederholungen, mit Vorgabe in Watt oder als Puls.

Ziffern: B612 (Copyright 2012 The B612 Project Authors, SIL Open Font License 1.1), als Zeichenauswahl in `index.html` eingebettet. Kalorien: Arbeit in kJ / 4,184 / 0,21.

Die Felder und Diagramme der Live-Ansicht lassen sich unter „Anzeige anpassen“ selbst zusammenstellen.

Hältst du beim Fahren an, pausiert die Fahrt nach gut 4 Sekunden ohne Trittfrequenz und läuft beim Lostreten weiter. Abschaltbar in den Einstellungen.

Nach Intervallen, eigenen Trainings und dem FTP-Test zeigt die Auswertung jeden Abschnitt mit Watt, Puls und Trittfrequenz.

Im Tab „Fahrten“ stehen Stunden und Belastung (TSS) der letzten 12 Wochen und die Watt pro Herzschlag der ruhigen Fahrten: ohne Intervalle, ab 25 Minuten, bis 80 % des Maximalpulses, ohne die ersten 5 Minuten.

Der TCX-Export enthält je Trainingsabschnitt eine Runde.

Zum Abgleich zweier Geräte auf dem einen „Alle kopieren“, auf dem anderen „Einfügen“. Abweichende Einstellungen übernimmt die App erst nach Rückfrage.

Ohne Internet lässt sich die Seite in Bluefy nicht neu laden. Eine schon offene Seite läuft weiter.

Die Fahrten liegen nur im Browser. Ab 5 ungesicherten Fahrten erinnert die App im Tab „Fahrten“ an die Sicherung.

Die Live-Ansicht zeigt eine gezeichnete Strecke: Belastungen sind Anstiege, Pausen Abfahrten. Tippen vergrößert sie, unter „Anzeige anpassen“ lässt sie sich ausschalten. Ihr Tempo ist aus Leistung und Steigung berechnet und wird nicht aufgezeichnet.

Ab 900 Punkten Breite ordnet sich die Live-Ansicht in zwei Spalten. Auf Handy und Tablet ändern die Lupen neben der Sonne die Größe der Anzeige.

Der Zwift Ride besteht aus zwei Bluetooth-Geräten. Die linke Seite leitet die Tasten der rechten weiter, die rechte kennt nur sich selbst. Meist reicht deshalb die linke, die App merkt sie sich und spart so eine Bluetooth-Verbindung. Reagiert eine Seite nicht, verbindet ein weiteres Tippen auf „Zwift Ride“ auch die zweite. Doppelt gemeldete Tasten zählen nur einmal.

Kommen vom Kickr oder vom Pulsgurt trotz Verbindung keine Werte, meldet sich die App nach 7 Sekunden neu an und verbindet notfalls neu.

Die Diagramme lassen sich in der Live-Ansicht im Vollbild anzeigen, zusammen mit den unter „Anzeige anpassen“ gewählten Werten. Beim Verkleinern der Anzeige schrumpft die Schrift weniger als der Rest, damit sie lesbar bleibt.

Das Verbindungsprotokoll im Tab „Training“ hält fest, wann sich Geräte verbinden, wann Werte ausbleiben und was die App dagegen tut. Es bleibt im Browser (höchstens 500 Zeilen) und lässt sich kopieren oder teilen.

In den Vollbildern erscheint beim Tippen eine Leiste mit Minus, Pause und Plus.

Die App schätzt deine FTP aus dem Verhältnis von Leistung und Puls der letzten 12 Fahrten (höchstens 120 Tage alt), hochgerechnet auf 86 % des Maximalpulses. Sie zeigt eine Spanne und übernimmt nichts von selbst.

„Reserve“ ist die W′-Bilanz: oberhalb der FTP leert sie sich, darunter füllt sie sich wieder. Gerechnet wird mit festen 20 kJ.

Liegt der Puls in einem Intervall mindestens 10 Schläge über dem üblichen Wert, werden die Belastungen in Schritten von 3 % leichter, höchstens um 15 %. Abschaltbar in den Einstellungen.

Echte Strecken: Eine GPX-Datei (geplant oder gefahren, zum Beispiel aus Komoot, Strava oder Garmin) wird im Tab „Training“ unter „Strecke“ geladen. Der Kartenverlauf bleibt auf dem Gerät und geht nur mit der FIT-Datei, dem Safari-Link und der Sicherung hinaus. Standzeiten fallen heraus: Stellen, an denen man mindestens 8 s lang unter 3 km/h bleibt, und Lücken durch automatische Pausen.

Das Tempo folgt aus Leistung, Gewicht und Steigung. Die Zielwatt ergeben sich aus Steigung, virtuellem Gang (24 Gänge) und Trittfrequenz und gehen als Leistungsvorgabe an den Kickr. Verglichen wird mit der letzten oder besten Fahrt oder mit der Zeit aus der Datei.

Fahrten auf einer echten Strecke lassen sich als FIT-Datei mit Karte sichern. Sie ist als virtuelle Fahrt gekennzeichnet (`sub_sport` 58), damit Strava sie nicht als Ausfahrt draußen wertet. Eine TCX-Datei kann das nicht ausdrücken und enthält deshalb nie Koordinaten. Strecken, die vor Version 37 geladen wurden, bekommen ihre Karte, wenn man dieselbe GPX-Datei noch einmal lädt.

Strava: Im Tab „Training“ unter „Strecke“ lassen sich eigene Ausfahrten direkt aus Strava wählen. Dafür legt man unter strava.com/settings/api eine eigene App an (Strava-Abo nötig, Authorization Callback Domain `nilsjakobs.github.io`) und trägt Client-ID und Client Secret einmal in der App ein. Beides liegt nur im Speicher des Browsers, nie in diesem Repository oder in der Sicherung. Die App liest nur (`read`, `activity:read_all`). Strecken aus Strava werden spätestens nach 7 Tagen entfernt und neu geholt, die eigenen Fahrzeiten bleiben.

Die Streckenauswahl lässt sich nach Kilometern und Höhenmetern filtern: immer bei Strava, bei gespeicherten Strecken ab 6 Stück.

„Nach Puls fahren“ auf einer Strecke: Der Pulsregler gibt die Watt vor, die Steigung bestimmt nur das Tempo. Geschaltet wird dann nicht, + und − ändern den Ziel-Puls.

Karte: Unter dem Höhenprofil zeigt die App, wo die gewählte Strecke entlangführt. Die Kartenkacheln kommen von OpenStreetMap (© OpenStreetMap-Mitwirkende), geladen wird nur der sichtbare Ausschnitt. OpenStreetMap erfährt dabei, welche Gegend angezeigt wird. In der Strava-Liste öffnet ein Tipp auf das kleine Bild die Karte schon vor dem Laden.

Automatisches Schalten lässt sich auch während der Fahrt im Tab „Live“ und in der Bedienleiste der Vollbilder umschalten.

3D-Landschaft (Versuch, ab Version 41): Auf einer echten Strecke zeigt der Tab „Live“ auf Wunsch die Umgebung in 3D, mit Gelände, Wald, Wasser und Häusern aus freien Daten. Einschalten über „3D“ im Streckenbild oder im Tab „Training“ unter „Strecke“; ab Werk ist sie aus. Bei Ruckeln wird das Bild gröber, bei Fehlern erscheint wieder das gezeichnete Bild. Aufzeichnung und Kickr-Steuerung hängen nicht davon ab. Aufbau, Datenquellen und Lizenzen stehen in [welt/README.md](welt/README.md). Zurück zum Stand davor: Commit `a8c0f08` (Version 40). Seit Version 42 sind Häuser, Bäume und Straßen nahe der Strecke feiner gezeichnet, mit Schatten; „3D einfacher zeichnen“ schaltet das zurück.

Anstiege: Auf einer echten Strecke zeigt „Live“ ab 300 m vor einem längeren Anstieg dessen Profil, in Farben nach Steigung und mit den Prozenten je Stück, dazu verbleibende Kilometer und Höhenmeter. Als Anstieg zählt, was mindestens 500 m lang und im Schnitt 3 % steil ist und 20 Höhenmeter bringt. Farben: unter 2 % grau, unter 4 % blau, unter 6 % grün, unter 9 % orange, darüber rot. Abschalten im Tab „Training“ unter „Strecke“.
Seit Version 44 steht das Profil auch über den Diagrammen im Vollbild, abschaltbar mit „Anstiege auch über den Diagrammen“.

Abschnitte (ab Version 45): Im Tab „Training“ lässt sich statt der ganzen Strecke ein erkannter Anstieg oder ein Abschnitt von Kilometer bis Kilometer fahren, bis zu neunmal. Dazwischen geht es denselben Weg zurück, Aufzeichnung und Karte bleiben dadurch ohne Sprung. Jede Wiederholung wird eine eigene Runde, und der Abschnitt merkt sich letzte und beste Zeit.

Krafteinteilung (ab Version 45): Am Anstieg nennt „Live“ eine Leistung und die Zeit bis oben. „Locker“ ist 80 %, „Zügig“ 95 % der FTP. „Voll“ verteilt die Reserve (20 kJ) auf die Zeit bis oben, am letzten Anstieg bis auf 10 %, sonst bis auf 30 %. An steileren Stellen bis zu 10 % mehr, an flacheren weniger. Reicht die Reserve bei der getretenen Leistung nicht bis oben, kommt ein Hinweis, höchstens zweimal je Anstieg. Der Widerstand ändert sich dadurch nicht.

Bewegung (ab Version 46): In 3D tritt der Fahrer mit deiner Trittfrequenz, lehnt sich in Kurven, geht an steilen Stellen aus dem Sattel, rollt bergab mit stehenden Kurbeln und stellt beim Anhalten einen Fuß ab. Er wirft einen echten Schatten. Wolken ziehen, Wasser und Gras bewegen sich, ab und zu kommt ein Auto. Im großen Bild wechselt eine Taste den Blick: hinten, nah, seitlich, oben. Gezeichnet wird mit bis zu 60 Bildern je Sekunde, auf langsameren Geräten mit 30.
