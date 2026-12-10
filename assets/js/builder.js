/**
 * Live bewerken (sinds 1.8.0) — de MK Builder
 *
 * Fase 1: elementen met data-mk-veld (zie mkbase_edit() in inc/builder/velden.php) zijn bewerkbaar;
 * opslaan via /wp-json/mkbase/v1/builder/opslaan. Afbeeldingen via de mediabibliotheek (wp.media).
 * Fase 2: blokken (data-mk-blok-nr, tussen <!--mk-blok--> en <!--/mk-blok-->) verplaatsen (slepen,
 * met een overzicht van alle secties), verwijderen en toevoegen via /builder/structuur.
 * Geen afhankelijkheden. Alleen geladen in de bewerkmodus (?mk_bewerken=1).
 */
(function () {
    'use strict';

    var cfg = window.mkBuilder;
    if (!cfg) return;

    var NAAM = 'Live bewerken';
    var velden    = [];
    var origineel = new Map(); // element → toestand bij laden of laatste keer opslaan
    var gewijzigd = new Set();
    var bezig     = false;
    var geblokkeerd = !!cfg.blokkade;
    var balk, status, knopOpslaan, knopAnnuleren, linkEditor, werkbalk, actiefHtml = null, geselecteerd = null;
    var mediaFrame = null, mediaDoel = null;
    var aantal = parseInt(cfg.aantal, 10) || 0;
    // Werkscherm: zijpaneel rechts met wat je gekozen hebt (sectie, kolom of onderdeel)
    var paneel = null, paneelPad = null, paneelActies = null, paneelVak = null, aanwijsKader = null;
    var keuze = null; // { niveau: 'sectie' | 'kolom' | 'onderdeel', lijst, nr, soort } binnen het gekozen blok

    var plattetekstOk = (function () {
        var el = document.createElement('div');
        try { el.contentEditable = 'plaintext-only'; } catch (e) { return false; }
        return el.contentEditable === 'plaintext-only';
    })();

    // Het element van een event (een event op document of een tekstknoop heeft geen closest())
    function doelVan(e) {
        var t = e.target;
        if (t && t.nodeType === 3) t = t.parentElement;
        return t && t.closest ? t : document.documentElement;
    }

    function soortVan(el) { return el.getAttribute('data-mk-soort') || 'tekst'; }
    function isAfbeelding(el) { return soortVan(el) === 'afbeelding'; }

    function maak(tag, klasse, html) {
        var el = document.createElement(tag);
        if (klasse) el.className = klasse;
        if (html) el.innerHTML = html;
        return el;
    }

    // ══ Laden en opslaan zichtbaar maken ═══════════════════
    // Pas na 150 ms, zodat er bij een snelle server niets flitst.
    var WACHT_TOON = 150;

    // Knop: spinner met "Opslaan…" als laagje over de knop (de inhoud, bijv. de teller, blijft);
    // geeft klaar(gelukt) terug: bij gelukt kort "✓ Opgeslagen"
    function knopBezig(knop, tekst) {
        if (!knop) return function () {};
        knop.classList.remove('is-gelukt');
        var st = knop.querySelector(':scope > .mk-knop-status');
        if (!st) { st = maak('span', 'mk-knop-status'); st.setAttribute('aria-hidden', 'true'); knop.appendChild(st); }
        var timer = setTimeout(function () {
            st.innerHTML = '<span class="mk-spinner"></span>';
            st.appendChild(document.createTextNode(tekst || 'Opslaan…'));
            knop.classList.add('is-bezig');
        }, WACHT_TOON);
        return function (gelukt, blijven) {
            clearTimeout(timer);
            if (blijven) return; // de pagina laadt opnieuw: spinner laten staan
            knop.classList.remove('is-bezig');
            if (!gelukt) return;
            st.textContent = '✓ Opgeslagen';
            knop.classList.add('is-gelukt');
            setTimeout(function () { knop.classList.remove('is-gelukt'); }, 1500);
        };
    }

    // Sectie: een spinner naast de naam in de werkbalk; geeft klaar() terug
    function sectieBezig(blok) {
        var timer = setTimeout(function () {
            if (sectieKader && geselecteerd === blok) sectieKader.classList.add('is-opslaan');
            if (blokbalk && geselecteerd === blok) blokbalk.classList.add('is-bezig');
        }, WACHT_TOON);
        return function () {
            clearTimeout(timer);
            if (sectieKader) sectieKader.classList.remove('is-opslaan');
            if (blokbalk) blokbalk.classList.remove('is-bezig');
        };
    }

    // Laden: een draaiend icoontje in het midden (soort blijft voor de aanroepen; geen skeleton)
    function skelet() {
        return '<div class="mk-laden" aria-busy="true" aria-label="Laden"><span class="mk-spinner"></span></div>';
    }

    // ══ Balk onderaan ═══════════════════════════════════════

    // Iconen (lijnstijl, 24×24), in de balk naast of in plaats van tekst
    var ICOON = {
        omhoog:    '<path d="m18 15-6-6-6 6"/>',
        omlaag:    '<path d="m6 9 6 6 6-6"/>',
        weg:       '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/>',
        plus:      '<path d="M12 5v14M5 12h14"/>',
        ongedaan:  '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
        opnieuw:   '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
        editor:    '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
        klaar:     '<path d="M20 6 9 17l-5-5"/>',
        bewerken:  '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
        instellingen: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
        lijst:     '<path d="M9 6h12M9 12h12M9 18h12"/><path d="M4 6h.01M4 12h.01M4 18h.01" stroke-width="3"/>',
        link:      '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
        mobiel:    '<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/>',
        bericht:   '<path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5 4V6a1 1 0 0 1 1-1Z"/>',
        vraag:     '<circle cx="12" cy="12" r="9.5"/><path d="M9.5 9.2a2.6 2.6 0 0 1 5 .9c0 1.7-2.5 2.2-2.5 3.9"/><path d="M12 17h.01" stroke-width="2.6"/>',
        tip:       '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3Z"/>',
        tablet:    '<rect x="4" y="2" width="16" height="20" rx="2.5"/><path d="M11 18h2"/>',
        desktop:   '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
        berichten: '<rect x="3" y="4" width="7" height="7" rx="1.5"/><rect x="14" y="4" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M14 15h7M14 19h5"/>',
        verberg:   '<path d="M9.9 4.2A10.8 10.8 0 0 1 12 4c5 0 9 4.5 10 8a13 13 0 0 1-2.7 4.2M6.6 6.6A13.6 13.6 0 0 0 2 12c1 3.5 5 8 10 8a10 10 0 0 0 5.4-1.6"/><path d="m2 2 20 20"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
        sluit:     '<path d="M18 6 6 18M6 6l12 12"/>',
        vernieuw:  '<path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 4v5h-5"/>',
        site:      '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
        menu:      '<path d="M4 6h16M4 12h16M4 18h10"/>',
        greep:     '<circle cx="9" cy="6" r="1.4"/><circle cx="15" cy="6" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="9" cy="18" r="1.4"/><circle cx="15" cy="18" r="1.4"/>',
        in:        '<path d="m9 6 6 6-6 6"/>',
        kopie:     '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
        toon:      '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
        uit:       '<path d="m15 6-6 6 6 6"/>',
        tandwiel:  '<path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>'
    };

    function icoon(naam) {
        return '<svg class="mk-builder-icoon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICOON[naam] + '</svg>';
    }

    // Balk bovenin over de volle breedte, onder de beheerbalk van WordPress; de pagina schuift
    // zoveel omlaag (html.mk-builder-aan, builder.css)
    function maakBalk() {
        balk = maak('div', 'mk-builder-balk mk-ui',
            '<div class="mk-builder-balk__status" aria-live="polite"></div>' +
            '<span class="mk-builder-balk__merk"><span class="mk-builder-balk__logo" aria-hidden="true">' + icoon('bewerken') + '</span><span class="mk-builder-balk__titel"></span>' + (cfg.feedback ? '<button type="button" class="mk-builder-beta" data-actie="feedback" data-tip="Live bewerken is nog in ontwikkeling. Fout gezien of een idee? Laat het ons weten"><span class="mk-builder-beta__label">Beta</span><span class="mk-builder-beta__tekst">Betaversie</span></button>' : '<span class="mk-builder-beta"><span class="mk-builder-beta__label">Beta</span></span>') + '<span class="mk-builder-balk__pagina"></span></span>' +
            '<span class="mk-builder-balk__acties">' +
                '<button type="button" class="mk-btn mk-btn--secondary" data-actie="toevoegen" hidden>' + icoon('plus') + '<span class="mk-builder-knop__label">Blok toevoegen</span></button>' +
                '<button type="button" class="mk-builder-ikoon" data-actie="site" data-tip="Website-instellingen (logo, bedrijfsgegevens, socials)" aria-label="Website-instellingen" hidden>' + icoon('site') + '</button>' +
                '<span class="mk-builder-apparaat" role="group" aria-label="Bekijken op">' +
                    '<button type="button" class="mk-builder-ikoon is-actief" data-apparaat="desktop" data-tip="Desktop (bewerken)" aria-label="Desktop" aria-pressed="true">' + icoon('desktop') + '</button>' +
                    '<button type="button" class="mk-builder-ikoon" data-apparaat="tablet" data-tip="Bekijken op tablet" aria-label="Bekijken op tablet" aria-pressed="false">' + icoon('tablet') + '</button>' +
                    '<button type="button" class="mk-builder-ikoon" data-apparaat="mobiel" data-actie="mobiel" data-tip="Bekijken op mobiel" aria-label="Bekijken op mobiel" aria-pressed="false">' + icoon('mobiel') + '</button>' +
                '</span>' +
                '<a class="mk-builder-ikoon" data-actie="editor" href="" data-tip="Openen in de editor" aria-label="Openen in de editor">' + icoon('editor') + '</a>' +
                '<button type="button" class="mk-builder-ikoon" data-actie="ongedaan" data-tip="Ongedaan maken" aria-label="Ongedaan maken" hidden>' + icoon('ongedaan') + '</button>' +
                '<button type="button" class="mk-builder-ikoon" data-actie="opnieuw" data-tip="Opnieuw" aria-label="Opnieuw" hidden>' + icoon('opnieuw') + '</button>' +
                '<button type="button" class="mk-builder-ikoon" data-actie="sneltoetsen" data-tip="Sneltoetsen (?)" aria-label="Sneltoetsen">' + icoon('vraag') + '</button>' +
                (cfg.feedback ? '<button type="button" class="mk-btn mk-btn--link mk-builder-feedback" data-actie="feedback" data-tip="Fout gezien of een idee? Laat het ons weten">' + icoon('bericht') + '<span class="mk-builder-knop__label">Feedback</span></button>' : '') +
                '<span class="mk-builder-balk__scheiding" aria-hidden="true"></span>' +
                '<button type="button" class="mk-btn mk-btn--link" data-actie="annuleren" hidden>Annuleren</button>' +
                '<button type="button" class="mk-btn mk-btn--vast" data-actie="opslaan-vast" hidden>Opslaan in vast blok<span class="mk-builder-teller"></span></button>' +
                '<button type="button" class="mk-btn" data-actie="opslaan" disabled>Opslaan<span class="mk-builder-teller" hidden></span></button>' +
                '<a class="mk-btn mk-btn--secondary" data-actie="stoppen" href="">' + icoon('klaar') + '<span class="mk-builder-knop__label">Klaar</span></a>' +
            '</span>');
        balk.setAttribute('role', 'region');
        balk.setAttribute('aria-label', NAAM);
        balk.querySelector('.mk-builder-balk__titel').textContent = NAAM;
        balk.querySelector('.mk-builder-balk__pagina').textContent = cfg.titel ? '· ' + cfg.titel : '';
        zetBovenkant();
        window.addEventListener('resize', zetBovenkant);

        linkEditor = balk.querySelector('[data-actie="editor"]');
        linkEditor.href = cfg.editor || '';
        if (!cfg.editor) linkEditor.hidden = true;
        var stoppen = balk.querySelector('[data-actie="stoppen"]');
        stoppen.href = cfg.stoppen || '';
        stoppen.setAttribute('data-tip', 'Stoppen met live bewerken');

        status        = balk.querySelector('.mk-builder-balk__status');
        knopOpslaan   = balk.querySelector('[data-actie="opslaan"]');
        knopAnnuleren = balk.querySelector('[data-actie="annuleren"]');
        knopOpslaan.addEventListener('click', opslaan);
        balk.querySelector('[data-actie="opslaan-vast"]').addEventListener('click', opslaanVast);
        knopAnnuleren.addEventListener('click', annuleren);
        var knopSite = balk.querySelector('[data-actie="site"]');
        if (cfg.site && !cfg.blokkade) {
            knopSite.hidden = false;
            knopSite.addEventListener('click', function () { eerstPaginaOpslaan().then(function (ok) { if (ok) toonLade(null, true); }); });
        }
        balk.querySelector('[data-actie="sneltoetsen"]').addEventListener('click', toonSneltoetsen);
        balk.querySelectorAll('[data-actie="feedback"]').forEach(function (k) { k.addEventListener('click', toonFeedback); });
        var apparaat = balk.querySelector('.mk-builder-apparaat');
        if (cfg.mobiel) apparaat.addEventListener('click', function (e) { var k = e.target.closest('[data-apparaat]'); if (k) toonApparaat(k.getAttribute('data-apparaat')); });
        else apparaat.hidden = true;
        document.body.appendChild(balk);

        var smal = maak('div', 'mk-builder-smal mk-ui', '<p><strong>Gebruik een groter scherm</strong></p><a class="mk-btn" href="">Stoppen met live bewerken</a>');
        smal.querySelector('p').appendChild(document.createTextNode(NAAM + ' werkt vanaf ' + cfg.minBreedte + ' pixels breed. Maak het venster breder of open de pagina op een computer.'));
        smal.querySelector('a').href = cfg.stoppen || '';
        document.body.appendChild(smal);
    }

    // Hoogte van de beheerbalk van WordPress: daaronder staat de balk, daaronder het paneel
    function zetBovenkant() {
        var wp = document.getElementById('wpadminbar');
        document.documentElement.style.setProperty('--mk-b-wpbalk', (wp ? wp.offsetHeight : 0) + 'px');
    }

    // Hoogte van wat bovenin vast staat (beheerbalk + balk): knoppen en menu's blijven eronder
    function bovenrand() {
        var wp = document.getElementById('wpadminbar');
        return (wp ? wp.offsetHeight : 0) + (balk ? balk.offsetHeight : 0);
    }

    // Breedte van de pagina zelf (zonder het paneel ernaast)
    function paginaBreedte() {
        var vw = document.documentElement.clientWidth;
        return document.documentElement.classList.contains('mk-builder-paneel-vast') && paneel ? vw - paneel.offsetWidth : vw;
    }

    // Melding als pilletje onderin. Gelukt/uitleg verdwijnt vanzelf; fouten en niet-opgeslagen
    // wijzigingen blijven staan tot er iets anders te melden is.
    var statusTimer = null;

    function zetStatus(tekst, soort) {
        clearTimeout(statusTimer);
        status.textContent = tekst;
        status.className = 'mk-builder-balk__status' + (soort ? ' is-' + soort : '');
        // Gelukt: met Ongedaan maken erbij (als er iets terug kan)
        if (soort === 'ok' && tekst && !/^(Ongedaan|Opnieuw|Weer ingelogd)/.test(tekst) && knopOngedaan && !knopOngedaan.hidden) {
            var terug = document.createElement('button');
            terug.type = 'button';
            terug.className = 'mk-builder-balk__status-actie';
            terug.textContent = 'Ongedaan maken';
            terug.addEventListener('click', function () { ongedaan(); });
            status.appendChild(terug);
        }
        if (tekst && soort !== 'fout' && soort !== 'gewijzigd' && soort !== 'bezig') {
            statusTimer = setTimeout(function () {
                status.classList.add('is-weg');
                statusTimer = setTimeout(function () { status.textContent = ''; }, 250);
            }, soort === 'uitleg' ? 7000 : (status.querySelector('.mk-builder-balk__status-actie') ? 6000 : 3500));
        }
    }

    // Wijzigingen in een vast blok horen bij dat vaste blok (data-mk-post), niet bij de pagina
    function isVastVeld(el) { return el.hasAttribute('data-mk-post'); }
    function paginaWijzigingen() { return Array.from(gewijzigd).filter(function (el) { return !isVastVeld(el); }); }
    function vastWijzigingen() { return Array.from(gewijzigd).filter(isVastVeld); }

    function werkStatusBij() {
        werkVastKnopBij();
        markeerGewijzigd();
        // Plussen tussen secties zijn verborgen tijdens het bezig zijn: daarna weer tonen
        if (sectiePlussen) plaatsSectiePlussen();
        var n = paginaWijzigingen().length + aantalSnel();
        knopOpslaan.disabled = n === 0 || bezig || geblokkeerd;
        knopAnnuleren.hidden = n === 0 && vastWijzigingen().length === 0 && aantalSnel(true) === 0;
        var teller = knopOpslaan.querySelector('.mk-builder-teller');
        teller.hidden = n === 0;
        teller.textContent = String(n);
        knopOpslaan.setAttribute('aria-label', n ? 'Opslaan (' + n + (n === 1 ? ' wijziging)' : ' wijzigingen)') : 'Opslaan');
        if (geblokkeerd) return;
        if (n === 0) {
            if (/is-gewijzigd/.test(status.className)) zetStatus('');
        } else {
            zetStatus(n === 1 ? '1 wijziging, nog niet opgeslagen' : n + ' wijzigingen, nog niet opgeslagen', 'gewijzigd');
        }
    }

    // Niet meer bewerken (bijv. iemand nam de pagina over in de editor); wijzigingen blijven zichtbaar
    function blokkeer(melding) {
        geblokkeerd = true;
        zetBewerkbaar(false);
        if (knopToevoegen) {
            knopToevoegen.hidden = true;
            werkOngedaanBij();
            werkBlokActiesBij();
        }
        werkStatusBij();
        zetStatus(melding, 'fout');
    }

    // ══ Eigen dialoogvenster (in plaats van confirm/prompt) ══

    // opties: { titel, tekst, invoer: { label, waarde, type }, ja, nee, gevaar }
    // Geeft een Promise met true/false, of bij invoer de ingevulde tekst (null bij annuleren).
    function vraag(opties) {
        return new Promise(function (klaar) {
            var vorigeFocus = document.activeElement;
            var venster = maak('div', 'mk-builder-dialoog mk-ui');
            venster.setAttribute('role', 'alertdialog');
            venster.setAttribute('aria-modal', 'true');
            venster.innerHTML =
                '<form class="mk-builder-dialoog__paneel" method="dialog">' +
                    '<h2 class="mk-builder-dialoog__titel"></h2>' +
                    '<p class="mk-builder-dialoog__tekst"></p>' +
                    (opties.invoer ? '<label class="mk-builder-dialoog__veld"><span></span><input type="text" autocomplete="off"></label>' : '') +
                    '<div class="mk-builder-dialoog__knoppen">' +
                        '<button type="button" class="mk-btn mk-btn--secondary" data-antwoord="nee"></button>' +
                        '<button type="submit" class="mk-btn" data-antwoord="ja"></button>' +
                    '</div>' +
                '</form>';
            venster.querySelector('.mk-builder-dialoog__titel').textContent = opties.titel || '';
            venster.querySelector('.mk-builder-dialoog__tekst').textContent = opties.tekst || '';
            if (!opties.tekst) venster.querySelector('.mk-builder-dialoog__tekst').remove();
            var invoer = venster.querySelector('input');
            if (invoer) {
                venster.querySelector('.mk-builder-dialoog__veld span').textContent = opties.invoer.label || '';
                invoer.type = opties.invoer.type || 'text';
                invoer.value = opties.invoer.waarde || '';
            }
            var ja = venster.querySelector('[data-antwoord="ja"]');
            ja.textContent = opties.ja || 'OK';
            if (opties.gevaar) ja.classList.add('mk-builder-knop--gevaar'); // rood, zie builder.css
            venster.querySelector('[data-antwoord="nee"]').textContent = opties.nee || 'Annuleren';

            function sluit(antwoord) {
                venster.classList.remove('is-open');
                setTimeout(function () { venster.remove(); }, 180);
                if (vorigeFocus && vorigeFocus.focus) vorigeFocus.focus();
                klaar(antwoord);
            }
            venster.querySelector('form').addEventListener('submit', function (e) {
                e.preventDefault();
                sluit(invoer ? invoer.value : true);
            });
            venster.querySelector('[data-antwoord="nee"]').addEventListener('click', function () { sluit(invoer ? null : false); });
            venster.addEventListener('mousedown', function (e) { if (e.target === venster) sluit(invoer ? null : false); });
            venster.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); sluit(invoer ? null : false); } });

            document.body.appendChild(venster);
            requestAnimationFrame(function () { venster.classList.add('is-open'); });
            (invoer || (opties.gevaar ? venster.querySelector('[data-antwoord="nee"]') : ja)).focus();
            if (invoer) invoer.select();
        });
    }

    // ══ Velden: toestand, waarde, bewerkbaar ════════════════

    var afbeeldingAttrs = ['src', 'srcset', 'sizes', 'alt', 'width', 'height', 'data-mk-waarde'];

    function toestand(el) {
        if (!isAfbeelding(el)) return el.innerHTML;
        return JSON.stringify(afbeeldingAttrs.map(function (a) { return el.getAttribute(a); }));
    }

    function herstel(el, t) {
        if (!isAfbeelding(el)) {
            el.innerHTML = t;
            return;
        }
        JSON.parse(t).forEach(function (waarde, i) {
            if (waarde === null) el.removeAttribute(afbeeldingAttrs[i]);
            else el.setAttribute(afbeeldingAttrs[i], waarde);
        });
    }

    function waardeVan(el) {
        switch (soortVan(el)) {
            case 'html':       return el.innerHTML.trim();
            case 'afbeelding': return el.getAttribute('data-mk-waarde') || '';
            default:           return platteTekst(el, false);
        }
    }

    // Platte tekst uit een veld, zonder innerText: die neemt CSS text-transform over (een titel
    // in hoofdletters zou dan in hoofdletters opgeslagen worden). <br> wordt een nieuwe regel.
    // ingeklapt: witruimte zoals de browser hem normaal toont (inspringing uit het template en
    // de regelovergang na een <br> van nl2br() tellen niet).
    function platteTekst(el, ingeklapt) {
        var tekst = '';
        (function loop(node) {
            node.childNodes.forEach(function (n) {
                if (n.nodeType === 3) tekst += ingeklapt ? n.data.replace(/[ \t\r\n\f]+/g, ' ') : n.data;
                else if (n.nodeName === 'BR') tekst += '\n';
                else if (n.nodeType === 1) loop(n);
            });
        })(el);
        tekst = tekst.split(String.fromCharCode(160)).join(" "); // harde spaties (nbsp) worden gewone spaties
        if (ingeklapt) tekst = tekst.replace(/ *\n */g, '\n');
        return tekst.trim();
    }

    function markeer(el) {
        if (toestand(el) === origineel.get(el)) {
            gewijzigd.delete(el);
            el.classList.remove('is-gewijzigd');
        } else {
            gewijzigd.add(el);
            el.classList.add('is-gewijzigd');
        }
        werkStatusBij();
    }

    function zetBewerkbaar(aan) {
        velden.forEach(function (el) {
            if (isAfbeelding(el)) return; // geen typen: klikken opent de mediabibliotheek
            if (!aan) {
                el.removeAttribute('contenteditable');
                return;
            }
            el.contentEditable = soortVan(el) === 'html' ? 'true' : (plattetekstOk ? 'plaintext-only' : 'true');
            el.spellcheck = true;
        });
    }

    function koppelVelden(lijst) {
        try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch (e) {}

        (lijst || velden).forEach(function (el) {
            // Platte tekst één keer schoonzetten: bewerkbare platte tekst toont witruimte zoals
            // hij is (white-space: pre-wrap), dus <br> + regelovergang zou een lege regel geven
            // en inspringing uit het template zichtbaar worden.
            if (soortVan(el) !== 'html' && !isAfbeelding(el)) el.textContent = platteTekst(el, true);

            origineel.set(el, toestand(el));
            el.classList.add('mk-bewerkbaar');

            if (isAfbeelding(el)) {
                // Klikken handelt koppelBlokken() af (vóór scripts van de site, zoals een lightbox)
                el.removeAttribute('title'); // de knop Foto wijzigen verschijnt bij hover
                return;
            }

            el.addEventListener('input', function () {
                markeer(el);
                // Knop Ongedaan maken al tonen tijdens het typen: verschijnt hij pas bij het verlaten
                // van het veld, dan verspringen de knoppen in de balk onder een klik
                if (knopOngedaan && knopOngedaan.hidden && !geblokkeerd) knopOngedaan.hidden = false;
            });
            // Ongedaan maken: de tekst van vóór het typen, als één stap zodra je het veld verlaat
            el.addEventListener('focus', function () { el._mkVoor = toestand(el); });
            el.addEventListener('blur', function () {
                if (el._mkVoor !== undefined && toestand(el) !== el._mkVoor) onthoudStap({ soort: 'veld', el: el, voor: el._mkVoor, label: 'tekst' });
                el._mkVoor = undefined;
            });
            el.addEventListener('keydown', function (e) {
                // Een tekstveld of knoptekst is één regel; 'regels' en 'html' mogen meer regels
                if (e.key === 'Enter' && (soortVan(el) === 'tekst' || soortVan(el) === 'link')) e.preventDefault();
                if (e.key === 'Escape') el.blur();
            });
            // Plakken altijd als platte tekst: geen opmaak uit Word of een andere website
            el.addEventListener('paste', function (e) {
                e.preventDefault();
                var tekst = (e.clipboardData || window.clipboardData).getData('text/plain');
                if (soortVan(el) === 'tekst' || soortVan(el) === 'link') tekst = tekst.replace(/\s+/g, ' ');
                document.execCommand('insertText', false, tekst);
            });
            if (soortVan(el) === 'html') {
                el.addEventListener('focus', function () { toonWerkbalk(el); });
                el.addEventListener('blur', function () { setTimeout(verbergWerkbalkAlsNodig, 150); });
            }
        });

        zetBewerkbaar(true);
    }

    // ══ Afbeeldingen: de mediabibliotheek van WordPress ═════

    function kiesAfbeelding(el) {
        if (geblokkeerd || bezig) return;
        if (cfg.media && !(window.wp && wp.media) && cfg.middelen) {
            zetStatus('Mediabibliotheek laden…', 'bezig');
            laadMiddelen().then(function () { zetStatus(''); kiesAfbeelding(el); }).catch(function (err) { zetStatus(err.message, 'fout'); });
            return;
        }
        if (!cfg.media || !window.wp || !wp.media) {
            zetStatus('Je kunt hier geen afbeeldingen kiezen. Pas de afbeelding aan in de editor.', 'fout');
            return;
        }
        mediaDoel = el;
        if (mediaFrame) {
            mediaFrame.open();
            return;
        }
        // Eén venster voor alle afbeeldingen op de pagina; mediaDoel is de afbeelding die je koos
        var frame = mediaFrame = wp.media({
            title: 'Afbeelding kiezen',
            button: { text: 'Deze afbeelding gebruiken' },
            library: { type: 'image' },
            multiple: false
        });
        // Altijd beginnen in de bibliotheek (WordPress opent anders soms op "Upload files")
        frame.on('open', function () {
            frame.content.mode('browse');
            frame.state().get('selection').reset();
        });
        frame.on('select', function () {
            var doel = mediaDoel;
            var a = frame.state().get('selection').first().toJSON();
            var maat = passendeMaat(a, doel);
            onthoudStap({ soort: 'veld', el: doel, voor: toestand(doel), label: 'foto' });
            doel.setAttribute('src', maat.url);
            doel.removeAttribute('srcset');
            doel.removeAttribute('sizes');
            if (maat.width) doel.setAttribute('width', maat.width);
            if (maat.height) doel.setAttribute('height', maat.height);
            if (doel.getAttribute('alt') !== '') doel.setAttribute('alt', a.alt || '');
            doel.setAttribute('data-mk-waarde', String(a.id));
            markeer(doel);
        });
        frame.open();
    }

    // Kleinste maat die minstens zo breed is als de afbeelding nu op het scherm staat
    function passendeMaat(a, el) {
        var nodig = el.getBoundingClientRect().width * (window.devicePixelRatio || 1);
        var maten = Object.keys(a.sizes || {}).map(function (k) { return a.sizes[k]; })
            .sort(function (x, y) { return x.width - y.width; });
        for (var i = 0; i < maten.length; i++) {
            if (maten[i].width >= nodig) return maten[i];
        }
        return maten.length ? maten[maten.length - 1] : { url: a.url, width: a.width, height: a.height };
    }

    // ══ Opmaakknoppen (in de balk, niet zwevend: dat dekt tekst af) ══

    // Tekstgroottes van het thema (theme.json). De "normale" maat haalt de class weg: dan geldt
    // gewoon de maat van het blok.
    var GROOTTES = (cfg.groottes || []).filter(function (g) { return g && g.slug; });
    var NORMAAL = (GROOTTES.filter(function (g) { return /^(normal|normaal|medium|default|standaard|regular)$/.test(g.slug); })[0] || {}).slug || '';
    var TEKSTBLOKKEN = 'p, li, h1, h2, h3, h4, h5, h6, blockquote';

    function maakWerkbalk() {
        var maten = GROOTTES.length > 1 ? '<span class="mk-builder-werkbalk__groep mk-builder-werkbalk__maten" role="group" aria-label="Tekstgrootte">' +
            GROOTTES.map(function (g, i) {
                var px = 11 + Math.round(i * 8 / Math.max(1, GROOTTES.length - 1));
                return '<button type="button" data-cmd="grootte" data-grootte="' + g.slug + '" data-tip="Tekst ' + String(g.naam).toLowerCase() + '" aria-label="Tekst ' + String(g.naam).toLowerCase() + '"><span style="font-size:' + px + 'px">A</span></button>';
            }).join('') + '</span>' : '';
        werkbalk = maak('span', 'mk-builder-werkbalk', maten +
            '<button type="button" data-cmd="bold" data-tip="Vet" aria-label="Vet"><b>B</b></button>' +
            '<button type="button" data-cmd="italic" data-tip="Cursief" aria-label="Cursief"><i style="font-family: Georgia, serif">I</i></button>' +
            '<button type="button" data-cmd="insertUnorderedList" data-tip="Opsomming" aria-label="Opsomming">' + icoon('lijst') + '</button>' +
            '<button type="button" data-cmd="insertOrderedList" data-tip="Genummerde lijst" aria-label="Genummerde lijst"><span class="mk-builder-werkbalk__nr">1.</span></button>' +
            '<button type="button" data-cmd="link" data-tip="Link" aria-label="Link">' + icoon('link') + '</button>');
        werkbalk.setAttribute('role', 'toolbar');
        werkbalk.setAttribute('aria-label', 'Opmaak');
        werkbalk.hidden = true;

        werkbalk.addEventListener('mousedown', function (e) { e.preventDefault(); }); // selectie behouden
        // Welke tekstgrootte waar de cursor staat
        document.addEventListener('selectionchange', function () { if (actiefHtml && !werkbalk.hidden) toonGrootte(); });
        werkbalk.addEventListener('click', function (e) {
            var knop = e.target.closest('button');
            if (!knop || !actiefHtml) return;
            var cmd = knop.getAttribute('data-cmd');
            var veld = actiefHtml;
            if (cmd === 'grootte') {
                zetGrootte(veld, knop.getAttribute('data-grootte'));
                return;
            }
            if (cmd !== 'link') {
                document.execCommand(cmd, false, null);
                markeer(veld);
                return;
            }
            // Selectie bewaren: het dialoogvenster neemt de focus over
            var sel = window.getSelection();
            var bereik = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
            var bestaand = bereik && bereik.startContainer.parentElement && bereik.startContainer.parentElement.closest('a');
            vraag({
                titel: 'Link',
                invoer: { label: 'Adres van de link (leeg laten om de link weg te halen)', waarde: bestaand ? bestaand.getAttribute('href') : 'https://', type: 'url' },
                ja: 'Toepassen'
            }).then(function (url) {
                veld.focus();
                if (bereik) { sel.removeAllRanges(); sel.addRange(bereik); }
                if (url === null) return;
                url = url.trim();
                document.execCommand(url && url !== 'https://' ? 'createLink' : 'unlink', false, url);
                markeer(veld);
            });
        });
        balk.insertBefore(werkbalk, balk.querySelector('.mk-builder-balk__acties'));
    }

    function toonWerkbalk(el) {
        actiefHtml = el;
        werkbalk.hidden = false;
        toonGrootte();
    }

    // De alinea's (en lijstpunten, koppen) in het veld die in de selectie vallen
    function tekstblokkenInSelectie(veld) {
        var sel = window.getSelection();
        if (!sel.rangeCount) return [];
        var bereik = sel.getRangeAt(0);
        if (!veld.contains(bereik.commonAncestorContainer)) return [];
        var alle = Array.prototype.slice.call(veld.querySelectorAll(TEKSTBLOKKEN)).filter(function (b) {
            return !b.querySelector(TEKSTBLOKKEN); // het binnenste blok (li in een lijst, niet de lijst)
        });
        var gekozen = alle.filter(function (b) { return bereik.intersectsNode(b); });
        if (!gekozen.length) {
            var start = bereik.startContainer.nodeType === 1 ? bereik.startContainer : bereik.startContainer.parentElement;
            var blok = start && start.closest(TEKSTBLOKKEN);
            if (blok && veld.contains(blok)) gekozen = [blok];
        }
        return gekozen;
    }

    function grootteVan(el) {
        var m = /(?:^|\s)has-([a-z0-9-]+)-font-size(?:\s|$)/.exec(el.className || '');
        return m ? m[1] : '';
    }

    function zetGrootte(veld, slug) {
        var blokken = tekstblokkenInSelectie(veld);
        // Losse tekst zonder alinea: eerst een alinea van maken
        if (!blokken.length) {
            document.execCommand('formatBlock', false, 'p');
            blokken = tekstblokkenInSelectie(veld);
        }
        if (!blokken.length) return;
        var nieuw = slug === NORMAAL ? '' : slug;
        // Alles al deze maat? Dan terug naar normaal
        if (nieuw && blokken.every(function (b) { return grootteVan(b) === nieuw; })) nieuw = '';
        blokken.forEach(function (b) {
            b.className = (b.className || '').replace(/(?:^|\s)has-[a-z0-9-]+-font-size(?=\s|$)/g, '').trim();
            if (nieuw) b.classList.add('has-' + nieuw + '-font-size');
            if (!b.className) b.removeAttribute('class');
        });
        markeer(veld);
        if (knopOngedaan && knopOngedaan.hidden && !geblokkeerd) knopOngedaan.hidden = false;
        toonGrootte();
    }

    function toonGrootte() {
        if (!werkbalk || !actiefHtml) return;
        var knoppen = werkbalk.querySelectorAll('[data-cmd=grootte]');
        if (!knoppen.length) return;
        var blokken = tekstblokkenInSelectie(actiefHtml);
        var maat = blokken.length ? (grootteVan(blokken[0]) || NORMAAL) : '';
        knoppen.forEach(function (k) {
            var aan = maat !== '' && k.getAttribute('data-grootte') === maat;
            k.classList.toggle('is-actief', aan);
            k.setAttribute('aria-pressed', aan ? 'true' : 'false');
        });
    }

    function verbergWerkbalkAlsNodig() {
        if (actiefHtml && document.activeElement === actiefHtml) return;
        if (document.querySelector('.mk-builder-dialoog')) return; // linkvenster open
        actiefHtml = null;
        werkbalk.hidden = true;
    }

    // ══ Blokken op de pagina ════════════════════════════════

    function nrVan(blok) { return parseInt(blok.getAttribute('data-mk-blok-nr'), 10); }

    // Waar een blok staat om op te slaan: op de pagina, of in een vast blok (wp_block) met één blok
    // erin. Dan gaat alles naar het vaste blok, met de plek op de pagina erbij voor het voorbeeld.
    // Controlecode per vast blok: de laatste van de server. Niet van het element zelf: een live
    // voorbeeld dat ná het opslaan binnenkomt, heeft nog de oude.
    var vastHashes = {};
    function vastHash(ref) {
        if (vastHashes[ref]) return vastHashes[ref];
        var s = document.querySelector('[data-mk-vast="' + ref + '"]');
        return s ? s.getAttribute('data-mk-vast-hash') : '';
    }
    function zetVastHash(ref, hash) {
        vastHashes[ref] = hash;
        document.querySelectorAll('[data-mk-vast="' + ref + '"]').forEach(function (s) { s.setAttribute('data-mk-vast-hash', hash); });
    }

    function bron(blok) {
        var ref = blok.getAttribute('data-mk-vast');
        if (ref && blok.hasAttribute('data-mk-vast-binnen')) {
            return {
                vast: true, ref: ref, post: parseInt(ref, 10), hash: vastHash(ref), nr: 0,
                naam: blok.getAttribute('data-mk-vast-binnen'), aantal: vastAantal(ref),
                extra: { pagina: cfg.postId, vast_index: parseInt(blok.getAttribute('data-mk-blok-index'), 10), vast_nr: nrVan(blok) }
            };
        }
        return { vast: false, post: cfg.postId, hash: cfg.hash, nr: nrVan(blok), naam: blok.getAttribute('data-mk-blok-naam'), extra: {} };
    }
    function bronQuery(blok) {
        var b = bron(blok);
        var q = 'post_id=' + encodeURIComponent(b.post) + '&nr=' + b.nr + '&naam=' + encodeURIComponent(b.naam);
        Object.keys(b.extra).forEach(function (k) { q += '&' + k + '=' + encodeURIComponent(b.extra[k]); });
        return q;
    }
    function paginasTekst(n) { return n === 1 ? '1 pagina' : 'alle ' + n + " pagina's"; }
    // Groene melding bovenin een menu of venster van een vast blok
    function vastMelding(blok) {
        var b = blok && bron(blok);
        if (!b || !b.vast) return null;
        var m = maak('div', 'mk-builder-vastmelding');
        m.innerHTML = '<strong>Vast blok</strong><span></span>';
        m.lastChild.textContent = 'Wat je hier aanpast, verandert op ' + paginasTekst(b.aantal) + '.';
        return m;
    }
    function vastMenu(menu, blok) {
        var m = vastMelding(blok);
        if (!m) return;
        menu.classList.add('is-vast');
        menu.insertBefore(m, menu.querySelector('.mk-builder-snel__inhoud'));
        var voet = menu.querySelector('.mk-builder-snel__voet span');
        if (voet) voet.textContent = 'Je ziet het meteen. Bewaren doe je met Opslaan in vast blok onderin.';
    }
    // Eerst openstaande wijzigingen van dit blok opslaan (pagina of vast blok)
    function bewaarVoor(blok) { return blok && bron(blok).vast ? opslaanVast() : opslaan(); }
    // Alles wat openstaat: pagina én vaste blokken
    function aantalOpen() { return gewijzigd.size + aantalSnel() + aantalSnel(true); }
    function alleOpslaan() { return opslaan().then(function (ok) { return ok ? opslaanVast() : false; }); }

    function zitVast(blok, soort) {
        return (' ' + (blok.getAttribute('data-mk-blok-vast') || '') + ' ').indexOf(' ' + soort + ' ') !== -1;
    }

    function blokkenOpVolgorde() {
        return Array.prototype.slice.call(document.querySelectorAll('[data-mk-blok-nr]'))
            .sort(function (a, b) { return nrVan(a) - nrVan(b); });
    }

    function blokMetNr(nr) { return document.querySelector('[data-mk-blok-nr="' + nr + '"]'); }

    // Alle nodes van een blok: van <!--mk-blok--> tot <!--/mk-blok--> (zie velden.php)
    function groepVan(blok) {
        var start = blok.previousSibling;
        while (start && !(start.nodeType === 8 && start.data === 'mk-blok')) {
            if (start.nodeType === 1) return [blok];
            start = start.previousSibling;
        }
        if (!start) return [blok];
        var nodes = [start], n = start.nextSibling;
        while (n) {
            nodes.push(n);
            if (n.nodeType === 8 && n.data === '/mk-blok') return nodes;
            n = n.nextSibling;
        }
        return [blok];
    }

    function elementenVan(groep) { return groep.filter(function (n) { return n.nodeType === 1; }); }

    // Korte omschrijving van een blok: de eerste kop of tekst erin
    function samenvatting(blok) {
        var kop = blok.querySelector('h1, h2, h3, h4, h5, h6, [data-mk-veld]');
        var tekst = (kop || blok).textContent.replace(/\s+/g, ' ').trim();
        return tekst.length > 48 ? tekst.slice(0, 46) + '…' : tekst;
    }

    // Een blok kiezen. behoud: hetzelfde blok, opnieuw opgebouwd (live voorbeeld, Annuleren): de
    // keuze daarbinnen (kolom, onderdeel) en het paneel blijven zoals ze zijn.
    var kiesBezig = false;
    function selecteerBlok(blok, behoud) {
        clearTimeout(hoverTimer);
        pauzeerAanwijzen();
        if (geselecteerd === blok) return;
        var anderBlok = !behoud;
        if (anderBlok && snelMenu && (!blok || blok.getAttribute('data-mk-blok-index') !== snelMenu._index)) sluitSnel();
        if (geselecteerd) geselecteerd.classList.remove('mk-blok-geselecteerd');
        geselecteerd = blok;
        if (blok) blok.classList.add('mk-blok-geselecteerd');
        toonAanwijs(null);
        werkBlokActiesBij();
        plaatsSectie();
        if (behoud) {
            // Zelfde blok, opnieuw opgebouwd: bestaat de kolom of het onderdeel niet meer, dan een
            // niveau hoger (en het paneel daarbij)
            var voor = keuze ? keuze.niveau : null;
            markeerKeuze();
            if ((keuze ? keuze.niveau : null) !== voor) toonPaneel();
            else tekenPad();
        } else if (!kiesBezig) {
            keuze = blok ? { niveau: 'sectie' } : null;
            markeerKeuze();
            toonPaneel();
        }

        if (!cfg.editor) return;
        if (blok) {
            zetEditorLabel(blok.getAttribute('data-mk-blok-titel') + ' openen in de editor');
            linkEditor.href = cfg.editor + '&mk_blok=' + encodeURIComponent(blok.getAttribute('data-mk-blok-nr'));
        } else {
            zetEditorLabel('Openen in de editor');
            linkEditor.href = cfg.editor;
        }
    }

    function zetEditorLabel(tekst) {
        linkEditor.setAttribute('data-tip', tekst);
        linkEditor.setAttribute('aria-label', tekst);
    }

    function koppelBlokken() {
        // Tijdens het bewerken doen links in de inhoud niets: klikken selecteert. In de capture-fase
        // en met stopPropagation(), zodat ook scripts van de site (bijv. de lightbox op een link om
        // een afbeelding) de klik niet krijgen. Klikken naast links (tabbladen e.d.) blijven werken.
        document.addEventListener('click', function (e) {
            var blok = e.target.closest('[data-mk-blok-nr]');
            if (!blok || e.target.closest('.mk-builder-balk, .mk-builder-smal, .mk-builder-blokbalk')) return;
            // Klikken kiest: de sectie, een kolom of één onderdeel (titel, tekst, knop, ...); niet
            // bij een knop van de builder zelf in het blok (bijv. Niet tonen op een kaart)
            if (!geblokkeerd && !sleep && !e.target.closest('.mk-ui')) kiesDeel(deelVan(e.target, blok), blok);

            var kaartknop = e.target.closest('.mk-builder-kaartknop');
            if (kaartknop) {
                e.preventDefault();
                e.stopPropagation();
                verbergBericht(kaartknop.closest('[data-mk-bericht]'), blok);
                return;
            }

            var afbeelding = e.target.closest('[data-mk-soort="afbeelding"].mk-bewerkbaar');
            if (e.target.closest('a') || afbeelding) {
                e.preventDefault();
                e.stopPropagation();
            }
            // Een klik op de foto zelf kiest alleen het blok; wijzigen gaat via de knop Foto wijzigen
        }, true);

        koppelFotoknop();

        // Esc: een niveau hoger (onderdeel → kolom → sectie → niets)
        document.addEventListener('keydown', function (e) {
            if (e.key !== 'Escape' || doelVan(e).closest('[data-mk-veld], .mk-builder-dialoog, .mk-builder-invoegen, .mk-builder-lade, input, textarea, select')) return;
            if (document.querySelector('.mk-builder-dialoog, .mk-builder-menupaneel, .mk-builder-mobiel')) return;
            naarNiveau(keuze && keuze.niveau === 'onderdeel' ? 'kolom' : keuze && keuze.niveau === 'kolom' ? 'sectie' : null);
        });
    }

    // ══ Foto wijzigen: knop bij hover over een afbeelding ═══
    // Eerst de knop, dan pas de mediabibliotheek: zo kies je niet per ongeluk een andere foto.

    var fotoknop = null, fotoDoel = null, fotoTimer = null;

    function plaatsFotoknop() {
        if (!fotoDoel || !fotoDoel.isConnected) return verbergFotoknop();
        var r = fotoDoel.getBoundingClientRect();
        if (r.width < 40 || r.height < 30 || r.bottom < 0 || r.top > window.innerHeight) return verbergFotoknop();
        fotoknop.hidden = false;
        var b = fotoknop.getBoundingClientRect();
        // Midden op de foto, binnen het zichtbare deel
        var top = Math.max(r.top, 8) + (Math.min(r.bottom, window.innerHeight - 8) - Math.max(r.top, 8)) / 2 - b.height / 2;
        fotoknop.style.left = Math.round(r.left + r.width / 2 - b.width / 2) + 'px';
        fotoknop.style.top = Math.round(top) + 'px';
    }

    function verbergFotoknop() {
        if (fotoknop) fotoknop.hidden = true;
        if (fotoDoel) fotoDoel.classList.remove('is-foto-hover');
        fotoDoel = null;
    }

    function koppelFotoknop() {
        fotoknop = document.createElement('button');
        fotoknop.type = 'button';
        fotoknop.className = 'mk-builder-fotoknop mk-ui';
        fotoknop.hidden = true;
        fotoknop.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/></svg><span>Foto wijzigen</span>';
        document.body.appendChild(fotoknop);

        fotoknop.addEventListener('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            var doel = fotoDoel;
            verbergFotoknop();
            if (doel) {
                var blok = doel.closest('[data-mk-blok-nr]');
                if (blok) selecteerBlok(blok);
                kiesAfbeelding(doel);
            }
        });
        fotoknop.addEventListener('mouseenter', function () { clearTimeout(fotoTimer); });
        fotoknop.addEventListener('mouseleave', function (e) {
            if (fotoDoel && e.relatedTarget && fotoDoel.contains(e.relatedTarget)) return;
            fotoTimer = setTimeout(verbergFotoknop, 120);
        });

        document.addEventListener('mouseover', function (e) {
            if (geblokkeerd || bezig || sleep) return;
            var img = e.target.closest && e.target.closest('[data-mk-soort="afbeelding"].mk-bewerkbaar');
            if (!img) return;
            clearTimeout(fotoTimer);
            if (fotoDoel === img && !fotoknop.hidden) return;
            if (fotoDoel) fotoDoel.classList.remove('is-foto-hover');
            fotoDoel = img;
            img.classList.add('is-foto-hover');
            plaatsFotoknop();
        });
        document.addEventListener('mouseout', function (e) {
            if (!fotoDoel || !e.target.closest || e.target.closest('[data-mk-soort="afbeelding"].mk-bewerkbaar') !== fotoDoel) return;
            var naar = e.relatedTarget;
            if (naar && (fotoDoel.contains(naar) || fotoknop.contains(naar))) return;
            fotoTimer = setTimeout(verbergFotoknop, 120);
        });
        window.addEventListener('scroll', function () { if (fotoDoel) plaatsFotoknop(); }, { passive: true });
        window.addEventListener('resize', function () { if (fotoDoel) plaatsFotoknop(); });
    }

    // ══ Structuur: verplaatsen, verwijderen, toevoegen ══════

    var blokbalk, knopInstellingen, knopBerichten, naamBlok, knopOmhoog, knopOmlaag, knopVerwijder, knopToevoegen, knopOngedaan, greep, lijn, sleep = null;

    function structuurMag() { return !!cfg.structuurAan && !geblokkeerd; }

    function werkBlokActiesBij() {
        structuurLater();
        if (!blokbalk) return;
        var blok = geselecteerd;
        var metVelden = !!(blok && blok.hasAttribute('data-mk-blok-velden') && (window.acf || cfg.middelen) && cfg.formulier);
        // Is er een kolom of onderdeel gekozen, dan heeft dat zijn eigen handvat (plaatsKeuzeBalk)
        blokbalk.hidden = !blok || geblokkeerd || !!sleep || !!(keuze && keuze.niveau !== 'sectie');
        blokbalk.classList.toggle('is-vast', !!(blok && blok.getAttribute('data-mk-vast')));
        knopInstellingen.hidden = !metVelden;
        knopBerichten.hidden = !metVelden || !cfg.berichten || !blok.getAttribute('data-mk-blok-berichten');
        // Vast blok: label met het aantal pagina's en openen in de editor; anders "Vast blok maken"
        var vastInfo = paneelActies.querySelector('.mk-builder-paneel__vastinfo');
        var vastRef = blok ? blok.getAttribute('data-mk-vast') : null;
        vastInfo.hidden = !vastRef;
        if (vastRef) {
            var n = parseInt(blok.getAttribute('data-mk-vast-aantal') || '1', 10);
            vastInfo.querySelector('.mk-builder-blokbalk__vastlabel').textContent = n === 1 ? 'Vast blok · staat op 1 pagina' : 'Vast blok · staat op ' + n + " pagina's";
            vastInfo.querySelector('[data-actie="vast-editor"]').href = cfg.editorBasis + '?post=' + encodeURIComponent(vastRef) + '&action=edit';
        }
        paneelActies.querySelector('[data-actie="vast-maken"]').hidden = !blok || !!vastRef || !cfg.vast || !structuurMag() || ['mk/breadcrumbs'].indexOf(blok.getAttribute('data-mk-blok-naam')) !== -1 || !blok.getAttribute('data-mk-blok-naam');
        if (sectieKader) sectieKader.classList.toggle('is-vast', !!vastRef);
        // Openen in de editor (bij dit blok)
        var inEditor = paneelActies.querySelector('[data-actie="blok-editor"]');
        inEditor.hidden = !blok || !cfg.editor || !!vastRef;
        if (blok && cfg.editor) inEditor.href = cfg.editor + '&mk_blok=' + encodeURIComponent(blok.getAttribute('data-mk-blok-nr'));
        // Blokken waarvan de inhoud in een eigen instellingenpagina staat (Openingstijden)
        var naarInst = paneelActies.querySelector('[data-actie="naar-instellingen"]');
        var instUrl = blok && cfg.koppelingen && cfg.koppelingen.blokken ? cfg.koppelingen.blokken[blok.getAttribute('data-mk-blok-naam')] : '';
        naarInst.hidden = !instUrl;
        if (instUrl) {
            naarInst.href = instUrl;
            naarInst.setAttribute('data-tip', 'De ' + blok.getAttribute('data-mk-blok-titel').toLowerCase() + ' zelf aanpassen');
        }
        blokbalk.querySelector('.mk-builder-blokbalk__structuur').hidden = !structuurMag();
        if (blok) {
            var nr = nrVan(blok);
            naamBlok.textContent = blok.getAttribute('data-mk-blok-titel');
            knopOmhoog.disabled    = nr === 0 || zitVast(blok, 'move');
            knopOmlaag.disabled    = nr >= aantal - 1 || zitVast(blok, 'move');
            knopVerwijder.disabled = zitVast(blok, 'remove');
            knopVerwijder.setAttribute('data-tip', knopVerwijder.disabled ? 'Dit blok zit vast' : 'Sectie verwijderen');
            knopInstellingen.setAttribute('data-tip', 'Alle instellingen van ' + blok.getAttribute('data-mk-blok-titel'));
            knopOmhoog.setAttribute('data-tip', zitVast(blok, 'move') ? 'Dit blok zit vast' : 'Omhoog');
            knopOmlaag.setAttribute('data-tip', zitVast(blok, 'move') ? 'Dit blok zit vast' : 'Omlaag');
        }
        greep.hidden = !structuurMag() || !blok || zitVast(blok, 'move');
        if (!blokbalk.hidden) plaatsGreep();
        else { plaatsSectie(); plaatsKolomGrepen(); plaatsSectiePlussen(); }
    }

    function maakStructuur() {
        // Blokwerkbalk: op de bovenrand van het gekozen blok
        blokbalk = maak('div', 'mk-builder-blokbalk mk-ui',
            '<button type="button" class="mk-builder-greep" data-tip="Slepen om te verplaatsen" aria-label="Blok slepen">' +
                '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>' +
            '</button>' +
            '<span class="mk-builder-blokbalk__naam"></span>' +
            '<span class="mk-builder-blokbalk__structuur">' +
                '<button type="button" class="mk-builder-ikoon" data-actie="omhoog" data-tip="Omhoog" aria-label="Blok omhoog">' + icoon('omhoog') + '</button>' +
                '<button type="button" class="mk-builder-ikoon" data-actie="omlaag" data-tip="Omlaag" aria-label="Blok omlaag">' + icoon('omlaag') + '</button>' +
                '<button type="button" class="mk-builder-ikoon" data-actie="dupliceer" data-tip="Dupliceren (Ctrl+D)" aria-label="Sectie dupliceren">' + icoon('kopie') + '</button>' +
                '<button type="button" class="mk-builder-ikoon mk-builder-ikoon--gevaar" data-actie="verwijder" data-tip="Sectie verwijderen" aria-label="Sectie verwijderen">' + icoon('weg') + '</button>' +
            '</span>');
        blokbalk.setAttribute('role', 'toolbar');
        blokbalk.setAttribute('aria-label', 'Gekozen blok');
        blokbalk.hidden = true;
        document.body.appendChild(blokbalk);
        greep = blokbalk.querySelector('.mk-builder-greep');
        // De acties van een sectie staan in het paneel (maakPaneel)
        knopInstellingen = paneelActies.querySelector('[data-actie="instellingen"]');
        knopInstellingen.addEventListener('click', openInstellingen);
        knopBerichten = paneelActies.querySelector('[data-actie="berichten"]');
        knopBerichten.addEventListener('click', openBerichten);
        paneelActies.querySelector('[data-actie="vast-maken"]').addEventListener('click', vastMaken);
        // Het blok kan na laden van afbeeldingen e.d. van plek of maat veranderen
        if (window.ResizeObserver) new ResizeObserver(function () { if (geselecteerd) plaatsGreep(); }).observe(document.body);
        naamBlok      = blokbalk.querySelector('.mk-builder-blokbalk__naam');
        knopOmhoog    = blokbalk.querySelector('[data-actie="omhoog"]');
        knopOmlaag    = blokbalk.querySelector('[data-actie="omlaag"]');
        knopVerwijder = blokbalk.querySelector('[data-actie="verwijder"]');
        knopToevoegen = balk.querySelector('[data-actie="toevoegen"]');
        knopOngedaan  = balk.querySelector('[data-actie="ongedaan"]');
        knopOpnieuw   = balk.querySelector('[data-actie="opnieuw"]');
        knopOpnieuw.addEventListener('click', opnieuw);


        sectieKader = maak('div', 'mk-builder-sectie');
        sectieKader.hidden = true;
        sectieKader.setAttribute('aria-hidden', 'true');
        document.body.appendChild(sectieKader);
        koppelAanwijzen();

        lijn = maak('div', 'mk-builder-lijn');
        lijn.hidden = true;
        document.body.appendChild(lijn);

        knopToevoegen.hidden = !structuurMag() || !(cfg.blokken || []).length;

        knopOmhoog.addEventListener('click', function () { verplaats(geselecteerd, nrVan(geselecteerd) - 1); });
        knopOmlaag.addEventListener('click', function () { verplaats(geselecteerd, nrVan(geselecteerd) + 1); });
        knopVerwijder.addEventListener('click', verwijder);
        blokbalk.querySelector('[data-actie="dupliceer"]').addEventListener('click', function () { dupliceerBlok(geselecteerd); });
        knopToevoegen.addEventListener('click', function () { toonInvoegen(); });
        knopOngedaan.addEventListener('click', ongedaan);
        greep.addEventListener('pointerdown', startSlepen);
        window.addEventListener('resize', function () { if (geselecteerd) plaatsGreep(); });
    }

    // Structuurwijziging op de server. Openstaande tekstwijzigingen eerst opslaan.
    // naDom(data): de pagina zelf bijwerken (verplaatsen/verwijderen); lukt dat niet, of is er geen
    // naDom (toevoegen), dan wordt de pagina opnieuw geladen, op dezelfde plek.
    function voerStructuurUit(body, opties) {
        if (bezig || !structuurMag()) return Promise.resolve(false);
        pauzeerAanwijzen();
        var sectieKlaar = null;
        return opslaan().then(function (ok) {
            if (!ok) return false;
            bezig = true;
            werkStatusBij();
            zetStatus(opties.melding || 'Bezig…', 'bezig');
            sectieKlaar = sectieBezig(geselecteerd);
            body.post_id = cfg.postId;
            body.hash = cfg.hash;
            return verstuur(cfg.structuur, body).then(function (data) {
                sectieKlaar();
                cfg.hash = data.hash;
                snelCache = {}; // plekken (index) van blokken zijn veranderd
                if (opties.naDom && opties.naDom(data) !== false) {
                    bezig = false;
                    werkStatusBij();
                    serverStappen = data.ongedaan || serverStappen + 1; serverOpnieuw = 0;
                    werkOngedaanBij();
                    zetStatus(opties.klaar || 'Gelukt.', 'ok');
                    return true;
                }
                bewaarVoorHerladen(data.nr !== null && data.nr !== undefined ? data.nr : null, true, opties.naHerladen);
                window.location.reload();
                return true;
            });
        }).catch(function (err) {
            if (sectieKlaar) sectieKlaar();
            bezig = false;
            werkStatusBij();
            zetStatus(err.message, 'fout');
            return false;
        });
    }

    // Na verplaatsen/verwijderen: volgnummers en plekken in post_content (index) bijwerken.
    // volgorde: per nieuw volgnummer het oude volgnummer (null = weg). Geeft false als dat niet
    // kan (losse HTML op de pagina zonder markering): dan liever opnieuw laden.
    function werkNummersBij(volgorde, indices) {
        var blokken = blokkenOpVolgorde(); // de blokken die er nu (nog) staan, met hun oude nummer
        if (blokken.length !== volgorde.length || indices.length !== volgorde.length) return false;

        var perOudNr = {};
        blokken.forEach(function (b) { perOudNr[nrVan(b)] = b; });
        var veldEls = Array.prototype.slice.call(document.querySelectorAll('[data-mk-blok]'));
        var veldBlok = veldEls.map(function (v) { return v.closest('[data-mk-blok-nr]'); });

        volgorde.forEach(function (oudNr, nieuwNr) {
            var b = perOudNr[oudNr];
            b.setAttribute('data-mk-blok-nr', String(nieuwNr));
            b.setAttribute('data-mk-blok-index', String(indices[nieuwNr]));
        });
        veldEls.forEach(function (v, i) {
            if (veldBlok[i]) v.setAttribute('data-mk-blok', veldBlok[i].getAttribute('data-mk-blok-index'));
        });
        aantal = volgorde.length;
        return true;
    }

    // FLIP: elementen schuiven van hun oude naar hun nieuwe plek
    function meetPlekken() {
        var plekken = new Map();
        blokkenOpVolgorde().forEach(function (b) { plekken.set(b, b.getBoundingClientRect().top); });
        return plekken;
    }

    function animeerVerschuiving(plekken) {
        pauzeerAanwijzen();
        plekken.forEach(function (oudeTop, blok) {
            if (!blok.isConnected) return;
            var verschil = oudeTop - blok.getBoundingClientRect().top;
            if (Math.abs(verschil) < 1) return;
            elementenVan(groepVan(blok)).forEach(function (el) {
                el.style.transition = 'none';
                el.style.transform = 'translateY(' + verschil + 'px)';
            });
        });
        // Twee frames: eerst de oude plek tekenen, dan naar de nieuwe schuiven
        requestAnimationFrame(function () {
            requestAnimationFrame(function () {
                plekken.forEach(function (_, blok) {
                    elementenVan(groepVan(blok)).forEach(function (el) {
                        if (!el.style.transform) return;
                        el.style.transition = 'transform 420ms cubic-bezier(.2, .8, .2, 1)';
                        el.style.transform = '';
                        el.addEventListener('transitionend', function opruimen() {
                            el.style.transition = '';
                            el.removeEventListener('transitionend', opruimen);
                        });
                    });
                });
                setTimeout(function () { if (!blokbalk.hidden) plaatsGreep(); }, 450);
            });
        });
    }

    function verplaats(blok, naar) {
        if (!blok || naar < 0 || naar >= aantal) return;
        var nr = nrVan(blok);
        if (naar === nr) return;
        voerStructuurUit({ actie: 'verplaats', nr: nr, naam: blok.getAttribute('data-mk-blok-naam'), naar: naar }, {
            melding: 'Blok verplaatsen…',
            klaar: 'Verplaatst.',
            naDom: function (data) {
                var volgorde = [];
                for (var i = 0; i < aantal; i++) volgorde.push(i);
                volgorde.splice(naar, 0, volgorde.splice(nr, 1)[0]);
                if (blokkenOpVolgorde().length !== aantal) return false;

                // Plek in de DOM: vóór het blok dat er straks na komt, of na het laatste blok
                var plekken = meetPlekken();
                var groep = groepVan(blok);
                var volgende = naar + 1 < volgorde.length ? blokMetNr(volgorde[naar + 1]) : null;
                var anker = volgende ? groepVan(volgende)[0] : null;
                var ouder = anker ? anker.parentNode : null;
                if (!anker) {
                    // Helemaal onderaan: direct na het blok dat er nu vóór komt
                    var vorige = groepVan(blokMetNr(volgorde[naar - 1]));
                    var eind = vorige[vorige.length - 1];
                    anker = eind.nextSibling;
                    ouder = eind.parentNode;
                }
                groep.forEach(function (n) { ouder.insertBefore(n, anker); });

                if (!werkNummersBij(volgorde, data.indices)) return false;
                animeerVerschuiving(plekken);
                werkBlokActiesBij();
                // Het blok in beeld houden
                var r = blok.getBoundingClientRect();
                if (r.top < 60 || r.top > window.innerHeight - 160) window.scrollBy({ top: r.top - 120, behavior: 'smooth' });
                return true;
            }
        });
    }

    // Een kopie van de sectie direct eronder, daarna gekozen (de pagina laadt opnieuw, op dezelfde
    // plek). Een vast blok: nog een verwijzing naar hetzelfde vaste blok.
    function dupliceerBlok(blok) {
        if (!blok || !structuurMag()) return;
        var titel = blok.getAttribute('data-mk-blok-titel') || 'Blok';
        voerStructuurUit({ actie: 'dupliceer', nr: nrVan(blok), naam: blok.getAttribute('data-mk-blok-naam') }, { melding: titel + ' dupliceren…', naHerladen: titel + ' gedupliceerd. De kopie staat eronder.' });
    }

    // Een kopie van een kolom direct ernaast; de indeling wordt er een met één kolom meer
    // (gelijke delen als die er is). Daarna is de kopie gekozen.
    function dupliceerKolom(blok, lijst, nr) {
        if (!blok || bezig || geblokkeerd) return;
        haalSnel(blok).then(function (data) {
            var info = data.rijen && data.rijen[lijst];
            var aantal = rijenVanBlok(blok).length;
            if (info && info.max && aantal >= info.max) { zetStatus('Er kunnen maximaal ' + info.max + ' kolommen in dit blok.', 'fout'); return; }
            var body = { lijst: lijst, actie: 'dupliceer', rij: nr };
            if ((data.verhoudingen || []).length) {
                var keuzes = verhoudingenVoor(data, aantal + 1);
                if (!keuzes.length) { zetStatus('Er past geen kolom meer bij in dit blok.', 'fout'); return; }
                var gelijk = keuzes.filter(function (k) { return k.waarde.split('-').every(function (d, j, l) { return d === l[0]; }); })[0];
                body.verhouding = (gelijk || keuzes[0]).waarde;
            }
            var label = rijLabel(rijenVanBlok(blok)[nr]) + ' ' + (nr + 1);
            rijActie(blok, body, label + ' gedupliceerd.', function (nieuw) { kiesDeel({ niveau: 'kolom', lijst: lijst, nr: nr + 1 }, nieuw); });
        }).catch(function (err) { zetStatus(err.message, 'fout'); });
    }

    function verwijder() {
        var blok = geselecteerd;
        if (!blok) return;
        var titel = blok.getAttribute('data-mk-blok-titel');
        vraag({
            titel: titel + ' verwijderen?',
            tekst: 'Het blok verdwijnt van deze pagina. Je kunt het daarna meteen ongedaan maken.',
            ja: 'Verwijderen',
            nee: 'Laten staan',
            gevaar: true
        }).then(function (ja) {
            if (!ja) return;
            var nr = nrVan(blok);
            voerStructuurUit({ actie: 'verwijder', nr: nr, naam: blok.getAttribute('data-mk-blok-naam') }, {
                melding: 'Blok verwijderen…',
                klaar: titel + ' verwijderd.',
                naDom: function (data) {
                    if (blokkenOpVolgorde().length !== aantal) return false;
                    var volgorde = [];
                    for (var i = 0; i < aantal; i++) if (i !== nr) volgorde.push(i);

                    var groep = groepVan(blok);
                    elementenVan(groep).forEach(function (el) { el.classList.add('mk-blok-weg'); });
                    selecteerBlok(null);
                    setTimeout(function () {
                        var plekken = meetPlekken();
                        plekken.delete(blok);
                        groep.forEach(function (n) { n.remove(); });
                        werkNummersBij(volgorde, data.indices);
                        animeerVerschuiving(plekken);
                        var volgende = blokMetNr(Math.min(nr, aantal - 1));
                        if (volgende) selecteerBlok(volgende);
                    }, 260);
                    return true;
                }
            });
        });
    }

    // ══ Ongedaan maken ══════════════════════════════════════
    // Twee lagen: eerst de nog niet opgeslagen stappen op deze pagina (tekst, foto, snelle keuzes,
    // berichten), daarna de opgeslagen wijzigingen op de server (opslaan, instellingenvenster,
    // structuur; de laatste tien, een uur lang).

    var lokaal = [];
    var serverStappen = parseInt(cfg.ongedaanStappen, 10) || 0;

    // Opnieuw (Ctrl+Y): wat ongedaan is gemaakt weer terugzetten. Eerst de nog niet opgeslagen
    // stappen (in de browser), daarna de opgeslagen (op de server). Een nieuwe wijziging maakt de
    // lijst leeg.
    var opnieuwLokaal = [];
    var serverOpnieuw = parseInt(cfg.opnieuwStappen, 10) || 0;
    var knopOpnieuw = null;

    function onthoudStap(stap) {
        lokaal.push(stap);
        if (lokaal.length > 50) lokaal.shift();
        opnieuwLokaal = [];
        serverOpnieuw = 0;
        werkOngedaanBij();
    }

    function werkOngedaanBij() {
        if (!knopOngedaan) return;
        knopOngedaan.hidden = geblokkeerd || (!lokaal.length && !serverStappen);
        var tip = lokaal.length ? 'Ongedaan maken (' + lokaal[lokaal.length - 1].label + ')' : 'Laatste opgeslagen wijziging ongedaan maken';
        knopOngedaan.setAttribute('data-tip', tip + ' · Ctrl+Z');
        knopOngedaan.setAttribute('aria-label', tip);
        if (!knopOpnieuw) return;
        knopOpnieuw.hidden = geblokkeerd || (!opnieuwLokaal.length && !serverOpnieuw);
        var tipO = opnieuwLokaal.length ? 'Opnieuw (' + opnieuwLokaal[opnieuwLokaal.length - 1].label + ')' : 'Opnieuw: wat je ongedaan hebt gemaakt terugzetten';
        knopOpnieuw.setAttribute('data-tip', tipO + ' · Ctrl+Y');
        knopOpnieuw.setAttribute('aria-label', tipO);
    }

    // Een snelle keuze zetten (had = er stond een waarde) en het blok bijwerken
    function zetSnelStap(index, naam, had, waarde) {
        var m = snel.get(index) || {};
        if (had) m[naam] = waarde;
        else delete m[naam];
        if (Object.keys(m).length) {
            snel.set(index, m);
            liveVoorbeeld(index, { instellingen: m }).then(herbouwMenu);
        } else {
            snel.delete(index);
            herstelBlok(index);
            herbouwMenu();
        }
        werkStatusBij();
    }

    function ongedaan() {
        if (bezig || geblokkeerd) return;
        // Een veld waarin je nog typt eerst afsluiten: dat wordt zelf een stap
        if (document.activeElement && document.activeElement.matches && document.activeElement.matches('[data-mk-veld]')) document.activeElement.blur();

        while (lokaal.length) {
            var stap = lokaal.pop();
            if (stap.soort === 'veld') {
                if (!stap.el.isConnected) continue; // blok is intussen vernieuwd
                stap.na = toestand(stap.el);
                herstel(stap.el, stap.voor);
                markeer(stap.el);
            } else if (stap.soort === 'snel') {
                var nu = snel.get(stap.index) || {};
                stap.naHad = Object.prototype.hasOwnProperty.call(nu, stap.naam);
                stap.na = nu[stap.naam];
                zetSnelStap(stap.index, stap.naam, stap.had, stap.voor);
            }
            opnieuwLokaal.push(stap);
            werkOngedaanBij();
            zetStatus('Ongedaan gemaakt (' + stap.label + ').', 'ok');
            return;
        }
        werkOngedaanBij();
        if (!serverStappen) return;
        serverStap(cfg.ongedaan, 'Laatste opgeslagen wijziging ongedaan maken?', 'Ongedaan maken', 'Ongedaan maken…', '');
    }

    function opnieuw() {
        if (bezig || geblokkeerd) return;
        if (document.activeElement && document.activeElement.matches && document.activeElement.matches('[data-mk-veld]')) document.activeElement.blur();
        while (opnieuwLokaal.length) {
            var stap = opnieuwLokaal.pop();
            if (stap.soort === 'veld') {
                if (!stap.el.isConnected) continue;
                herstel(stap.el, stap.na);
                markeer(stap.el);
            } else if (stap.soort === 'snel') {
                zetSnelStap(stap.index, stap.naam, stap.naHad, stap.na);
            }
            lokaal.push(stap);
            werkOngedaanBij();
            zetStatus('Opnieuw gedaan (' + stap.label + ').', 'ok');
            return;
        }
        werkOngedaanBij();
        if (!serverOpnieuw) return;
        serverStap(cfg.opnieuw, 'Wijziging opnieuw doen?', 'Opnieuw', 'Opnieuw…', 'Opnieuw gedaan.');
    }

    // Ongedaan maken of opnieuw op de server: daarna laadt de pagina opnieuw, op dezelfde plek
    function serverStap(url, vraagTitel, ja, bezigTekst, klaar) {
        var open = aantalOpen();
        (open ? vraag({
            titel: vraagTitel,
            tekst: 'Je hebt ook wijzigingen die nog niet zijn opgeslagen. Die gaan dan verloren.',
            ja: ja, nee: 'Annuleren', gevaar: true
        }) : Promise.resolve(true)).then(function (akkoord) {
            if (!akkoord) return;
            bezig = true;
            zetStatus(bezigTekst, 'bezig');
            verstuur(url, { post_id: cfg.postId, hash: cfg.hash }).then(function () {
                gewijzigd.clear();
                snel.clear();
                bewaarVoorHerladen(geselecteerd ? nrVan(geselecteerd) : null, false, klaar);
                window.location.reload();
            }).catch(function (err) {
                bezig = false;
                if (url === cfg.opnieuw) serverOpnieuw = 0; else serverStappen = 0;
                werkOngedaanBij();
                werkStatusBij();
                zetStatus(err.message, 'fout');
            });
        });
    }

    // Een open snelmenu of berichtenkeuze opnieuw opbouwen na ongedaan maken
    function herbouwMenu() {
        if (!snelMenu) return;
        var index = snelMenu._index, soort = snelMenu._soort, heropen = snelMenu._heropen;
        sluitSnel();
        if (soort === 'site') return;
        if (heropen) return heropen();
        var blok = blokMetIndex(index);
        if (!blok) return;
        if (soort === 'berichten') toonBerichten(blok);
        else toonSnel(blok);
    }

    // Scrollpositie en selectie bewaren over het herladen heen (per tabblad)
    var opslagSleutel = 'mkBuilderNa:' + cfg.postId;

    function bewaarVoorHerladen(nr, kanOngedaan, melding) {
        try {
            sessionStorage.setItem(opslagSleutel, JSON.stringify({ scroll: window.scrollY, nr: nr, ongedaan: kanOngedaan, melding: melding || '' }));
        } catch (e) {}
    }

    function herstelNaHerladen() {
        var na = null;
        try {
            na = JSON.parse(sessionStorage.getItem(opslagSleutel) || 'null');
            sessionStorage.removeItem(opslagSleutel);
        } catch (e) {}
        if (!na) return;

        window.scrollTo(0, na.scroll || 0);
        if (na.nr !== null && na.nr !== undefined) {
            var blok = blokMetNr(parseInt(na.nr, 10));
            if (blok) {
                selecteerBlok(blok);
                elementenVan(groepVan(blok)).forEach(function (el) { el.classList.add('mk-blok-nieuw'); });
                var r = blok.getBoundingClientRect();
                if (r.top < 60 || r.top > window.innerHeight - 160) window.scrollBy({ top: r.top - 120 });
            }
        }
        if (na.melding) {
            zetStatus(na.melding, 'ok');
        } else if (na.ongedaan && !geblokkeerd) {
            zetStatus('Gelukt. Niet goed? Klik op Ongedaan maken.', 'ok');
        } else {
            zetStatus('Ongedaan gemaakt.', 'ok');
        }
    }

    // ══ Slepen: spookkaart, lijn op de pagina, overzicht aan de zijkant ══

    var STAP = 58; // hoogte + ruimte van een regel in het overzicht (vast: rustig, geen gespring)

    // Blokwerkbalk op de bovenrand van het gekozen blok (half erbuiten, dekt zo weinig mogelijk
    // inhoud af). Scroll je in een hoog blok voorbij die rand, dan blijft hij bovenin beeld staan.
    // Kader van de actieve sectie: boven- en onderlijn over de volle breedte van het scherm
    var sectieKader = null;
    function plaatsSectie() {
        if (!sectieKader) return;
        if (!geselecteerd || geblokkeerd || sleep || !geselecteerd.isConnected) { sectieKader.hidden = true; return; }
        var r = geselecteerd.getBoundingClientRect();
        sectieKader.hidden = false;
        sectieKader.style.top = Math.round(r.top + window.scrollY) + 'px';
        sectieKader.style.height = Math.max(Math.round(r.height), 8) + 'px';
        sectieKader.style.width = paginaBreedte() + 'px';
        sectieKader.style.left = window.scrollX + 'px';
    }

    // Aanwijzen: beweeg je over een sectie, dan krijgt die een dunne lijn met zijn naam. Kiezen
    // doe je met een klik; dan komen de knoppen en het paneel.
    var hoverTimer = null;
    // Na een klik of een structuurwijziging (blok omlaag, verwijderd, ...) schuift de pagina onder een
    // stilstaande muis. Chrome meldt de muis dan boven een ander blok; dat is geen aanwijzen.
    var aanwijzenGepauzeerd = false;
    function pauzeerAanwijzen() { aanwijzenGepauzeerd = true; clearTimeout(hoverTimer); toonAanwijs(null); }

    var aangewezen = null;
    function toonAanwijs(blok) {
        if (!aanwijsKader) return;
        aangewezen = blok && blok !== geselecteerd && blok.isConnected ? blok : null;
        if (!aangewezen) { aanwijsKader.hidden = true; return; }
        var r = aangewezen.getBoundingClientRect();
        aanwijsKader.hidden = false;
        aanwijsKader.style.top = Math.round(r.top + window.scrollY) + 'px';
        aanwijsKader.style.height = Math.max(Math.round(r.height), 8) + 'px';
        aanwijsKader.style.width = paginaBreedte() + 'px';
        aanwijsKader.style.left = window.scrollX + 'px';
        aanwijsKader.querySelector('span').textContent = aangewezen.getAttribute('data-mk-blok-titel') || 'Blok';
    }

    function koppelAanwijzen() {
        aanwijsKader = maak('div', 'mk-builder-aanwijs', '<span></span>');
        aanwijsKader.hidden = true;
        aanwijsKader.setAttribute('aria-hidden', 'true');
        document.body.appendChild(aanwijsKader);

        document.addEventListener('mousemove', function (e) {
            if (aanwijzenGepauzeerd && Math.abs(e.movementX) + Math.abs(e.movementY) > 2) aanwijzenGepauzeerd = false;
        }, { passive: true });
        // Ook naast een sectie (buiten de inhoudsbreedte, bijv. links of rechts van 1400px): de sectie
        // op die hoogte, net als het kader dat over de volle breedte loopt
        var tik = false;
        document.addEventListener('mousemove', function (e) {
            if (tik) return;
            tik = true;
            requestAnimationFrame(function () {
                tik = false;
                if (aanwijzenGepauzeerd || bezig || geblokkeerd || sleep || lade || invoegen_open()) return toonAanwijs(null);
                var doel = doelVan(e);
                if (doel.closest('.mk-ui, .mk-builder-site, header, footer, #wpadminbar, .mk-notification') ||
                    document.querySelector('.mk-builder-dialoog, .mk-builder-menupaneel, .mk-builder-mobiel')) return toonAanwijs(null);
                var blok = doel.closest('[data-mk-blok-nr]') || blokkenOpVolgorde().filter(function (b) {
                    var r = b.getBoundingClientRect();
                    return r.height > 0 && e.clientY >= r.top && e.clientY <= r.bottom;
                })[0];
                toonAanwijs(blok || null);
            });
        }, { passive: true });
        document.addEventListener('mouseleave', function () { toonAanwijs(null); });
        window.addEventListener('scroll', function () { if (aangewezen) toonAanwijs(aangewezen); }, { passive: true });

        // Klik naast een sectie (buiten de inhoudsbreedte): die sectie kiezen
        document.addEventListener('click', function (e) {
            if (!aangewezen || geblokkeerd || sleep || doelVan(e).closest('[data-mk-blok-nr], .mk-ui, .mk-builder-site, header, footer, #wpadminbar, a, button, input')) return;
            kiesDeel({ niveau: 'sectie' }, aangewezen);
        });
    }

    function plaatsGreep() {
        plaatsSectie();
        plaatsKolomGrepen();
        plaatsRuimteBanden();
        plaatsSectiePlussen();
        if (!geselecteerd || !blokbalk) return;
        var r = geselecteerd.getBoundingClientRect();
        var h = blokbalk.offsetHeight;
        var adminbalk = bovenrand();
        var y = r.top - h - 6;                                   // net boven het blok
        if (y < adminbalk + 8 && r.bottom > adminbalk + h + 24) y = adminbalk + 8; // vast bovenin beeld
        blokbalk.style.top  = (y + window.scrollY) + 'px';
        blokbalk.style.left = (inhoudLinks(r) + window.scrollX) + 'px';
        plaatsSnel();
    }

    // Linkerkant voor knoppen bij een blok: de rand van het blok, maar nooit buiten de gewone
    // inhoudsbreedte van de website (bijv. 1400px), zodat niets bij een blok over de volle
    // breedte tegen de rand van het scherm of erbuiten valt.
    function inhoudLinks(r) {
        var vw = paginaBreedte();
        var inhoud = Math.min(cfg.inhoudBreedte || 1400, vw);
        var rand = Math.max((vw - inhoud) / 2, 0) + 12;
        var links = Math.max(r.left + 12, rand);
        var breed = blokbalk ? blokbalk.offsetWidth : 0;
        return Math.round(Math.max(Math.min(links, vw - rand - breed), 12));
    }

    window.addEventListener('scroll', function () {
        if (blokbalk && geselecteerd) requestAnimationFrame(plaatsGreep);
    }, { passive: true });

    // Verkleinde, levende kopie van het blok in de spookkaart
    function maakSpook(blok) {
        var spook = maak('div', 'mk-builder-spook mk-ui',
            '<div class="mk-builder-spook__kop"><span aria-hidden="true">&#10303;</span> <strong></strong></div>' +
            '<div class="mk-builder-spook__voorbeeld"></div>');
        spook.querySelector('strong').textContent = blok.getAttribute('data-mk-blok-titel');
        var breedte = 300, echt = Math.max(blok.offsetWidth, 1);
        var kopie = blok.cloneNode(true);
        kopie.removeAttribute('id');
        kopie.querySelectorAll('[id]').forEach(function (n) { n.removeAttribute('id'); });
        kopie.querySelectorAll('iframe, video, script, noscript').forEach(function (n) { n.remove(); });
        kopie.classList.remove('mk-blok-geselecteerd');
        kopie.style.width = echt + 'px';
        kopie.style.transform = 'scale(' + (breedte / echt) + ')';
        kopie.style.transformOrigin = 'top left';
        kopie.style.margin = '0';
        var voorbeeld = spook.querySelector('.mk-builder-spook__voorbeeld');
        voorbeeld.style.height = Math.min(170, Math.round(blok.offsetHeight * breedte / echt)) + 'px';
        voorbeeld.appendChild(kopie);
        document.body.appendChild(spook);
        requestAnimationFrame(function () { spook.classList.add('is-zichtbaar'); });
        return spook;
    }

    // Overzicht van alle secties aan de zijkant; het gesleepte blok schuift live mee
    function maakOverzicht(sleepNr) {
        var paneel = maak('div', 'mk-builder-overzicht mk-ui',
            '<div class="mk-builder-overzicht__kop">Secties op deze pagina<span>Sleep hierheen of naar een plek op de pagina</span></div>' +
            '<ol class="mk-builder-overzicht__lijst"></ol>');
        var lijst = paneel.querySelector('ol');
        var items = [];
        for (var nr = 0; nr < aantal; nr++) {
            var blok = blokMetNr(nr);
            var li = maak('li', 'mk-builder-overzicht__item' + (nr === sleepNr ? ' is-gesleept' : '') + (blok && zitVast(blok, 'move') ? ' is-vast' : ''),
                '<span class="mk-builder-overzicht__nr"></span><span class="mk-builder-overzicht__titel"></span><span class="mk-builder-overzicht__tekst"></span>');
            li.children[1].textContent = blok ? blok.getAttribute('data-mk-blok-titel') : 'Losse HTML';
            li.children[2].textContent = blok ? samenvatting(blok) : '';
            lijst.appendChild(li);
            items.push({ nr: nr, li: li, blok: blok });
        }
        lijst.style.height = (aantal * STAP) + 'px';
        document.body.appendChild(paneel);
        requestAnimationFrame(function () { paneel.classList.add('is-open'); });
        return { paneel: paneel, lijst: lijst, items: items };
    }

    // Toon de volgorde zoals hij wordt als het blok op plek k komt (k = plek tussen de andere blokken)
    function toonVolgorde(k) {
        var ov = sleep.overzicht, pos = 0;
        ov.items.forEach(function (it) {
            if (it.nr === sleep.nr) return;
            if (pos === k) pos++;
            it.li.style.transform = 'translateY(' + (pos * STAP) + 'px)';
            it.li.children[0].textContent = String(pos + 1);
            pos++;
        });
        var gesleept = ov.items[sleep.nr];
        gesleept.li.style.transform = 'translateY(' + (k * STAP) + 'px)';
        gesleept.li.children[0].textContent = String(k + 1);
    }

    function startSlepen(e) {
        if (!geselecteerd || bezig || !structuurMag()) return;
        e.preventDefault();
        greep.setPointerCapture(e.pointerId);
        var blok = geselecteerd;
        var nr = nrVan(blok);
        sleep = {
            blok: blok, nr: nr, k: nr, x: e.clientX, y: e.clientY, timer: null,
            anderen: blokkenOpVolgorde().filter(function (b) { return b !== blok; }),
            spook: maakSpook(blok),
            overzicht: maakOverzicht(nr),
            groep: elementenVan(groepVan(blok))
        };
        sleep.groep.forEach(function (el) { el.classList.add('mk-blok-bron'); });
        document.documentElement.classList.add('mk-builder-slepen');
        blokbalk.classList.add('is-slepen');
        greep.addEventListener('pointermove', beweegSlepen);
        greep.addEventListener('pointerup', stopSlepen);
        greep.addEventListener('pointercancel', annuleerSlepen);
        document.addEventListener('keydown', escTijdensSlepen);
        toonVolgorde(nr);
        // Automatisch scrollen bij de boven- en onderrand (niet boven het overzicht)
        sleep.timer = setInterval(function () {
            if (!sleep || boveOverzicht()) return;
            if (sleep.y < 70) window.scrollBy(0, -18);
            else if (sleep.y > window.innerHeight - 110) window.scrollBy(0, 18);
            else return;
            bepaalPlek();
        }, 30);
        beweegSlepen(e);
    }

    function boveOverzicht() {
        var r = sleep.overzicht.paneel.getBoundingClientRect();
        return sleep.x >= r.left && sleep.x <= r.right && sleep.y >= r.top && sleep.y <= r.bottom;
    }

    function beweegSlepen(e) {
        if (!sleep) return;
        sleep.x = e.clientX;
        sleep.y = e.clientY;
        sleep.spook.style.transform = 'translate(' + (e.clientX + 18) + 'px, ' + (e.clientY + 14) + 'px) rotate(-1.5deg)';
        bepaalPlek();
    }

    // k: de plek van het blok tussen de andere blokken (0 = bovenaan)
    function bepaalPlek() {
        var k;
        if (boveOverzicht()) {
            // In het overzicht: vaste regelhoogte, dus rustig te bepalen
            var top = sleep.overzicht.lijst.getBoundingClientRect().top;
            k = Math.round((sleep.y - top - STAP / 2) / STAP);
        } else {
            k = sleep.anderen.length;
            for (var i = 0; i < sleep.anderen.length; i++) {
                var r = sleep.anderen[i].getBoundingClientRect();
                if (sleep.y < r.top + r.height / 2) { k = i; break; }
            }
            // Losse HTML (zonder markering) telt ook mee: k is de plek in alle blokken
            k = k < sleep.anderen.length ? nrZonder(nrVan(sleep.anderen[k])) : aantal - 1;
        }
        k = Math.max(0, Math.min(aantal - 1, k));
        if (k === sleep.k && !lijn.hidden) return;
        sleep.k = k;
        toonVolgorde(k);
        toonLijnVoor(k);
    }

    // Volgnummer van een blok als het gesleepte blok er niet tussen zou staan
    function nrZonder(nr) { return nr > sleep.nr ? nr - 1 : nr; }

    // Lijn op de pagina waar het blok terechtkomt; bij slepen in het overzicht scrolt de pagina mee
    function toonLijnVoor(k) {
        var zelfde = k === sleep.nr;
        var anderNr = k >= sleep.nr ? k + 1 : k; // het blok waar het vóór komt (oude nummering)
        var doel = anderNr < aantal ? blokMetNr(anderNr) : null;
        var y;
        if (doel) {
            y = doel.getBoundingClientRect().top;
        } else {
            var laatste = blokMetNr(aantal - 1 === sleep.nr ? aantal - 2 : aantal - 1);
            y = laatste ? laatste.getBoundingClientRect().bottom : null;
        }
        if (y === null) { lijn.hidden = true; return; }
        lijn.hidden = false;
        lijn.classList.toggle('is-zelfde', zelfde);
        lijn.style.transform = 'translateY(' + (y - 2) + 'px)';
        if (boveOverzicht() && (y < 80 || y > window.innerHeight - 140)) {
            window.scrollBy({ top: y - window.innerHeight / 2, behavior: 'smooth' });
        }
    }

    function escTijdensSlepen(e) { if (e.key === 'Escape') annuleerSlepen(); }

    function ruimSlepenOp() {
        var s = sleep;
        sleep = null;
        clearInterval(s.timer);
        lijn.hidden = true;
        document.documentElement.classList.remove('mk-builder-slepen');
        blokbalk.classList.remove('is-slepen');
        s.groep.forEach(function (el) { el.classList.remove('mk-blok-bron'); });
        greep.removeEventListener('pointermove', beweegSlepen);
        greep.removeEventListener('pointerup', stopSlepen);
        greep.removeEventListener('pointercancel', annuleerSlepen);
        document.removeEventListener('keydown', escTijdensSlepen);
        s.spook.classList.remove('is-zichtbaar');
        s.overzicht.paneel.classList.remove('is-open');
        setTimeout(function () { s.spook.remove(); s.overzicht.paneel.remove(); }, 260);
        return s;
    }

    function annuleerSlepen() {
        if (sleep) ruimSlepenOp();
        plaatsGreep();
    }

    function stopSlepen() {
        if (!sleep) return;
        var s = ruimSlepenOp();
        if (s.k !== s.nr) verplaats(s.blok, s.k);
        else plaatsGreep();
    }

    // ══ Alle instellingen van een blok: ACF-velden in een zijpaneel ══
    // Hetzelfde formulier als in de editor (zie inc/builder/formulier.php). Na opslaan wordt de
    // pagina opnieuw geladen: het blok rendert op de server met de nieuwe instellingen.

    var lade = null;

    function openInstellingen() {
        var blok = geselecteerd;
        if (!blok || bezig || geblokkeerd || lade) return;
        // Eerst openstaande tekstwijzigingen opslaan: het formulier toont de opgeslagen inhoud
        bewaarVoor(blok).then(function (ok) { if (ok) toonLade(blok); });
    }

    // site: Website-instellingen (logo, bedrijfsgegevens, socials) in hetzelfde venster, voor de
    // hele website; zonder voorbeeld, los opgeslagen (site.php)
    function toonLade(blok, site, startOnderdeel) {
        var nr = site ? null : nrVan(blok), naam = site ? '' : blok.getAttribute('data-mk-blok-naam');
        var ladeBron = site ? null : bron(blok);
        // Zelfde opbouw en klassen als het blokvenster in de editor (.acf-block-form-modal.mk-bv,
        // mk-bv__head, mk-bv__foot): dezelfde styling uit editor-blocks.css en hulp uit editor-blocks.js
        lade = maak('div', 'mk-builder-lade',
            '<div class="mk-builder-lade__paneel acf-block-form-modal mk-bv" role="dialog" aria-modal="true">' +
                '<div class="mk-bv__head">' +
                    '<span class="mk-bv__icon" aria-hidden="true"><span class="dashicons dashicons-block-default"></span></span>' +
                    '<div class="mk-bv__titles"><div class="mk-bv__title mk-builder-lade__titel"></div><div class="mk-bv__sub"></div></div>' +
                    '<button type="button" class="mk-bv__close mk-builder-lade__sluit" data-actie="sluit" aria-label="Sluiten">' +
                        '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>' +
                    '</button>' +
                '</div>' +
                '<div class="mk-builder-lade__midden">' +
                    '<nav class="mk-onderdelen" aria-label="Onderdelen van het blok"></nav>' +
                    '<div class="mk-builder-lade__inhoud">' + skelet('formulier') + '</div>' +
                '</div>' +
                '<div class="mk-bv__foot mk-ui">' +
                    '<span class="mk-builder-lade__melding" aria-live="polite">Opslaan zet je wijzigingen meteen op de website.</span>' +
                    '<button type="button" class="mk-btn mk-btn--secondary" data-actie="sluit">Annuleren</button>' +
                    '<button type="button" class="mk-bv__done" data-actie="bewaar" disabled>Opslaan</button>' +
                '</div>' +
            '</div>');
        lade.querySelector('.mk-builder-lade__titel').textContent = site ? 'Website-instellingen' : blok.getAttribute('data-mk-blok-titel');
        lade._nr = nr;
        lade._naam = naam;
        lade._index = site ? null : blok.getAttribute('data-mk-blok-index');
        lade._site = !!site;
        lade._bron = ladeBron;
        lade._start = startOnderdeel || '';
        if (ladeBron && ladeBron.vast) {
            lade.classList.add('is-vast');
            var vm = vastMelding(blok);
            var paneel = lade.querySelector('.mk-builder-lade__paneel');
            paneel.insertBefore(vm, lade.querySelector('.mk-builder-lade__midden'));
            lade.querySelector('.mk-builder-lade__melding').textContent = 'Vast blok: opslaan verandert het op ' + paginasTekst(ladeBron.aantal) + '.';
            lade.querySelector('[data-actie="bewaar"]').textContent = ladeBron.aantal === 1 ? 'Opslaan in vast blok' : 'Opslaan voor alle ' + ladeBron.aantal + " pagina's";
        }
        if (site) {
            lade.querySelector('.mk-builder-lade__melding').textContent = 'Geldt voor de hele website: logo, bedrijfsgegevens en socials staan op elke pagina.';
            lade.querySelector('[data-actie="bewaar"]').textContent = 'Opslaan voor de hele website';
        }
        lade._gewijzigd = false;
        document.body.appendChild(lade);
        document.documentElement.classList.add('mk-builder-lade-open');
        requestAnimationFrame(function () { lade.classList.add('is-open'); });

        lade.addEventListener('mousedown', function (e) { if (e.target === lade) sluitLade(); });
        lade.addEventListener('click', function (e) {
            if (e.target.closest('[data-actie="sluit"]')) sluitLade();
            else if (e.target.closest('[data-actie="bewaar"]')) bewaarLade();
        });
        lade.addEventListener('keydown', function (e) {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            sluitLade();
        });

        var url = site ? cfg.site.site : cfg.formulier + (cfg.formulier.indexOf('?') === -1 ? '?' : '&') + bronQuery(blok);
        // Formulier en het zware deel (ACF) tegelijk ophalen
        var formulier = serverFetch(url);
        Promise.all([formulier, laadMiddelen()]).then(function (r) { return r[0]; })
            .then(function (res) {
                return res.json().then(function (data) {
                    if (!res.ok) throw new Error(data.message || 'Laden is niet gelukt.');
                    return data;
                });
            })
            .then(function (data) {
                if (!lade) return;
                var inhoud = lade.querySelector('.mk-builder-lade__inhoud');
                if (data.leeg || !data.html) {
                    inhoud.innerHTML = '<p class="mk-builder-lade__leeg">Dit blok heeft geen instellingen.</p>';
                    return;
                }
                vulKop(data);
                inhoud.innerHTML = data.html;
                lade._prefix = data.prefix;
                // ACF de velden laten opstarten (herhalende lijsten, afbeeldingen, kleuren, editor)
                window.acf.doAction('append', window.jQuery(inhoud));
                // Zijbalk pas als editor-blocks.js de velden heeft ingedeeld (kolomkoppen, groepen)
                setTimeout(maakOnderdelen, 150);
                // Live voorbeeld bovenin; elke wijziging zie je meteen, ook op de pagina zelf
                var pagBlok = lade._site ? null : blokMetIndex(lade._index);
                if (pagBlok && cfg.voorbeeld) {
                    lade._voorbeeld = maakLadeVoorbeeld(pagBlok);
                    inhoud.insertBefore(lade._voorbeeld, inhoud.firstChild);
                    schaalLadeVoorbeeld(lade._voorbeeld); // pas nu is de breedte van het vak bekend
                    inhoud.addEventListener('change', planLadeVoorbeeld);
                    // ACF (o.a. de kleurkiezer) meldt wijzigingen via jQuery; die bereiken addEventListener niet
                    if (window.jQuery) jQuery(inhoud).on('change', planLadeVoorbeeld);
                    inhoud.addEventListener('input', planLadeVoorbeeld);
                    inhoud.addEventListener('click', function (e) {
                        if (e.target.closest('[data-event="add-row"], [data-event="remove-row"], [data-event="duplicate-row"], .mk-kolommen-ratio, [data-name="verhouding"]')) planLadeVoorbeeld();
                    });
                }
                lade.querySelector('[data-actie="bewaar"]').disabled = false;
                var markeerLade = function () { if (lade) lade._gewijzigd = true; };
                inhoud.addEventListener('input', markeerLade);
                inhoud.addEventListener('change', markeerLade);
                inhoud.addEventListener('click', function (e) {
                    // Rij toevoegen, verwijderen of dupliceren is een wijziging; in- of uitklappen niet
                    if (e.target.closest('[data-event="add-row"], [data-event="remove-row"], [data-event="duplicate-row"]')) markeerLade();
                });
            })
            .catch(function (err) {
                if (!lade) return;
                var inhoud = lade.querySelector('.mk-builder-lade__inhoud');
                inhoud.innerHTML = '';
                var p = maak('p', 'mk-builder-lade__fout');
                p.textContent = err.message;
                inhoud.appendChild(p);
            });
    }

    // Kop zoals in de editor: icoon, naam en "Mediakanjers-blok · uitleg"
    function vulKop(data) {
        if (!lade) return;
        var icoon = lade.querySelector('.mk-bv__icon .dashicons');
        if (data.icoon && /^[a-z0-9-]+$/.test(data.icoon)) icoon.className = 'dashicons dashicons-' + data.icoon;
        if (data.titel) lade.querySelector('.mk-bv__title').textContent = data.titel;
        var sub = lade.querySelector('.mk-bv__sub');
        sub.textContent = data.sub || '';
        if (data.docs && window.mkHelpOpen) {
            sub.appendChild(document.createTextNode(' · '));
            var link = maak('button', 'mk-bv__docs');
            link.type = 'button';
            link.textContent = 'uitleg';
            link.addEventListener('click', function () { window.mkHelpOpen(data.docs, data.titel, link); });
            sub.appendChild(link);
        }
    }

    function bewaarLade() {
        if (!lade || !lade._prefix || bezig) return;
        var melding = lade.querySelector('.mk-builder-lade__melding');
        var bewaar = lade.querySelector('[data-actie="bewaar"]');
        // Editors (bijv. WYSIWYG) hun inhoud laten wegschrijven naar het formulier
        if (window.tinyMCE && window.tinyMCE.triggerSave) window.tinyMCE.triggerSave();
        var waarden = window.acf.serialize(window.jQuery(lade.querySelector('.mk-builder-lade__inhoud .acf-block-fields')), lade._prefix);

        bezig = true;
        bewaar.disabled = true;
        melding.className = 'mk-builder-lade__melding';
        melding.textContent = 'Bezig met opslaan…';
        var ladeKlaar = knopBezig(bewaar);
        var site = lade._site;
        var lb = lade._bron;
        (site ? verstuur(cfg.site.site, { velden: waarden }) : verstuur(cfg.velden, { post_id: lb.post, hash: lb.vast ? vastHash(lb.ref) : cfg.hash, nr: lb.nr, naam: lb.naam, velden: waarden }))
            .then(function () {
                ladeKlaar(true, true);
                lade._gewijzigd = false;
                bewaarVoorHerladen(site ? null : lade._nr, false, site ? 'Website-instellingen opgeslagen, voor de hele website.' : lb.vast ? 'Vast blok opgeslagen: aangepast op ' + paginasTekst(lb.aantal) + '.' : 'Instellingen opgeslagen.');
                window.location.reload();
            })
            .catch(function (err) {
                ladeKlaar(false);
                bezig = false;
                bewaar.disabled = false;
                melding.className = 'mk-builder-lade__melding is-fout';
                var fouten = (err.data && err.data.fouten) || [];
                melding.textContent = fouten.length > 1 ? 'Niet alle velden zijn goed ingevuld (' + fouten.length + ').' : err.message;
                toonVeldfouten(fouten);
            });
    }

    // Fouten van de server bij het veld zelf tonen, zoals ACF dat in de editor doet
    function toonVeldfouten(fouten) {
        if (!lade || !window.acf) return;
        var inhoud = lade.querySelector('.mk-builder-lade__inhoud');
        inhoud.querySelectorAll('.acf-field.acf-error').forEach(function (el) {
            var veld = window.acf.getField(window.jQuery(el));
            if (veld && veld.removeError) veld.removeError();
        });
        var eerste = null;
        fouten.forEach(function (f) {
            if (!f || !f.input) return;
            var naam = String(f.input).replace(/^acf/, lade._prefix);
            var invoer = Array.prototype.slice.call(inhoud.querySelectorAll('[name]')).filter(function (el) {
                return el.name === naam || el.name.indexOf(naam + '[') === 0;
            })[0];
            var veldEl = invoer && invoer.closest('.acf-field');
            if (!veldEl) return;
            var veld = window.acf.getField(window.jQuery(veldEl));
            if (veld && veld.showError) veld.showError(f.message);
            if (!eerste) eerste = veldEl;
        });
        if (eerste) eerste.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }

    function sluitLade(zonderVragen) {
        if (!lade) return;
        if (lade._gewijzigd && zonderVragen !== true) {
            vraag({ titel: 'Wijzigingen weggooien?', tekst: 'Je hebt instellingen aangepast die nog niet zijn opgeslagen.', ja: 'Weggooien', nee: 'Verder bewerken', gevaar: true })
                .then(function (ja) { if (ja) sluitLade(true); });
            return;
        }
        var oud = lade;
        lade = null;
        clearTimeout(ladeTimer);
        // Niet opgeslagen: het blok op de pagina terug zoals het was
        if (oud._vervangen) herstelBlok(oud._index);
        if (window.acf) window.acf.doAction('remove', window.jQuery(oud.querySelector('.mk-builder-lade__inhoud')));
        oud.classList.remove('is-open');
        document.documentElement.classList.remove('mk-builder-lade-open');
        setTimeout(function () { oud.remove(); }, 280);
        if (knopInstellingen) knopInstellingen.focus();
    }

    // ══ Onderdelen: zijbalk in het instellingenvenster ══════
    // Links de onderdelen van het blok, rechts alleen de velden van het gekozen onderdeel.
    // Tabbladen van ACF worden onderdelen; een herhalende lijst met meerdere velden per rij
    // (zoals de kolommen) krijgt per rij een eigen onderdeel. ACF blijft alles zelf beheren:
    // de zijbalk klikt het echte tabblad aan en toont alleen het gekozen deel.

    function maakOnderdelen() {
        if (!lade) return;
        var paneel = lade.querySelector('.mk-builder-lade__paneel');
        var velden = lade.querySelector('.mk-builder-lade__inhoud .acf-block-fields');
        if (!velden) return;

        // Tabbladen (in volgorde) en de velden die erbij horen
        var tabVelden = Array.prototype.slice.call(velden.querySelectorAll(':scope > .acf-field-tab'));
        var tabKnoppen = Array.prototype.slice.call(velden.querySelectorAll(':scope > .acf-tab-wrap .acf-tab-button'));

        // Herhalende lijsten om te splitsen: meer dan twee velden per rij
        var lijsten = Array.prototype.slice.call(velden.querySelectorAll(':scope > .acf-field-repeater')).filter(function (veld) {
            var rij = veld.querySelector('.acf-row:not(.acf-clone)') || veld.querySelector('.acf-row.acf-clone');
            // Ook velden die editor-blocks.js in groepen heeft gezet (.mk-type-group) tellen mee
            return rij && rij.querySelectorAll(':scope > td.acf-fields .acf-field').length > 2;
        });

        var secties = [];
        function tabVan(el) {
            var tab = null;
            tabVelden.forEach(function (t) {
                if (t.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) tab = t;
            });
            return tab ? tabVelden.indexOf(tab) : -1;
        }

        var aantalTabs = Math.max(tabKnoppen.length, 1);
        for (var t = 0; t < aantalTabs; t++) {
            var knop = tabKnoppen[t] || null;
            var lijst = lijsten.filter(function (l) { return tabKnoppen.length ? tabVan(l) === t : true; })[0] || null;
            secties.push({ soort: 'tab', tab: t, knop: knop, lijst: lijst, label: lijst ? 'Indeling' : (knop ? knop.textContent.trim() : 'Instellingen') });
            if (lijst) secties.push({ soort: 'rijen', tab: t, knop: knop, lijst: lijst });
        }

        // Alleen een zijbalk als er iets te kiezen valt
        var nodig = tabKnoppen.length > 1 || lijsten.length > 0;
        paneel.classList.toggle('mk-met-onderdelen', nodig);
        if (!nodig) return;

        lijsten.forEach(function (l) { l.classList.add('mk-gesplitst'); });
        velden.classList.add('mk-onderdelen-actief');

        var nav = lade.querySelector('.mk-onderdelen');
        lade._onderdelen = { secties: secties, velden: velden, nav: nav, actief: null };

        nav.addEventListener('click', function (e) {
            var knop = e.target.closest('[data-onderdeel]');
            if (knop) return kiesOnderdeel(knop.getAttribute('data-onderdeel'));
            var nieuw = e.target.closest('[data-nieuw]');
            if (nieuw) voegRijToe(secties[parseInt(nieuw.getAttribute('data-nieuw'), 10)].lijst);
        });

        // De zijbalk bijwerken als rijen veranderen (toevoegen, verwijderen, slepen, inhoud kiezen)
        var bijwerken = null;
        var plan = function () {
            clearTimeout(bijwerken);
            bijwerken = setTimeout(tekenOnderdelen, 80);
        };
        new MutationObserver(plan).observe(velden, { childList: true, subtree: true });
        velden.addEventListener('change', plan);

        tekenOnderdelen();
        var start = 0;
        if (lade._start) secties.forEach(function (sec, i) { if (sec.soort === 'tab' && sec.label === lade._start && !start) start = i; });
        kiesOnderdeel(String(start));
    }

    function rijenVan(lijst) {
        return Array.prototype.slice.call(lijst.querySelectorAll(':scope > .acf-input > .acf-repeater > .acf-table > tbody > .acf-row:not(.acf-clone)'));
    }

    // Enkelvoud voor de rijen, uit de knop van ACF ("Kolom toevoegen" → "Kolom")
    function rijNaam(lijst) {
        var knop = lijst.querySelector('.acf-repeater-add-row');
        var tekst = knop ? knop.textContent.trim() : '';
        tekst = tekst.replace(/\s*toevoegen$/i, '').replace(/^add\s+/i, '').trim();
        return tekst || 'Rij';
    }

    function rijSamenvatting(rij) {
        var kop = rij.querySelector('.mk-col-head__sum');
        if (kop && kop.textContent.trim()) return kop.textContent.trim();
        var invoer = rij.querySelector('input[type="text"]');
        return invoer && invoer.value ? invoer.value : '';
    }

    function tekenOnderdelen() {
        if (!lade || !lade._onderdelen) return;
        var o = lade._onderdelen;
        var html = '';
        o.secties.forEach(function (s, i) {
            if (s.soort === 'tab') {
                html += '<button type="button" class="mk-onderdeel" data-onderdeel="' + i + '"><span class="mk-onderdeel__titel"></span></button>';
                return;
            }
            var naam = rijNaam(s.lijst);
            rijenVan(s.lijst).forEach(function (rij, r) {
                var breedte = rij.querySelector('.mk-col-head__width');
                html += '<button type="button" class="mk-onderdeel mk-onderdeel--rij' + (rij.classList.contains('mk-row--excess') ? ' is-teveel' : '') + '" data-onderdeel="' + i + ':' + r + '">' +
                    '<span class="mk-onderdeel__nr">' + (r + 1) + '</span>' +
                    '<span class="mk-onderdeel__titel"></span>' +
                    '<span class="mk-onderdeel__sub"></span>' +
                    (breedte && breedte.textContent ? '<span class="mk-onderdeel__breedte"></span>' : '') +
                    '</button>';
            });
            var toevoegen = s.lijst.querySelector('.acf-repeater-add-row');
            html += '<button type="button" class="mk-onderdeel-nieuw' + (toevoegen && toevoegen.classList.contains('disabled') ? ' is-uit' : '') + '" data-nieuw="' + i + '"><span aria-hidden="true">+</span> </button>';
        });
        o.nav.innerHTML = '<div class="mk-onderdelen__kop">Onderdelen</div>' + html;

        // Teksten veilig invullen (geen HTML uit de velden)
        o.secties.forEach(function (s, i) {
            if (s.soort === 'tab') {
                o.nav.querySelector('[data-onderdeel="' + i + '"] .mk-onderdeel__titel').textContent = s.label;
                return;
            }
            var naam = rijNaam(s.lijst);
            rijenVan(s.lijst).forEach(function (rij, r) {
                var knop = o.nav.querySelector('[data-onderdeel="' + i + ':' + r + '"]');
                knop.querySelector('.mk-onderdeel__titel').textContent = naam + ' ' + (r + 1);
                knop.querySelector('.mk-onderdeel__sub').textContent = rijSamenvatting(rij);
                var breedte = rij.querySelector('.mk-col-head__width');
                if (breedte && knop.querySelector('.mk-onderdeel__breedte')) knop.querySelector('.mk-onderdeel__breedte').textContent = breedte.textContent;
            });
            var nieuw = o.nav.querySelector('[data-nieuw="' + i + '"]');
            nieuw.appendChild(document.createTextNode(naam + ' toevoegen'));
            var toevoegen = s.lijst.querySelector('.acf-repeater-add-row');
            if (toevoegen && toevoegen.classList.contains('disabled')) nieuw.title = 'Het maximum voor deze indeling is bereikt. Kies bij Indeling een andere verhouding.';
        });

        // De actieve keuze opnieuw markeren (rijnummer kan verschoven zijn)
        if (o.actief !== null) {
            var actief = o.nav.querySelector('[data-onderdeel="' + o.actief + '"]');
            if (actief) actief.classList.add('is-actief');
            else kiesOnderdeel('0');
        }
    }

    function kiesOnderdeel(sleutel) {
        if (!lade || !lade._onderdelen) return;
        var o = lade._onderdelen;
        var delen = String(sleutel).split(':');
        var sectie = o.secties[parseInt(delen[0], 10)];
        if (!sectie) return;

        // Eerst het juiste tabblad van ACF openen
        if (sectie.knop && !sectie.knop.closest('li').classList.contains('active')) sectie.knop.click();

        // Zelf per tabblad tonen/verbergen, op volgorde in de DOM: editor-blocks.js zet velden in
        // groepen (.mk-type-group) nadat ACF de tabbladen heeft ingedeeld, waardoor ACF's eigen
        // verbergen daar niet meer klopt. Alles vóór het eerste tabblad (zoals het voorbeeld van de
        // kolomverdeling) blijft altijd zichtbaar.
        var tabNr = -1;
        Array.prototype.forEach.call(o.velden.children, function (el) {
            if (el.classList.contains('acf-field-tab')) {
                tabNr++;
                return;
            }
            el.classList.toggle('mk-tab-verborgen', tabNr > -1 && sectie.knop && tabNr !== sectie.tab);
        });

        o.velden.classList.remove('mk-weergave-basis', 'mk-weergave-rij');
        o.velden.querySelectorAll('.mk-rij-actief').forEach(function (r) { r.classList.remove('mk-rij-actief'); });

        if (sectie.soort === 'tab') {
            if (sectie.lijst) o.velden.classList.add('mk-weergave-basis');
        } else {
            var rij = rijenVan(sectie.lijst)[parseInt(delen[1], 10)];
            if (!rij) return kiesOnderdeel(String(o.secties.indexOf(sectie) - 1));
            o.velden.classList.add('mk-weergave-rij');
            rij.classList.add('mk-rij-actief');
            // Een ingeklapte rij openklappen
            if (rij.classList.contains('-collapsed')) {
                var klap = rij.querySelector(':scope > .acf-row-handle.order [data-event="collapse-row"]');
                if (klap) klap.click();
            }
        }

        o.actief = sleutel;
        o.nav.querySelectorAll('.is-actief').forEach(function (k) { k.classList.remove('is-actief'); });
        var knop = o.nav.querySelector('[data-onderdeel="' + sleutel + '"]');
        if (knop) knop.classList.add('is-actief');
        lade.querySelector('.mk-builder-lade__inhoud').scrollTop = 0;
    }

    // Rij toevoegen via de knop van ACF zelf (dan gelden dezelfde regels als in de editor)
    function voegRijToe(lijst) {
        var knop = lijst.querySelector('.acf-repeater-add-row');
        if (!knop || knop.classList.contains('disabled')) return;
        var voor = rijenVan(lijst).length;
        knop.click();
        setTimeout(function () {
            var rijen = rijenVan(lijst);
            if (rijen.length <= voor) return;
            tekenOnderdelen();
            var o = lade._onderdelen;
            var s = o.secties.filter(function (x) { return x.soort === 'rijen' && x.lijst === lijst; })[0];
            kiesOnderdeel(o.secties.indexOf(s) + ':' + (rijen.length - 1));
            if (lade) lade._gewijzigd = true;
        }, 120);
    }

    // ══ Live: blokken vernieuwen met nog niet opgeslagen instellingen ══
    // De server rendert het blok (inc/builder/live.php); hier wordt het op de pagina vervangen.
    // De oorspronkelijke versie blijft bewaard, zodat Annuleren hem kan terugzetten.

    var bewaard = new Map();   // blokindex → nodes van het blok zoals het was (voor Annuleren)
    var snel = new Map();      // blokindex → { veldnaam: waarde } (snelle keuzes, nog niet opgeslagen)
    var voorbeeldTeller = {};  // blokindex → volgnummer van de laatste aanvraag (oude antwoorden negeren)
    var snelMenu = null;

    function blokMetIndex(index) { return document.querySelector('[data-mk-blok-index="' + index + '"]'); }

    // Snelle keuze in een vast blok? Die hoort bij het vaste blok, niet bij de pagina
    function snelVast(index) { var b = blokMetIndex(index); return !!(b && b.hasAttribute('data-mk-vast-binnen')); }

    function aantalSnel(vast) {
        var n = 0;
        snel.forEach(function (m, index) { if (snelVast(index) === !!vast) n += Object.keys(m).length; });
        return n;
    }

    // Opgeslagen: snelle keuzes en bewaarde versies van de pagina, of van de vaste blokken, vergeten
    function wisOpgeslagen(vast) {
        snel.forEach(function (m, index) { if (snelVast(index) === vast) snel.delete(index); });
        bewaard.forEach(function (n, index) { if (snelVast(index) === vast) bewaard.delete(index); });
        snelCache = {};
    }

    function snelLijst() {
        var lijst = [];
        snel.forEach(function (m, index) {
            if (snelVast(index)) return;
            Object.keys(m).forEach(function (naam) {
                lijst.push({ blok: parseInt(index, 10), veld: naam, soort: 'instelling', waarde: m[naam] });
            });
        });
        return lijst;
    }

    function veldenIn(nodes) {
        var lijst = [];
        nodes.forEach(function (n) {
            if (n.nodeType !== 1) return;
            if (n.matches('[data-mk-veld]')) lijst.push(n);
            Array.prototype.push.apply(lijst, n.querySelectorAll('[data-mk-veld]'));
        });
        return lijst.filter(function (el) { return !isAfbeelding(el) || cfg.media; });
    }

    // Blok op de pagina vervangen door nieuwe HTML (met <!--mk-blok--> eromheen)
    function vervangBlok(blok, html) {
        var groep = groepVan(blok);
        var index = blok.getAttribute('data-mk-blok-index');
        var sjabloon = document.createElement('template');
        sjabloon.innerHTML = html;
        var nieuw = Array.prototype.slice.call(sjabloon.content.childNodes);
        var ouder = groep[0].parentNode;
        nieuw.forEach(function (n) { ouder.insertBefore(n, groep[0]); });

        // Velden van het oude blok vergeten, de oude versie bewaren (alleen de eerste keer)
        var oudeVelden = veldenIn(groep);
        oudeVelden.forEach(function (v) { gewijzigd.delete(v); origineel.delete(v); });
        velden = velden.filter(function (v) { return oudeVelden.indexOf(v) === -1; });
        if (!bewaard.has(index)) bewaard.set(index, groep.slice());
        groep.forEach(function (n) { n.remove(); });

        var nieuwBlok = nieuw.filter(function (n) { return n.nodeType === 1 && n.hasAttribute('data-mk-blok-nr'); })[0];
        nieuw.forEach(function (n) {
            if (n.nodeType !== 1 || n.tagName === 'STYLE' || n.tagName === 'SCRIPT') return;
            n.classList.add('mk-blok-in');
            setTimeout(function () { n.classList.remove('mk-blok-in'); }, 260);
        });
        var nieuweVelden = veldenIn(nieuw);
        velden = velden.concat(nieuweVelden);
        koppelVelden(nieuweVelden);
        nieuw.forEach(function (n) { if (n.nodeType === 1) koppelKaarten(n); });

        if (nieuwBlok && geselecteerd === blok) {
            geselecteerd = null;
            selecteerBlok(nieuwBlok, true);
        }
        if (nieuwBlok) document.dispatchEvent(new CustomEvent('mk:blok-vernieuwd', { detail: { element: nieuwBlok } }));
        werkStatusBij();
        structuurLater();
        return nieuwBlok;
    }

    // De bewaarde (oorspronkelijke) versie van een blok terugzetten
    function herstelBlok(index) {
        var oud = bewaard.get(index);
        var huidig = blokMetIndex(index);
        if (!oud || !huidig) return;
        var groep = groepVan(huidig);
        var ouder = groep[0].parentNode;
        oud.forEach(function (n) { ouder.insertBefore(n, groep[0]); });
        var weg = veldenIn(groep);
        weg.forEach(function (v) { gewijzigd.delete(v); origineel.delete(v); });
        velden = velden.filter(function (v) { return weg.indexOf(v) === -1; });
        groep.forEach(function (n) { n.remove(); });
        bewaard.delete(index);

        // De oude velden hebben hun koppeling nog; alleen weer bijhouden
        veldenIn(oud).forEach(function (v) { velden.push(v); origineel.set(v, toestand(v)); });
        var blok = oud.filter(function (n) { return n.nodeType === 1 && n.hasAttribute('data-mk-blok-nr'); })[0];
        if (blok && geselecteerd === huidig) {
            geselecteerd = null;
            selecteerBlok(blok, true);
        }
    }

    // Voorbeeld van een blok opvragen en tonen. extra: { instellingen } of { velden }
    var laatsteKnop = null;
    document.addEventListener('pointerdown', function (e) {
        var k = e.target.closest && e.target.closest('.mk-builder-snel button, .mk-builder-snel label');
        laatsteKnop = k || null;
    }, true);

    function liveVoorbeeld(index, extra) {
        var blok = blokMetIndex(index);
        if (!blok || !cfg.voorbeeld) return Promise.resolve(null);
        var volg = voorbeeldTeller[index] = (voorbeeldTeller[index] || 0) + 1;
        var sectieKlaar = sectieBezig(blok);
        var knop = laatsteKnop && laatsteKnop.isConnected ? laatsteKnop : null;
        var toonTimer = setTimeout(function () {
            if (knop) knop.classList.add('is-laden');
            zetStatus('Bijwerken…', 'bezig');
        }, WACHT_TOON);
        var voorbeeldKlaar = function () {
            clearTimeout(toonTimer);
            sectieKlaar();
            if (knop) knop.classList.remove('is-laden');
            if (/is-bezig/.test(status.className) && status.textContent === 'Bijwerken…') zetStatus('');
        };
        var b = bron(blok);
        var body = { post_id: b.post, nr: b.nr, naam: b.naam };
        Object.keys(b.extra).forEach(function (k) { body[k] = b.extra[k]; });
        Object.keys(extra || {}).forEach(function (k) { body[k] = extra[k]; });
        return verstuur(cfg.voorbeeld, body).then(function (data) {
            if (volg !== voorbeeldTeller[index]) return null; // er is al een nieuwere aanvraag
            voorbeeldKlaar();
            var huidig = blokMetIndex(index);
            return huidig ? { html: data.html, blok: vervangBlok(huidig, data.html) } : null;
        }).catch(function (err) {
            voorbeeldKlaar();
            zetStatus(err.message, 'fout');
            return null;
        });
    }

    // ══ Snel aanpassen: de eenvoudige instellingen van een blok in een klein menu ══

    // De instellingen van een sectie in het paneel
    function toonSnel(blok) {
        sluitSnel();
        var index = blok.getAttribute('data-mk-blok-index');
        snelMenu = maak('div', 'mk-builder-snel mk-ui',
            '<div class="mk-builder-snel__kop"><strong>Instellingen</strong><span class="mk-builder-snel__blok"></span></div>' +
            '<div class="mk-builder-snel__inhoud">' + skelet('lijst') + '</div>' +
            '<div class="mk-builder-snel__voet"><span>Je ziet het meteen op de pagina. Bewaren doe je met Opslaan bovenin.</span></div>');
        snelMenu.setAttribute('role', 'region');
        snelMenu.setAttribute('aria-label', 'Instellingen');
        snelMenu._index = index;
        snelMenu._soort = 'snel';
        snelMenu.querySelector('.mk-builder-snel__blok').textContent = blok.getAttribute('data-mk-blok-titel');
        vastMenu(snelMenu, blok);
        zetInPaneel(snelMenu);

        var menu = snelMenu;
        var url = cfg.snel + (cfg.snel.indexOf('?') === -1 ? '?' : '&') + bronQuery(blok);
        serverFetch(url)
            .then(function (res) { return res.json().then(function (d) { if (!res.ok) throw new Error(d.message || 'Laden is niet gelukt.'); return d; }); })
            .then(function (data) { if (snelMenu === menu) bouwSnel(index, data); })
            .catch(function (err) {
                if (snelMenu !== menu) return;
                menu.querySelector('.mk-builder-snel__inhoud').innerHTML = '';
                menu.querySelector('.mk-builder-snel__inhoud').appendChild(document.createTextNode(err.message));
            });
    }

    function bouwSnel(index, data) {
        var inhoud = snelMenu.querySelector('.mk-builder-snel__inhoud');
        inhoud.innerHTML = '';
        if (!data.velden || !data.velden.length) {
            inhoud.appendChild(document.createTextNode('Dit blok heeft geen snelle instellingen. Gebruik "Alle instellingen".'));
            return;
        }
        var wacht = snel.get(index) || {};
        var ruimte = [];
        data.velden.forEach(function (v) {
            var huidig = Object.prototype.hasOwnProperty.call(wacht, v.naam) ? wacht[v.naam] : v.waarde;
            if (ruimteKant(v.naam)) { ruimte.push({ veld: v, naam: v.naam, huidig: huidig }); return; }
            var rij = maak('div', 'mk-snel-veld');
            rij.setAttribute('data-namen', v.naam);
            rij.setAttribute('data-type', v.type);
            var label = maak('div', 'mk-snel-veld__label');
            label.textContent = v.label;
            rij.appendChild(label);
            rij.appendChild(maakBediening(v, huidig, data.palet || [], function (waarde) { zetSnel(index, v.naam, waarde); }));
            inhoud.appendChild(rij);
        });
        if (ruimte.length) inhoud.appendChild(maakRuimte(ruimte, function (naam, w) { zetSnel(index, naam, w, 'ruimte'); }));
        groepeerPaneel(inhoud);
        markeerGewijzigd();
        plaatsSnel();
    }

    // ── Ruimte boven/onder/links/rechts: één bediening, de kanten rond een vakje ──
    function ruimteKant(naam) {
        var m = /(?:^|_)ruimte_(boven|onder|links|rechts)$/.exec(naam || '');
        return m ? m[1] : '';
    }

    // kanten: [{ veld, naam (zoals opgeslagen), huidig }]
    function maakRuimte(kanten, wijzig) {
        var rij = maak('div', 'mk-snel-veld mk-snel-veld--ruimte');
        rij.setAttribute('data-namen', kanten.map(function (k) { return k.naam; }).join(' '));
        var label = maak('div', 'mk-snel-veld__label');
        label.textContent = 'Ruimte per kant';
        rij.appendChild(label);
        var vak = maak('div', 'mk-snel-ruimte');
        kanten.forEach(function (k) {
            var kant = ruimteKant(k.naam);
            var keuze = maak('select', 'mk-snel-ruimte__kant mk-snel-ruimte__kant--' + kant);
            keuze.setAttribute('aria-label', k.veld.label || ('Ruimte ' + kant));
            keuze.setAttribute('data-kant', kant);
            keuze.setAttribute('data-naam', k.naam);
            (k.veld.keuzes || []).forEach(function (o) {
                var opt = document.createElement('option');
                opt.value = o.waarde;
                opt.textContent = o.label;
                if (o.waarde === (k.huidig || '')) opt.selected = true;
                keuze.appendChild(opt);
            });
            var zet = function () { keuze.classList.toggle('is-gezet', keuze.value !== ''); };
            zet();
            keuze.addEventListener('change', function () { zet(); wijzig(k.naam, keuze.value); });
            vak.appendChild(keuze);
        });
        vak.appendChild(maak('div', 'mk-snel-ruimte__kern'));
        rij.appendChild(vak);
        return rij;
    }

    // Bediening per veldtype
    function maakBediening(v, huidig, palet, wijzig) {
        var keuzes = v.keuzes || [];
        var el;

        // Verhouding (Kolommen): kleine plaatjes van de indeling
        if (v.naam === 'verhouding' && keuzes.every(function (k) { return /^\d+(-\d+)*$/.test(k.waarde); })) {
            el = maak('div', 'mk-snel-tegels');
            keuzes.forEach(function (k) {
                var knop = maak('button', 'mk-snel-tegel' + (k.waarde === huidig ? ' is-actief' : ''));
                knop.type = 'button';
                knop.title = k.label;
                var balkjes = maak('span', 'mk-snel-tegel__balk');
                k.waarde.split('-').forEach(function (d) {
                    var s = maak('span');
                    s.style.flex = d;
                    balkjes.appendChild(s);
                });
                knop.appendChild(balkjes);
                knop.appendChild(document.createTextNode(k.waarde.split('-').join(' / ')));
                knop.addEventListener('click', function () { kies(el, knop); wijzig(k.waarde); });
                el.appendChild(knop);
            });
            return el;
        }

        if (v.type === 'true_false') {
            el = maak('button', 'mk-snel-schakel' + (huidig === '1' ? ' is-aan' : ''));
            el.type = 'button';
            el.setAttribute('role', 'switch');
            el.setAttribute('aria-checked', huidig === '1' ? 'true' : 'false');
            el.setAttribute('aria-label', v.label);
            el.addEventListener('click', function () {
                var aan = !el.classList.contains('is-aan');
                el.classList.toggle('is-aan', aan);
                el.setAttribute('aria-checked', aan ? 'true' : 'false');
                wijzig(aan ? '1' : '0');
            });
            return el;
        }

        if (v.type === 'color_picker') {
            el = maak('div', 'mk-snel-kleuren');
            var opties = [''].concat(palet);
            opties.forEach(function (kleur) {
                var knop = maak('button', 'mk-snel-kleur' + (kleur === '' ? ' mk-snel-kleur--geen' : '') + ((kleur || '').toLowerCase() === (huidig || '').toLowerCase() ? ' is-actief' : ''));
                knop.type = 'button';
                knop.title = kleur || 'Geen kleur';
                knop.setAttribute('aria-label', kleur || 'Geen kleur');
                if (kleur) knop.style.background = kleur;
                knop.addEventListener('click', function () { kies(el, knop); wijzig(kleur); });
                el.appendChild(knop);
            });
            // Een eigen kleur
            var eigen = maak('label', 'mk-snel-kleur mk-snel-kleur--eigen');
            eigen.title = 'Eigen kleur';
            var invoer = document.createElement('input');
            invoer.type = 'color';
            invoer.value = /^#[0-9a-f]{6}$/i.test(huidig || '') ? huidig : '#ffffff';
            invoer.setAttribute('aria-label', 'Eigen kleur');
            invoer.addEventListener('change', function () { kies(el, eigen); wijzig(invoer.value); });
            eigen.appendChild(invoer);
            if (huidig && opties.map(function (k) { return k.toLowerCase(); }).indexOf(huidig.toLowerCase()) === -1) eigen.classList.add('is-actief');
            el.appendChild(eigen);
            return el;
        }

        if (v.type === 'number' || v.type === 'range') {
            el = maak('div', 'mk-snel-getal');
            var veld = document.createElement('input');
            veld.type = 'number';
            veld.value = huidig;
            if (v.min !== '') veld.min = v.naam === 'number_of_posts' ? -1 : v.min;
            if (v.max !== '') veld.max = v.max;
            veld.setAttribute('aria-label', v.label);
            var stuur = function () { wijzig(veld.value); };
            veld.addEventListener('change', stuur);
            el.appendChild(veld);
            return el;
        }

        // Keuzes: kort als knoppen, lang als keuzelijst
        if (keuzes.length && keuzes.length <= 5 && keuzes.every(function (k) { return k.label.length <= 14; })) {
            el = maak('div', 'mk-snel-segment');
            keuzes.forEach(function (k) {
                var knop = maak('button', k.waarde === huidig ? 'is-actief' : '');
                knop.type = 'button';
                knop.textContent = k.label;
                knop.addEventListener('click', function () { kies(el, knop); wijzig(k.waarde); });
                el.appendChild(knop);
            });
            return el;
        }

        el = maak('select', 'mk-snel-select');
        if (v.leeg) {
            var leeg = document.createElement('option');
            leeg.value = '';
            leeg.textContent = '—';
            el.appendChild(leeg);
        }
        keuzes.forEach(function (k) {
            var o = document.createElement('option');
            o.value = k.waarde;
            o.textContent = k.label;
            if (k.waarde === huidig) o.selected = true;
            el.appendChild(o);
        });
        el.setAttribute('aria-label', v.label);
        el.addEventListener('change', function () { wijzig(el.value); });
        return el;
    }

    function kies(groep, knop) {
        Array.prototype.forEach.call(groep.children, function (k) { k.classList.toggle('is-actief', k === knop); });
    }

    var snelTimers = {};
    function zetSnel(index, naam, waarde, label) {
        if (!snel.has(index)) snel.set(index, {});
        var m = snel.get(index);
        var had = Object.prototype.hasOwnProperty.call(m, naam);
        onthoudStap({ soort: 'snel', index: index, naam: naam, had: had, voor: had ? m[naam] : undefined, label: label || 'instelling' });
        m[naam] = waarde;
        werkStatusBij();
        clearTimeout(snelTimers[index]);
        snelTimers[index] = setTimeout(function () {
            // Getypte tekst in dit blok eerst bewaren: het blok wordt zo opnieuw opgebouwd
            var b = blokMetIndex(index);
            (b ? eerstTekstOpslaan(b) : NU).then(function (ok) {
                if (ok) liveVoorbeeld(index, { instellingen: snel.get(index) }).then(function () { plaatsSnel(); });
            });
        }, 220);
    }

    function plaatsSnel() {
        if (snelMenu && paneel && paneel.contains(snelMenu)) return; // staat in het paneel
        if (snelMenu && snelMenu._anker) {
            var anker = snelMenu._anker();
            if (!anker) return;
            var ra = anker.getBoundingClientRect();
            var bm = snelMenu.offsetWidth, hm = snelMenu.offsetHeight;
            var vrij = window.innerHeight - (balk ? balk.getBoundingClientRect().height + 70 : 140);
            var boven = (document.getElementById('wpadminbar') ? document.getElementById('wpadminbar').offsetHeight : 0) + 8;
            var t = ra.top + (snelMenu._onder ? ra.height + 8 : 8);
            if (t + hm > vrij) t = ra.top - hm - 8;
            t = Math.max(t, boven); // nooit onder de beheerbalk van WordPress
            snelMenu.style.top = Math.round(t + window.scrollY) + 'px';
            snelMenu.style.left = Math.round(Math.max(12, Math.min(ra.left + (snelMenu._onder ? 0 : 8), window.innerWidth - bm - 16)) + window.scrollX) + 'px';
            return;
        }
        if (!snelMenu || !blokbalk || blokbalk.hidden) return;
        var r = blokbalk.getBoundingClientRect();
        var breedte = snelMenu.offsetWidth;
        snelMenu.style.top = (r.bottom + window.scrollY + 8) + 'px';
        snelMenu.style.left = Math.max(12, Math.min(r.left + window.scrollX, window.scrollX + window.innerWidth - breedte - 16)) + 'px';
    }

    // Het vak in het paneel leegmaken. Komt er niet meteen iets anders in (bijv. na Toepassen of
    // Annuleren), dan toont het paneel weer wat er gekozen is.
    var paneelTerug = null;
    function sluitSnel() {
        if (!snelMenu) return;
        if (snelMenu === invoegen) stopInvoegen();
        if (snelMenu._wolk && snelMenu._wolk === paneelWolk) { paneelWolk.remove(); paneelWolk = null; }
        snelMenu.remove();
        snelMenu = null;
        if (knopBerichten) knopBerichten.setAttribute('aria-expanded', 'false');
        clearTimeout(paneelTerug);
        paneelTerug = setTimeout(function () { if (!snelMenu) toonPaneel(); }, 0);
    }

    // Snelle keuzes en vervangen blokken terugzetten (Annuleren in de balk)
    function annuleerSnel() {
        snel.forEach(function (m, index) { herstelBlok(index); });
        snel.clear();
        if (snelMenu) {
            var index = snelMenu._index;
            sluitSnel();
            var blok = blokMetIndex(index);
            if (blok) toonSnel(blok);
        }
    }

    // ══ Berichten kiezen (bijv. het Berichtenoverzicht) ══
    // Zelf kiezen welke berichten er staan en in welke volgorde, of terug naar automatisch (de
    // nieuwste). Een kaart wegklikken kan ook direct op de pagina (Niet tonen). Alles is een
    // snelle keuze: je ziet het meteen, bewaren doe je met Opslaan.

    var berichtTitels = {}; // id → { titel, datum }

    function openBerichten() {
        var blok = geselecteerd;
        if (!blok || bezig || geblokkeerd) return;
        if (snelMenu) { var was = snelMenu._soort; sluitSnel(); if (was === 'berichten') return; }
        var heeftTekst = veldenIn(groepVan(blok)).some(function (v) { return gewijzigd.has(v); });
        (heeftTekst ? opslaan() : Promise.resolve(true)).then(function (ok) { if (ok) toonBerichten(geselecteerd || blok); });
    }

    function getoondeBerichten(blok) {
        return Array.prototype.map.call(groepVan(blok).filter(function (n) { return n.nodeType === 1; }).reduce(function (l, n) {
            return l.concat(Array.prototype.slice.call(n.querySelectorAll('[data-mk-bericht]')));
        }, []), function (k) { return k.getAttribute('data-mk-bericht'); });
    }

    function haalBerichten(blok, extra) {
        var url = cfg.berichten + (cfg.berichten.indexOf('?') === -1 ? '?' : '&') + bronQuery(blok) + (extra || '');
        return serverFetch(url)
            .then(function (res) { return res.json().then(function (d) { if (!res.ok) throw new Error(d.message || 'Laden is niet gelukt.'); return d; }); })
            .then(function (d) {
                (d.berichten || []).forEach(function (b) { berichtTitels[b.id] = b; });
                return d.berichten || [];
            });
    }

    function toonBerichten(blok) {
        sluitSnel();
        var index = blok.getAttribute('data-mk-blok-index');
        var naam = blok.getAttribute('data-mk-blok-berichten');
        snelMenu = maak('div', 'mk-builder-snel mk-builder-snel--berichten mk-ui',
            '<div class="mk-builder-snel__kop"><button type="button" class="mk-builder-ikoon mk-builder-snel__terug" aria-label="Terug naar de instellingen">' + icoon('uit') + '</button><strong>Berichten</strong><span class="mk-builder-snel__blok"></span></div>' +
            '<div class="mk-builder-snel__inhoud">' + skelet('lijst') + '</div>' +
            '<div class="mk-builder-snel__voet"><span>Je ziet het meteen op de pagina. Bewaren doe je met Opslaan bovenin.</span></div>');
        snelMenu.setAttribute('role', 'region');
        snelMenu.setAttribute('aria-label', 'Berichten kiezen');
        snelMenu._index = index;
        snelMenu._soort = 'berichten';
        snelMenu.querySelector('.mk-builder-snel__blok').textContent = blok.getAttribute('data-mk-blok-titel');
        snelMenu.querySelector('.mk-builder-snel__terug').addEventListener('click', function () { sluitSnel(); });
        vastMenu(snelMenu, blok);
        zetInPaneel(snelMenu);
        knopBerichten.setAttribute('aria-expanded', 'true');

        var menu = snelMenu;
        var url = cfg.snel + (cfg.snel.indexOf('?') === -1 ? '?' : '&') + bronQuery(blok);
        serverFetch(url)
            .then(function (res) { return res.json().then(function (d) { if (!res.ok) throw new Error(d.message || 'Laden is niet gelukt.'); return d; }); })
            .then(function (data) {
                if (snelMenu !== menu || !data.berichten) return;
                data.berichten.gekozen.forEach(function (b) { berichtTitels[b.id] = b; });
                var wacht = snel.get(index) || {};
                var ids = Object.prototype.hasOwnProperty.call(wacht, naam) ? (wacht[naam] || []).map(String) : data.berichten.gekozen.map(function (b) { return String(b.id); });
                var onbekend = ids.filter(function (id) { return !berichtTitels[id]; });
                return (onbekend.length ? haalBerichten(blok, '&ids=' + onbekend.join(',')) : Promise.resolve()).then(function () {
                    if (snelMenu === menu) bouwBerichten(menu, blok, naam, ids);
                });
            })
            .catch(function (err) {
                if (snelMenu !== menu) return;
                var inhoud = menu.querySelector('.mk-builder-snel__inhoud');
                inhoud.innerHTML = '';
                inhoud.appendChild(document.createTextNode(err.message));
            });
    }

    function bouwBerichten(menu, blok, naam, ids) {
        var index = menu._index;
        var inhoud = menu.querySelector('.mk-builder-snel__inhoud');
        inhoud.innerHTML = '';

        function zet(nieuw, label) {
            ids = nieuw;
            zetSnel(index, naam, ids.slice(), label);
            teken();
        }

        // Automatisch of zelf kiezen
        var modus = maak('div', 'mk-snel-segment');
        var auto = maak('button', '', 'Nieuwste automatisch');
        var zelf = maak('button', '', 'Zelf kiezen');
        auto.type = zelf.type = 'button';
        modus.appendChild(auto);
        modus.appendChild(zelf);
        inhoud.appendChild(modus);
        var uitleg = maak('p', 'mk-berichten__uitleg');
        inhoud.appendChild(uitleg);
        var lijst = maak('ol', 'mk-berichten__lijst');
        inhoud.appendChild(lijst);
        var zoekVak = maak('div', 'mk-berichten__zoek');
        zoekVak.innerHTML = '<label class="mk-snel-veld__label" for="mk-berichten-zoek">Bericht toevoegen</label><input type="search" id="mk-berichten-zoek" class="mk-snel-select" placeholder="Zoek op titel…" autocomplete="off"><ul class="mk-berichten__resultaten"></ul>';
        inhoud.appendChild(zoekVak);
        var zoek = zoekVak.querySelector('input');
        var resultaten = zoekVak.querySelector('ul');
        var laatste = [];

        auto.addEventListener('click', function () { if (ids.length) zet([], 'berichten automatisch'); });
        zelf.addEventListener('click', function () {
            if (ids.length) return;
            // Begin met wat er nu staat: er verandert dan nog niets op de pagina
            var huidig = getoondeBerichten(blokMetIndex(index) || blok);
            haalBerichten(blokMetIndex(index) || blok, '&ids=' + huidig.join(',')).then(function () { zet(huidig, 'zelf kiezen'); zoek.focus(); });
        });

        function rij(id, i) {
            var b = berichtTitels[id] || { titel: '#' + id, datum: '' };
            var li = maak('li', 'mk-berichten__item',
                '<span class="mk-berichten__nr"></span><span class="mk-berichten__tekst"><strong></strong><small></small></span>' +
                '<button type="button" class="mk-builder-ikoon" data-doe="op" aria-label="Omhoog">' + icoon('omhoog') + '</button>' +
                '<button type="button" class="mk-builder-ikoon" data-doe="neer" aria-label="Omlaag">' + icoon('omlaag') + '</button>' +
                '<button type="button" class="mk-builder-ikoon mk-builder-ikoon--gevaar" data-doe="weg" aria-label="Weghalen">' + icoon('sluit') + '</button>');
            li.querySelector('.mk-berichten__nr').textContent = String(i + 1);
            li.querySelector('strong').textContent = b.titel;
            li.querySelector('small').textContent = b.datum || '';
            li.querySelector('[data-doe="op"]').disabled = i === 0;
            li.querySelector('[data-doe="neer"]').disabled = i === ids.length - 1;
            li.querySelector('[data-doe="weg"]').disabled = ids.length === 1;
            if (ids.length === 1) li.querySelector('[data-doe="weg"]').title = 'Er moet minstens één bericht blijven. Kies anders Nieuwste automatisch.';
            li.addEventListener('click', function (e) {
                var doe = e.target.closest('[data-doe]');
                if (!doe || doe.disabled) return;
                var n = ids.slice();
                if (doe.dataset.doe === 'weg') n.splice(i, 1);
                else {
                    var j = doe.dataset.doe === 'op' ? i - 1 : i + 1;
                    n.splice(j, 0, n.splice(i, 1)[0]);
                }
                zet(n, doe.dataset.doe === 'weg' ? 'bericht weghalen' : 'volgorde berichten');
            });
            return li;
        }

        function tekenResultaten() {
            resultaten.innerHTML = '';
            laatste.forEach(function (b) {
                var gekozen = ids.indexOf(String(b.id)) !== -1;
                var li = maak('li');
                var knop = maak('button', 'mk-berichten__resultaat', '<span><strong></strong><small></small></span><em></em>');
                knop.type = 'button';
                knop.disabled = gekozen;
                knop.querySelector('strong').textContent = b.titel;
                knop.querySelector('small').textContent = b.datum || '';
                knop.querySelector('em').textContent = gekozen ? 'Staat erin' : '+ Toevoegen';
                knop.addEventListener('click', function () {
                    if (ids.length >= 50) return;
                    zet(ids.concat([String(b.id)]), 'bericht toevoegen');
                });
                li.appendChild(knop);
                resultaten.appendChild(li);
            });
            if (!laatste.length) resultaten.innerHTML = '<li class="mk-berichten__geen">Niets gevonden.</li>';
        }

        var zoekTimer = null, zoekVolg = 0;
        function zoekNu() {
            var volg = ++zoekVolg;
            haalBerichten(blokMetIndex(index) || blok, '&zoek=' + encodeURIComponent(zoek.value.trim())).then(function (l) {
                if (volg !== zoekVolg) return;
                laatste = l;
                tekenResultaten();
            }).catch(function () {});
        }
        zoek.addEventListener('input', function () { clearTimeout(zoekTimer); zoekTimer = setTimeout(zoekNu, 250); });

        function teken() {
            auto.classList.toggle('is-actief', !ids.length);
            zelf.classList.toggle('is-actief', !!ids.length);
            uitleg.textContent = ids.length
                ? 'Deze berichten staan in het overzicht, in deze volgorde. Nieuwe berichten komen er niet vanzelf bij.'
                : 'Het overzicht toont vanzelf de nieuwste berichten. Kies Zelf kiezen om de berichten en de volgorde te bepalen.';
            lijst.innerHTML = '';
            ids.forEach(function (id, i) { lijst.appendChild(rij(id, i)); });
            lijst.hidden = zoekVak.hidden = !ids.length;
            tekenResultaten();
            plaatsSnel();
        }
        teken();
        zoekNu();
    }

    // Knop Niet tonen op elke kaart van een blok met een berichtenkeuze
    function koppelKaarten(wortel) {
        if (!cfg.berichten || geblokkeerd) return;
        Array.prototype.forEach.call((wortel.querySelectorAll ? wortel : document).querySelectorAll('[data-mk-blok-berichten] [data-mk-bericht], [data-mk-blok-berichten][data-mk-bericht]'), function (kaart) {
            if (kaart.querySelector(':scope > .mk-builder-kaartknop')) return;
            var knop = maak('button', 'mk-builder-kaartknop mk-ui', icoon('verberg') + '<span>Niet tonen</span>');
            knop.type = 'button';
            knop.setAttribute('aria-label', 'Dit bericht niet tonen');
            kaart.appendChild(knop);
        });
    }

    function verbergBericht(kaart, blok) {
        if (!kaart || !blok || bezig || geblokkeerd) return;
        var index = blok.getAttribute('data-mk-blok-index');
        var naam = blok.getAttribute('data-mk-blok-berichten');
        var id = kaart.getAttribute('data-mk-bericht');
        var ids = getoondeBerichten(blok);
        ids = ids.filter(function (x) { return x !== id; });
        if (!ids.length) {
            zetStatus('Er moet minstens één bericht blijven staan.', 'fout');
            return;
        }
        zetSnel(index, naam, ids, 'bericht niet tonen');
        zetStatus('Bericht verborgen. Het overzicht toont nu een vaste lijst; via Berichten pas je die aan of zet je hem terug op automatisch.', 'ok');
        if (snelMenu && snelMenu._soort === 'berichten' && snelMenu._index === index) herbouwMenu();
    }

    // ══ Header, footer en menu (voor de hele website) ══
    // Alleen voor wie menu's en website-instellingen mag beheren (cfg.site). Wijzigingen hier slaan
    // los op van de pagina, met een eigen knop: ze gelden voor elke pagina.

    // Niet-opgeslagen wijzigingen op de pagina eerst opslaan (de pagina laadt daarna opnieuw)
    function eerstPaginaOpslaan() {
        if (bezig || geblokkeerd) return Promise.resolve(false);
        var open = aantalOpen();
        if (!open) return Promise.resolve(true);
        return vraag({
            titel: 'Eerst deze pagina opslaan?',
            tekst: 'Je hebt ' + (open === 1 ? 'een wijziging' : open + ' wijzigingen') + ' op deze pagina die nog niet is opgeslagen. Sla die eerst op; daarna kun je verder.',
            ja: 'Opslaan en verder',
            nee: 'Annuleren'
        }).then(function (ja) { return ja ? alleOpslaan() : false; });
    }

    var menuKnop = null, menuDoel = null, menuTimer = null;

    function siteZones() {
        // De header en footer van de website: niet binnen de inhoud of de builder zelf
        var vrij = function (el) { return !el.closest('[data-mk-blok-nr], .mk-ui, .mk-builder-lade, main article'); };
        var headers = Array.prototype.filter.call(document.querySelectorAll('header'), vrij);
        var footers = Array.prototype.filter.call(document.querySelectorAll('footer'), vrij);
        return [headers[0], footers[footers.length - 1]].filter(Boolean);
    }

    function koppelSite() {
        if (!cfg.site || geblokkeerd) return;
        siteZones().forEach(function (zone) {
            zone.classList.add('mk-builder-site');
            zone.setAttribute('data-mk-site-label', 'Geldt voor de hele website');
        });

        menuKnop = maak('button', 'mk-builder-fotoknop mk-builder-menuknop mk-ui', icoon('menu') + '<span>Menu bewerken</span>');
        menuKnop.type = 'button';
        menuKnop.hidden = true;
        document.body.appendChild(menuKnop);
        menuKnop.addEventListener('click', function (e) {
            e.preventDefault();
            var doel = menuDoel;
            verbergMenuKnop();
            if (doel) eerstPaginaOpslaan().then(function (ok) { if (ok) toonMenu(doel.getAttribute('data-mk-menu'), doel.getAttribute('data-mk-menu-naam')); });
        });
        menuKnop.addEventListener('mouseenter', function () { clearTimeout(menuTimer); });
        menuKnop.addEventListener('mouseleave', function () { menuTimer = setTimeout(verbergMenuKnop, 200); });

        document.addEventListener('mouseover', function (e) {
            if (bezig || sleep) return;
            var menu = doelVan(e).closest('[data-mk-menu]');
            if (!menu) return;
            clearTimeout(menuTimer);
            var r = menu.getBoundingClientRect();
            if (r.width < 30 || r.height < 10) return;
            menuDoel = menu;
            menu.classList.add('is-menu-hover');
            menuKnop.hidden = false;
            var b = menuKnop.getBoundingClientRect();
            var adminbalk = document.getElementById('wpadminbar') ? document.getElementById('wpadminbar').offsetHeight : 0;
            var top = r.top - b.height - 6;
            if (top < adminbalk + 4) top = r.bottom + 6;
            menuKnop.style.top = Math.round(top) + 'px';
            menuKnop.style.left = Math.round(Math.min(Math.max(r.left, 8), window.innerWidth - b.width - 8)) + 'px';
        });
        document.addEventListener('mouseout', function (e) {
            if (!menuDoel) return;
            var naar = e.relatedTarget;
            if (naar && (menuDoel.contains(naar) || menuKnop.contains(naar))) return;
            if (doelVan(e).closest('[data-mk-menu]') !== menuDoel) return;
            menuTimer = setTimeout(verbergMenuKnop, 200);
        });
        window.addEventListener('scroll', verbergMenuKnop, { passive: true });
    }

    function verbergMenuKnop() {
        if (menuKnop) menuKnop.hidden = true;
        if (menuDoel) menuDoel.classList.remove('is-menu-hover');
        menuDoel = null;
    }

    function haalJson(url) {
        return serverFetch(url)
            .then(function (res) { return res.json().then(function (d) { if (!res.ok) throw new Error(d.message || 'Laden is niet gelukt.'); return d; }); });
    }
    function metParam(url, sleutel, waarde) { return url + (url.indexOf('?') === -1 ? '?' : '&') + sleutel + '=' + encodeURIComponent(waarde); }

    // Paneel: de items van het menu onder elkaar; slepen of pijltjes voor de volgorde, inspringen
    // voor een submenu, de titel direct aan te passen; onderaan een pagina of eigen link toevoegen
    function toonMenu(menuId, menuNaam) {
        var items = [];
        var gewijzigdMenu = false;
        var nieuwNr = 0;
        var venster = maak('div', 'mk-builder-menupaneel mk-ui',
            '<div class="mk-builder-menupaneel__paneel" role="dialog" aria-modal="true" aria-label="Menu bewerken">' +
                '<div class="mk-builder-menupaneel__kop">' +
                    '<span class="mk-builder-menupaneel__icoon">' + icoon('menu') + '</span>' +
                    '<div><strong class="mk-builder-menupaneel__titel"></strong><span class="mk-builder-menupaneel__sub">Geldt voor de hele website</span></div>' +
                    '<button type="button" class="mk-builder-ikoon" data-actie="sluit" aria-label="Sluiten">' + icoon('sluit') + '</button>' +
                '</div>' +
                '<div class="mk-builder-menupaneel__inhoud">' + skelet('menu') + '</div>' +
                '<div class="mk-builder-menupaneel__voet">' +
                    '<span class="mk-builder-menupaneel__melding" aria-live="polite">Sleep om de volgorde te wijzigen; met de pijl naar rechts wordt een item een submenu.</span>' +
                    '<button type="button" class="mk-btn mk-btn--secondary" data-actie="sluit">Annuleren</button>' +
                    '<button type="button" class="mk-btn" data-actie="bewaar" disabled>Opslaan voor de hele website</button>' +
                '</div>' +
            '</div>');
        venster.querySelector('.mk-builder-menupaneel__titel').textContent = 'Menu bewerken · ' + (menuNaam || 'Menu');
        document.body.appendChild(venster);
        requestAnimationFrame(function () { venster.classList.add('is-open'); });
        var inhoud = venster.querySelector('.mk-builder-menupaneel__inhoud');
        var bewaar = venster.querySelector('[data-actie="bewaar"]');
        var melding = venster.querySelector('.mk-builder-menupaneel__melding');

        function sluit(zonderVragen) {
            if (gewijzigdMenu && zonderVragen !== true) {
                vraag({ titel: 'Wijzigingen in het menu weggooien?', tekst: 'Je hebt het menu aangepast maar nog niet opgeslagen.', ja: 'Weggooien', nee: 'Verder bewerken', gevaar: true })
                    .then(function (ja) { if (ja) sluit(true); });
                return;
            }
            document.removeEventListener('keydown', esc, true);
            venster.classList.remove('is-open');
            setTimeout(function () { venster.remove(); }, 200);
        }
        function esc(e) {
            if (e.key !== 'Escape' || document.querySelector('.mk-builder-dialoog')) return;
            e.stopPropagation();
            sluit();
        }
        document.addEventListener('keydown', esc, true);
        venster.addEventListener('mousedown', function (e) { if (e.target === venster) sluit(); });
        venster.addEventListener('click', function (e) {
            if (e.target.closest('[data-actie="sluit"]')) sluit();
            else if (e.target.closest('[data-actie="bewaar"]')) opslaanMenu();
        });

        function wijzig() {
            gewijzigdMenu = true;
            if (items.length) items[0].diepte = 0;
            teken();
        }

        var lijst = maak('ol', 'mk-menu-lijst');
        var sleepVan = null;

        function rij(item, i) {
            var li = maak('li', 'mk-menu-item' + (item.diepte ? ' is-sub' : ''),
                '<span class="mk-menu-item__greep" draggable="true" aria-hidden="true">' + icoon('greep') + '</span>' +
                '<span class="mk-menu-item__velden"><input type="text" class="mk-menu-item__titel" aria-label="Titel in het menu"><small class="mk-menu-item__soort"></small></span>' +
                '<button type="button" class="mk-builder-ikoon" data-doe="uit" data-tip="Geen submenu meer" aria-label="Geen submenu meer">' + icoon('uit') + '</button>' +
                '<button type="button" class="mk-builder-ikoon" data-doe="in" data-tip="Submenu van het item erboven" aria-label="Submenu maken">' + icoon('in') + '</button>' +
                '<button type="button" class="mk-builder-ikoon" data-doe="op" aria-label="Omhoog">' + icoon('omhoog') + '</button>' +
                '<button type="button" class="mk-builder-ikoon" data-doe="neer" aria-label="Omlaag">' + icoon('omlaag') + '</button>' +
                '<button type="button" class="mk-builder-ikoon mk-builder-ikoon--gevaar" data-doe="weg" aria-label="Uit het menu halen">' + icoon('weg') + '</button>');
            var titel = li.querySelector('.mk-menu-item__titel');
            titel.value = item.titel;
            titel.placeholder = item.soort === 'pagina' ? 'Titel van de pagina' : 'Titel';
            titel.addEventListener('input', function () { item.titel = titel.value; gewijzigdMenu = true; });
            li.querySelector('.mk-menu-item__soort').textContent = item.label + (item.soort === 'link' && item.url ? ' · ' + item.url : '');
            li.querySelector('[data-doe="uit"]').hidden = !item.diepte;
            li.querySelector('[data-doe="in"]').hidden = !!item.diepte || i === 0;
            li.querySelector('[data-doe="op"]').disabled = i === 0;
            li.querySelector('[data-doe="neer"]').disabled = i === items.length - 1;
            li.addEventListener('click', function (e) {
                var doe = e.target.closest('[data-doe]');
                if (!doe || doe.disabled) return;
                var soort = doe.getAttribute('data-doe');
                if (soort === 'in') item.diepte = 1;
                else if (soort === 'uit') item.diepte = 0;
                else if (soort === 'weg') items.splice(i, 1);
                else {
                    var j = soort === 'op' ? i - 1 : i + 1;
                    items.splice(j, 0, items.splice(i, 1)[0]);
                }
                wijzig();
            });
            // Slepen aan de greep
            var greepEl = li.querySelector('.mk-menu-item__greep');
            greepEl.addEventListener('dragstart', function (e) {
                sleepVan = i;
                li.classList.add('is-gesleept');
                e.dataTransfer.effectAllowed = 'move';
                try { e.dataTransfer.setData('text/plain', String(i)); e.dataTransfer.setDragImage(li, 20, 20); } catch (x) {}
            });
            greepEl.addEventListener('dragend', function () { sleepVan = null; li.classList.remove('is-gesleept'); lijst.querySelectorAll('.is-erboven, .is-eronder').forEach(function (el) { el.classList.remove('is-erboven', 'is-eronder'); }); });
            li.addEventListener('dragover', function (e) {
                if (sleepVan === null) return;
                e.preventDefault();
                var r = li.getBoundingClientRect();
                var onder = e.clientY > r.top + r.height / 2;
                li.classList.toggle('is-eronder', onder);
                li.classList.toggle('is-erboven', !onder);
            });
            li.addEventListener('dragleave', function () { li.classList.remove('is-erboven', 'is-eronder'); });
            li.addEventListener('drop', function (e) {
                if (sleepVan === null) return;
                e.preventDefault();
                var r = li.getBoundingClientRect();
                var naar = e.clientY > r.top + r.height / 2 ? i + 1 : i;
                var stuk = items.splice(sleepVan, 1)[0];
                if (sleepVan < naar) naar--;
                items.splice(naar, 0, stuk);
                sleepVan = null;
                wijzig();
            });
            return li;
        }

        function teken() {
            lijst.innerHTML = '';
            items.forEach(function (item, i) { lijst.appendChild(rij(item, i)); });
            if (!items.length) lijst.innerHTML = '<li class="mk-menu-leeg">Dit menu is leeg. Voeg hieronder een pagina of link toe.</li>';
            bewaar.disabled = false;
        }

        // Toevoegen: pagina zoeken, of een eigen link
        function maakToevoegen() {
            var vak = maak('div', 'mk-menu-toevoegen',
                '<div class="mk-snel-segment"><button type="button" class="is-actief" data-tab="pagina">Pagina</button><button type="button" data-tab="link">Eigen link</button></div>' +
                '<div data-paneel="pagina"><input type="search" class="mk-snel-select" placeholder="Zoek een pagina of bericht…" aria-label="Zoek een pagina of bericht" autocomplete="off"><ul class="mk-berichten__resultaten"></ul></div>' +
                '<div data-paneel="link" hidden><div class="mk-menu-link"><input type="text" class="mk-snel-select" data-veld="titel" placeholder="Titel, bijv. Facebook" aria-label="Titel"><input type="url" class="mk-snel-select" data-veld="url" placeholder="https://" aria-label="Adres"><button type="button" class="mk-btn mk-btn--secondary" data-actie="link">' + icoon('plus') + '<span>Toevoegen</span></button></div></div>');
            vak.querySelector('.mk-snel-segment').addEventListener('click', function (e) {
                var t = e.target.closest('[data-tab]');
                if (!t) return;
                vak.querySelectorAll('[data-tab]').forEach(function (k) { k.classList.toggle('is-actief', k === t); });
                vak.querySelectorAll('[data-paneel]').forEach(function (p) { p.hidden = p.getAttribute('data-paneel') !== t.getAttribute('data-tab'); });
            });
            var zoek = vak.querySelector('input[type="search"]');
            var resultaten = vak.querySelector('ul');
            var volg = 0, timer = null;
            function zoekNu() {
                var mijn = ++volg;
                haalJson(metParam(cfg.site.paginas, 'zoek', zoek.value.trim())).then(function (d) {
                    if (mijn !== volg) return;
                    resultaten.innerHTML = '';
                    (d.paginas || []).forEach(function (p) {
                        var li = maak('li');
                        var knop = maak('button', 'mk-berichten__resultaat', '<span><strong></strong><small></small></span><em>+ Toevoegen</em>');
                        knop.type = 'button';
                        knop.querySelector('strong').textContent = p.titel;
                        knop.querySelector('small').textContent = p.soort;
                        knop.addEventListener('click', function () {
                            items.push({ id: 'nieuw-' + (++nieuwNr), titel: p.titel, soort: 'pagina', object_id: p.id, url: p.url, label: p.soort, diepte: 0 });
                            wijzig();
                            melding.textContent = '"' + p.titel + '" staat onderaan het menu. Sleep het naar de juiste plek.';
                        });
                        li.appendChild(knop);
                        resultaten.appendChild(li);
                    });
                    if (!(d.paginas || []).length) resultaten.innerHTML = '<li class="mk-berichten__geen">Niets gevonden.</li>';
                }).catch(function () {});
            }
            zoek.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(zoekNu, 250); });
            zoekNu();
            vak.querySelector('[data-actie="link"]').addEventListener('click', function () {
                var t = vak.querySelector('[data-veld="titel"]'), u = vak.querySelector('[data-veld="url"]');
                var url = u.value.trim();
                if (url && !/^(https?:|mailto:|tel:|\/|#)/i.test(url)) url = 'https://' + url;
                if (!t.value.trim() || !url) { melding.textContent = 'Vul een titel en een adres in.'; (t.value.trim() ? u : t).focus(); return; }
                items.push({ id: 'nieuw-' + (++nieuwNr), titel: t.value.trim(), soort: 'link', url: url, label: 'Eigen link', diepte: 0 });
                t.value = u.value = '';
                wijzig();
                melding.textContent = 'De link staat onderaan het menu. Sleep hem naar de juiste plek.';
            });
            return vak;
        }

        function opslaanMenu() {
            if (bezig) return;
            var leegLink = items.filter(function (it) { return it.soort === 'link' && !String(it.titel).trim(); })[0];
            if (leegLink) { melding.textContent = 'Een eigen link heeft een titel nodig.'; return; }
            bezig = true;
            bewaar.disabled = true;
            melding.textContent = 'Bezig met opslaan…';
            var menuKlaar = knopBezig(bewaar);
            verstuur(cfg.site.menu, {
                menu: parseInt(menuId, 10),
                items: items.map(function (it) {
                    return { id: typeof it.id === 'number' ? it.id : null, titel: it.titel, diepte: it.diepte, soort: it.soort, object_id: it.object_id || 0, url: it.url || '' };
                })
            }).then(function () {
                menuKlaar(true, true);
                gewijzigdMenu = false;
                bewaarVoorHerladen(null, false, 'Menu opgeslagen, voor de hele website.');
                window.location.reload();
            }).catch(function (err) {
                menuKlaar(false);
                bezig = false;
                bewaar.disabled = false;
                melding.textContent = err.message;
                melding.classList.add('is-fout');
            });
        }

        haalJson(metParam(cfg.site.menu, 'menu', menuId)).then(function (d) {
            inhoud.innerHTML = '';
            if (d.te_diep) {
                inhoud.appendChild(maak('p', 'mk-menu-leeg', 'Dit menu heeft meer dan twee niveaus. Pas het aan via Weergave → Menu’s in het beheer.'));
                return;
            }
            items = d.items || [];
            inhoud.appendChild(lijst);
            var kop = maak('div', 'mk-snel-veld__label mk-menu-toevoegen__kop', 'Toevoegen aan het menu');
            inhoud.appendChild(kop);
            inhoud.appendChild(maakToevoegen());
            teken();
        }).catch(function (err) {
            inhoud.innerHTML = '';
            inhoud.appendChild(maak('p', 'mk-builder-lade__fout'));
            inhoud.lastChild.textContent = err.message;
        });
    }

    // ══ Zweefknop: verschijnt bij hover over iets, en blijft als je ernaartoe beweegt ══
    // opties: { klasse, html, vind(el) → doelelement of null, klik(doel), boven: knop boven het doel }

    function maakZweefknop(opties) {
        var knop = maak(opties.href ? 'a' : 'button', 'mk-builder-fotoknop mk-builder-zweefknop mk-ui ' + (opties.klasse || ''), opties.html);
        if (!opties.href) knop.type = 'button';
        if (opties.titel) { knop.title = opties.titel; knop.setAttribute('aria-label', opties.titel); }
        knop.hidden = true;
        document.body.appendChild(knop);
        var doel = null, timer = null;

        function weg() {
            knop.hidden = true;
            if (doel) doel.classList.remove('is-zweef-hover');
            doel = null;
        }
        function plaats() {
            if (!doel || !doel.isConnected) return weg();
            var r = doel.getBoundingClientRect();
            if (r.width < 4 || r.height < 4) return weg();
            knop.hidden = false;
            if (opties.tekst) knop.querySelector('span').textContent = opties.tekst(doel);
            if (opties.titelVan) { var t = opties.titelVan(doel); knop.title = t; knop.setAttribute('aria-label', t); }
            var b = knop.getBoundingClientRect();
            var adminbalk = document.getElementById('wpadminbar') ? document.getElementById('wpadminbar').offsetHeight : 0;
            var plek = opties.plek || 'boven';
            var top, left = r.left;
            if (plek === 'binnen') { top = r.top + 8; left = r.left + 8; }
            else if (plek === 'rechtsonder') { top = r.bottom - b.height - 8; left = r.right - b.width - 8; }
            else if (plek === 'rechtsboven') { top = r.top + 8; left = r.right - b.width - 8; }
            else if (plek === 'achter') {
                // Direct achter de laatste regel tekst (bijv. van een titel)
                var bereik = document.createRange();
                bereik.selectNodeContents(doel);
                var regels = bereik.getClientRects();
                var laatste = regels.length ? regels[regels.length - 1] : r;
                top = laatste.top + (laatste.height - b.height) / 2;
                left = Math.min(laatste.right + 10, r.right + 10);
            }
            else if (plek === 'onder') top = r.bottom + 6;
            else {
                top = r.top - b.height - 6;
                if (top < adminbalk + 4) top = Math.min(r.bottom + 6, window.innerHeight - b.height - 8);
                if (plek === 'rechts') left = r.right - b.width;
            }
            if (opties.plaats) { var eigen = opties.plaats(r, b); top = eigen.top; left = eigen.left; }
            knop.style.top = Math.round(Math.max(top, adminbalk + 4)) + 'px';
            knop.style.left = Math.round(Math.min(Math.max(left, 8), window.innerWidth - b.width - 8)) + 'px';
        }
        if (opties.sleep) {
            knop.addEventListener('pointerdown', function (e) {
                if (e.button !== 0 || !doel) return;
                e.preventDefault();
                var d = doel;
                knop.hidden = true;
                opties.sleep(e, d);
            });
        }
        knop.addEventListener('click', function (e) {
            if (opties.sleep) { e.preventDefault(); return; }
            if (opties.href) { if (doel) knop.href = opties.href(doel); return; }
            e.preventDefault();
            var d = doel;
            weg();
            if (d) opties.klik(d);
        });
        knop.addEventListener('mouseenter', function () { clearTimeout(timer); });
        knop.addEventListener('mouseleave', function () { timer = setTimeout(weg, 200); });
        document.addEventListener('mouseover', function (e) {
            if (bezig || sleep || lade || document.querySelector('.mk-builder-dialoog, .mk-builder-menupaneel, .mk-builder-mobiel')) return;
            var el = opties.vind(doelVan(e));
            if (!el) return;
            clearTimeout(timer);
            if (el === doel && !knop.hidden) return;
            if (doel) doel.classList.remove('is-zweef-hover');
            doel = el;
            el.classList.add('is-zweef-hover');
            if (opties.href) knop.href = opties.href(el);
            plaats();
        });
        document.addEventListener('mouseout', function (e) {
            if (!doel) return;
            var naar = e.relatedTarget;
            if (naar && (doel.contains(naar) || knop.contains(naar))) return;
            if (opties.vind(doelVan(e)) !== doel) return;
            timer = setTimeout(weg, 200);
        });
        window.addEventListener('scroll', function () { if (doel) plaats(); }, { passive: true });
        return knop;
    }

    // ══ Het paneel: kiezen op niveau (sectie, kolom, onderdeel) en het pad ══
    // Klikken kiest: op een onderdeel (titel, tekst, knop, ...) dat onderdeel, in een kolom die
    // kolom, elders in de sectie de sectie. Het paneel rechts toont wat bij die keuze hoort; bovenin
    // het pad (Pagina › Diensten › Kolom 2 › Tekst). Esc of een stap in het pad: een niveau hoger.
    // De bedieningen zelf (keuzes, kleuren, ruimte, inhoud, link, kopniveau, berichten) zijn de
    // bestaande; ze staan nu in het paneel in plaats van in een zwevend menu (zie openMenuBij).

    var PANEEL_VAST = 1200; // vanaf deze breedte staat het paneel naast de pagina, smaller erover

    function maakPaneel() {
        paneel = maak('aside', 'mk-builder-paneel mk-ui is-leeg',
            '<div class="mk-builder-paneel__tabs" role="tablist">' +
                '<button type="button" role="tab" data-tab="instellingen">' + icoon('instellingen') + '<span>Instellingen</span></button>' +
                '<button type="button" role="tab" data-tab="structuur">' + icoon('lijst') + '<span>Structuur</span></button>' +
            '</div>' +
            '<div class="mk-builder-paneel__kop">' +
                '<nav class="mk-builder-pad" aria-label="Waar je bent"></nav>' +
                '<button type="button" class="mk-builder-ikoon mk-builder-paneel__sluit" aria-label="Paneel sluiten" data-tip="Sluiten">' + icoon('sluit') + '</button>' +
            '</div>' +
            '<div class="mk-builder-paneel__acties" hidden>' +
                '<div class="mk-builder-paneel__vastinfo" hidden><span class="mk-builder-blokbalk__vastlabel"></span><a class="mk-btn mk-btn--secondary" data-actie="vast-editor" href="" target="_blank" rel="noopener">' + icoon('editor') + '<span>Openen in de editor</span></a></div>' +
                '<div class="mk-builder-paneel__knoppen">' +
                    '<button type="button" class="mk-btn" data-actie="instellingen">' + icoon('bewerken') + '<span>Alle instellingen</span></button>' +
                    '<button type="button" class="mk-btn mk-btn--secondary" data-actie="berichten" aria-expanded="false" hidden>' + icoon('berichten') + '<span>Berichten kiezen</span></button>' +
                    '<a class="mk-btn mk-btn--secondary" data-actie="naar-instellingen" href="" hidden>' + icoon('tandwiel') + '<span>Naar instellingen</span></a>' +
                    '<a class="mk-btn mk-btn--secondary" data-actie="blok-editor" href="" hidden>' + icoon('editor') + '<span>In de editor</span></a>' +
                    '<button type="button" class="mk-btn mk-btn--secondary" data-actie="vast-maken" hidden>' + icoon('site') + '<span>Vast blok maken</span></button>' +
                '</div>' +
            '</div>' +
            '<div class="mk-builder-paneel__vak"></div>' +
            '<div class="mk-builder-structuur" role="tabpanel" aria-label="Structuur van de pagina" hidden></div>');
        paneel.setAttribute('aria-label', 'Instellingen van wat je gekozen hebt');
        structuurVak = paneel.querySelector('.mk-builder-structuur');
        paneel.querySelector('.mk-builder-paneel__tabs').addEventListener('click', function (e) {
            var t = e.target.closest('[data-tab]');
            if (t) zetTab(t.getAttribute('data-tab'));
        });
        koppelStructuur();
        paneelPad = paneel.querySelector('.mk-builder-pad');
        paneelActies = paneel.querySelector('.mk-builder-paneel__acties');
        paneelVak = paneel.querySelector('.mk-builder-paneel__vak');
        paneel.querySelector('.mk-builder-paneel__sluit').addEventListener('click', function () { selecteerBlok(null); });
        paneel.addEventListener('mouseover', wijsAanVanuitPaneel);
        paneel.addEventListener('mouseleave', function () { wijsAanVanuitPaneel(null); });
        paneelPad.addEventListener('click', function (e) {
            var stap = e.target.closest('[data-niveau]');
            if (!stap) return;
            e.preventDefault();
            naarNiveau(stap.getAttribute('data-niveau') || null);
        });
        document.body.appendChild(paneel);

        var vast = window.matchMedia('(min-width: ' + PANEEL_VAST + 'px)');
        var zetModus = function () {
            document.documentElement.classList.toggle('mk-builder-paneel-vast', vast.matches);
            document.documentElement.classList.toggle('mk-builder-paneel-over', !vast.matches);
            plaatsSectie();
            if (blokbalk && !blokbalk.hidden) plaatsGreep();
        };
        zetModus();
        if (vast.addEventListener) vast.addEventListener('change', zetModus);
        zetTab(paneelTab);
        toonPaneel();
    }

    function zetInPaneel(menu) {
        if (invoegen && menu !== invoegen) stopInvoegen();
        if (!paneel) { document.body.appendChild(menu); return; }
        paneelVak.innerHTML = '';
        paneelVak.appendChild(menu);
        // Tips (oranje) bij wat gekozen is, onder de kop
        if (menu._soort !== 'toevoegen' && menu._soort !== 'site' && keuze && geselecteerd) {
            var ke = keuzeElementen();
            var vak = tipsVak(keuze.niveau === 'onderdeel' ? ke.item : keuze.niveau === 'kolom' ? ke.rij : ke.blok);
            // Na de kop en (bij een vast blok) na de groene melding
            var na = menu.querySelector(':scope > .mk-builder-vastmelding') || menu.querySelector('.mk-builder-snel__kop');
            if (vak) menu.insertBefore(vak, na ? na.nextSibling : menu.firstChild);
        }
        paneel.classList.remove('is-leeg');
        tekenPad();
    }

    // ══ Structuur: de pagina als boom in het paneel ══
    // Header en footer (hele website), de secties, hun kolommen en de onderdelen daarin. Klik kiest
    // op de pagina en scrolt erheen; slepen aan het greepje verplaatst een sectie, of een onderdeel
    // binnen zijn kolom of naar een andere kolom (zelfde regels als op de pagina).
    var paneelTab = (function () { try { return localStorage.getItem('mkBuilderTab') === 'structuur' ? 'structuur' : 'instellingen'; } catch (e) { return 'instellingen'; } })();
    var structuurVak = null, structuurOpen = {}, structuurRaf = 0, structuurSleep = null, structuurWijst = null;

    function zetTab(tab) {
        paneelTab = tab === 'structuur' ? 'structuur' : 'instellingen';
        try { localStorage.setItem('mkBuilderTab', paneelTab); } catch (e) {}
        paneel.classList.toggle('is-structuur', paneelTab === 'structuur');
        paneel.querySelectorAll('[data-tab]').forEach(function (t) {
            var aan = t.getAttribute('data-tab') === paneelTab;
            t.classList.toggle('is-actief', aan);
            t.setAttribute('aria-selected', aan ? 'true' : 'false');
        });
        structuurVak.hidden = paneelTab !== 'structuur';
        if (paneelTab === 'structuur') tekenStructuur();
    }

    function structuurLater() {
        if (!structuurVak || paneelTab !== 'structuur' || structuurRaf) return;
        structuurRaf = requestAnimationFrame(function () { structuurRaf = 0; tekenStructuur(); });
    }

    function kort(tekst, n) {
        tekst = (tekst || '').replace(/\s+/g, ' ').trim();
        return tekst.length > n ? tekst.slice(0, n - 1) + '…' : tekst;
    }

    function tekenStructuur() {
        if (!structuurVak || paneelTab !== 'structuur' || structuurSleep) return;
        var scroll = structuurVak.scrollTop;
        structuurVak.innerHTML = '';
        var lijst = maak('ol', 'mk-structuur');
        var zones = siteZones();
        var rij = function (klasse, html) { return maak('div', 'mk-structuur__rij ' + klasse, html); };
        var siteRij = function (zone, naam) {
            var li = maak('li', 'mk-structuur__site');
            var r = rij('mk-structuur__rij--site', '<span class="mk-structuur__ruimte"></span><strong></strong><span class="mk-structuur__label">Hele website</span>');
            r.querySelector('strong').textContent = naam;
            r._zone = zone;
            li.appendChild(r);
            return li;
        };
        var header = zones.filter(function (z) { return z.tagName === 'HEADER'; })[0];
        var footer = zones.filter(function (z) { return z.tagName === 'FOOTER'; })[0];
        if (header) lijst.appendChild(siteRij(header, 'Header'));
        var magSlepen = structuurMag();
        blokkenOpVolgorde().forEach(function (b) {
            var idx = b.getAttribute('data-mk-blok-index');
            var rijen = rijenVanBlok(b);
            var gekozen = b === geselecteerd;
            var open = rijen.length > 0 && (Object.prototype.hasOwnProperty.call(structuurOpen, idx) ? structuurOpen[idx] : gekozen);
            var li = maak('li', 'mk-structuur__sectie' + (open ? ' is-open' : ''));
            li._blok = b;
            var r = rij('mk-structuur__rij--sectie' + (gekozen && keuze && keuze.niveau === 'sectie' ? ' is-gekozen' : '') + (gekozen ? ' is-binnen' : '') + (bron(b).vast ? ' is-vastblok' : ''),
                (rijen.length ? '<button type="button" class="mk-structuur__open" aria-label="Openen" aria-expanded="' + open + '">' + icoon('in') + '</button>' : '<span class="mk-structuur__ruimte"></span>') +
                (magSlepen && !zitVast(b, 'move') ? '<span class="mk-structuur__greep" data-sleep="sectie" aria-label="Slepen">' + icoon('greep') + '</span>' : '<span class="mk-structuur__ruimte"></span>') +
                '<span class="mk-structuur__tekst"><strong></strong><small></small></span>' +
                (bron(b).vast ? '<span class="mk-structuur__label mk-structuur__label--vast">Vast blok</span>' : ''));
            r.querySelector('strong').textContent = b.getAttribute('data-mk-blok-titel') || 'Sectie';
            r.querySelector('small').textContent = samenvatting(b);
            if (tipsVoor(b).length) { var stip = maak('span', 'mk-structuur__tip'); stip.title = 'Heeft tips'; r.appendChild(stip); }
            r._blok = b;
            li.appendChild(r);
            if (open) {
                var kolommen = maak('ol', 'mk-structuur__kolommen');
                rijen.forEach(function (k) {
                    var lijstNaam = k.getAttribute('data-mk-rij'), nr = parseInt(k.getAttribute('data-mk-rij-nr'), 10);
                    var kli = maak('li', 'mk-structuur__kolom');
                    kli._rij = k;
                    kli._blok = b;
                    var kr = rij('mk-structuur__rij--kolom' + (gekozen && keuze && keuze.niveau === 'kolom' && keuze.lijst === lijstNaam && keuze.nr === nr ? ' is-gekozen' : ''), '<span class="mk-structuur__ruimte"></span><strong></strong>');
                    kr.querySelector('strong').textContent = rijLabel(k) + ' ' + (nr + 1);
                    kr._blok = b; kr._rij = k;
                    kli.appendChild(kr);
                    var items = maak('ol', 'mk-structuur__items');
                    Array.prototype.forEach.call(k.querySelectorAll('[data-mk-item]'), function (it) {
                        var soort = it.getAttribute('data-mk-item');
                        var ili = maak('li', 'mk-structuur__item');
                        var ir = rij('mk-structuur__rij--item' + (gekozen && keuze && keuze.niveau === 'onderdeel' && keuze.lijst === lijstNaam && keuze.nr === nr && keuze.soort === soort ? ' is-gekozen' : ''),
                            '<span class="mk-structuur__greep" data-sleep="item" aria-label="Slepen">' + icoon('greep') + '</span><span class="mk-structuur__tekst"><strong></strong><small></small></span>');
                        ir.querySelector('strong').textContent = soortLabel(b, lijstNaam, soort);
                        ir.querySelector('small').textContent = kort(it.textContent, 40) || (it.querySelector('img') || it.tagName === 'IMG' ? 'Afbeelding' : '');
                        ir._blok = b; ir._rij = k; ir._item = it; ir._soort = soort;
                        ili.appendChild(ir);
                        items.appendChild(ili);
                    });
                    if (!items.children.length) items.appendChild(maak('li', 'mk-structuur__leeg', 'Leeg'));
                    kli.appendChild(items);
                    kolommen.appendChild(kli);
                });
                li.appendChild(kolommen);
            }
            lijst.appendChild(li);
        });
        if (footer) lijst.appendChild(siteRij(footer, 'Footer'));
        structuurVak.appendChild(lijst);
        var uitleg = maak('p', 'mk-structuur__uitleg');
        uitleg.textContent = 'Klik om te kiezen. Sleep aan het greepje om een sectie of onderdeel te verplaatsen, ook naar een andere kolom.';
        structuurVak.appendChild(uitleg);
        structuurVak.scrollTop = scroll;
    }

    // Kies wat bij een regel hoort en zet het in beeld
    function kiesUitStructuur(r) {
        var inBeeld = function (el) {
            if (!el) return;
            var b = el.getBoundingClientRect();
            if (b.top < bovenrand() + 20 || b.top > window.innerHeight - 80) window.scrollBy({ top: b.top - bovenrand() - 80, behavior: 'smooth' });
        };
        if (r._zone) { inBeeld(r._zone); return; }
        var b = r._blok;
        if (!b || !b.isConnected) return;
        if (r._item) {
            kiesDeel({ niveau: 'onderdeel', lijst: r._rij.getAttribute('data-mk-rij'), nr: parseInt(r._rij.getAttribute('data-mk-rij-nr'), 10), soort: r._soort }, b);
            inBeeld(r._item);
        } else if (r._rij) {
            kiesDeel({ niveau: 'kolom', lijst: r._rij.getAttribute('data-mk-rij'), nr: parseInt(r._rij.getAttribute('data-mk-rij-nr'), 10) }, b);
            inBeeld(r._rij);
        } else {
            kiesDeel({ niveau: 'sectie' }, b);
            inBeeld(b);
        }
        structuurLater();
    }

    function wijsVanuitStructuur(el) {
        if (structuurWijst && structuurWijst !== el) structuurWijst.classList.remove('mk-paneel-wijst');
        structuurWijst = el && el.isConnected ? el : null;
        if (structuurWijst) structuurWijst.classList.add('mk-paneel-wijst');
    }

    function koppelStructuur() {
        structuurVak.addEventListener('click', function (e) {
            if (structuurSleep) return;
            var open = e.target.closest('.mk-structuur__open');
            var r = e.target.closest('.mk-structuur__rij');
            if (!r) return;
            if (open) {
                var idx = r._blok.getAttribute('data-mk-blok-index');
                var li = r.parentNode;
                structuurOpen[idx] = !li.classList.contains('is-open');
                tekenStructuur();
                return;
            }
            kiesUitStructuur(r);
        });
        structuurVak.addEventListener('mouseover', function (e) {
            if (structuurSleep) return;
            var r = e.target.closest('.mk-structuur__rij');
            wijsVanuitStructuur(r ? (r._item || r._rij || r._zone || r._blok) : null);
        });
        structuurVak.addEventListener('mouseleave', function () { wijsVanuitStructuur(null); });
        structuurVak.addEventListener('pointerdown', function (e) {
            var g = e.target.closest('.mk-structuur__greep');
            if (!g || e.button !== 0 || bezig || geblokkeerd) return;
            e.preventDefault();
            sleepInStructuur(e, g.closest('.mk-structuur__rij'), g.getAttribute('data-sleep'));
        });
    }

    // Slepen in de lijst: een lijn toont waar het komt. Een sectie tussen de secties; een onderdeel
    // tussen de onderdelen van een kolom (ook een andere kolom). Een kolom waar het niet kan, wordt rood.
    function sleepInStructuur(e, r, soort) {
        wijsVanuitStructuur(null);
        var blok = r._blok;
        if (soort === 'item') {
            // Alle secties waar het heen kan open, zodat hun kolommen te zien zijn
            blokkenOpVolgorde().forEach(function (b) { if (magNaarBlok(blok, b) && rijenVanBlok(b).length) structuurOpen[b.getAttribute('data-mk-blok-index')] = true; });
            var item = r._item;
            tekenStructuur();
            r = Array.prototype.filter.call(structuurVak.querySelectorAll('.mk-structuur__rij--item'), function (x) { return x._item === item; })[0];
            if (!r) return;
        }
        var lijn = maak('div', 'mk-structuur__lijn');
        structuurVak.appendChild(lijn);
        r.classList.add('is-gesleept');
        document.documentElement.classList.add('mk-sleept-structuur');
        var doel = null; // sectie: { k } ; item: { kolom: li, plek, mag }
        var bewogen = false, x0 = e.clientX, y0 = e.clientY;
        structuurSleep = { r: r };
        var vakTop = function () { return structuurVak.getBoundingClientRect().top - structuurVak.scrollTop; };
        function zetLijn(y, links) {
            lijn.hidden = y === null;
            if (y === null) return;
            lijn.style.top = (y - vakTop() - 1) + 'px';
            lijn.style.left = (links || 8) + 'px';
        }
        function rood(kli) {
            structuurVak.querySelectorAll('.mk-structuur__kolom.is-geweigerd, .mk-structuur__kolom.is-doel').forEach(function (k) { k.classList.remove('is-geweigerd', 'is-doel'); });
            if (kli) kli.classList.add(doel && doel.mag ? 'is-doel' : 'is-geweigerd');
        }
        function beweeg(ev) {
            if (!bewogen && Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 4) return;
            bewogen = true;
            // Bij de rand van de lijst: meescrollen
            var vb = structuurVak.getBoundingClientRect();
            if (ev.clientY < vb.top + 30) structuurVak.scrollTop -= 12;
            else if (ev.clientY > vb.bottom - 30) structuurVak.scrollTop += 12;
            var y = ev.clientY;
            if (soort === 'sectie') {
                var secties = Array.prototype.filter.call(structuurVak.querySelectorAll('.mk-structuur__sectie'), function (li) { return li._blok !== blok; });
                var k = secties.length;
                for (var i = 0; i < secties.length; i++) {
                    var sr = secties[i].getBoundingClientRect();
                    if (y < sr.top + Math.min(sr.height, 44) / 2) { k = i; break; }
                }
                doel = { k: k, voor: secties[k] ? secties[k]._blok : null };
                var ly = secties[k] ? secties[k].getBoundingClientRect().top : (secties.length ? secties[secties.length - 1].getBoundingClientRect().bottom : null);
                zetLijn(ly, 8);
                return;
            }
            var kolommen = Array.prototype.filter.call(structuurVak.querySelectorAll('.mk-structuur__kolom'), function (kli) { return magNaarBlok(blok, kli._blok); });
            var kli = kolommen.filter(function (k) { var b = k.getBoundingClientRect(); return y >= b.top && y <= b.bottom; })[0];
            if (!kli) { doel = null; rood(null); zetLijn(null); return; }
            var eigen = kli._rij === r._rij;
            var heeft = !eigen && !!kli._rij.querySelector('[data-mk-item="' + r._soort + '"]');
            var items = Array.prototype.filter.call(kli.querySelectorAll('.mk-structuur__item'), function (li) { return li.firstChild !== r; });
            var plek = items.length;
            for (var j = 0; j < items.length; j++) {
                var ib = items[j].getBoundingClientRect();
                if (y < ib.top + ib.height / 2) { plek = j; break; }
            }
            doel = { kolom: kli, plek: plek, mag: !heeft };
            rood(kli);
            if (heeft) { zetLijn(null); return; }
            var ly2 = items[plek] ? items[plek].getBoundingClientRect().top : (items.length ? items[items.length - 1].getBoundingClientRect().bottom : kli.firstChild.getBoundingClientRect().bottom);
            zetLijn(ly2, 44);
        }
        function klaar(ev) {
            document.removeEventListener('pointermove', beweeg);
            document.removeEventListener('pointerup', klaar);
            document.removeEventListener('keydown', esc, true);
            lijn.remove();
            document.documentElement.classList.remove('mk-sleept-structuur');
            structuurSleep = null;
            var d = ev && ev.type === 'pointerup' && bewogen ? doel : null;
            if (!d) { tekenStructuur(); if (!bewogen && ev && ev.type === 'pointerup') kiesUitStructuur(r); return; }
            if (soort === 'sectie') {
                var nr = nrVan(blok);
                var doelNr = d.voor ? nrVan(d.voor) : aantal;
                var naar = doelNr > nr ? doelNr - 1 : doelNr;
                naar = Math.max(0, Math.min(aantal - 1, naar));
                tekenStructuur();
                if (naar !== nr) verplaats(blok, naar);
                return;
            }
            tekenStructuur();
            if (!d.mag) return;
            var i = itemInfo(r._item);
            if (!i) return;
            var doelRij = d.kolom._rij;
            var volgorde = volgordeVan(doelRij).filter(function (x) { return x !== i.soort; });
            volgorde.splice(Math.min(d.plek, volgorde.length), 0, i.soort);
            if (doelRij === i.rij) {
                if (volgorde.join(',') !== volgordeVan(i.rij).join(',')) rijActie(i.blok, { lijst: i.lijst, actie: 'volgorde', rij: i.nr, volgorde: volgorde }, 'Verplaatst in de kolom.');
                return;
            }
            verplaatsOnderdeel(i, doelRij, volgorde, null);
        }
        function esc(ev) { if (ev.key === 'Escape') { ev.stopPropagation(); bewogen = false; klaar(null); } }
        document.addEventListener('pointermove', beweeg);
        document.addEventListener('pointerup', klaar);
        document.addEventListener('keydown', esc, true);
    }

    // Wat er onder de muis/klik zit: { niveau, lijst, nr, soort } binnen het blok
    function deelVan(el, blok) {
        var rij = el.closest('[data-mk-rij]');
        if (!rij || !blok.contains(rij)) return { niveau: 'sectie' };
        var deel = { niveau: 'kolom', lijst: rij.getAttribute('data-mk-rij'), nr: parseInt(rij.getAttribute('data-mk-rij-nr'), 10) };
        var item = el.closest('[data-mk-item]');
        if (item && rij.contains(item)) { deel.niveau = 'onderdeel'; deel.soort = item.getAttribute('data-mk-item'); }
        return deel;
    }

    function zelfdeKeuze(a, b) {
        if (!a || !b) return a === b;
        return a.niveau === b.niveau && a.lijst === b.lijst && a.nr === b.nr && a.soort === b.soort;
    }

    function kiesDeel(deel, blok) {
        if (blok === geselecteerd && zelfdeKeuze(deel, keuze)) return;
        kiesBezig = true;
        try { selecteerBlok(blok); } finally { kiesBezig = false; }
        keuze = blok ? deel : null;
        markeerKeuze();
        toonPaneel();
    }

    // Een niveau hoger (of lager, vanuit het pad): 'sectie', 'kolom' of null (niets gekozen)
    function naarNiveau(niveau) {
        if (!niveau || !geselecteerd) { selecteerBlok(null); return; }
        var nieuw = { niveau: niveau };
        if (niveau !== 'sectie' && keuze) { nieuw.lijst = keuze.lijst; nieuw.nr = keuze.nr; }
        if (niveau === 'onderdeel' && keuze) nieuw.soort = keuze.soort;
        kiesDeel(nieuw, geselecteerd);
    }

    function keuzeElementen() {
        var uit = { blok: geselecteerd && geselecteerd.isConnected ? geselecteerd : null, rij: null, item: null };
        if (!uit.blok || !keuze || keuze.niveau === 'sectie') return uit;
        uit.rij = rijenVanBlok(uit.blok).filter(function (r) { return r.getAttribute('data-mk-rij') === keuze.lijst && parseInt(r.getAttribute('data-mk-rij-nr'), 10) === keuze.nr; })[0] || null;
        if (uit.rij && keuze.niveau === 'onderdeel') uit.item = uit.rij.querySelector('[data-mk-item="' + keuze.soort + '"]');
        return uit;
    }

    // De gekozen kolom en het gekozen onderdeel krijgen een lijn. Bestaat het niet meer (bijv.
    // weggehaald), dan gaat de keuze een niveau omhoog.
    function markeerKeuze() {
        document.querySelectorAll('.mk-keuze-rij, .mk-keuze-item').forEach(function (n) { n.classList.remove('mk-keuze-rij', 'mk-keuze-item'); });
        if (!keuze) { plaatsKeuzeBalk(); return plaatsRuimteBanden(); }
        var el = keuzeElementen();
        if (keuze.niveau === 'onderdeel' && !el.item) { keuze = el.rij ? { niveau: 'kolom', lijst: keuze.lijst, nr: keuze.nr } : { niveau: 'sectie' }; }
        else if (keuze.niveau === 'kolom' && !el.rij) keuze = { niveau: 'sectie' };
        if (el.rij && keuze.niveau === 'kolom') el.rij.classList.add('mk-keuze-rij');
        if (el.item && keuze.niveau === 'onderdeel') el.item.classList.add('mk-keuze-item');
        // Werkbalk van de sectie alleen als de sectie zelf gekozen is
        if (blokbalk && geselecteerd) {
            var balkUit = geblokkeerd || !!sleep || keuze.niveau !== 'sectie';
            if (blokbalk.hidden !== balkUit) { blokbalk.hidden = balkUit; if (!balkUit) plaatsGreep(); }
        }
        plaatsRuimteBanden();
        plaatsKeuzeBalk();
        structuurLater();
    }

    function soortLabel(blok, lijst, soort) {
        var c = snelCache[blok.getAttribute('data-mk-blok-index')];
        var k = c && c.rijen && c.rijen[lijst] ? (c.rijen[lijst].soortKeuzes || []).filter(function (x) { return x.waarde === soort; })[0] : null;
        return k ? k.label : soort.charAt(0).toUpperCase() + soort.slice(1).replace(/_/g, ' ');
    }

    // Pagina › Sectie › Kolom 2 › Tekst (elke stap behalve de laatste is een knop)
    function tekenPad() {
        if (!paneelPad) return;
        var stappen = [{ tekst: cfg.titel || 'Pagina', niveau: '' }];
        var el = keuzeElementen();
        if (snelMenu && snelMenu._soort === 'site') stappen = [{ tekst: 'Hele website', niveau: '' }];
        else if (el.blok) {
            stappen.push({ tekst: el.blok.getAttribute('data-mk-blok-titel') || 'Sectie', niveau: 'sectie' });
            if (keuze && keuze.niveau !== 'sectie' && el.rij) stappen.push({ tekst: rijLabel(el.rij) + ' ' + (keuze.nr + 1), niveau: 'kolom' });
            if (keuze && keuze.niveau === 'onderdeel' && el.item) stappen.push({ tekst: soortLabel(el.blok, keuze.lijst, keuze.soort), niveau: 'onderdeel' });
        }
        paneelPad.innerHTML = '';
        stappen.forEach(function (s, i) {
            var laatste = i === stappen.length - 1;
            if (i) paneelPad.appendChild(maak('span', 'mk-builder-pad__scheiding', '›'));
            var stap = maak(laatste ? 'span' : 'button', 'mk-builder-pad__stap' + (laatste ? ' is-huidig' : ''));
            stap.textContent = s.tekst;
            if (laatste) stap.setAttribute('aria-current', 'true');
            else { stap.type = 'button'; stap.setAttribute('data-niveau', s.niveau); }
            paneelPad.appendChild(stap);
        });
    }

    // Wat het paneel toont, bij de huidige keuze
    function toonPaneel() {
        if (!paneel) return;
        clearTimeout(paneelTerug);
        var el = keuzeElementen();
        paneel.classList.toggle('is-leeg', !el.blok);
        paneelActies.hidden = !el.blok || !keuze || keuze.niveau !== 'sectie';
        tekenPad();
        if (!el.blok || !keuze) return toonLeegPaneel();
        if (keuze.niveau === 'onderdeel' && el.item) return openOnderdeel(el.item);
        if (keuze.niveau === 'kolom' && el.rij) return openRij(el.rij);
        var metVelden = el.blok.hasAttribute('data-mk-blok-velden') && cfg.snel;
        if (metVelden) return toonSnel(el.blok);
        toonLeegPaneel('Dit blok heeft hier geen instellingen. Verplaatsen en verwijderen kan met de knoppen boven het blok; de inhoud pas je aan in de editor.');
    }

    function toonLeegPaneel(tekst) {
        if (invoegen) stopInvoegen();
        if (snelMenu) { snelMenu.remove(); snelMenu = null; }
        paneelVak.innerHTML = '';
        var leeg = maak('div', 'mk-builder-paneel__leeg');
        leeg.innerHTML = '<span class="mk-builder-paneel__leegicoon" aria-hidden="true">' + icoon('instellingen') + '</span><strong></strong><p></p>';
        leeg.querySelector('strong').textContent = tekst ? 'Geen instellingen' : 'Kies wat je wilt aanpassen';
        leeg.querySelector('p').textContent = tekst || 'Klik op een sectie, een kolom of een onderdeel (titel, tekst, knop) op de pagina. Hier zie je dan de instellingen. Klik op een tekst om hem meteen te typen.';
        paneelVak.appendChild(leeg);
        // Betaversie: zichtbaar zolang er niets gekozen is
        if (cfg.feedback && !tekst) {
            var beta = maak('div', 'mk-paneel-beta', '<span class="mk-builder-beta__label">Beta</span><div><strong>Live bewerken is nog in ontwikkeling</strong><p>Zie je een fout of heb je een idee? Laat het ons weten, het liefst met een schermafbeelding erbij.</p><button type="button" class="mk-btn mk-btn--secondary" data-actie="feedback">' + icoon('bericht') + '<span>Feedback geven</span></button></div>');
            beta.querySelector('[data-actie="feedback"]').addEventListener('click', toonFeedback);
            paneelVak.appendChild(beta);
        }
    }

    // Eén onderdeel van een kolom: wat bij dat onderdeel hoort (kopniveau, link, foto) en acties
    function openOnderdeel(itemEl) {
        var i = itemInfo(itemEl);
        if (!i || geblokkeerd) return;
        var index = i.blok.getAttribute('data-mk-blok-index');
        var plek = '[data-mk-rij="' + i.lijst + '"][data-mk-rij-nr="' + i.nr + '"] [data-mk-item="' + i.soort + '"]';
        var anker = zoeker(index, plek);
        var menu = openMenuBij('onderdeel', i.blok, soortLabel(i.blok, i.lijst, i.soort), rijLabel(i.rij) + ' ' + (i.nr + 1), anker, false, function () { var a = anker(); if (a) openOnderdeel(a); });
        var inhoud = menu.querySelector('.mk-builder-snel__inhoud');
        inhoud.innerHTML = '';
        var zoek = function (sel) { return itemEl.matches(sel) ? itemEl : itemEl.querySelector(sel); };

        var niveauEl = zoek('[data-mk-niveau]');
        if (niveauEl) inhoud.appendChild(paneelGroep('Kopniveau', maakNiveau(niveauEl, index, zoeker(index, plek + ', ' + plek + ' [data-mk-niveau]')))).setAttribute('data-namen', niveauEl.getAttribute('data-mk-niveau'));
        var linkEl = zoek('[data-mk-soort="link"][data-mk-veld]');
        if (linkEl) inhoud.appendChild(paneelGroep('Link', maakLink(linkEl, index))).setAttribute('data-namen', linkEl.getAttribute('data-mk-veld'));
        var foto = zoek('[data-mk-soort="afbeelding"].mk-bewerkbaar');
        if (foto) {
            var fk = maak('button', 'mk-btn mk-btn--secondary', icoon('bewerken') + '<span>Foto wijzigen</span>');
            fk.type = 'button';
            fk.addEventListener('click', function () { kiesAfbeelding(foto); });
            inhoud.appendChild(paneelGroep('Foto', fk));
        }
        var tekst = zoek('[data-mk-veld]:not([data-mk-soort="afbeelding"]):not([data-mk-soort="link"])');
        if (tekst) {
            var uitleg = maak('p', 'mk-berichten__uitleg');
            uitleg.textContent = 'Klik op de tekst op de pagina om hem te typen.' + (soortVan(tekst) === 'html' ? ' Tekstgrootte, vet, cursief, lijsten en links staan dan in de balk bovenin.' : '');
            inhoud.appendChild(paneelGroep('Tekst', uitleg));
        }

        // Acties: verplaatsen in de kolom, iets eronder zetten, weghalen
        var acties = maak('div', 'mk-paneel-acties');
        var volgorde = volgordeVan(i.rij);
        var plaats = volgorde.indexOf(i.soort);
        var knop = function (tekst, ic, klasse, doe, uit) {
            var k = maak('button', 'mk-btn ' + (klasse || 'mk-btn--secondary'), icoon(ic) + '<span>' + tekst + '</span>');
            k.type = 'button';
            k.disabled = !!uit;
            k.addEventListener('click', doe);
            acties.appendChild(k);
            return k;
        };
        // Het onderdeel zoals het nu op de pagina staat (na een live voorbeeld is het een nieuw element)
        var nu = function () { var a = anker(); return (a && itemInfo(a)) || i; };
        if (volgorde.length > 1) {
            knop('Omhoog', 'omhoog', '', function () { verplaatsItem(nu(), -1); }, plaats <= 0).setAttribute('data-actie', 'item-omhoog');
            knop('Omlaag', 'omlaag', '', function () { verplaatsItem(nu(), 1); }, plaats >= volgorde.length - 1).setAttribute('data-actie', 'item-omlaag');
        }
        knop('Onderdeel toevoegen', 'plus', '', function () { itemToevoegen(nu()); }).setAttribute('data-actie', 'item-toevoegen');
        var enig = enigeItem(i);
        var kolommen = rijenVanBlok(i.blok).length;
        if (!enig) knop('Weghalen', 'weg', 'mk-btn--secondary mk-paneel-gevaar', function () { itemWeg(nu()); }).setAttribute('data-actie', 'item-weg');
        else if (kolommen > 1) knop(rijLabel(i.rij) + ' ' + (i.nr + 1) + ' verwijderen', 'weg', 'mk-btn--secondary mk-paneel-gevaar', function () {
            haalSnel(i.blok).then(function (data) { verwijderRij(i.blok, index, i.lijst, i.nr, rijLabel(i.rij) + ' ' + (i.nr + 1), data); }).catch(function (err) { zetStatus(err.message, 'fout'); });
        }).setAttribute('data-actie', 'item-weg');
        var actieGroep = inhoud.appendChild(paneelGroep('Onderdeel', acties));
        markeerGewijzigd();
        menu.querySelector('.mk-builder-snel__voet span').textContent = 'Verplaatsen, toevoegen en weghalen worden meteen opgeslagen; Ongedaan maken zet het terug.';
        // Het label (bijv. "Cijfer") komt uit de keuzes van het blok: daarna het pad bijwerken.
        // Plus de instellingen van dit onderdeel zelf: de velden van de rij die met de soort
        // beginnen (bijv. berichten_soort en berichten_aantal bij Berichten, knop_stijl bij Knop).
        haalSnel(i.blok).then(function (data) {
            if (snelMenu !== menu) return;
            menu.querySelector('.mk-builder-snel__kop strong').textContent = soortLabel(i.blok, i.lijst, i.soort);
            var info = data.rijen && data.rijen[i.lijst];
            if (info && info.waarden[i.nr]) {
                var zichtbaar = info.zichtbaar ? info.zichtbaar[i.nr] : null;
                var velden = maak('div', 'mk-paneel-onderdeel-velden');
                info.velden.forEach(function (v) {
                    if (v.naam.indexOf(i.soort + '_') !== 0 || v.naam === 'titel_niveau' || ruimteKant(v.naam)) return;
                    if (zichtbaar && zichtbaar.indexOf(v.naam) === -1) return;
                    var volledig = i.lijst + '_' + i.nr + '_' + v.naam;
                    var rij = maak('div', 'mk-snel-veld');
                    rij.setAttribute('data-namen', volledig);
                    rij.setAttribute('data-type', v.type);
                    var label = maak('div', 'mk-snel-veld__label');
                    label.textContent = v.label;
                    rij.appendChild(label);
                    rij.appendChild(maakBediening({ naam: volledig, label: v.label, type: v.type, keuzes: v.keuzes, leeg: v.leeg, min: v.min, max: v.max }, huidigeWaarde(index, volledig, info.waarden[i.nr][v.naam], v.standaard), data.palet || [], function (w) { zetSnel(index, volledig, w, v.label.toLowerCase()); }));
                    velden.appendChild(rij);
                });
                if (velden.children.length) {
                    inhoud.insertBefore(paneelGroep('Instellingen', velden), actieGroep);
                    markeerGewijzigd();
                }
            }
            tekenPad();
        }).catch(function () {});
    }

    // Een groep in het paneel: kopje en inhoud
    function paneelGroep(titel, inhoud) {
        var g = maak('section', 'mk-paneel-groep');
        var h = maak('h3', 'mk-paneel-groep__titel');
        h.textContent = titel;
        g.appendChild(h);
        g.appendChild(inhoud);
        return g;
    }

    // ══ Handvat bij een gekozen kolom of onderdeel ══
    // Boven het gekozen element, net als bij een sectie: de naam (bij een onderdeel ook het
    // sleepgreepje) en de mini-acties. Staat buiten de inhoud van het element zelf.
    var keuzeBalk = null;
    function plaatsKeuzeBalk() {
        if (!keuzeBalk) {
            keuzeBalk = maak('div', 'mk-builder-keuzebalk mk-ui');
            keuzeBalk.setAttribute('role', 'toolbar');
            keuzeBalk.hidden = true;
            document.body.appendChild(keuzeBalk);
            keuzeBalk.addEventListener('pointerdown', function (e) {
                if (!e.target.closest('[data-actie="item-slepen"]') || e.button !== 0) return;
                var i = itemInfo(keuzeElementen().item);
                if (!i) return;
                e.preventDefault();
                keuzeBalk.hidden = true;
                sleepItem(e, i);
            });
            keuzeBalk.addEventListener('click', function (e) {
                var k = e.target.closest('button[data-actie]');
                if (!k || k.disabled || bezig) return;
                var el = keuzeElementen();
                var actie = k.getAttribute('data-actie');
                if (actie === 'kolom-dupliceer' && el.rij) { dupliceerKolom(el.blok, keuze.lijst, keuze.nr); return; }
                if (actie === 'kolom-weg' && el.rij) {
                    var titel = rijLabel(el.rij) + ' ' + (keuze.nr + 1);
                    haalSnel(el.blok).then(function (data) { verwijderRij(el.blok, el.blok.getAttribute('data-mk-blok-index'), keuze.lijst, keuze.nr, titel, data); }).catch(function (err) { zetStatus(err.message, 'fout'); });
                    return;
                }
                var i = itemInfo(el.item);
                if (!i) return;
                if (actie === 'item-omhoog') verplaatsItem(i, -1);
                else if (actie === 'item-omlaag') verplaatsItem(i, 1);
                else if (actie === 'item-toevoegen') itemToevoegen(i);
                else if (actie === 'item-weg') {
                    if (!enigeItem(i)) itemWeg(i);
                    else haalSnel(i.blok).then(function (data) { verwijderRij(i.blok, i.blok.getAttribute('data-mk-blok-index'), i.lijst, i.nr, rijLabel(i.rij) + ' ' + (i.nr + 1), data); }).catch(function (err) { zetStatus(err.message, 'fout'); });
                }
            });
            window.addEventListener('scroll', function () { if (!keuzeBalk.hidden) requestAnimationFrame(plaatsKeuzeBalk); }, { passive: true });
            window.addEventListener('resize', function () { if (!keuzeBalk.hidden) plaatsKeuzeBalk(); });
        }
        var el = keuzeElementen();
        var doel = keuze && keuze.niveau === 'onderdeel' ? el.item : (keuze && keuze.niveau === 'kolom' ? el.rij : null);
        if (!doel || !doel.isConnected || geblokkeerd || sleep || lade || document.documentElement.classList.contains('mk-builder-te-smal')) { keuzeBalk.hidden = true; return; }
        var knop = function (actie, ic, tip, uit, extra) {
            return '<button type="button" class="mk-builder-ikoon' + (extra || '') + '" data-actie="' + actie + '" data-tip="' + tip + '" aria-label="' + tip + '"' + (uit ? ' disabled' : '') + '>' + icoon(ic) + '</button>';
        };
        var html;
        if (keuze.niveau === 'onderdeel') {
            var i = itemInfo(el.item);
            var volgorde = volgordeVan(i.rij), plek = volgorde.indexOf(i.soort);
            var naam = soortLabel(i.blok, i.lijst, i.soort);
            var kolommen = rijenVanBlok(i.blok).length;
            html = (volgorde.length > 1 ? '<button type="button" class="mk-builder-greep" data-actie="item-slepen" data-tip="Slepen om de plek in de kolom te wijzigen" aria-label="' + naam + ' slepen">' + icoon('greep') + '</button>' : '') +
                '<span class="mk-builder-keuzebalk__naam"></span>' +
                (volgorde.length > 1 ? knop('item-omhoog', 'omhoog', 'Omhoog in de kolom', plek <= 0) + knop('item-omlaag', 'omlaag', 'Omlaag in de kolom', plek >= volgorde.length - 1) : '') +
                knop('item-toevoegen', 'plus', 'Onderdeel eronder toevoegen') +
                (!enigeItem(i) || kolommen > 1 ? knop('item-weg', 'weg', enigeItem(i) ? rijLabel(i.rij) + ' ' + (i.nr + 1) + ' verwijderen' : 'Weghalen', false, ' mk-builder-ikoon--gevaar') : '');
            keuzeBalk._naam = naam;
        } else {
            html = '<span class="mk-builder-keuzebalk__naam"></span>' +
                knop('kolom-dupliceer', 'kopie', 'Dupliceren (Ctrl+D)') +
                (rijenVanBlok(el.blok).length > 1 ? knop('kolom-weg', 'weg', rijLabel(el.rij) + ' ' + (keuze.nr + 1) + ' verwijderen', false, ' mk-builder-ikoon--gevaar') : '');
            keuzeBalk._naam = rijLabel(el.rij) + ' ' + (keuze.nr + 1);
        }
        if (keuzeBalk._html !== html) {
            keuzeBalk._html = html;
            keuzeBalk.innerHTML = html;
            keuzeBalk.setAttribute('aria-label', keuzeBalk._naam);
        }
        keuzeBalk.querySelector('.mk-builder-keuzebalk__naam').textContent = keuzeBalk._naam;
        keuzeBalk.hidden = false;
        var r = doel.getBoundingClientRect();
        var h = keuzeBalk.offsetHeight, w = keuzeBalk.offsetWidth;
        var top = r.top - h - 6;
        if (top < bovenrand() + 4) top = r.bottom + 6; // bovenin geen plek: eronder
        keuzeBalk.style.top = Math.round(top) + 'px';
        keuzeBalk.style.left = Math.round(Math.max(8, Math.min(r.left - 2, paginaBreedte() - w - 8))) + 'px';
    }

    // ══ Paneel: groepen, gewijzigd, aanwijzen ══

    // Instellingen in vaste groepen die je kunt inklappen: Inhoud, Indeling, Uiterlijk, Ruimte
    var GROEPEN = [['inhoud', 'Inhoud'], ['indeling', 'Indeling'], ['uiterlijk', 'Uiterlijk'], ['ruimte', 'Ruimte'], ['overig', 'Overig']];
    function groepVanVeld(rij) {
        if (rij.classList.contains('mk-inhoud-keuze')) return 'inhoud';
        if (rij.classList.contains('mk-snel-veld--ruimte')) return 'ruimte';
        var naam = (rij.getAttribute('data-namen') || '').split(' ')[0].replace(/^.*_\d+_/, '');
        var type = rij.getAttribute('data-type') || '';
        if (/padding|ruimte/.test(naam)) return 'ruimte';
        if (type === 'color_picker' || /kleur|achtergrond|afgerond|stijl/.test(naam)) return 'uiterlijk';
        if (/verhouding|uitlijning|breedte|grid|items_|aspect/.test(naam)) return 'indeling';
        if (/bericht|aantal|soort|query|number_of_posts|knop|toon|lightbox|autoplay/.test(naam)) return 'inhoud';
        return 'overig';
    }
    function groepeerPaneel(inhoud) {
        var rijen = Array.prototype.filter.call(inhoud.children, function (c) { return c.matches('.mk-snel-veld, .mk-inhoud-keuze'); });
        var per = {};
        rijen.forEach(function (r) { var g = groepVanVeld(r); (per[g] = per[g] || []).push(r); });
        if (rijen.length < 3 || Object.keys(per).length < 2) return;
        GROEPEN.forEach(function (g) {
            if (!per[g[0]]) return;
            var sectie = maak('section', 'mk-paneel-sectie');
            sectie.setAttribute('data-groep', g[0]);
            var kop = maak('button', 'mk-paneel-sectie__kop', '<span></span>' + icoon('omlaag'));
            kop.type = 'button';
            kop.querySelector('span').textContent = g[1];
            var lijf = maak('div', 'mk-paneel-sectie__inhoud');
            var sleutel = 'mkBuilderGroep:' + g[0];
            var dicht = false;
            try { dicht = localStorage.getItem(sleutel) === 'dicht'; } catch (e) {}
            sectie.classList.toggle('is-dicht', dicht);
            kop.setAttribute('aria-expanded', dicht ? 'false' : 'true');
            kop.addEventListener('click', function () {
                var d = !sectie.classList.contains('is-dicht');
                sectie.classList.toggle('is-dicht', d);
                kop.setAttribute('aria-expanded', d ? 'false' : 'true');
                try { localStorage.setItem(sleutel, d ? 'dicht' : 'open'); } catch (e) {}
            });
            per[g[0]].forEach(function (r) { lijf.appendChild(r); });
            sectie.appendChild(kop);
            sectie.appendChild(lijf);
            inhoud.appendChild(sectie);
        });
    }

    // Gewijzigd maar nog niet opgeslagen: een stip bij de instelling en Terugzetten
    function markeerGewijzigd() {
        if (!paneel || !snelMenu || !paneel.contains(snelMenu)) return;
        var m = snel.get(snelMenu._index) || {};
        snelMenu.querySelectorAll('[data-namen]').forEach(function (rij) {
            var namen = rij.getAttribute('data-namen').split(' ').filter(Boolean);
            var aan = namen.some(function (n) { return Object.prototype.hasOwnProperty.call(m, n); });
            rij.classList.toggle('is-gewijzigd', aan);
            var knop = rij.querySelector(':scope > .mk-snel-terug');
            if (aan && !knop) {
                knop = maak('button', 'mk-snel-terug', 'Terugzetten');
                knop.type = 'button';
                knop.title = 'Terug naar wat er stond (de opgeslagen instelling)';
                knop.addEventListener('click', function () { if (snelMenu) zetTerug(snelMenu._index, namen); });
                rij.insertBefore(knop, rij.firstChild ? rij.firstChild.nextSibling : null);
            } else if (!aan && knop) knop.remove();
        });
    }

    function zetTerug(index, namen) {
        var m = snel.get(index);
        if (!m || bezig) return;
        namen.forEach(function (n) {
            if (!Object.prototype.hasOwnProperty.call(m, n)) return;
            onthoudStap({ soort: 'snel', index: index, naam: n, had: true, voor: m[n], label: 'terugzetten' });
            delete m[n];
        });
        if (Object.keys(m).length) liveVoorbeeld(index, { instellingen: m }).then(herbouwMenu);
        else { snel.delete(index); herstelBlok(index); herbouwMenu(); }
        werkStatusBij();
        zetStatus('Teruggezet naar de opgeslagen instelling.', 'ok');
    }

    // Een instelling in het paneel aanwijzen: op de pagina licht op waar hij over gaat
    var gewezen = null;
    function wijsAanVanuitPaneel(e) {
        if (e && e.target.closest && e.target.closest('.mk-builder-structuur')) return;
        var rij = e && e.target.closest && e.target.closest('.mk-builder-paneel__vak .mk-snel-veld, .mk-builder-paneel__vak .mk-paneel-groep, .mk-builder-paneel__vak .mk-inhoud-keuze');
        var el = keuzeElementen();
        var doel = !rij || !keuze ? null : (keuze.niveau === 'onderdeel' ? el.item : (keuze.niveau === 'kolom' ? el.rij : el.blok));
        if (gewezen && gewezen !== doel) gewezen.classList.remove('mk-paneel-wijst');
        gewezen = doel && doel.isConnected ? doel : null;
        if (gewezen) gewezen.classList.add('mk-paneel-wijst');
        // Ruimte: de band van die kant
        var kant = e && e.target.closest && e.target.closest('.mk-snel-ruimte__kant');
        if (ruimteBanden) ruimteBanden.querySelectorAll('.mk-ruimteband').forEach(function (b) { b.classList.toggle('is-aangewezen', !!kant && b.getAttribute('data-kant') === kant.getAttribute('data-kant')); });
    }

    // Een onderdeel een plek omhoog (-1) of omlaag (1) in zijn kolom
    function verplaatsItem(i, richting) {
        var volgorde = volgordeVan(i.rij);
        var van = volgorde.indexOf(i.soort), naar = van + richting;
        if (van < 0 || naar < 0 || naar >= volgorde.length) return;
        volgorde.splice(van, 1);
        volgorde.splice(naar, 0, i.soort);
        rijActie(i.blok, { lijst: i.lijst, actie: 'volgorde', rij: i.nr, volgorde: volgorde }, 'Verplaatst in de kolom.');
    }

    var snelCache = {}; // blokindex → antwoord van /builder/snel (velden per rij)

    // Rijen (kolommen) van een blok, in volgorde: de eerste herhalende lijst met mkbase_edit_rij()
    function rijenVanBlok(blok) {
        if (!blok) return [];
        var alle = groepVan(blok).filter(function (n) { return n.nodeType === 1; }).reduce(function (l, n) {
            if (n.matches('[data-mk-rij]')) l.push(n);
            return l.concat(Array.prototype.slice.call(n.querySelectorAll('[data-mk-rij]')));
        }, []);
        var lijst = alle.length ? alle[0].getAttribute('data-mk-rij') : null;
        return alle.filter(function (r) { return r.getAttribute('data-mk-rij') === lijst; });
    }

    function haalSnel(blok) {
        var index = blok.getAttribute('data-mk-blok-index');
        if (snelCache[index]) return Promise.resolve(snelCache[index]);
        var url = cfg.snel + (cfg.snel.indexOf('?') === -1 ? '?' : '&') + bronQuery(blok);
        return serverFetch(url)
            .then(function (res) { return res.json().then(function (d) { if (!res.ok) throw new Error(d.message || 'Laden is niet gelukt.'); return d; }); })
            .then(function (d) { snelCache[index] = d; return d; });
    }

    // Meteen verder (zelfde vorm als een Promise, maar zonder te wachten)
    var NU = { then: function (f) { f(true); return NU; } };

    // Openstaande tekst in dit blok eerst opslaan: het blok wordt straks opnieuw opgebouwd
    function eerstTekstOpslaan(blok) {
        var heeftTekst = veldenIn(groepVan(blok)).some(function (v) { return gewijzigd.has(v); });
        return heeftTekst ? opslaan() : Promise.resolve(true);
    }

    function huidigeWaarde(index, naam, opgeslagen, standaard) {
        var wacht = snel.get(index) || {};
        if (Object.prototype.hasOwnProperty.call(wacht, naam)) return wacht[naam];
        return opgeslagen !== null && opgeslagen !== undefined ? opgeslagen : (standaard || '');
    }

    // Klein menu vast aan een element (kolom, kop, knop)
    function openMenuBij(soort, blok, titel, sub, anker, onder, heropen) {
        sluitSnel();
        var index = blok.getAttribute('data-mk-blok-index');
        snelMenu = maak('div', 'mk-builder-snel mk-builder-snel--' + soort + ' mk-ui',
            '<div class="mk-builder-snel__kop"><strong></strong><span class="mk-builder-snel__blok"></span></div>' +
            '<div class="mk-builder-snel__inhoud">' + skelet('lijst') + '</div>' +
            '<div class="mk-builder-snel__voet"><span>Je ziet het meteen. Bewaren doe je met Opslaan bovenin.</span></div>');
        snelMenu._index = index;
        snelMenu._soort = soort;
        snelMenu._anker = anker;
        snelMenu._onder = !!onder;
        snelMenu._heropen = heropen;
        snelMenu.setAttribute('role', 'region');
        snelMenu.setAttribute('aria-label', titel);
        snelMenu.querySelector('strong').textContent = titel;
        snelMenu.querySelector('.mk-builder-snel__blok').textContent = sub || '';
        snelMenu.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !e.target.closest('input, textarea, select')) { e.stopPropagation(); sluitSnel(); } });
        vastMenu(snelMenu, blok);
        zetInPaneel(snelMenu);
        if (soort === 'item' || soort === 'indeling') wijsNaarPaneel(snelMenu);
        return snelMenu;
    }

    // Een + op de pagina opent een keuze in het paneel: bij de klik een wolkje "Kies rechts in het
    // paneel" en de kop in het paneel licht op. Weg bij de volgende klik of als de keuze sluit.
    var laatsteKlik = null, paneelWolk = null;
    document.addEventListener('pointerdown', function (e) {
        laatsteKlik = { x: e.clientX, y: e.clientY, inPaneel: !!(paneel && paneel.contains(e.target)), t: Date.now() };
        if (paneelWolk && !paneelWolk.contains(e.target)) weg();
        function weg() { var w = paneelWolk; paneelWolk = null; w.classList.add('is-weg'); setTimeout(function () { w.remove(); }, 200); }
    }, true);

    function wijsNaarPaneel(menu) {
        if (!paneel || paneel.classList.contains('is-leeg')) return;
        menu.classList.add('is-aandacht');
        setTimeout(function () { menu.classList.remove('is-aandacht'); }, 2400);
        if (!laatsteKlik || laatsteKlik.inPaneel || Date.now() - laatsteKlik.t > 1500) return;
        if (paneelWolk) paneelWolk.remove();
        paneelWolk = maak('div', 'mk-paneel-wolk mk-ui', '<span>Kies rechts in het paneel</span>' + icoon('in'));
        paneelWolk.setAttribute('role', 'status');
        document.body.appendChild(paneelWolk);
        // Rechts van de klik, binnen de pagina (niet onder het paneel)
        var p = paneel.getBoundingClientRect();
        var b = paneelWolk.offsetWidth, h = paneelWolk.offsetHeight;
        var x = Math.min(laatsteKlik.x + 18, p.left - b - 12);
        var y = Math.max(document.documentElement.classList.contains('mk-builder-aan') ? bovenrand() + 8 : 8, Math.min(window.innerHeight - h - 8, laatsteKlik.y - h / 2));
        paneelWolk.style.left = Math.max(8, x) + 'px';
        paneelWolk.style.top = y + 'px';
        var wolk = paneelWolk;
        menu._wolk = wolk;
    }

    // Zoek het element opnieuw na een live voorbeeld (het blok is dan vervangen)
    function zoeker(index, selector) {
        return function () {
            var b = blokMetIndex(index);
            if (!b) return null;
            var gevonden = null;
            groepVan(b).some(function (n) {
                if (n.nodeType !== 1) return false;
                gevonden = n.matches(selector) ? n : n.querySelector(selector);
                return !!gevonden;
            });
            return gevonden;
        };
    }

    function koppelKolommen() {
        if (geblokkeerd || !cfg.snel) return;

        // Lege kolom: een duidelijk vak "Onderdeel toevoegen" in de kolom zelf
        plaatsLegeKolommen();
        var legeWacht = false;
        new MutationObserver(function () {
            if (legeWacht) return;
            legeWacht = true;
            requestAnimationFrame(function () { legeWacht = false; plaatsLegeKolommen(); });
        }).observe(document.body, { childList: true, subtree: true });
        document.addEventListener('click', function (e) {
            var knop = e.target.closest && e.target.closest('.mk-leeg-kolom');
            if (!knop) return;
            e.preventDefault();
            e.stopPropagation();
            var rij = knop.closest('[data-mk-rij]');
            var blok = rij && rij.closest('[data-mk-blok-nr]');
            if (!blok) return;
            itemToevoegen({ item: null, rij: rij, blok: blok, soort: '', nr: parseInt(rij.getAttribute('data-mk-rij-nr'), 10), lijst: rij.getAttribute('data-mk-rij') });
        }, true);

        koppelTussen();
        // Slepen binnen de kolom: met het greepje in het handvat van het gekozen onderdeel
        // (plaatsKeuzeBalk); één vast handvat, geen losse greepjes naast elk onderdeel
    }

    // Iets ertussen zetten: wijs je in de gekozen sectie de ruimte tussen twee onderdelen aan (of
    // net onder het laatste), dan staat daar een lijn met een plusje. Nooit over de tekst.
    var tussenKnop = null;
    function koppelTussen() {
        tussenKnop = maak('button', 'mk-item-tussen mk-ui', '<span class="mk-item-tussen__lijn" aria-hidden="true"></span><span class="mk-item-tussen__plus">' + icoon('plus') + '</span>');
        tussenKnop.type = 'button';
        tussenKnop.hidden = true;
        document.body.appendChild(tussenKnop);
        tussenKnop.addEventListener('click', function (e) {
            e.preventDefault();
            var i = tussenKnop._i;
            tussenKnop.hidden = true;
            if (i && i.item.isConnected) itemToevoegen(i);
        });
        var verberg = function () { tussenKnop.hidden = true; tussenKnop._i = null; };
        var tik = false;
        document.addEventListener('mousemove', function (e) {
            if (tik) return;
            tik = true;
            requestAnimationFrame(function () {
                tik = false;
                if (tussenKnop.contains(doelVan(e))) return;
                if (!geselecteerd || bezig || geblokkeerd || sleep || lade) return verberg();
                var rij = rijenVanBlok(geselecteerd).filter(function (r) {
                    var b = r.getBoundingClientRect();
                    return e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top - 4 && e.clientY <= b.bottom + 14;
                })[0];
                var items = rij ? Array.prototype.filter.call(rij.querySelectorAll('[data-mk-item]'), function (x) { return x.getClientRects().length; }) : [];
                var gevonden = null;
                // Onder het laatste onderdeel: niet tot op de rand van de sectie (daar staat de + tussen secties)
                var blokOnder = geselecteerd.getBoundingClientRect().bottom - 16;
                items.forEach(function (it, k) {
                    var r = it.getBoundingClientRect();
                    var volgende = items[k + 1] ? items[k + 1].getBoundingClientRect().top : Math.min(r.bottom + 16, blokOnder);
                    if (volgende - r.bottom < 6) return;
                    if (e.clientY >= r.bottom - 2 && e.clientY <= volgende + 2) gevonden = { item: it, y: (r.bottom + volgende) / 2 };
                });
                if (!gevonden) return verberg();
                var rr = rij.getBoundingClientRect();
                tussenKnop._i = itemInfo(gevonden.item);
                var label = 'Onderdeel toevoegen onder ' + soortLabel(geselecteerd, tussenKnop._i.lijst, tussenKnop._i.soort).toLowerCase();
                tussenKnop.setAttribute('aria-label', label);
                tussenKnop.title = label;
                tussenKnop.hidden = false;
                tussenKnop.style.left = Math.round(rr.left) + 'px';
                tussenKnop.style.width = Math.round(rr.width) + 'px';
                tussenKnop.style.top = Math.round(gevonden.y - 9) + 'px';
            });
        }, { passive: true });
        window.addEventListener('scroll', verberg, { passive: true });
    }

    // Een onderdeel van een kolom (titel, tekst, knop, ...) met zijn kolom en blok
    function itemInfo(el) {
        var item = el && el.closest('[data-mk-item]');
        var rij = item && item.closest('[data-mk-rij]');
        var blok = rij && rij.closest('[data-mk-blok-nr]');
        return blok ? { item: item, rij: rij, blok: blok, soort: item.getAttribute('data-mk-item'), nr: parseInt(rij.getAttribute('data-mk-rij-nr'), 10), lijst: rij.getAttribute('data-mk-rij') } : null;
    }
    function enigeItem(i) { return i.rij.querySelectorAll('[data-mk-item]').length <= 1; }

    // Kolommen zonder onderdelen krijgen het vak; kolommen mét onderdelen niet (meer)
    function plaatsLegeKolommen() {
        document.querySelectorAll('[data-mk-blok-nr] [data-mk-rij]').forEach(function (rij) {
            var vak = rij.querySelector(':scope > .mk-leeg-kolom');
            var blok = rij.closest('[data-mk-blok-nr]');
            var hoort = !geblokkeerd && !rij.querySelector('[data-mk-item]')
                && (rij.getAttribute('data-mk-rij') === 'kolommen' || !!blok.querySelector('[data-mk-item]'));
            if (hoort && !vak) {
                vak = maak('button', 'mk-leeg-kolom', icoon('plus') + '<span>Onderdeel toevoegen</span>');
                vak.type = 'button';
                vak.setAttribute('data-mk-ui', '');
                vak.title = 'Titel, tekst, knop, afbeelding, ... in deze kolom zetten';
                rij.appendChild(vak);
            } else if (!hoort && vak) {
                vak.remove();
            }
        });
    }

    function rijLabel(el) {
        var lijst = el.getAttribute('data-mk-rij');
        var c = snelCache[(el.closest('[data-mk-blok-index]') || {}).getAttribute ? el.closest('[data-mk-blok-index]').getAttribute('data-mk-blok-index') : ''];
        var label = c && c.rijen && c.rijen[lijst] && c.rijen[lijst].label ? c.rijen[lijst].label.replace(/\s*toevoegen\s*$/i, '').replace(/^\+\s*/, '') : '';
        return label || (lijst === 'kolommen' ? 'Kolom' : 'Rij');
    }

    function openRij(el) {
        var blok = el.closest('[data-mk-blok-nr]');
        if (!blok || bezig || geblokkeerd) return;
        var index = blok.getAttribute('data-mk-blok-index');
        var lijst = el.getAttribute('data-mk-rij'), nr = parseInt(el.getAttribute('data-mk-rij-nr'), 10);
        NU.then(function (ok) { // opslaan pas bij een wijziging (zetSnel)
            if (!ok) return;
            blok = blokMetIndex(index) || blok;
            var titel = rijLabel(el) + ' ' + (nr + 1);
            var anker = zoeker(index, '[data-mk-rij="' + lijst + '"][data-mk-rij-nr="' + nr + '"]');
            var menu = openMenuBij('rij', blok, titel, 'Opmaak van deze ' + titel.split(' ')[0].toLowerCase(), anker, false, function () { var a = anker(); if (a) openRij(a); });
            if (blokbalk) blokbalk.querySelectorAll('.mk-builder-rijknop').forEach(function (k) { k.classList.toggle('is-open', k.getAttribute('data-nr') === String(nr)); });
            haalSnel(blok).then(function (data) {
                if (snelMenu !== menu) return;
                var info = data.rijen && data.rijen[lijst];
                var inhoud = menu.querySelector('.mk-builder-snel__inhoud');
                inhoud.innerHTML = '';
                if (!info || !info.waarden[nr]) { inhoud.appendChild(document.createTextNode('Deze ' + titel.toLowerCase() + ' heeft geen instellingen die hier kunnen.')); return; }
                var zichtbaar = info.zichtbaar ? info.zichtbaar[nr] : null;
                if (info.soortKeuzes && info.soortKeuzes.length) inhoud.appendChild(maakInhoudKeuze(blok, index, lijst, nr, info));
                var ruimte = [];
                info.velden.forEach(function (v) {
                    if (v.naam === 'titel_niveau' || (zichtbaar && zichtbaar.indexOf(v.naam) === -1)) return;
                    var volledig = lijst + '_' + nr + '_' + v.naam;
                    var huidig = huidigeWaarde(index, volledig, info.waarden[nr][v.naam], v.standaard);
                    if (ruimteKant(v.naam)) { ruimte.push({ veld: v, naam: volledig, huidig: huidig }); return; }
                    var rij = maak('div', 'mk-snel-veld');
                    rij.setAttribute('data-namen', volledig);
                    rij.setAttribute('data-type', v.type);
                    var label = maak('div', 'mk-snel-veld__label');
                    label.textContent = v.label;
                    rij.appendChild(label);
                    rij.appendChild(maakBediening({ naam: volledig, label: v.label, type: v.type, keuzes: v.keuzes, leeg: v.leeg, min: v.min, max: v.max }, huidig, data.palet || [], function (w) { zetSnel(index, volledig, w, v.label.toLowerCase()); }));
                    inhoud.appendChild(rij);
                });
                if (ruimte.length) inhoud.appendChild(maakRuimte(ruimte, function (naam, w) { zetSnel(index, naam, w, 'ruimte'); }));
                groepeerPaneel(inhoud);
                markeerGewijzigd();
                // Kolom verwijderen (niet de laatste): prullenbak bovenin het menu
                if (info.waarden.length > Math.max(info.min || 0, 1)) {
                    var weg = maak('button', 'mk-builder-ikoon mk-builder-ikoon--gevaar mk-rij-weg', icoon('weg'));
                    weg.type = 'button';
                    weg.setAttribute('data-tip', titel + ' verwijderen');
                    weg.setAttribute('aria-label', titel + ' verwijderen');
                    weg.addEventListener('click', function () { verwijderRij(blok, index, lijst, nr, titel, data); });
                    menu.querySelector('.mk-builder-snel__kop').appendChild(weg);
                }
                plaatsSnel();
            }).catch(function (err) {
                if (snelMenu !== menu) return;
                menu.querySelector('.mk-builder-snel__inhoud').textContent = err.message;
            });
        });
    }

    // Kopniveau H1 t/m H6 (een snelle keuze); voor in het paneel
    function maakNiveau(el, index, anker) {
        var veld = el.getAttribute('data-mk-niveau');
        anker = anker || zoeker(index, '[data-mk-niveau="' + veld + '"]');
        var vak = maak('div', 'mk-paneel-niveau');
        (function () {
            var inhoud = vak;
            var huidig = (anker() || el).tagName.toLowerCase();
            var groep = maak('div', 'mk-snel-segment mk-snel-niveaus');
            ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].forEach(function (n) {
                var knop = maak('button', n === huidig ? 'is-actief' : '');
                knop.type = 'button';
                knop.textContent = n.toUpperCase();
                knop.addEventListener('click', function () {
                    if (n === huidig) return;
                    // Een pagina hoort één H1 te hebben: waarschuwen als er al een staat
                    var andere = Array.prototype.filter.call(document.querySelectorAll('h1'), function (h) { return h !== anker() && !h.closest('.mk-ui') && h.getClientRects().length; });
                    (n === 'h1' && andere.length ? vraag({
                        titel: 'Er staat al een H1 op deze pagina',
                        tekst: 'Een pagina hoort één H1 te hebben: de belangrijkste kop, voor Google en schermlezers. Kies je hier ook H1, dan zijn het er twee.',
                        ja: 'Toch H1', nee: 'Ander niveau kiezen'
                    }) : Promise.resolve(true)).then(function (ja) {
                        if (!ja) return;
                        kies(groep, knop);
                        huidig = n;
                        zetSnel(index, veld, n, 'kopniveau');
                    });
                });
                groep.appendChild(knop);
            });
            inhoud.appendChild(groep);
            var uitleg = maak('p', 'mk-berichten__uitleg');
            uitleg.textContent = 'H1 is de belangrijkste kop van de pagina, H2 een hoofdstuk, H3 een paragraaf daarin. Het verandert niet hoe de kop eruitziet.';
            inhoud.appendChild(uitleg);
        })();
        return vak;
    }

    // Link van een knop: adres (pagina zoeken of eigen adres) en nieuw tabblad; voor in het paneel
    function maakLink(el, index) {
        var veld = el.getAttribute('data-mk-veld');
        var anker = zoeker(index, '[data-mk-veld="' + veld + '"]');
        var inhoud = maak('div', 'mk-paneel-link');
        (function () {
            var a = anker() || el;
            var wacht = (snel.get(index) || {})[veld];
            var url = wacht ? wacht.url : (a.getAttribute('href') || '');
            var nieuwTab = wacht ? wacht.target === '_blank' : a.getAttribute('target') === '_blank';
            inhoud.innerHTML =
                '<label class="mk-snel-veld__label" for="mk-link-adres">Adres</label>' +
                '<input type="text" id="mk-link-adres" class="mk-snel-select" placeholder="Zoek een pagina, of plak een adres (https://…)" autocomplete="off">' +
                '<ul class="mk-berichten__resultaten mk-link-resultaten"></ul>' +
                '<label class="mk-link-tab"><button type="button" class="mk-snel-schakel" role="switch"></button><span>Openen in een nieuw tabblad</span></label>' +
                '<div class="mk-link-knoppen"><button type="button" class="mk-btn mk-btn--secondary" data-actie="sluit">Annuleren</button><button type="button" class="mk-btn" data-actie="toepassen">Toepassen</button></div>';
            var invoer = inhoud.querySelector('input');
            var lijst = inhoud.querySelector('.mk-link-resultaten');
            var schakel = inhoud.querySelector('.mk-snel-schakel');
            invoer.value = url;
            schakel.classList.toggle('is-aan', nieuwTab);
            schakel.setAttribute('aria-checked', nieuwTab ? 'true' : 'false');
            schakel.setAttribute('aria-label', 'Openen in een nieuw tabblad');
            schakel.addEventListener('click', function () {
                nieuwTab = !nieuwTab;
                schakel.classList.toggle('is-aan', nieuwTab);
                schakel.setAttribute('aria-checked', nieuwTab ? 'true' : 'false');
            });
            var timer = null, volg = 0;
            function zoek() {
                var mijn = ++volg;
                var q = invoer.value.trim();
                if (/^(https?:|mailto:|tel:|\/|#)/i.test(q)) { lijst.innerHTML = ''; plaatsSnel(); return; }
                serverFetch(cfg.links + (cfg.links.indexOf('?') === -1 ? '?' : '&') + 'post_id=' + encodeURIComponent(cfg.postId) + '&zoek=' + encodeURIComponent(q))
                    .then(function (r) { return r.json(); })
                    .then(function (d) {
                        if (mijn !== volg) return;
                        lijst.innerHTML = '';
                        (d.paginas || []).slice(0, 6).forEach(function (pg) {
                            var li = maak('li');
                            var k = maak('button', 'mk-berichten__resultaat', '<span><strong></strong><small></small></span><em>Kiezen</em>');
                            k.type = 'button';
                            k.querySelector('strong').textContent = pg.titel;
                            k.querySelector('small').textContent = pg.soort;
                            k.addEventListener('click', function () { invoer.value = pg.url; lijst.innerHTML = ''; invoer.focus(); plaatsSnel(); });
                            li.appendChild(k);
                            lijst.appendChild(li);
                        });
                        plaatsSnel();
                    }).catch(function () {});
            }
            invoer.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(zoek, 250); });
            function toepassen() {
                var adres = invoer.value.trim();
                if (!adres) { invoer.focus(); return; }
                if (!/^(https?:|mailto:|tel:|\/|#)/i.test(adres)) adres = 'https://' + adres;
                invoer.value = adres;
                url = adres;
                zetSnel(index, veld, { url: adres, target: nieuwTab ? '_blank' : '' }, 'link');
                zetStatus('Link aangepast. Bewaren doe je met Opslaan.', 'ok');
            }
            inhoud.addEventListener('click', function (e) {
                if (e.target.closest('[data-actie="sluit"]')) {
                    // Terug naar wat er stond
                    invoer.value = url;
                    lijst.innerHTML = '';
                } else if (e.target.closest('[data-actie="toepassen"]')) toepassen();
            });
            invoer.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); toepassen(); } });
        })();
        return inhoud;
    }

    // ══ + tussen secties: een nieuw blok direct op die plek ══
    var sectiePlussen = null;
    function plaatsSectiePlussen() {
        if (!sectiePlussen) {
            sectiePlussen = maak('div', 'mk-sectieplussen mk-ui');
            document.body.appendChild(sectiePlussen);
            sectiePlussen.addEventListener('click', function (e) {
                var knop = e.target.closest('[data-plek]');
                if (knop) toonInvoegen(parseInt(knop.getAttribute('data-plek'), 10));
            });
        }
        var blok = geselecteerd;
        if (!blok || !structuurMag() || !(cfg.blokken || []).length || sleep || lade || bezig || document.documentElement.classList.contains('mk-builder-te-smal')) {
            sectiePlussen.hidden = true;
            return;
        }
        var r = blok.getBoundingClientRect();
        var nr = nrVan(blok);
        var x = Math.round(r.left + r.width / 2 + window.scrollX);
        var sleutel = nr + ':' + x + ':' + Math.round(r.top + window.scrollY) + ':' + Math.round(r.height);
        sectiePlussen.hidden = false;
        if (sectiePlussen._sleutel === sleutel) return;
        sectiePlussen._sleutel = sleutel;
        sectiePlussen.innerHTML = '';
        [{ plek: nr, y: r.top, tip: 'Sectie toevoegen hierboven' }, { plek: nr + 1, y: r.bottom, tip: 'Sectie toevoegen hieronder' }].forEach(function (p) {
            var knop = maak('button', 'mk-sectie-plus', icoon('plus') + '<span>Sectie</span>');
            knop.type = 'button';
            knop.setAttribute('data-plek', String(p.plek));
            knop.title = p.tip;
            knop.setAttribute('aria-label', p.tip);
            knop.style.left = x + 'px';
            knop.style.top = Math.round(p.y + window.scrollY) + 'px';
            sectiePlussen.appendChild(knop);
        });
    }

    // ══ Kolommen: toevoegen, breedte en binnenruimte slepen, inhoud kiezen (fase C) ══
    // Kolom toevoegen, verwijderen en inhoud kiezen veranderen de opbouw van het blok: die slaan
    // meteen op (rijen.php) en kunnen met Ongedaan maken terug. Breedte en binnenruimte zijn
    // instellingen: meteen zichtbaar, bewaren met Opslaan.

    var kolomGrepen = null;

    function rijenIn(blok) {
        return groepVan(blok).filter(function (n) { return n.nodeType === 1; }).reduce(function (l, n) {
            return l.concat(Array.prototype.slice.call(n.querySelectorAll('[data-mk-rij="kolommen"]')));
        }, []);
    }

    function huidigeVerhouding(blok, data) {
        var index = blok.getAttribute('data-mk-blok-index');
        var wacht = snel.get(index) || {};
        return wacht.verhouding || (data && data.verhouding) || '';
    }

    function verhoudingenVoor(data, aantal) {
        return (data && data.verhoudingen || []).filter(function (v) { return /^\d+(-\d+)*$/.test(v.waarde) && v.waarde.split('-').length === aantal; });
    }

    function plaatsKolomGrepen() {
        if (!kolomGrepen) {
            kolomGrepen = maak('div', 'mk-kolomgrepen mk-ui');
            document.body.appendChild(kolomGrepen);
        }
        var blok = geselecteerd;
        var rijen = blok && !geblokkeerd && !sleep && !lade ? rijenIn(blok) : [];
        if (!rijen.length || document.documentElement.classList.contains('mk-builder-te-smal')) { kolomGrepen.hidden = true; kolomGrepen.innerHTML = ''; return; }
        kolomGrepen.hidden = false;
        var index = blok.getAttribute('data-mk-blok-index');
        var data = snelCache[index];
        if (!data) haalSnel(blok).then(function () { if (geselecteerd === blok) plaatsKolomGrepen(); }).catch(function () {});
        var max = data && data.rijen && data.rijen.kolommen ? data.rijen.kolommen.max || 0 : 0;
        var sleutel = index + ':' + rijen.length + ':' + (data ? 1 : 0) + ':' + rijen.map(function (r) { var b = r.getBoundingClientRect(); return Math.round(b.left) + ',' + Math.round(b.top + window.scrollY) + ',' + Math.round(b.width) + ',' + Math.round(b.height) + ',' + r.getAttribute('data-padding'); }).join(';');
        if (kolomGrepen._sleutel === sleutel) return;
        kolomGrepen._sleutel = sleutel;
        kolomGrepen.innerHTML = '';
        var sx = window.scrollX, sy = window.scrollY;
        var rects = rijen.map(function (r) { return r.getBoundingClientRect(); });
        var top = Math.min.apply(null, rects.map(function (r) { return r.top; }));
        var bodem = Math.max.apply(null, rects.map(function (r) { return r.bottom; }));
        var midden = (top + bodem) / 2;

        // + links, tussen en rechts (zolang het maximum niet bereikt is)
        if (data && (!max || rijen.length < max) && verhoudingenVoor(data, rijen.length + 1).length) {
            for (var k = 0; k <= rijen.length; k++) {
                var x = k === 0 ? rects[0].left - 14 : (k === rijen.length ? rects[k - 1].right + 14 : (rects[k - 1].right + rects[k].left) / 2);
                var plus = maak('button', 'mk-kolom-plus', icoon('plus'));
                plus.type = 'button';
                plus.setAttribute('data-tip', k === 0 ? 'Kolom toevoegen, links' : (k === rijen.length ? 'Kolom toevoegen, rechts' : 'Kolom toevoegen, hier'));
                plus.setAttribute('aria-label', plus.getAttribute('data-tip'));
                plus.style.left = Math.round(x + sx - 14) + 'px';
                plus.style.top = Math.round(midden - 14 + sy) + 'px';
                (function (pos, knop) { knop.addEventListener('click', function () { kiesNieuweIndeling(blok, pos, knop); }); })(k, plus);
                kolomGrepen.appendChild(plus);
            }
        }

        // Breedte slepen: een greep op elke grens tussen twee kolommen
        if (data && verhoudingenVoor(data, rijen.length).length > 1) {
            for (var g = 1; g < rijen.length; g++) {
                var lijn = maak('div', 'mk-kolom-breedte');
                lijn.setAttribute('role', 'separator');
                lijn.setAttribute('aria-label', 'Breedte van de kolommen slepen');
                lijn.style.left = Math.round((rects[g - 1].right + rects[g].left) / 2 + sx - 6) + 'px';
                lijn.style.top = Math.round(top + sy) + 'px';
                lijn.style.height = Math.round(bodem - top) + 'px';
                (function (grens, el) { el.addEventListener('pointerdown', function (e) { sleepBreedte(e, blok, grens, el); }); })(g, lijn);
                kolomGrepen.appendChild(lijn);
            }
        }

    }

    // ══ Ruimte als banden ══
    // Bij een gekozen sectie of kolom staat de ruimte per kant als gearceerde band op de pagina,
    // precies op de echte padding (dus ook zoals het child theme hem heeft), met de maat erin.
    // Sleep een band naar binnen voor meer ruimte, naar buiten voor minder: hij klikt vast op
    // Geen, Klein, Normaal, Groot. Zelfde velden als "Ruimte per kant" in het paneel.

    var RUIMTE = ['geen', 'klein', 'normaal', 'groot'];
    var RUIMTE_LABEL = { '': 'Standaard', geen: 'Geen', klein: 'Klein', normaal: 'Normaal', groot: 'Groot' };
    var KANTEN = ['boven', 'rechts', 'onder', 'links'];
    var ruimteBanden = null;

    // Welke velden en waarden bij de keuze horen: { el, index, velden: { kant: naam }, waarden: { kant: waarde } }
    function ruimteDoel() {
        if (!geselecteerd || !keuze || keuze.niveau === 'onderdeel' || geblokkeerd || sleep || lade) return null;
        var index = geselecteerd.getAttribute('data-mk-blok-index');
        var data = snelCache[index];
        if (!data) return null;
        var wacht = snel.get(index) || {};
        var uit = { index: index, velden: {}, waarden: {} };
        if (keuze.niveau === 'sectie') {
            uit.el = geselecteerd;
            (data.velden || []).forEach(function (v) {
                var k = ruimteKant(v.naam);
                if (!k || v.naam.indexOf('ruimte_') !== 0) return;
                uit.velden[k] = v.naam;
                uit.waarden[k] = Object.prototype.hasOwnProperty.call(wacht, v.naam) ? wacht[v.naam] : (v.waarde || '');
            });
        } else {
            uit.el = keuzeElementen().rij;
            var info = data.rijen && data.rijen[keuze.lijst];
            if (!uit.el || !info || !info.waarden[keuze.nr]) return null;
            info.velden.forEach(function (v) {
                var k = ruimteKant(v.naam);
                if (!k) return;
                var naam = keuze.lijst + '_' + keuze.nr + '_' + v.naam;
                uit.velden[k] = naam;
                uit.waarden[k] = huidigeWaarde(index, naam, info.waarden[keuze.nr][v.naam], '');
            });
        }
        return Object.keys(uit.velden).length === 4 ? uit : null;
    }

    function plaatsRuimteBanden() {
        if (!ruimteBanden) {
            ruimteBanden = maak('div', 'mk-ruimtebanden mk-ui');
            document.body.appendChild(ruimteBanden);
        }
        if (ruimteBanden._sleept) return;
        var doel = ruimteDoel();
        if (!doel || document.documentElement.classList.contains('mk-builder-te-smal')) {
            ruimteBanden.innerHTML = '';
            ruimteBanden._sleutel = '';
            if (geselecteerd && keuze && keuze.niveau !== 'onderdeel' && !snelCache[geselecteerd.getAttribute('data-mk-blok-index')]) {
                var blok = geselecteerd;
                haalSnel(blok).then(function () { if (geselecteerd === blok) plaatsRuimteBanden(); }).catch(function () {});
            }
            return;
        }
        var r = doel.el.getBoundingClientRect();
        var pad = ruimtePadding(doel.el);
        var sleutel = [Math.round(r.left), Math.round(r.top + window.scrollY), Math.round(r.width), Math.round(r.height)].concat(KANTEN.map(function (k) { return pad[k] + ':' + doel.waarden[k]; })).join(',');
        if (ruimteBanden._sleutel === sleutel && ruimteBanden._el === doel.el) return;
        ruimteBanden._sleutel = sleutel;
        ruimteBanden._el = doel.el;
        ruimteBanden.innerHTML = '';
        KANTEN.forEach(function (kant) {
            var band = maak('div', 'mk-ruimteband mk-ruimteband--' + kant, '<span class="mk-ruimteband__label"></span>');
            zetBand(band, kant, doel.el);
            var tekst = (kant.charAt(0).toUpperCase() + kant.slice(1)) + ' · ' + RUIMTE_LABEL[doel.waarden[kant] || ''];
            band.querySelector('span').textContent = tekst;
            band.setAttribute('role', 'slider');
            band.setAttribute('aria-label', 'Ruimte ' + kant + ' slepen: ' + RUIMTE_LABEL[doel.waarden[kant] || '']);
            band.setAttribute('data-kant', kant);
            band.addEventListener('pointerdown', function (e) { sleepRuimte(e, doel, kant, band); });
            ruimteBanden.appendChild(band);
        });
    }

    function ruimtePadding(el) {
        var cs = getComputedStyle(el);
        return { boven: parseFloat(cs.paddingTop) || 0, rechts: parseFloat(cs.paddingRight) || 0, onder: parseFloat(cs.paddingBottom) || 0, links: parseFloat(cs.paddingLeft) || 0 };
    }

    // Een band op de echte padding van el. Zonder ruimte: een smal randje half buiten de rand, om
    // aan te pakken (niet over de inhoud)
    function zetBand(band, kant, el) {
        var r = el.getBoundingClientRect(), pad = ruimtePadding(el);
        var sx = window.scrollX, sy = window.scrollY;
        var leeg = pad[kant] < 4;
        var dik = leeg ? 6 : pad[kant];
        var uit = leeg ? 3 : 0;
        var rechtop = kant === 'links' || kant === 'rechts';
        band.classList.toggle('is-leeg', leeg);
        band.style.left = Math.round((kant === 'rechts' ? r.right - dik + uit : (kant === 'links' ? r.left - uit : r.left)) + sx) + 'px';
        band.style.top = Math.round((kant === 'onder' ? r.bottom - dik + uit : (rechtop ? r.top + pad.boven : r.top - uit)) + sy) + 'px';
        band.style.width = Math.round(rechtop ? dik : r.width) + 'px';
        band.style.height = Math.round(rechtop ? Math.max(r.height - pad.boven - pad.onder, 8) : dik) + 'px';
    }

    // Een band slepen: de ruimte volgt de muis vloeiend; het label toont de maat waar hij op
    // uitkomt (de dichtstbijzijnde: Geen, Klein, Normaal, Groot). Bij loslaten glijdt de ruimte naar
    // die maat en wordt het een snelle keuze. Tijdelijk op de pagina, met de maten van mk-ruimte.css.
    function sleepRuimte(e, doel, kant, band) {
        if (bezig || geblokkeerd || e.button !== 0) return;
        e.preventDefault();
        var huidig = doel.waarden[kant] || '';
        var Kant = { boven: 'Top', rechts: 'Right', onder: 'Bottom', links: 'Left' }[kant];
        var startPx = parseFloat(getComputedStyle(doel.el)['padding' + Kant]) || 0;
        var maxPx = ruimtePx('groot') + 32;
        var x0 = e.clientX, y0 = e.clientY, bewogen = false;
        var gekozen = huidig;
        var eigenschap = 'padding-' + Kant.toLowerCase();
        var oud = doel.el.style.getPropertyValue(eigenschap), oudPrio = doel.el.style.getPropertyPriority(eigenschap);
        var oudOvergang = doel.el.style.transition;
        var label = band.querySelector('span');
        var naam = kant.charAt(0).toUpperCase() + kant.slice(1);
        ruimteBanden._sleept = true;
        band.classList.add('is-slepen');
        doel.el.style.transition = 'none';
        document.documentElement.classList.add('mk-sleept-ruimte', 'mk-sleept-ruimte--' + (kant === 'links' || kant === 'rechts' ? 'x' : 'y'));
        var raf = 0, laatste = null;
        function teken() {
            raf = 0;
            var ev = laatste;
            // Naar binnen (de inhoud in) = meer ruimte
            var d = { boven: ev.clientY - y0, onder: y0 - ev.clientY, links: ev.clientX - x0, rechts: x0 - ev.clientX }[kant];
            var px = Math.max(0, Math.min(maxPx, startPx + d));
            doel.el.style.setProperty(eigenschap, px + 'px', 'important');
            gekozen = RUIMTE.reduce(function (best, w) { return Math.abs(ruimtePx(w) - px) < Math.abs(ruimtePx(best) - px) ? w : best; }, 'geen');
            if (Math.abs(d) < 6) gekozen = huidig;
            label.textContent = naam + ' · ' + RUIMTE_LABEL[gekozen];
            zetBand(band, kant, doel.el);
        }
        function beweeg(ev) {
            if (Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) > 3) bewogen = true;
            if (!bewogen) return;
            laatste = ev;
            if (!raf) raf = requestAnimationFrame(teken);
        }
        function los(ev) {
            document.removeEventListener('pointermove', beweeg);
            document.removeEventListener('pointerup', los);
            if (raf) { cancelAnimationFrame(raf); raf = 0; if (laatste) teken(); }
            document.documentElement.classList.remove('mk-sleept-ruimte', 'mk-sleept-ruimte--x', 'mk-sleept-ruimte--y');
            band.classList.remove('is-slepen');
            // Alleen geklikt (niet gesleept): de klik is voor wat eronder ligt (bijv. een kolom)
            if (!bewogen) {
                doel.el.style.transition = oudOvergang;
                ruimteBanden._sleept = false;
                ruimteBanden.style.pointerEvents = 'none';
                var onder = document.elementFromPoint(ev.clientX, ev.clientY);
                ruimteBanden.style.pointerEvents = '';
                var blok = onder && onder.closest('[data-mk-blok-nr]');
                if (blok && !onder.closest('.mk-ui')) kiesDeel(deelVan(onder, blok), blok);
                return;
            }
            // Naar de gekozen maat glijden (pagina en band samen), daarna opslaan als snelle keuze
            var duur = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 260;
            doel.el.style.transition = duur ? eigenschap + ' ' + duur + 'ms cubic-bezier(.2, .8, .2, 1)' : 'none';
            if (gekozen) doel.el.style.setProperty(eigenschap, ruimtePx(gekozen) + 'px', 'important');
            else doel.el.style.setProperty(eigenschap, oud, oudPrio);
            var t0 = performance.now();
            (function volg() {
                if (band.isConnected) zetBand(band, kant, doel.el);
                if (performance.now() - t0 < duur + 40) requestAnimationFrame(volg);
                else klaar();
            })();
            function klaar() {
                doel.el.style.transition = oudOvergang;
                ruimteBanden._sleept = false;
                if (gekozen !== huidig) {
                    zetSnel(doel.index, doel.velden[kant], gekozen, 'ruimte');
                    // Dezelfde keuze in het paneel
                    var sel = paneel && paneel.querySelector('.mk-snel-ruimte__kant[data-naam="' + doel.velden[kant] + '"]');
                    if (sel) { sel.value = gekozen; sel.classList.toggle('is-gezet', gekozen !== ''); }
                } else {
                    doel.el.style.setProperty(eigenschap, oud, oudPrio);
                }
                ruimteBanden._sleutel = '';
                plaatsRuimteBanden();
            }
        }
        document.addEventListener('pointermove', beweeg);
        document.addEventListener('pointerup', los);
    }

    // Een maat in pixels, zoals mk-ruimte.css hem nu toont (de variabelen van de website)
    function ruimtePx(w) {
        if (!w || w === 'geen') return 0;
        var v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--mk-ruimte-' + w));
        return isNaN(v) ? { klein: 20, normaal: 40, groot: 64 }[w] : v;
    }

    // Kolom toevoegen: eerst de nieuwe indeling kiezen
    function kiesNieuweIndeling(blok, pos, knop) {
        var index = blok.getAttribute('data-mk-blok-index');
        var data = snelCache[index];
        var aantal = rijenIn(blok).length;
        var keuzes = verhoudingenVoor(data, aantal + 1);
        var menu = openMenuBij('indeling', blok, 'Kolom toevoegen', 'Kies de nieuwe indeling', function () { return knop.isConnected ? knop : null; }, true);
        var inhoud = menu.querySelector('.mk-builder-snel__inhoud');
        inhoud.innerHTML = '';
        var tegels = maakBediening({ naam: 'verhouding', type: 'select', keuzes: keuzes }, '', [], function (w) {
            sluitSnel();
            rijActie(blok, { actie: 'toevoegen', rij: pos, verhouding: w, soorten: ['titel', 'tekst'] }, 'Kolom toegevoegd. Klik op de tekst om hem aan te passen.');
        });
        inhoud.appendChild(tegels);
        menu.querySelector('.mk-builder-snel__voet span').textContent = 'Wordt meteen opgeslagen; Ongedaan maken zet het terug.';
        plaatsSnel();
    }

    function verwijderRij(blok, index, lijst, nr, titel, data) {
        var aantal = rijenIn(blok).length;
        var keuzes = verhoudingenVoor(data, aantal - 1);
        var gelijk = keuzes.filter(function (v) { var d = v.waarde.split('-'); return d.every(function (x) { return x === d[0]; }); })[0] || keuzes[0];
        vraag({ titel: titel + ' verwijderen?', tekst: 'De kolom en zijn inhoud verdwijnen. Je kunt het daarna meteen ongedaan maken.', ja: 'Verwijderen', nee: 'Laten staan', gevaar: true })
            .then(function (ja) {
                if (!ja) return;
                sluitSnel();
                rijActie(blok, { lijst: lijst, actie: 'verwijderen', rij: nr, verhouding: gelijk ? gelijk.waarde : '' }, titel + ' verwijderd.');
            });
    }

    // Inhoud van een kolom: Titel, Tekst, Knop, ... aan of uit
    function maakInhoudKeuze(blok, index, lijst, nr, info) {
        var vak = maak('div', 'mk-snel-veld mk-inhoud-keuze');
        var label = maak('div', 'mk-snel-veld__label', 'Inhoud');
        vak.appendChild(label);
        var huidig = (info.soorten && info.soorten[nr]) || [];
        var chips = maak('div', 'mk-inhoud-chips');
        info.soortKeuzes.forEach(function (k) {
            var aan = huidig.indexOf(k.waarde) !== -1;
            var chip = maak('button', 'mk-inhoud-chip' + (aan ? ' is-aan' : ''));
            chip.type = 'button';
            chip.setAttribute('aria-pressed', aan ? 'true' : 'false');
            chip.textContent = (aan ? '✓ ' : '+ ') + k.label;
            if (aan && huidig.length === 1) { chip.disabled = true; chip.title = 'Een kolom heeft minstens één soort inhoud.'; }
            chip.addEventListener('click', function () {
                // Niet twee keer op dezelfde (oude) stand klikken: het menu gaat dicht en komt
                // terug met de nieuwe inhoud als de wijziging klaar is
                if (snelMenu && snelMenu.contains(chip)) sluitSnel();
                var nieuw = aan ? huidig.filter(function (x) { return x !== k.waarde; }) : huidig.concat([k.waarde]);
                var nodig = (info.nodig && info.nodig[k.waarde]) || [];
                var extra = {};
                (aan || !nodig.length ? Promise.resolve(true) : kiesNodig(nodig, extra)).then(function (ok) {
                    if (!ok) return;
                    rijActie(blok, { lijst: lijst, actie: 'inhoud', rij: nr, soorten: nieuw, media: extra.media || {}, video: extra.video || '' },
                        aan ? k.label + ' verborgen; de inhoud blijft bewaard.' : k.label + ' toegevoegd.', function (nieuwBlok) {
                            var r = nieuwBlok && zoeker(nieuwBlok.getAttribute('data-mk-blok-index'), '[data-mk-rij="' + lijst + '"][data-mk-rij-nr="' + nr + '"]')();
                            if (r) openRij(r);
                        });
                });
            });
            chips.appendChild(chip);
        });
        vak.appendChild(chips);
        return vak;
    }

    // De volgorde van de onderdelen zoals ze nu in de kolom staan
    function volgordeVan(rij) {
        return Array.prototype.map.call(rij.querySelectorAll('[data-mk-item]'), function (el) { return el.getAttribute('data-mk-item'); })
            .filter(function (x, j, l) { return l.indexOf(x) === j; });
    }

    // Een onderdeel verslepen, zoals secties: een zwevende kopie (in de opmaak van de website) volgt
    // de muis, het onderdeel schuift al tijdens het slepen naar zijn nieuwe plek en de andere
    // onderdelen glijden vloeiend opzij. Ook naar een andere kolom, in dit blok of in een ander blok
    // van dezelfde soort op de pagina (niet in of uit een vast blok): die kolom licht op. Staat daar
    // al zo'n onderdeel, dan kan het niet en zegt de kolom waarom. Loslaten: de kopie landt op zijn
    // plek en het wordt opgeslagen (Ongedaan maken zet het terug). Esc: alles terug.
    function sleepItem(e, i) {
        if (!i || bezig || geblokkeerd) return;
        pauzeerAanwijzen();
        var item = i.item, startRij = i.rij, startOuder = item.parentNode;
        var startVolgorde = volgordeVan(startRij);
        var startNa = item.nextSibling;
        var startHoogte = item.getBoundingClientRect().height;
        // In een andere kolom: op de oude plek blijft een gestippeld vak staan
        var bronVak = null;
        function zetBronVak(aan) {
            if (aan && !bronVak) {
                bronVak = maak('div', 'mk-item-bronvak mk-ui');
                bronVak.style.height = Math.max(24, Math.round(startHoogte)) + 'px';
                startOuder.insertBefore(bronVak, startNa && startNa.parentNode === startOuder ? startNa : null);
            } else if (!aan && bronVak) { bronVak.remove(); bronVak = null; }
        }
        var itemsIn = function (r) { return Array.prototype.slice.call(r.querySelectorAll('[data-mk-item]')); };

        // Kolommen waar het heen kan: dit blok, en (buiten een vast blok) andere blokken van dezelfde soort
        var rijen = Array.prototype.slice.call(document.querySelectorAll('[data-mk-rij="' + i.lijst + '"]')).filter(function (r) {
            var b = r.closest('[data-mk-blok-nr]');
            if (!b || r.closest('.mk-ui')) return false;
            return magNaarBlok(i.blok, b);
        });
        var huidigeRij = startRij;

        // Compacte zwevende kaart naast de muis: het soort onderdeel en het begin van de inhoud
        var info = snelCache[i.blok.getAttribute('data-mk-blok-index')];
        var keuzes = info && info.rijen && info.rijen[i.lijst] ? info.rijen[i.lijst].soortKeuzes : [];
        var soortLabel = ((keuzes || []).filter(function (k) { return k.waarde === i.soort; })[0] || {}).label || i.soort;
        var spook = maak('div', 'mk-item-zweef mk-ui',
            '<span class="mk-item-zweef__greep">' + icoon('greep') + '</span>' +
            '<span class="mk-item-zweef__tekst"><strong></strong><small></small></span>');
        var plaatje = item.tagName === 'IMG' ? item : item.querySelector('img');
        if (plaatje && plaatje.currentSrc) {
            var mini = document.createElement('img');
            mini.src = plaatje.currentSrc;
            mini.alt = '';
            mini.className = 'mk-item-zweef__plaatje';
            spook.insertBefore(mini, spook.querySelector('.mk-item-zweef__tekst'));
        }
        spook.querySelector('strong').textContent = soortLabel;
        var fragment = (item.textContent || '').replace(/\s+/g, ' ').trim();
        var fragmentTekst = fragment ? (fragment.length > 48 ? fragment.slice(0, 48) + '…' : fragment) : (plaatje ? 'Afbeelding' : '');
        var klein = spook.querySelector('small');
        klein.textContent = fragmentTekst;
        spook.style.left = (e.clientX + 14) + 'px';
        spook.style.top = (e.clientY - 22) + 'px';
        document.body.appendChild(spook);
        requestAnimationFrame(function () { spook.classList.add('is-zichtbaar'); });

        item.classList.add('is-plek');
        document.documentElement.classList.add('mk-sleept-item');
        if (rijen.length > 1) rijen.forEach(function (r) { r.classList.add('is-sleepkolom'); });
        startRij.classList.add('is-sleepdoel');

        // FLIP: elementen schuiven vloeiend van hun oude naar hun nieuwe plek (in alle kolommen die meedoen)
        function flip(doe, extra) {
            var els = itemsIn(huidigeRij).concat(extra ? itemsIn(extra) : []);
            var voor = new Map(els.map(function (el) { var r = el.getBoundingClientRect(); return [el, { x: r.left, y: r.top }]; }));
            doe();
            els.forEach(function (el) {
                if (el === item && extra) return; // naar een andere kolom: geen glijden over de pagina
                var r = el.getBoundingClientRect(), v = voor.get(el);
                var dx = v.x - r.left, dy = v.y - r.top;
                if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
                el.style.transition = 'none';
                el.style.transform = 'translate(' + dx + 'px, ' + dy + 'px)';
                requestAnimationFrame(function () {
                    requestAnimationFrame(function () {
                        el.style.transition = 'transform 220ms cubic-bezier(.2, .8, .2, 1)';
                        el.style.transform = '';
                    });
                });
            });
        }

        // Plek bepalen op de lay-out zonder lopende animaties (geen gestuiter)
        function middenZonderAnimatie(el) {
            var r = el.getBoundingClientRect();
            var t = new DOMMatrixReadOnly(getComputedStyle(el).transform === 'none' ? undefined : getComputedStyle(el).transform);
            return r.top - t.m42 + r.height / 2;
        }

        // De kolom onder de muis (ook net ernaast in de ruimte tussen kolommen telt niet: dan blijft het waar het is)
        function rijOnder(x, y) {
            var raak = null;
            rijen.some(function (r) {
                var b = r.getBoundingClientRect();
                if (x >= b.left && x <= b.right && y >= b.top - 8 && y <= b.bottom + 8) { raak = r; return true; }
                return false;
            });
            return raak;
        }
        function heeftSoort(r) { return r !== huidigeRij && !!r.querySelector(':scope [data-mk-item="' + i.soort + '"]'); }
        var geweigerd = null;
        function weiger(r) {
            if (geweigerd === r) return;
            if (geweigerd) geweigerd.classList.remove('is-geweigerd');
            geweigerd = r;
            if (r) r.classList.add('is-geweigerd');
            spook.classList.toggle('is-geweigerd', !!r);
            klein.textContent = r ? 'Staat al in deze kolom' : fragmentTekst;
        }
        // Waar in een kolom: de bovenste rand van de onderdelen bepaalt de plek
        function zetIn(r, y) {
            var anderen = itemsIn(r).filter(function (x) { return x !== item; });
            var plek = anderen.length;
            for (var k = 0; k < anderen.length; k++) {
                if (y < middenZonderAnimatie(anderen[k])) { plek = k; break; }
            }
            var ouder = anderen.length ? anderen[0].parentNode : (r.querySelector('.mk-leeg-kolom') ? r.querySelector('.mk-leeg-kolom').parentNode : r);
            var voor = plek < anderen.length ? anderen[plek] : (anderen.length ? anderen[anderen.length - 1].nextSibling : (r.querySelector('.mk-leeg-kolom') || null));
            if (r === huidigeRij && itemsIn(r).indexOf(item) === plek) return;
            if (r === huidigeRij) { flip(function () { ouder.insertBefore(item, voor); }); return; }
            var vorige = huidigeRij;
            huidigeRij.classList.remove('is-sleepdoel');
            huidigeRij = r;
            r.classList.add('is-sleepdoel');
            flip(function () { zetBronVak(r !== startRij); ouder.insertBefore(item, voor); }, vorige);
        }

        function verwerk(ev) {
            spook.style.left = (ev.clientX + 14) + 'px';
            spook.style.top = (ev.clientY - 22) + 'px';
            var r = rijOnder(ev.clientX, ev.clientY) || huidigeRij;
            if (r !== huidigeRij && heeftSoort(r) && r !== startRij) { weiger(r); return; }
            weiger(null);
            zetIn(r, ev.clientY);
        }
        // Mee-scrollen: vlak bij de boven- of onderkant van het scherm schuift de pagina mee
        var laatste = null, rolRaf = 0, actief = true;
        function snelheid(y) {
            var boven = bovenrand(), rand = 70;
            if (y < boven + rand) return -Math.ceil((boven + rand - y) / 5);
            if (y > window.innerHeight - rand) return Math.ceil((y - (window.innerHeight - rand)) / 5);
            return 0;
        }
        function rol() {
            rolRaf = 0;
            if (!actief || !laatste) return;
            var v = snelheid(laatste.clientY);
            if (!v) return;
            window.scrollBy(0, v);
            verwerk(laatste);
            rolRaf = requestAnimationFrame(rol);
        }
        function beweeg(ev) {
            laatste = { clientX: ev.clientX, clientY: ev.clientY };
            verwerk(laatste);
            if (!rolRaf && snelheid(ev.clientY)) rolRaf = requestAnimationFrame(rol);
        }

        function klaar(bewaren) {
            actief = false;
            if (rolRaf) cancelAnimationFrame(rolRaf);
            document.removeEventListener('pointermove', beweeg);
            document.removeEventListener('pointerup', los);
            document.removeEventListener('keydown', esc, true);
            // Losgelaten boven een kolom waar het niet kan: alles terug, niets opslaan
            if (geweigerd) bewaren = false;
            weiger(null);
            var doelRij = huidigeRij;
            var terug = function () {
                if (item.parentNode === startOuder && item.nextSibling === startNa) return;
                var andere = huidigeRij !== startRij ? huidigeRij : null;
                huidigeRij.classList.remove('is-sleepdoel');
                huidigeRij = startRij;
                flip(function () { zetBronVak(false); startOuder.insertBefore(item, startNa); }, andere);
            };
            if (!bewaren) terug();
            // De kaart landt op de plek van het onderdeel
            var doel = item.getBoundingClientRect();
            spook.classList.add('is-landen');
            spook.style.left = (doel.left + 8) + 'px';
            spook.style.top = (doel.top + Math.min(doel.height / 2, 30) - 22) + 'px';
            setTimeout(function () {
                spook.remove();
                if (!bewaren || doelRij === startRij) zetBronVak(false);
                else setTimeout(function () { zetBronVak(false); }, 1500); // weg zodra het blok vernieuwd is
                item.classList.remove('is-plek');
                document.documentElement.classList.remove('mk-sleept-item');
                rijen.forEach(function (r) { r.classList.remove('is-sleepkolom', 'is-sleepdoel'); });
                plaatsKeuzeBalk();
            }, 230);
            if (!bewaren) return;
            if (doelRij === startRij) {
                var volgorde = volgordeVan(startRij);
                if (volgorde.join(',') !== startVolgorde.join(',')) {
                    rijActie(i.blok, { lijst: i.lijst, actie: 'volgorde', rij: i.nr, volgorde: volgorde }, 'Verplaatst in de kolom.');
                }
                return;
            }
            // Naar een andere kolom
            verplaatsOnderdeel(i, doelRij, volgordeVan(doelRij), terug, soortLabel);
        }
        function los() { klaar(true); }
        function esc(ev) { if (ev.key === 'Escape') { ev.stopPropagation(); klaar(false); } }

        document.addEventListener('pointermove', beweeg);
        document.addEventListener('pointerup', los);
        document.addEventListener('keydown', esc, true);
    }

    // Een onderdeel naar een andere kolom (in dit blok of een ander blok van dezelfde soort),
    // met volgorde = de onderdelen van die kolom zoals ze moeten komen. terug: bij een fout.
    function verplaatsOnderdeel(i, doelRij, volgorde, terug, label) {
        var doelBlok = doelRij.closest('[data-mk-blok-nr]');
        var doelNr = parseInt(doelRij.getAttribute('data-mk-rij-nr'), 10);
        var anderBlok = doelBlok !== i.blok;
        var body = { lijst: i.lijst, actie: 'verplaats', rij: i.nr, soort: i.soort, naar_rij: doelNr, volgorde: volgorde };
        if (anderBlok) body.naar_nr = nrVan(doelBlok);
        var melding = (label || soortLabel(i.blok, i.lijst, i.soort)) + ' verplaatst naar ' + rijLabel(doelRij).toLowerCase() + ' ' + (doelNr + 1) + (anderBlok ? ' van ' + (doelBlok.getAttribute('data-mk-blok-titel') || 'een andere sectie') : '') + '.';
        rijActie(i.blok, body, melding, function () {}, {
            naar: anderBlok ? doelBlok : null,
            fout: terug,
            klaar: function (nieuw, nieuwNaar) {
                var blok = anderBlok ? nieuwNaar : nieuw;
                if (blok) kiesDeel({ niveau: 'onderdeel', lijst: i.lijst, nr: doelNr, soort: i.soort }, blok);
            }
        });
    }

    // Mag een onderdeel van blok a naar een kolom in blok b? Zelfde blok, of (buiten een vast blok)
    // een ander blok van dezelfde soort
    function magNaarBlok(a, b) {
        if (a === b) return true;
        return a.getAttribute('data-mk-blok-naam') === b.getAttribute('data-mk-blok-naam') && !bron(a).vast && !bron(b).vast;
    }

    // Onderdeel weghalen: verbergen in de kolom (de inhoud blijft bewaard)
    function itemWeg(i) {
        if (!i || bezig || geblokkeerd) return;
        haalSnel(i.blok).then(function (data) {
            var info = data.rijen && data.rijen[i.lijst];
            if (!info) return;
            var huidig = info.soorten[i.nr] || [];
            var nieuw = huidig.filter(function (x) { return x !== i.soort; });
            if (!nieuw.length) return;
            var label = (info.soortKeuzes.filter(function (k) { return k.waarde === i.soort; })[0] || {}).label || 'Onderdeel';
            rijActie(i.blok, { lijst: i.lijst, actie: 'inhoud', rij: i.nr, soorten: nieuw }, label + ' weggehaald. Niet goed? Klik op Ongedaan maken.');
        }).catch(function (err) { zetStatus(err.message, 'fout'); });
    }

    // + onder een onderdeel: kies wat erbij komt (wat er nog niet in de kolom staat).
    // Lege kolom (i.soort leeg): alles kan, en wat je kiest komt in de plaats van de lege inhoud.
    function itemToevoegen(i) {
        if (!i || bezig || geblokkeerd) return;
        var index = i.blok.getAttribute('data-mk-blok-index');
        var leeg = !i.soort;
        var anker = zoeker(index, '[data-mk-rij="' + i.lijst + '"][data-mk-rij-nr="' + i.nr + '"] ' + (leeg ? '.mk-leeg-kolom' : '[data-mk-item="' + i.soort + '"]'));
        var menu = openMenuBij('item', i.blok, 'Toevoegen aan deze kolom', '', anker, true);
        haalSnel(i.blok).then(function (data) {
            if (snelMenu !== menu) return;
            var info = data.rijen && data.rijen[i.lijst];
            var inhoud = menu.querySelector('.mk-builder-snel__inhoud');
            inhoud.innerHTML = '';
            var huidig = leeg ? [] : (info && info.soorten[i.nr]) || [];
            var over = (info ? info.soortKeuzes : []).filter(function (k) { return huidig.indexOf(k.waarde) === -1; });
            if (!over.length) { inhoud.appendChild(document.createTextNode('Alles staat al in deze kolom.')); return; }
            var chips = maak('div', 'mk-inhoud-chips');
            over.forEach(function (k) {
                var chip = maak('button', 'mk-inhoud-chip');
                chip.type = 'button';
                chip.textContent = '+ ' + k.label;
                chip.addEventListener('click', function () {
                    sluitSnel();
                    var nodig = (info.nodig && info.nodig[k.waarde]) || [];
                    var extra = {};
                    (nodig.length ? kiesNodig(nodig, extra) : Promise.resolve(true)).then(function (ok) {
                        if (!ok) return;
                        // Direct onder het onderdeel waar je op + klikte
                        var volgorde = leeg ? [] : volgordeVan(i.rij);
                        volgorde.splice(leeg ? 0 : volgorde.indexOf(i.soort) + 1, 0, k.waarde);
                        rijActie(i.blok, { lijst: i.lijst, actie: 'inhoud', rij: i.nr, soorten: huidig.concat([k.waarde]), volgorde: volgorde, media: extra.media || {}, video: extra.video || '' }, k.label + ' toegevoegd.');
                    });
                });
                chips.appendChild(chip);
            });
            inhoud.appendChild(chips);
            var uitleg = maak('p', 'mk-berichten__uitleg');
            uitleg.textContent = leeg ? 'Komt in deze lege kolom. Daarna kun je er meer onder zetten.' : 'Komt direct hieronder. Daarna kun je het verslepen met het greepje linksboven.';
            inhoud.appendChild(uitleg);
            menu.querySelector('.mk-builder-snel__voet span').textContent = 'Wordt meteen opgeslagen; Ongedaan maken zet het terug.';
            plaatsSnel();
        }).catch(function (err) { if (snelMenu === menu) menu.querySelector('.mk-builder-snel__inhoud').textContent = err.message; });
    }

    // Eerst een afbeelding kiezen of een videoadres invullen (bijv. bij Afbeelding, Icoon + tekst, Video)
    function kiesNodig(nodig, extra) {
        return nodig.reduce(function (keten, n) {
            return keten.then(function (ok) {
                if (!ok) return false;
                if (n.type === 'oembed') {
                    return vraag({ titel: 'Video toevoegen', tekst: 'Plak de link van de video op YouTube of Vimeo.', invoer: { label: 'Link van de video', type: 'url' }, ja: 'Toevoegen' })
                        .then(function (url) { if (!url) return false; extra.video = url.trim(); return true; });
                }
                return laadMiddelen().then(function () {
                    return new Promise(function (klaar) {
                        var frame = wp.media({ title: n.label + ' kiezen', button: { text: 'Deze gebruiken' }, library: { type: 'image' }, multiple: false });
                        var gekozen = false;
                        frame.on('open', function () { frame.content.mode('browse'); });
                        frame.on('select', function () { gekozen = true; extra.media = extra.media || {}; extra.media[n.naam] = frame.state().get('selection').first().get('id'); klaar(true); });
                        frame.on('close', function () { setTimeout(function () { if (!gekozen) klaar(false); }, 0); });
                        frame.open();
                    });
                });
            });
        }, Promise.resolve(true));
    }

    // Toevoegen, verwijderen of inhoud: meteen opslaan, het blok vervangen zonder herladen
    function rijActie(blok, body, melding, daarna, extra) {
        if (bezig || geblokkeerd) return;
        extra = extra || {};
        var index = blok.getAttribute('data-mk-blok-index');
        var naarIndex = extra.naar ? extra.naar.getAttribute('data-mk-blok-index') : null;
        bewaarVoor(blok).then(function (ok) {
            if (!ok) { if (extra.fout) extra.fout(); return; }
            blok = blokMetIndex(index) || blok;
            bezig = true;
            pauzeerAanwijzen();
            zetStatus('Bezig…', 'bezig');
            var b = bron(blok);
            body.post_id = b.post;
            body.hash = b.hash;
            body.nr = b.nr;
            body.naam = b.naam;
            Object.keys(b.extra).forEach(function (k) { body[k] = b.extra[k]; });
            body.lijst = body.lijst || 'kolommen';
            if (b.vast) melding = (melding || 'Gelukt.').replace(/\.$/, '') + ' — in het vaste blok, op ' + paginasTekst(b.aantal) + '.';
            var sectieKlaar = sectieBezig(blok);
            verstuur(cfg.rij, body).then(function (data) {
                sectieKlaar();
                if (b.vast) {
                    // Het vaste blok is aangepast (eigen ongedaan-stappen); de pagina zelf niet
                    zetVastHash(b.ref, data.hash);
                } else {
                    cfg.hash = data.hash;
                    serverStappen = data.ongedaan || serverStappen + 1; serverOpnieuw = 0;
                }
                delete snelCache[index];
                var nieuw = vervangBlok(blok, data.html);
                bewaard.delete(index); // dit is nu de opgeslagen versie
                // Naar een ander blok verplaatst: dat blok ook vervangen
                var nieuwNaar = null;
                if (naarIndex !== null && data.html_naar) {
                    var naarBlok = blokMetIndex(naarIndex);
                    delete snelCache[naarIndex];
                    if (naarBlok) nieuwNaar = vervangBlok(naarBlok, data.html_naar);
                    bewaard.delete(naarIndex);
                    if (nieuwNaar) haalSnel(nieuwNaar).catch(function () {});
                }
                bezig = false;
                werkOngedaanBij();
                werkStatusBij();
                zetStatus(melding || 'Gelukt.', 'ok');
                if (extra.klaar) extra.klaar(nieuw, nieuwNaar);
                // Het paneel opnieuw voor wat er nu gekozen is (bijv. de nieuwe plek van een onderdeel)
                if (!daarna && keuze && keuze.niveau !== 'sectie' && geselecteerd === nieuw) toonPaneel();
                if (nieuw) haalSnel(nieuw).then(function () { plaatsKolomGrepen(); if (daarna) daarna(nieuw); }).catch(function () {});
            }).catch(function (err) {
                sectieKlaar();
                bezig = false;
                werkStatusBij();
                zetStatus(err.message, 'fout');
                if (extra.fout) extra.fout();
            });
        });
    }

    // Breedte slepen: de grens tussen kolom g-1 en g. De kolommen volgen de muis vloeiend; vlak bij
    // een indeling van het blok klikken ze (magnetisch) vast, en bij loslaten glijden ze naar de
    // dichtstbijzijnde indeling. Dat staat er meteen; het live voorbeeld van de server volgt
    // onzichtbaar (zelfde indeling, dus geen sprong).
    function sleepBreedte(e, blok, grens, lijn) {
        if (bezig || geblokkeerd || e.button !== 0) return;
        e.preventDefault();
        var index = blok.getAttribute('data-mk-blok-index');
        var data = snelCache[index];
        var rijen = rijenIn(blok);
        var keuzes = verhoudingenVoor(data, rijen.length);
        if (keuzes.length < 2) return;
        var rooster = rijen[0].parentElement; // het grid met de kolommen
        var huidig = huidigeVerhouding(blok, data) || rooster.getAttribute('data-verhouding') || '';
        var gap = parseFloat(getComputedStyle(rooster).columnGap) || 0;
        var breedtes = rijen.map(function (r) { return r.getBoundingClientRect().width; });
        var totaal = breedtes.reduce(function (a, b) { return a + b; }, 0);
        var paar = breedtes[grens - 1] + breedtes[grens];
        var startLinks = rijen[grens - 1].getBoundingClientRect().left;
        var links = rijen[0].getBoundingClientRect().left;
        var minW = Math.max(60, totaal * 0.08);
        var MAGNEET = 0.03; // binnen 3% van een indeling: vastklikken

        var delen = function (w) { return w.split('-').map(Number); };
        var som = function (d) { return d.reduce(function (a, b) { return a + b; }, 0); };
        var grensVan = function (w) { var d = delen(w), t = 0; for (var i = 0; i < grens; i++) t += d[i]; return t / som(d); };
        var naarBreedtes = function (w) { var d = delen(w), s2 = som(d); return d.map(function (x) { return x / s2 * totaal; }); };

        var gids = maak('div', 'mk-kolom-gids');
        var label = maak('div', 'mk-kolom-gids__label');
        gids.appendChild(label);
        gids.style.top = Math.round(rijen[0].getBoundingClientRect().top + window.scrollY) + 'px';
        gids.style.height = lijn.style.height;
        document.body.appendChild(gids);
        document.documentElement.classList.add('mk-sleept-breedte');
        rooster.style.transition = 'none';
        var gekozen = huidig;

        function toon(b) {
            rooster.style.gridTemplateColumns = b.map(function (w) { return (w / totaal * 100).toFixed(3) + 'fr'; }).join(' ');
            var x = links;
            for (var i = 0; i < grens; i++) x += b[i] + gap;
            gids.style.left = Math.round(x - gap / 2 + window.scrollX) + 'px';
        }

        function beweeg(ev) {
            var w1 = Math.max(minW, Math.min(paar - minW, ev.clientX - startLinks - gap / 2));
            var b = breedtes.slice();
            b[grens - 1] = w1;
            b[grens] = paar - w1;
            var cum = 0;
            for (var i = 0; i < grens; i++) cum += b[i];
            var f = cum / totaal;
            var huidigD = huidig ? huidig.split('-') : null;
            gekozen = keuzes.slice().sort(function (a, c) {
                var da = Math.abs(grensVan(a.waarde) - f), dc = Math.abs(grensVan(c.waarde) - f);
                if (Math.abs(da - dc) > 0.001) return da - dc;
                var ra = a.waarde.split('-').filter(function (x, j) { return huidigD && x === huidigD[j]; }).length;
                var rc = c.waarde.split('-').filter(function (x, j) { return huidigD && x === huidigD[j]; }).length;
                return rc - ra;
            })[0].waarde;
            var vast = Math.abs(grensVan(gekozen) - f) < MAGNEET;
            toon(vast ? naarBreedtes(gekozen) : b);
            label.textContent = gekozen.split('-').join(' / ') + ' %';
            gids.classList.toggle('is-vast', vast);
        }

        function los() {
            document.removeEventListener('pointermove', beweeg);
            document.removeEventListener('pointerup', los);
            gids.remove();
            // Zacht naar de gekozen indeling glijden; die staat er dan meteen
            rooster.style.transition = 'grid-template-columns 0.22s cubic-bezier(.2, .8, .2, 1)';
            requestAnimationFrame(function () {
                rooster.style.gridTemplateColumns = delen(gekozen).map(function (x) { return x + 'fr'; }).join(' ');
                rooster.setAttribute('data-verhouding', gekozen);
            });
            setTimeout(function () {
                document.documentElement.classList.remove('mk-sleept-breedte');
                if (rooster.isConnected) rooster.style.transition = '';
                plaatsSectie();
                plaatsKolomGrepen();
            }, 260);
            if (gekozen && gekozen !== huidig) zetSnel(index, 'verhouding', gekozen, 'breedte');
        }
        beweeg(e);
        document.addEventListener('pointermove', beweeg);
        document.addEventListener('pointerup', los);
    }

    // ══ Logo, contactgegevens en socials in header en footer ══
    // De waarden komen uit de Website-instellingen (cfg.site.herken); de builder zoekt ze zelf op
    // in de header en footer. Zo werkt het met elk child theme, zonder markeringen.

    function normaal(t) { return String(t || '').replace(/\s+/g, ' ').trim().toLowerCase(); }
    function zonderSlash(u) { return String(u || '').replace(/\/+$/, '').toLowerCase(); }

    function koppelHerkenning() {
        if (!cfg.site || !cfg.site.herken || geblokkeerd) return;
        var h = cfg.site.herken;
        var zones = siteZones();
        if (!zones.length) return;

        // Logo: een afbeelding met de bestandsnaam van het logo (ook een verkleinde maat)
        if (h.logo && h.logo.stam && cfg.media) {
            var stam = h.logo.stam.toLowerCase();
            zones.forEach(function (z) {
                z.querySelectorAll('img').forEach(function (img) {
                    var src = (img.currentSrc || img.getAttribute('src') || '').split('?')[0];
                    var naam = decodeURIComponent(src.split('/').pop() || '').toLowerCase();
                    if (naam === stam + naam.slice(stam.length) && /^(-\d+x\d+)?(-scaled)?\.[a-z0-9]+$/.test(naam.slice(stam.length))) img.setAttribute('data-mk-site-logo', '1');
                });
            });
            maakZweefknop({
                klasse: 'mk-builder-zweefknop--site',
                html: icoon('site') + '<span>Logo aanpassen</span>',
                vind: function (el) { return el.closest('[data-mk-site-logo]') || (el.querySelector && el.matches('a, picture') ? el.querySelector('[data-mk-site-logo]') : null); },
                klik: function () { eerstPaginaOpslaan().then(function (ok) { if (ok) kiesLogo(h.logo); }); }
            });
        }

        // Tekstvelden (telefoon, adres, ...): het kleinste element met precies die tekst
        (h.velden || []).forEach(function (v) {
            var doelwaarde = normaal(v.waarde);
            zones.forEach(function (z) {
                var kandidaten = Array.prototype.filter.call(z.querySelectorAll('*'), function (el) {
                    return !el.closest('.mk-ui, script, style, svg') && normaal(el.textContent) === doelwaarde;
                });
                kandidaten.filter(function (el) {
                    return !kandidaten.some(function (ander) { return ander !== el && el.contains(ander); });
                }).forEach(function (el) {
                    el.setAttribute('data-mk-site-veld', v.naam);
                });
            });
        });
        if ((h.velden || []).length) {
            maakZweefknop({
                klasse: 'mk-builder-zweefknop--site',
                html: icoon('bewerken') + '<span>Aanpassen</span>',
                vind: function (el) { return el.closest('[data-mk-site-veld]'); },
                klik: function (el) {
                    var v = h.velden.filter(function (x) { return x.naam === el.getAttribute('data-mk-site-veld'); })[0];
                    if (v) eerstPaginaOpslaan().then(function (ok) { if (ok) toonSiteVeld(el, v); });
                }
            });
        }

        // Socials: links naar een van de adressen uit de Website-instellingen
        var links = (h.links || []).map(zonderSlash);
        if (links.length) {
            zones.forEach(function (z) {
                z.querySelectorAll('a[href]').forEach(function (a) {
                    if (links.indexOf(zonderSlash(a.getAttribute('href'))) !== -1) a.setAttribute('data-mk-site-link', '1');
                });
            });
            maakZweefknop({
                klasse: 'mk-builder-zweefknop--site',
                html: icoon('site') + '<span>' + (h.links_onderdeel ? 'Socials aanpassen' : 'Aanpassen') + '</span>',
                vind: function (el) { return el.closest('[data-mk-site-link]'); },
                klik: function () { eerstPaginaOpslaan().then(function (ok) { if (ok) toonLade(null, true, h.links_onderdeel); }); }
            });
        }
    }

    // Logo kiezen uit de mediabibliotheek en meteen opslaan voor de hele website
    var logoFrame = null;
    function kiesLogo(logo) {
        if (!(window.wp && wp.media) && cfg.middelen) {
            zetStatus('Mediabibliotheek laden…', 'bezig');
            laadMiddelen().then(function () { zetStatus(''); kiesLogo(logo); }).catch(function (err) { zetStatus(err.message, 'fout'); });
            return;
        }
        if (!window.wp || !wp.media) return;
        if (!logoFrame) {
            logoFrame = wp.media({ title: 'Logo kiezen', button: { text: 'Dit logo gebruiken' }, library: { type: 'image' }, multiple: false });
            logoFrame.on('open', function () { logoFrame.content.mode('browse'); });
            logoFrame.on('select', function () {
                var a = logoFrame.state().get('selection').first().toJSON();
                var velden = {};
                velden[logo.key] = String(a.id);
                zetStatus('Logo opslaan…', 'bezig');
                verstuur(cfg.site.site, { velden: velden }).then(function () {
                    bewaarVoorHerladen(null, false, 'Logo aangepast, voor de hele website.');
                    window.location.reload();
                }).catch(function (err) { zetStatus(err.message, 'fout'); });
            });
        }
        logoFrame.open();
    }

    // Klein venster bij een contactgegeven: één veld, apart opslaan voor de hele website
    function toonSiteVeld(el, v) {
        if (geselecteerd) selecteerBlok(null);
        sluitSnel();
        snelMenu = maak('div', 'mk-builder-snel mk-builder-snel--site mk-ui',
            '<div class="mk-builder-snel__kop"><strong></strong><span class="mk-builder-snel__blok">Geldt voor de hele website</span></div>' +
            '<div class="mk-builder-snel__inhoud"><input class="mk-snel-select" autocomplete="off"><p class="mk-berichten__uitleg">Staat overal waar dit gegeven op de website voorkomt, bijv. in de footer.</p></div>' +
            '<div class="mk-builder-snel__voet"><span class="mk-builder-snel__melding" aria-live="polite"></span>' +
                '<button type="button" class="mk-btn mk-btn--secondary" data-actie="sluit">Annuleren</button>' +
                '<button type="button" class="mk-btn" data-actie="bewaar">Opslaan voor de hele website</button></div>');
        snelMenu._soort = 'site';
        snelMenu.setAttribute('role', 'dialog');
        snelMenu.setAttribute('aria-label', v.label);
        snelMenu.querySelector('strong').textContent = v.label;
        var invoer = snelMenu.querySelector('input');
        invoer.type = v.type === 'email' ? 'email' : (v.type === 'url' ? 'url' : 'text');
        invoer.value = v.waarde;
        invoer.setAttribute('aria-label', v.label);
        zetInPaneel(snelMenu);
        el.scrollIntoView({ block: 'center' });
        invoer.focus();
        invoer.select();
        var menu = snelMenu;
        function bewaar() {
            var waarde = invoer.value.trim();
            if (waarde === v.waarde) return sluitSnel();
            var velden = {};
            velden[v.key] = waarde;
            menu.querySelector('[data-actie="bewaar"]').disabled = true;
            var veldKlaar = knopBezig(menu.querySelector('[data-actie="bewaar"]'));
            verstuur(cfg.site.site, { velden: velden }).then(function () {
                veldKlaar(true, true);
                bewaarVoorHerladen(null, false, v.label + ' aangepast, voor de hele website.');
                window.location.reload();
            }).catch(function (err) {
                veldKlaar(false);
                menu.querySelector('[data-actie="bewaar"]').disabled = false;
                menu.querySelector('.mk-builder-snel__melding').textContent = err.message;
            });
        }
        menu.addEventListener('click', function (e) {
            if (e.target.closest('[data-actie="sluit"]')) sluitSnel();
            else if (e.target.closest('[data-actie="bewaar"]')) bewaar();
        });
        menu.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') { e.stopPropagation(); sluitSnel(); }
            if (e.key === 'Enter') { e.preventDefault(); bewaar(); }
        });
    }

    // Meldingen: bij hover over een melding een knop naar de instellingenpagina
    function koppelMeldingen() {
        // Een zwevende melding (ook een die niet sluitbaar is) ligt tijdens het bewerken over de
        // pagina: wegzetten kan, alleen voor nu (op de website verandert niets)
        var voegWegToe = function () {
            document.querySelectorAll('.mk-notifications--blok').forEach(function (m) {
                if (m.querySelector(':scope > .mk-melding-weg')) return;
                var k = maak('button', 'mk-melding-weg mk-ui', icoon('verberg') + '<span>Verbergen tijdens bewerken</span>');
                k.type = 'button';
                k.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); m.hidden = true; m.style.display = 'none'; verborgen.push(m); toonTerug(); });
                m.appendChild(k);
            });
        };
        // Verborgen meldingen terug: een knopje linksonder zolang er een verborgen is
        var verborgen = [], terug = null;
        var toonTerug = function () {
            if (!terug) {
                terug = maak('button', 'mk-melding-terug mk-ui', '');
                terug.type = 'button';
                terug.addEventListener('click', function () {
                    verborgen.forEach(function (m) { m.hidden = false; m.style.display = ''; });
                    verborgen = [];
                    terug.hidden = true;
                });
                document.body.appendChild(terug);
            }
            terug.innerHTML = icoon('toon') + '<span>' + (verborgen.length > 1 ? 'Meldingen weer tonen (' + verborgen.length + ')' : 'Melding weer tonen') + '</span>';
            terug.hidden = !verborgen.length;
        };
        voegWegToe();
        setTimeout(voegWegToe, 1500); // meldingen die pas na een paar seconden verschijnen
        if (!cfg.koppelingen || !cfg.koppelingen.meldingen || geblokkeerd) return;
        maakZweefknop({
            klasse: 'mk-builder-zweefknop--instellingen',
            html: icoon('tandwiel') + '<span>Naar instellingen</span>',
            vind: function (el) { var m = el.closest('.mk-notification'); return m && !m.closest('.mk-ui') ? m : null; },
            href: function () { return cfg.koppelingen.meldingen; }
        });
    }

    // ══ Het zware deel pas laden als het nodig is ══
    // Mediabibliotheek, ACF en het instellingenvenster (samen zo'n 2 MB) zitten niet in de pagina,
    // maar komen uit een eigen verzoek (cfg.middelen; builder.php). Wat daarin staat, komt er op
    // precies dezelfde manier uit als bij een gewone pagina van WordPress; hier wordt alleen
    // toegevoegd wat er nog niet is, in dezelfde volgorde: stylesheets, scripts (wachten tot elk
    // geladen is, want ze hangen van elkaar af), inline-data, sjablonen en verborgen hulpelementen.

    var middelenBelofte = null;

    function laadMiddelen() {
        if (!cfg.middelen) return Promise.resolve(true);
        if (middelenBelofte) return middelenBelofte;
        middelenBelofte = fetch(cfg.middelen, { credentials: 'same-origin' })
            .then(function (res) {
                if (!res.ok) throw new Error('Het instellingenvenster kon niet geladen worden (' + res.status + '). Laad de pagina opnieuw.');
                return res.text();
            })
            .then(function (html) {
                var doc = new DOMParser().parseFromString(html, 'text/html');
                var knopen = Array.prototype.slice.call(doc.head.children).concat(Array.prototype.slice.call(doc.body.children));
                var bestaandeTekst = new Set(Array.prototype.map.call(document.querySelectorAll('script:not([src]), style'), function (n) { return n.textContent; }));
                var bestaandeSrc = new Set(Array.prototype.map.call(document.querySelectorAll('script[src]'), function (n) { return n.src; }));
                var bestaandeHref = new Set(Array.prototype.map.call(document.querySelectorAll('link[rel="stylesheet"]'), function (n) { return n.href; }));
                var heeftId = function (n) { return n.id && document.getElementById(n.id); };

                return knopen.reduce(function (keten, n) {
                    return keten.then(function () {
                        var tag = n.tagName;
                        if (tag === 'LINK') {
                            if (n.rel !== 'stylesheet' || heeftId(n) || bestaandeHref.has(n.href)) return;
                            document.head.appendChild(document.importNode(n, true));
                            return;
                        }
                        if (tag === 'STYLE') {
                            if (heeftId(n) || bestaandeTekst.has(n.textContent)) return;
                            document.head.appendChild(document.importNode(n, true));
                            return;
                        }
                        if (tag === 'SCRIPT') {
                            var soort = (n.getAttribute('type') || 'text/javascript').toLowerCase();
                            var js = /^(text|application)\/(javascript|ecmascript)$|^module$/.test(soort);
                            if (heeftId(n)) return;
                            if (!js) {
                                // Sjablonen (bijv. van de mediabibliotheek): alleen tekst, geen code
                                if (soort === 'text/html' || soort === 'text/template') document.body.appendChild(document.importNode(n, true));
                                return;
                            }
                            if (n.src) {
                                if (bestaandeSrc.has(n.src)) return;
                                return new Promise(function (klaar) {
                                    var nieuw = document.createElement('script');
                                    Array.prototype.forEach.call(n.attributes, function (a) { nieuw.setAttribute(a.name, a.value); });
                                    nieuw.async = false;
                                    nieuw.onload = nieuw.onerror = function () { klaar(); };
                                    document.body.appendChild(nieuw);
                                });
                            }
                            if (bestaandeTekst.has(n.textContent)) return;
                            var inline = document.createElement('script');
                            Array.prototype.forEach.call(n.attributes, function (a) { inline.setAttribute(a.name, a.value); });
                            inline.textContent = n.textContent;
                            document.body.appendChild(inline);
                            return;
                        }
                        // Verborgen hulpelementen (bijv. de teksteditor van ACF)
                        if (n.id && /^(acf-|wp-|tmpl-|mk-help)/.test(n.id) && !heeftId(n)) document.body.appendChild(document.importNode(n, true));
                    });
                }, Promise.resolve()).then(function () {
                    // ACF start een deel van zijn velden (o.a. de kleurkiezer) pas bij het 'load'-moment
                    // van de pagina. Dat is al voorbij: na de 'ready'-stap van ACF zelf alsnog geven.
                    return new Promise(function (klaar) {
                        (window.jQuery ? jQuery : function (f) { f(); })(function () {
                            setTimeout(function () {
                                if (window.acf && acf.doAction && acf.didAction && !acf.didAction('load')) acf.doAction('load');
                                klaar(true);
                            }, 0);
                        });
                    });
                });
            })
            .catch(function (err) {
                middelenBelofte = null; // later opnieuw proberen
                throw err;
            });
        return middelenBelofte;
    }

    // ══ Sneltoetsen, tips en de eerste keer ══

    var SNELTOETSEN = [
        ['Ctrl + S', 'Opslaan'],
        ['Ctrl + Z', 'Ongedaan maken (buiten een tekst)'],
        ['Ctrl + Y', 'Opnieuw (ook Ctrl + Shift + Z)'],
        ['Ctrl + D', 'Gekozen sectie of kolom dupliceren'],
        ['Delete', 'Gekozen onderdeel, kolom of sectie verwijderen'],
        ['Esc', 'Een niveau hoger (onderdeel → kolom → sectie), of een venster sluiten'],
        ['?', 'Dit overzicht']
    ];

    function toonSneltoetsen() {
        if (document.querySelector('.mk-sneltoetsen')) return;
        var v = maak('div', 'mk-sneltoetsen mk-ui',
            '<div class="mk-sneltoetsen__paneel" role="dialog" aria-modal="true" aria-label="Sneltoetsen">' +
                '<div class="mk-sneltoetsen__kop"><strong>Sneltoetsen</strong><button type="button" class="mk-builder-ikoon" data-actie="sluit" aria-label="Sluiten">' + icoon('sluit') + '</button></div>' +
                '<dl class="mk-sneltoetsen__lijst"></dl>' +
                '<p class="mk-sneltoetsen__voet">Op een Mac: Cmd in plaats van Ctrl.</p>' +
            '</div>');
        var lijst = v.querySelector('dl');
        SNELTOETSEN.forEach(function (t) {
            var dt = maak('dt'), dd = maak('dd');
            t[0].split(' + ').forEach(function (k, i) { if (i) dt.appendChild(document.createTextNode(' + ')); dt.appendChild(maak('kbd', '', '')).textContent = k; });
            dd.textContent = t[1];
            lijst.appendChild(dt);
            lijst.appendChild(dd);
        });
        document.body.appendChild(v);
        requestAnimationFrame(function () { v.classList.add('is-open'); });
        function sluit() { document.removeEventListener('keydown', esc, true); v.remove(); }
        function esc(e) { if (e.key === 'Escape' || e.key === '?') { e.preventDefault(); e.stopPropagation(); sluit(); } }
        document.addEventListener('keydown', esc, true);
        v.addEventListener('mousedown', function (e) { if (e.target === v) sluit(); });
        v.querySelector('[data-actie="sluit"]').addEventListener('click', sluit);
        v.querySelector('[data-actie="sluit"]').focus();
    }

    // Feedback (betaversie): een mail aan Mediakanjers met de pagina en versie al ingevuld, en de
    // vraag om een schermafbeelding
    function toonFeedback() {
        if (document.querySelector('.mk-sneltoetsen')) return;
        var onderwerp = 'Live bewerken (beta): ' + (cfg.titel || document.title) + ' – ' + location.hostname;
        var tekst = 'Wat ging er mis, of wat kan beter?\n\n\n\n' +
            '(Voeg graag een schermafbeelding toe. Windows: Windows-toets + Shift + S, Mac: Cmd + Shift + 4.)\n\n' +
            '---\nPagina: ' + location.href.replace(/[?&]mk_bewerken=1/, '') + '\n' +
            'Versie: ' + (cfg.versie || '') + '\nBrowser: ' + navigator.userAgent + '\nScherm: ' + window.innerWidth + ' × ' + window.innerHeight;
        var mail = 'mailto:' + cfg.feedback + '?subject=' + encodeURIComponent(onderwerp) + '&body=' + encodeURIComponent(tekst);
        var v = maak('div', 'mk-sneltoetsen mk-ui',
            '<div class="mk-sneltoetsen__paneel mk-feedback" role="dialog" aria-modal="true" aria-label="Feedback">' +
                '<div class="mk-sneltoetsen__kop"><strong>Live bewerken is een betaversie</strong><button type="button" class="mk-builder-ikoon" data-actie="sluit" aria-label="Sluiten">' + icoon('sluit') + '</button></div>' +
                '<p>Het werkt, maar we verbeteren het nog. Zie je een fout of heb je een idee? Laat het ons weten, dan passen we het aan.</p>' +
                '<p><strong>Stuur graag een schermafbeelding mee</strong>, dan zien we meteen wat je bedoelt. Windows: <kbd>Windows-toets</kbd> + <kbd>Shift</kbd> + <kbd>S</kbd> · Mac: <kbd>Cmd</kbd> + <kbd>Shift</kbd> + <kbd>4</kbd>.</p>' +
                '<div class="mk-feedback__knoppen"><a class="mk-btn" data-actie="mail">' + icoon('bericht') + '<span>Mail sturen</span></a><span class="mk-feedback__adres"></span></div>' +
                '<p class="mk-sneltoetsen__voet">De pagina, versie en browser staan al in de mail.</p>' +
            '</div>');
        v.querySelector('[data-actie="mail"]').href = mail;
        v.querySelector('.mk-feedback__adres').textContent = cfg.feedback;
        document.body.appendChild(v);
        function sluit() { document.removeEventListener('keydown', esc, true); v.remove(); }
        function esc(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); sluit(); } }
        document.addEventListener('keydown', esc, true);
        v.addEventListener('mousedown', function (e) { if (e.target === v) sluit(); });
        v.querySelector('[data-actie="sluit"]').addEventListener('click', sluit);
        v.querySelector('[data-actie="mail"]').addEventListener('click', function () { setTimeout(sluit, 300); });
        v.querySelector('[data-actie="mail"]').focus();
    }

    // Delete: wat gekozen is weg, op dezelfde manier als de knoppen (sectie en kolom eerst een vraag)
    function verwijderKeuze() {
        var el = keuzeElementen();
        if (keuze.niveau === 'sectie') { if (structuurMag() && !zitVast(geselecteerd, 'remove')) verwijder(); return; }
        if (keuze.niveau === 'kolom' && el.rij) {
            if (rijenVanBlok(el.blok).length < 2) return;
            var titel = rijLabel(el.rij) + ' ' + (keuze.nr + 1);
            haalSnel(el.blok).then(function (data) { verwijderRij(el.blok, el.blok.getAttribute('data-mk-blok-index'), keuze.lijst, keuze.nr, titel, data); }).catch(function (err) { zetStatus(err.message, 'fout'); });
            return;
        }
        if (keuze.niveau === 'onderdeel' && el.item) {
            var i = itemInfo(el.item);
            if (i && !enigeItem(i)) itemWeg(i);
        }
    }

    // Tips (oranje): wat op de pagina beter kan, berekend op wat er nu staat (niets opgeslagen)
    function tipsVoor(el) {
        if (!el || !el.isConnected) return [];
        var tips = [];
        var binnen = function (sel) { return (el.matches(sel) ? [el] : []).concat(Array.prototype.slice.call(el.querySelectorAll(sel))).filter(function (x) { return !x.closest('.mk-ui'); }); };
        var zonderAlt = binnen('img').filter(function (img) { return !(img.getAttribute('alt') || '').trim() && img.getAttribute('aria-hidden') !== 'true' && img.getAttribute('role') !== 'presentation' && (img.naturalWidth || img.width) > 48; });
        if (zonderAlt.length) tips.push((zonderAlt.length === 1 ? 'Een afbeelding heeft' : zonderAlt.length + ' afbeeldingen hebben') + ' geen beschrijving (alt-tekst). Schermlezers en Google weten dan niet wat erop staat; vul hem in bij de afbeelding in de mediabibliotheek.');
        binnen('h1, h2, h3, h4, h5, h6').forEach(function (h) {
            var tekst = (h.textContent || '').replace(/\s+/g, ' ').trim();
            var lang = tekst.split(' ').filter(function (w) { return w.length >= 16; })[0];
            if (lang) tips.push('Lang woord in een kop ("' + lang + '"): op een telefoon past het misschien niet op één regel.');
            else if (tekst.length > 80) tips.push('Lange kop (' + tekst.length + ' tekens): op een telefoon wordt dat veel regels. Korter leest prettiger.');
        });
        return tips;
    }

    function tipsVak(el) {
        var tips = tipsVoor(el);
        if (!tips.length) return null;
        var vak = maak('div', 'mk-paneel-tips');
        vak.innerHTML = '<strong>' + icoon('tip') + '<span>' + (tips.length === 1 ? 'Tip' : tips.length + ' tips') + '</span></strong><ul></ul>';
        tips.forEach(function (t) { vak.querySelector('ul').appendChild(maak('li')).textContent = t; });
        return vak;
    }

    // De eerste keer Live bewerken (alleen nieuwe gebruikers): drie korte tips
    function toonIntro() {
        if (!cfg.intro || geblokkeerd) return;
        var stappen = [
            ['Kiezen', 'Klik op een sectie, een kolom of een onderdeel. Rechts in het paneel staan dan de instellingen; bovenin het paneel zie je waar je bent.'],
            ['Typen', 'Klik op een tekst met een stippellijn en typ. Een foto vervang je met Foto wijzigen als je erover beweegt.'],
            ['Bewaren', 'Opslaan bovenin bewaart je wijzigingen (ook Ctrl+S). Klaar sluit Live bewerken. Alle sneltoetsen zie je met ?.'],
            ['Betaversie', 'Live bewerken is nieuw en we verbeteren het nog. Zie je een fout of heb je een idee? Klik op Feedback in de balk, het liefst met een schermafbeelding erbij.']
        ];
        var nr = 0;
        var kaart = maak('div', 'mk-intro mk-ui',
            '<div class="mk-intro__kop"><span class="mk-intro__stap"></span><button type="button" class="mk-btn mk-btn--link" data-actie="overslaan">Overslaan</button></div>' +
            '<strong class="mk-intro__titel"></strong><p class="mk-intro__tekst"></p>' +
            '<div class="mk-intro__voet"><span class="mk-intro__stippen"></span><button type="button" class="mk-btn" data-actie="verder"></button></div>');
        kaart.setAttribute('role', 'dialog');
        kaart.setAttribute('aria-label', 'Welkom bij Live bewerken');
        function teken() {
            kaart.querySelector('.mk-intro__stap').textContent = 'Welkom · ' + (nr + 1) + ' van ' + stappen.length;
            kaart.querySelector('.mk-intro__titel').textContent = stappen[nr][0];
            kaart.querySelector('.mk-intro__tekst').textContent = stappen[nr][1];
            kaart.querySelector('[data-actie="verder"]').textContent = nr < stappen.length - 1 ? 'Volgende' : 'Aan de slag';
            kaart.querySelector('.mk-intro__stippen').innerHTML = stappen.map(function (_, i) { return '<i' + (i === nr ? ' class="is-actief"' : '') + '></i>'; }).join('');
        }
        function klaar() {
            kaart.remove();
            serverFetch(cfg.intro, { method: 'POST' }).catch(function () {});
            cfg.intro = '';
        }
        kaart.addEventListener('click', function (e) {
            if (e.target.closest('[data-actie="overslaan"]')) return klaar();
            if (e.target.closest('[data-actie="verder"]')) { if (nr < stappen.length - 1) { nr++; teken(); } else klaar(); }
        });
        teken();
        document.body.appendChild(kaart);
        requestAnimationFrame(function () { kaart.classList.add('is-open'); });
    }

    // ══ Bekijken op tablet en mobiel ══
    // De pagina op 768 of 390 pixels breed, mét de wijzigingen die nog niet zijn opgeslagen: de
    // opgeslagen pagina (met de markeringen van de blokken) en daarin de blokken zoals ze nu op je
    // scherm staan. Alleen bekijken; bewerken doe je op Desktop.

    var APPARATEN = { tablet: { breed: 768, hoog: 1024, naam: 'tablet' }, mobiel: { breed: 390, hoog: 844, naam: 'mobiel' } };
    var apparaatVenster = null;

    function zetApparaatKnoppen(soort) {
        balk.querySelectorAll('[data-apparaat]').forEach(function (k) {
            var aan = k.getAttribute('data-apparaat') === soort;
            k.classList.toggle('is-actief', aan);
            k.setAttribute('aria-pressed', aan ? 'true' : 'false');
        });
    }

    function sluitApparaat() {
        if (!apparaatVenster) return;
        var v = apparaatVenster;
        apparaatVenster = null;
        v.classList.remove('is-open');
        document.removeEventListener('keydown', escApparaat, true);
        document.documentElement.classList.remove('mk-builder-apparaat-open');
        setTimeout(function () { v.remove(); }, 200);
        zetApparaatKnoppen('desktop');
    }
    function escApparaat(e) { if (e.key === 'Escape') { e.stopPropagation(); sluitApparaat(); } }

    // De blokken met wijzigingen die nog niet zijn opgeslagen (tekst, foto, snelle keuzes)
    function blokkenMetWijzigingen() {
        var indices = {};
        gewijzigd.forEach(function (el) { var i = el.getAttribute('data-mk-blok'); if (i !== null) indices[i] = true; });
        snel.forEach(function (m, i) { indices[i] = true; });
        bewaard.forEach(function (n, i) { indices[i] = true; });
        return Object.keys(indices);
    }

    // Een kopie van een blok zoals het nu op de pagina staat, zonder wat de builder erin zet
    function schoneKopie(nodes, doc) {
        return nodes.map(function (n) {
            var k = doc.importNode(n, true);
            if (k.nodeType !== 1) return k;
            [k].concat(Array.prototype.slice.call(k.querySelectorAll('*'))).forEach(function (el) {
                if (el.classList && el.classList.contains('mk-ui')) { el.remove(); return; }
                el.removeAttribute('contenteditable');
                el.removeAttribute('spellcheck');
                if (el.classList) el.classList.remove('mk-bewerkbaar', 'mk-blok-geselecteerd', 'mk-keuze-rij', 'mk-keuze-item', 'is-gewijzigd', 'mk-paneel-wijst', 'mk-blok-in', 'mk-blok-nieuw', 'is-foto-hover', 'mk-leeg-kolom-rij');
            });
            k.querySelectorAll('.mk-leeg-kolom').forEach(function (el) { el.remove(); });
            return k;
        });
    }

    function zetWijzigingenIn(frame) {
        var doc;
        try { doc = frame.contentDocument; } catch (e) { return 0; }
        if (!doc) return 0;
        var n = 0;
        blokkenMetWijzigingen().forEach(function (index) {
            var hier = blokMetIndex(index);
            var daar = doc.querySelector('[data-mk-blok-index="' + index + '"]');
            if (!hier || !daar) return;
            // Alle elementen van het blok daar (zelfde index), en het blok zoals het hier staat
            var oud = Array.prototype.filter.call(doc.querySelectorAll('[data-mk-blok-index="' + index + '"]'), function (el) { return !el.parentElement.closest('[data-mk-blok-index="' + index + '"]'); });
            var nieuw = schoneKopie(groepVan(hier).filter(function (x) { return x.nodeType === 1 && !x.classList.contains('mk-ui'); }), doc);
            nieuw.forEach(function (x) { oud[0].parentNode.insertBefore(x, oud[0]); });
            oud.forEach(function (el) { el.remove(); });
            nieuw.forEach(function (x) { if (x.nodeType === 1 && x.hasAttribute('data-mk-blok-nr')) doc.dispatchEvent(new (frame.contentWindow.CustomEvent)('mk:blok-vernieuwd', { detail: { element: x } })); });
            n++;
        });
        return n;
    }

    function toonApparaat(soort) {
        if (soort === 'desktop' || !APPARATEN[soort]) return sluitApparaat();
        if (document.activeElement && document.activeElement.matches && document.activeElement.matches('[data-mk-veld]')) document.activeElement.blur();
        var a = APPARATEN[soort];
        if (!apparaatVenster) {
            apparaatVenster = maak('div', 'mk-builder-mobiel mk-ui',
                '<div class="mk-builder-mobiel__paneel" role="dialog" aria-label="Bekijken">' +
                    '<div class="mk-builder-mobiel__kop">' +
                        '<strong></strong><span class="mk-builder-mobiel__maat"></span>' +
                        '<button type="button" class="mk-builder-ikoon" data-actie="vernieuw" data-tip="Opnieuw laden" aria-label="Opnieuw laden">' + icoon('vernieuw') + '</button>' +
                        '<button type="button" class="mk-btn mk-btn--secondary" data-actie="sluit">' + icoon('desktop') + '<span>Terug naar bewerken</span></button>' +
                    '</div>' +
                    '<p class="mk-builder-mobiel__let-op"></p>' +
                    '<div class="mk-builder-mobiel__toestel"><iframe loading="eager"></iframe></div>' +
                '</div>');
            document.body.appendChild(apparaatVenster);
            document.addEventListener('keydown', escApparaat, true);
            apparaatVenster.querySelector('[data-actie="sluit"]').addEventListener('click', sluitApparaat);
            apparaatVenster.querySelector('[data-actie="vernieuw"]').addEventListener('click', function () { laad(); });
            requestAnimationFrame(function () { if (apparaatVenster) apparaatVenster.classList.add('is-open'); });
            document.documentElement.classList.add('mk-builder-apparaat-open');
        }
        var v = apparaatVenster;
        v.setAttribute('data-apparaat', soort);
        zetApparaatKnoppen(soort);
        v.querySelector('strong').textContent = 'Bekijken op ' + a.naam;
        v.querySelector('.mk-builder-mobiel__maat').textContent = a.breed + ' × ' + a.hoog;
        var frame = v.querySelector('iframe');
        frame.title = 'De pagina op een ' + a.naam;
        frame.style.width = a.breed + 'px';
        var beschikbaar = window.innerHeight - bovenrand() - 150;
        frame.style.height = Math.max(420, Math.min(a.hoog, beschikbaar)) + 'px';
        var letOp = v.querySelector('.mk-builder-mobiel__let-op');
        function laad() {
            var open = blokkenMetWijzigingen().length;
            letOp.textContent = open ? 'Met je wijzigingen die nog niet zijn opgeslagen. Alleen bekijken: bewerken doe je op Desktop.' : 'Alleen bekijken: bewerken doe je op Desktop.';
            letOp.classList.toggle('is-info', !open);
            frame.onload = function () {
                zetWijzigingenIn(frame);
                // Links in het voorbeeld openen niets
                try { frame.contentDocument.addEventListener('click', function (e) { if (e.target.closest('a')) e.preventDefault(); }, true); } catch (e) {}
                v.classList.add('is-geladen');
            };
            v.classList.remove('is-geladen');
            frame.src = cfg.mobiel + (cfg.mobiel.indexOf('?') === -1 ? '?' : '&') + 't=' + Date.now();
        }
        laad();
        v.querySelector('[data-actie="sluit"]').focus();
    }

    // ══ Live voorbeeld in het instellingenvenster ══

    // Lege omhulsels met dezelfde classes als de ouders van het blok op de pagina, zodat de CSS van
    // de website (bijv. .entry-content .mk-kolommen) ook in het voorbeeld geldt. Geen id's.
    function omhulselVan(blok) {
        var keten = [];
        var el = blok.parentElement;
        while (el && el !== document.body) {
            keten.unshift(el);
            el = el.parentElement;
        }
        var buiten = maak('div', 'mk-lade-voorbeeld__pagina ' + document.body.className.replace(/\bmk-[^\s]+/g, ''));
        var binnen = buiten;
        keten.forEach(function (ouder) {
            var div = document.createElement('div');
            div.className = ouder.className || '';
            binnen.appendChild(div);
            binnen = div;
        });
        return { buiten: buiten, binnen: binnen };
    }

    function maakLadeVoorbeeld(blok) {
        var paneel = maak('div', 'mk-lade-voorbeeld',
            '<div class="mk-lade-voorbeeld__kop"><span>Voorbeeld op de website</span><span class="mk-lade-voorbeeld__status"></span></div>' +
            '<div class="mk-lade-voorbeeld__vak"><div class="mk-lade-voorbeeld__schaal"></div></div>');
        var schaal = paneel.querySelector('.mk-lade-voorbeeld__schaal');
        var o = omhulselVan(blok);
        schaal.appendChild(o.buiten);
        paneel._binnen = o.binnen;
        paneel._breedte = Math.max(blok.getBoundingClientRect().width, 320);
        toonInLadeVoorbeeld(paneel, groepVan(blok).map(function (n) { return n.nodeType === 1 ? n.outerHTML : (n.nodeType === 3 ? n.textContent : ''); }).join(''));
        return paneel;
    }

    function toonInLadeVoorbeeld(paneel, html) {
        var binnen = paneel._binnen;
        binnen.innerHTML = html;
        // Alleen kijken: niets bewerkbaar of aanklikbaar, geen dubbele id's
        binnen.querySelectorAll('[contenteditable]').forEach(function (n) { n.removeAttribute('contenteditable'); });
        binnen.querySelectorAll('[id]').forEach(function (n) { n.removeAttribute('id'); });
        // Geen markeringen van de builder: het voorbeeld is geen echt blok op de pagina
        binnen.querySelectorAll('[data-mk-blok-nr], [data-mk-veld]').forEach(function (n) {
            ['data-mk-blok-nr', 'data-mk-blok-index', 'data-mk-blok-naam', 'data-mk-blok-titel', 'data-mk-blok-vast', 'data-mk-blok-velden', 'data-mk-veld', 'data-mk-soort', 'data-mk-blok'].forEach(function (a) { n.removeAttribute(a); });
        });
        binnen.querySelectorAll('.mk-blok-geselecteerd, .mk-bewerkbaar').forEach(function (n) { n.classList.remove('mk-blok-geselecteerd', 'mk-bewerkbaar', 'is-gewijzigd'); });
        document.dispatchEvent(new CustomEvent('mk:blok-vernieuwd', { detail: { element: binnen.firstElementChild || binnen } }));
        schaalLadeVoorbeeld(paneel);
    }

    function schaalLadeVoorbeeld(paneel) {
        var vak = paneel.querySelector('.mk-lade-voorbeeld__vak');
        var schaal = paneel.querySelector('.mk-lade-voorbeeld__schaal');
        var factor = Math.min(1, vak.clientWidth / paneel._breedte);
        schaal.style.width = paneel._breedte + 'px';
        schaal.style.transform = 'scale(' + factor + ')';
        requestAnimationFrame(function () {
            vak.style.height = Math.min(Math.ceil(schaal.scrollHeight * factor), 420) + 'px';
        });
    }

    window.addEventListener('resize', function () { if (lade && lade._voorbeeld) schaalLadeVoorbeeld(lade._voorbeeld); });

    var ladeTimer = null;
    function planLadeVoorbeeld() {
        if (!lade || !lade._prefix || !lade._voorbeeld) return;
        clearTimeout(ladeTimer);
        var status = lade._voorbeeld.querySelector('.mk-lade-voorbeeld__status');
        status.textContent = 'Bijwerken…';
        ladeTimer = setTimeout(function () {
            if (!lade) return;
            if (window.tinyMCE && window.tinyMCE.triggerSave) window.tinyMCE.triggerSave();
            var waarden = window.acf.serialize(window.jQuery(lade.querySelector('.mk-builder-lade__inhoud .acf-block-fields')), lade._prefix);
            var huidigeLade = lade;
            liveVoorbeeld(lade._index, { velden: waarden }).then(function (res) {
                if (!res || lade !== huidigeLade) return;
                toonInLadeVoorbeeld(lade._voorbeeld, res.html);
                status.textContent = 'Bijgewerkt';
                lade._vervangen = true;
            });
        }, 450);
    }

    // ══ Blok toevoegen: in het paneel ══════════════════════
    // Zoeken, tabbladen Blokken en Vaste blokken, en bij elk blok een voorbeeld: het echte blok met
    // zijn voorbeeldinhoud, verkleind, in de opmaak van de website. Een lijn op de pagina toont waar
    // het komt (onder de gekozen sectie, of waar je op + klikte); de plek is in het paneel te wijzigen.

    var invoegen = null;
    function invoegen_open() { return !!(invoegen && invoegen.isConnected); }
    var voorbeeldCache = {};

    function toonInvoegen(plek) {
        if (!structuurMag()) return;
        if (paneelTab === 'structuur') zetTab('instellingen');
        sluitSnel();
        var k = typeof plek === 'number' ? plek : (geselecteerd ? nrVan(geselecteerd) + 1 : aantal);
        var vaste = cfg.vasteBlokken || [];
        var menu = maak('div', 'mk-builder-snel mk-builder-snel--toevoegen mk-ui',
            '<div class="mk-builder-snel__kop"><strong>Blok toevoegen</strong>' +
                '<button type="button" class="mk-builder-ikoon mk-toevoegen__sluit" data-actie="sluiten" data-tip="Sluiten" aria-label="Sluiten">' + icoon('sluit') + '</button></div>' +
            '<div class="mk-toevoegen__boven">' +
                '<label class="mk-toevoegen__plek"><span>Komt</span><select class="mk-snel-select"></select></label>' +
                '<input type="search" class="mk-snel-select mk-toevoegen__zoek" placeholder="Zoek een blok" aria-label="Zoek een blok">' +
                (vaste.length ? '<div class="mk-snel-segment mk-toevoegen__tabs" role="tablist"><button type="button" data-tab="blokken" class="is-actief">Blokken</button><button type="button" data-tab="vast">Vaste blokken</button></div>' : '') +
            '</div>' +
            '<div class="mk-builder-snel__inhoud mk-toevoegen__lijst"></div>');
        menu._soort = 'toevoegen';
        menu._plek = k;
        menu._tab = 'blokken';
        menu.setAttribute('role', 'region');
        menu.setAttribute('aria-label', 'Blok toevoegen');
        snelMenu = menu;
        invoegen = menu;
        zetInPaneel(menu);
        // De knoppen van de gekozen sectie horen hier niet (komen terug als het paneel sluit)
        if (paneelActies) paneelActies.hidden = true;

        // Plek: bovenaan, of onder een van de secties
        var keuze = menu.querySelector('.mk-toevoegen__plek select');
        var opt = function (waarde, tekst) { var o = document.createElement('option'); o.value = String(waarde); o.textContent = tekst; keuze.appendChild(o); };
        opt(0, 'Bovenaan de pagina');
        for (var nr = 0; nr < aantal; nr++) {
            var b = blokMetNr(nr);
            opt(nr + 1, 'Onder ' + (b ? (b.getAttribute('data-mk-blok-titel') || 'Blok') + (samenvatting(b) ? ' · ' + kort(samenvatting(b), 30) : '') : 'losse HTML'));
        }
        keuze.value = String(k);
        keuze.addEventListener('change', function () { menu._plek = parseInt(keuze.value, 10); toonPlekLijn(true); });

        var zoek = menu.querySelector('.mk-toevoegen__zoek');
        zoek.addEventListener('input', function () { tekenKaarten(menu); });
        menu.addEventListener('click', function (e) {
            if (e.target.closest('[data-actie="sluiten"]')) { sluitSnel(); return; }
            var tab = e.target.closest('.mk-toevoegen__tabs [data-tab]');
            if (tab) {
                menu._tab = tab.getAttribute('data-tab');
                menu.querySelectorAll('.mk-toevoegen__tabs [data-tab]').forEach(function (t) { t.classList.toggle('is-actief', t === tab); });
                tekenKaarten(menu);
                return;
            }
            var kaart = e.target.closest('.mk-toevoeg-kaart');
            if (kaart) kiesBlokOmToeTeVoegen(kaart.getAttribute('data-naam'), parseInt(kaart.getAttribute('data-ref') || '0', 10) || 0);
        });
        menu.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); sluitSnel(); } });
        tekenKaarten(menu);
        toonPlekLijn(true);
        zoek.focus();
    }

    function tekenKaarten(menu) {
        var lijst = menu.querySelector('.mk-toevoegen__lijst');
        var q = menu.querySelector('.mk-toevoegen__zoek').value.trim().toLowerCase();
        var items = menu._tab === 'vast'
            ? (cfg.vasteBlokken || []).map(function (v) { return { naam: 'core/block', ref: v.ref, titel: v.titel, tekst: v.aantal === 1 ? 'Vast blok · staat op 1 pagina' : 'Vast blok · staat op ' + v.aantal + " pagina's" }; })
            : (cfg.blokken || []).map(function (b) { return { naam: b.naam, ref: 0, titel: b.titel, tekst: b.beschrijving, al: staatAlOpPagina(b) }; });
        if (q) items = items.filter(function (it) { return (it.titel + ' ' + it.tekst).toLowerCase().indexOf(q) !== -1; });
        lijst.innerHTML = '';
        if (!items.length) { lijst.appendChild(maak('p', 'mk-berichten__uitleg', q ? 'Geen blok gevonden met "' + esc(q) + '".' : 'Er zijn geen blokken om toe te voegen.')); return; }
        if (menu._tab === 'vast') lijst.appendChild(maak('p', 'mk-berichten__uitleg', 'Overal hetzelfde: pas je er een aan, dan verandert het op elke pagina waar het staat.'));
        var zicht = window.IntersectionObserver ? new IntersectionObserver(function (gezien) {
            gezien.forEach(function (g) { if (g.isIntersecting) { zicht.unobserve(g.target); toonVoorbeeld(g.target); } });
        }, { root: paneelVak, rootMargin: '200px' }) : null;
        haalVoorbeelden(items.map(function (it) { return voorbeeldSleutel(it.naam, it.ref); }));
        items.forEach(function (it) {
            var kaart = maak('button', 'mk-toevoeg-kaart' + (it.naam === 'core/block' ? ' mk-toevoeg-kaart--vast' : ''),
                '<span class="mk-toevoeg-kaart__beeld"><span class="mk-toevoeg-kaart__laden" aria-hidden="true"></span></span>' +
                '<span class="mk-toevoeg-kaart__tekst"><strong></strong><small></small></span>');
            kaart.type = 'button';
            kaart.setAttribute('data-naam', it.naam);
            if (it.ref) kaart.setAttribute('data-ref', String(it.ref));
            kaart.querySelector('strong').textContent = it.titel;
            kaart.querySelector('small').textContent = it.tekst || '';
            if (it.al) kaart.querySelector('.mk-toevoeg-kaart__tekst').appendChild(maak('span', 'mk-toevoeg-kaart__al', 'Staat al op de pagina'));
            lijst.appendChild(kaart);
            if (zicht) zicht.observe(kaart); else toonVoorbeeld(kaart);
        });
    }
    function esc(t) { var d = document.createElement('div'); d.textContent = t; return d.innerHTML; }

    // Voorbeelden van blokken: alle nog onbekende in één keer opgehaald, daarna onthouden in dit
    // tabblad. sleutel: "naam" of "core/block|ref".
    function voorbeeldSleutel(naam, ref) { return naam === 'core/block' ? naam + '|' + (ref || 0) : naam; }
    function voorbeeldOpslag(sleutel) { return 'mkBuilderVb:' + (cfg.versie || '') + ':' + sleutel; }
    function haalVoorbeelden(sleutels) {
        var nodig = sleutels.filter(function (k) {
            if (voorbeeldCache[k]) return false;
            try { var b = JSON.parse(sessionStorage.getItem(voorbeeldOpslag(k)) || 'null'); if (b) { voorbeeldCache[k] = Promise.resolve(b); return false; } } catch (e) {}
            return true;
        });
        if (!nodig.length) return;
        var url = cfg.blokvoorbeeld + (cfg.blokvoorbeeld.indexOf('?') === -1 ? '?' : '&') + 'post_id=' + encodeURIComponent(cfg.postId) +
            nodig.map(function (k) { return '&blokken[]=' + encodeURIComponent(k); }).join('');
        var alles = serverFetch(url)
            .then(function (r) { if (!r.ok) throw new Error('voorbeeld'); return r.json(); });
        nodig.forEach(function (k) {
            voorbeeldCache[k] = alles.then(function (d) {
                var v = d && d.blokken && d.blokken[k];
                if (!v) throw new Error('geen voorbeeld');
                try { sessionStorage.setItem(voorbeeldOpslag(k), JSON.stringify(v)); } catch (e) {}
                return v;
            });
            voorbeeldCache[k].catch(function () { delete voorbeeldCache[k]; });
        });
    }
    function haalVoorbeeld(naam, ref) {
        var k = voorbeeldSleutel(naam, ref);
        haalVoorbeelden([k]);
        return voorbeeldCache[k];
    }

    // De opmaak van de website (zonder die van de builder) voor in het voorbeeld
    function siteOpmaak() {
        return Array.prototype.filter.call(document.querySelectorAll('link[rel="stylesheet"], style'), function (el) {
            if (el.closest('.mk-ui, body > .mk-builder-lade')) return false;
            var bron = (el.getAttribute('href') || '') + ' ' + (el.id || '');
            return !/builder\.css|mk-admin|admin-bar|mk-builder/.test(bron);
        }).map(function (el) { return el.outerHTML; }).join('');
    }

    function toonVoorbeeld(kaart) {
        var beeld = kaart.querySelector('.mk-toevoeg-kaart__beeld');
        haalVoorbeeld(kaart.getAttribute('data-naam'), parseInt(kaart.getAttribute('data-ref') || '0', 10)).then(function (d) {
            if (!kaart.isConnected) return;
            // Niets te tonen (bijv. een blok dat pas op de pagina zijn inhoud ophaalt): alleen titel en uitleg
            if ((d.html || '').replace(/<[^>]*>/g, '').trim().length < 3 && !/<img|<svg|<iframe/i.test(d.html || '')) { beeld.classList.add('is-geen'); return; }
            var BREED = 1280;
            var extra = (d.css || []).map(function (c) { return c.href ? '<link rel="stylesheet" href="' + esc(c.href) + '">' : '<style>' + c.inline + '</style>'; }).join('');
            var klassen = document.body.className.replace(/\b(mk-bewerken|admin-bar|mk-builder-[\w-]+)\b/g, '');
            var frame = document.createElement('iframe');
            frame.className = 'mk-toevoeg-kaart__frame';
            frame.setAttribute('aria-hidden', 'true');
            frame.setAttribute('tabindex', '-1');
            frame.setAttribute('sandbox', 'allow-same-origin');
            frame.style.width = BREED + 'px';
            frame.srcdoc = '<!doctype html><html><head><meta charset="utf-8"><base href="' + esc(location.origin + '/') + '">' + siteOpmaak() + extra +
                '<style>html,body{margin:0!important;background:#fff;overflow:hidden}body *{pointer-events:none!important}</style></head>' +
                '<body class="' + esc(klassen) + '">' + (d.html || '') + '</body></html>';
            frame.addEventListener('load', function () {
                var schaal = beeld.clientWidth / BREED;
                var hoog = 400;
                try {
                    hoog = Math.max(60, frame.contentDocument.documentElement.scrollHeight);
                    // Toch niets zichtbaars (bijv. alles verborgen tot een script het opbouwt): geen leeg vak
                    if (frame.contentDocument.body.getBoundingClientRect().height < 8) { beeld.classList.add('is-geen'); frame.remove(); return; }
                } catch (e) {}
                frame.style.height = hoog + 'px';
                frame.style.transform = 'scale(' + schaal + ')';
                beeld.style.height = Math.round(Math.min(hoog * schaal, 170)) + 'px';
                beeld.classList.add('is-geladen');
            });
            beeld.appendChild(frame);
        }).catch(function () { beeld.classList.add('is-geen'); });
    }

    // De lijn op de pagina waar het nieuwe blok komt; inBeeld: de pagina erheen scrollen
    function toonPlekLijn(inBeeld) {
        if (!invoegen_open()) return;
        var k = invoegen._plek;
        var doel = k < aantal ? blokMetNr(k) : null;
        var y = null;
        if (doel) y = doel.getBoundingClientRect().top;
        else { var laatste = blokMetNr(aantal - 1); if (laatste) y = laatste.getBoundingClientRect().bottom; }
        if (y === null) { lijn.hidden = true; return; }
        lijn.hidden = false;
        lijn.classList.remove('is-zelfde');
        lijn.classList.add('is-plek');
        lijn.style.transform = 'translateY(' + (y - 2) + 'px)';
        if (inBeeld && (y < bovenrand() + 60 || y > window.innerHeight - 80)) window.scrollBy({ top: y - window.innerHeight / 2, behavior: 'smooth' });
    }
    window.addEventListener('scroll', function () { if (invoegen_open()) toonPlekLijn(false); }, { passive: true });

    function sluitInvoegen() {
        if (invoegen_open()) sluitSnel();
    }
    function stopInvoegen() {
        invoegen = null;
        if (lijn) { lijn.hidden = true; lijn.classList.remove('is-plek'); }
    }

    // Blokken die meestal maar één keer op een pagina horen (bijv. Kruimelpad, Openingstijden)
    function staatAlOpPagina(b) {
        return !!(b && b.eenmalig && document.querySelector('[data-mk-blok-naam="' + b.naam + '"]'));
    }

    function kiesBlokOmToeTeVoegen(naam, ref) {
        if (!invoegen_open()) return;
        var k = invoegen._plek;
        var b = (cfg.blokken || []).filter(function (x) { return x.naam === naam; })[0];
        var voegToe = function () {
            sluitSnel();
            voerStructuurUit({ actie: 'toevoegen', nr: k, naam: naam, ref: ref || 0 }, { melding: 'Blok toevoegen…' });
        };
        if (naam === 'core/block' || !staatAlOpPagina(b)) return voegToe();
        vraag({
            titel: b.titel + ' staat al op deze pagina',
            tekst: 'Dit blok hoort meestal maar één keer op een pagina. Weet je zeker dat je er nog een wilt toevoegen?',
            ja: 'Toch toevoegen',
            nee: 'Ander blok kiezen'
        }).then(function (ja) { if (ja) voegToe(); });
    }

    // ══ Opslaan en annuleren ════════════════════════════════

    // Geeft een Promise: true als alles is opgeslagen (of er niets te bewaren was), anders false
    function opslaan() {
        if (paginaWijzigingen().length === 0 && aantalSnel() === 0) return Promise.resolve(true);
        if (bezig || geblokkeerd) return Promise.resolve(false);

        var lijst = paginaWijzigingen();
        var wijzigingen = lijst.map(function (el) {
            return {
                blok:   parseInt(el.getAttribute('data-mk-blok'), 10),
                veld:   el.getAttribute('data-mk-veld'),
                soort:  soortVan(el),
                waarde: waardeVan(el)
            };
        }).concat(snelLijst());

        bezig = true;
        knopOpslaan.disabled = true;
        zetStatus('Bezig met opslaan…', 'bezig');
        var knopKlaar = knopBezig(knopOpslaan);

        return verstuur(cfg.rest, { post_id: cfg.postId, hash: cfg.hash, wijzigingen: wijzigingen })
            .then(function (data) {
                knopKlaar(true);
                cfg.hash = data.hash;
                lijst.forEach(function (el) {
                    origineel.set(el, toestand(el));
                    gewijzigd.delete(el);
                    el.classList.remove('is-gewijzigd');
                });
                // Snelle keuzes zijn opgeslagen: wat op de pagina staat, is nu de echte versie
                wisOpgeslagen(false);
                bezig = false;
                // Wat lokaal kon terug, is nu één opgeslagen stap op de server
                lokaal = [];
                if (data.ongedaan !== undefined) { serverStappen = data.ongedaan; serverOpnieuw = 0; }
                werkOngedaanBij();
                werkStatusBij();
                zetStatus('Opgeslagen', 'ok');
                return true;
            })
            .catch(function (err) {
                knopKlaar(false);
                bezig = false;
                werkStatusBij();
                zetStatus(err.message, 'fout');
                return false;
            });
    }

    // ══ Vaste blokken ══
    // Wijzigingen in een vast blok worden apart opgeslagen, in het vaste blok zelf (een eigen
    // bericht): dan verandert het op elke pagina waar het staat.

    function vastSectie(ref) { return document.querySelector('[data-mk-vast="' + ref + '"]'); }
    function vastAantal(ref) { var s = vastSectie(ref); return s ? parseInt(s.getAttribute('data-mk-vast-aantal') || '1', 10) : 1; }

    function werkVastKnopBij() {
        var knop = balk && balk.querySelector('[data-actie="opslaan-vast"]');
        if (!knop) return;
        var lijst = vastWijzigingen();
        var n = lijst.length + aantalSnel(true);
        knop.hidden = !n || geblokkeerd;
        knop.disabled = bezig;
        knop.querySelector('.mk-builder-teller').textContent = String(n);
        var refs = Object.keys(vastPerRef());
        var paginas = refs.reduce(function (t, r) { return Math.max(t, vastAantal(r)); }, 1);
        knop.setAttribute('data-tip', refs.length === 1 ? 'Geldt voor alle ' + paginas + " pagina's met dit vaste blok" : 'Geldt voor elke pagina met deze vaste blokken');
    }

    // Openstaande wijzigingen per vast blok: teksten/foto's (els) en snelle keuzes (wijzigingen)
    function vastPerRef() {
        var perRef = {};
        var bij = function (ref) { return (perRef[ref] = perRef[ref] || { els: [], snel: [] }); };
        vastWijzigingen().forEach(function (el) { bij(el.getAttribute('data-mk-post')).els.push(el); });
        snel.forEach(function (m, index) {
            if (!snelVast(index)) return;
            var b = blokMetIndex(index);
            var binnen = parseInt(b.getAttribute('data-mk-vast-binnen-index'), 10);
            Object.keys(m).forEach(function (naam) {
                bij(b.getAttribute('data-mk-vast')).snel.push({ blok: binnen, veld: naam, soort: 'instelling', waarde: m[naam] });
            });
        });
        return perRef;
    }

    function opslaanVast() {
        var perRef = vastPerRef();
        if (!Object.keys(perRef).length) return Promise.resolve(true);
        if (bezig || geblokkeerd) return Promise.resolve(false);
        var knop = balk.querySelector('[data-actie="opslaan-vast"]');
        bezig = true;
        werkStatusBij();
        zetStatus('Vast blok opslaan…', 'bezig');
        var klaar = knopBezig(knop);
        return Object.keys(perRef).reduce(function (keten, ref) {
            return keten.then(function () {
                var els = perRef[ref].els;
                return verstuur(cfg.rest, {
                    post_id: parseInt(ref, 10),
                    hash: vastHash(ref),
                    wijzigingen: els.map(function (el) { return { blok: parseInt(el.getAttribute('data-mk-blok'), 10), veld: el.getAttribute('data-mk-veld'), soort: soortVan(el), waarde: waardeVan(el) }; }).concat(perRef[ref].snel)
                }).then(function (data) {
                    zetVastHash(ref, data.hash);
                    els.forEach(function (el) { origineel.set(el, toestand(el)); gewijzigd.delete(el); el.classList.remove('is-gewijzigd'); });
                });
            });
        }, Promise.resolve()).then(function () {
            klaar(true);
            wisOpgeslagen(true);
            bezig = false;
            werkStatusBij();
            var refs = Object.keys(perRef);
            zetStatus(refs.length === 1 ? 'Vast blok opgeslagen: aangepast op alle ' + vastAantal(refs[0]) + " pagina's." : 'Vaste blokken opgeslagen.', 'ok');
            return true;
        }).catch(function (err) {
            klaar(false);
            bezig = false;
            werkStatusBij();
            zetStatus(err.message, 'fout');
            return false;
        });
    }

    // Eerste keer typen in een vast blok: zeggen dat het overal verandert
    var vastGewaarschuwd = {};
    document.addEventListener('focusin', function (e) {
        var el = e.target.closest && e.target.closest('[data-mk-post][data-mk-veld]');
        if (!el) return;
        var ref = el.getAttribute('data-mk-post');
        if (vastGewaarschuwd[ref]) return;
        vastGewaarschuwd[ref] = true;
        var n = vastAantal(ref);
        zetStatus('Dit is een vast blok: wat je hier aanpast, verandert op ' + (n === 1 ? '1 pagina' : 'alle ' + n + " pagina's") + '. Je slaat het apart op.', 'uitleg');
    });

    // Een blok van de pagina een vast blok maken
    function vastMaken() {
        var blok = geselecteerd;
        if (!blok || bezig || geblokkeerd || !cfg.vast) return;
        var titel = (blok.getAttribute('data-mk-blok-titel') || 'Blok');
        vraag({
            titel: 'Vast blok maken',
            tekst: 'Een vast blok is overal hetzelfde: zet je het op meer pagina’s en pas je het aan, dan verandert het op elke pagina. Geef het een naam, zodat je het terugvindt bij Blok toevoegen.',
            invoer: { label: 'Naam van het vaste blok', waarde: titel },
            ja: 'Vast blok maken'
        }).then(function (naam) {
            if (!naam || !String(naam).trim()) return;
            opslaan().then(function (ok) {
                if (!ok) return;
                bezig = true;
                zetStatus('Vast blok maken…', 'bezig');
                var sectieKlaar = sectieBezig(blok);
                verstuur(cfg.vast, { post_id: cfg.postId, hash: cfg.hash, nr: nrVan(blok), naam: blok.getAttribute('data-mk-blok-naam'), titel: String(naam).trim() }).then(function (data) {
                    sectieKlaar();
                    bewaarVoorHerladen(data.nr, true, 'Vast blok "' + String(naam).trim() + '" gemaakt. Je vindt het bij Blok toevoegen.');
                    window.location.reload();
                }).catch(function (err) {
                    sectieKlaar();
                    bezig = false;
                    werkStatusBij();
                    zetStatus(err.message, 'fout');
                });
            });
        });
    }

    // POST naar een builder-endpoint; geeft de JSON, of gooit een Error met de melding van de server
    // ══ Verbinding met de server: één plek voor alle verzoeken ══
    // - Beveiligingscode verlopen (bijv. de pagina staat lang open): stil een nieuwe ophalen en het
    //   verzoek opnieuw doen.
    // - Uitgelogd: het inlogvenster van WordPress; daarna gaat het verzoek gewoon door. Je
    //   wijzigingen blijven al die tijd staan.
    // - Geen verbinding of een fout van de server: een melding in gewone taal.
    var sessieHerstel = null;

    function nieuweNonce() {
        if (!cfg.nonceUrl) return Promise.resolve(false);
        return fetch(cfg.nonceUrl, { credentials: 'same-origin' })
            .then(function (r) { return r.ok ? r.text() : ''; })
            .then(function (t) { t = (t || '').trim(); if (/^[a-f0-9]{8,12}$/.test(t)) { cfg.nonce = t; return true; } return false; })
            .catch(function () { return false; });
    }

    // Het inlogvenster van WordPress tonen en wachten tot het weer dicht is
    function wachtOpInloggen() {
        var wrap = document.getElementById('wp-auth-check-wrap');
        zetStatus('Je bent uitgelogd. Log opnieuw in; je wijzigingen blijven staan.', 'fout');
        if (!wrap || !window.jQuery) {
            return vraag({
                titel: 'Je bent uitgelogd',
                tekst: 'Log in een ander tabblad opnieuw in en klik dan op Verder. Je wijzigingen blijven staan.',
                ja: 'Verder', nee: 'Annuleren'
            });
        }
        return new Promise(function (klaar) {
            window.jQuery(document).trigger('heartbeat-tick', [{ 'wp-auth-check': false }]);
            var kijk = new MutationObserver(function () {
                if (wrap.classList.contains('hidden')) { kijk.disconnect(); klaar(true); }
            });
            kijk.observe(wrap, { attributes: true, attributeFilter: ['class'] });
        });
    }

    // inloggen: meteen het inlogvenster (een nieuwe code alleen was niet genoeg)
    function herstelSessie(inloggen) {
        if (!sessieHerstel) {
            sessieHerstel = (inloggen ? Promise.resolve(false) : nieuweNonce()).then(function (ok) {
                return ok ? true : wachtOpInloggen().then(function (verder) { return verder ? nieuweNonce() : false; });
            }).then(function (ok) {
                sessieHerstel = null;
                if (ok) zetStatus('Weer ingelogd. Je kunt verder.', 'ok');
                return ok;
            });
        }
        return sessieHerstel;
    }

    function isSessieFout(res, data) {
        if (res.status !== 401 && res.status !== 403) return false;
        var code = data && data.code;
        return code === 'rest_cookie_invalid_nonce' || code === 'rest_not_logged_in' || code === 'rest_forbidden' || code === 'invalid_nonce' || !code;
    }

    function geenVerbinding() {
        var e = new Error('Geen verbinding met de website. Controleer je internet; je wijzigingen staan nog klaar, probeer het zo opnieuw.');
        e.verbinding = true;
        return e;
    }

    // fetch met de beveiligingscode; bij een sessiefout eerst een nieuwe code, daarna zo nodig inloggen
    function serverFetch(url, init, poging) {
        init = init || {};
        poging = poging || 0;
        var opties = { method: init.method || 'GET', credentials: 'same-origin', headers: Object.assign({}, init.headers || {}, { 'X-WP-Nonce': cfg.nonce }) };
        if (init.body !== undefined) opties.body = init.body;
        return fetch(url, opties).catch(function () { throw geenVerbinding(); }).then(function (res) {
            if (poging > 1 || (res.status !== 401 && res.status !== 403)) return res;
            return res.clone().json().catch(function () { return {}; }).then(function (data) {
                if (!isSessieFout(res, data)) return res;
                return herstelSessie(poging === 1).then(function (ok) {
                    if (!ok) return res;
                    return serverFetch(url, init, poging + 1);
                });
            });
        });
    }

    // Een melding van de server in gewone taal
    function foutTekst(res, data) {
        var code = data && data.code;
        if (code === 'rest_cookie_invalid_nonce' || code === 'rest_not_logged_in' || res.status === 401) return 'Je bent uitgelogd. Log opnieuw in om dit op te slaan; je wijzigingen staan nog klaar.';
        if (res.status === 403 && (!data || !data.message || /not allowed|niet toegestaan|forbidden/i.test(data.message))) return 'Je mag dit niet aanpassen met dit account.';
        if (data && data.message && !/<|cookie|nonce|rest_/i.test(data.message)) return data.message;
        if (res.status >= 500) return 'De website gaf een fout (' + res.status + '). Je wijzigingen staan nog klaar; probeer het zo opnieuw. Blijft het gebeuren, neem dan contact op met Mediakanjers.';
        return 'Dat is niet gelukt (' + res.status + '). Je wijzigingen staan nog klaar; probeer het opnieuw.';
    }

    function verstuur(url, body) {
        return serverFetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        }).then(function (res) {
            return res.json().catch(function () { return {}; }).then(function (data) {
                if (!res.ok) {
                    var fout = new Error(foutTekst(res, data));
                    fout.data = data.data || {};
                    throw fout;
                }
                return data;
            });
        });
    }

    function annuleren() {
        Array.from(gewijzigd).forEach(function (el) {
            herstel(el, origineel.get(el));
            el.classList.remove('is-gewijzigd');
        });
        gewijzigd.clear();
        annuleerSnel();
        lokaal = [];
        werkOngedaanBij();
        werkStatusBij();
    }

    // ══ Vergrendeling (zoals de blokeditor) ═════════════════

    function vergrendel() {
        if (geblokkeerd) return;
        serverFetch(cfg.vergrendel, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ post_id: cfg.postId })
        })
            .then(function (res) {
                if (res.status !== 423) return;
                return res.json().then(function (data) { blokkeer(data.message); });
            })
            .catch(function () { /* netwerk even weg: volgende keer opnieuw */ });
    }

    function geefVrij() {
        if (geblokkeerd || !navigator.sendBeacon) return;
        var data = new FormData();
        data.append('post_id', cfg.postId);
        data.append('actie', 'vrij');
        navigator.sendBeacon(cfg.vergrendel + (cfg.vergrendel.indexOf('?') === -1 ? '?' : '&') + '_wpnonce=' + encodeURIComponent(cfg.nonce), data);
    }

    // ══ Start ═══════════════════════════════════════════════

    function start() {
        maakBalk();
        document.documentElement.classList.add('mk-builder-aan');

        var smal = window.matchMedia('(max-width: ' + (cfg.minBreedte - 1) + 'px)');
        function controleerBreedte() {
            document.documentElement.classList.toggle('mk-builder-te-smal', smal.matches);
            if (!geblokkeerd) zetBewerkbaar(!smal.matches);
        }

        if (cfg.blokkade) {
            werkStatusBij();
            zetStatus(cfg.blokkade, 'fout');
        } else {
            velden = Array.prototype.slice.call(document.querySelectorAll('[data-mk-veld]')).filter(function (el) {
                return !isAfbeelding(el) || cfg.media; // zonder mediabibliotheek geen afbeeldingen kiezen
            });
            maakWerkbalk();
            maakPaneel();
            maakStructuur();
            koppelVelden();
            koppelBlokken();
            koppelKaarten(document);
            koppelSite();
            koppelHerkenning();
            koppelMeldingen();
            koppelKolommen();
            werkOngedaanBij();
            werkStatusBij();
            zetStatus(velden.length ? 'Live bewerken (betaversie). Klik op een sectie, kolom of onderdeel: rechts staan de instellingen. Klik op een tekst om hem meteen te typen.' : 'Klik op een blok om het te verplaatsen of in de editor te openen.', 'uitleg');
            herstelNaHerladen();
            setTimeout(toonIntro, 900);

            document.addEventListener('keydown', function (e) {
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                    e.preventDefault();
                    if (lade) bewaarLade();
                    else opslaan();
                }
                var typen = !!doelVan(e).closest('[data-mk-veld], input, textarea, select, [contenteditable="true"], .mk-builder-dialoog, .mk-sneltoetsen');
                var iets = lade || invoegen_open() || apparaatVenster || document.querySelector('.mk-builder-dialoog, .mk-builder-menupaneel');
                // ?: overzicht van de sneltoetsen
                if (e.key === '?' && !e.ctrlKey && !e.metaKey && !typen && !iets) { e.preventDefault(); toonSneltoetsen(); return; }
                // Delete: het gekozen onderdeel, de gekozen kolom of sectie weg (met de vraag waar dat hoort)
                if ((e.key === 'Delete' || e.key === 'Backspace') && !typen && !iets && keuze && geselecteerd && !bezig) {
                    e.preventDefault();
                    verwijderKeuze();
                    return;
                }
                // Ctrl+D: de gekozen sectie of kolom dupliceren
                if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'd' && !lade && !invoegen_open() && keuze && geselecteerd &&
                    (keuze.niveau === 'sectie' || keuze.niveau === 'kolom') && !doelVan(e).closest('input, textarea, select, .mk-builder-dialoog')) {
                    e.preventDefault();
                    if (keuze.niveau === 'sectie') dupliceerBlok(geselecteerd);
                    else dupliceerKolom(geselecteerd, keuze.lijst, keuze.nr);
                }
                // Ctrl+Y of Ctrl+Shift+Z: opnieuw (buiten een tekstveld)
                if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z')) && !lade && !invoegen_open() &&
                    !doelVan(e).closest('[data-mk-veld], input, textarea, select, [contenteditable="true"], .mk-builder-dialoog')) {
                    e.preventDefault();
                    opnieuw();
                    return;
                }
                // Ctrl+Z buiten een tekstveld (daarin werkt de gewone ongedaan-maken van de browser)
                if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !lade && !invoegen_open() &&
                    !doelVan(e).closest('[data-mk-veld], input, textarea, select, [contenteditable="true"], .mk-builder-dialoog')) {
                    e.preventDefault();
                    ongedaan();
                }
            });
            window.addEventListener('beforeunload', function (e) {
                if (aantalOpen() === 0 && !(lade && lade._gewijzigd)) return;
                e.preventDefault();
                e.returnValue = '';
            });

            setInterval(vergrendel, 60000);
            // Het zware deel op de achtergrond, als de pagina rustig is: klaar voordat je het nodig hebt
            if (cfg.middelen) setTimeout(function () { (window.requestIdleCallback || setTimeout)(function () { laadMiddelen().catch(function () {}); }); }, 600);
            window.addEventListener('pagehide', geefVrij);
        }

        controleerBreedte();
        if (smal.addEventListener) smal.addEventListener('change', controleerBreedte);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
    } else {
        start();
    }
})();
