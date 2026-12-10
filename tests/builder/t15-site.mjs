// Header, footer en menu: kader, Menu bewerken, Website-instellingen, rechten
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
const SP = process.argv[2];
const S = JSON.parse(readFileSync(`${SP}/t3-state.json`, 'utf8'));
const EDIT = S.url + '?mk_bewerken=1', PORT = 9355;
import { PHP, CHROME, WP_LOAD } from './omgeving.mjs';
const php = (...a) => execFileSync(PHP, a, { encoding: 'utf8' });
php(`${SP}/loop-inhoud.php`, String(S.page), String(S.gebruikers.admin));
const menu = (naam) => JSON.parse(php(`${SP}/menu-backup.php`, 'toon', naam));
const optie = (n) => JSON.parse(php(`${SP}/menu-backup.php`, 'optie', n));
php(`${SP}/menu-backup.php`, 'bewaar', `${SP}/menu-backup.json`); // eerst zelf een back-up: herstel gebruikt die
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${SP}/chrome-t15`, '--ignore-certificate-errors', '--window-size=1400,1000', 'about:blank'], { stdio: 'ignore' });
const wacht = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pending = new Map(); const fouten = []; let okN = 0, foutN = 0;
const cdp = (m, p = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const js = async (e) => { const r = await cdp('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) console.log('  JS-fout in test:', r.exceptionDetails.exception?.description?.split('\n')[0]); return r.result?.value; };
async function tot(e, ms = 15000) { for (let t = 0; t < ms; t += 150) { if (await js(e)) return true; await wacht(150); } return false; }
async function punt(sel) { return js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; el.scrollIntoView({block:'center'}); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`); }
async function klik(sel) { const p = await punt(sel); if (!p || (p.x === 0 && p.y === 0)) { console.log('  (niet gevonden: ' + sel + ')'); return; } await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y }); for (const t of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type: t, x: p.x, y: p.y, button: 'left', clickCount: 1 }); await wacht(300); }
async function shot(naam) { const r = await cdp('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${SP}/${naam}.png`, Buffer.from(r.data, 'base64')); }
const check = (n, v, info = '') => { v ? okN++ : foutN++; console.log((v ? 'OK   ' : 'FOUT ') + n + (info !== '' ? '  — ' + info : '')); };
async function zetCookies(rol) {
    await cdp('Network.clearBrowserCookies');
    const c = S.cookies[rol];
    await cdp('Network.setCookie', { name: c.logged_in[0], value: c.logged_in[1], domain: 'mkbase.test', path: '/', secure: true, httpOnly: true });
    await cdp('Network.setCookie', { name: c.auth[0], value: c.auth[1], domain: 'mkbase.test', path: '/wp-admin', secure: true, httpOnly: true });
}
async function laad() { await cdp('Page.navigate', { url: EDIT }); await tot(`document.readyState === 'complete' && !!document.querySelector('.mk-builder-balk')`, 40000); await wacht(900); }
const menu0 = menu('Hoofdmenu');
const tel0 = optie('telefoon');
try {
    let d; for (let i = 0; i < 50; i++) { await wacht(200); try { d = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); break; } catch {} }
    ws = new WebSocket(d.find((x) => x.type === 'page').webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    ws.onmessage = (m) => { const x = JSON.parse(m.data); if (x.id && pending.has(x.id)) { pending.get(x.id)(x.result); pending.delete(x.id); } else if (x.method === 'Runtime.exceptionThrown') fouten.push(x.params.exceptionDetails.exception?.description?.split('\n')[0]); };
    await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });

    console.log('\n## Redacteur: geen header/footer/menu');
    await zetCookies('editor');
    await laad();
    check('Redacteur: geen kader, geen menumarkering, geen knop Website-instellingen', await js(`!document.querySelector('.mk-builder-site') && !document.querySelector('[data-mk-menu]') && document.querySelector('[data-actie=site]').hidden`));

    console.log('\n## Beheerder: kader rond header en footer');
    await cdp('Page.navigate', { url: 'about:blank' });
    await wacht(500);
    php(`${SP}/t3-wp.php`, 'lock', String(S.page)); // redacteur had de pagina nog vergrendeld
    await zetCookies('admin');
    await laad();
    console.log('  debug:', await js(`JSON.stringify({ site: window.mkBuilder && mkBuilder.site, balk: !!document.querySelector('.mk-builder-balk'), user: document.querySelector('#wp-admin-bar-my-account .display-name')?.textContent, headers: document.querySelectorAll('header').length })`));
    const zones = await js(`[...document.querySelectorAll('.mk-builder-site')].map(z => z.tagName + '.' + z.className.split(' ')[0])`);
    check('Header en footer gemarkeerd', JSON.stringify(zones) === JSON.stringify(['HEADER.mk-header', 'FOOTER.mk-footer']), JSON.stringify(zones));
    check('Menu\'s gemarkeerd', (await js(`document.querySelectorAll('[data-mk-menu]').length`)) >= 2);
    const p = await punt('header [data-mk-menu]');
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
    await wacht(400);
    check('Knop Menu bewerken bij hover', await js(`!document.querySelector('.mk-builder-menuknop').hidden`));
    await shot('t15-1-header-hover');

    console.log('\n## Menu bewerken');
    await klik('.mk-builder-menuknop');
    await tot(`document.querySelectorAll('.mk-menu-item').length > 0`);
    check('Paneel toont de items van het Hoofdmenu', (await js(`document.querySelectorAll('.mk-menu-item').length`)) === menu0.length, `${await js(`document.querySelectorAll('.mk-menu-item').length`)} van ${menu0.length}`);
    // Pagina toevoegen via zoeken
    await tot(`document.querySelectorAll('.mk-menu-toevoegen .mk-berichten__resultaat').length > 0`);
    const toegevoegd = await js(`(() => { const k = [...document.querySelectorAll('.mk-menu-toevoegen .mk-berichten__resultaat')].find(b => b.querySelector('strong').textContent === 'MK Builder test') || document.querySelector('.mk-menu-toevoegen .mk-berichten__resultaat'); k.click(); return k.querySelector('strong').textContent; })()`);
    await wacht(200);
    // Submenu maken van het nieuwe item
    await js(`[...document.querySelectorAll('.mk-menu-item')].pop().querySelector('[data-doe=in]').click()`);
    // Eigen link
    await js(`document.querySelector('.mk-menu-toevoegen [data-tab=link]').click()`);
    await klik('.mk-menu-link [data-veld=titel]');
    await cdp('Input.insertText', { text: 'Testlink' });
    await klik('.mk-menu-link [data-veld=url]');
    await cdp('Input.insertText', { text: 'voorbeeld.nl' });
    await js(`document.querySelector('.mk-menu-link [data-actie=link]').click()`);
    await wacht(200);
    // Eerste item hernoemen, tweede omhoog
    await js(`(() => { const t = document.querySelector('.mk-menu-item .mk-menu-item__titel'); t.value = 'Start'; t.dispatchEvent(new Event('input', {bubbles:true})); })()`);
    await js(`document.querySelectorAll('.mk-menu-item')[1].querySelector('[data-doe=op]').click()`);
    await wacht(200);
    const lijst = await js(`[...document.querySelectorAll('.mk-menu-item')].map(li => li.querySelector('.mk-menu-item__titel').value + '|' + (li.classList.contains('is-sub') ? 1 : 0))`);
    console.log('  paneel:', JSON.stringify(lijst));
    await shot('t15-2-menupaneel');
    await klik('.mk-builder-menupaneel [data-actie=bewaar]');
    await tot(`document.readyState === 'complete' && !document.querySelector('.mk-builder-menupaneel') && !!document.querySelector('.mk-builder-balk__status')?.textContent`, 20000);
    const statusNa = await js(`document.querySelector('.mk-builder-balk__status').textContent`);
    await wacht(800);
    const na = menu('Hoofdmenu');
    const verwacht = [`${menu0[1].split('|')[0]}|0`, 'Start|0', `${toegevoegd}|1`, 'Testlink|0'];
    check('Menu opgeslagen: volgorde, titel, submenu, pagina en link', JSON.stringify(na) === JSON.stringify(verwacht), JSON.stringify(na));
    console.log('  status:', await js(`document.querySelector('.mk-builder-balk__status').textContent`));
    check('Melding na herladen', statusNa === 'Menu opgeslagen, voor de hele website.', statusNa);
    check('Nieuw menu zichtbaar in de header', await js(`[...document.querySelectorAll('header [data-mk-menu] a')].some(a => a.textContent.trim() === 'Testlink')`));
    // Pagina-item zonder eigen titel blijft de paginatitel volgen
    const raw = php('-r', `define('WP_USE_THEMES', false); require '${WP_LOAD}'; foreach (wp_get_nav_menu_items(wp_get_nav_menu_object('Hoofdmenu')->term_id) as $i) echo $i->title, '=', get_post_field('post_title', $i->ID, 'raw'), ';';`);
    check('Ongewijzigd pagina-item houdt een lege eigen titel', raw.includes(`${menu0[1].split('|')[0]}=;`), raw);

    console.log('\n## Annuleren met wijziging vraagt eerst');
    const p2 = await punt('header [data-mk-menu]');
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p2.x, y: p2.y });
    await wacht(400);
    await klik('.mk-builder-menuknop');
    await tot(`document.querySelectorAll('.mk-menu-item').length > 0`);
    await js(`[...document.querySelectorAll('.mk-menu-item')].pop().querySelector('[data-doe=weg]').click()`);
    await js(`document.querySelector('.mk-builder-menupaneel__voet [data-actie=sluit]').click()`);
    await tot(`!!document.querySelector('.mk-builder-dialoog')`, 3000);
    check('Vraag "Wijzigingen in het menu weggooien?"', (await js(`document.querySelector('.mk-builder-dialoog__titel')?.textContent`)) === 'Wijzigingen in het menu weggooien?');
    await js(`document.querySelector('.mk-builder-dialoog [data-antwoord=ja]').click()`);
    await wacht(500);
    check('Paneel dicht, menu ongewijzigd', !(await js(`!!document.querySelector('.mk-builder-menupaneel')`)) && menu('Hoofdmenu').length === 4);

    console.log('\n## Website-instellingen');
    // Eerst een niet-opgeslagen wijziging op de pagina: vraag om op te slaan
    const titelSel = `[data-mk-blok-naam="mk/kolommen"][data-mk-blok-nr] [data-mk-veld="kolommen_0_titel_tekst"]`;
    await klik(titelSel);
    await cdp('Input.insertText', { text: 'X' });
    console.log('  voor site:', await js(`JSON.stringify({ teller: document.querySelector('[data-actie=opslaan] .mk-builder-teller').textContent, actief: document.activeElement.className, knop: !document.querySelector('[data-actie=site]').hidden })`));
    await klik('.mk-builder-balk [data-actie=site]');
    await tot(`!!document.querySelector('.mk-builder-dialoog')`, 3000);
    console.log('  na klik:', await js(`JSON.stringify({ dialoog: !!document.querySelector('.mk-builder-dialoog'), lade: !!document.querySelector('.mk-builder-lade'), status: document.querySelector('.mk-builder-balk__status').textContent })`));
    check('Met wijziging op de pagina: eerst opslaan', (await js(`document.querySelector('.mk-builder-dialoog__titel')?.textContent`)) === 'Eerst deze pagina opslaan?');
    await js(`document.querySelector('.mk-builder-dialoog [data-antwoord=ja]').click()`);
    await tot(`document.querySelectorAll('.mk-builder-lade.is-open .acf-field').length > 5`);
    await wacht(800);
    const onderdelen = await js(`[...document.querySelectorAll('.mk-onderdelen [data-onderdeel]')].map(k => k.textContent.trim())`);
    check('Venster met onderdelen Huisstijl, Bedrijfsgegevens, Sociale media', ['Huisstijl', 'Bedrijfsgegevens', 'Sociale media'].every(o => (onderdelen || []).some(t => t.startsWith(o))), JSON.stringify(onderdelen));
    check('Knop "Opslaan voor de hele website"', (await js(`document.querySelector('.mk-builder-lade [data-actie=bewaar]').textContent`)) === 'Opslaan voor de hele website');
    await js(`[...document.querySelectorAll('.mk-onderdelen [data-onderdeel]')].find(k => k.textContent.trim().startsWith('Bedrijfsgegevens')).click()`);
    await wacht(400);
    await shot('t15-3-website-instellingen');
    const geladen = await js(`({ tel: document.querySelector('.mk-builder-lade .acf-field[data-name=telefoon] input').value, naam: document.querySelector('.mk-builder-lade .acf-field[data-name=bedrijfsnaam] input').value, socials: document.querySelectorAll('.mk-builder-lade .acf-field[data-name=socials] .acf-row:not(.acf-clone)').length, logo: !!document.querySelector('.mk-builder-lade .acf-field[data-name=logo] .has-value, .mk-builder-lade .acf-field[data-name=logo] img[src]') })`);
    check('Venster toont de bestaande waarden (telefoon, naam, socials, logo)', geladen.tel === tel0 && !!geladen.naam && geladen.socials >= 1 && geladen.logo, JSON.stringify(geladen));
    if (!(geladen.tel === tel0 && geladen.socials >= 1 && geladen.logo)) throw new Error('Waarden niet geladen: niet opslaan');
    await js(`(() => { const i = document.querySelector('.mk-builder-lade .acf-field[data-name=telefoon] input'); i.value = '012 345 67 89'; i.dispatchEvent(new Event('input', {bubbles:true})); i.dispatchEvent(new Event('change', {bubbles:true})); })()`);
    await js(`document.querySelector('.mk-builder-lade [data-actie=bewaar]').click()`);
    await tot(`document.readyState === 'complete' && !document.querySelector('.mk-builder-lade') && !!document.querySelector('.mk-builder-balk')`, 20000);
    await wacht(1200);
    check('Telefoonnummer opgeslagen', optie('telefoon') === '012 345 67 89', JSON.stringify(optie('telefoon')));
    check('Andere bedrijfsgegevens ongewijzigd', optie('bedrijfsnaam') !== null);
    check('Nieuw nummer in de footer', await js(`document.querySelector('footer').textContent.includes('012 345 67 89')`));
    check('Paginatekst ook opgeslagen (eerst opslaan)', JSON.parse(php(`${SP}/t3-wp.php`, 'data', String(S.page), '2')).kolommen_0_titel_tekst.includes('X'));

    console.log('\nJS-fouten:', JSON.stringify(fouten));
    if (fouten.length) foutN++;
    console.log(`Totaal: ${okN} OK, ${foutN} FOUT`);
    await js(`window.onbeforeunload = null`);
} finally {
    ws?.close(); chrome.kill();
    console.log(php(`${SP}/menu-backup.php`, 'herstel', `${SP}/menu-backup.json`).trim(), JSON.stringify(menu('Hoofdmenu')), JSON.stringify(optie('telefoon')), 'was', JSON.stringify(tel0));
}
