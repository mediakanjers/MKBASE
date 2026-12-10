<?php
// Haalt de testopstelling van t3-setup.php weer weg
define('WP_USE_THEMES', false);
$sp = $argv[1];
$s = json_decode(file_get_contents("$sp/t3-state.json"), true);

$mu = dirname(__DIR__, 4) . '/mu-plugins';
@unlink("$mu/mk-builder-test.php");
if (!$s['mu_bestond'] && is_dir($mu) && count(scandir($mu)) === 2) rmdir($mu);

require dirname(__DIR__, 5) . '/wp-load.php';
require_once ABSPATH . 'wp-admin/includes/user.php';

foreach ($s['cookies'] as $c) WP_Session_Tokens::get_instance($c['uid'])->destroy($c['token']);
foreach ($s['gebruikers'] as $uid) wp_delete_user($uid);
foreach (['mkbtest_beheerder', 'mkbtest_redacteur', 'mkbtest_schrijver'] as $login) {
    if ($u = get_user_by('login', $login)) wp_delete_user($u->ID);
}
wp_delete_post($s['page'], true); // incl. revisies
// Testberichten van loop-inhoud.php (mkbtest-bericht-N)
$mk_test = get_posts(['post_type' => 'post', 'post_status' => 'any', 'numberposts' => -1, 'post_name__in' => ['mkbtest-bericht-1', 'mkbtest-bericht-2', 'mkbtest-bericht-3']]);
// Vangnet: alleen de drie testberichten, nooit meer
if (count($mk_test) <= 3) foreach ($mk_test as $p) if (strpos($p->post_name, 'mkbtest-bericht-') === 0) wp_delete_post($p->ID, true);
// Ongedaan/opnieuw-stappen van de testpagina en de testgebruikers
global $wpdb;
foreach (array_merge([(int) $s['page']], array_map('intval', array_values($s['gebruikers']))) as $id) {
    foreach ($wpdb->get_col($wpdb->prepare("SELECT option_name FROM {$wpdb->options} WHERE option_name REGEXP %s", '^_transient_(timeout_)?mkbase_builder_(vorige|opnieuw)_(' . $id . '_[0-9]+|[0-9]+_' . $id . ')$')) as $o) delete_option($o);
}
@unlink("$sp/t3-state.json");
update_option('options_bewerken_op_pagina', $s['optie']);

$over = $wpdb->get_results($wpdb->prepare("SELECT ID, post_type, post_parent FROM {$wpdb->posts} WHERE ID > %d", $s['max_id']));
echo 'pagina weg: ', get_post($s['page']) ? 'NEE' : 'ja', "\n";
echo 'gebruikers weg: ', (get_user_by('login', 'mkbtest_beheerder') || get_user_by('login', 'mkbtest_redacteur') || get_user_by('login', 'mkbtest_schrijver')) ? 'NEE' : 'ja', "\n";
echo 'mu-plugin weg: ', file_exists("$mu/mk-builder-test.php") ? 'NEE' : 'ja', ', map: ', is_dir($mu) ? 'bestaat' : 'weg', "\n";
echo 'optie: ', get_option('options_bewerken_op_pagina'), "\n";
echo 'homepage ongewijzigd: ', md5(get_post_field('post_content', 2, 'raw')) === $s['home_hash'] ? 'ja' : 'NEE', "\n";
echo 'nieuwe posts over: ', count($over) ? json_encode($over) : 'geen', "\n";
