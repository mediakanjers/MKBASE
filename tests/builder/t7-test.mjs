// Test: alle instellingen van een blok in het zijpaneel (ACF), foto in de slider vervangen
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const SP = process.argv[2];
const S = JSON.parse(readFileSync(`${SP}/t3-state.json`, 'utf8'));
const PAGE = S.page, URL = S.url, EDIT = URL + '?mk_bewerken=1';
import { PHP, CHROME, WP_LOAD } from './omgeving.mjs';
const wp = (...a) => execFileSync(PHP, [`${SP}/t3-wp.php`, ...a.map(String)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 30000 }).trim();
const data = (nr) => JSON.parse(wp('data', PAGE, nr));

const resultaten = [];
const kop = (t) => { resultaten.push(`\n## ${t}`); console.error(`· ## ${t}`); };
const check = (naam, ok, info = '') => { const r = `${ok ? 'OK  ' : 'FOUT'} ${naam}${info !== '' ? '  — ' + info : ''}`; resultaten.push(r); console.error('· ' + r); };

const PORT = 9340;
let chrome, ws, id = 0;
const pending = new Map(), events = [], dialogen = [];
const wacht = (ms) => new Promise((r) => setTimeout(r, ms));
const cdp = (method, params = {}) => new Promise((resolve, reject) => { const i = ++id; pending.set(i, { resolve, reject }); ws.send(JSON.stringify({ id: i, method, params })); });
async function js(expr) { const r = await cdp('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'JS-fout'); return r.result.value; }
async function tot(expr, ms = 20000) { for (let t = 0; t < ms; t += 150) { if (await js(expr).catch(() => false)) return true; await wacht(150); } return false; }
async function laad(url, wachtOp = `!!document.querySelector('.mk-builder-balk')`) { await cdp('Page.navigate', { url }); await wacht(300); await tot(`document.readyState === 'complete' && ${wachtOp}`, 40000); await wacht(500); }
async function naHerladen(actie) { await js(`window.__oud = true`); await actie(); await tot(`!window.__oud && document.readyState === 'complete' && !!document.querySelector('.mk-builder-balk')`, 40000); await wacht(600); }
async function klik(sel, midden = false) {
    const p = await js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.scrollIntoView({block:'center'}); const r = el.getBoundingClientRect(); return ${midden ? '{ x: r.left + r.width / 2, y: r.top + r.height / 2 }' : '{ x: r.left + Math.min(r.width / 2, 20), y: r.top + Math.min(r.height / 2, 12) }'}; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 });
    await wacht(250);
}
async function screenshot(naam) { const r = await cdp('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${SP}/${naam}.png`, Buffer.from(r.data, 'base64')); }
const blokNr = (naam, n = 0) => js(`[...document.querySelectorAll('[data-mk-blok-naam="${naam}"]')][${n}]?.dataset.mkBlokNr`);

async function startChrome() {
    chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${SP}/chrome-t7`, '--ignore-certificate-errors', '--window-size=1400,1000', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
    let d; for (let i = 0; i < 50; i++) { await wacht(200); try { d = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); break; } catch {} }
    ws = new WebSocket(d.find((x) => x.type === 'page').webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    ws.onmessage = (m) => {
        const x = JSON.parse(m.data);
        if (x.id && pending.has(x.id)) { const p = pending.get(x.id); pending.delete(x.id); x.error ? p.reject(new Error(x.error.message)) : p.resolve(x.result); return; }
        if (!x.method) return;
        events.push(x);
        if (x.method === 'Page.javascriptDialogOpening') {
            dialogen.push(x.params.type);
            ws.send(JSON.stringify({ id: ++id, method: 'Page.handleJavaScriptDialog', params: { accept: x.params.type === 'beforeunload' } }));
        }
        if (x.method === 'Runtime.exceptionThrown') console.error('· JS-FOUT ' + x.params.exceptionDetails.exception?.description?.split('\n')[0]);
    };
    await cdp('Page.enable'); await cdp('Runtime.enable');
    const c = S.cookies.admin;
    await cdp('Network.setCookie', { name: c.logged_in[0], value: c.logged_in[1], domain: 'mkbase.test', path: '/', secure: true, httpOnly: true });
    await cdp('Network.setCookie', { name: c.auth[0], value: c.auth[1], domain: 'mkbase.test', path: '/wp-admin', secure: true, httpOnly: true });
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
}

try {
    wp('inhoud', PAGE, 'zonderhtml', 'slider');
    wp('lock', PAGE);
    await startChrome();
    await laad(EDIT);
    check('Geen JavaScript-fouten bij laden (ook met de ACF-scripts)', !events.some((e) => e.method === 'Runtime.exceptionThrown'));
    check('ACF niet bij het opstarten (licht), wel kort daarna op de achtergrond', (await js(`!window.acf`)) && await tot(`!!(window.acf && acf.serialize && window.jQuery && window.wp && wp.media)`, 20000));
    const nrA = await js(`[...document.querySelectorAll('[data-mk-veld="kolommen_0_titel_tekst"]')].find(e => e.textContent.trim() === 'Blok A').closest('[data-mk-blok-nr]').dataset.mkBlokNr`);
    const voor = data(nrA);

    // ═══ Kolommen: zijpaneel ═══
    kop('Kolommen in het zijpaneel');
    await klik(`[data-mk-blok-nr="${nrA}"]`);
    check('Knop "Alle instellingen" bij een ACF-blok', await js(`!document.querySelector('[data-actie=instellingen]').hidden`));
    await klik('[data-actie=instellingen]');
    const geladen = await tot(`document.querySelectorAll('.mk-builder-lade.is-open .acf-field').length > 10 && !document.querySelector('[data-actie=bewaar]').disabled`);
    let s = await js(`({ titel: document.querySelector('.mk-builder-lade__titel').textContent, velden: document.querySelectorAll('.mk-builder-lade .acf-field').length, rijen: document.querySelectorAll('.mk-builder-lade [data-name="kolommen"] .acf-row:not(.acf-clone)').length, verhouding: document.querySelector('.mk-builder-lade select[name$="[field_mk_kolommen_verhouding]"]')?.value, balkWeg: getComputedStyle(document.querySelector('.mk-builder-balk')).visibility })`);
    check('Paneel open met het formulier van Kolommen (2 kolommen, verhouding 50-50)', geladen && s.titel === 'Kolommen' && s.rijen === 2 && s.verhouding === '50-50' && s.balkWeg === 'hidden', JSON.stringify(s));
    await wacht(400);
    await screenshot('t7-1-paneel');

    // Zijbalk met onderdelen; kolom 1 kiezen
    await tot(`document.querySelectorAll('.mk-onderdelen [data-onderdeel]').length >= 4`);
    s = await js(`[...document.querySelectorAll('.mk-onderdelen [data-onderdeel] .mk-onderdeel__titel')].map(e => e.textContent)`);
    check('Zijbalk: Indeling, Kolom 1, Kolom 2, Opmaak', JSON.stringify(s) === JSON.stringify(['Indeling', 'Kolom 1', 'Kolom 2', 'Opmaak']), JSON.stringify(s));
    await klik('.mk-onderdelen [data-onderdeel="1:0"]', true);
    s = await js(`({ zichtbaar: [...document.querySelectorAll('.mk-builder-lade [data-name="kolommen"] .acf-row:not(.acf-clone)')].filter(r => r.getClientRects().length).length, verhouding: document.querySelector('.mk-builder-lade .acf-field[data-name="verhouding"]').getClientRects().length })`);
    check('Kolom 1 gekozen: alleen die kolom zichtbaar, verhouding niet', s.zichtbaar === 1 && s.verhouding === 0, JSON.stringify(s));

    // Titel van kolom 1 wijzigen in het formulier
    const titelVeld = `.mk-builder-lade [data-name="kolommen"] .acf-row:not(.acf-clone) [data-name="titel_tekst"] input`;
    await klik(titelVeld, true);
    await js(`(() => { const i = document.querySelector(${JSON.stringify(titelVeld)}); i.select(); })()`);
    await cdp('Input.insertText', { text: 'Via het paneel' });
    // Sluiten met wijziging: eerst vragen
    await klik('.mk-builder-lade__sluit', true);
    s = await js(`document.querySelector('.mk-builder-dialoog h2')?.textContent`);
    check('Sluiten met wijziging: eerst de vraag "Wijzigingen weggooien?"', s === 'Wijzigingen weggooien?', s);
    await klik('.mk-builder-dialoog [data-antwoord=nee]', true);
    await wacht(300);
    check('"Verder bewerken": paneel blijft open met de wijziging', await js(`!!document.querySelector('.mk-builder-lade.is-open') && document.querySelector(${JSON.stringify(titelVeld)}).value === 'Via het paneel'`));

    await naHerladen(() => klik('.mk-builder-lade [data-actie=bewaar]', true));
    const meldingNa = await js(`document.querySelector('.mk-builder-balk__status').firstChild?.textContent`); // verdwijnt na 3,5 s
    const na = data(nrA);
    const anders = Object.keys({ ...voor, ...na }).filter((k) => JSON.stringify(voor[k]) !== JSON.stringify(na[k]));
    console.error('· VERSCHIL ' + JSON.stringify(anders.map((k) => [k, voor[k], na[k]])));
    check('Opgeslagen: titel van kolom 1 gewijzigd', na.kolommen_0_titel_tekst === 'Via het paneel', na.kolommen_0_titel_tekst);
    check('Opgeslagen: rest ongewijzigd (aantal kolommen, verhouding, tekst, knop, cijfer)', String(na.kolommen) === String(voor.kolommen) && na.verhouding === voor.verhouding && na.kolommen_0_tekst.replace(/<\/?p>/g, '') === voor.kolommen_0_tekst.replace(/<\/?p>/g, '') && JSON.stringify(na.kolommen_0_knop) === JSON.stringify(voor.kolommen_0_knop) && na.kolommen_1_cijfer_waarde === voor.kolommen_1_cijfer_waarde, JSON.stringify({ kolommen: na.kolommen, verhouding: na.verhouding, cijfer: na.kolommen_1_cijfer_waarde }));
    check('Opgeslagen in het formaat van ACF (naam + _naam)', na._kolommen_0_titel_tekst === 'field_mk_kolom_titel_tekst' && !Object.keys(na).some((k) => k.startsWith('field_')), Object.keys(na).filter((k) => k.startsWith('field_')).join(','));
    console.error('· NA HERLADEN sessionStorage ' + await js(`JSON.stringify(Object.keys(sessionStorage))`));
    s = await js(`({ melding: ${JSON.stringify(meldingNa)}, titel: [...document.querySelectorAll('[data-mk-veld="kolommen_0_titel_tekst"]')].some(e => e.textContent.trim() === 'Via het paneel'), sel: document.querySelector('.mk-blok-geselecteerd')?.dataset.mkBlokNr })`);
    check('Na herladen: melding, nieuwe titel op de pagina, blok geselecteerd', s.melding === 'Instellingen opgeslagen.' && s.titel && s.sel === String(nrA), JSON.stringify(s));

    // Validatie: verplicht veld leeg → fout bij het veld, niets opgeslagen
    await klik(`[data-mk-blok-nr="${nrA}"]`);
    await klik('[data-actie=instellingen]', true);
    await tot(`document.querySelectorAll('.mk-builder-lade.is-open .acf-field').length > 10 && !document.querySelector('[data-actie=bewaar]').disabled`);
    await tot(`document.querySelectorAll('.mk-onderdelen [data-onderdeel]').length >= 4`);
    await klik('.mk-onderdelen [data-onderdeel="1:0"]', true);
    await js(`(() => { const i = document.querySelector(${JSON.stringify(titelVeld)}); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    const hashVoor = wp('hash', PAGE);
    await klik('.mk-builder-lade [data-actie=bewaar]', true);
    await tot(`document.querySelector('.mk-builder-lade__melding').classList.contains('is-fout')`);
    await wacht(400);
    s = await js(`({ melding: document.querySelector('.mk-builder-lade__melding').textContent, fout: !!document.querySelector(${JSON.stringify(titelVeld)}).closest('.acf-field.acf-error'), tekst: document.querySelector(${JSON.stringify(titelVeld)}).closest('.acf-field').querySelector('.acf-notice.-error')?.textContent.trim() })`);
    check('Verplicht veld leeg: fout bij het veld zelf, niets opgeslagen', s.fout && !!s.tekst && wp('hash', PAGE) === hashVoor, JSON.stringify(s));
    await screenshot('t7-1b-validatie');
    await klik('.mk-builder-lade__sluit', true);
    await klik('.mk-builder-dialoog [data-antwoord=ja]', true);
    await wacht(400);
    check('Weggooien: paneel dicht', await js(`!document.querySelector('.mk-builder-lade')`));

    // ═══ Fotoslider: foto direct vervangen ═══
    kop('Fotoslider');
    const nrS = await blokNr('mk/image-slider');
    const fotoSel = `[data-mk-blok-nr="${nrS}"] [data-mk-veld="slides_1_afbeelding"]`;
    check('Foto\'s in de slider zijn gekoppeld', await js(`document.querySelectorAll('[data-mk-blok-nr="${nrS}"] [data-mk-veld^="slides_"].mk-bewerkbaar').length === 2`));
    await js(`document.querySelector(${JSON.stringify(fotoSel)}).scrollIntoView({block:'center'})`);
    await wacht(400);
    const fp = await js(`(() => { const r = document.querySelector(${JSON.stringify(fotoSel)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    // Klik in een hoek van de foto (in het midden verschijnt de knop Foto wijzigen)
    const fh = await js(`(() => { const r = document.querySelector(${JSON.stringify(fotoSel)}).getBoundingClientRect(); return { x: r.left + 14, y: r.top + 14 }; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x: fh.x, y: fh.y, button: 'left', clickCount: 1 });
    await wacht(500);
    { const geenMedia = await js(`![...document.querySelectorAll('.media-modal')].some(m => m.getClientRects().length > 0)`);
      await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: fp.x, y: fp.y }); await wacht(300);
      const kp = await js(`(() => { const k = document.querySelector('.mk-builder-fotoknop'); if (k.hidden) return null; const r = k.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      check('Klik op de foto zelf opent niets; knop Foto wijzigen verschijnt', geenMedia && !!kp);
      if (kp) for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x: kp.x, y: kp.y, button: 'left', clickCount: 1 }); }
    const open = await tot(`[...document.querySelectorAll('.media-modal')].some(m => m.getClientRects().length > 0) && document.querySelectorAll('.media-modal li.attachment').length > 0`);
    check('Foto wijzigen in de slider: mediabibliotheek, geen lightbox', open && !(await js(`!!document.querySelector('.tobii--is-open')`)));
    const kies = await js(`[...document.querySelectorAll('.media-modal li.attachment')].map(l => l.dataset.id).find(i => i !== '166' && i !== '113')`);
    await klik(`.media-modal li.attachment[data-id="${kies}"]`, true);
    await tot(`[...document.querySelectorAll('.media-modal .media-button-select')].some(b => b.getClientRects().length > 0 && !b.disabled)`);
    await js(`[...document.querySelectorAll('.media-modal .media-button-select')].find(b => b.getClientRects().length > 0).click()`);
    await wacht(300);
    await klik('[data-actie=opslaan]', true);
    await tot(`document.querySelector('.mk-builder-balk__status').firstChild?.textContent === 'Opgeslagen'`);
    let ds = data(nrS);
    check('Foto 2 van de slider vervangen, foto 1 en instellingen blijven', String(ds.slides_1_afbeelding) === kies && String(ds.slides_0_afbeelding) === '113' && ds.items_desktop === '2', JSON.stringify({ s0: ds.slides_0_afbeelding, s1: ds.slides_1_afbeelding }));

    // Slider-instellingen in het paneel
    await klik(`[data-mk-blok-nr="${nrS}"]`, true);
    await klik('[data-actie=instellingen]');
    await tot(`document.querySelectorAll('.mk-builder-lade.is-open .acf-field').length > 3 && !document.querySelector('[data-actie=bewaar]').disabled`);
    s = await js(`({ fotos: document.querySelectorAll('.mk-builder-lade [data-name="slides"] .acf-row:not(.acf-clone)').length, items: document.querySelector('.mk-builder-lade select[name$="[field_mk_slider_items_desktop]"]')?.value })`);
    check('Paneel van de slider: 2 foto\'s, 2 naast elkaar', s.fotos === 2 && s.items === '2', JSON.stringify(s));
    await screenshot('t7-2-slider-paneel');
    await js(`(() => { const sel = document.querySelector('.mk-builder-lade select[name$="[field_mk_slider_items_desktop]"]'); sel.value = '3'; sel.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await naHerladen(() => klik('.mk-builder-lade [data-actie=bewaar]', true));
    ds = data(nrS);
    check('Slider: 3 naast elkaar opgeslagen, foto\'s behouden', ds.items_desktop === '3' && String(ds.slides_1_afbeelding) === kies && String(ds.slides) === '2', JSON.stringify({ items: ds.items_desktop, slides: ds.slides }));

    // ═══ Openingstijden ═══
    kop('Openingstijden');
    const nrO = await blokNr('mk/openingstijden');
    await klik(`[data-mk-blok-nr="${nrO}"]`, true);
    await klik('[data-actie=instellingen]');
    const oLaden = await tot(`document.querySelectorAll('.mk-builder-lade.is-open .acf-field').length > 2`);
    s = await js(`({ titel: document.querySelector('.mk-builder-lade__titel').textContent, velden: [...document.querySelectorAll('.mk-builder-lade .acf-field[data-name]')].map(f => f.dataset.name).slice(0, 8) })`);
    check('Paneel van Openingstijden met zijn velden', oLaden && s.titel === 'Openingstijden' && s.velden.includes('weergave'), JSON.stringify(s));
    await screenshot('t7-3-openingstijden');
    await klik('.mk-builder-lade__sluit', true);
    await wacht(400);
    check('Zonder wijziging: sluiten zonder vraag', await js(`!document.querySelector('.mk-builder-lade') && !document.querySelector('.mk-builder-dialoog')`));

    // ═══ Editor ═══
    kop('Editor');
    await laad(`https://mkbase.test/wp-admin/post.php?post=${PAGE}&action=edit`, `!!(window.wp && wp.data && wp.data.select('core/block-editor').getBlocks().length)`);
    await wacht(2500);
    const ed = await js(`(() => { const bl = wp.data.select('core/block-editor').getBlocks(); return { namen: bl.map(b => b.name), ongeldig: bl.filter(b => b.isValid === false).length, titel: bl[${nrA}].attributes.data.kolommen_0_titel_tekst }; })()`);
    check('Editor: geen ongeldige blokken, wijziging uit het paneel zichtbaar', ed.ongeldig === 0 && ed.titel === 'Via het paneel', JSON.stringify(ed));

    check('Geen standaardvensters van de browser', dialogen.filter((t) => t !== 'beforeunload').length === 0, dialogen.join(','));
    const fouten = events.filter((e) => e.method === 'Runtime.exceptionThrown');
    check('Geen JavaScript-fouten', fouten.length === 0, fouten.length);
} catch (e) {
    resultaten.push('AFGEBROKEN: ' + e.stack);
} finally {
    const ok = resultaten.filter((r) => r.startsWith('OK')).length, f = resultaten.filter((r) => r.startsWith('FOUT')).length;
    console.log(resultaten.join('\n') + `\n\nTotaal: ${ok} OK, ${f} FOUT`);
    try { await cdp('Runtime.evaluate', { expression: 'window.onbeforeunload = null' }); } catch {}
    try { ws?.close(); } catch {}
    chrome?.kill();
}
