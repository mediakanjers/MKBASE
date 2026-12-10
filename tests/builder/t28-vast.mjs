// Fase E: vaste blokken (gesynchroniseerde patronen)
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
const SP = process.argv[2];
const S = JSON.parse(readFileSync(`${SP}/t3-state.json`, 'utf8'));
import { PHP, CHROME, WP_LOAD } from './omgeving.mjs';
const php = (...a) => execFileSync(PHP, a, { encoding: 'utf8' }).trim();
const V = JSON.parse(php(`${SP}/vast-setup.php`, 'opbouwen'));
const wp = (code) => php('-r', `define('WP_USE_THEMES', false); require '${WP_LOAD}'; ${code}`);
const inhoud = (id) => wp(`echo get_post_field('post_content', ${id}, 'raw');`);
const lock = (id) => wp(`delete_post_meta(${id}, '_edit_lock');`);
const PORT = 9370;
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${SP}/chrome-t28`, '--ignore-certificate-errors', '--window-size=1400,1000', 'about:blank'], { stdio: 'ignore' });
const wacht = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pending = new Map(); const fouten = []; let okN = 0, foutN = 0;
const cdp = (m, p = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const js = async (e) => { const r = await cdp('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) console.log('  JS-fout in test:', r.exceptionDetails.exception?.description?.split('\n')[0]); return r.result?.value; };
async function tot(e, ms = 15000) { for (let t = 0; t < ms; t += 100) { if (await js(e)) return true; await wacht(100); } return false; }
async function beweeg(x, y) { await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); }
async function klik(sel) { const p = await js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: r.left + Math.min(r.width / 2, 40), y: r.top + r.height / 2 }; })()`); if (!p) { console.log('  (niet gevonden: ' + sel + ')'); return; } await beweeg(p.x - 3, p.y); await beweeg(p.x, p.y); for (const t of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type: t, x: p.x, y: p.y, button: 'left', clickCount: 1 }); await wacht(400); }
async function klikXY(x, y) { await beweeg(x, y); for (const t of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type: t, x, y, button: 'left', clickCount: 1 }); await wacht(400); }
// Een sectie kiezen: klik in de hoek van het blok (niet op een kolom of onderdeel)
async function kiesSectie(sel) { const p = await js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.scrollIntoView({block:'center'}); const r = el.getBoundingClientRect(); return { x: r.left + 4, y: r.top + 4 }; })()`); await klikXY(p.x, p.y); }
// Een kolom kiezen: klik op een plek in de kolom waar geen onderdeel staat
async function kiesKolom(sel) { const p = await js(`(() => { const rij = document.querySelector(${JSON.stringify(sel)}); rij.scrollIntoView({block:'center'}); const r = rij.getBoundingClientRect(); for (const [fx, fy] of [[0.98,0.98],[0.02,0.98],[0.98,0.02],[0.5,0.99],[0.99,0.5],[0.01,0.5]]) { const x = r.left + r.width * fx, y = r.top + r.height * fy; const el = document.elementFromPoint(x, y); if (el && el.closest('[data-mk-rij]') === rij && !el.closest('[data-mk-item], .mk-ui')) return { x, y }; } return null; })()`); if (p) return klikXY(p.x, p.y); await klik(`${sel} [data-mk-item]`); await js(`document.activeElement.blur()`); await js(`[...document.querySelectorAll('.mk-builder-pad button')].find(b => /^Kolom /.test(b.textContent))?.click()`); await wacht(400); }
async function shot(naam) { const r = await cdp('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${SP}/${naam}.png`, Buffer.from(r.data, 'base64')); }
const check = (n, v, info = '') => { v ? okN++ : foutN++; console.log((v ? 'OK   ' : 'FOUT ') + n + (info !== '' ? '  — ' + info : '')); };
async function laad(url) { lock(V.pagina1); lock(V.ref); await cdp('Page.navigate', { url: url + '?mk_bewerken=1' }); await tot(`document.readyState === 'complete' && !!document.querySelector('.mk-builder-balk')`, 40000); await wacht(1500); await tot(`!document.querySelector('.mk-notifications--blok') || !!document.querySelector('.mk-melding-weg')`, 4000); await js(`document.querySelectorAll('.mk-melding-weg').forEach(k => k.click())`); await wacht(200); }
const VAST = `[data-mk-vast="${V.ref}"]`;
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
    await laad(V.url1);

    console.log('\n## Vast blok op de pagina');
    check('Vast blok gemarkeerd: groen kader', await js(`!!document.querySelector('${VAST}') && getComputedStyle(document.querySelector('${VAST}')).outlineStyle === 'dashed'`));
    await kiesSectie(`${VAST}`);
    await wacht(400);
    const balk = await js(`JSON.stringify({ naam: document.querySelector('.mk-builder-blokbalk__naam').textContent, label: document.querySelector('.mk-builder-paneel .mk-builder-blokbalk__vastlabel').textContent, info: !document.querySelector('.mk-builder-paneel__vastinfo').hidden, editor: document.querySelector('[data-actie=vast-editor]').getAttribute('href'), bewerken: document.querySelector('.mk-builder-paneel [data-actie=instellingen]').hidden, maken: document.querySelector('[data-actie=vast-maken]').hidden })`);
    const b = JSON.parse(balk);
    check('Werkbalk "Vast blok: MK vast test"; paneel "Vast blok · staat op 2 pagina\'s" met Openen in de editor', b.naam === 'Vast blok: MK vast test' && b.label === "Vast blok · staat op 2 pagina's" && b.info && b.editor.includes(`post=${V.ref}&action=edit`) && !b.bewerken && b.maken, balk);
    check('Sectiekader groen', await js(`document.querySelector('.mk-builder-sectie').classList.contains('is-vast')`));
    await shot('t28-1-vast');

    console.log('\n## Tekst in het vaste blok');
    const titelVast = `${VAST} [data-mk-veld="kolommen_0_titel_tekst"], [data-mk-post="${V.ref}"][data-mk-veld="kolommen_0_titel_tekst"]`;
    await klik(`[data-mk-post="${V.ref}"][data-mk-veld="kolommen_0_titel_tekst"]`);
    await cdp('Input.insertText', { text: ' overal' });
    await klik('.mk-builder-balk__titel');
    check('Waarschuwing: verandert op alle 2 pagina\'s', /alle 2 pagina's/.test(await js(`document.querySelector('.mk-builder-balk__status').textContent`)), await js(`document.querySelector('.mk-builder-balk__status').textContent`));
    check('Knop "Opslaan in vast blok (1)"; gewone Opslaan blijft uit', (await js(`!document.querySelector('[data-actie=opslaan-vast]').hidden && document.querySelector('[data-actie=opslaan-vast] .mk-builder-teller').textContent === '1'`)) && (await js(`document.querySelector('[data-actie=opslaan]').disabled`)));
    await shot('t28-2-vast-gewijzigd');
    const pagina1Voor = inhoud(V.pagina1);
    await js(`document.querySelector('[data-actie=opslaan-vast]').click()`);
    await tot(`/Vast blok opgeslagen/.test(document.querySelector('.mk-builder-balk__status').textContent)`, 15000);
    check('Opgeslagen in het vaste blok', /Vaste titel overal|Vaste overal titel|overal/.test(inhoud(V.ref)), inhoud(V.ref).match(/"kolommen_0_titel_tekst":"[^"]*"/)?.[0]);
    check('Pagina zelf niet gewijzigd', inhoud(V.pagina1) === pagina1Voor);
    const html2 = await (await fetch(V.url2 + '?nc=' + Date.now())).text();
    check('Pagina 2 toont de nieuwe tekst (gesynchroniseerd)', /overal/.test(html2));

    console.log('\n## Vast blok volledig bewerken');
    const data = (id) => JSON.parse(wp(`echo json_encode(parse_blocks(get_post_field('post_content', ${id}, 'raw'))[0]['attrs']['data'] ?? null);`));
    const p1 = inhoud(V.pagina1);
    await js(`document.querySelector('${VAST}').scrollIntoView({ block: 'center' })`);
    await kiesSectie(`${VAST}`);
    check("Paneel van de sectie: groene melding met alle 2 pagina's", await tot(`/alle 2 pagina's/.test(document.querySelector('.mk-builder-snel.is-vast .mk-builder-vastmelding')?.textContent || '') && !!document.querySelector('.mk-builder-snel .mk-snel-tegel')`, 8000));
    await shot('t28-5-snel');
    const verhVoor = data(V.ref).verhouding;
    await js(`[...document.querySelectorAll('.mk-builder-snel .mk-snel-tegel')].find(t => !t.classList.contains('is-actief')).click()`);
    check('Snelle keuze telt bij Opslaan in vast blok, niet bij de pagina', await tot(`!document.querySelector('[data-actie=opslaan-vast]').hidden && document.querySelector('[data-actie=opslaan-vast] .mk-builder-teller').textContent === '1' && document.querySelector('[data-actie=opslaan]').disabled`, 8000), await js(`document.querySelector('[data-actie=opslaan-vast] .mk-builder-teller').textContent`));
    await js(`document.querySelector('[data-actie=opslaan-vast]').click()`);
    await tot(`/Vast blok opgeslagen/.test(document.querySelector('.mk-builder-balk__status').textContent)`, 15000);
    check('Indeling opgeslagen in het vaste blok, pagina niet geraakt', data(V.ref).verhouding !== verhVoor && inhoud(V.pagina1) === p1, verhVoor + ' → ' + data(V.ref).verhouding);
    const html2b = await (await fetch(V.url2 + '?nc=' + Date.now())).text();
    check('Pagina 2 heeft de nieuwe indeling', html2b.includes(data(V.ref).verhouding), data(V.ref).verhouding);

    await kiesKolom(`${VAST} [data-mk-rij-nr="0"]`);
    check('Paneel van de kolom: groene melding', await tot(`!!document.querySelector('.mk-builder-snel.is-vast .mk-builder-vastmelding') && !!document.querySelector('.mk-inhoud-chip')`, 8000));
    await shot('t28-6-kolom');
    const typeVoor = JSON.stringify(data(V.ref).kolommen_0_type);
    const chip = await js(`(() => { const c = [...document.querySelectorAll('.mk-inhoud-chip')].find(c => c.textContent === '✓ Knop'); if (!c) return null; c.click(); return c.textContent; })()`);
    check("Onderdeel toegevoegd: melding vaste blok, alle 2 pagina's", await tot(`/vaste blok, op alle 2 pagina's/.test(document.querySelector('.mk-builder-balk__status').textContent)`, 15000), chip + ' / ' + await js(`document.querySelector('.mk-builder-balk__status').textContent`));
    check('Opgeslagen in het vaste blok, pagina niet geraakt', JSON.stringify(data(V.ref).kolommen_0_type) !== typeVoor && inhoud(V.pagina1) === p1, typeVoor + ' → ' + JSON.stringify(data(V.ref).kolommen_0_type));
    check('Kolom in vast blok nog steeds bewerkbaar (markeringen)', await js(`!!document.querySelector('${VAST} [data-mk-rij-nr="0"]') && !!document.querySelector('${VAST} [data-mk-post="${V.ref}"]')`));
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await wacht(300);

    await kiesSectie(`${VAST}`);
    await js(`document.querySelector('.mk-builder-paneel [data-actie=instellingen]').click()`);
    check("Venster: groene melding en knop Opslaan voor alle 2 pagina's", await tot(`!!document.querySelector('.mk-builder-lade.is-vast .mk-builder-vastmelding') && document.querySelector('.mk-builder-lade [data-actie=bewaar]').textContent === "Opslaan voor alle 2 pagina's" && !!document.querySelector('.mk-builder-lade .acf-block-fields')`, 20000));
    await wacht(800);
    await shot('t28-7-venster');
    await js(`document.querySelector('.mk-builder-lade [data-actie=bewaar]').click()`);
    // Wachten op de herladen pagina: de melding staat pas in de nieuwe balk
    await tot(`document.readyState === 'complete' && /Vast blok opgeslagen/.test(document.querySelector('.mk-builder-balk__status')?.textContent || '')`, 40000);
    check('Venster opgeslagen: melding na herladen, pagina niet geraakt', /Vast blok opgeslagen/.test(await js(`document.querySelector('.mk-builder-balk__status').textContent`)) && inhoud(V.pagina1) === p1, await js(`document.querySelector('.mk-builder-balk__status').textContent`));

    console.log('\n## Gewone tekst op dezelfde pagina');
    const vastVoor = inhoud(V.ref);
    await klik(`[data-mk-blok-nr="0"] [data-mk-veld="kolommen_0_titel_tekst"]`);
    await cdp('Input.insertText', { text: ' pagina' });
    await klik('.mk-builder-balk__titel');
    check('Gewone Opslaan aan, vast-knop weg', (await js(`!document.querySelector('[data-actie=opslaan]').disabled`)) && (await js(`document.querySelector('[data-actie=opslaan-vast]').hidden`)));
    await js(`document.querySelector('[data-actie=opslaan]').click()`);
    await tot(`document.querySelector('.mk-builder-balk__status').firstChild?.textContent === 'Opgeslagen'`, 15000);
    check('Pagina opgeslagen, vaste blok niet geraakt', /pagina/.test(inhoud(V.pagina1)) && inhoud(V.ref) === vastVoor);

    console.log('\n## Vast blok maken van een gewoon blok');
    await kiesSectie(`[data-mk-blok-nr="0"]`);
    await wacht(400);
    check('Paneel: knop Vast blok maken', await js(`!document.querySelector('[data-actie=vast-maken]').hidden`));
    await js(`document.querySelector('[data-actie=vast-maken]').click()`);
    await tot(`document.querySelector('.mk-builder-dialoog__titel')?.textContent === 'Vast blok maken'`, 4000);
    await shot('t28-3-maken');
    await js(`(() => { const i = document.querySelector('.mk-builder-dialoog input'); i.value = 'MK vast nieuw'; document.querySelector('.mk-builder-dialoog form').requestSubmit(); })()`);
    await wacht(1500);
    await tot(`document.readyState === 'complete' && !!document.querySelector('.mk-builder-balk')`, 30000);
    await wacht(1200);
    const nieuwRef = +wp(`echo (int) get_page_by_title('MK vast nieuw', OBJECT, 'wp_block')?->ID;`);
    check('Nieuw vast blok bestaat, pagina verwijst ernaar', nieuwRef > 0 && inhoud(V.pagina1).includes(`"ref":${nieuwRef}`) && /pagina/.test(inhoud(nieuwRef)), String(nieuwRef));
    check('Op de pagina: nu twee vaste blokken', (await js(`document.querySelectorAll('[data-mk-vast]').length`)) === 2);

    console.log('\n## Vast blok toevoegen');
    await js(`document.querySelector('[data-actie=toevoegen]').click()`);
    await tot(`!!document.querySelector('.mk-toevoegen__tabs [data-tab=vast]')`, 5000);
    await js(`document.querySelector('.mk-toevoegen__tabs [data-tab=vast]').click()`); await wacht(300);
    const vaste = await js(`[...document.querySelectorAll('.mk-toevoeg-kaart--vast strong')].map(t => t.textContent)`);
    check('Blok toevoegen: tabblad Vaste blokken', vaste.includes('MK vast test') && vaste.includes('MK vast nieuw'), JSON.stringify(vaste));
    check('Vast blok: voorbeeld van de inhoud', await tot(`!!document.querySelector('.mk-toevoeg-kaart--vast .mk-toevoeg-kaart__beeld.is-geladen')`, 15000));
    await shot('t28-4-toevoegen');
    await js(`(() => { const p = document.querySelector('.mk-toevoegen__plek select'); p.value = p.options[p.options.length - 1].value; p.dispatchEvent(new Event('change')); })()`);
    await js(`[...document.querySelectorAll('.mk-toevoeg-kaart--vast')].find(k => k.textContent.includes('MK vast test')).click()`);
    await wacht(1500);
    await tot(`document.readyState === 'complete' && !!document.querySelector('.mk-builder-balk')`, 30000);
    await wacht(1000);
    check('Toegevoegd onderaan: verwijzing naar MK vast test', (inhoud(V.pagina1).match(new RegExp(`"ref":${V.ref}}`, 'g')) || []).length === 2);

    console.log('\n## Bezoeker');
    const h = await (await fetch(V.url1 + '?nc=' + Date.now())).text();
    check('Bezoeker: geen builder-markeringen', !/data-mk-(vast|post|veld)/.test(h) && /overal/.test(h));

    console.log('\nJS-fouten:', JSON.stringify(fouten));
    if (fouten.length) foutN++;
    console.log(`Totaal: ${okN} OK, ${foutN} FOUT`);
    await js(`window.onbeforeunload = null`);
} finally {
    ws?.close(); chrome.kill();
    console.log(php(`${SP}/vast-setup.php`, 'opruimen'));
}
