<?php define('WP_USE_THEMES', false); require dirname(__DIR__, 5) . '/wp-load.php';
// Testinhoud: kruimelpad, berichtenoverzicht, kolommen. Plus 3 tijdelijke testberichten
// (slug mkbtest-bericht-N), op te ruimen met: php loop-inhoud.php opruimen
if (($argv[1] ?? '') === 'opruimen') {
    $mk_test = get_posts(['post_type' => 'post', 'post_status' => 'any', 'numberposts' => -1, 'post_name__in' => ['mkbtest-bericht-1', 'mkbtest-bericht-2', 'mkbtest-bericht-3']]);
    // Vangnet: alleen de drie testberichten, nooit meer
    if (count($mk_test) <= 3) foreach ($mk_test as $p) if (strpos($p->post_name, 'mkbtest-bericht-') === 0) wp_delete_post($p->ID, true);
    echo "opgeruimd\n";
    exit;
}
for ($i = 1; $i <= 3; $i++) {
    if (!get_page_by_path('mkbtest-bericht-' . $i, OBJECT, 'post')) {
        wp_insert_post(['post_type' => 'post', 'post_status' => 'publish', 'post_title' => 'MK testbericht ' . $i, 'post_name' => 'mkbtest-bericht-' . $i, 'post_content' => 'Testinhoud ' . $i, 'post_date' => date('Y-m-d H:i:s', time() - $i * 3600)]);
    }
}
$reg = WP_Block_Type_Registry::get_instance();
$c = '';
foreach (['mk/breadcrumbs', 'mk/loop', 'mk/kolommen'] as $n) {
    $d = $reg->get_registered($n)->example['attributes']['data'] ?? [];
    $c .= serialize_block(['blockName' => $n, 'attrs' => ['name' => $n, 'data' => $d, 'mode' => 'preview'], 'innerBlocks' => [], 'innerHTML' => '', 'innerContent' => []]) . "\n\n";
}
wp_update_post(['ID' => (int) $argv[1], 'post_content' => wp_slash($c)]);
delete_post_meta((int) $argv[1], '_edit_lock');
delete_transient('mkbase_builder_vorige_' . (int) $argv[1] . '_' . (int) ($argv[2] ?? 0));
echo md5(get_post_field('post_content', (int) $argv[1], 'raw'));
