// Blok A: balk bovenin, zijpaneel, kiezen op niveau (sectie, kolom, onderdeel) met pad, Esc omhoog,
// aanwijzen = alleen een dunne lijn, en niets van de builder over de tekst
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
const SP = process.argv[2];
const S = JSON.parse(readFileSync(`${SP}/t3-state.json`, 'utf8'));
const EDIT = S.url + '?mk_bewerken=1', PORT = 9368;
import { PHP, CHROME } from './omgeving.mjs';
const php = (...a) => execFileSync(PHP, a, { encoding: 'utf8' }).trim();
php(`${SP}/t3-wp.php`, 'inhoud', String(S.page), 'zonderhtml');
php(`${SP}/t3-wp.php`, 'lock', String(S.page));
const data = (nr) => JSON.parse(php(`${SP}/t3-wp.php`, 'data', String(S.page), String(nr)));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${SP}/chrome-t30`, '--ignore-certificate-errors', '--window-size=1440,1000', 'about:blank'], { stdio: 'ignore' });
const wacht = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pending = new Map(); const fouten = []; let okN = 0, foutN = 0;
const cdp = (m, p = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const js = async (e) => { const r = await cdp('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) console.log('  JS-fout in test:', r.exceptionDetails.exception?.description?.split('\n')[0]); return r.result?.value; };
async function tot(e, ms = 15000) { for (let t = 0; t < ms; t += 100) { if (await js(e)) return true; await wacht(100); } return false; }
async function beweeg(x, y) { await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); }
async function klikXY(x, y) { await beweeg(x, y); for (const t of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type: t, x, y, button: 'left', clickCount: 1 }); await wacht(400); }
async function toets(key, code, vk) { for (const t of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type: t, key, code, windowsVirtualKeyCode: vk }); await wacht(250); }
async function pos(sel, dx = 0.5, dy = 0.5) { return js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el || el.hidden) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width * ${dx}, y: r.top + r.height * ${dy}, top: r.top, left: r.left, right: r.right, bottom: r.bottom, w: r.width, h: r.height }; })()`); }
async function klik(sel, dx, dy) { await js(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({ block: 'center' })`); await wacht(200); const p = await pos(sel, dx, dy); await klikXY(p.x, p.y); }
async function shot(naam) { const r = await cdp('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${SP}/${naam}.png`, Buffer.from(r.data, 'base64')); }
const check = (n, v, info = '') => { v ? okN++ : foutN++; console.log((v ? 'OK   ' : 'FOUT ') + n + (info !== '' ? '  — ' + info : '')); };
const A = `[data-mk-blok-nr="1"]`;
const pad = () => js(`[...document.querySelectorAll('.mk-builder-pad .mk-builder-pad__stap')].map(s => s.textContent).join(' › ')`);
try {
    let d; for (let i = 0; i < 50; i++) { await wacht(200); try { d = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); break; } catch {} }
    ws = new WebSocket(d.find((x) => x.type === 'page').webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    ws.onmessage = (m) => { const x = JSON.parse(m.data); if (x.id && pending.has(x.id)) { pending.get(x.id)(x.result); pending.delete(x.id); } else if (x.method === 'Runtime.exceptionThrown') fouten.push(x.params.exceptionDetails.exception?.description?.split('\n')[0]); };
    await cdp('Page.enable'); await cdp('Runtime.enable');
    const c = S.cookies.admin;
    await cdp('Network.setCookie', { name: c.logged_in[0], value: c.logged_in[1], domain: 'mkbase.test', path: '/', secure: true, httpOnly: true });
    await cdp('Network.setCookie', { name: c.auth[0], value: c.auth[1], domain: 'mkbase.test', path: '/wp-admin', secure: true, httpOnly: true });
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp('Page.navigate', { url: EDIT });
    await tot(`document.readyState === 'complete' && !!document.querySelector('.mk-builder-balk') && !!document.querySelector('.mk-builder-paneel')`, 40000);
    await tot(`!document.querySelector('.mk-notifications--blok') || !!document.querySelector('.mk-melding-weg')`, 4000); await js(`document.querySelectorAll('.mk-melding-weg').forEach(k => k.click())`); await wacht(200); // zwevende melding van de site wegzetten (ligt anders over kolom 2)
    await wacht(1500);

    console.log('\n## Balk bovenin en paneel');
    const balk = await pos('.mk-builder-balk');
    const wp = await js(`document.getElementById('wpadminbar')?.offsetHeight || 0`);
    check('Balk bovenin, direct onder de beheerbalk, over de volle breedte', Math.abs(balk.top - wp) < 2 && balk.w >= 1400, JSON.stringify(balk));
    const paneel = await pos('.mk-builder-paneel');
    check('Paneel rechts, 360 px, onder de balk', !!paneel && Math.round(paneel.w) === 360 && Math.abs(paneel.top - balk.bottom) < 2 && Math.abs(paneel.right - (await js(`document.documentElement.clientWidth`))) < 2, JSON.stringify(paneel));
    check('Pagina wordt smaller (niets onder het paneel)', (await js(`parseFloat(getComputedStyle(document.body).marginRight)`)) === 360);
    check('Niets gekozen: paneel met uitleg', /Kies wat je wilt aanpassen/.test(await js(`document.querySelector('.mk-builder-paneel__vak').textContent`)));
    await shot('t30-1-start');

    console.log('\n## Aanwijzen');
    await js(`document.querySelector('${A}').scrollIntoView({ block: 'center' })`); await wacht(300);
    const blokA = await pos(A);
    await beweeg(blokA.x - 4, blokA.top + 10); await beweeg(blokA.x, blokA.top + 12); await wacht(400);
    check('Aanwijzen: dunne lijn met de naam, niets gekozen', (await js(`!document.querySelector('.mk-builder-aanwijs').hidden && document.querySelector('.mk-builder-aanwijs span').textContent === 'Kolommen'`)) && !(await js(`!!document.querySelector('.mk-blok-geselecteerd')`)));

    console.log('\n## Kiezen: sectie');
    const kop0 = await pos(`${A} [data-mk-rij-nr="0"]`);
    await klikXY(blokA.left + 4, blokA.top + 4);
    check('Klik in de sectie: sectie gekozen, pad tot de sectie', (await js(`!!document.querySelector('${A}.mk-blok-geselecteerd')`)) && (await pad()) === 'MK Builder test › Kolommen', await pad());
    await tot(`!!document.querySelector('.mk-builder-paneel .mk-snel-ruimte')`, 8000);
    check('Paneel: instellingen van de sectie (verhouding, ruimte) en acties', (await js(`!!document.querySelector('.mk-builder-paneel .mk-snel-tegel')`)) && (await js(`!document.querySelector('.mk-builder-paneel__acties').hidden && !document.querySelector('.mk-builder-paneel [data-actie=instellingen]').hidden`)));
    check('Werkbalk boven het blok: alleen slepen, naam en mini-acties', (await js(`[...document.querySelectorAll('.mk-builder-blokbalk button')].filter(b => b.offsetParent).map(b => b.dataset.actie || 'greep').join(',')`)) === 'greep,omhoog,omlaag,dupliceer,verwijder', await js(`[...document.querySelectorAll('.mk-builder-blokbalk button')].filter(b => b.offsetParent).map(b => b.dataset.actie || 'greep').join(',')`));
    await shot('t30-2-sectie');

    console.log('\n## Kiezen: kolom');
    const k2 = await pos(`${A} [data-mk-rij-nr="1"]`, 0.5, 0.97);
    await klikXY(k2.x, k2.y);
    check('Klik in kolom 2 (naast de inhoud): kolom gekozen', (await pad()) === 'MK Builder test › Kolommen › Kolom 2' && (await js(`document.querySelector('${A} [data-mk-rij-nr="1"]').classList.contains('mk-keuze-rij')`)), await pad());
    await tot(`!!document.querySelector('.mk-builder-paneel .mk-inhoud-chips')`, 8000);
    check('Paneel: inhoud en ruimte van de kolom', (await js(`!!document.querySelector('.mk-builder-paneel .mk-snel-ruimte')`)) && (await js(`document.querySelector('.mk-builder-paneel__acties').hidden`)));

    console.log('\n## Kiezen: onderdeel');
    await klik(`${A} [data-mk-rij-nr="0"] [data-mk-item="titel"]`);
    check('Klik op de titel: onderdeel gekozen, pad tot Titel', (await pad()) === 'MK Builder test › Kolommen › Kolom 1 › Titel', await pad());
    check('Je typt meteen in de titel', await js(`document.activeElement === document.querySelector('${A} [data-mk-rij-nr="0"] [data-mk-item="titel"]')`));
    check('Paneel: kopniveau, acties (omhoog/omlaag/toevoegen/weghalen)', (await js(`!!document.querySelector('.mk-builder-paneel .mk-snel-niveaus')`)) && (await js(`['item-omhoog','item-omlaag','item-toevoegen','item-weg'].every(a => !!document.querySelector('.mk-builder-paneel [data-actie=' + a + ']'))`)));
    check('Niets van de builder over de titel', await js(`(() => { const r = document.querySelector('${A} [data-mk-item="titel"]').getBoundingClientRect(); return ![...document.querySelectorAll('.mk-ui, .mk-builder-zweefknop')].some(el => { if (!el.offsetParent || el.closest('.mk-builder-paneel, .mk-builder-balk')) return false; const b = el.getBoundingClientRect(); return b.right > r.left && b.left < r.right && b.bottom > r.top && b.top < r.bottom; }); })()`));
    await shot('t30-3-onderdeel');

    console.log('\n## Pad en Esc');
    await js(`document.activeElement.blur()`); await wacht(200);
    await toets('Escape', 'Escape', 27);
    check('Esc: naar de kolom', (await pad()) === 'MK Builder test › Kolommen › Kolom 1', await pad());
    await toets('Escape', 'Escape', 27);
    check('Esc: naar de sectie', (await pad()) === 'MK Builder test › Kolommen', await pad());
    await klik(`${A} [data-mk-rij-nr="0"] [data-mk-item="knop"]`);
    await js(`document.activeElement.blur()`); await wacht(200);
    await js(`[...document.querySelectorAll('.mk-builder-pad button')].find(b => b.textContent === 'Kolommen').click()`); await wacht(300);
    check('Stap in het pad: terug naar de sectie', (await pad()) === 'MK Builder test › Kolommen', await pad());
    await toets('Escape', 'Escape', 27);
    check('Esc op sectie: niets gekozen', !(await js(`!!document.querySelector('.mk-blok-geselecteerd')`)) && /Kies wat je wilt aanpassen/.test(await js(`document.querySelector('.mk-builder-paneel__vak').textContent`)));

    console.log('\n## Onderdeel in het paneel');
    await klik(`${A} [data-mk-rij-nr="0"] [data-mk-item="knop"]`);
    check('Knop: link in het paneel (geen knop over de pagina)', (await js(`!!document.querySelector('.mk-builder-paneel .mk-paneel-link input')`)) && !(await js(`!!document.querySelector('.mk-builder-zweefknop--link, .mk-builder-zweefknop--niveau, .mk-builder-zweefknop--itemweg')`)));
    await js(`document.activeElement.blur()`); await wacht(200);
    await js(`document.querySelector('.mk-builder-paneel [data-actie=item-omhoog]').click()`);
    check('Omhoog in het paneel: knop staat boven de tekst, meteen opgeslagen', await tot(`[...document.querySelectorAll('${A} [data-mk-rij-nr="0"] [data-mk-item]')].map(e => e.dataset.mkItem).join() === 'titel,knop,tekst'`, 15000) && (data(1).kolommen_0_volgorde || '').startsWith('titel,knop,tekst'), data(1).kolommen_0_volgorde);
    await wacht(500);
    check('Na het verplaatsen: nog steeds de knop gekozen', (await pad()) === 'MK Builder test › Kolommen › Kolom 1 › Knop', await pad());
    await shot('t30-4-na-omhoog');

    console.log('\n## Iets ertussen zetten');
    const tussenY = await js(`(() => { const a = document.querySelector('${A} [data-mk-rij-nr="0"] [data-mk-item="titel"]').getBoundingClientRect(); const b = document.querySelector('${A} [data-mk-rij-nr="0"] [data-mk-item="knop"]').getBoundingClientRect(); return { x: a.left + 40, y: (a.bottom + b.top) / 2 }; })()`);
    await beweeg(tussenY.x, tussenY.y - 1); await beweeg(tussenY.x, tussenY.y); await wacht(300);
    const tk = await pos('.mk-item-tussen');
    check('Ruimte tussen titel en knop aanwijzen: lijn met plusje, niet over de tekst', !!tk && tk.h <= 20 && (await js(`(() => { const k = document.querySelector('.mk-item-tussen').getBoundingClientRect(); return ['titel','knop'].every(s => { const r = document.querySelector('${A} [data-mk-rij-nr="0"] [data-mk-item="' + s + '"]').getBoundingClientRect(); return k.top >= r.bottom - 2 || k.bottom <= r.top + 2; }); })()`)), JSON.stringify(tk));
    await shot('t30-5-tussen');
    await klikXY(tk.x, tk.y);
    check('Klik: kiezen wat erbij komt (Tekst staat er al in)', await tot(`document.querySelectorAll('.mk-builder-paneel .mk-inhoud-chip').length > 0`, 8000));
    await toets('Escape', 'Escape', 27);

    console.log('\n## Ruimte als banden');
    const k1 = await pos(`${A} [data-mk-rij-nr="1"]`, 0.5, 0.97);
    await klikXY(k1.x, k1.y);
    check('Kolom gekozen: 4 ruimtebanden, geen greepje meer', await tot(`document.querySelectorAll('.mk-ruimteband').length === 4`, 8000) && !(await js(`!!document.querySelector('.mk-kolom-padding')`)));
    const boven = await pos('.mk-ruimteband--boven');
    await beweeg(boven.x, boven.y);
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: boven.x, y: boven.y, button: 'left', buttons: 1, clickCount: 1 });
    // De ruimte volgt de muis; slepen tot het label "Normaal" zegt
    let dy = 0;
    for (let i = 1; i <= 60; i++) {
        dy = i * 2;
        await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: boven.x, y: boven.y + dy, button: 'left', buttons: 1 }); await wacht(25);
        if ((await js(`document.querySelector('.mk-ruimteband--boven .mk-ruimteband__label').textContent`)) === 'Boven · Normaal') break;
    }
    const tijdens = parseFloat(await js(`getComputedStyle(document.querySelector('${A} [data-mk-rij-nr="1"]')).paddingTop`));
    check('Tijdens slepen: label "Boven · Normaal" en de ruimte volgt de muis', (await js(`document.querySelector('.mk-ruimteband--boven .mk-ruimteband__label').textContent`)) === 'Boven · Normaal' && tijdens > 20 && tijdens < 64, await js(`document.querySelector('.mk-ruimteband--boven .mk-ruimteband__label').textContent`) + ' ' + tijdens);
    await shot('t30-6-band-slepen');
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: boven.x, y: boven.y + dy, button: 'left', buttons: 0, clickCount: 1 });
    check('Loslaten: glijdt naar Normaal, snelle keuze (teller 1), na het live voorbeeld 40px', await tot(`document.querySelector('[data-actie=opslaan] .mk-builder-teller').textContent === '1' && getComputedStyle(document.querySelector('${A} [data-mk-rij-nr="1"]')).paddingTop === '40px' && document.querySelector('${A} [data-mk-rij-nr="1"]').classList.contains('mk-ruimte-boven-normaal')`, 10000));
    check('Paneel toont dezelfde keuze (Boven: Normaal)', await tot(`document.querySelector('.mk-builder-paneel .mk-snel-ruimte__kant--boven')?.value === 'normaal'`, 5000), await js(`document.querySelector('.mk-builder-paneel .mk-snel-ruimte__kant--boven')?.value`));
    await klik('.mk-builder-balk [data-actie=opslaan]');
    await tot(`document.querySelector('.mk-builder-balk__status').firstChild?.textContent === 'Opgeslagen'`, 15000);
    check('Opgeslagen: kolommen_1_kolom_ruimte_boven = normaal', data(1).kolommen_1_kolom_ruimte_boven === 'normaal', data(1).kolommen_1_kolom_ruimte_boven);
    await toets('Escape', 'Escape', 27);
    check('Sectie gekozen: banden om de hele sectie', await tot(`document.querySelectorAll('.mk-ruimteband').length === 4 && Math.abs(document.querySelector('.mk-ruimteband--boven').getBoundingClientRect().width - document.querySelector('${A}').getBoundingClientRect().width) < 2`, 8000));

    console.log('\n## Slepen in de kolom met het greepje');
    const volg = () => js(`[...document.querySelectorAll('${A} [data-mk-rij-nr="0"] [data-mk-item]')].map(e => e.dataset.mkItem).join(',')`);
    const voorSlepen = await volg();
    await klik(`${A} [data-mk-rij-nr="0"] [data-mk-item="tekst"]`);
    await js(`document.activeElement.blur()`); await wacht(300);
    const tekstEl = await pos(`${A} [data-mk-rij-nr="0"] [data-mk-item="tekst"]`);
    const greep = await pos('.mk-builder-keuzebalk [data-actie=item-slepen]');
    check('Gekozen tekst: greepje in het handvat erboven (niet over de tekst); geen losse greepjes', !!greep && greep.bottom <= tekstEl.top + 1 && !(await js(`!!document.querySelector('.mk-builder-zweefknop--itemgreep')`)), JSON.stringify({ greep, tekst: tekstEl.top }));
    await shot('t30-7-greep');
    const eersteTop = await js(`document.querySelector('${A} [data-mk-rij-nr="0"] [data-mk-item]').getBoundingClientRect().top`);
    await beweeg(greep.x, greep.y);
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: greep.x, y: greep.y, button: 'left', buttons: 1, clickCount: 1 });
    for (let i = 1; i <= 12; i++) { await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: greep.x + 30, y: greep.y + ((eersteTop + 4) - greep.y) * i / 12, button: 'left', buttons: 1 }); await wacht(25); }
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: greep.x + 30, y: eersteTop + 4, button: 'left', buttons: 0, clickCount: 1 });
    check('Tekst naar boven gesleept, meteen opgeslagen', (await volg()).startsWith('tekst') && await tot(`/Verplaatst in de kolom/.test(document.querySelector('.mk-builder-balk__status').textContent)`, 15000) && (data(1).kolommen_0_volgorde || '').startsWith('tekst'), voorSlepen + ' → ' + await volg());

    console.log('\n## Handvat bij een gekozen onderdeel en kolom');
    await klik(`${A} [data-mk-rij-nr="0"] [data-mk-item="titel"]`);
    await js(`document.activeElement.blur()`); await wacht(300);
    const kb = await js(`(() => { const b = document.querySelector('.mk-builder-keuzebalk'); if (!b || b.hidden) return null; const r = b.getBoundingClientRect(), t = document.querySelector('${A} [data-mk-item="titel"]').getBoundingClientRect(); return { naam: b.querySelector('.mk-builder-keuzebalk__naam').textContent, acties: [...b.querySelectorAll('[data-actie]')].map(k => k.dataset.actie).join(','), boven: r.bottom <= t.top + 1 }; })()`);
    check('Gekozen titel: handvat "Titel" erboven met slepen en mini-acties', !!kb && kb.naam === 'Titel' && kb.acties === 'item-slepen,item-omhoog,item-omlaag,item-toevoegen,item-weg' && kb.boven, JSON.stringify(kb));
    await shot('t30-8-handvat');
    await js(`document.querySelector('.mk-builder-keuzebalk [data-actie=item-omlaag]').click()`);
    check('Omlaag via het handvat: titel een plek lager', await tot(`[...document.querySelectorAll('${A} [data-mk-rij-nr="0"] [data-mk-item]')].map(e => e.dataset.mkItem).indexOf('titel') === 2`, 15000), await js(`[...document.querySelectorAll('${A} [data-mk-rij-nr="0"] [data-mk-item]')].map(e => e.dataset.mkItem).join()`));
    await tot(`!document.querySelector('.mk-builder-keuzebalk').hidden && document.querySelector('.mk-builder-keuzebalk__naam').textContent === 'Titel'`, 8000);
    check('Handvat volgt de titel naar zijn nieuwe plek', await js(`(() => { const r = document.querySelector('.mk-builder-keuzebalk').getBoundingClientRect(), t = document.querySelector('${A} [data-mk-item="titel"]').getBoundingClientRect(); return Math.abs(r.bottom + 6 - t.top) < 3; })()`));
    await toets('Escape', 'Escape', 27);
    check('Kolom gekozen: handvat "Kolom 1" met verwijderen', (await js(`document.querySelector('.mk-builder-keuzebalk__naam')?.textContent`)) === 'Kolom 1' && (await js(`!!document.querySelector('.mk-builder-keuzebalk [data-actie=kolom-weg]')`)));

    console.log('\n## Paneel: groepen, gewijzigd en Terugzetten');
    await tot(`document.querySelectorAll('.mk-builder-paneel .mk-paneel-sectie').length > 0`, 8000);
    const groepen = await js(`[...document.querySelectorAll('.mk-builder-paneel .mk-paneel-sectie__kop')].map(k => k.textContent).join(',')`);
    check('Kolom: groepen Inhoud, Indeling, Uiterlijk, Ruimte', groepen === 'Inhoud,Indeling,Uiterlijk,Ruimte', groepen);
    check('Binnenruimte en ruimte per kant samen in de groep Ruimte', await js(`(() => { const g = document.querySelector('.mk-paneel-sectie[data-groep=ruimte]'); return !!g.querySelector('.mk-snel-ruimte') && [...g.querySelectorAll('.mk-snel-veld__label')].some(l => /Binnenruimte/.test(l.textContent)); })()`));
    await js(`document.querySelector('.mk-paneel-sectie[data-groep=uiterlijk] .mk-paneel-sectie__kop').click()`);
    check('Groep inklappen', await js(`document.querySelector('.mk-paneel-sectie[data-groep=uiterlijk]').classList.contains('is-dicht') && getComputedStyle(document.querySelector('.mk-paneel-sectie[data-groep=uiterlijk] .mk-paneel-sectie__inhoud')).display === 'none'`));
    await js(`document.querySelector('.mk-paneel-sectie[data-groep=uiterlijk] .mk-paneel-sectie__kop').click()`);
    // Een kleur kiezen: stip en Terugzetten
    await js(`(() => { const v = [...document.querySelectorAll('.mk-builder-paneel .mk-snel-veld')].find(r => /Achtergrondkleur/.test(r.querySelector('.mk-snel-veld__label').textContent)); v.querySelectorAll('.mk-snel-kleur')[2].click(); })()`);
    check('Gewijzigd: stip en Terugzetten bij die instelling', await tot(`(() => { const v = [...document.querySelectorAll('.mk-builder-paneel .mk-snel-veld')].find(r => /Achtergrondkleur/.test(r.querySelector('.mk-snel-veld__label').textContent)); return v && v.classList.contains('is-gewijzigd') && !!v.querySelector('.mk-snel-terug'); })()`, 8000) && (await js(`document.querySelectorAll('.mk-builder-paneel .is-gewijzigd').length`)) === 1);
    await tot(`/--mk-kolom-bg/.test(document.querySelector('${A} [data-mk-rij-nr="0"]')?.getAttribute('style') || '')`, 8000);
    await shot('t30-9-gewijzigd');
    await js(`document.querySelector('.mk-builder-paneel .mk-snel-terug').click()`);
    check('Terugzetten: kleur weg op de pagina, geen stip, teller leeg', await tot(`!/--mk-kolom-bg/.test(document.querySelector('${A} [data-mk-rij-nr="0"]')?.getAttribute('style') || '') && !document.querySelector('.mk-builder-paneel .is-gewijzigd') && document.querySelector('[data-actie=opslaan]').disabled`, 10000));

    console.log('\n## Paneel aanwijzen');
    const rijVeld = await pos('.mk-builder-paneel .mk-paneel-sectie[data-groep=uiterlijk] .mk-snel-veld');
    await beweeg(rijVeld.x, rijVeld.y); await wacht(200);
    check('Instelling aanwijzen: de kolom licht op', await js(`document.querySelector('${A} [data-mk-rij-nr="0"]').classList.contains('mk-paneel-wijst')`));
    await js(`document.querySelector('.mk-builder-paneel .mk-snel-ruimte').scrollIntoView({ block: 'center' })`); await wacht(200);
    const kantSel = await pos('.mk-builder-paneel .mk-snel-ruimte__kant--boven');
    await beweeg(kantSel.x, kantSel.y); await wacht(200);
    check('"Boven" aanwijzen: de band boven licht op', await js(`!!document.querySelector('.mk-ruimteband--boven.is-aangewezen')`));
    await beweeg(200, 400); await wacht(200);
    check('Muis weg uit het paneel: niets licht meer op', !(await js(`!!document.querySelector('.mk-paneel-wijst')`)));

    console.log('\nJS-fouten:', JSON.stringify(fouten));
    if (fouten.length) foutN++;
    console.log(`Totaal: ${okN} OK, ${foutN} FOUT`);
    await js(`window.onbeforeunload = null`);
} finally { ws?.close(); chrome.kill(); }
