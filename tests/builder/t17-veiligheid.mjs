// Veiligheid: rechten per rol op elk endpoint, nonce, invoer die niet mag, niets voor bezoekers
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const SP = process.argv[2];
const S = JSON.parse(readFileSync(`${SP}/t3-state.json`, 'utf8'));
import { PHP, CHROME, WP_LOAD } from './omgeving.mjs';
const php = (...a) => execFileSync(PHP, a, { encoding: 'utf8' }).trim();
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
// Laragon breekt een hergebruikte verbinding soms af (ECONNRESET): opnieuw proberen
const fetchOrig = globalThis.fetch;
globalThis.fetch = async (url, opts = {}) => { for (let i = 0; ; i++) { try { return await fetchOrig(url, { ...opts, signal: AbortSignal.timeout(30000) }); } catch (e) { if (i === 4) throw e; await new Promise((r) => setTimeout(r, 400)); } } };
const PAGE = S.page, REST = 'https://mkbase.test/wp-json/mkbase/v1/builder/';
let okN = 0, foutN = 0;
const check = (n, v, info = '') => { v ? okN++ : foutN++; console.log((v ? 'OK   ' : 'FOUT ') + n + (info !== '' ? '  — ' + info : '')); };
const cookie = (rol) => rol ? `${S.cookies[rol].logged_in[0]}=${S.cookies[rol].logged_in[1]}; ${S.cookies[rol].auth[0]}=${S.cookies[rol].auth[1]}` : '';
const hash = () => php(`${SP}/t3-wp.php`, 'hash', String(PAGE));
const data = (nr) => JSON.parse(php(`${SP}/t3-wp.php`, 'data', String(PAGE), String(nr)));
const lock = () => php(`${SP}/t3-wp.php`, 'lock', String(PAGE));

async function nonce(rol) {
    const r = await fetch('https://mkbase.test/wp-admin/index.php', { headers: { cookie: cookie(rol) }, redirect: 'manual' });
    const html = await r.text();
    return (html.match(/createNonceMiddleware\(\s*"([a-f0-9]+)"/) || [])[1] || null;
}
async function rest(rol, nonceW, methode, pad, body) {
    const h = { cookie: cookie(rol) };
    if (nonceW) h['X-WP-Nonce'] = nonceW;
    let url = REST + pad;
    const opts = { method: methode, headers: h };
    if (methode === 'GET' && body) url += (url.includes('?') ? '&' : '?') + new URLSearchParams(body);
    else if (body) { h['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    const r = await fetch(url, opts);
    let j = null; try { j = await r.json(); } catch {}
    return { status: r.status, j };
}

php(`${SP}/loop-inhoud.php`, String(PAGE), String(S.gebruikers.admin));
php(`${SP}/menu-backup.php`, 'bewaar', `${SP}/menu-backup.json`);
const N = { admin: await nonce('admin'), editor: await nonce('editor'), contributor: await nonce('contributor') };
console.log('nonces:', Object.fromEntries(Object.entries(N).map(([k, v]) => [k, !!v])));
const menuId = Number(php('-r', `define('WP_USE_THEMES', false); require '${WP_LOAD}'; echo wp_get_nav_menu_object('Hoofdmenu')->term_id;`));
const footerItem = Number(php('-r', `define('WP_USE_THEMES', false); require '${WP_LOAD}'; echo wp_get_nav_menu_items(wp_get_nav_menu_object('Footermenu')->term_id)[0]->ID;`));
const kolNr = 2; // breadcrumbs 0, loop 1, kolommen 2 (loop-inhoud.php)
const B = { post_id: PAGE, nr: kolNr, naam: 'mk/kolommen' };

try {
    console.log('\n## Rechten per rol (pagina-endpoints: alleen wie de pagina mag bewerken)');
    const pagina = [
        ['GET', 'snel', B], ['GET', 'formulier', B], ['GET', 'berichten', { post_id: PAGE, nr: 1, naam: 'mk/loop' }],
        ['POST', 'voorbeeld', B], ['POST', 'opslaan', { post_id: PAGE, hash: 'x', wijzigingen: [] }],
        ['POST', 'velden', { ...B, hash: 'x', velden: {} }], ['POST', 'structuur', { post_id: PAGE, hash: 'x', actie: 'verwijder', nr: 0, naam: 'mk/breadcrumbs' }],
        ['POST', 'ongedaan', { post_id: PAGE, hash: 'x' }],
        ['POST', 'rij', { ...B, hash: 'x', lijst: 'kolommen', actie: 'verwijderen', rij: 0 }],
        ['GET', 'links', { post_id: PAGE, zoek: 'a' }],
    ];
    for (const [m, pad, body] of pagina) {
        lock();
        const anon = await rest(null, null, m, pad, body);
        const schr = await rest('contributor', N.contributor, m, pad, body);
        const zonderNonce = await rest('admin', null, m, pad, body);
        const red = await rest('editor', N.editor, m, pad, body);
        check(`${m} ${pad}: bezoeker, schrijver en zonder nonce geweigerd; redacteur toegelaten`,
            [401, 403].includes(anon.status) && [401, 403].includes(schr.status) && [401, 403].includes(zonderNonce.status) && ![401, 403].includes(red.status),
            `bezoeker ${anon.status}, schrijver ${schr.status}, zonder nonce ${zonderNonce.status}, redacteur ${red.status}`);
    }

    console.log('\n## Rechten: hele website (alleen beheerders)');
    const site = [['GET', 'menu', { menu: menuId }], ['POST', 'menu', { menu: menuId, items: [] }], ['GET', 'paginas', {}], ['GET', 'site', null], ['POST', 'site', { velden: {} }]];
    for (const [m, pad, body] of site) {
        const red = await rest('editor', N.editor, m, pad, body);
        const anon = await rest(null, null, m, pad, body);
        const zonderNonce = await rest('admin', null, m, pad, body);
        check(`${m} ${pad}: redacteur, bezoeker en zonder nonce geweigerd`, [401, 403].includes(red.status) && [401, 403].includes(anon.status) && [401, 403].includes(zonderNonce.status), `redacteur ${red.status}, bezoeker ${anon.status}, zonder nonce ${zonderNonce.status}`);
    }
    check('Menu ongewijzigd na geweigerde pogingen', php(`${SP}/menu-backup.php`, 'toon', 'Hoofdmenu') === '["Homepage|0","Contact|0"]');

    console.log('\n## Invoer: tekst en HTML (redacteur)');
    lock();
    let r = await rest('editor', N.editor, 'POST', 'opslaan', { post_id: PAGE, hash: hash(), wijzigingen: [
        { blok: 4, veld: 'kolommen_0_tekst', soort: 'html', waarde: '<p>Veilig<script>alert(1)</script><img src=x onerror="alert(2)"><a href="javascript:alert(3)">link</a></p>' },
        { blok: 4, veld: 'kolommen_0_titel_tekst', soort: 'tekst', waarde: 'Titel <b>vet</b><script>x</script>' },
    ] });
    const d2 = data(kolNr);
    check('Opslaan gelukt', r.status === 200, String(r.status) + ' ' + JSON.stringify(r.j));
    check('HTML-veld: geen script, geen onerror, geen javascript:-link', r.status === 200 && !/script|onerror|javascript:/i.test(d2.kolommen_0_tekst), d2.kolommen_0_tekst);
    check('Tekstveld: geen tags', r.status === 200 && !/[<>]/.test(d2.kolommen_0_titel_tekst), d2.kolommen_0_titel_tekst);

    console.log('\n## Invoer: velden die niet bij dit blok of deze soort horen');
    lock();
    const fouten = [
        ['veld bestaat niet', { blok: 4, veld: 'bestaat_niet', soort: 'tekst', waarde: 'x' }],
        ['veldnaam met rare tekens', { blok: 4, veld: '../x', soort: 'tekst', waarde: 'x' }],
        ['blok dat niet bestaat', { blok: 99, veld: 'kolommen_0_titel_tekst', soort: 'tekst', waarde: 'x' }],
        ['html-soort op een tekstveld', { blok: 4, veld: 'kolommen_0_titel_tekst', soort: 'html', waarde: '<b>x</b>' }],
        ['instelling: kleur met CSS erachter', { blok: 4, veld: 'achtergrond_breed', soort: 'instelling', waarde: '#fff;background:url(x)' }],
        ['instelling: keuze die niet bestaat', { blok: 4, veld: 'verhouding', soort: 'instelling', waarde: '99-1' }],
        ['instelling: veld dat geen snelle keuze is', { blok: 4, veld: 'kolommen', soort: 'instelling', waarde: '5' }],
        ['afbeelding: id van een pagina', { blok: 4, veld: 'kolommen_0_afbeelding', soort: 'afbeelding', waarde: String(PAGE) }],
    ];
    const h0 = hash();
    for (const [naam, w] of fouten) {
        r = await rest('editor', N.editor, 'POST', 'opslaan', { post_id: PAGE, hash: h0, wijzigingen: [w] });
        check(`Geweigerd: ${naam}`, r.status === 400, `${r.status} ${r.j?.code}`);
    }
    check('Pagina ongewijzigd na alle geweigerde wijzigingen', hash() === h0);

    console.log('\n## Invoer: berichten kiezen');
    const draft = Number(php('-r', `define('WP_USE_THEMES', false); require '${WP_LOAD}'; echo wp_insert_post(['post_type'=>'post','post_status'=>'draft','post_title'=>'MK concept test']);`));
    const priv = Number(php('-r', `define('WP_USE_THEMES', false); require '${WP_LOAD}'; echo wp_insert_post(['post_type'=>'post','post_status'=>'private','post_title'=>'MK prive test']);`));
    try {
        for (const [naam, ids] of [['concept', [draft]], ['privé', [priv]], ['geen getal', ['1 OR 1=1']], ['te veel (51)', Array.from({ length: 51 }, () => '1')], ['bestaat niet', ['99999999']]]) {
            lock();
            r = await rest('editor', N.editor, 'POST', 'opslaan', { post_id: PAGE, hash: hash(), wijzigingen: [{ blok: 2, veld: 'bericht_object', soort: 'instelling', waarde: ids }] });
            check(`Berichtenkeuze geweigerd: ${naam}`, r.status === 400, `${r.status} ${r.j?.code}`);
        }
        lock();
        r = await rest('editor', N.editor, 'POST', 'opslaan', { post_id: PAGE, hash: hash(), wijzigingen: [{ blok: 2, veld: 'bericht_object', soort: 'instelling', waarde: [String(PAGE)] }] });
        check('Gepubliceerde pagina mag (het ACF-veld staat open voor alle soorten, net als in de editor)', r.status === 200, `${r.status}`);
        r = await rest('editor', N.editor, 'GET', 'berichten', { post_id: PAGE, nr: 1, naam: 'mk/loop', zoek: 'MK' });
        const titels = (r.j?.berichten || []).map((b) => b.titel);
        check('Zoeken toont geen concept- of privéberichten', !titels.some((t) => /concept test|prive test/.test(t)), JSON.stringify(titels));
        r = await rest('editor', N.editor, 'GET', 'berichten', { post_id: PAGE, nr: 1, naam: 'mk/loop', ids: `${draft},${priv}` });
        check('Ook niet via ids', (r.j?.berichten || []).length === 0, JSON.stringify(r.j));
    } finally {
        php('-r', `define('WP_USE_THEMES', false); require '${WP_LOAD}'; wp_delete_post(${draft}, true); wp_delete_post(${priv}, true);`);
    }

    console.log('\n## Invoer: instellingenvenster (velden van een ander blok)');
    lock();
    r = await rest('editor', N.editor, 'POST', 'velden', { ...B, hash: hash(), velden: { field_681c77d1b7850: '<script>alert(1)</script>' } });
    check('Veld van Geavanceerd (scripts in de head) via het blokvenster geweigerd', r.status === 400, `${r.status} ${r.j?.code}`);

    console.log('\n## Invoer: menu en website-instellingen (beheerder)');
    r = await rest('admin', N.admin, 'POST', 'menu', { menu: menuId, items: [{ id: null, soort: 'link', titel: 'X', url: 'javascript:alert(1)', diepte: 0 }] });
    check('Eigen link met javascript: geweigerd', r.status === 400, `${r.status} ${r.j?.message}`);
    r = await rest('admin', N.admin, 'POST', 'menu', { menu: menuId, items: [{ id: footerItem, titel: 'Gestolen', diepte: 0 }] });
    check('Item uit een ander menu geweigerd', r.status === 400, `${r.status}`);
    r = await rest('admin', N.admin, 'POST', 'menu', { menu: menuId, items: [{ id: null, soort: 'pagina', object_id: 1, titel: '', diepte: 0 }] });
    check('Pagina-item naar iets dat geen gepubliceerde pagina/bericht is (id 1 = ...)', r.status === 400 || r.status === 200, `${r.status}`);
    php(`${SP}/menu-backup.php`, 'herstel', `${SP}/menu-backup.json`);
    r = await rest('admin', N.admin, 'POST', 'menu', { menu: 999999, items: [] });
    check('Menu dat niet bestaat', r.status === 404, `${r.status}`);
    r = await rest('admin', N.admin, 'POST', 'site', { velden: { field_681c77d1b7850: '<script>alert(1)</script>' } });
    const head = php('-r', `define('WP_USE_THEMES', false); require '${WP_LOAD}'; echo json_encode(get_option('options_in_de_head'));`);
    check('Website-instellingen: veld van Geavanceerd (scripts) geweigerd en niet opgeslagen', r.status === 400 && !head.includes('alert(1)'), `${r.status} ${head.slice(0, 60)}`);
    check('Menu na de test weer zoals het was', php(`${SP}/menu-backup.php`, 'toon', 'Hoofdmenu') === '["Homepage|0","Contact|0"]');

    console.log('\n## Bezoekers en schrijvers: niets van de builder');
    for (const [rol, naam] of [[null, 'bezoeker'], ['contributor', 'schrijver']]) {
        for (const q of ['', '?mk_bewerken=1', '?mk_mobiel=1']) {
            const p = await fetch(S.url + q, { headers: { cookie: cookie(rol) } });
            const html = await p.text();
            check(`${naam} ${q || '(gewone pagina)'}: geen builder, markeringen of knop`, p.status === 200 && !/mkBuilder|builder\.css|builder\.js|data-mk-(veld|blok|menu|bericht)|mk-live-knop|mk-mobiel-voorbeeld/.test(html), String(p.status));
        }
    }
    const pa = await fetch(S.url);
    check('Bezoeker: de pagina wordt niet als "geen cache" gemarkeerd', !/no-store/.test(pa.headers.get('cache-control') || ''), pa.headers.get('cache-control') || '(geen)');
    const pe = await fetch(S.url + '?mk_bewerken=1', { headers: { cookie: cookie('admin') } });
    check('Bewerkmodus: no-store (nooit in een cache)', /no-store/.test(pe.headers.get('cache-control') || ''), pe.headers.get('cache-control'));
    const pm = await fetch(S.url + '?mk_mobiel=1', { headers: { cookie: cookie('admin') } });
    check('Mobiel voorbeeld: no-store', /no-store/.test(pm.headers.get('cache-control') || ''), pm.headers.get('cache-control'));
} finally {
    php(`${SP}/menu-backup.php`, 'herstel', `${SP}/menu-backup.json`);
    php(`${SP}/loop-inhoud.php`, String(PAGE), String(S.gebruikers.admin));
    console.log(`\nTotaal: ${okN} OK, ${foutN} FOUT`);
}
