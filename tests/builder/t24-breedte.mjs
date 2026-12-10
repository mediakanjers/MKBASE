// Breedte slepen: vloeiend meebewegen, magnetisch vastklikken, direct na loslaten, geen sprong daarna
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
const SP = process.argv[2];
const S = JSON.parse(readFileSync(`${SP}/t3-state.json`, 'utf8'));
const EDIT = S.url + '?mk_bewerken=1', PORT = 9365;
import { PHP, CHROME, WP_LOAD } from './omgeving.mjs';
const php = (...a) => execFileSync(PHP, a, { encoding: 'utf8' }).trim();
php(`${SP}/t3-wp.php`, 'inhoud', String(S.page), 'zonderhtml');
php(`${SP}/t3-wp.php`, 'lock', String(S.page));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${SP}/chrome-t24`, '--ignore-certificate-errors', '--window-size=1400,1000', 'about:blank'], { stdio: 'ignore' });
const wacht = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pending = new Map(); const fouten = []; let okN = 0, foutN = 0;
const cdp = (m, p = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const js = async (e) => { const r = await cdp('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) console.log('  JS-fout in test:', r.exceptionDetails.exception?.description?.split('\n')[0]); return r.result?.value; };
async function tot(e, ms = 15000) { for (let t = 0; t < ms; t += 50) { if (await js(e)) return true; await wacht(50); } return false; }
async function shot(naam) { const r = await cdp('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${SP}/${naam}.png`, Buffer.from(r.data, 'base64')); }
const check = (n, v, info = '') => { v ? okN++ : foutN++; console.log((v ? 'OK   ' : 'FOUT ') + n + (info !== '' ? '  — ' + info : '')); };
const A = `[data-mk-blok-nr="1"]`;
const k1 = () => js(`Math.round(document.querySelector('${A} [data-mk-rij-nr="0"]').getBoundingClientRect().width)`);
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
    const p0 = await js(`(() => { const r = document.querySelector('${A} [data-mk-rij-nr="1"]').getBoundingClientRect(); return { x: r.left + 40, y: r.top + 30 }; })()`);
    for (const t of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type: t, x: p0.x, y: p0.y, button: 'left', clickCount: 1 });
    await tot(`document.querySelectorAll('.mk-kolom-breedte').length === 1`, 8000);
    const g = await js(`(() => { const r = document.querySelector('.mk-kolom-breedte').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * 0.2 }; })()`); // niet op de + midden op de lijn
    const w0 = await k1();
    // Waar de grens bij 66 / 33 ligt (de pagina is naast het paneel smaller: niet in vaste pixels)
    const dx = await js(`(() => { const r = [...document.querySelectorAll('${A} [data-mk-rij]')].map(e => e.getBoundingClientRect()); const gap = r[1].left - r[0].right; const totaal = r[0].width + r[1].width; return Math.round(r[0].left + totaal * 2 / 3 + gap / 2 - ${g.x}); })()`);
    // Frames meten tijdens het slepen
    await js(`window.__frames = []; (function lus(v) { requestAnimationFrame(function (n) { if (v) window.__frames.push(n - v); if (window.__frames.length < 400) lus(n); }); })();`);
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: g.x, y: g.y });
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: g.x, y: g.y, button: 'left', buttons: 1, clickCount: 1 });
    const breedtes = [];
    for (let i = 1; i <= 30; i++) {
        await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: g.x + Math.round(i * dx / 30), y: g.y, button: 'left', buttons: 1 });
        await wacht(16);
        breedtes.push(await k1());
    }
    const label = await js(`document.querySelector('.mk-kolom-gids__label')?.textContent`);
    const uniek = new Set(breedtes).size;
    check('Kolommen bewegen mee met de muis (veel tussenstanden)', uniek >= 10 && breedtes[breedtes.length - 1] > w0, `${uniek} verschillende breedtes, ${w0} → ${breedtes[breedtes.length - 1]}`);
    const sprongen = breedtes.slice(1).map((b, i) => Math.abs(b - breedtes[i]));
    check('Geen grote sprongen tijdens het slepen (behalve magnetisch vastklikken)', sprongen.filter((s) => s > 40).length <= 2, JSON.stringify(sprongen));
    check('Label met de indeling', /^66 \/ 33 %$/.test(label || ''), label);
    await shot('t24-1-slepen');
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: g.x + dx, y: g.y, button: 'left', buttons: 0, clickCount: 1 });
    const t0 = Date.now();
    await wacht(320);
    const na = await k1();
    const doel = await js(`(() => { const r = [...document.querySelectorAll('${A} [data-mk-rij]')]; const g = parseFloat(getComputedStyle(r[0].parentElement).columnGap) || 0; return Math.round((r[0].getBoundingClientRect().width + r[1].getBoundingClientRect().width) * 2 / 3); })()`);
    check('Binnen 0,3 s na loslaten op 66 / 33 (zonder op de server te wachten)', Math.abs(na - doel) <= 3, `${na} px, doel ${doel} px, ${Date.now() - t0} ms`);
    const frames = await js(`window.__frames.slice().sort((a, b) => a - b)`);
    const p95 = frames[Math.floor(frames.length * 0.95)], max = frames[frames.length - 1];
    check('Vloeiend: 95% van de frames binnen 34 ms', p95 <= 34, `p95 ${Math.round(p95)} ms, max ${Math.round(max)} ms, ${frames.length} frames`);
    // Het live voorbeeld van de server komt binnen: geen sprong
    await tot(`document.querySelector('${A} .mk-kolommen')?.getAttribute('style') === null || !/grid-template-columns/.test(document.querySelector('${A} .mk-kolommen').getAttribute('style') || '')`, 8000);
    await wacht(300);
    const naServer = await k1();
    check('Servervoorbeeld binnen: geen sprong', Math.abs(naServer - na) <= 2, `${na} → ${naServer}`);
    check('Teller: 1 wijziging', (await js(`document.querySelector('[data-actie=opslaan] .mk-builder-teller').textContent`)) === '1');
    console.log('\nJS-fouten:', JSON.stringify(fouten));
    if (fouten.length) foutN++;
    console.log(`Totaal: ${okN} OK, ${foutN} FOUT`);
    await js(`window.onbeforeunload = null`);
} finally { ws?.close(); chrome.kill(); }
