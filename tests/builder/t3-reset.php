<?php
// Zet de testpagina terug op de inhoud van t3-setup.php (fase-1-test), zodat t3 los van de
// andere tests kan draaien: php t3-reset.php <pagina-id>
define('WP_USE_THEMES', false);
require dirname(__DIR__, 5) . '/wp-load.php';
$blok = fn($naam, $data) => serialize_block(['blockName' => $naam, 'attrs' => ['name' => $naam, 'data' => $data, 'mode' => 'preview'], 'innerBlocks' => [], 'innerHTML' => '', 'innerContent' => []]);
$k1 = WP_Block_Type_Registry::get_instance()->get_registered('mk/kolommen')->example['attributes']['data'];
$k2 = $k1;
$k2['kolommen_0_titel_tekst'] = 'Tweede blok titel';
$k2['kolommen_1_titel_tekst'] = 'Tweede blok kolom twee';
$voorbeeld = [
    'voorbeeld_titel' => 'Voorbeeld titel', '_voorbeeld_titel' => 'field_mk_voorbeeld_titel',
    'voorbeeld_tekst' => "Regel een\nRegel twee", '_voorbeeld_tekst' => 'field_mk_voorbeeld_tekst',
    'voorbeeld_afbeelding' => 113, '_voorbeeld_afbeelding' => 'field_mk_voorbeeld_afbeelding',
    'voorbeeld_lightbox' => '1', '_voorbeeld_lightbox' => 'field_mk_voorbeeld_lightbox',
    'voorbeeld_knop' => ['title' => 'Voorbeeld knop', 'url' => 'https://mkbase.test/contact/', 'target' => ''], '_voorbeeld_knop' => 'field_mk_voorbeeld_knop',
];
$content = $blok('mk/kolommen', $k1)
    . "\n\n<p>Losse HTML zonder blok</p>\n\n"
    . "<!-- wp:paragraph -->\n<p>Gewone alinea</p>\n<!-- /wp:paragraph -->"
    . "\n\n" . $blok('mk/voorbeeld', $voorbeeld)
    . "\n\n" . $blok('mk/kolommen', $k2);
wp_update_post(['ID' => (int) $argv[1], 'post_content' => wp_slash($content)]);
delete_post_meta((int) $argv[1], '_edit_lock');
echo "ok\n";
