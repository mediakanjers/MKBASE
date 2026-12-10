// Fase D: berichten in een kolom (nieuwste, aantal kiezen)
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
const SP = process.argv[2];
const S = JSON.parse(readFileSync(`${SP}/t3-state.json`, 'utf8'));
const EDIT = S.url + '?mk_bewerken=1', PORT = 9367;
import { PHP, CHROME, WP_LOAD } from './omgeving.mjs';
const php = (...a) => execFileSync(PHP, a, { encoding: 'utf8' }).trim();
php(`${SP}/t3-wp.php`, 'inhoud', String(S.page), 'zonderhtml');
php(`${SP}/t3-wp.php`, 'lock', String(S.page));
const data = (nr) => JSON.parse(php(`${SP}/t3-wp.php`, 'data', String(S.page), String(nr)));
const nieuwste = php('-r', `define('WP_USE_THEMES', false); require '${WP_LOAD}'; echo get_the_title(get_posts(['post_type'=>'post','numberposts'=>1,'orderby'=>'date','order'=>'DESC'])[0]);`);
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${SP}/chrome-t26`, '--ignore-certificate-errors', '--window-size=1400,1000', 'about:blank'], { stdio: 'ignore' });
const wacht = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pending = new Map(); const fouten = []; let okN = 0, foutN = 0;
const cdp = (m, p = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const js = async (e) => { const r = await cdp('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) console.log('  JS-fout in test:', r.exceptionDetails.exception?.description?.split('\n')[0]); return r.result?.value; };
async function tot(e, ms = 15000) { for (let t = 0; t < ms; t += 100) { if (await js(e)) return true; await wacht(100); } return false; }
async function beweeg(x, y) { await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); }
async function klikXY(x, y) { await beweeg(x, y); for (const t of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type: t, x, y, button: 'left', clickCount: 1 }); await wacht(400); }
async function pos(sel) { return js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el || el.hidden) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`); }
// Een kolom kiezen: klik op een plek in de kolom waar geen onderdeel staat
async function kiesKolom(sel) { const p = await js(`(() => { const rij = document.querySelector(${JSON.stringify(sel)}); rij.scrollIntoView({block:'center'}); const r = rij.getBoundingClientRect(); for (const [fx, fy] of [[0.98,0.98],[0.02,0.98],[0.98,0.02],[0.5,0.99],[0.99,0.5],[0.01,0.5]]) { const x = r.left + r.width * fx, y = r.top + r.height * fy; const el = document.elementFromPoint(x, y); if (el && el.closest('[data-mk-rij]') === rij && !el.closest('[data-mk-item], .mk-ui')) return { x, y }; } return { x: r.left + 2, y: r.bottom - 2 }; })()`); await klikXY(p.x, p.y); }
async function shot(naam) { const r = await cdp('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${SP}/${naam}.png`, Buffer.from(r.data, 'base64')); }
const check = (n, v, info = '') => { v ? okN++ : foutN++; console.log((v ? 'OK   ' : 'FOUT ') + n + (info !== '' ? '  — ' + info : '')); };
const K2 = `[data-mk-blok-nr="1"] [data-mk-rij-nr="1"]`;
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
    await js(`document.querySelector('${K2}').scrollIntoView({ block: 'center' })`);
    await wacht(300);

    console.log('\n## Berichten toevoegen aan een kolom');
    const c2 = await js(`(() => { const r = document.querySelector('${K2} [data-mk-item="cijfer"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await klikXY(c2.x, c2.y);
    await js(`document.activeElement.blur()`);
    await js(`document.querySelector('.mk-builder-paneel [data-actie=item-toevoegen]').click()`);
    await tot(`document.querySelectorAll('.mk-builder-snel--item .mk-inhoud-chip').length > 0`, 8000);
    check('In het menu: + Berichten', await js(`[...document.querySelectorAll('.mk-builder-snel--item .mk-inhoud-chip')].some(c => c.textContent === '+ Berichten')`));
    await js(`[...document.querySelectorAll('.mk-builder-snel--item .mk-inhoud-chip')].find(c => c.textContent === '+ Berichten').click()`);
    check('Kaart van het nieuwste bericht in de kolom', await tot(`document.querySelectorAll('${K2} [data-mk-item="berichten"] .mk-loop__card').length === 1`, 15000), await js(`document.querySelector('${K2} [data-mk-item="berichten"] .mk-loop__title')?.textContent`));
    check('Het is het nieuwste bericht', (await js(`document.querySelector('${K2} [data-mk-item="berichten"] .mk-loop__title')?.textContent`)) === nieuwste, nieuwste);
    check('Direct onder het cijfer', await js(`[...document.querySelectorAll('${K2} [data-mk-item]')].map(e => e.dataset.mkItem).join(',') === 'cijfer,berichten'`));
    const db = data(1);
    check('Opgeslagen: type en standaardwaarden', JSON.stringify(db.kolommen_1_type) === '["cijfer","berichten"]' && db.kolommen_1_berichten_soort === 'post' && +db.kolommen_1_berichten_aantal === 1, JSON.stringify({ t: db.kolommen_1_type, s: db.kolommen_1_berichten_soort, a: db.kolommen_1_berichten_aantal }));
    await shot('t26-1-berichten');

    console.log('\n## Aantal in het kolommenu');
    await kiesKolom(K2);
    await tot(`document.querySelectorAll('.mk-builder-paneel .mk-builder-snel--rij .mk-snel-veld').length > 2`, 8000);
    const labels = await js(`[...document.querySelectorAll('.mk-builder-snel--rij .mk-snel-veld__label')].map(l => l.textContent)`);
    check('Kolommenu: Soort berichten en Aantal berichten', labels.includes('Soort berichten') && labels.includes('Aantal berichten'), JSON.stringify(labels));
    await js(`(() => { const v = [...document.querySelectorAll('.mk-builder-snel--rij .mk-snel-veld')].find(r => r.querySelector('.mk-snel-veld__label').textContent === 'Aantal berichten'); const i = v.querySelector('input'); i.value = '2'; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    check('Aantal 2: live twee kaarten', await tot(`document.querySelectorAll('${K2} [data-mk-item="berichten"] .mk-loop__card').length === 2`, 10000));
    await js(`document.querySelector('[data-actie=opslaan]').click()`);
    await tot(`document.querySelector('.mk-builder-balk__status').firstChild?.textContent === 'Opgeslagen'`, 15000);
    check('Opgeslagen: aantal 2', +data(1).kolommen_1_berichten_aantal === 2, String(data(1).kolommen_1_berichten_aantal));
    await shot('t26-2-twee');

    console.log('\n## Bezoeker');
    const html = await (await fetch(S.url + '?nocache=' + Date.now())).text();
    check('Bezoeker ziet de twee kaarten, zonder builder-markeringen', (html.match(/class="mk-kolommen__berichten"/g) || []).length === 1 && (html.match(/mk-loop__card/g) || []).length >= 2 && !/data-mk-item/.test(html));

    console.log('\nJS-fouten:', JSON.stringify(fouten));
    if (fouten.length) foutN++;
    console.log(`Totaal: ${okN} OK, ${foutN} FOUT`);
    await js(`window.onbeforeunload = null`);
} finally { ws?.close(); chrome.kill(); }
