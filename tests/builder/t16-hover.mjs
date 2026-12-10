// Aanwijzen (dunne lijn met naam) en kiezen (klik), sectiekader over de volle paginabreedte naast het
// paneel, kiezen naast de inhoudsbreedte, kaarten bij Blok toevoegen
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
const SP = process.argv[2];
const S = JSON.parse(readFileSync(`${SP}/t3-state.json`, 'utf8'));
const EDIT = S.url + '?mk_bewerken=1', PORT = 9356;
import { PHP, CHROME } from './omgeving.mjs';
execFileSync(PHP, [`${SP}/loop-inhoud.php`, String(S.page), String(S.gebruikers.admin)]);
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${SP}/chrome-t16`, '--ignore-certificate-errors', '--window-size=1920,1000', 'about:blank'], { stdio: 'ignore' });
const wacht = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pending = new Map(); const fouten = []; let okN = 0, foutN = 0;
const cdp = (m, p = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const js = async (e) => { const r = await cdp('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) console.log('  JS-fout in test:', r.exceptionDetails.exception?.description?.split('\n')[0]); return r.result?.value; };
async function tot(e, ms = 15000) { for (let t = 0; t < ms; t += 150) { if (await js(e)) return true; await wacht(150); } return false; }
async function beweeg(x, y) { await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); }
async function klikXY(x, y) { await beweeg(x, y); for (const t of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type: t, x, y, button: 'left', clickCount: 1 }); await wacht(400); }
async function shot(naam) { const r = await cdp('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${SP}/${naam}.png`, Buffer.from(r.data, 'base64')); }
const check = (n, v, info = '') => { v ? okN++ : foutN++; console.log((v ? 'OK   ' : 'FOUT ') + n + (info !== '' ? '  — ' + info : '')); };
const midden = (sel) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.scrollIntoView({block:'center'}); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top, left: r.left, w: r.width }; })()`);
const LOOP = '[data-mk-blok-naam="mk/loop"][data-mk-blok-nr]', KOL = '[data-mk-blok-naam="mk/kolommen"][data-mk-blok-nr]';
const naam = () => js(`document.querySelector('.mk-builder-blokbalk').hidden ? '' : document.querySelector('.mk-builder-blokbalk__naam').textContent`);
try {
    let d; for (let i = 0; i < 50; i++) { await wacht(200); try { d = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); break; } catch {} }
    ws = new WebSocket(d.find((x) => x.type === 'page').webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    ws.onmessage = (m) => { const x = JSON.parse(m.data); if (x.id && pending.has(x.id)) { pending.get(x.id)(x.result); pending.delete(x.id); } else if (x.method === 'Runtime.exceptionThrown') fouten.push(x.params.exceptionDetails.exception?.description?.split('\n')[0]); };
    await cdp('Page.enable'); await cdp('Runtime.enable');
    const c = S.cookies.admin;
    await cdp('Network.setCookie', { name: c.logged_in[0], value: c.logged_in[1], domain: 'mkbase.test', path: '/', secure: true, httpOnly: true });
    await cdp('Network.setCookie', { name: c.auth[0], value: c.auth[1], domain: 'mkbase.test', path: '/wp-admin', secure: true, httpOnly: true });
    // Breed scherm: naast het paneel blijft de pagina breder dan de inhoud (1400)
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 950, deviceScaleFactor: 1, mobile: false });
    await cdp('Page.navigate', { url: EDIT });
    await tot(`document.readyState === 'complete' && !!document.querySelector('.mk-builder-balk')`, 40000);
    await wacht(900);
    const pagina = await js(`document.documentElement.clientWidth - document.querySelector('.mk-builder-paneel').offsetWidth`);

    console.log('\n## Aanwijzen en kiezen');
    const loop = await midden(LOOP);
    await beweeg(loop.x - 3, loop.y); await beweeg(loop.x, loop.y);
    await wacht(300);
    const aw = await js(`(() => { const k = document.querySelector('.mk-builder-aanwijs'); const r = k.getBoundingClientRect(); return { zichtbaar: !k.hidden, naam: k.textContent, l: Math.round(r.left), w: Math.round(r.width) }; })()`);
    check('Hover over Berichtenoverzicht: dunne lijn met de naam, over de breedte van de pagina; niets gekozen', aw.zichtbaar && aw.naam === 'Berichtenoverzicht' && aw.l === 0 && Math.abs(aw.w - pagina) <= 1 && (await naam()) === '', JSON.stringify(aw));
    await shot('t16-1-aanwijzen');
    await klikXY(loop.x, loop.y);
    check('Klik: Berichtenoverzicht gekozen (werkbalk en paneel)', (await naam()) === 'Berichtenoverzicht' && (await js(`!document.querySelector('.mk-builder-paneel__acties').hidden`)));
    const kader = await js(`(() => { const k = document.querySelector('.mk-builder-sectie'); const r = k.getBoundingClientRect(); const b = document.querySelector('${LOOP}').getBoundingClientRect(); return { zichtbaar: !k.hidden, kl: Math.round(r.left), kw: Math.round(r.width), kt: Math.round(r.top), bt: Math.round(b.top), kh: Math.round(r.height), bh: Math.round(b.height), bw: Math.round(b.width) }; })()`);
    check('Sectiekader over de volle breedte van de pagina (tot het paneel), ook al is het blok smaller', kader.zichtbaar && kader.kl === 0 && Math.abs(kader.kw - pagina) <= 1 && kader.bw < kader.kw, JSON.stringify(kader) + ' pagina ' + pagina);
    check('Kader valt precies over de sectie (boven en onder)', Math.abs(kader.kt - kader.bt) <= 1 && Math.abs(kader.kh - kader.bh) <= 2, JSON.stringify(kader));
    await shot('t16-2-gekozen');

    const kol = await midden(KOL);
    await beweeg(kol.left + 3, kol.top + 6); await beweeg(kol.left + 4, kol.top + 6);
    await wacht(300);
    check('Naar Kolommen bewegen: lijn bij Kolommen, gekozen blijft Berichtenoverzicht', (await js(`document.querySelector('.mk-builder-aanwijs').textContent`)) === 'Kolommen' && (await naam()) === 'Berichtenoverzicht');
    await klikXY(kol.left + 4, kol.top + 4);
    check('Klik in Kolommen: werkbalk en paneel wisselen mee', (await naam()) === 'Kolommen' && (await js(`document.querySelector('.mk-builder-pad .is-huidig')?.textContent`)) === 'Kolommen');

    console.log('\n## Naast de sectie (buiten de 1400px)');
    const lp = await js(`(() => { const b = document.querySelector('${LOOP}'); b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { y: r.top + r.height / 2, links: r.left }; })()`);
    await wacht(300);
    check('Test: er is ruimte naast de sectie', lp.links > 40, String(lp.links));
    await beweeg(20, lp.y); await wacht(60); await beweeg(30, lp.y); await wacht(300);
    check('Muis links naast het Berichtenoverzicht: lijn bij die sectie', (await js(`!document.querySelector('.mk-builder-aanwijs').hidden && document.querySelector('.mk-builder-aanwijs').textContent`)) === 'Berichtenoverzicht');
    await klikXY(30, lp.y);
    check('Klik naast de sectie: Berichtenoverzicht gekozen', (await naam()) === 'Berichtenoverzicht', await naam());
    const kp2 = await js(`(() => { const r = document.querySelector('${KOL}').getBoundingClientRect(); return { y: r.top + r.height / 2 }; })()`);
    await klikXY(pagina - 15, kp2.y);
    check('Klik rechts naast Kolommen (vóór het paneel): Kolommen gekozen', (await naam()) === 'Kolommen', await naam());

    console.log('\n## Blok toevoegen: kaarten');
    await js(`document.querySelector('.mk-builder-balk [data-actie=toevoegen]').click()`);
    await tot(`!!document.querySelector('.mk-toevoeg-kaart')`);
    await tot(`!!document.querySelector('.mk-toevoeg-kaart__beeld.is-geladen')`, 15000);
    await wacht(400);
    const kaarten = await js(`(() => { const k = [...document.querySelectorAll('.mk-toevoeg-kaart')]; const w = k.map(b => Math.round(b.getBoundingClientRect().width)); const al = document.querySelector('.mk-toevoeg-kaart__al'); const r = al.getBoundingClientRect(); return { breedtes: w, badgeHoog: Math.round(r.height), badgeBreed: Math.round(r.width), binnen: k.every(b => b.getBoundingClientRect().right <= document.querySelector('.mk-builder-paneel').getBoundingClientRect().right) }; })()`);
    check('Kaarten even breed, binnen het paneel', new Set(kaarten.breedtes).size === 1 && kaarten.binnen, JSON.stringify(kaarten.breedtes));
    check('Badge "Staat al op de pagina" compact', kaarten.badgeHoog <= 26 && kaarten.badgeBreed < 200, JSON.stringify(kaarten));
    await shot('t16-3-blok-toevoegen');

    console.log('\nJS-fouten:', JSON.stringify(fouten));
    if (fouten.length) foutN++;
    console.log(`Totaal: ${okN} OK, ${foutN} FOUT`);
} finally { ws?.close(); chrome.kill(); }
