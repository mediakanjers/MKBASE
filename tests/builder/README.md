# Browsertests — Live bewerken

Deze tests sturen een echte (headless) Chrome door de builder en controleren daarna met PHP wat er in de
database staat. Draai ze na elke wijziging aan de builder (`inc/builder/`, `assets/js/builder.js`), en
altijd na een update van WordPress of ACF Pro.

## Nodig

- De lokale ontwikkelsite (`https://mkbase.test`, Laragon) met het child theme **Mediakanjers** actief:
  de testpagina gebruikt het voorbeeldblok uit dat child theme.
- Node 22 of nieuwer, Google Chrome, PHP (CLI).
- Live bewerken mag uit staan: de tests zetten het tijdelijk aan.

Paden staan in `omgeving.mjs` (standaard: Laragon op Windows). Anders instellen met
`MK_PHP` en `MK_CHROME`.

## Draaien

```
cd tests/builder
node run.mjs              # alles (± 20 minuten)
node run.mjs t28-vast     # één of meer suites
```

De runner zet een tijdelijke testpagina en drie tijdelijke gebruikers klaar (beheerder, redacteur,
schrijver) en ruimt alles na afloop weer op. Nooit met een echt account testen. `MK_LATEN=1` laat de
opstelling staan (sneller bij herhalen); opruimen doe je dan met `php t3-opruimen.php .`.

Draai nooit twee suites tegelijk: ze gebruiken dezelfde testpagina.

## Suites

| Suite | Wat |
|---|---|
| t5-test | Structuur: verplaatsen, verwijderen, toevoegen, ongedaan maken |
| t7-test | Teksten, foto's, opslaan |
| t14-test | Snel aanpassen, live voorbeeld, Berichtenoverzicht |
| t15-site | Header, footer, menu en Website-instellingen (alleen beheerders) |
| t16-hover | Sectie kiezen met de muis |
| t17-veiligheid | Rechten per rol, nonce, XSS, ongeldige invoer, bezoekers zien niets |
| t20-faseA | Logo, contact, socials herkennen; Naar instellingen |
| t22-faseB | Per kolom instellingen, link, kopniveau |
| t23-faseC | Kolommen toevoegen/verwijderen, breedte en binnenruimte slepen, inhoud |
| t24-breedte | Breedte slepen (vloeiend, magnetisch) |
| t25-plussen | Onderdelen +/prullenbak/slepen, + tussen secties |
| t26-faseD | Berichten in een kolom |
| t27-wachten | Laadfeedback bij opslaan |
| t28-vast | Vaste blokken: maken, toevoegen, volledig bewerken, apart opslaan |

## Na een update van WordPress of ACF Pro

1. Draai `node run.mjs`.
2. Alles groen: zet de nieuwe versies in `MKBASE_BUILDER_GETEST` (`inc/builder/acf.php`).
   Mediakanjers → Diagnose toont daarna weer "in orde".
3. Iets rood door een wijziging in ACF: de interne ACF-functies staan in `inc/builder/acf.php`
   (adapters); daar hoort de aanpassing.
