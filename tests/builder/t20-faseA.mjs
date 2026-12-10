// Fase A: logo aanpassen, contactgegevens en socials in de footer, Naar instellingen (Openingstijden, Meldingen)
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
const SP = process.argv[2];
const S = JSON.parse(readFileSync(`${SP}/t3-state.json`, 'utf8'));
const EDIT = S.url + '?mk_bewerken=1', PORT = 9360;
import { PHP, CHROME, WP_LOAD } from './omgeving.mjs';
const php = (...a) => execFileSync(PHP, a, { encoding: 'utf8' }).trim();
const optie = (n) => JSON.parse(php(`${SP}/menu-backup.php`, 'optie', n));
php(`${SP}/menu-backup.php`, 'bewaar', `${SP}/menu-backup.json`);
php(`${SP}/loop-inhoud.php`, String(S.page), String(S.gebruikers.admin));
// Openingstijden-blok erbij
php('-r', `define('WP_USE_THEMES', false); require '${WP_LOAD}'; $c = get_post_field('post_content', ${S.page}, 'raw') . "\\n\\n" . serialize_block(['blockName' => 'mk/openingstijden', 'attrs' => ['name' => 'mk/openingstijden', 'data' => [], 'mode' => 'preview'], 'innerBlocks' => [], 'innerHTML' => '', 'innerContent' => []]); wp_update_post(['ID' => ${S.page}, 'post_content' => wp_slash($c)]); delete_post_meta(${S.page}, '_edit_lock');`);
const tel0 = optie('telefoon');
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${SP}/chrome-t20`, '--ignore-certificate-errors', '--window-size=1400,1000', 'about:blank'], { stdio: 'ignore' });
const wacht = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pending = new Map(); const fouten = []; let okN = 0, foutN = 0;
const cdp = (m, p = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const js = async (e) => { const r = await cdp('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) console.log('  JS-fout in test:', r.exceptionDetails.exception?.description?.split('\n')[0]); return r.result?.value; };
async function tot(e, ms = 15000) { for (let t = 0; t < ms; t += 150) { if (await js(e)) return true; await wacht(150); } return false; }
async function hover(sel) { const p = await js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; el.scrollIntoView({block:'center'}); const r = el.getBoundingClientRect(); return { x: r.left + Math.min(r.width / 2, 40), y: r.top + r.height / 2 }; })()`); if (!p) { console.log('  (niet gevonden: ' + sel + ')'); return false; } await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x - 3, y: p.y }); await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y }); await wacht(350); return true; }
const zichtbaar = (tekst) => js(`(() => { const k = [...document.querySelectorAll('.mk-builder-zweefknop')].find(b => !b.hidden && b.textContent.trim() === ${JSON.stringify(tekst)}); return !!k; })()`);
async function klikZweef(tekst) { const p = await js(`(() => { const k = [...document.querySelectorAll('.mk-builder-zweefknop')].find(b => !b.hidden && b.textContent.trim() === ${JSON.stringify(tekst)}); const r = k.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`); await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y }); for (const t of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type: t, x: p.x, y: p.y, button: 'left', clickCount: 1 }); await wacht(400); }
// Een sectie kiezen: klik in de hoek van het blok (niet op een kolom of onderdeel)
async function kies(sel) { const p = await js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.scrollIntoView({block:'center'}); const r = el.getBoundingClientRect(); return { x: r.left + 4, y: r.top + 4 }; })()`); await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y }); for (const t of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type: t, x: p.x, y: p.y, button: 'left', clickCount: 1 }); await wacht(350); }
async function shot(naam) { const r = await cdp('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${SP}/${naam}.png`, Buffer.from(r.data, 'base64')); }
const check = (n, v, info = '') => { v ? okN++ : foutN++; console.log((v ? 'OK   ' : 'FOUT ') + n + (info !== '' ? '  — ' + info : '')); };
async function zetCookies(rol) {
    await cdp('Network.clearBrowserCookies');
    const c = S.cookies[rol];
    await cdp('Network.setCookie', { name: c.logged_in[0], value: c.logged_in[1], domain: 'mkbase.test', path: '/', secure: true, httpOnly: true });
    await cdp('Network.setCookie', { name: c.auth[0], value: c.auth[1], domain: 'mkbase.test', path: '/wp-admin', secure: true, httpOnly: true });
}
async function laad() { php(`${SP}/t3-wp.php`, 'lock', String(S.page)); await cdp('Page.navigate', { url: EDIT }); await tot(`document.readyState === 'complete' && !!document.querySelector('.mk-builder-balk')`, 40000); await wacht(900); }
try {
    let d; for (let i = 0; i < 50; i++) { await wacht(200); try { d = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); break; } catch {} }
    ws = new WebSocket(d.find((x) => x.type === 'page').webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    ws.onmessage = (m) => { const x = JSON.parse(m.data); if (x.id && pending.has(x.id)) { pending.get(x.id)(x.result); pending.delete(x.id); } else if (x.method === 'Runtime.exceptionThrown') fouten.push(x.params.exceptionDetails.exception?.description?.split('\n')[0]); };
    await cdp('Page.enable'); await cdp('Runtime.enable');
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
    await zetCookies('admin');
    await laad();

    console.log('\n## Logo');
    check('Logo in de header herkend', (await js(`document.querySelectorAll('header [data-mk-site-logo]').length`)) >= 1);
    await hover('header [data-mk-site-logo]');
    check('Hover: knop Logo aanpassen', await zichtbaar('Logo aanpassen'));
    await shot('t20-1-logo');
    await klikZweef('Logo aanpassen');
    check('Mediabibliotheek opent', await tot(`[...document.querySelectorAll('.media-modal')].some(m => m.getBoundingClientRect().width > 0)`, 8000));
    await js(`[...document.querySelectorAll('.media-modal-close')].find(b => b.getBoundingClientRect().width > 0)?.click()`);
    await wacht(400);

    console.log('\n## Contactgegevens en socials in de footer');
    const velden = await js(`[...document.querySelectorAll('[data-mk-site-veld]')].map(e => e.dataset.mkSiteVeld)`);
    check('Contactgegevens in de footer herkend', ['adres', 'postcode', 'telefoon', 'email'].every((n) => velden.includes(n)), JSON.stringify(velden));
    check('Social-links herkend', (await js(`document.querySelectorAll('footer [data-mk-site-link]').length`)) === 3);
    await hover('footer [data-mk-site-veld="telefoon"]');
    check('Hover op telefoon: knop Aanpassen', await zichtbaar('Aanpassen'));
    await klikZweef('Aanpassen');
    check('Klein venster met het telefoonnummer', (await js(`document.querySelector('.mk-builder-snel--site input')?.value`)) === tel0.trim(), await js(`document.querySelector('.mk-builder-snel--site input')?.value`));
    await shot('t20-2-telefoon');
    await js(`(() => { const i = document.querySelector('.mk-builder-snel--site input'); i.value = '099 111 22 33'; })()`);
    await js(`document.querySelector('.mk-builder-snel--site [data-actie=bewaar]').click()`);
    await tot(`document.readyState === 'complete' && !document.querySelector('.mk-builder-snel--site') && !!document.querySelector('.mk-builder-balk__status')?.textContent`, 20000);
    const status = await js(`document.querySelector('.mk-builder-balk__status').textContent`);
    await wacht(600);
    check('Telefoon opgeslagen voor de hele website', optie('telefoon') === '099 111 22 33' && status === 'Telefoon aangepast, voor de hele website.', `${JSON.stringify(optie('telefoon'))} | ${status}`);
    check('Andere gegevens en socials ongemoeid', optie('adres') === 'Metaalstraat 18' && (optie('socials') || []).length === 3);
    check('Nieuw nummer in de footer, weer herkend', await js(`!!document.querySelector('footer [data-mk-site-veld="telefoon"]') && document.querySelector('footer').textContent.includes('099 111 22 33')`));
    await hover('footer [data-mk-site-link]');
    check('Hover op social: knop Socials aanpassen', await zichtbaar('Socials aanpassen'));
    await klikZweef('Socials aanpassen');
    await tot(`document.querySelectorAll('.mk-builder-lade.is-open .mk-onderdeel').length > 0`);
    await wacht(500);
    check('Venster opent bij Sociale media', (await js(`document.querySelector('.mk-onderdeel.is-actief, .mk-onderdeel[aria-current="true"]')?.textContent.trim()`)) === 'Sociale media', await js(`document.querySelector('.mk-onderdeel.is-actief, .mk-onderdeel[aria-current="true"]')?.textContent.trim()`));
    await shot('t20-3-socials');
    await js(`document.querySelector('.mk-builder-lade [data-actie=sluit]').click()`);
    await wacht(400);

    console.log('\n## Naar instellingen');
    await kies('[data-mk-blok-naam="mk/openingstijden"][data-mk-blok-nr]');
    check('Openingstijden: knop Naar instellingen in het paneel', await js(`(() => { const a = document.querySelector('.mk-builder-paneel [data-actie=naar-instellingen]'); return !a.hidden && a.href.includes('page=acf-options-openingstijden'); })()`));
    await shot('t20-4-openingstijden');
    await kies('[data-mk-blok-naam="mk/kolommen"][data-mk-blok-nr]');
    check('Kolommen: geen knop Naar instellingen', await js(`document.querySelector('.mk-builder-paneel [data-actie=naar-instellingen]').hidden`));
    const melding = await js(`!!document.querySelector('.mk-notification:not([hidden])')`);
    if (melding) {
        await hover('.mk-notification:not([hidden]) .mk-notification__inner__txt');
        check('Melding: knop Naar instellingen', await js(`(() => { const k = [...document.querySelectorAll('.mk-builder-zweefknop')].find(b => !b.hidden && b.textContent.trim() === 'Naar instellingen'); return !!k && k.getAttribute('href').includes('page=acf-options-meldingen'); })()`));
        await shot('t20-5-melding');
    } else console.log('  (geen melding zichtbaar op de pagina: overgeslagen)');

    console.log('\n## Redacteur');
    await cdp('Page.navigate', { url: 'about:blank' });
    await zetCookies('editor');
    await laad();
    check('Redacteur: geen logo/contact/socials (alleen beheerders)', await js(`!document.querySelector('[data-mk-site-logo], [data-mk-site-veld], [data-mk-site-link]')`));
    await kies('[data-mk-blok-naam="mk/openingstijden"][data-mk-blok-nr]');
    check('Redacteur: wel Naar instellingen bij Openingstijden', await js(`!document.querySelector('.mk-builder-paneel [data-actie=naar-instellingen]').hidden`));

    console.log('\nJS-fouten:', JSON.stringify(fouten));
    if (fouten.length) foutN++;
    console.log(`Totaal: ${okN} OK, ${foutN} FOUT`);
    await js(`window.onbeforeunload = null`);
} finally {
    ws?.close(); chrome.kill();
    console.log(php(`${SP}/menu-backup.php`, 'herstel', `${SP}/menu-backup.json`), 'telefoon:', JSON.stringify(optie('telefoon')), 'logo:', JSON.stringify(optie('logo')?.id ?? optie('logo')));
    php(`${SP}/loop-inhoud.php`, String(S.page), String(S.gebruikers.admin));
}
