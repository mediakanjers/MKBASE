// Blok B stap 6: de structuurlijst in het paneel (tabblad Structuur): boom met header, secties,
// kolommen en onderdelen; klik kiest op de pagina; slepen verplaatst een sectie of een onderdeel
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
const SP = process.argv[2];
const S = JSON.parse(readFileSync(`${SP}/t3-state.json`, 'utf8'));
const EDIT = S.url + '?mk_bewerken=1', PORT = 9370;
import { PHP, CHROME } from './omgeving.mjs';
const php = (...a) => execFileSync(PHP, a, { encoding: 'utf8' }).trim();
php(`${SP}/t3-wp.php`, 'inhoud', String(S.page), 'zonderhtml');
php(`${SP}/t3-wp.php`, 'lock', String(S.page));
const data = (nr) => JSON.parse(php(`${SP}/t3-wp.php`, 'data', String(S.page), String(nr)));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${SP}/chrome-t32`, '--ignore-certificate-errors', '--window-size=1440,1000', 'about:blank'], { stdio: 'ignore' });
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

// Een regel in de structuur zoeken op tekst (en soort regel)
const rijSel = (soort, tekst, n = 0) => `[...document.querySelectorAll('.mk-structuur__rij--${soort}')].filter(r => r.textContent.includes(${JSON.stringify(tekst)}))[${n}]`;
async function rijPos(soort, tekst, n = 0, dx = 0.5) { return js(`(() => { const r = ${rijSel(soort, tekst, n)}; if (!r) return null; r.scrollIntoView({ block: 'nearest' }); const b = r.getBoundingClientRect(); return { x: b.left + b.width * ${dx}, y: b.top + b.height / 2, top: b.top, bottom: b.bottom }; })()`); }
async function greepPos(soort, tekst, n = 0) { return js(`(() => { const r = ${rijSel(soort, tekst, n)}; const g = r && r.querySelector('.mk-structuur__greep'); if (!g) return null; const b = g.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`); }
async function sleepNaar(van, naar, { voorLos } = {}) {
    await beweeg(van.x, van.y);
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: van.x, y: van.y, button: 'left', buttons: 1, clickCount: 1 });
    for (let i = 1; i <= 14; i++) { await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: van.x + (naar.x - van.x) * i / 14, y: van.y + (naar.y - van.y) * i / 14, button: 'left', buttons: 1 }); await wacht(30); }
    await wacht(200);
    const t = voorLos ? await voorLos() : null;
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: naar.x, y: naar.y, button: 'left', buttons: 0, clickCount: 1 });
    await wacht(400);
    return t;
}
const klaarMet = () => tot(`!document.querySelector('.mk-builder-balk__status.is-bezig') && !document.documentElement.classList.contains('mk-sleept-structuur')`, 15000);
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
    // Altijd beginnen op Instellingen (de tab wordt onthouden in het profiel van de browser)
    await js(`localStorage.removeItem('mkBuilderTab'); window.onbeforeunload = null`);
    await cdp('Page.reload');
    await tot(`document.readyState === 'complete' && !!document.querySelector('.mk-builder-paneel')`, 40000);
    await wacht(1500);
    await js(`document.querySelectorAll('.mk-melding-weg').forEach(k => k.click())`);

    console.log('\n## Tabbladen');
    check('Paneel: tabbladen Instellingen en Structuur, Instellingen actief', await js(`[...document.querySelectorAll('.mk-builder-paneel__tabs [data-tab]')].map(t => t.textContent + (t.classList.contains('is-actief') ? '*' : '')).join(',') === 'Instellingen*,Structuur'`));
    await klik('.mk-builder-paneel__tabs [data-tab=structuur]');
    check('Structuur: lijst zichtbaar, instellingen weg', await js(`!document.querySelector('.mk-builder-structuur').hidden && getComputedStyle(document.querySelector('.mk-builder-paneel__vak')).display === 'none'`));
    const regels = await js(`[...document.querySelectorAll('.mk-structuur > li > .mk-structuur__rij')].map(r => r.querySelector('strong').textContent).join(',')`);
    check('Boom: Header, de secties op volgorde, Footer', /^Header,Kruimelpad,Kolommen,Voorbeeld,Kolommen,Kolommen,Footer$/.test(regels), regels);
    check('Header en footer: "Hele website"', await js(`[...document.querySelectorAll('.mk-structuur__rij--site')].every(r => /Hele website/.test(r.textContent))`));
    await shot('t32-1-structuur');

    console.log('\n## Kiezen vanuit de lijst');
    const sectie = await rijPos('sectie', 'Blok A', 0, 0.6);
    await klikXY(sectie.x, sectie.y);
    check('Klik op een sectie: gekozen op de pagina', await js(`document.querySelector('${A}').classList.contains('mk-blok-geselecteerd')`) && /Kolommen$/.test(await pad()), await pad());
    check('Gekozen sectie opengeklapt: Kolom 1 en Kolom 2 met onderdelen', await tot(`(() => { const li = [...document.querySelectorAll('.mk-structuur__sectie')].find(l => l.classList.contains('is-open')); return !!li && [...li.querySelectorAll('.mk-structuur__rij--kolom')].map(r => r.textContent).join() === 'Kolom 1,Kolom 2' && [...li.querySelectorAll('.mk-structuur__rij--item strong')].map(r => r.textContent).join() === 'Titel,Tekst,Knop,Cijfer'; })()`, 5000));
    const kolomRij = await rijPos('kolom', 'Kolom 2');
    await klikXY(kolomRij.x, kolomRij.y);
    check('Klik op Kolom 2: kolom gekozen', /Kolom 2$/.test(await pad()) && await js(`document.querySelector('${A} [data-mk-rij-nr="1"]').classList.contains('mk-keuze-rij')`), await pad());
    const knopRij = await rijPos('item', 'Knop');
    await klikXY(knopRij.x, knopRij.y);
    check('Klik op Knop: onderdeel gekozen, regel gemarkeerd', /Kolom 1 › Knop$/.test(await pad()) && await js(`${rijSel('item', 'Knop')}.classList.contains('is-gekozen')`), await pad());
    await beweeg(sectie.x, (await rijPos('item', 'Titel')).y); await wacht(200);
    check('Regel aanwijzen: het onderdeel licht op op de pagina', await js(`document.querySelector('${A} [data-mk-item="titel"]').classList.contains('mk-paneel-wijst')`));
    await shot('t32-2-gekozen');

    console.log('\n## Sectie slepen in de lijst');
    const voor = data(1).kolommen_0_titel_tekst;
    const g1 = await greepPos('sectie', 'Blok A');
    const naVoorbeeld = await rijPos('sectie', 'Voorbeeld');
    await sleepNaar(g1, { x: g1.x, y: naVoorbeeld.bottom + 6 }, { voorLos: () => js(`!document.querySelector('.mk-structuur__lijn').hidden`) });
    await tot(`/Verplaatst/.test(document.querySelector('.mk-builder-balk__status').textContent)`, 15000); await klaarMet(); await wacht(600);
    check('Blok A na Voorbeeld gezet (pagina en opgeslagen)', data(2).kolommen_0_titel_tekst === voor && await js(`[...document.querySelectorAll('.mk-structuur > li > .mk-structuur__rij strong')].map(s => s.textContent).slice(1, 4).join() === 'Kruimelpad,Voorbeeld,Kolommen'`), JSON.stringify(data(2).kolommen_0_titel_tekst));

    console.log('\n## Onderdeel slepen in de lijst');
    // Nu: 1 Voorbeeld, 2 Blok A, 3 Blok B
    const A2 = '[data-mk-blok-nr="2"]', B2 = '[data-mk-blok-nr="3"]';
    const knop = await greepPos('item', 'Knop', 0);
    const cijfer = await rijPos('item', 'Cijfer', 0);
    await sleepNaar(knop, { x: knop.x + 20, y: cijfer.bottom - 3 }, { voorLos: () => js(`!!document.querySelector('.mk-structuur__kolom.is-doel')`) });
    await tot(`/Knop verplaatst naar kolom 2/.test(document.querySelector('.mk-builder-balk__status').textContent)`, 15000); await klaarMet(); await wacht(500);
    let da = data(2);
    check('Knop naar Kolom 2 (onder Cijfer), opgeslagen', da.kolommen_1_type.includes('knop') && !da.kolommen_0_type.includes('knop') && /^cijfer,knop/.test(da.kolommen_1_volgorde || ''), JSON.stringify({ t: da.kolommen_1_type, v: da.kolommen_1_volgorde }));
    check('Lijst bijgewerkt', await js(`(() => { const k = [...document.querySelectorAll('.mk-structuur__kolom')].find(k => k._rij === document.querySelector('${A2} [data-mk-rij-nr="1"]')); return !!k && [...k.querySelectorAll('.mk-structuur__item strong')].map(s => s.textContent).join() === 'Cijfer,Knop'; })()`));

    console.log('\n## Niet dubbel');
    const titel = await greepPos('item', 'Titel', 0);
    const bTitel = await js(`(() => { const k = [...document.querySelectorAll('.mk-structuur__kolom')].find(k => k._rij === document.querySelector('${B2} [data-mk-rij-nr="0"]')); const b = k.querySelector('.mk-structuur__item').getBoundingClientRect(); return { x: b.left + 40, y: b.top + b.height / 2 }; })()`);
    const geweigerd = await sleepNaar(titel, bTitel, { voorLos: () => js(`!!document.querySelector('.mk-structuur__kolom.is-geweigerd')`) });
    await wacht(500);
    check('Kolom met al een titel: rood, niets verplaatst', geweigerd && data(2).kolommen_0_type.includes('titel') && data(3).kolommen_0_type.filter(x => x === 'titel').length === 1);
    await shot('t32-3-na');

    console.log('\nJS-fouten:', JSON.stringify(fouten));
    if (fouten.length) foutN++;
    console.log(`Totaal: ${okN} OK, ${foutN} FOUT`);
    await js(`localStorage.removeItem('mkBuilderTab')`);
    await js(`window.onbeforeunload = null`);
} finally { ws?.close(); chrome.kill(); }
