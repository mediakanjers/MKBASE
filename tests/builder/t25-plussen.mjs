// Kolom verwijderen met de prullenbak op de kolom; + tussen secties voegt direct op die plek toe
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
const SP = process.argv[2];
const S = JSON.parse(readFileSync(`${SP}/t3-state.json`, 'utf8'));
const EDIT = S.url + '?mk_bewerken=1', PORT = 9366;
import { PHP, CHROME, WP_LOAD } from './omgeving.mjs';
const php = (...a) => execFileSync(PHP, a, { encoding: 'utf8' }).trim();
php(`${SP}/t3-wp.php`, 'inhoud', String(S.page), 'zonderhtml');
php(`${SP}/t3-wp.php`, 'lock', String(S.page));
const data = (nr) => JSON.parse(php(`${SP}/t3-wp.php`, 'data', String(S.page), String(nr)));
const namen = () => JSON.parse(php(`${SP}/t3-wp.php`, 'namen', String(S.page)));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${SP}/chrome-t25`, '--ignore-certificate-errors', '--window-size=1400,1000', 'about:blank'], { stdio: 'ignore' });
const wacht = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pending = new Map(); const fouten = []; let okN = 0, foutN = 0;
const cdp = (m, p = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const js = async (e) => { const r = await cdp('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) console.log('  JS-fout in test:', r.exceptionDetails.exception?.description?.split('\n')[0]); return r.result?.value; };
async function tot(e, ms = 15000) { for (let t = 0; t < ms; t += 100) { if (await js(e)) return true; await wacht(100); } return false; }
async function beweeg(x, y) { await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); }
async function klikXY(x, y) { await beweeg(x, y); for (const t of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type: t, x, y, button: 'left', clickCount: 1 }); await wacht(400); }
async function pos(sel) { return js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el || el.hidden) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`); }
async function klik(sel) { await js(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({ block: 'center' })`); await wacht(150); const p = await pos(sel); await klikXY(p.x, p.y); }
// Een kolom kiezen: klik op een plek in de kolom waar geen onderdeel staat
async function kiesKolom(sel) { const p = await js(`(() => { const rij = document.querySelector(${JSON.stringify(sel)}); rij.scrollIntoView({block:'center'}); const r = rij.getBoundingClientRect(); for (const [fx, fy] of [[0.98,0.98],[0.02,0.98],[0.98,0.02],[0.5,0.99],[0.99,0.5],[0.01,0.5]]) { const x = r.left + r.width * fx, y = r.top + r.height * fy; const el = document.elementFromPoint(x, y); if (el && el.closest('[data-mk-rij]') === rij && !el.closest('[data-mk-item], .mk-ui')) return { x, y }; } return { x: r.left + 2, y: r.bottom - 2 }; })()`); await klikXY(p.x, p.y); }
async function esc() { await js(`document.activeElement && document.activeElement.blur && document.activeElement.blur()`); for (const t of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type: t, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await wacht(250); }
async function shot(naam) { const r = await cdp('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${SP}/${naam}.png`, Buffer.from(r.data, 'base64')); }
const check = (n, v, info = '') => { v ? okN++ : foutN++; console.log((v ? 'OK   ' : 'FOUT ') + n + (info !== '' ? '  — ' + info : '')); };
const A = `[data-mk-blok-nr="1"]`;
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

    const P = '.mk-builder-paneel';
    const paneelKnop = (actie) => js(`(() => { const k = document.querySelector('${P} [data-actie=${actie}]'); return k ? { tekst: k.textContent.trim(), uit: k.disabled } : null; })()`);
    console.log('\n## Onderdelen in een kolom: in het paneel');
    await klik(`${A} [data-mk-rij-nr="0"] [data-mk-item="tekst"]`);
    check('Klik op de tekst: Weghalen en Onderdeel toevoegen in het paneel; niets op de tekst zelf', !!(await paneelKnop('item-weg')) && !!(await paneelKnop('item-toevoegen')) && !(await js(`!!document.querySelector('.mk-builder-zweefknop--itemweg, .mk-builder-zweefknop--itemplus')`)));
    await shot('t25-0-onderdeel');
    await js(`document.querySelector('${P} [data-actie=item-weg]').click()`);
    check('Tekst weggehaald (zonder vraag, meteen opgeslagen)', await tot(`!document.querySelector('${A} [data-mk-rij-nr="0"] [data-mk-item="tekst"]')`, 15000) && JSON.stringify(data(1).kolommen_0_type) === '["titel","knop"]', JSON.stringify(data(1).kolommen_0_type));
    check('Onderdeel weg: het paneel gaat naar de kolom', await tot(`!!document.querySelector('${P} .mk-builder-snel--rij')`, 8000));
    await wacht(500);
    await klik(`${A} [data-mk-rij-nr="0"] [data-mk-item="titel"]`);
    await js(`document.activeElement.blur()`);
    await js(`document.querySelector('${P} [data-actie=item-toevoegen]').click()`);
    await tot(`document.querySelectorAll('${P} .mk-builder-snel--item .mk-inhoud-chip').length > 0`, 8000);
    const opties = await js(`[...document.querySelectorAll('${P} .mk-builder-snel--item .mk-inhoud-chip')].map(c => c.textContent)`);
    check('Onderdeel toevoegen bij de titel: alleen wat er nog niet in staat', opties.includes('+ Tekst') && !opties.includes('+ Titel') && !opties.includes('+ Knop'), JSON.stringify(opties));
    await shot('t25-0b-toevoegen');
    await js(`[...document.querySelectorAll('${P} .mk-builder-snel--item .mk-inhoud-chip')].find(c => c.textContent === '+ Tekst').click()`);
    check('Tekst terug, met de oude inhoud', await tot(`!!document.querySelector('${A} [data-mk-rij-nr="0"] [data-mk-item="tekst"]')`, 15000) && /team/.test(data(1).kolommen_0_tekst || ''), data(1).kolommen_0_tekst);
    await wacht(500);

    console.log('\n## Onderdeel verplaatsen in de kolom');
    const volg = () => js(`[...document.querySelectorAll('${A} [data-mk-rij-nr="0"] [data-mk-item]')].map(e => e.dataset.mkItem).join(',')`);
    check('Startvolgorde: titel, tekst, knop', (await volg()) === 'titel,tekst,knop', await volg());
    await klik(`${A} [data-mk-rij-nr="0"] [data-mk-item="knop"]`);
    await js(`document.activeElement.blur()`);
    check('Knop (onderaan): Omlaag uit, Omhoog aan', (await paneelKnop('item-omlaag'))?.uit === true && (await paneelKnop('item-omhoog'))?.uit === false);
    await js(`document.querySelector('${P} [data-actie=item-omhoog]').click()`);
    await tot(`[...document.querySelectorAll('${A} [data-mk-rij-nr="0"] [data-mk-item]')].map(e => e.dataset.mkItem).join(',') === 'titel,knop,tekst'`, 15000);
    await tot(`document.querySelector('${P} [data-actie=item-omhoog]') && !document.querySelector('${P} [data-actie=item-omhoog]').disabled`, 8000);
    await js(`document.querySelector('${P} [data-actie=item-omhoog]').click()`);
    check('Twee keer Omhoog: knop bovenaan', await tot(`[...document.querySelectorAll('${A} [data-mk-rij-nr="0"] [data-mk-item]')].map(e => e.dataset.mkItem).join(',') === 'knop,titel,tekst'`, 15000), await volg());
    await tot(`/Verplaatst in de kolom/.test(document.querySelector('.mk-builder-balk__status').textContent)`, 15000);
    await wacht(400);
    check('Opgeslagen: eigen volgorde, onderdelen gelijk', (data(1).kolommen_0_volgorde || '').startsWith('knop,titel,tekst') && JSON.stringify(data(1).kolommen_0_type) === '["titel","tekst","knop"]' && (await volg()) === 'knop,titel,tekst', JSON.stringify({ v: data(1).kolommen_0_volgorde, t: data(1).kolommen_0_type, dom: await volg() }));
    check('Knop blijft gekozen, nu bovenaan (Omhoog uit)', (await paneelKnop('item-omhoog'))?.uit === true);
    await wacht(500);

    console.log('\n## Kolom verwijderen');
    await klik(`${A} [data-mk-rij-nr="1"] [data-mk-item]`);
    await js(`document.activeElement.blur()`);
    check('Enige onderdeel van kolom 2: knop "Kolom 2 verwijderen" in het paneel', (await paneelKnop('item-weg'))?.tekst === 'Kolom 2 verwijderen', JSON.stringify(await paneelKnop('item-weg')));
    await js(`document.querySelector('${P} [data-actie=item-weg]').click()`);
    check('Eerst een bevestiging voor de hele kolom', await tot(`document.querySelector('.mk-builder-dialoog__titel')?.textContent === 'Kolom 2 verwijderen?'`, 4000));
    await js(`document.querySelector('.mk-builder-dialoog [data-antwoord=nee]')?.click()`); await wacht(400);
    await kiesKolom(`${A} [data-mk-rij-nr="1"]`);
    await tot(`!!document.querySelector('${P} .mk-builder-snel--rij .mk-builder-snel__kop .mk-rij-weg')`, 8000);
    const prul = await pos(`${P} .mk-builder-snel--rij .mk-builder-snel__kop .mk-rij-weg`);
    check('Kolom 2 gekozen: prullenbak bovenin het paneel', !!prul && (await js(`document.querySelector('.mk-builder-snel--rij .mk-rij-weg').getAttribute('data-tip')`)) === 'Kolom 2 verwijderen');
    await shot('t25-1-prullenbak');
    await klikXY(prul.x, prul.y);
    check('Bevestiging gevraagd', await tot(`document.querySelector('.mk-builder-dialoog__titel')?.textContent === 'Kolom 2 verwijderen?'`, 4000));
    await js(`document.querySelector('.mk-builder-dialoog [data-antwoord=ja]').click()`);
    check('Kolom weg, blok met 1 kolom (100%)', await tot(`document.querySelectorAll('${A} [data-mk-rij="kolommen"]').length === 1`, 15000) && data(1).verhouding === '100', data(1).verhouding);
    await wacht(600);
    const k1 = await js(`(() => { const r = document.querySelector('${A} [data-mk-rij-nr="0"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await kiesKolom(`${A} [data-mk-rij-nr="0"]`);
    await tot(`document.querySelectorAll('${P} .mk-builder-snel--rij .mk-snel-veld').length > 0`, 8000);
    check('Laatste kolom gekozen: geen prullenbak in het paneel', (await js(`document.querySelector('.mk-builder-pad .is-huidig')?.textContent`)) === 'Kolom 1' && !(await js(`!!document.querySelector('.mk-builder-snel--rij .mk-rij-weg')`)), await js(`document.querySelector('.mk-builder-pad .is-huidig')?.textContent`));
    { const h = await js(`(() => { const r = document.querySelector('${A}').getBoundingClientRect(); return { x: r.left + 4, y: r.top + 4 }; })()`); await klikXY(h.x, h.y); }

    console.log('\n## + tussen secties');
    const voor = namen();
    await beweeg(k1.x, k1.y + 3); await wacht(400);
    const onder = await js(`(() => { const k = [...document.querySelectorAll('.mk-sectie-plus')].find(b => b.getAttribute('data-plek') === '2'); if (!k) return null; const r = k.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    check('Gekozen sectie: + boven en onder', (await js(`[...document.querySelectorAll('.mk-sectie-plus')].map(b => b.getAttribute('data-plek')).join(',')`)) === '1,2' && !!onder);
    await beweeg(onder.x, onder.y); await wacht(300);
    await shot('t25-2-sectieplus');
    await klikXY(onder.x, onder.y);
    check('Paneel Blok toevoegen, plek = waar je op + klikte', await tot(`document.querySelector('.mk-toevoegen__plek select')?.value === '2'`, 4000), await js(`document.querySelector('.mk-toevoegen__plek select')?.value`));
    await tot(`!!document.querySelector('.mk-toevoeg-kaart[data-naam="mk/kolommen"]')`, 4000);
    await js(`document.querySelector('.mk-toevoeg-kaart[data-naam="mk/kolommen"]').click()`);
    await wacht(1000);
    await tot(`document.readyState === 'complete' && !!document.querySelector('.mk-builder-balk')`, 30000);
    await wacht(1200);
    const na = namen();
    check('Nieuw Kolommen-blok direct onder de gekozen sectie (plek 3)', na.length === voor.length + 1 && na[2].startsWith('mk/kolommen'), JSON.stringify(na));
    // Eenmalig blok via de +: waarschuwing blijft
    const b0 = await js(`(() => { const r = document.querySelector('[data-mk-blok-nr="2"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 60) }; })()`);
    await beweeg(b0.x - 4, b0.y); await beweeg(b0.x, b0.y); await wacht(500);
    const boven = await js(`(() => { const k = document.querySelector('.mk-sectie-plus'); const r = k.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await klikXY(boven.x, boven.y);
    await tot(`!!document.querySelector('.mk-toevoeg-kaart[data-naam="mk/breadcrumbs"]')`, 4000);
    await js(`document.querySelector('.mk-toevoeg-kaart[data-naam="mk/breadcrumbs"]').click()`);
    check('Kruimelpad via de +: waarschuwing "staat al op deze pagina"', await tot(`/staat al op deze pagina/.test(document.querySelector('.mk-builder-dialoog__titel')?.textContent || '')`, 4000));
    await js(`document.querySelector('.mk-builder-dialoog [data-antwoord=nee]').click()`);
    await js(`document.querySelector('.mk-builder-snel--toevoegen [data-actie=sluiten]').click()`);

    console.log('\nJS-fouten:', JSON.stringify(fouten));
    if (fouten.length) foutN++;
    console.log(`Totaal: ${okN} OK, ${foutN} FOUT`);
    await js(`window.onbeforeunload = null`);
} finally { ws?.close(); chrome.kill(); }
