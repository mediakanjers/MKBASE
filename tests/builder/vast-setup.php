<?php
// Testopzet vaste blokken: een vast blok (Kolommen) op twee eigen testpagina's, en weer opruimen.
//   php vast-setup.php opbouwen  → JSON { ref, pagina1, url1, pagina2 }
//   php vast-setup.php opruimen
define('WP_USE_THEMES', false);
require dirname(__DIR__, 5) . '/wp-load.php';
wp_set_current_user(1);
global $wpdb;
if (($argv[1] ?? '') === 'opruimen') {
    $ids = $wpdb->get_col("SELECT ID FROM {$wpdb->posts} WHERE post_name LIKE 'mkvast-%' OR (post_type = 'wp_block' AND post_title LIKE 'MK vast%')");
    foreach ($ids as $id) wp_delete_post((int) $id, true);
    echo 'opgeruimd: ', count($ids), "\n";
    exit;
}
$reg = WP_Block_Type_Registry::get_instance();
$k = $reg->get_registered('mk/kolommen')->example['attributes']['data'];
$blok = fn($naam, $data) => serialize_block(['blockName' => $naam, 'attrs' => ['name' => $naam, 'data' => $data, 'mode' => 'preview'], 'innerBlocks' => [], 'innerHTML' => '', 'innerContent' => []]);
foreach ($wpdb->get_col("SELECT ID FROM {$wpdb->posts} WHERE post_name LIKE 'mkvast-%' OR (post_type = 'wp_block' AND post_title LIKE 'MK vast%')") as $id) wp_delete_post((int) $id, true);
$ref = wp_insert_post(['post_type' => 'wp_block', 'post_status' => 'publish', 'post_title' => 'MK vast test', 'post_name' => 'mkvast-blok', 'post_content' => wp_slash($blok('mk/kolommen', array_merge($k, ['kolommen_0_titel_tekst' => 'Vaste titel'])))]);
$verwijzing = serialize_block(['blockName' => 'core/block', 'attrs' => ['ref' => $ref], 'innerBlocks' => [], 'innerHTML' => '', 'innerContent' => []]);
$p1 = wp_insert_post(['post_type' => 'page', 'post_status' => 'publish', 'post_title' => 'MK vast pagina 1', 'post_name' => 'mkvast-pagina-1', 'post_content' => wp_slash($blok('mk/kolommen', array_merge($k, ['kolommen_0_titel_tekst' => 'Gewone titel'])) . "\n\n" . $verwijzing)]);
$p2 = wp_insert_post(['post_type' => 'page', 'post_status' => 'publish', 'post_title' => 'MK vast pagina 2', 'post_name' => 'mkvast-pagina-2', 'post_content' => wp_slash($verwijzing)]);
echo json_encode(['ref' => $ref, 'pagina1' => $p1, 'url1' => get_permalink($p1), 'pagina2' => $p2, 'url2' => get_permalink($p2)]);
