# Test de l'audition

Site statique qui réalise une audiométrie tonale au casque, oreille par oreille, et affiche l'audiogramme. Aucune dépendance, aucune étape de compilation, aucune donnée envoyée : les résultats restent dans le navigateur (`localStorage`).

> Les résultats sont des estimations, pas un diagnostic. Une baisse brutale de l'audition est une urgence médicale.

## Mise en ligne sur GitHub Pages

Dans **Settings → Pages**, choisir **Deploy from a branch**, puis la branche `main` et le dossier `/ (root)`. Le site est servi à `https://<compte>.github.io/test-audition/`.

## En local

```sh
npm start   # http://localhost:8000 (les modules JavaScript exigent un serveur)
npm test    # tests de la procédure et de l'interprétation, Node 20 ou plus
```

## Méthode

- **Volume** : l'utilisateur règle son appareil pour qu'un bruit de référence égale celui de ses mains frottées devant le nez, soit environ 65 dB SPL. C'est la même approche que celle d'[AudioCheck](https://audiocheck.net/testtones_hearingtestaudiogram.php). L'erreur peut atteindre 10 dB ou plus et décale toute la courbe ; la comparaison entre les deux oreilles y est moins sensible.
- **Niveaux** : conversion en dB HL avec les seuils de référence d'un casque circum-aural ([ISO 389-8:2004, tableau 1](https://cdn.standards.iteh.ai/samples/32440/ca6276e1fc9748fda64b44bfa3b0a661/ISO-389-8-2004.pdf), Sennheiser HDA 200). Un autre casque s'en écarte, surtout dans les aigus. Niveaux de 0 dB HL à 70, 75 ou 80 dB HL selon la fréquence.
- **Seuil** : méthode de Hughson-Westlake. On descend de 10 dB après un son entendu, on remonte de 5 dB après un son manqué ; le seuil est le niveau entendu deux fois en remontant.
- **Fiabilité** : silences aléatoires, présentations muettes, comptage des appuis hors délai et, en mode complet, seconde mesure à 1 000 Hz.
- **Alertes** : une fréquence à 30 dB ou plus est signalée même si la moyenne est normale. Un écart entre oreilles l'est à partir de 15 dB en moyenne, 20 dB sur deux fréquences voisines ou 30 dB sur une seule. Ces bornes sont des choix prudents de ce projet, pas des critères normalisés.
- **Classes** : moyenne à 500, 1 000, 2 000 et 4 000 Hz, bornes du BIAP (20, 40, 70, 90 dB).

Limites : pas de masquage de l'oreille opposée (une oreille nettement meilleure peut entendre à la place de l'autre ; le résultat le signale à partir de 40 dB d'écart), pas de conduction osseuse, bruit ambiant non mesuré.

## Organisation

| Fichier | Rôle |
| --- | --- |
| `js/procedure.js` | recherche du seuil, module pur |
| `js/audio.js` | synthèse des sons et échelle des niveaux |
| `js/session.js` | enchaînement des présentations, pause, contrôles |
| `js/analysis.js` | moyennes, classes, messages, fiabilité |
| `js/audiogram.js` | tracé SVG |
| `js/app.js` | écrans, historique, export |

Police : Atkinson Hyperlegible Next, licence OFL (`fonts/OFL.txt`).
