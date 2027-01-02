# 3D-Landschaft

`welt.src.js` ist die Quelle, `detail.js` enthält Fassaden, Dächer, Straßenbelag und Baumformen, `rider.js` den Radfahrer und seine Bewegung, `leben.js` Vögel, Autos und Kühe, `../welt.js` das gebaute Bündel, das die App bei eingeschalteter 3D-Landschaft nachlädt.

Bauen (Node nötig, im Hauptordner des Repositorys):

```
npm install --no-save three@0.188.0 esbuild@0.28.2
npx esbuild welt/welt.src.js --bundle --format=esm --minify --target=safari15 --legal-comments=inline --outfile=welt.js
```

## Was echt ist und was erfunden

Echt sind Verlauf, Gelände, Lage der Straßen und Wege, Grundriss und Höhe der Häuser, Wald- und Wasserflächen. Erfunden, aber je Ort immer gleich, sind Fassaden, Dachformen, Farben, Baumarten, Laternen, Straßenmarkierungen, Autos, Vögel und Kühe.

## Daten

- Straßen, Häuser, Wald, Wasser: [OpenFreeMap](https://openfreemap.org) © [OpenMapTiles](https://www.openmaptiles.org), Daten von [OpenStreetMap](https://www.openstreetmap.org/copyright). Die Angabe steht sichtbar im Bild.
- Höhen: Terrain Tiles auf AWS, [Quellen und Pflichtangaben](https://github.com/tilezen/joerd/blob/master/docs/attribution.md).

Geladen wird nur die Umgebung des Fahrers, höchstens vier Abrufe gleichzeitig. Beide Dienste erfahren dabei, welche Gegend gefahren wird.

## Bibliothek

[three.js](https://threejs.org), MIT-Lizenz, siehe `LICENSE-three.txt`.
