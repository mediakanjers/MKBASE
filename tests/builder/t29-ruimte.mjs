// Lege kolom (vak "Onderdeel toevoegen"), + Toevoegen onder een onderdeel, ruimte per kant
// (sectie en kolom) en tekstgrootte in de opmaakknoppen
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
const SP = process.argv[2];
const S = JSON.parse(readFileSync(`${SP}/t3-state.json`, 'utf8'));
const EDIT = S.url + '?mk_bewerken=1', PORT = 9367;
import { PHP, CHROME } from './omgeving.mjs';
const php = (...a) => execFileSync(PHP, a, { encoding: 'utf8' }).trim();
php(`${SP}/t3-wp.php`, 'inhoud', String(S.page), 'zonderhtml');
// Kolom 2 van blok A leeg: alleen een (lege) tekst
php(`${SP}/t3-wp.php`, 'zet', String(S.page), '1', 'kolommen_1_type', '["tekst"]');
php(`${SP}/t3-wp.php`, 'zet', String(S.page), '1', 'kolommen_1_tekst', '""');
php(`${SP}/t3-wp.php`, 'lock', String(S.page));
const data = (nr) => JSON.parse(php(`${SP}/t3-wp.php`, 'data', String(S.page), String(nr)));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${SP}/chrome-t29`, '--ignore-certificate-errors', '--window-size=1400,1000', 'about:blank'], { stdio: 'ignore' });
const wacht = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pending = new Map(); const fouten = []; let okN = 0, foutN = 0;
const cdp = (m, p = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const js = async (e) => { const r = await cdp('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) console.log('  JS-fout in test:', r.exceptionDetails.exception?.description?.split('\n')[0]); return r.result?.value; };
async function tot(e, ms = 15000) { for (let t = 0; t < ms; t += 100) { if (await js(e)) return true; await wacht(100); } return false; }
async function beweeg(x, y) { await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); }
async function klikXY(x, y) { await beweeg(x, y); for (const t of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type: t, x, y, button: 'left', clickCount: 1 }); await wacht(400); }
async function pos(sel) { return js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el || el.hidden) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, h: r.height, w: r.width }; })()`); }
async function klik(sel) { await js(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({ block: 'center' })`); await wacht(150); const p = await pos(sel); await klikXY(p.x, p.y); }
async function kiesSectie(sel) { const p = await js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.scrollIntoView({block:'center'}); const r = el.getBoundingClientRect(); return { x: r.left + 4, y: r.top + 4 }; })()`); await klikXY(p.x, p.y); }
async function kiesKolom(sel) { const p = await js(`(() => { const rij = document.querySelector(${JSON.stringify(sel)}); rij.scrollIntoView({block:'center'}); const r = rij.getBoundingClientRect(); for (const [fx, fy] of [[0.98,0.98],[0.02,0.98],[0.98,0.02],[0.5,0.99],[0.99,0.5],[0.01,0.5]]) { const x = r.left + r.width * fx, y = r.top + r.height * fy; const el = document.elementFromPoint(x, y); if (el && el.closest('[data-mk-rij]') === rij && !el.closest('[data-mk-item], .mk-ui')) return { x, y }; } return { x: r.left + 2, y: r.bottom - 2 }; })()`); await klikXY(p.x, p.y); }
async function shot(naam) { const r = await cdp('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${SP}/${naam}.png`, Buffer.from(r.data, 'base64')); }
const check = (n, v, info = '') => { v ? okN++ : foutN++; console.log((v ? 'OK   ' : 'FOUT ') + n + (info !== '' ? '  — ' + info : '')); };
const A = `[data-mk-blok-nr="1"]`;
const kiesRuimte = (sel, kant, waarde) => js(`(() => { const s = document.querySelector('${sel} .mk-snel-ruimte__kant--${kant}'); s.value = '${waarde}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
try {
    let d; for (let i = 0; i < 50; i++) { await wacht(200); try { d = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); break; } catch {} }
    ws = new WebSocket(d.find((x) => x.type === 'page').webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    ws.onmessage = (m) => { const x = JSON.parse(m.data); if (x.id && pending.has(x.id)) { pending.get(x.id)(x.result); pending.delete(x.id); } else if (x.method === 'Runtime.exceptionThrown') fouten.push(x.params.exceptionDetails.exception?.description?.split('\n')[0]); };
    await cdp('Page.enable'); await cdp('Runtime.enable');
    const c = S.cookies.admin;
    await cdp('Network.setCookie', { name: c.logged_in[0], value: c.logged_in[1], domain: 'mkbase.test', path: '/', secure: true, httpOnly: true });
    await cdp('Network.setCookie', { name: c.auth[0], value: c.auth[1], domain: 'mkbase.test', path: '/wp-admin', secure: true, httpOnly: true });
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp('Page.navigate', { url: EDIT });
    await tot(`document.readyState === 'complete' && !!document.querySelector('.mk-builder-balk')`, 40000);
    await tot(`!document.querySelector('.mk-notifications--blok') || !!document.querySelector('.mk-melding-weg')`, 4000); await js(`document.querySelectorAll('.mk-melding-weg').forEach(k => k.click())`); await wacht(200); // zwevende melding van de site wegzetten (ligt anders over kolom 2)
    await wacht(1500);
    await js(`document.querySelector('${A}').scrollIntoView({ block: 'center' })`);
    await wacht(300);

    console.log('\n## Lege kolom');
    const vak = await pos(`${A} [data-mk-rij-nr="1"] > .mk-leeg-kolom`);
    check('Lege kolom: vak "Onderdeel toevoegen", ook zonder blok te kiezen', !!vak && vak.h >= 100 && (await js(`document.querySelector('${A} [data-mk-rij-nr="1"] > .mk-leeg-kolom').textContent`)) === 'Onderdeel toevoegen', JSON.stringify(vak));
    check('Kolom met onderdelen: geen vak', !(await js(`!!document.querySelector('${A} [data-mk-rij-nr="0"] .mk-leeg-kolom')`)));
    await shot('t29-1-lege-kolom');
    await klikXY(vak.x, vak.y);
    await tot(`document.querySelectorAll('.mk-builder-snel--item .mk-inhoud-chip').length > 0`, 8000);
    const opties = await js(`[...document.querySelectorAll('.mk-builder-snel--item .mk-inhoud-chip')].map(c => c.textContent)`);
    check('Klik: alle onderdelen te kiezen (ook Tekst)', opties.includes('+ Titel') && opties.includes('+ Tekst') && opties.includes('+ Knop'), JSON.stringify(opties));
    await shot('t29-2-lege-kolom-menu');
    await js(`[...document.querySelectorAll('.mk-builder-snel--item .mk-inhoud-chip')].find(c => c.textContent === '+ Titel').click()`);
    check('Titel in de lege kolom, vak weg', await tot(`!!document.querySelector('${A} [data-mk-rij-nr="1"] [data-mk-item="titel"]') && !document.querySelector('${A} [data-mk-rij-nr="1"] .mk-leeg-kolom')`, 15000));
    await wacht(400);
    check('Opgeslagen: alleen Titel, met voorbeeldtekst', JSON.stringify(data(1).kolommen_1_type) === '["titel"]' && !!data(1).kolommen_1_titel_tekst, JSON.stringify({ t: data(1).kolommen_1_type, titel: data(1).kolommen_1_titel_tekst }));
    await wacht(500);

    console.log('\n## Onderdeel toevoegen bij een onderdeel');
    await klik(`${A} [data-mk-rij-nr="0"] [data-mk-item="titel"]`);
    check('Klik op de titel: "Onderdeel toevoegen" in het paneel', (await js(`document.querySelector('.mk-builder-paneel [data-actie=item-toevoegen]')?.textContent.trim()`)) === 'Onderdeel toevoegen');
    await shot('t29-3-toevoegen');

    console.log('\n## Ruimte per kant: sectie');
    await kiesSectie(A);
    await tot(`!!document.querySelector('.mk-builder-paneel .mk-builder-snel .mk-snel-ruimte')`, 8000);
    const kanten = await js(`[...document.querySelectorAll('.mk-builder-snel .mk-snel-ruimte__kant')].map(s => s.dataset.kant + '=' + s.value).join(',')`);
    check('Sectiemenu: één bediening Ruimte met 4 kanten (Standaard)', kanten === 'boven=,onder=,links=,rechts=', kanten);
    check('Ruimte-velden tellen niet als losse keuzes', !(await js(`[...document.querySelectorAll('.mk-builder-snel .mk-snel-veld__label')].some(l => /Ruimte (boven|onder)/.test(l.textContent))`)));
    await js(`document.querySelector('.mk-builder-snel .mk-snel-ruimte').scrollIntoView({ block: 'center' })`); await wacht(200);
    await shot('t29-4-ruimte-sectie');
    const padVoor = await js(`getComputedStyle(document.querySelector('${A}')).paddingTop`);
    await kiesRuimte('.mk-builder-snel', 'boven', 'groot');
    await kiesRuimte('.mk-builder-snel', 'links', 'klein');
    check('Live: class en padding-top 64px op het blok', await tot(`document.querySelector('${A}').classList.contains('mk-ruimte-boven-groot') && getComputedStyle(document.querySelector('${A}')).paddingTop === '64px'`, 8000), padVoor + ' → ' + await js(`getComputedStyle(document.querySelector('${A}')).paddingTop`));
    check('Live: padding-left 20px', (await js(`getComputedStyle(document.querySelector('${A}')).paddingLeft`)) === '20px');
    check('Telt als 2 wijzigingen', (await js(`document.querySelector('[data-actie=opslaan] .mk-builder-teller').textContent`)) === '2', await js(`document.querySelector('[data-actie=opslaan] .mk-builder-teller').textContent`));
    await klik('.mk-builder-balk [data-actie=opslaan]');
    await tot(`document.querySelector('.mk-builder-balk__status').firstChild?.textContent === 'Opgeslagen'`, 15000);
    const d1 = data(1);
    check('Opgeslagen: ruimte_boven=groot, ruimte_links=klein (met veldsleutel)', d1.ruimte_boven === 'groot' && d1.ruimte_links === 'klein' && d1._ruimte_boven === 'field_mk_ruimte_boven', JSON.stringify({ b: d1.ruimte_boven, l: d1.ruimte_links, k: d1._ruimte_boven }));
    const site = await (await fetch(S.url, { headers: { 'cache-control': 'no-cache' } })).text();
    check('Website (uitgelogd): classes op het blok en mk-ruimte.css geladen', /class="[^"]*mk-kolommen-outer[^"]*mk-ruimte-boven-groot/.test(site) && /mk-ruimte-css/.test(site));

    console.log('\n## Ruimte per kant: kolom');
    await js(`document.querySelector('${A}').scrollIntoView({ block: 'center' })`); await wacht(300);
    await kiesKolom(`${A} [data-mk-rij-nr="0"]`);
    await tot(`!!document.querySelector('.mk-builder-paneel .mk-builder-snel--rij .mk-snel-ruimte')`, 8000);
    check('Paneel van de kolom: Ruimte met 4 kanten', (await js(`document.querySelectorAll('.mk-builder-snel--rij .mk-snel-ruimte__kant').length`)) === 4);
    await kiesRuimte('.mk-builder-snel--rij', 'onder', 'normaal');
    check('Live: kolom 1 padding-bottom 40px', await tot(`getComputedStyle(document.querySelector('${A} [data-mk-rij-nr="0"]')).paddingBottom === '40px'`, 8000), await js(`getComputedStyle(document.querySelector('${A} [data-mk-rij-nr="0"]')).paddingBottom`));
    await shot('t29-5-ruimte-kolom');
    await klik('.mk-builder-balk [data-actie=opslaan]');
    await tot(`document.querySelector('.mk-builder-balk__status').firstChild?.textContent === 'Opgeslagen'`, 15000);
    check('Opgeslagen: kolommen_0_kolom_ruimte_onder=normaal', data(1).kolommen_0_kolom_ruimte_onder === 'normaal', data(1).kolommen_0_kolom_ruimte_onder);

    console.log('\n## Tekstgrootte');
    const tekstSel = `${A} [data-mk-veld="kolommen_0_tekst"]`;
    await klik(tekstSel);
    const maten = await js(`[...document.querySelectorAll('.mk-builder-werkbalk [data-cmd=grootte]')].map(k => k.dataset.grootte + ':' + k.getAttribute('aria-label')).join(',')`);
    check('Opmaakknoppen: de tekstgroottes uit theme.json, plus genummerde lijst', maten === 'small:Tekst klein,normal:Tekst normaal,large:Tekst groot,extra-large:Tekst extra groot' && (await js(`!!document.querySelector('.mk-builder-werkbalk [data-cmd=insertOrderedList]')`)), maten);
    check('Normaal staat aan', await js(`document.querySelector('.mk-builder-werkbalk [data-grootte=normal]').classList.contains('is-actief')`));
    await shot('t29-6-tekstgrootte');
    await klik('.mk-builder-werkbalk [data-grootte=large]');
    const html = await js(`document.querySelector('${tekstSel}').innerHTML`);
    check('Groot: class op de alinea, groter op het scherm', /<p class="has-large-font-size">/.test(html) && parseFloat(await js(`getComputedStyle(document.querySelector('${tekstSel} p')).fontSize`)) > 25, html.slice(0, 80) + ' / ' + await js(`getComputedStyle(document.querySelector('${tekstSel} p')).fontSize`));
    check('Groot staat aan', await js(`document.querySelector('.mk-builder-werkbalk [data-grootte=large]').classList.contains('is-actief')`));
    await klik('.mk-builder-balk [data-actie=opslaan]');
    await tot(`document.querySelector('.mk-builder-balk__status').firstChild?.textContent === 'Opgeslagen'`, 15000);
    check('Opgeslagen met de class', /has-large-font-size/.test(data(1).kolommen_0_tekst || ''), data(1).kolommen_0_tekst);
    await klik(tekstSel);
    await klik('.mk-builder-werkbalk [data-grootte=normal]');
    check('Normaal: class weer weg', !/font-size/.test(await js(`document.querySelector('${tekstSel}').innerHTML`)), await js(`document.querySelector('${tekstSel}').innerHTML`));

    console.log('\nJS-fouten:', JSON.stringify(fouten));
    if (fouten.length) foutN++;
    console.log(`Totaal: ${okN} OK, ${foutN} FOUT`);
    await js(`window.onbeforeunload = null`);
} finally { ws?.close(); chrome.kill(); }
