// Blok B stap 8-10: blok toevoegen in het paneel (zoeken, voorbeelden, plek met een lijn),
// dupliceren van een sectie en een kolom (ook Ctrl+D), en opnieuw (Ctrl+Y) na ongedaan maken
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
const SP = process.argv[2];
const S = JSON.parse(readFileSync(`${SP}/t3-state.json`, 'utf8'));
const EDIT = S.url + '?mk_bewerken=1', PORT = 9371;
import { PHP, CHROME } from './omgeving.mjs';
const php = (...a) => execFileSync(PHP, a, { encoding: 'utf8' }).trim();
php(`${SP}/t3-wp.php`, 'inhoud', String(S.page), 'zonderhtml');
php(`${SP}/t3-wp.php`, 'lock', String(S.page));
const data = (nr) => JSON.parse(php(`${SP}/t3-wp.php`, 'data', String(S.page), String(nr)));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${SP}/chrome-t33`, '--ignore-certificate-errors', '--window-size=1440,1000', 'about:blank'], { stdio: 'ignore' });
const wacht = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pending = new Map(); const fouten = []; let okN = 0, foutN = 0;
const cdp = (m, p = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const js = async (e) => { const r = await cdp('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) console.log('  JS-fout in test:', r.exceptionDetails.exception?.description?.split('\n')[0]); return r.result?.value; };
async function tot(e, ms = 45000) { for (let t = 0; t < ms; t += 100) { if (await js(e)) return true; await wacht(100); } return false; }
async function beweeg(x, y) { await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); }
async function klikXY(x, y) { await beweeg(x, y); for (const t of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type: t, x, y, button: 'left', clickCount: 1 }); await wacht(400); }
async function pos(sel, dx = 0.5, dy = 0.5) { return js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el || el.hidden) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width * ${dx}, y: r.top + r.height * ${dy}, top: r.top, left: r.left, right: r.right, bottom: r.bottom, w: r.width, h: r.height }; })()`); }
async function klik(sel, dx, dy) { await js(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({ block: 'center' })`); await wacht(200); const p = await pos(sel, dx, dy); await klikXY(p.x, p.y); }
async function shot(naam) { const r = await cdp('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${SP}/${naam}.png`, Buffer.from(r.data, 'base64')); }
const check = (n, v, info = '') => { v ? okN++ : foutN++; console.log((v ? 'OK   ' : 'FOUT ') + n + (info !== '' ? '  — ' + info : '')); };
const A = `[data-mk-blok-nr="1"]`, B = `[data-mk-blok-nr="3"]`;
const pad = () => js(`[...document.querySelectorAll('.mk-builder-pad .mk-builder-pad__stap')].map(s => s.textContent).join(' › ')`);
const soorten = (blok, nr) => js(`[...document.querySelectorAll('${blok} [data-mk-rij-nr="${nr}"] [data-mk-item]')].map(e => e.dataset.mkItem).join(',')`);
// Een onderdeel kiezen en aan het greepje in het handvat slepen; voor het loslaten kan de test nog kijken
async function sleepOnderdeel(sel, naar, { voorLos } = {}) {
    await klik(sel);
    await js(`document.activeElement?.blur()`); await wacht(300);
    await tot(`!document.querySelector('.mk-builder-keuzebalk').hidden`, 20000);
    const g = await pos('.mk-builder-keuzebalk [data-actie=item-slepen]');
    await beweeg(g.x, g.y);
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: g.x, y: g.y, button: 'left', buttons: 1, clickCount: 1 });
    const doel = await naar();
    for (let i = 1; i <= 16; i++) { await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: g.x + (doel.x - g.x) * i / 16, y: g.y + (doel.y - g.y) * i / 16, button: 'left', buttons: 1 }); await wacht(30); }
    await wacht(300);
    const tussen = voorLos ? await voorLos() : null;
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: doel.x, y: doel.y, button: 'left', buttons: 0, clickCount: 1 });
    await wacht(400);
    return tussen;
}


const opnieuwGeladen = async () => { await tot(`!window.__mkOud && document.readyState === 'complete' && !!document.querySelector('.mk-builder-balk')`, 30000); await wacht(300); };
const markeerOud = () => js(`window.__mkOud = 1`);
const titelVan = (nr) => { const d = data(nr); return d.kolommen_0_titel_tekst || d.voorbeeld_titel || ''; };
async function kiesSectieNr(nr) {
    for (let i = 0; i < 3; i++) { await js(`document.activeElement?.blur()`); await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await wacht(150); }
    // Opnieuw meten en klikken zolang de pagina nog verschuift (afbeeldingen die laat laden)
    for (let poging = 0; poging < 4; poging++) {
        await js(`document.querySelector('[data-mk-blok-nr="${nr}"]').scrollIntoView({ block: 'center' })`); await wacht(500);
        const b = await pos(`[data-mk-blok-nr="${nr}"]`);
        await klikXY(b.left + 4, b.top + 4);
        if (await tot(`document.querySelector('.mk-blok-geselecteerd')?.dataset.mkBlokNr === '${nr}'`, 3000)) return;
        for (let i = 0; i < 3; i++) { await js(`document.activeElement?.blur()`); await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await wacht(150); }
    }
}
try {
    let d; for (let i = 0; i < 50; i++) { await wacht(200); try { d = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); break; } catch {} }
    ws = new WebSocket(d.find((x) => x.type === 'page').webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    ws.onmessage = (m) => { const x = JSON.parse(m.data); if (x.id && pending.has(x.id)) { pending.get(x.id)(x.result); pending.delete(x.id); } else if (x.method === 'Runtime.exceptionThrown') fouten.push(x.params.exceptionDetails.exception?.description?.split('\n')[0]); };
    await cdp('Page.enable'); await cdp('Runtime.enable');
    const c = S.cookies.admin;
    await cdp('Network.setCookie', { name: c.logged_in[0], value: c.logged_in[1], domain: 'mkbase.test', path: '/', secure: true, httpOnly: true });
    await cdp('Network.setCookie', { name: c.auth[0], value: c.auth[1], domain: 'mkbase.test', path: '/wp-admin', secure: true, httpOnly: true });
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await cdp('Page.navigate', { url: EDIT });
    await tot(`document.readyState === 'complete' && !!document.querySelector('.mk-builder-balk') && !!document.querySelector('.mk-builder-paneel')`, 40000);
    await js(`localStorage.removeItem('mkBuilderTab'); sessionStorage.clear()`);
    await wacht(1500);
    await js(`document.querySelectorAll('.mk-melding-weg').forEach(k => k.click())`);

    console.log('\n## Blok toevoegen in het paneel');
    await klik('.mk-builder-balk [data-actie=toevoegen]');
    check('Paneel: Blok toevoegen met plek, zoeken en kaarten', await tot(`!!document.querySelector('.mk-builder-paneel .mk-builder-snel--toevoegen .mk-toevoeg-kaart')`, 20000) && await js(`document.querySelectorAll('.mk-toevoeg-kaart').length === mkBuilder.blokken.length`));
    check('Niets gekozen: plek onderaan, lijn op de pagina', await js(`document.querySelector('.mk-toevoegen__plek select').value === String(document.querySelectorAll('[data-mk-blok-nr]').length) && !document.querySelector('.mk-builder-lijn').hidden`));
    check('Voorbeelden: het echte blok, verkleind', await tot(`!!document.querySelector('.mk-toevoeg-kaart[data-naam="mk/kolommen"] .mk-toevoeg-kaart__beeld.is-geladen iframe')`, 45000) && await js(`(() => { const f = document.querySelector('.mk-toevoeg-kaart[data-naam="mk/kolommen"] .mk-toevoeg-kaart__beeld.is-geladen iframe'); return !!f && f.contentDocument.body.textContent.includes('Wie wij zijn') && /scale/.test(f.style.transform); })()`));
    await js(`(() => { const z = document.querySelector('.mk-toevoegen__zoek'); z.value = 'kolom'; z.dispatchEvent(new Event('input')); })()`); await wacht(300);
    const gevonden = await js(`[...document.querySelectorAll('.mk-toevoeg-kaart strong')].map(s => s.textContent).join()`);
    check('Zoeken: alleen Kolommen', gevonden === 'Kolommen', gevonden);
    check('Blok zonder voorbeeld (bijv. Berichtenoverzicht): geen leeg vak', await js(`(() => { const k = document.querySelector('.mk-toevoeg-kaart[data-naam="mk/loop"] .mk-toevoeg-kaart__beeld'); return !k || k.classList.contains('is-geen') || k.classList.contains('is-geladen'); })()`));
    await tot(`!!document.querySelector('.mk-toevoeg-kaart[data-naam="mk/kolommen"] .is-geladen')`, 45000);
    await js(`(() => { const s = document.querySelector('.mk-toevoegen__plek select'); s.value = '1'; s.dispatchEvent(new Event('change')); })()`); await wacht(600);
    const lijnY = await js(`new DOMMatrixReadOnly(getComputedStyle(document.querySelector('.mk-builder-lijn')).transform).m42`);
    const a1 = await pos('[data-mk-blok-nr="1"]');
    check('Andere plek: de lijn staat boven sectie 2', Math.abs(lijnY + 2 - a1.top) < 4, JSON.stringify({ lijnY, top: a1.top }));
    await shot('t33-1-toevoegen');
    await markeerOud();
    await js(`document.querySelector('.mk-toevoeg-kaart[data-naam="mk/kolommen"]').click()`);
    await opnieuwGeladen();
    check('Toegevoegd op plek 2 met voorbeeldinhoud, en gekozen', titelVan(1) === 'Wie wij zijn' && titelVan(2) === 'Blok A' && await js(`document.querySelector('[data-mk-blok-nr="1"]').classList.contains('mk-blok-geselecteerd')`), titelVan(1) + ' / ' + titelVan(2));

    console.log('\n## Sectie dupliceren');
    await kiesSectieNr(2);
    await tot(`!document.querySelector('.mk-builder-blokbalk').hidden`, 20000);
    check('Werkbalk van de sectie: Dupliceren', await js(`!!document.querySelector('.mk-builder-blokbalk [data-actie=dupliceer]')`));
    await markeerOud();
    await js(`document.querySelector('.mk-builder-blokbalk [data-actie=dupliceer]').click()`);
    await opnieuwGeladen();
    const naDup = await js(`({ gekozen: document.querySelector('.mk-blok-geselecteerd')?.dataset.mkBlokNr, melding: document.querySelector('.mk-builder-balk__status').textContent })`);
    check('Kopie direct eronder, gekozen, met melding', titelVan(3) === 'Blok A' && titelVan(2) === 'Blok A' && naDup.gekozen === '3' && /gedupliceerd/.test(naDup.melding), titelVan(3) + ' ' + JSON.stringify(naDup));

    console.log('\n## Ongedaan en opnieuw (opgeslagen stappen)');
    await markeerOud();
    await js(`document.querySelector('[data-actie=ongedaan]').click()`);
    await opnieuwGeladen();
    check('Ongedaan: kopie weg, Opnieuw beschikbaar', titelVan(3) !== 'Blok A' && await js(`!document.querySelector('[data-actie=opnieuw]').hidden`), titelVan(3));
    await markeerOud();
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'y', code: 'KeyY', windowsVirtualKeyCode: 89, modifiers: 2 });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'y', code: 'KeyY', windowsVirtualKeyCode: 89, modifiers: 2 });
    await opnieuwGeladen();
    const meldingY = await js(`document.querySelector('.mk-builder-balk__status').textContent`);
    check('Ctrl+Y: kopie terug, melding Opnieuw gedaan', titelVan(3) === 'Blok A' && /Opnieuw gedaan/.test(meldingY), titelVan(3) + ' / ' + meldingY);
    check('Na opnieuw: niets meer om opnieuw te doen, wel ongedaan', await js(`document.querySelector('[data-actie=opnieuw]').hidden && !document.querySelector('[data-actie=ongedaan]').hidden`));

    console.log('\n## Kolom dupliceren (Ctrl+D)');
    await kiesSectieNr(2);
    await wacht(400);
    const k1 = await pos('[data-mk-blok-nr="2"] [data-mk-rij-nr="0"] [data-mk-item="titel"]');
    await klikXY(k1.x, k1.top + k1.h * 0.8);
    await js(`[...document.querySelectorAll('.mk-builder-pad__stap')].find(s => /^Kolom [0-9]/.test(s.textContent)).click()`); await wacht(400);
    check('Kolom gekozen, handvat met Dupliceren', /Kolom 1$/.test(await pad()) && await js(`!!document.querySelector('.mk-builder-keuzebalk [data-actie=kolom-dupliceer]')`), await pad());
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'd', code: 'KeyD', windowsVirtualKeyCode: 68, modifiers: 2 });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'd', code: 'KeyD', windowsVirtualKeyCode: 68, modifiers: 2 });
    await tot(`/gedupliceerd/.test(document.querySelector('.mk-builder-balk__status').textContent)`, 45000); await wacht(800);
    const dk = data(2);
    check('Drie kolommen, 33-33-33, kopie in kolom 2', +dk.kolommen === 3 && dk.verhouding === '33-33-33' && dk.kolommen_1_titel_tekst === 'Blok A' && JSON.stringify(dk.kolommen_1_type) === JSON.stringify(dk.kolommen_0_type), JSON.stringify({ n: dk.kolommen, v: dk.verhouding, t: dk.kolommen_1_titel_tekst }));
    await tot(`/Kolom 2$/.test([...document.querySelectorAll('.mk-builder-pad .mk-builder-pad__stap')].map(s => s.textContent).join(' › '))`, 30000);
    check('De kopie is gekozen', /Kolom 2$/.test(await pad()) && await js(`document.querySelectorAll('[data-mk-blok-nr="2"] [data-mk-rij]').length === 3`), await pad());
    await shot('t33-2-kolom');

    console.log('\n## Ongedaan en opnieuw (nog niet opgeslagen)');
    await kiesSectieNr(5); // Blok B (na toevoegen en dupliceren)
    await tot(`!!document.querySelector('.mk-builder-paneel .mk-snel-tegel')`, 30000);
    const voorV = await js(`document.querySelector('.mk-snel-tegel.is-actief')?.textContent`);
    await js(`[...document.querySelectorAll('.mk-snel-tegel')].find(t => !t.classList.contains('is-actief')).click()`);
    check('Snelle keuze gezet (teller 1)', await tot(`document.querySelector('[data-actie=opslaan] .mk-builder-teller')?.textContent === '1'`, 30000), await pad());
    await js(`document.activeElement?.blur()`);
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 2 });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 2 });
    check('Ctrl+Z: snelle keuze terug', await tot(`document.querySelector('[data-actie=opslaan]').disabled`, 30000));
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'y', code: 'KeyY', windowsVirtualKeyCode: 89, modifiers: 2 });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'y', code: 'KeyY', windowsVirtualKeyCode: 89, modifiers: 2 });
    check('Ctrl+Y: keuze weer gezet (teller 1)', await tot(`document.querySelector('[data-actie=opslaan] .mk-builder-teller')?.textContent === '1'`, 30000) && /Opnieuw gedaan/.test(await js(`document.querySelector('.mk-builder-balk__status').textContent`)));
    await tot(`!!document.querySelector('.mk-snel-tegel.is-actief')`, 30000);
    check('Paneel toont de nieuwe keuze', (await js(`document.querySelector('.mk-snel-tegel.is-actief')?.textContent`)) !== voorV);
    await js(`document.querySelector('[data-actie=annuleren]').click()`); await wacht(500);

    console.log('\nJS-fouten:', JSON.stringify(fouten));
    if (fouten.length) foutN++;
    console.log(`Totaal: ${okN} OK, ${foutN} FOUT`);
    await js(`window.onbeforeunload = null`);
} finally { ws?.close(); chrome.kill(); }
