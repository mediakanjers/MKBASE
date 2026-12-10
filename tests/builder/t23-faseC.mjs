// Fase C: kolom toevoegen (+ en indeling), breedte slepen, binnenruimte slepen, inhoud kiezen, kolom verwijderen
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
const SP = process.argv[2];
const S = JSON.parse(readFileSync(`${SP}/t3-state.json`, 'utf8'));
const EDIT = S.url + '?mk_bewerken=1', PORT = 9364;
import { PHP, CHROME, WP_LOAD } from './omgeving.mjs';
const php = (...a) => execFileSync(PHP, a, { encoding: 'utf8' }).trim();
php(`${SP}/t3-wp.php`, 'inhoud', String(S.page), 'zonderhtml');
php(`${SP}/t3-wp.php`, 'lock', String(S.page));
const data = (nr) => JSON.parse(php(`${SP}/t3-wp.php`, 'data', String(S.page), String(nr)));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${SP}/chrome-t23`, '--ignore-certificate-errors', '--window-size=1400,1000', 'about:blank'], { stdio: 'ignore' });
const wacht = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pending = new Map(); const fouten = []; let okN = 0, foutN = 0;
const cdp = (m, p = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const js = async (e) => { const r = await cdp('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) console.log('  JS-fout in test:', r.exceptionDetails.exception?.description?.split('\n')[0]); return r.result?.value; };
async function tot(e, ms = 15000) { for (let t = 0; t < ms; t += 100) { if (await js(e)) return true; await wacht(100); } return false; }
async function muis(type, x, y) { await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 }); }
async function beweeg(x, y) { await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); }
async function midden(sel) { return js(`(() => { const el = typeof ${JSON.stringify(sel)} === 'string' && ${JSON.stringify(sel)}.startsWith('@') ? document.querySelectorAll(${JSON.stringify(sel)}.slice(1).split('#')[0])[+${JSON.stringify(sel)}.split('#')[1]] : document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, l: r.left, r: r.right, w: r.width }; })()`); }
async function klik(sel) { const p = await midden(sel); if (!p) { console.log('  (niet gevonden: ' + sel + ')'); return false; } await beweeg(p.x, p.y); await muis('mousePressed', p.x, p.y); await muis('mouseReleased', p.x, p.y); await wacht(350); return true; }
async function sleep(sel, dx, fy) { const p = await midden(sel); if (p && fy) { const r = await js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); const b = el.getBoundingClientRect(); return b.top + b.height * ${fy}; })()`); p.y = r; } if (!p) { console.log('  (niet gevonden: ' + sel + ')'); return; } await beweeg(p.x, p.y); await muis('mousePressed', p.x, p.y); for (let i = 1; i <= 10; i++) { await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x + (dx * i) / 10, y: p.y, buttons: 1, button: 'left' }); await wacht(30); } const label = await js(`document.querySelector('.mk-kolom-gids__label')?.textContent`); await muis('mouseReleased', p.x + dx, p.y); await wacht(300); return label; }
// Een kolom kiezen: klik op een plek in de kolom waar geen onderdeel staat; vullen de onderdelen
// de kolom helemaal, dan via een onderdeel en daarna de stap "Kolom N" in het pad
async function kiesKolom(sel) {
    const p = await js(`(() => { const rij = document.querySelector(${JSON.stringify(sel)}); rij.scrollIntoView({block:'center'}); const r = rij.getBoundingClientRect(); for (const [fx, fy] of [[0.98,0.98],[0.02,0.98],[0.98,0.02],[0.5,0.99],[0.99,0.5],[0.01,0.5]]) { const x = r.left + r.width * fx, y = r.top + r.height * fy; const el = document.elementFromPoint(x, y); if (el && el.closest('[data-mk-rij]') === rij && !el.closest('[data-mk-item], .mk-ui')) return { x, y }; } return null; })()`);
    if (p) { await beweeg(p.x, p.y); await muis('mousePressed', p.x, p.y); await muis('mouseReleased', p.x, p.y); await wacht(400); return; }
    await klik(`${sel} [data-mk-item]`);
    await js(`document.activeElement.blur()`);
    await js(`[...document.querySelectorAll('.mk-builder-pad button')].find(b => /^Kolom /.test(b.textContent))?.click()`); await wacht(400);
}
async function shot(naam) { const r = await cdp('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${SP}/${naam}.png`, Buffer.from(r.data, 'base64')); }
const check = (n, v, info = '') => { v ? okN++ : foutN++; console.log((v ? 'OK   ' : 'FOUT ') + n + (info !== '' ? '  — ' + info : '')); };
const A = `[data-mk-blok-nr="1"]`;
const kolommen = () => js(`document.querySelectorAll('${A} [data-mk-rij="kolommen"]').length`);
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
    await wacht(900);
    await js(`document.querySelector('${A}').scrollIntoView({ block: 'center' })`);
    await wacht(300);
    await klik(`${A} [data-mk-rij-nr="1"]`);
    check('Grepen bij een gekozen Kolommen-blok: 3 plussen, 1 breedtegreep, geen greepjes in de kolommen', await tot(`document.querySelectorAll('.mk-kolom-plus').length === 3 && document.querySelectorAll('.mk-kolom-breedte').length === 1 && document.querySelectorAll('.mk-kolom-padding').length === 0`, 8000), await js(`[document.querySelectorAll('.mk-kolom-plus').length, document.querySelectorAll('.mk-kolom-breedte').length, document.querySelectorAll('.mk-kolom-padding').length].join('/')`));
    await shot('t23-1-grepen');

    console.log('\n## Breedte slepen');
    const w0 = await js(`document.querySelector('${A} [data-mk-rij-nr="0"]').getBoundingClientRect().width`);
    const blokW = await js(`(() => { const r = [...document.querySelectorAll('${A} [data-mk-rij]')]; return r[1].getBoundingClientRect().right - r[0].getBoundingClientRect().left; })()`);
    const label = await sleep('.mk-kolom-breedte', blokW * 0.17, 0.2); // niet op de + midden op de lijn
    check('Tijdens slepen: label met de verhouding', /^66 \/ 33 %$/.test(label || ''), label);
    check('Breedte live aangepast (kolom 1 breder)', await tot(`document.querySelector('${A} [data-mk-rij-nr="0"]')?.getBoundingClientRect().width > ${w0} + 50`, 8000), `${w0} → ${await js(`document.querySelector('${A} [data-mk-rij-nr="0"]')?.getBoundingClientRect().width`)}`);

    console.log('\n## Ruimte slepen (band links in kolom 2)');
    // Wachten tot het live voorbeeld van de nieuwe breedte binnen is (de kolommen staan dan stil)
    await tot(`!/is-bezig/.test(document.querySelector('.mk-builder-balk__status').className) && !document.querySelector('${A} .mk-kolommen')?.style.gridTemplateColumns`, 8000);
    await wacht(800);
    await kiesKolom(`${A} [data-mk-rij-nr="1"]`);
    check('Kolom 2 gekozen: ruimtebanden', await tot(`document.querySelectorAll('.mk-ruimteband').length === 4 && document.querySelector('.mk-builder-pad .is-huidig')?.textContent === 'Kolom 2'`, 8000), await js(`document.querySelector('.mk-builder-pad .is-huidig')?.textContent + ' / banden ' + document.querySelectorAll('.mk-ruimteband').length`));
    const links = await js(`(() => { const r = document.querySelector('.mk-ruimteband--links').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await beweeg(links.x, links.y); await muis('mousePressed', links.x, links.y);
    for (let i = 1; i <= 10; i++) { await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: links.x + 5 * i, y: links.y, buttons: 1, button: 'left' }); await wacht(30); }
    const plabel = await js(`document.querySelector('.mk-ruimteband--links .mk-ruimteband__label').textContent`);
    await muis('mouseReleased', links.x + 50, links.y); await wacht(300);
    check('Tijdens slepen: "Links · Normaal"', plabel === 'Links · Normaal', plabel);
    check('Ruimte live (kolom 2: links normaal)', await tot(`document.querySelector('${A} [data-mk-rij-nr="1"]')?.classList.contains('mk-ruimte-links-normaal')`, 8000));
    check('Teller: 2 wijzigingen', (await js(`document.querySelector('[data-actie=opslaan] .mk-builder-teller').textContent`)) === '2');

    console.log('\n## Kolom toevoegen');
    await klik('.mk-kolom-plus:nth-of-type(2)');
    await tot(`!!document.querySelector('.mk-builder-snel--indeling .mk-snel-tegel')`, 5000);
    const tegels = await js(`[...document.querySelectorAll('.mk-builder-snel--indeling .mk-snel-tegel')].map(t => t.textContent)`);
    check('Indeling kiezen: alleen indelingen met 3 kolommen', JSON.stringify(tegels) === JSON.stringify(['33 / 33 / 33', '25 / 50 / 25']), JSON.stringify(tegels));
    await shot('t23-2-indeling');
    await js(`document.querySelector('.mk-builder-snel--indeling .mk-snel-tegel').click()`);
    check('Kolom toegevoegd in het midden, zonder herladen', await tot(`document.querySelectorAll('${A} [data-mk-rij="kolommen"]').length === 3 && /toegevoegd/.test(document.querySelector('.mk-builder-balk__status').textContent)`, 15000), await js(`document.querySelector('.mk-builder-balk__status').textContent`));
    const da = data(1);
    check('Opgeslagen: 3 kolommen, 33-33-33, eerdere breedte/ruimte ook opgeslagen', +da.kolommen === 3 && da.verhouding === '33-33-33' && da.kolommen_2_kolom_ruimte_links === 'normaal' && JSON.stringify(da.kolommen_1_type) === '["titel","tekst"]', JSON.stringify({ n: da.kolommen, v: da.verhouding, r2: da.kolommen_2_kolom_ruimte_links, t1: da.kolommen_1_type }));
    check('Ongedaan maken beschikbaar, teller leeg', (await js(`!document.querySelector('[data-actie=ongedaan]').hidden`)) && (await js(`document.querySelector('[data-actie=opslaan]').disabled`)));
    check('Nieuwe kolom: titel bewerkbaar', await js(`!!document.querySelector('${A} [data-mk-rij-nr="1"] [data-mk-veld="kolommen_1_titel_tekst"].mk-bewerkbaar')`));
    await shot('t23-3-toegevoegd');

    console.log('\n## Inhoud van een kolom');
    await kiesKolom(`${A} [data-mk-rij-nr="1"]`);
    await tot(`document.querySelectorAll('.mk-builder-paneel .mk-inhoud-chip').length > 0`, 8000);
    const chips = await js(`[...document.querySelectorAll('.mk-inhoud-chip')].map(c => c.textContent)`);
    check('Kolommenu: inhoud als knoppen', chips.includes('✓ Titel') && chips.includes('✓ Tekst') && chips.includes('+ Knop'), JSON.stringify(chips));
    await shot('t23-4-inhoud');
    await js(`[...document.querySelectorAll('.mk-inhoud-chip')].find(c => c.textContent === '+ Knop').click()`);
    check('Knop toegevoegd, met voorbeeldtekst', await tot(`!!document.querySelector('${A} [data-mk-rij-nr="1"] [data-mk-soort="link"]')`, 15000), await js(`document.querySelector('${A} [data-mk-rij-nr="1"] [data-mk-soort="link"]')?.textContent`));
    check('Kolommenu weer open met Knop aan', await tot(`[...document.querySelectorAll('.mk-inhoud-chip')].some(c => c.textContent === '✓ Knop')`, 8000));
    // Video: eerst het adres
    await js(`[...document.querySelectorAll('.mk-inhoud-chip')].find(c => c.textContent === '+ Video').click()`);
    check('Video: vraag om de link', await tot(`document.querySelector('.mk-builder-dialoog__titel')?.textContent === 'Video toevoegen'`, 5000));
    await js(`(() => { const i = document.querySelector('.mk-builder-dialoog input'); i.value = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'; document.querySelector('.mk-builder-dialoog form').requestSubmit(); })()`);
    check('Video toegevoegd', await tot(`!!document.querySelector('${A} [data-mk-rij-nr="1"] .mk-kolommen__video')`, 15000));
    check('Kolommenu terug met Video aan', await tot(`[...document.querySelectorAll('.mk-inhoud-chip')].some(c => c.textContent === '✓ Video')`, 8000));
    // Tekst verbergen
    await js(`[...document.querySelectorAll('.mk-inhoud-chip')].find(c => c.textContent === '✓ Tekst').click()`);
    check('Tekst verborgen', await tot(`!document.querySelector('${A} [data-mk-rij-nr="1"] [data-mk-veld="kolommen_1_tekst"]')`, 15000));
    const db = data(1);
    check('Opgeslagen: titel, video en knop; tekst bewaard maar verborgen', JSON.stringify(db.kolommen_1_type) === '["titel","video","knop"]' && !!db.kolommen_1_tekst && /youtube/.test(db.kolommen_1_video || ''), JSON.stringify({ t: db.kolommen_1_type, tekst: db.kolommen_1_tekst, v: db.kolommen_1_video }));

    console.log('\n## Kolom verwijderen');
    await tot(`!!document.querySelector('.mk-rij-weg')`, 8000);
    await js(`document.querySelector('.mk-rij-weg').click()`);
    await tot(`!!document.querySelector('.mk-builder-dialoog')`, 4000);
    check('Eerst een bevestiging', (await js(`document.querySelector('.mk-builder-dialoog__titel').textContent`)) === 'Kolom 2 verwijderen?');
    await js(`document.querySelector('.mk-builder-dialoog [data-antwoord=ja]').click()`);
    check('Kolom verwijderd: weer 2 kolommen', await tot(`document.querySelectorAll('${A} [data-mk-rij="kolommen"]').length === 2`, 15000));
    const dc = data(1);
    check('Opgeslagen: 2 kolommen, 50-50, cijferkolom weer kolom 2', +dc.kolommen === 2 && dc.verhouding === '50-50' && JSON.stringify(dc.kolommen_1_type) === '["cijfer"]', JSON.stringify({ n: dc.kolommen, v: dc.verhouding, t1: dc.kolommen_1_type }));

    console.log('\n## Ongedaan maken');
    await js(`document.querySelector('[data-actie=ongedaan]').click()`);
    await wacht(1000);
    await tot(`document.readyState === 'complete' && !!document.querySelector('.mk-builder-balk')`, 30000);
    await wacht(1200);
    check('Na ongedaan maken: kolom terug (3 kolommen)', +data(1).kolommen === 3 && (await kolommen()) === 3, String(data(1).kolommen));

    console.log('\nJS-fouten:', JSON.stringify(fouten));
    if (fouten.length) foutN++;
    console.log(`Totaal: ${okN} OK, ${foutN} FOUT`);
    await js(`window.onbeforeunload = null`);
} finally { ws?.close(); chrome.kill(); }
