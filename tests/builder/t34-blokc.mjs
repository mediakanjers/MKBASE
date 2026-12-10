// Blok C: bekijken op tablet/mobiel met niet-opgeslagen wijzigingen, sessie verlopen (nieuwe code en
// opnieuw inloggen), geen verbinding, Gelukt met Ongedaan maken, sneltoetsen (?, Delete), tips en
// de eerste keer
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
const SP = process.argv[2];
const S = JSON.parse(readFileSync(`${SP}/t3-state.json`, 'utf8'));
const EDIT = S.url + '?mk_bewerken=1', PORT = 9372;
import { PHP, CHROME } from './omgeving.mjs';
const php = (...a) => execFileSync(PHP, a, { encoding: 'utf8' }).trim();
php(`${SP}/t3-wp.php`, 'inhoud', String(S.page), 'zonderhtml');
php(`${SP}/t3-wp.php`, 'zet', String(S.page), '3', 'kolommen_0_titel_tekst', '"Klantenservicemedewerkers"');
php(`${SP}/t3-wp.php`, 'lock', String(S.page));
const data = (nr) => JSON.parse(php(`${SP}/t3-wp.php`, 'data', String(S.page), String(nr)));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${SP}/chrome-t34`, '--ignore-certificate-errors', '--window-size=1440,1000', 'about:blank'], { stdio: 'ignore' });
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


const toets = async (key, code, vk, modifiers = 0) => { for (const t of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type: t, key, code, windowsVirtualKeyCode: vk, modifiers, text: t === 'keyDown' && key.length === 1 ? key : undefined }); await wacht(250); };
const status = () => js(`document.querySelector('.mk-builder-balk__status').firstChild?.textContent || ''`);
async function typ(sel, tekst) {
    await klik(sel);
    await js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.focus(); document.execCommand('selectAll'); document.execCommand('insertText', false, ${JSON.stringify(tekst)}); el.blur(); })()`);
    await wacht(300);
}
async function kiesSectieNr(nr) {
    for (let i = 0; i < 3; i++) { await js(`document.activeElement?.blur()`); await toets('Escape', 'Escape', 27); }
    await js(`document.querySelector('[data-mk-blok-nr="${nr}"]').scrollIntoView({ block: 'center' })`); await wacht(300);
    const b = await pos(`[data-mk-blok-nr="${nr}"]`);
    await klikXY(b.left + 4, b.top + 4);
}
const ADMIN = S.gebruikers.admin;
try {
    let d; for (let i = 0; i < 50; i++) { await wacht(200); try { d = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); break; } catch {} }
    ws = new WebSocket(d.find((x) => x.type === 'page').webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    ws.onmessage = (m) => { const x = JSON.parse(m.data); if (x.id && pending.has(x.id)) { pending.get(x.id)(x.result); pending.delete(x.id); } else if (x.method === 'Runtime.exceptionThrown') fouten.push(x.params.exceptionDetails.exception?.description?.split('\n')[0]); };
    await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
    const c = S.cookies.admin;
    const zetCookies = async () => {
        await cdp('Network.setCookie', { name: c.logged_in[0], value: c.logged_in[1], domain: 'mkbase.test', path: '/', secure: true, httpOnly: true });
        await cdp('Network.setCookie', { name: c.auth[0], value: c.auth[1], domain: 'mkbase.test', path: '/wp-admin', secure: true, httpOnly: true });
    };
    await zetCookies();
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });

    console.log('\n## Eerste keer (alleen nieuwe gebruikers)');
    php(`${SP}/t3-wp.php`, 'intro', String(ADMIN), '0');
    await cdp('Page.navigate', { url: EDIT });
    await tot(`document.readyState === 'complete' && !!document.querySelector('.mk-builder-balk')`, 40000);
    check('Nieuwe gebruiker: vier tips, 1 van 4', await tot(`/1 van 4/.test(document.querySelector('.mk-intro__stap')?.textContent || '')`, 20000));
    await shot('t34-1-intro');
    await js(`document.querySelector('.mk-intro [data-actie=verder]').click()`); await wacht(200);
    await js(`document.querySelector('.mk-intro [data-actie=verder]').click()`); await wacht(200);
    await js(`document.querySelector('.mk-intro [data-actie=verder]').click()`); await wacht(200);
    check('Stap 4: Betaversie (met Feedback), knop Aan de slag', await js(`document.querySelector('.mk-intro__titel').textContent === 'Betaversie' && /Feedback/.test(document.querySelector('.mk-intro__tekst').textContent) && document.querySelector('.mk-intro [data-actie=verder]').textContent === 'Aan de slag'`));
    await js(`document.querySelector('.mk-intro [data-actie=verder]').click()`); await wacht(800);
    let gezien = ''; for (let i = 0; i < 30 && !gezien; i++) { gezien = php(`${SP}/t3-wp.php`, 'meta', String(ADMIN), 'mkbase_builder_intro_gezien'); if (!gezien) await wacht(1000); }
    check('Daarna weg en onthouden', !(await js(`!!document.querySelector('.mk-intro')`)) && gezien !== '');
    await js(`window.onbeforeunload = null`);
    await cdp('Page.navigate', { url: EDIT });
    await tot(`document.readyState === 'complete' && !!document.querySelector('.mk-builder-balk')`, 40000);
    await wacht(1800);
    check('Tweede keer: geen tips meer', !(await js(`!!document.querySelector('.mk-intro')`)));
    await js(`document.querySelectorAll('.mk-melding-weg').forEach(k => k.click())`);

    console.log('\n## Betaversie');
    check('Balk: label Betaversie naast de titel en knop Feedback', await js(`document.querySelector('.mk-builder-balk .mk-builder-beta__label')?.textContent === 'Beta' && /Betaversie/.test(document.querySelector('.mk-builder-balk .mk-builder-beta').textContent) && !!document.querySelector('.mk-builder-balk .mk-builder-feedback')`));
    check('Leeg paneel: blok betaversie met Feedback geven', await js(`!!document.querySelector('.mk-builder-paneel .mk-paneel-beta [data-actie=feedback]')`));
    await js(`document.querySelector('.mk-builder-balk .mk-builder-feedback').click()`); await wacht(300);
    const fb = await js(`(() => { const a = document.querySelector('.mk-feedback [data-actie=mail]'); const u = decodeURIComponent(a.href); return { naar: a.href.startsWith('mailto:floris@mediakanjers.nl'), screenshot: /schermafbeelding/i.test(u) && /schermafbeelding/i.test(document.querySelector('.mk-feedback').textContent), pagina: u.includes(location.pathname), versie: /Versie: /.test(u) }; })()`);
    check('Feedback: mail aan floris@mediakanjers.nl, vraagt om een schermafbeelding, met pagina en versie', fb.naar && fb.screenshot && fb.pagina && fb.versie, JSON.stringify(fb));
    await shot('t34-0-feedback');
    await toets('Escape', 'Escape', 27);
    check('Esc sluit het', !(await js(`!!document.querySelector('.mk-feedback')`)));

    console.log('\n## Bekijken op tablet en mobiel');
    check('Balk: Desktop, Tablet, Mobiel (Desktop actief)', await js(`[...document.querySelectorAll('.mk-builder-apparaat [data-apparaat]')].map(k => k.dataset.apparaat + (k.classList.contains('is-actief') ? '*' : '')).join() === 'desktop*,tablet,mobiel'`));
    await typ(`${A} [data-mk-rij-nr="0"] [data-mk-item="titel"]`, 'Nog niet opgeslagen');
    await js(`document.querySelector('.mk-builder-apparaat [data-apparaat=tablet]').click()`);
    const tablet = await tot(`(() => { const v = document.querySelector('.mk-builder-mobiel.is-geladen'); return !!v; })()`, 25000);
    const t = await js(`(() => { const f = document.querySelector('.mk-builder-mobiel iframe'); const dd = f.contentDocument; return { breed: dd.documentElement.clientWidth, tekst: dd.body.textContent.includes('Nog niet opgeslagen'), bewerk: !!dd.querySelector('.mk-builder-balk, [contenteditable], .mk-bewerkbaar'), adminbalk: !!dd.getElementById('wpadminbar'), letop: document.querySelector('.mk-builder-mobiel__let-op').textContent }; })()`);
    check('Tablet: 768 breed, mét de niet-opgeslagen tekst, zonder builder', tablet && t.breed === 768 && t.tekst && !t.bewerk && !t.adminbalk && /niet zijn opgeslagen/.test(t.letop), JSON.stringify(t));
    await shot('t34-2-tablet');
    await js(`document.querySelector('.mk-builder-apparaat [data-apparaat=mobiel]').click()`);
    await tot(`document.querySelector('.mk-builder-mobiel.is-geladen') && document.querySelector('.mk-builder-mobiel iframe').contentDocument.documentElement.clientWidth === 390`, 25000);
    check('Mobiel: 390 breed, ook met de tekst', await js(`document.querySelector('.mk-builder-mobiel iframe').contentDocument.body.textContent.includes('Nog niet opgeslagen') && document.querySelector('.mk-builder-apparaat [data-apparaat=mobiel]').classList.contains('is-actief')`));
    await shot('t34-3-mobiel');
    await js(`document.querySelector('.mk-builder-apparaat [data-apparaat=desktop]').click()`); await wacht(400);
    check('Desktop: venster dicht, niets opgeslagen', !(await js(`!!document.querySelector('.mk-builder-mobiel')`)) && data(1).kolommen_0_titel_tekst === 'Blok A' && (await js(`document.querySelector('[data-actie=opslaan] .mk-builder-teller').textContent`)) === '1');

    console.log('\n## Beveiligingscode verlopen');
    await js(`mkBuilder.nonce = 'ongeldig00'`);
    await toets('s', 'KeyS', 83, 2);
    check('Opslaan met een verlopen code: stil een nieuwe, opgeslagen', await tot(`document.querySelector('.mk-builder-balk__status').firstChild?.textContent === 'Opgeslagen'`, 45000) && data(1).kolommen_0_titel_tekst === 'Nog niet opgeslagen', await status());
    check('Gelukt: groene melding met Ongedaan maken', await js(`!!document.querySelector('.mk-builder-balk__status .mk-builder-balk__status-actie')`));

    console.log('\n## Uitgelogd');
    await typ(`${A} [data-mk-rij-nr="0"] [data-mk-item="titel"]`, 'Na inloggen');
    await cdp('Network.deleteCookies', { name: c.logged_in[0], domain: 'mkbase.test', path: '/' });
    await cdp('Network.deleteCookies', { name: c.auth[0], domain: 'mkbase.test', path: '/wp-admin' });
    await toets('s', 'KeyS', 83, 2);
    check('Inlogvenster van WordPress, melding in gewone taal', await tot(`(() => { const w = document.getElementById('wp-auth-check-wrap'); return w && !w.classList.contains('hidden'); })()`, 45000) && /uitgelogd/.test(await status()), await status());
    await shot('t34-4-uitgelogd');
    check('Wijziging staat nog klaar', (await js(`document.querySelector('[data-actie=opslaan] .mk-builder-teller').textContent`)) === '1');
    await zetCookies(); // "ingelogd" in het venster
    await js(`document.querySelector('#wp-auth-check-wrap .wp-auth-check-close').click()`);
    check('Na inloggen: gewoon opgeslagen', await tot(`document.querySelector('.mk-builder-balk__status').firstChild?.textContent === 'Opgeslagen'`, 45000) && data(1).kolommen_0_titel_tekst === 'Na inloggen', await status());

    console.log('\n## Geen verbinding');
    await typ(`${A} [data-mk-rij-nr="0"] [data-mk-item="titel"]`, 'Offline');
    await cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await toets('s', 'KeyS', 83, 2);
    check('Geen verbinding: melding in gewone taal, wijziging blijft', await tot(`/Geen verbinding/.test(document.querySelector('.mk-builder-balk__status').textContent)`, 30000) && (await js(`document.querySelector('[data-actie=opslaan] .mk-builder-teller').textContent`)) === '1', await status());
    await cdp('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await js(`document.querySelector('[data-actie=annuleren]').click()`); await wacht(400);

    console.log('\n## Sneltoetsen');
    await js(`document.activeElement?.blur()`);
    await toets('?', 'Slash', 191, 8);
    check('? toont het overzicht (7 sneltoetsen)', await tot(`document.querySelectorAll('.mk-sneltoetsen dt').length === 7`, 3000));
    await shot('t34-5-sneltoetsen');
    await toets('Escape', 'Escape', 27);
    check('Esc sluit het', !(await js(`!!document.querySelector('.mk-sneltoetsen')`)));
    await klik(`${B} [data-mk-rij-nr="0"] [data-mk-item="knop"]`, 0.5, 0.5);
    await js(`document.activeElement?.blur()`); await wacht(300);
    check('Knop gekozen', /Knop$/.test(await pad()), await pad());
    await toets('Delete', 'Delete', 46);
    check('Delete: knop weggehaald (opgeslagen, ongedaan te maken)', await tot(`!document.querySelector('${B} [data-mk-rij-nr="0"] [data-mk-item="knop"]')`, 45000) && !data(3).kolommen_0_type.includes('knop'), JSON.stringify(data(3).kolommen_0_type));

    console.log('\n## Tips');
    await kiesSectieNr(3);
    check('Kop met een lang woord: oranje tip in het paneel', await tot(`/Lang woord in een kop/.test(document.querySelector('.mk-builder-paneel .mk-paneel-tips')?.textContent || '')`, 30000));
    await shot('t34-6-tip');
    await js(`document.querySelector('.mk-builder-paneel__tabs [data-tab=structuur]').click()`); await wacht(300);
    check('Structuur: oranje stip bij die sectie', await js(`[...document.querySelectorAll('.mk-structuur__rij--sectie')].filter(r => r.querySelector('.mk-structuur__tip')).map(r => r.querySelector('small').textContent).join() === 'Klantenservicemedewerkers'`));
    await js(`document.querySelector('.mk-builder-paneel__tabs [data-tab=instellingen]').click()`);

    console.log('\nJS-fouten:', JSON.stringify(fouten));
    if (fouten.length) foutN++;
    console.log(`Totaal: ${okN} OK, ${foutN} FOUT`);
    await js(`localStorage.removeItem('mkBuilderTab')`);
    await js(`window.onbeforeunload = null`);
} finally { php(`${SP}/t3-wp.php`, 'intro', String(ADMIN), '1'); ws?.close(); chrome.kill(); }
