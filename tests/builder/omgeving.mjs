// Paden voor de browsertests. Standaard: Laragon op Windows met Chrome. Anders instellen met
// omgevingsvariabelen, bijv.  MK_PHP=/usr/bin/php MK_CHROME=/usr/bin/google-chrome node run.mjs
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const hier = dirname(fileURLToPath(import.meta.url));

export const PHP = process.env.MK_PHP || 'C:/laragon/bin/php/php-8.3.28-Win32-vs16-x64/php.exe';
export const CHROME = process.env.MK_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
// wp-load.php van de site waar dit thema in staat (tests/builder → 5 mappen omhoog)
export const WP_LOAD = resolve(hier, '../../../../../wp-load.php').replace(/\\/g, '/');
export const MAP = hier.replace(/\\/g, '/');
