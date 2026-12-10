// Ongedaan maken, mobiel voorbeeld, berichten kiezen, waarschuwing bij eenmalige blokken
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
const SP = process.argv[2];
const S = JSON.parse(readFileSync(`${SP}/t3-state.json`, 'utf8'));
const EDIT = S.url + '?mk_bewerken=1', PORT = 9354;
import { PHP, CHROME, WP_LOAD } from './omgeving.mjs';
const php = (...a) => execFileSync(PHP, a, { encoding: 'utf8' });
const HASH0 = php(`${SP}/loop-inhoud.php`, String(S.page), String(S.gebruikers.admin));
const data = (nr) => JSON.parse(php(`${SP}/t3-wp.php`, 'data', String(S.page), String(nr)));
const hash = () => php(`${SP}/t3-wp.php`, 'hash', String(S.page));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${SP}/chrome-t14`, '--ignore-certificate-errors', '--window-size=1400,1000', 'about:blank'], { stdio: 'ignore' });
const wacht = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pending = new Map(); const fouten = []; let okN = 0, foutN = 0;
const cdp = (m, p = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const js = async (e) => { const r = await cdp('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) console.log('JS-fout in test:', r.exceptionDetails.exception?.description?.split('\n')[0]); return r.result?.value; };
async function tot(e, ms = 15000) { for (let t = 0; t < ms; t += 150) { if (await js(e)) return true; await wacht(150); } return false; }
async function punt(sel) { return js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; el.scrollIntoView({block:'center'}); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`); }
async function klik(sel) { const p = await punt(sel); if (!p || (p.x === 0 && p.y === 0)) { console.log('  (niet gevonden: ' + sel + ')'); return; } await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y }); for (const t of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type: t, x: p.x, y: p.y, button: 'left', clickCount: 1 }); await wacht(300); }
async function shot(naam) { const r = await cdp('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${SP}/${naam}.png`, Buffer.from(r.data, 'base64')); }
const check = (n, v, info = '') => { v ? okN++ : foutN++; console.log((v ? 'OK   ' : 'FOUT ') + n + (info !== '' ? '  — ' + info : '')); };
async function laad() { await cdp('Page.navigate', { url: EDIT }); await tot(`document.readyState === 'complete' && !!document.querySelector('.mk-builder-balk')`, 40000); await wacht(900); }
const blokSel = (naam) => `[data-mk-blok-naam="${naam}"][data-mk-blok-nr]`;
// Een sectie kiezen: klik in de hoek van het blok (niet op een kolom of onderdeel)
async function kiesSectie(sel) { const p = await js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.scrollIntoView({block:'center'}); const r = el.getBoundingClientRect(); return { x: r.left + 4, y: r.top + 4 }; })()`); for (const t of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type: t, x: p.x, y: p.y, button: 'left', clickCount: 1 }); await wacht(300); }
async function esc() { await js(`document.activeElement && document.activeElement.blur && document.activeElement.blur()`); for (const t of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type: t, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await wacht(250); }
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
    await laad();

    console.log('\n## Ongedaan maken: tekst (niet opgeslagen)');
    const ONG = '.mk-builder-balk [data-actie="ongedaan"]';
    check('Knop ongedaan eerst verborgen', await js(`document.querySelector('${ONG}').hidden`));
    const titelSel = `${blokSel('mk/kolommen')} [data-mk-veld="kolommen_0_titel_tekst"]`;
    const oudeTitel = await js(`document.querySelector('${titelSel}').textContent`);
    await klik(titelSel);
    await cdp('Input.insertText', { text: ' extra' });
    await klik('.mk-builder-balk__titel'); // veld verlaten
    check('Na typen: knop ongedaan zichtbaar, 1 wijziging', !(await js(`document.querySelector('${ONG}').hidden`)) && (await js(`document.querySelector('[data-actie=opslaan] .mk-builder-teller').textContent`)) === '1');
    await klik(ONG);
    check('Ongedaan: tekst terug, geen wijzigingen', (await js(`document.querySelector('${titelSel}').textContent`)) === oudeTitel && (await js(`document.querySelector('[data-actie=opslaan]').disabled`)), await js(`document.querySelector('${titelSel}').textContent`));
    check('Daarna niets meer om ongedaan te maken', await js(`document.querySelector('${ONG}').hidden`));

    console.log('\n## Ongedaan maken: snelle keuze');
    await kiesSectie(blokSel('mk/kolommen'));
    await tot(`!!document.querySelector('.mk-builder-paneel .mk-builder-snel .mk-snel-tegel')`);
    const oudeVerh = await js(`document.querySelector('.mk-snel-tegel.is-actief')?.textContent`);
    await js(`[...document.querySelectorAll('.mk-snel-tegel')].find(t => !t.classList.contains('is-actief')).click()`);
    await wacht(1500);
    check('Snelle keuze telt als wijziging', (await js(`document.querySelector('[data-actie=opslaan] .mk-builder-teller').textContent`)) === '1');
    await klik(ONG);
    await tot(`document.querySelector('[data-actie=opslaan]').disabled && document.querySelector('.mk-snel-tegel.is-actief')?.textContent === ${JSON.stringify(oudeVerh)}`, 8000);
    check('Ongedaan: snelle keuze weg, menu toont oude verhouding', (await js(`document.querySelector('[data-actie=opslaan]').disabled`)) && (await js(`document.querySelector('.mk-snel-tegel.is-actief')?.textContent`)) === oudeVerh, await js(`document.querySelector('.mk-snel-tegel.is-actief')?.textContent`));
    await esc();
    check('Esc: niets gekozen, paneel leeg', !(await js(`!!document.querySelector('.mk-builder-snel')`)) && !(await js(`!!document.querySelector('.mk-blok-geselecteerd')`)));

    console.log('\n## Ongedaan maken: opgeslagen wijziging (server)');
    await klik(titelSel);
    await cdp('Input.insertText', { text: ' bewaard' });
    console.log('  voor opslaan:', await js(`JSON.stringify({ teller: document.querySelector('[data-actie=opslaan] .mk-builder-teller').textContent, titel: document.querySelector('${titelSel}').textContent, actief: document.activeElement.className, status: document.querySelector('.mk-builder-balk__status').textContent })`));
    await klik('.mk-builder-balk [data-actie=opslaan]');
    await tot(`document.querySelector('.mk-builder-balk__status').firstChild?.textContent === 'Opgeslagen'`);
    console.log('  na opslaan:', await js(`document.querySelector('.mk-builder-balk__status').textContent`));
    check('Opgeslagen in database', String(data(2).kolommen_0_titel_tekst).includes(' bewaard'), data(2).kolommen_0_titel_tekst);
    check('Na opslaan: knop ongedaan zichtbaar (stap op de server)', !(await js(`document.querySelector('${ONG}').hidden`)));
    await klik(ONG);
    await tot(`performance.getEntriesByType('navigation')[0] && document.readyState === 'complete' && !!document.querySelector('.mk-builder-balk') && !window.__oud`, 20000);
    await wacht(1500);
    check('Server-ongedaan: database terug zoals bij de start', hash() === HASH0, data(2).kolommen_0_titel_tekst);
    check('Tekst op de pagina terug', (await js(`document.querySelector('${titelSel}').textContent`)) === oudeTitel);

    console.log('\n## Bekijken op mobiel');
    await klik('.mk-builder-balk [data-actie=mobiel]');
    const geladen = await tot(`(() => { const f = document.querySelector('.mk-builder-mobiel iframe'); return f && f.contentDocument && f.contentDocument.readyState === 'complete' && f.contentDocument.body && f.contentDocument.body.children.length > 0; })()`, 25000);
    await wacht(800);
    const mob = await js(`(() => { const f = document.querySelector('.mk-builder-mobiel iframe'); const dd = f.contentDocument; return { breed: dd.documentElement.clientWidth, adminbalk: !!dd.getElementById('wpadminbar'), knop: !!dd.querySelector('.mk-live-knop'), bewerk: !!dd.querySelector('.mk-builder-balk') }; })()`);
    check('Mobiel venster laadt de pagina', geladen);
    check('390px breed, zonder beheerbalk, knop of bewerkbalk', mob && mob.breed <= 390 && !mob.adminbalk && !mob.knop && !mob.bewerk, JSON.stringify(mob));
    await shot('t14-1-mobiel');
    await js(`document.querySelector('.mk-builder-mobiel [data-actie=sluit]').click()`);
    await wacht(400);
    check('Mobiel venster sluit', !(await js(`!!document.querySelector('.mk-builder-mobiel')`)));

    console.log('\n## Berichten kiezen');
    const kaarten = () => js(`document.querySelectorAll('${blokSel('mk/loop')} [data-mk-bericht]').length`);
    const n0 = await kaarten();
    check('Kaarten gemarkeerd met bericht-id', n0 >= 3, String(n0));
    await klik(blokSel('mk/loop') + ' .mk-loop__title');
    check('Knop Berichten kiezen in het paneel', !(await js(`document.querySelector('.mk-builder-paneel [data-actie=berichten]').hidden`)));
    await klik('.mk-builder-paneel [data-actie=berichten]');
    await tot(`!!document.querySelector('.mk-builder-snel--berichten .mk-snel-segment')`);
    check('Staat op automatisch', await js(`document.querySelector('.mk-builder-snel--berichten .mk-snel-segment button.is-actief')?.textContent === 'Nieuwste automatisch'`));
    await js(`[...document.querySelectorAll('.mk-builder-snel--berichten .mk-snel-segment button')][1].click()`);
    await tot(`document.querySelectorAll('.mk-berichten__item').length > 0`);
    await wacht(1200);
    const items = await js(`document.querySelectorAll('.mk-berichten__item').length`);
    check('Zelf kiezen: begint met de getoonde berichten', items === n0, `${items} van ${n0}`);
    await tot(`document.querySelectorAll('.mk-berichten__resultaat').length > 0`);
    await shot('t14-2-berichten');
    // Volgorde: eerste omlaag
    const eerste = await js(`document.querySelector('.mk-berichten__item strong').textContent`);
    await js(`document.querySelector('.mk-berichten__item [data-doe=neer]').click()`);
    await tot(`document.querySelectorAll('${blokSel('mk/loop')} .mk-loop__title')[1]?.textContent === ${JSON.stringify(eerste)}`, 8000);
    check('Volgorde gewijzigd, live op de pagina', (await js(`document.querySelectorAll('${blokSel('mk/loop')} .mk-loop__title')[1]?.textContent`)) === eerste, await js(`[...document.querySelectorAll('${blokSel('mk/loop')} .mk-loop__title')].map(t=>t.textContent).join(' | ')`));
    // Weghalen
    await js(`[...document.querySelectorAll('.mk-berichten__item [data-doe=weg]')].pop().click()`);
    await tot(`document.querySelectorAll('${blokSel('mk/loop')} [data-mk-bericht]').length === ${n0 - 1}`, 10000);
    check('Bericht weghalen: één kaart minder', (await kaarten()) === n0 - 1, String(await kaarten()));
    await js(`document.querySelector('.mk-builder-snel--berichten .mk-builder-snel__terug').click()`); await wacht(300);
    check('Terug: berichten dicht, weer de instellingen van de sectie', !(await js(`!!document.querySelector('.mk-builder-snel--berichten')`)) && (await js(`!!document.querySelector('.mk-builder-paneel .mk-builder-snel')`)));

    console.log('\n## Niet tonen op een kaart');
    console.log('  kaartknoppen:', await js(`document.querySelectorAll('[data-mk-bericht] > .mk-builder-kaartknop').length`), 'kaarten:', await kaarten());
    const kaartSel = `${blokSel('mk/loop')} [data-mk-bericht]`;
    const p = await punt(kaartSel);
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
    await wacht(300);
    check('Knop Niet tonen zichtbaar bij hover', (await js(`getComputedStyle(document.querySelector('${kaartSel} .mk-builder-kaartknop')).opacity`)) === '1');
    await shot('t14-3-niet-tonen');
    const href0 = await js('location.href');
    await klik(`${kaartSel} .mk-builder-kaartknop`);
    await tot(`document.querySelectorAll('${blokSel('mk/loop')} [data-mk-bericht]').length === ${n0 - 2}`, 10000);
    check('Kaart verdwenen, pagina niet weggenavigeerd', (await kaarten()) === n0 - 2 && (await js('location.href')) === href0, String(await kaarten()));
    await klik('.mk-builder-balk [data-actie=opslaan]');
    await tot(`document.querySelector('.mk-builder-balk__status').firstChild?.textContent === 'Opgeslagen'`);
    const bo = data(1).bericht_object;
    check('Opgeslagen als vaste lijst in de database', Array.isArray(bo) && bo.length === n0 - 2, JSON.stringify(bo));

    console.log('\n## Waarschuwing bij een blok dat er al staat');
    await klik('.mk-builder-balk [data-actie=toevoegen]');
    await tot(`!!document.querySelector('.mk-toevoeg-kaart')`);
    const al = await js(`[...document.querySelectorAll('.mk-toevoeg-kaart')].filter(k => k.querySelector('.mk-toevoeg-kaart__al')).map(k => k.dataset.naam)`);
    check('Kruimelpad gemarkeerd als "Staat al op de pagina"', al.includes('mk/breadcrumbs') && !al.includes('mk/kolommen'), JSON.stringify(al));
    await shot('t14-4-al-op-pagina');
    await klik('.mk-toevoeg-kaart[data-naam="mk/breadcrumbs"]');
    await tot(`!!document.querySelector('.mk-builder-dialoog')`, 4000);
    check('Waarschuwing verschijnt', (await js(`document.querySelector('.mk-builder-dialoog__titel')?.textContent`) || '').includes('staat al op deze pagina'));
    await shot('t14-5-waarschuwing');
    await js(`document.querySelector('.mk-builder-dialoog [data-antwoord=nee]').click()`);
    await wacht(400);
    check('Ander blok kiezen: paneel blijft open', await js(`!!document.querySelector('.mk-builder-snel--toevoegen')`));
    await js(`document.querySelector('.mk-builder-snel--toevoegen [data-actie=sluiten]').click()`);
    await wacht(300);
    check('Sluiten: paneel en lijn weg', await js(`!document.querySelector('.mk-builder-snel--toevoegen') && document.querySelector('.mk-builder-lijn').hidden`));

    console.log('\nJS-fouten:', JSON.stringify(fouten));
    if (fouten.length) foutN++;
    console.log(`Totaal: ${okN} OK, ${foutN} FOUT`);
    await js(`window.onbeforeunload = null`);
} finally { ws?.close(); chrome.kill(); }
