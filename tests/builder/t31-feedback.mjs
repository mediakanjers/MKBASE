// Feedbackronde na blok A: geen pulserende stip, melding weer tonen, + wijst naar het paneel,
// ruimte vloeiend slepen, instellingen van Berichten in het paneel, onderdelen slepen naar een
// andere kolom (ook in een andere sectie) en de weigering bij een dubbel onderdeel
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
const SP = process.argv[2];
const S = JSON.parse(readFileSync(`${SP}/t3-state.json`, 'utf8'));
const EDIT = S.url + '?mk_bewerken=1', PORT = 9369;
import { PHP, CHROME } from './omgeving.mjs';
const php = (...a) => execFileSync(PHP, a, { encoding: 'utf8' }).trim();
php(`${SP}/t3-wp.php`, 'inhoud', String(S.page), 'zonderhtml');
// Blok B (nr 3), kolom 2: Berichten
php(`${SP}/t3-wp.php`, 'zet', String(S.page), '3', 'kolommen_1_type', '["berichten"]');
php(`${SP}/t3-wp.php`, 'zet', String(S.page), '3', 'kolommen_1_berichten_aantal', '"1"');
php(`${SP}/t3-wp.php`, 'lock', String(S.page));
const data = (nr) => JSON.parse(php(`${SP}/t3-wp.php`, 'data', String(S.page), String(nr)));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${SP}/chrome-t31`, '--ignore-certificate-errors', '--window-size=1440,1000', 'about:blank'], { stdio: 'ignore' });
const wacht = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pending = new Map(); const fouten = []; let okN = 0, foutN = 0;
const cdp = (m, p = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const js = async (e) => { const r = await cdp('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) console.log('  JS-fout in test:', r.exceptionDetails.exception?.description?.split('\n')[0]); return r.result?.value; };
async function tot(e, ms = 15000) { for (let t = 0; t < ms; t += 100) { if (await js(e)) return true; await wacht(100); } return false; }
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
    await tot(`!document.querySelector('.mk-builder-keuzebalk').hidden`, 5000);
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
try {
    let d; for (let i = 0; i < 50; i++) { await wacht(200); try { d = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); break; } catch {} }
    ws = new WebSocket(d.find((x) => x.type === 'page').webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    ws.onmessage = (m) => { const x = JSON.parse(m.data); if (x.id && pending.has(x.id)) { pending.get(x.id)(x.result); pending.delete(x.id); } else if (x.method === 'Runtime.exceptionThrown') fouten.push(x.params.exceptionDetails.exception?.description?.split('\n')[0]); };
    await cdp('Page.enable'); await cdp('Runtime.enable');
    const c = S.cookies.admin;
    await cdp('Network.setCookie', { name: c.logged_in[0], value: c.logged_in[1], domain: 'mkbase.test', path: '/', secure: true, httpOnly: true });
    await cdp('Network.setCookie', { name: c.auth[0], value: c.auth[1], domain: 'mkbase.test', path: '/wp-admin', secure: true, httpOnly: true });
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1500, deviceScaleFactor: 1, mobile: false });
    await cdp('Page.navigate', { url: EDIT });
    await tot(`document.readyState === 'complete' && !!document.querySelector('.mk-builder-balk') && !!document.querySelector('.mk-builder-paneel')`, 40000);
    await wacht(2000);

    console.log('\n## Balk: geen pulserende stip');
    check('Balk: potlood in een blauw vlak, geen stip', await js(`!!document.querySelector('.mk-builder-balk__logo svg') && !document.querySelector('.mk-builder-balk__stip')`));

    console.log('\n## Melding verbergen en weer tonen');
    if (await js(`!!document.querySelector('.mk-melding-weg')`)) {
        await js(`document.querySelector('.mk-melding-weg').click()`); await wacht(200);
        check('Verborgen: knop "Melding weer tonen" linksonder', await js(`(() => { const k = document.querySelector('.mk-melding-terug'); return !!k && !k.hidden && /weer tonen/.test(k.textContent) && document.querySelector('.mk-notifications--blok').hidden; })()`));
        await js(`document.querySelector('.mk-melding-terug').click()`); await wacht(200);
        check('Weer tonen: melding terug, knop weg', await js(`!document.querySelector('.mk-notifications--blok').hidden && document.querySelector('.mk-melding-terug').hidden`));
        await js(`document.querySelector('.mk-melding-weg').click()`); await wacht(200);
    } else {
        console.log('  (geen zwevende melding op deze site: overgeslagen)');
    }

    console.log('\n## + wijst naar het paneel');
    await klik(`${A} [data-mk-rij-nr="0"] [data-mk-item="tekst"]`);
    await js(`document.activeElement?.blur()`); await wacht(300);
    await tot(`!document.querySelector('.mk-builder-keuzebalk').hidden`, 5000);
    const plus = await pos('.mk-builder-keuzebalk [data-actie=item-toevoegen]');
    await klikXY(plus.x, plus.y);
    await wacht(300);
    const wolk = await pos('.mk-paneel-wolk');
    const paneel = await pos('.mk-builder-paneel');
    check('Wolkje "Kies rechts in het paneel" bij de klik, links van het paneel', !!wolk && /paneel/.test(await js(`document.querySelector('.mk-paneel-wolk').textContent`)) && wolk.right <= paneel.left && Math.abs(wolk.y - plus.y) < 40, JSON.stringify({ wolk, plus }));
    check('Kop in het paneel licht op', await js(`!!document.querySelector('.mk-builder-paneel .mk-builder-snel.is-aandacht')`));
    await shot('t31-1-wolk');
    const titelBalk = await pos('.mk-builder-balk__titel');
    await klikXY(titelBalk.x, titelBalk.y); await wacht(300);
    check('Volgende klik: wolkje weg', !(await js(`!!document.querySelector('.mk-paneel-wolk')`)));

    console.log('\n## Ruimte vloeiend slepen');
    await js(`document.querySelector('${A}').scrollIntoView({ block: 'start' }); window.scrollBy(0, -140)`); await wacht(300);
    const blokA = await pos(A);
    await klikXY(blokA.left + 4, blokA.top + 4);
    await tot(`!!document.querySelector('.mk-ruimteband--boven')`, 8000);
    const band = await pos('.mk-ruimteband--boven', 0.25); // naast de + tussen secties (in het midden)
    await beweeg(band.x, band.y);
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: band.x, y: band.y, button: 'left', buttons: 1, clickCount: 1 });
    const waarden = [];
    for (let i = 1; i <= 20; i++) {
        await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: band.x, y: band.y + i * 3, button: 'left', buttons: 1 }); await wacht(40);
        waarden.push(Math.round(await js(`parseFloat(getComputedStyle(document.querySelector('${A}')).paddingTop)`)));
    }
    const verschillend = new Set(waarden).size;
    check('Tijdens het slepen volgt de ruimte de muis (vloeiend, niet in sprongen)', verschillend >= 12, waarden.join(','));
    check('Band schuift mee met de ruimte', Math.abs((await pos('.mk-ruimteband--boven')).h - waarden[waarden.length - 1]) < 3);
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: band.x, y: band.y + 60, button: 'left', buttons: 0, clickCount: 1 });
    await wacht(500);
    const naLos = Math.round(await js(`parseFloat(getComputedStyle(document.querySelector('${A}')).paddingTop)`));
    await tot(`['klein', 'normaal', 'groot'].includes(document.querySelector('.mk-builder-paneel .mk-snel-ruimte__kant--boven')?.value)`, 8000);
    const kant = await js(`document.querySelector('.mk-builder-paneel .mk-snel-ruimte__kant--boven')?.value`);
    check('Loslaten: glijdt naar de dichtstbijzijnde maat, ook in het paneel', ['klein', 'normaal', 'groot'].includes(kant) && Math.abs(naLos - (await js(`Math.round(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--mk-ruimte-${kant}')) || ({ klein: 20, normaal: 40, groot: 64 })['${kant}'])`))) < 2, JSON.stringify({ kant, naLos }));
    await js(`document.querySelector('[data-actie=annuleren]')?.click()`); await wacht(600);

    console.log('\n## Berichten in een kolom: instellingen in het paneel');
    await js(`document.querySelector('${B} [data-mk-item="berichten"]').scrollIntoView({ block: 'center' })`); await wacht(300);
    const ber = await pos(`${B} [data-mk-item="berichten"]`, 0.5, 0.95);
    await klikXY(ber.x, ber.y);
    check('Berichten gekozen: pad tot Berichten', /Kolom 2 › Berichten$/.test(await pad()), await pad());
    await tot(`!!document.querySelector('.mk-builder-paneel [data-namen="kolommen_1_berichten_soort"]')`, 8000);
    check('Paneel: Soort inhoud en Aantal', await js(`!!document.querySelector('.mk-builder-paneel [data-namen="kolommen_1_berichten_soort"]') && !!document.querySelector('.mk-builder-paneel [data-namen="kolommen_1_berichten_aantal"]')`));
    await shot('t31-2-berichten');

    console.log('\n## Slepen naar een andere kolom (zelfde sectie)');
    const opslaanKlaar = () => tot(`!document.documentElement.classList.contains('mk-sleept-item') && !document.querySelector('.mk-builder-balk__status.is-bezig')`, 15000);
    await js(`document.querySelector('${A}').scrollIntoView({ block: 'center' })`); await wacht(300);
    const tussen = await sleepOnderdeel(`${A} [data-mk-rij-nr="0"] [data-mk-item="knop"]`, () => pos(`${A} [data-mk-rij-nr="1"]`, 0.5, 0.85), {
        voorLos: () => js(`({ doel: document.querySelector('${A} [data-mk-rij-nr="1"]').classList.contains('is-sleepdoel'), erin: !!document.querySelector('${A} [data-mk-rij-nr="1"] [data-mk-item="knop"]'), bron: !!document.querySelector('${A} [data-mk-rij-nr="0"] .mk-item-bronvak') })`)
    });
    check('Tijdens het slepen: kolom 2 licht op, de knop staat er al in, oude plek gestippeld', tussen?.doel && tussen?.erin && tussen?.bron, JSON.stringify(tussen));
    await tot(`/Knop verplaatst naar kolom 2/.test(document.querySelector('.mk-builder-balk__status').textContent)`, 15000);
    await opslaanKlaar();
    let da = data(1);
    check('Opgeslagen: knop met link in kolom 2, weg uit kolom 1', JSON.stringify(da.kolommen_1_type) === '["knop","cijfer"]' && da.kolommen_1_knop?.title === 'Meer over ons' && !da.kolommen_0_type.includes('knop') && !('kolommen_0_knop' in da), JSON.stringify({ t0: da.kolommen_0_type, t1: da.kolommen_1_type, k1: da.kolommen_1_knop, k0: da.kolommen_0_knop }));
    check('Op de pagina: knop in kolom 2', (await soorten(A, 1)).split(',').includes('knop') && !(await soorten(A, 0)).split(',').includes('knop'), await soorten(A, 1));
    check('Knop daarna gekozen op zijn nieuwe plek', /Kolom 2 › Knop$/.test(await pad()), await pad());

    console.log('\n## Niet dubbel: titel naar een kolom met al een titel');
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1500, deviceScaleFactor: 1, mobile: false });
    await js(`document.querySelector('${A}').scrollIntoView({ block: 'start' }); window.scrollBy(0, -120)`); await wacht(300);
    const volgordeVoor = await soorten(A, 0);
    const geweigerd = await sleepOnderdeel(`${A} [data-mk-rij-nr="0"] [data-mk-item="titel"]`, () => pos(`${B} [data-mk-rij-nr="0"]`, 0.5, 0.5), {
        voorLos: () => js(`({ rood: document.querySelector('${B} [data-mk-rij-nr="0"]').classList.contains('is-geweigerd'), tekst: document.querySelector('.mk-item-zweef small')?.textContent })`)
    });
    check('Kolom met al een titel: rood, met de reden bij de kaart', geweigerd?.rood && /Staat al/.test(geweigerd?.tekst || ''), JSON.stringify(geweigerd));
    await opslaanKlaar(); await wacht(400);
    check('Losgelaten boven die kolom: alles terug (ook de volgorde), niets opgeslagen', (await soorten(A, 0)) === volgordeVoor && data(1).kolommen_0_type.includes('titel') && !data(1).kolommen_0_volgorde, (await soorten(A, 0)) + ' / ' + data(1).kolommen_0_volgorde);
    await shot('t31-3-geweigerd');

    console.log('\n## Slepen naar een kolom in een andere sectie');
    await js(`document.querySelector('${A}').scrollIntoView({ block: 'start' }); window.scrollBy(0, -120)`); await wacht(300);
    const tekstVoor = data(1).kolommen_0_tekst;
    await sleepOnderdeel(`${A} [data-mk-rij-nr="0"] [data-mk-item="tekst"]`, () => pos(`${B} [data-mk-rij-nr="1"]`, 0.5, 0.15));
    await tot(`/Tekst verplaatst naar kolom 2 van/.test(document.querySelector('.mk-builder-balk__status').textContent)`, 15000);
    await opslaanKlaar(); await wacht(400);
    da = data(1); const db = data(3);
    check('Opgeslagen: tekst uit sectie A, met inhoud in sectie B kolom 2', !da.kolommen_0_type.includes('tekst') && !('kolommen_0_tekst' in da) && db.kolommen_1_type.includes('tekst') && db.kolommen_1_tekst === tekstVoor, JSON.stringify({ a: da.kolommen_0_type, b: db.kolommen_1_type, tekst: db.kolommen_1_tekst }));
    check('Op de pagina: tekst in sectie B, gekozen', (await soorten(B, 1)).split(',').includes('tekst') && /Kolom 2 › Tekst$/.test(await pad()), (await soorten(B, 1)) + ' / ' + (await pad()));
    await shot('t31-4-andere-sectie');

    console.log('\n## Ongedaan maken');
    await js(`document.querySelector('[data-actie=ongedaan]').click()`);
    await wacht(1000);
    await tot(`document.readyState === 'complete' && !!document.querySelector('.mk-builder-balk')`, 30000);
    await wacht(1200);
    check('Ongedaan: tekst terug in sectie A, weg uit sectie B', data(1).kolommen_0_type.includes('tekst') && !data(3).kolommen_1_type.includes('tekst'), JSON.stringify({ a: data(1).kolommen_0_type, b: data(3).kolommen_1_type }));

    console.log('\nJS-fouten:', JSON.stringify(fouten));
    if (fouten.length) foutN++;
    console.log(`Totaal: ${okN} OK, ${foutN} FOUT`);
    await js(`window.onbeforeunload = null`);
} finally { ws?.close(); chrome.kill(); }
