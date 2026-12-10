// Alle browsertests van Live bewerken achter elkaar (nooit tegelijk: ze gebruiken dezelfde testpagina).
//   node run.mjs              → alles
//   node run.mjs t28-vast     → één of meer suites
// Zet eerst de testopstelling klaar (tijdelijke pagina en gebruikers), ruimt die na afloop op.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { PHP, MAP } from './omgeving.mjs';

const ALLE = ['t5-test', 't7-test', 't14-test', 't15-site', 't16-hover', 't17-veiligheid', 't20-faseA',
    't22-faseB', 't23-faseC', 't24-breedte', 't25-plussen', 't26-faseD', 't27-wachten', 't28-vast', 't29-ruimte', 't30-werkscherm', 't31-feedback', 't32-structuur', 't33-toevoegen', 't34-blokc'];
const gekozen = process.argv.slice(2).length ? process.argv.slice(2) : ALLE;
const php = (...a) => execFileSync(PHP, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });

if (!existsSync(`${MAP}/t3-state.json`)) {
    console.log('Testopstelling klaarzetten…');
    php(`${MAP}/t3-setup.php`, MAP);
}
const uitslag = [];
try {
    for (const t of gekozen) {
        php(`${MAP}/sessies.php`, MAP); // inlogsessies vernieuwen
        console.log(`\n=== ${t}`);
        // Hooguit 8 minuten per suite: een test die blijft hangen (bijv. op een venster van de
        // browser) houdt de rest niet tegen
        const r = spawnSync(process.execPath, [`${MAP}/${t}.mjs`, MAP], { encoding: 'utf8', timeout: 480000, killSignal: 'SIGKILL', env: { ...process.env, NODE_NO_WARNINGS: '1' } });
        const uit = (r.stdout || '') + (r.stderr || '') + (r.error && r.error.code === 'ETIMEDOUT' ? '\nAFGEBROKEN: na 8 minuten gestopt (de test bleef hangen)' : '');
        const fouten = uit.split('\n').filter((l) => /^(· )?(FOUT|AFGEBROKEN)|JS-fout/.test(l));
        const totaal = uit.match(/Totaal: (\d+) OK, (\d+) FOUT/);
        const afgebroken = /^(· )?AFGEBROKEN/m.test(uit);
        fouten.forEach((l) => console.log('  ' + l));
        console.log(totaal ? totaal[0] + (afgebroken ? ' (afgebroken)' : '') : '  (geen totaal: de test is afgebroken)\n' + uit.split('\n').slice(-8).join('\n'));
        uitslag.push({ t, ok: totaal ? +totaal[1] : 0, fout: (totaal ? +totaal[2] : 1) + (totaal && afgebroken ? 1 : 0) });
    }
} finally {
    if (process.env.MK_LATEN !== '1') {
        console.log('\nTestopstelling opruimen…');
        php(`${MAP}/t3-opruimen.php`, MAP);
    }
}
const ok = uitslag.reduce((n, u) => n + u.ok, 0);
const fout = uitslag.reduce((n, u) => n + u.fout, 0);
console.log(`\nAlles: ${ok} OK, ${fout} FOUT (${uitslag.length} suites)`);
process.exit(fout ? 1 : 0);
