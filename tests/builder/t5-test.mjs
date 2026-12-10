// Test fase 2 (nieuwe interface): knop linksonder, slepen met spook en overzicht, verplaatsen
// zonder herladen, eigen dialogen, toevoegen in twee stappen, ongedaan maken, terugval met losse HTML
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const SP = process.argv[2];
const S = JSON.parse(readFileSync(`${SP}/t3-state.json`, 'utf8'));
const PAGE = S.page, URL = S.url, EDIT = URL + '?mk_bewerken=1';
import { PHP, CHROME, WP_LOAD } from './omgeving.mjs';
const wp = (...a) => execFileSync(PHP, [`${SP}/t3-wp.php`, ...a.map(String)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 30000 }).trim();
const namen = () => JSON.parse(wp('namen', PAGE));
const veld = (idx, naam) => JSON.parse(wp('veld', PAGE, idx, naam));

const resultaten = [];
const kop = (t) => { resultaten.push(`\n## ${t}`); console.error(`· ## ${t}`); };
const check = (naam, ok, info = '') => { const r = `${ok ? 'OK  ' : 'FOUT'} ${naam}${info !== '' ? '  — ' + info : ''}`; resultaten.push(r); console.error('· ' + r); };

const PORT = 9338;
let chrome, ws, id = 0;
const pending = new Map(), events = [], dialogen = [];
const wacht = (ms) => new Promise((r) => setTimeout(r, ms));
const cdp = (method, params = {}) => new Promise((resolve, reject) => { const i = ++id; pending.set(i, { resolve, reject }); ws.send(JSON.stringify({ id: i, method, params })); });
async function js(expr) { const r = await cdp('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'JS-fout'); return r.result.value; }
async function tot(expr, ms = 20000) { for (let t = 0; t < ms; t += 150) { if (await js(expr).catch(() => false)) return true; await wacht(150); } return false; }
async function laad(url, wachtOp = `!!document.querySelector('.mk-builder-balk')`) { await cdp('Page.navigate', { url }); await wacht(300); await tot(`document.readyState === 'complete' && ${wachtOp}`, 40000); await wacht(400); }
async function naHerladen(actie) { await js(`window.__oud = true`); await actie(); await tot(`!window.__oud && document.readyState === 'complete' && !!document.querySelector('.mk-builder-balk')`, 40000); await wacht(500); }
async function punt(sel, midden = false) { return js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.scrollIntoView({block:'center'}); const r = el.getBoundingClientRect(); return ${midden ? '{ x: r.left + r.width / 2, y: r.top + r.height / 2 }' : '{ x: r.left + Math.min(r.width / 2, 20), y: r.top + Math.min(r.height / 2, 12) }'}; })()`); }
async function klikXY(x, y) { for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); await wacht(250); }
async function klik(sel, midden) { const p = await punt(sel, midden); await klikXY(p.x, p.y); }
const status = () => js(`document.querySelector('.mk-builder-balk__status').textContent`);
const titelNr = (t) => js(`(() => { const e = [...document.querySelectorAll('[data-mk-veld="kolommen_0_titel_tekst"]')].find(x => x.textContent.trim() === ${JSON.stringify(t)}); return e ? e.closest('[data-mk-blok-nr]').dataset.mkBlokNr : null; })()`);
async function selecteer(titel) { const nr = await titelNr(titel); await klik(`[data-mk-blok-nr="${nr}"]`); return nr; }
async function screenshot(naam) { const r = await cdp('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${SP}/${naam}.png`, Buffer.from(r.data, 'base64')); }

// Klopt alles na een verplaatsing zonder herladen? Volgorde in de DOM = nummering, en elk veld
// verwijst naar de index van zijn eigen blok (zo komt opslaan straks in het goede blok terecht)
const domKlopt = () => js(`(() => {
    const blokken = [...document.querySelectorAll('[data-mk-blok-nr]')];
    const nrs = blokken.map(b => +b.dataset.mkBlokNr);
    const opVolgorde = nrs.every((n, i) => i === 0 || n > nrs[i - 1]);
    const velden = [...document.querySelectorAll('[data-mk-blok]')].every(v => v.dataset.mkBlok === v.closest('[data-mk-blok-nr]').dataset.mkBlokIndex);
    const commentaar = blokken.every(b => { let n = b.previousSibling; while (n && n.nodeType !== 8) n = n.previousSibling; return n && n.data === 'mk-blok'; });
    return { opVolgorde, velden, commentaar, nrs };
})()`);

async function startChrome() {
    chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${SP}/chrome-t5`, '--ignore-certificate-errors', '--window-size=1400,1000', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
    let d; for (let i = 0; i < 50; i++) { await wacht(200); try { d = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); break; } catch {} }
    ws = new WebSocket(d.find((x) => x.type === 'page').webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    ws.onmessage = (m) => {
        const x = JSON.parse(m.data);
        if (x.id && pending.has(x.id)) { const p = pending.get(x.id); pending.delete(x.id); x.error ? p.reject(new Error(x.error.message)) : p.resolve(x.result); return; }
        if (!x.method) return;
        events.push(x);
        if (x.method === 'Page.javascriptDialogOpening') {
            dialogen.push(x.params.type);
            console.error(`· DIALOOG ${x.params.type}: ${x.params.message}`);
            ws.send(JSON.stringify({ id: ++id, method: 'Page.handleJavaScriptDialog', params: { accept: x.params.type === 'beforeunload' } }));
        }
        if (x.method === 'Runtime.exceptionThrown') console.error('· JS-FOUT ' + x.params.exceptionDetails.exception?.description?.split('\n')[0]);
    };
    await cdp('Page.enable'); await cdp('Runtime.enable');
    const c = S.cookies.admin;
    await cdp('Network.setCookie', { name: c.logged_in[0], value: c.logged_in[1], domain: 'mkbase.test', path: '/', secure: true, httpOnly: true });
    await cdp('Network.setCookie', { name: c.auth[0], value: c.auth[1], domain: 'mkbase.test', path: '/wp-admin', secure: true, httpOnly: true });
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
}

try {
    wp('inhoud', PAGE, 'zonderhtml');
    wp('lock', PAGE);
    const START = ['mk/breadcrumbs', 'mk/kolommen:Blok A', 'mk/voorbeeld:Voorbeeld titel', 'mk/kolommen:Blok B', 'mk/kolommen'];
    check('Testpagina (zonder losse HTML)', JSON.stringify(namen()) === JSON.stringify(START), namen().join(' | '));
    await startChrome();

    // ═══ Knop linksonder ═══
    kop('Knop Live bewerken');
    await laad(URL, `!!document.querySelector('.mk-live-knop')`);
    let s = await js(`(() => { const k = document.querySelector('.mk-live-knop'); const cs = getComputedStyle(k); const r = k.getBoundingClientRect();
        return { tekst: k.querySelector('.mk-live-knop__tekst').textContent.trim(), beta: k.querySelector('.mk-live-knop__beta')?.textContent, links: Math.round(r.left), onder: Math.round(innerHeight - r.bottom), achtergrond: cs.backgroundColor, icoon: getComputedStyle(k.querySelector('.mk-live-knop__icoon')).backgroundColor, stip: !!document.querySelector('.mk-live-knop__stip, .mk-builder-balk__stip'), href: k.href, adminbalk: !!document.querySelector('#wp-admin-bar-mkbase-builder') }; })()`);
    check('Knop linksonder, tekst "Live bewerken", in de stijl van de builder (donker, potlood in MK-blauw, geen stip)', s.tekst === 'Live bewerken' && s.beta === 'Beta' && s.links === 20 && s.onder === 20 && s.achtergrond === 'rgb(15, 27, 45)' && s.icoon === 'rgb(11, 111, 184)' && !s.stip && /mk_bewerken=1/.test(s.href) && !s.adminbalk, JSON.stringify(s));
    await screenshot('t5-0-knop');
    await cdp('Emulation.setDeviceMetricsOverride', { width: 700, height: 900, deviceScaleFactor: 1, mobile: false });
    check('Knop niet op een smal scherm', await js(`getComputedStyle(document.querySelector('.mk-live-knop')).display === 'none'`));
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });

    await laad(EDIT);
    check('In de bewerkmodus geen knop linksonder, wel de balk met "Live bewerken"', await js(`!document.querySelector('.mk-live-knop') && document.querySelector('.mk-builder-balk__titel').textContent === 'Live bewerken'`));
    s = await js(`getComputedStyle(document.querySelector('[data-actie=opslaan]')).backgroundColor`);
    check('Opslaan-knop in de MK-kleur (beheerstijl)', s === 'rgb(11, 111, 184)', s);
    s = await js(`getComputedStyle(document.querySelector('.mk-builder-balk')).backgroundColor`);
    check('Balk licht (wit)', s === 'rgb(255, 255, 255)', s);

    // ═══ Verplaatsen zonder herladen ═══
    kop('Verplaatsen (zonder herladen)');
    await selecteer('Blok A');
    check('Blokwerkbalk boven het gekozen blok met de naam; Alle instellingen in het paneel', await js(`(() => { const b = document.querySelector('.mk-builder-blokbalk'); const blok = document.querySelector('.mk-blok-geselecteerd').getBoundingClientRect(); return !b.hidden && b.querySelector('.mk-builder-blokbalk__naam').textContent === 'Kolommen' && !document.querySelector('.mk-builder-paneel [data-actie=instellingen]').hidden && b.getBoundingClientRect().bottom <= blok.top; })()`));
    await js(`window.__zelfde = true`);
    await klik('[data-actie=omlaag]');
    await tot(`/Verplaatst/.test(document.querySelector('.mk-builder-balk__status').textContent)`);
    await wacht(500);
    check('Omlaag: database klopt', JSON.stringify(namen()) === JSON.stringify(['mk/breadcrumbs', 'mk/voorbeeld:Voorbeeld titel', 'mk/kolommen:Blok A', 'mk/kolommen:Blok B', 'mk/kolommen']), namen().join(' | '));
    s = await domKlopt();
    check('Omlaag: zonder herladen, DOM en nummering kloppen', await js('window.__zelfde === true') && s.opVolgorde && s.velden && s.commentaar && await titelNr('Blok A') === '2', JSON.stringify(s));
    check('Ongedaan maken zichtbaar, blok blijft geselecteerd', await js(`!document.querySelector('[data-actie=ongedaan]').hidden && document.querySelector('.mk-blok-geselecteerd')?.dataset.mkBlokNr === '2'`));

    // Tekst wijzigen ná het verplaatsen: komt in het goede blok terecht
    await klik('[data-mk-blok-nr="2"] [data-mk-veld="kolommen_0_titel_tekst"]');
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'End', code: 'End', windowsVirtualKeyCode: 35, modifiers: 2 });
    await cdp('Input.insertText', { text: '!' });
    await klik('[data-actie=opslaan]');
    await tot(`document.querySelector('.mk-builder-balk__status').firstChild?.textContent === 'Opgeslagen'`);
    check('Tekst na verplaatsen opgeslagen in het goede blok', JSON.stringify(namen()) === JSON.stringify(['mk/breadcrumbs', 'mk/voorbeeld:Voorbeeld titel', 'mk/kolommen:Blok A!', 'mk/kolommen:Blok B', 'mk/kolommen']), namen().join(' | '));
    check('Na een tekstwijziging: Ongedaan maken blijft (opgeslagen stap kan terug)', !(await js(`document.querySelector('[data-actie=ongedaan]').hidden`)));

    // ═══ Slepen ═══
    kop('Slepen');
    await selecteer('Blok B'); // nr 3
    const g = await js(`(() => { const r = document.querySelector('.mk-builder-greep').getBoundingClientRect(); return { x: r.left + 10, y: r.top + 10 }; })()`);
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: g.x, y: g.y, button: 'left', clickCount: 1 });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: g.x + 30, y: g.y + 20, button: 'left', buttons: 1 });
    await wacht(350);
    s = await js(`({ spook: !!document.querySelector('.mk-builder-spook.is-zichtbaar'), kopie: !!document.querySelector('.mk-builder-spook__voorbeeld [data-mk-blok-nr]'), overzicht: document.querySelectorAll('.mk-builder-overzicht.is-open .mk-builder-overzicht__item').length, bron: document.querySelector('[data-mk-blok-nr="3"]').classList.contains('mk-blok-bron'), gesleept: document.querySelector('.mk-builder-overzicht__item.is-gesleept .mk-builder-overzicht__titel').textContent })`);
    check('Tijdens slepen: spookkaart met kopie, overzicht met 5 secties, blok vaag op zijn plek', s.spook && s.kopie && s.overzicht === 5 && s.bron && s.gesleept === 'Kolommen', JSON.stringify(s));
    // Naar het overzicht, op de tweede plek (positie 1)
    const ov = await js(`(() => { const r = document.querySelector('.mk-builder-overzicht__lijst').getBoundingClientRect(); return { x: r.left + r.width / 2, top: r.top }; })()`);
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: ov.x, y: ov.top + 58 * 1 + 26, button: 'left', buttons: 1 });
    await wacht(450);
    s = await js(`(() => { const it = document.querySelector('.mk-builder-overzicht__item.is-gesleept'); return { nr: it.querySelector('.mk-builder-overzicht__nr').textContent, transform: it.style.transform, lijn: !document.querySelector('.mk-builder-lijn').hidden }; })()`);
    check('In het overzicht: gesleept blok schuift naar plek 2, lijn op de pagina', s.nr === '2' && s.transform === 'translateY(58px)' && s.lijn, JSON.stringify(s));
    await screenshot('t5-1-slepen-overzicht');
    await js(`window.__zelfde = true`);
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: ov.x, y: ov.top + 58 + 26, button: 'left', clickCount: 1 });
    await tot(`/Verplaatst/.test(document.querySelector('.mk-builder-balk__status').textContent) && !document.querySelector('.mk-builder-overzicht')`);
    await wacht(600);
    s = await domKlopt();
    check('Losgelaten: Blok B op plek 2, zonder herladen', JSON.stringify(namen()) === JSON.stringify(['mk/breadcrumbs', 'mk/kolommen:Blok B', 'mk/voorbeeld:Voorbeeld titel', 'mk/kolommen:Blok A!', 'mk/kolommen']) && await js('window.__zelfde === true') && s.opVolgorde && s.velden, namen().join(' | '));
    check('Spook en overzicht weer weg, blok niet meer vaag', await js(`!document.querySelector('.mk-builder-spook') && !document.querySelector('.mk-blok-bron')`));
    await screenshot('t5-2-na-slepen');

    // Slepen op de pagina zelf, en Esc breekt af
    await selecteer('Blok B');
    const g2 = await js(`(() => { const r = document.querySelector('.mk-builder-greep').getBoundingClientRect(); return { x: r.left + 10, y: r.top + 10 }; })()`);
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: g2.x, y: g2.y, button: 'left', clickCount: 1 });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 400, y: 500, button: 'left', buttons: 1 });
    await wacht(200);
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 400, y: 500, button: 'left', clickCount: 1 });
    await wacht(500);
    check('Esc tijdens slepen: niets verplaatst', JSON.stringify(namen()) === JSON.stringify(['mk/breadcrumbs', 'mk/kolommen:Blok B', 'mk/voorbeeld:Voorbeeld titel', 'mk/kolommen:Blok A!', 'mk/kolommen']) && await js(`!document.querySelector('.mk-builder-overzicht')`));

    // ═══ Ongedaan maken ═══
    kop('Ongedaan maken');
    await naHerladen(() => klik('[data-actie=ongedaan]'));
    check('Ongedaan: Blok B terug op zijn plek', JSON.stringify(namen()) === JSON.stringify(['mk/breadcrumbs', 'mk/voorbeeld:Voorbeeld titel', 'mk/kolommen:Blok A!', 'mk/kolommen:Blok B', 'mk/kolommen']), namen().join(' | '));

    // ═══ Verwijderen met eigen dialoog ═══
    kop('Verwijderen');
    await klik('[data-mk-blok-nr="4"]');
    await klik('[data-actie=verwijder]');
    s = await js(`(() => { const d = document.querySelector('.mk-builder-dialoog'); return d ? { titel: d.querySelector('h2').textContent, ja: d.querySelector('[data-antwoord=ja]').textContent, gevaar: d.querySelector('[data-antwoord=ja]').classList.contains('mk-builder-knop--gevaar'), focus: document.activeElement.dataset.antwoord } : null; })()`);
    check('Eigen dialoog in plaats van confirm(), focus op "Laten staan"', s && s.titel === 'Kolommen verwijderen?' && s.ja === 'Verwijderen' && s.gevaar && s.focus === 'nee', JSON.stringify(s));
    await screenshot('t5-3-dialoog');
    await klik('.mk-builder-dialoog [data-antwoord=nee]');
    await wacht(300);
    check('Laten staan: niets verwijderd', namen().length === 5 && await js(`!document.querySelector('.mk-builder-dialoog')`));
    await klik('[data-actie=verwijder]');
    await js(`window.__zelfde = true`);
    await klik('.mk-builder-dialoog [data-antwoord=ja]');
    await tot(`/verwijderd/.test(document.querySelector('.mk-builder-balk__status').textContent)`);
    await wacht(800);
    s = await domKlopt();
    check('Verwijderd zonder herladen, DOM klopt', JSON.stringify(namen()) === JSON.stringify(['mk/breadcrumbs', 'mk/voorbeeld:Voorbeeld titel', 'mk/kolommen:Blok A!', 'mk/kolommen:Blok B']) && await js('window.__zelfde === true') && s.velden && s.nrs.join() === '0,1,2,3', JSON.stringify(s));

    // ═══ Toevoegen in het paneel ═══
    kop('Toevoegen');
    await selecteer('Blok A!');
    await klik('[data-actie=toevoegen]');
    await tot(`!!document.querySelector('.mk-builder-snel--toevoegen .mk-toevoeg-kaart')`, 5000);
    s = await js(`({ kaarten: document.querySelectorAll('.mk-toevoeg-kaart').length, plekken: [...document.querySelectorAll('.mk-toevoegen__plek option')].map(o => o.value).join(), plek: document.querySelector('.mk-toevoegen__plek select').value, lijn: !document.querySelector('.mk-builder-lijn').hidden })`);
    check('Paneel: blokken, plek onder het gekozen blok (5 plekken), lijn op de pagina', s.kaarten > 0 && s.plekken === '0,1,2,3,4' && s.plek === '3' && s.lijn, JSON.stringify(s));
    await screenshot('t5-4-plek-kiezen');
    await js(`(() => { const p = document.querySelector('.mk-toevoegen__plek select'); p.value = '1'; p.dispatchEvent(new Event('change')); })()`);
    await naHerladen(() => js(`document.querySelector('.mk-toevoeg-kaart[data-naam="mk/kolommen"]').click()`));
    check('Toegevoegd op plek 2 (bovenaan na het Kruimelpad)', JSON.stringify(namen()) === JSON.stringify(['mk/breadcrumbs', 'mk/kolommen:Wie wij zijn', 'mk/voorbeeld:Voorbeeld titel', 'mk/kolommen:Blok A!', 'mk/kolommen:Blok B']), namen().join(' | '));
    check('Nieuw blok geselecteerd en licht op', await js(`(() => { const b = document.querySelector('.mk-blok-geselecteerd'); return b && b.dataset.mkBlokNr === '1' && b.classList.contains('mk-blok-nieuw'); })()`));
    await screenshot('t5-5-toegevoegd');

    // ═══ Link met eigen dialoog ═══
    kop('Link toevoegen');
    await klik('[data-mk-blok-nr="1"] [data-mk-veld="kolommen_0_tekst"]');
    await js(`(() => { const el = document.querySelector('[data-mk-blok-nr="1"] [data-mk-veld="kolommen_0_tekst"]'); const t = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode(); const r = document.createRange(); r.setStart(t, 0); r.setEnd(t, 4); const s = getSelection(); s.removeAllRanges(); s.addRange(r); })()`);
    await klik('.mk-builder-werkbalk [data-cmd=link]');
    s = await js(`(() => { const d = document.querySelector('.mk-builder-dialoog'); return d ? { titel: d.querySelector('h2').textContent, invoer: document.activeElement.tagName } : null; })()`);
    check('Eigen dialoog in plaats van prompt(), met invoerveld', s && s.titel === 'Link' && s.invoer === 'INPUT', JSON.stringify(s));
    await js(`document.activeElement.value = ''`);
    await cdp('Input.insertText', { text: 'https://mediakanjers.nl/' });
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await cdp('Input.dispatchKeyEvent', { type: 'char', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13 });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await wacht(400);
    s = await js(`document.querySelector('[data-mk-blok-nr="1"] [data-mk-veld="kolommen_0_tekst"]').innerHTML`);
    check('Link gezet op de geselecteerde tekst', /<a href="https:\/\/mediakanjers\.nl\/">/.test(s) && await js(`!!document.querySelector('[data-mk-blok-nr="1"] [data-mk-veld="kolommen_0_tekst"].is-gewijzigd')`), s.slice(0, 120));
    await klik('[data-actie=annuleren]');

    // ═══ Terugval: met losse HTML op de pagina ═══
    kop('Met losse HTML (terugval: herladen)');
    wp('inhoud', PAGE);
    wp('lock', PAGE);
    await laad(EDIT);
    await selecteer('Blok A');
    await naHerladen(() => klik('[data-actie=omlaag]'));
    check('Verplaatst met herladen, volgorde klopt', JSON.stringify(namen()) === JSON.stringify(['mk/breadcrumbs', 'html', 'mk/kolommen:Blok A', 'mk/voorbeeld:Voorbeeld titel', 'mk/kolommen:Blok B', 'mk/kolommen']), namen().join(' | '));
    check('Na herladen: blok geselecteerd, Ongedaan maken zichtbaar', await js(`document.querySelector('.mk-blok-geselecteerd')?.dataset.mkBlokNr === '2' && !document.querySelector('[data-actie=ongedaan]').hidden`));

    // ═══ Editor ═══
    kop('Editor');
    await laad(`https://mkbase.test/wp-admin/post.php?post=${PAGE}&action=edit`, `!!(window.wp && wp.data && wp.data.select('core/block-editor').getBlocks().length)`);
    await wacht(2500);
    const ed = await js(`(() => { const bl = wp.data.select('core/block-editor').getBlocks(); return { namen: bl.map(b => b.name), ongeldig: bl.filter(b => b.isValid === false).length }; })()`);
    check('Editor opent de pagina zonder ongeldige blokken', ed.ongeldig === 0 && ed.namen.length === 6, JSON.stringify(ed));

    check('Geen enkel standaardvenster van de browser (alert/confirm/prompt)', dialogen.filter((t) => t !== 'beforeunload').length === 0, dialogen.join(','));
    const fouten = events.filter((e) => e.method === 'Runtime.exceptionThrown');
    check('Geen JavaScript-fouten', fouten.length === 0, fouten.length);
} catch (e) {
    resultaten.push('AFGEBROKEN: ' + e.stack);
} finally {
    const ok = resultaten.filter((r) => r.startsWith('OK')).length, f = resultaten.filter((r) => r.startsWith('FOUT')).length;
    console.log(resultaten.join('\n') + `\n\nTotaal: ${ok} OK, ${f} FOUT`);
    try { await cdp('Runtime.evaluate', { expression: 'window.onbeforeunload = null' }); } catch {}
    try { ws?.close(); } catch {}
    chrome?.kill();
}
