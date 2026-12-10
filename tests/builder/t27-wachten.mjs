// Wachten zichtbaar: spinner op de aangeklikte knop, melding onderaan, zacht vernieuwen, Opslaan… → ✓ Opgeslagen
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
const SP = process.argv[2];
const S = JSON.parse(readFileSync(`${SP}/t3-state.json`, 'utf8'));
const EDIT = S.url + '?mk_bewerken=1', PORT = 9369;
import { PHP, CHROME, WP_LOAD } from './omgeving.mjs';
const php = (...a) => execFileSync(PHP, a, { encoding: 'utf8' }).trim();
php(`${SP}/t3-wp.php`, 'inhoud', String(S.page), 'zonderhtml');
php(`${SP}/t3-wp.php`, 'lock', String(S.page));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${SP}/chrome-t27`, '--ignore-certificate-errors', '--window-size=1400,1000', 'about:blank'], { stdio: 'ignore' });
const wacht = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pending = new Map(); const fouten = []; let okN = 0, foutN = 0;
const cdp = (m, p = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const js = async (e) => { const r = await cdp('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) console.log('  JS-fout in test:', r.exceptionDetails.exception?.description?.split('\n')[0]); return r.result?.value; };
async function tot(e, ms = 15000) { for (let t = 0; t < ms; t += 40) { if (await js(e)) return true; await wacht(40); } return false; }
async function beweeg(x, y) { await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); }
async function klikXY(x, y) { await beweeg(x, y); for (const t of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type: t, x, y, button: 'left', clickCount: 1 }); }
async function pos(sel) { return js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el || el.hidden) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`); }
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

    console.log('\n## Kolom kiezen');
    const k2 = await js(`(() => { const rij = document.querySelector('${A} [data-mk-rij-nr="1"]'); const r = rij.getBoundingClientRect(); for (const [fx, fy] of [[0.98,0.98],[0.02,0.98],[0.5,0.99]]) { const x = r.left + r.width * fx, y = r.top + r.height * fy; const el = document.elementFromPoint(x, y); if (el && el.closest('[data-mk-rij]') === rij && !el.closest('[data-mk-item], .mk-ui')) return { x, y }; } return { x: r.left + 2, y: r.bottom - 2 }; })()`);
    await klikXY(k2.x, k2.y); await wacht(500);
    check('Klik in kolom 2: kolom gekozen; geen kolomknoppen in de werkbalk of in de kolom', (await js(`document.querySelector('.mk-builder-pad .is-huidig')?.textContent`)) === 'Kolom 2' && !(await js(`!!document.querySelector('.mk-builder-blokbalk [data-actie=rij], .mk-builder-zweefknop--rij, .mk-builder-zweefknop--rijweg')`)));
    await shot('t27-1-kolom');

    console.log('\n## Kopniveau: wachten zichtbaar');
    const t = await js(`(() => { const r = document.querySelector('${A} [data-mk-niveau]').getBoundingClientRect(); return { x: r.left + 30, y: r.top + r.height / 2 }; })()`);
    await klikXY(t.x, t.y); await wacht(400);
    await tot(`!!document.querySelector('.mk-builder-paneel .mk-snel-niveaus')`, 5000);
    const h2 = await js(`(() => { const r = [...document.querySelectorAll('.mk-snel-niveaus button')].find(b => b.textContent === 'H2').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await klikXY(h2.x, h2.y);
    const spinner = await tot(`!!document.querySelector('.mk-snel-niveaus button.is-laden')`, 1500);
    const melding = await js(`document.querySelector('.mk-builder-balk__status').className + ' | ' + document.querySelector('.mk-builder-balk__status').textContent`);
    await shot('t27-2-bezig');
    check('Na de klik: spinner op H2', spinner);
    check('Melding onderaan: "Bijwerken…" met spinner', /is-bezig/.test(melding) && /Bijwerken…/.test(melding), melding);
    check('Klaar: H2 op de pagina, spinner weg, melding weg', await tot(`document.querySelector('${A} [data-mk-niveau]')?.tagName === 'H2' && !document.querySelector('.is-laden') && !/Bijwerken/.test(document.querySelector('.mk-builder-balk__status').textContent)`, 10000));

    console.log('\n## Opslaan: knop');
    const op = await pos('.mk-builder-balk [data-actie=opslaan]');
    await klikXY(op.x, op.y);
    const bezigKnop = await tot(`document.querySelector('[data-actie=opslaan]').classList.contains('is-bezig') && /Opslaan…/.test(document.querySelector('[data-actie=opslaan] .mk-knop-status').textContent)`, 2000);
    await shot('t27-3-opslaan-bezig');
    check('Opslaan: spinner met "Opslaan…" in de knop', bezigKnop);
    const gelukt = await tot(`document.querySelector('[data-actie=opslaan]').classList.contains('is-gelukt')`, 10000);
    await shot('t27-4-opgeslagen');
    check('Daarna: "✓ Opgeslagen" in de knop', gelukt && (await js(`document.querySelector('[data-actie=opslaan] .mk-knop-status').textContent`)) === '✓ Opgeslagen');
    check('Na 1,5 s weer gewoon', await tot(`!document.querySelector('[data-actie=opslaan]').classList.contains('is-gelukt')`, 3000));
    check('Statusmelding en werkbalk staan nog op hun plek', await js(`(() => { const b = document.querySelector('.mk-builder-balk').getBoundingClientRect(), s = document.querySelector('.mk-builder-balk__status'); return getComputedStyle(s).position !== 'relative' && getComputedStyle(document.querySelector('.mk-builder-blokbalk')).position === 'absolute'; })()`));

    console.log('\nJS-fouten:', JSON.stringify(fouten));
    if (fouten.length) foutN++;
    console.log(`Totaal: ${okN} OK, ${foutN} FOUT`);
    await js(`window.onbeforeunload = null`);
} finally { ws?.close(); chrome.kill(); }
