# Eetkeuze — ontwerp

## Waarom
Twee mensen (een stel) die op een plek zijn kunnen niet kiezen waar ze gaan eten: te veel opties,
niemand wil de knoop doorhakken, smaken verschillen, en je weet pas wat een restaurant waard is als
je er voor staat. De app moet in een paar minuten tot één restaurant leiden.

## Doelen
- Restaurants in de buurt automatisch vinden (Google Places): foto, beoordeling, aantal reviews,
  prijsniveau, afstand, open nu, een paar reviews.
- Ieder op de eigen telefoon, live gekoppeld via een korte code/link.
- Keuze beperken tot max. 10 restaurants.
- Ieder swipet apart (ja/nee); stemmen van de ander zijn niet zichtbaar tot de uitslag.
- De app beslist: bij meerdere matches kiest de app er één (gewogen naar beoordeling + afstand,
  met wat toeval). Ieder heeft één veto; na een veto kiest de app de volgende match.
- Geen match: tweede ronde met de restaurants die één ja kregen (anders: nieuwe 10).
- Eindscherm met knop "Route" (Google Maps).

## Niet-doelen
- Accounts, geschiedenis, favorieten, reserveren, meer dan 2 deelnemers (werkt technisch wel met 2+,
  maar ontworpen voor 2), native app-store app.

## Anti-doelen
- Lange lijsten en eindeloos scrollen. Als het langer dan ~3 minuten duurt, faalt de app.
- Dat één persoon alsnog alles moet beslissen.

## Aanpak (gekozen)
- **Gekozen:** web-app (mobiel-first) met kleine Node-server (Express + WebSocket). De server bewaart
  de Google-sleutel (niet zichtbaar in de browser), haalt restaurants op en synchroniseert de sessie.
  Sessies leven in het geheugen (geen database nodig).
- Afgewezen: OpenStreetMap (geen beoordelingen/foto's → lost "geen goede info" niet op);
  native app (app store-gedoe, geen voordeel).

## Flow
1. Start: "Nieuw etentje" → 4-letterige code + deellink. Ander opent link of voert code in.
2. Filters (gedeeld, door de starter): straal (500 m / 1 km / 2 km), max. prijs (€–€€€€), alleen nu open.
   Ieder kan keukens uitsluiten ("geen zin in").
3. Server haalt via Places API (New) "Search Nearby" restaurants op, filtert, sorteert op
   beoordeling×reviews, neemt top 10. Locatie = GPS van de starter.
4. Swipen: kaart met foto, naam, ★, (#reviews), €€, afstand, keuken, open/dicht; tik voor reviews.
5. Als beide klaar: uitslag-animatie → gekozen restaurant + veto-knop + Route-knop.

## Technisch
- Node 22, Express, `ws`. Frontend: één statische HTML/JS/CSS, geen build-stap.
- Env: `GOOGLE_MAPS_API_KEY`, `PORT`. Foto's via server-proxy.
- Beslislogica en sessielogica als losse, geteste modules.
- Hosting: elke Node-host (bv. Render, gratis); handleiding in README.

## Aan de bouwer
- Precieze wegingsformule, visuele stijl, animaties.
