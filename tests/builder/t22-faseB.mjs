// Fase B: per kolom de opmaak, kopniveau H1–H6 met waarschuwing, link van een knop
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
const SP = process.argv[2];
const S = JSON.parse(readFileSync(`${SP}/t3-state.json`, 'utf8'));
const EDIT = S.url + '?mk_bewerken=1', PORT = 9363;
import { PHP, CHROME, WP_LOAD } from './omgeving.mjs';
const php = (...a) => execFileSync(PHP, a, { encoding: 'utf8' }).trim();
php(`${SP}/t3-wp.php`, 'inhoud', String(S.page), 'zonderhtml');
php(`${SP}/t3-wp.php`, 'lock', String(S.page));
const data = (nr) => JSON.parse(php(`${SP}/t3-wp.php`, 'data', String(S.page), String(nr)));
const contactUrl = php('-r', `define('WP_USE_THEMES', false); require '${WP_LOAD}'; echo get_permalink(25);`);
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${SP}/chrome-t22`, '--ignore-certificate-errors', '--window-size=1400,1000', 'about:blank'], { stdio: 'ignore' });
const wacht = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pending = new Map(); const fouten = []; let okN = 0, foutN = 0;
const cdp = (m, p = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const js = async (e) => { const r = await cdp('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) console.log('  JS-fout in test:', r.exceptionDetails.exception?.description?.split('\n')[0]); return r.result?.value; };
async function tot(e, ms = 15000) { for (let t = 0; t < ms; t += 100) { if (await js(e)) return true; await wacht(100); } return false; }
async function hover(sel, dx = 0.5, dy = 0.5) { const p = await js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; el.scrollIntoView({block:'center'}); const r = el.getBoundingClientRect(); return { x: r.left + r.width * ${dx}, y: r.top + r.height * ${dy} }; })()`); if (!p) { console.log('  (niet gevonden: ' + sel + ')'); return false; } await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x - 4, y: p.y }); await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y }); await wacht(400); return true; }
const chip = (klasse) => js(`(() => { const k = document.querySelector('.mk-builder-zweefknop--${klasse}'); return k && !k.hidden ? k.textContent.trim() : null; })()`);
async function klikChip(klasse) { await tot(`(() => { const k = document.querySelector('.mk-builder-zweefknop--${klasse}'); return k && !k.hidden; })()`, 3000); const p = await js(`(() => { const k = document.querySelector('.mk-builder-zweefknop--${klasse}'); if (!k || k.hidden) return null; const r = k.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`); if (!p) { console.log('  (chip ' + klasse + ' niet zichtbaar; staat: ' + await js(`JSON.stringify({ lade: !!document.querySelector('.mk-builder-lade'), snel: document.querySelector('.mk-builder-snel')?.className, dialoog: !!document.querySelector('.mk-builder-dialoog'), status: document.querySelector('.mk-builder-balk__status').textContent })`) + ')'); return; } await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y }); for (const t of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type: t, x: p.x, y: p.y, button: 'left', clickCount: 1 }); await wacht(500); }
async function beweeg(x, y) { await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); }
// Klikken op een punt van een element (dx/dy: 0..1); kiest wat daar staat
async function klikOp(sel, dx = 0.5, dy = 0.5) { const p = await js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.scrollIntoView({block:'center'}); const r = el.getBoundingClientRect(); return { x: r.left + r.width * ${dx}, y: r.top + r.height * ${dy} }; })()`); await beweeg(p.x, p.y); for (const t of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type: t, x: p.x, y: p.y, button: 'left', clickCount: 1 }); await wacht(400); }
async function esc() { await js(`document.activeElement && document.activeElement.blur && document.activeElement.blur()`); for (const t of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type: t, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await wacht(250); }
const pad = () => js(`[...document.querySelectorAll('.mk-builder-pad .mk-builder-pad__stap')].map(s => s.textContent).slice(1).join(' › ')`);
async function midden(sel) { return js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`); }
async function shot(naam) { const r = await cdp('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${SP}/${naam}.png`, Buffer.from(r.data, 'base64')); }
const check = (n, v, info = '') => { v ? okN++ : foutN++; console.log((v ? 'OK   ' : 'FOUT ') + n + (info !== '' ? '  — ' + info : '')); };
const A = `[data-mk-blok-nr="1"]`; // Blok A (Kolommen), na het Kruimelpad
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
    check('Testpagina: Blok A is Kolommen met 2 rijen', await js(`document.querySelector('${A}')?.dataset.mkBlokNaam === 'mk/kolommen' && document.querySelectorAll('${A} [data-mk-rij]').length === 2`));

    console.log('\n## Kolom: opmaak per kolom');
    await klikOp(`${A} [data-mk-rij-nr="0"]`, 0.9, 0.97);
    check('Klik in kolom 1 (naast de inhoud): kolom gekozen, geen kolomknoppen in de werkbalk', (await pad()) === 'Kolommen › Kolom 1' && !(await js(`!!document.querySelector('.mk-builder-blokbalk [data-actie=rij]')`)), await pad());
    await tot(`document.querySelectorAll('.mk-builder-paneel .mk-builder-snel--rij .mk-snel-veld').length > 0`);
    const labels1 = await js(`[...document.querySelectorAll('.mk-builder-snel--rij .mk-snel-veld__label')].map(l => l.textContent)`);
    check('Kolom 1 (met knop): knopstijl, kleuren, afgerond, binnenruimte, uitlijning; geen kopniveau', ['Knopstijl', 'Achtergrondkleur kolom', 'Tekstkleur kolom', 'Afgeronde hoeken', 'Binnenruimte kolom', 'Inhoud uitlijnen'].every((l) => labels1.includes(l)) && !labels1.includes('Kopniveau'), JSON.stringify(labels1));
    await shot('t22-1-kolom');
    // Binnenruimte Groot
    await js(`(() => { const v = [...document.querySelectorAll('.mk-builder-snel--rij .mk-snel-veld')].find(r => r.querySelector('.mk-snel-veld__label').textContent === 'Binnenruimte kolom'); [...v.querySelectorAll('button')].find(b => b.textContent === 'Groot').click(); })()`);
    check('Binnenruimte Groot: live in de kolom', await tot(`document.querySelector('${A} [data-mk-rij-nr="0"]')?.getAttribute('data-padding') === 'groot'`, 8000));
    // Achtergrondkleur
    await js(`(() => { const v = [...document.querySelectorAll('.mk-builder-snel--rij .mk-snel-veld')].find(r => r.querySelector('.mk-snel-veld__label').textContent === 'Achtergrondkleur kolom'); v.querySelectorAll('.mk-snel-kleur')[2].click(); })()`);
    check('Achtergrondkleur: live in de kolom', await tot(`/--mk-kolom-bg/.test(document.querySelector('${A} [data-mk-rij-nr="0"]')?.getAttribute('style') || '')`, 8000));
    check('Paneel blijft bij de kolom na het live voorbeeld', await js(`!!document.querySelector('.mk-builder-paneel .mk-builder-snel--rij')`) && (await pad()) === 'Kolommen › Kolom 1');
    check('Teller: 2 wijzigingen', (await js(`document.querySelector('[data-actie=opslaan] .mk-builder-teller').textContent`)) === '2');
    // Kolom 2 kiezen terwijl kolom 1 gekozen is: één klik, geen knop die wegspringt
    await klikOp(`${A} [data-mk-rij-nr="1"]`, 0.9, 0.97);
    check('Klik in kolom 2: meteen kolom 2', (await pad()) === 'Kolommen › Kolom 2', await pad());
    await tot(`document.querySelectorAll('.mk-builder-paneel .mk-builder-snel--rij .mk-snel-veld').length > 0`);
    const labels2 = await js(`[...document.querySelectorAll('.mk-builder-snel--rij .mk-snel-veld__label')].map(l => l.textContent)`);
    check('Kolom 2 (cijfer): geen knopstijl', !labels2.includes('Knopstijl') && labels2.includes('Binnenruimte kolom'), JSON.stringify(labels2));

    console.log('\n## Kopniveau');
    const titelA = `${A} [data-mk-niveau]`;
    const niveau0 = await js(`document.querySelector('${titelA}').tagName`);
    await klikOp(titelA, 0.3, 0.5);
    await tot(`!!document.querySelector('.mk-builder-paneel .mk-snel-niveaus')`);
    check('Klik op de titel: paneel met Kopniveau, huidig niveau aan; geen chip op de pagina', (await js(`document.querySelector('.mk-snel-niveaus button.is-actief')?.textContent`)) === niveau0 && (await chip('niveau')) === null, await js(`document.querySelector('.mk-snel-niveaus button.is-actief')?.textContent`));
    await shot('t22-2-niveau');
    const h1Voor = await js(`[...document.querySelectorAll('h1')].filter(h => h.getClientRects().length && !h.closest('.mk-ui')).length`);
    await js(`[...document.querySelectorAll('.mk-snel-niveaus button')].find(b => b.textContent === 'H1').click()`);
    await wacht(400);
    const dialoog = await js(`!!document.querySelector('.mk-builder-dialoog')`);
    if (h1Voor > 0) {
        check('Al een H1 op de pagina: waarschuwing', dialoog && (await js(`document.querySelector('.mk-builder-dialoog__titel').textContent`)) === 'Er staat al een H1 op deze pagina');
        await shot('t22-3-h1-waarschuwing');
        await js(`document.querySelector('.mk-builder-dialoog [data-antwoord=nee]').click()`);
        await wacht(300);
        await js(`[...document.querySelectorAll('.mk-snel-niveaus button')].find(b => b.textContent === 'H2').click()`);
    } else {
        check('Nog geen H1: geen waarschuwing', !dialoog);
    }
    const doel = h1Voor > 0 ? 'H2' : 'H1';
    check(`Kopniveau ${doel}: live`, await tot(`document.querySelector('${titelA}')?.tagName === '${doel}'`, 8000), await js(`document.querySelector('${titelA}')?.tagName`));
    await esc();
    if (doel === 'H1') {
        // Tweede kolommen-blok ook H1: nu wel de waarschuwing
        const titelB = `[data-mk-blok-nr="3"] [data-mk-niveau]`;
        console.log('  titel B:', await js(`!!document.querySelector('${titelB}')`));
        await klikOp(titelB, 0.3, 0.5);
        await tot(`!!document.querySelector('.mk-builder-paneel .mk-snel-niveaus')`);
        await js(`[...document.querySelectorAll('.mk-snel-niveaus button')].find(b => b.textContent === 'H1').click()`);
        await wacht(400);
        check('Tweede H1: waarschuwing "Er staat al een H1 op deze pagina"', (await js(`document.querySelector('.mk-builder-dialoog__titel')?.textContent`)) === 'Er staat al een H1 op deze pagina');
        await shot('t22-3-h1-waarschuwing');
        await js(`document.querySelector('.mk-builder-dialoog [data-antwoord=nee]').click()`);
        await wacht(300);
        await esc();
    }

    console.log('\n## Link van de knop');
    const knop = `${A} [data-mk-soort="link"]`;
    const L = '.mk-builder-paneel .mk-paneel-link';
    await klikOp(knop, 0.5, 0.5);
    await tot(`!!document.querySelector('${L} input')`);
    check('Klik op de knop: Link in het paneel; geen knop "Link aanpassen" op de pagina', (await js(`!!document.querySelector('${L} input')`)) && (await chip('link')) === null);
    await js(`(() => { const i = document.querySelector('${L} input'); i.value = 'contact'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    check('Zoeken: pagina Contact gevonden', await tot(`[...document.querySelectorAll('.mk-link-resultaten strong')].some(s => s.textContent === 'Contact')`, 8000));
    await js(`[...document.querySelectorAll('.mk-link-resultaten .mk-berichten__resultaat')].find(k => k.querySelector('strong').textContent === 'Contact').click()`);
    await js(`document.querySelector('${L} .mk-snel-schakel').click()`);
    await shot('t22-4-link');
    await js(`document.querySelector('${L} [data-actie=toepassen]').click()`);
    check('Link live: adres en nieuw tabblad', await tot(`(() => { const a = document.querySelector('${knop}'); return a && a.getAttribute('href') === ${JSON.stringify(contactUrl)} && a.getAttribute('target') === '_blank'; })()`, 8000), await js(`document.querySelector('${knop}')?.outerHTML.slice(0, 160)`));
    await js(`(() => { const i = document.querySelector('${knop}'); })()`);
    // Ongedaan maken van de link, daarna opnieuw
    await js(`document.querySelector('[data-actie=ongedaan]').click()`);
    check('Ongedaan maken: oude link terug', await tot(`document.querySelector('${knop}')?.getAttribute('href') !== ${JSON.stringify(contactUrl)}`, 8000));
    await tot(`!!document.querySelector('${L} input')`);
    check('Na ongedaan maken: het paneel toont het oude adres weer', (await js(`document.querySelector('${L} input').value`)) !== contactUrl, await js(`document.querySelector('${L} input').value`));
    await js(`(() => { const i = document.querySelector('${L} input'); i.value = ${JSON.stringify(contactUrl)}; })()`);
    if (!(await js(`document.querySelector('${L} .mk-snel-schakel').classList.contains('is-aan')`))) await js(`document.querySelector('${L} .mk-snel-schakel').click()`);
    await js(`document.querySelector('${L} [data-actie=toepassen]').click()`);
    await tot(`document.querySelector('${knop}')?.getAttribute('target') === '_blank'`, 8000);

    console.log('\n## Opslaan');
    await js(`document.querySelector('[data-actie=opslaan]').click()`);
    await tot(`document.querySelector('.mk-builder-balk__status').firstChild?.textContent === 'Opgeslagen'`, 15000);
    const da = data(1);
    check('In de database: binnenruimte, kleur, kopniveau', da.kolommen_0_kolom_padding === 'groot' && /^#/.test(da.kolommen_0_kolom_achtergrond || '') && da.kolommen_0_titel_niveau === doel.toLowerCase(), JSON.stringify({ p: da.kolommen_0_kolom_padding, bg: da.kolommen_0_kolom_achtergrond, n: da.kolommen_0_titel_niveau }));
    check('In de database: link met de oude tekst, nieuw adres en tabblad', da.kolommen_0_knop && da.kolommen_0_knop.title === 'Meer over ons' && da.kolommen_0_knop.url === contactUrl && da.kolommen_0_knop.target === '_blank', JSON.stringify(da.kolommen_0_knop));
    check('Veldsleutels erbij (ACF herkent de waarden)', da._kolommen_0_kolom_padding === 'field_mk_kolom_padding' && !!da._kolommen_0_knop);

    console.log('\nJS-fouten:', JSON.stringify(fouten));
    if (fouten.length) foutN++;
    console.log(`Totaal: ${okN} OK, ${foutN} FOUT`);
    await js(`window.onbeforeunload = null`);
} finally { ws?.close(); chrome.kill(); }
