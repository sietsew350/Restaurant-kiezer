# Eetkeuze

Kiezen waar je gaat eten, zonder van restaurant naar restaurant te lopen.

1. Eén van jullie start een etentje en deelt de code of link.
2. Je kiest hoe ver je wilt lopen, je budget en of het nu open moet zijn. Ieder geeft aan waar hij of zij geen zin in heeft.
3. De app zoekt maximaal 10 restaurants in de buurt, met foto, beoordeling, prijs, afstand en reviews.
4. Ieder swipet op de eigen telefoon. Wat de ander kiest, zie je niet.
5. Hebben jullie allebei ja gezegd op meerdere restaurants? Dan kiest de app er één, met meer kans voor goed beoordeelde restaurants dichtbij. Ieder heeft één veto.
6. Geen match? Dan volgt een tweede ronde met de restaurants waar één van jullie ja op zei, en anders 10 nieuwe.

## 1. Google-sleutel aanmaken (eenmalig)

1. Ga naar <https://console.cloud.google.com/> en maak een project aan.
2. Koppel een betaalaccount. Dat is verplicht, maar voor twee mensen blijf je normaal ruim binnen het gratis gebruik. Zet voor de zekerheid een budgetwaarschuwing (bijvoorbeeld €5) bij **Facturering → Budgetten en meldingen**.
3. Zet **Places API (New)** aan via **API's en services → Bibliotheek**.
4. Maak een sleutel via **API's en services → Inloggegevens → Inloggegevens maken → API-sleutel**.
5. Beperk de sleutel: bij **API-beperkingen** kies je alleen *Places API (New)*.

De sleutel blijft op de server en komt nooit in de browser.

## 2. Lokaal proberen

Je hebt Node.js 20 of nieuwer nodig.

```bash
npm install
GOOGLE_MAPS_API_KEY=jouw-sleutel npm start
```

Open <http://localhost:3000>. Zonder sleutel kun je proberen met verzonnen restaurants:

```bash
FAKE_PLACES=1 npm start
```

Locatie werkt op een telefoon alleen via **https**, dus om echt samen te testen moet de app online staan (zie hieronder).

## 3. Online zetten (gratis, bijvoorbeeld op Render)

1. Zet deze map in een GitHub-repository.
2. Ga naar <https://render.com>, kies **New → Web Service** en koppel de repository.
3. Instellingen: Build command `npm install`, Start command `npm start`.
4. Voeg bij **Environment** de variabele `GOOGLE_MAPS_API_KEY` toe met je sleutel.
5. Na het deployen krijg je een adres zoals `https://eetkeuze.onrender.com`. Open dat op beide telefoons. Tip: zet het op je beginscherm via **Deel → Zet op beginscherm**.

Op het gratis abonnement van Render slaapt de app als niemand hem gebruikt. De eerste keer openen kan dan een halve minuut duren.

## Tests

```bash
npm test
```
