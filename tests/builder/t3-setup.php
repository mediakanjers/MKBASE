<?php
// Testopstelling fase 1: tijdelijke pagina, gebruikers, mu-plugin. Alles staat in t3-state.json
// zodat t3-opruimen.php het weer weghaalt.
define('WP_USE_THEMES', false);
$sp = $argv[1];

// mu-plugin die het voorbeeldblok van het child theme registreert (alleen voor deze test)
$mu = dirname(__DIR__, 4) . '/mu-plugins';
$mu_bestaat = is_dir($mu);
if (!$mu_bestaat) mkdir($mu);
file_put_contents("$mu/mk-builder-test.php", <<<'PHP'
<?php
// TIJDELIJK — browsertest Bewerken op de pagina. Wordt na de test verwijderd.
add_action('after_setup_theme', function () {
    $dir = get_stylesheet_directory() . '/template-parts/blocks/_voorbeeld';
    require_once $dir . '/block.php';
    add_action('init', function () use ($dir) { register_block_type($dir); }, 20);
});
PHP);

require dirname(__DIR__, 5) . '/wp-load.php';
require_once ABSPATH . 'wp-admin/includes/user.php';

$blok = fn($naam, $data) => serialize_block(['blockName' => $naam, 'attrs' => ['name' => $naam, 'data' => $data, 'mode' => 'preview'], 'innerBlocks' => [], 'innerHTML' => '', 'innerContent' => []]);

// Vaste voorbeeldinhoud van Kolommen (block.json), niet afhankelijk van de homepage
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


$gebruikers = [];
foreach (['admin' => 'mkbtest_beheerder', 'editor' => 'mkbtest_redacteur', 'contributor' => 'mkbtest_schrijver'] as $rol => $login) {
    if ($u = get_user_by('login', $login)) wp_delete_user($u->ID);
    $gebruikers[$rol] = wp_insert_user(['user_login' => $login, 'user_pass' => wp_generate_password(24), 'user_email' => "$login@example.invalid", 'role' => $rol === 'admin' ? 'administrator' : $rol]);
    // De eerste-keer-tips van Live bewerken niet in elke test (t34 test ze apart)
    if (!is_wp_error($gebruikers[$rol])) update_user_meta($gebruikers[$rol], 'mkbase_builder_intro_gezien', time());
}

$page = wp_insert_post(['post_type' => 'page', 'post_status' => 'publish', 'post_title' => 'MK Builder test', 'post_name' => 'mk-builder-test', 'post_content' => wp_slash($content), 'post_author' => $gebruikers['admin']], true);

$cookies = [];
foreach ($gebruikers as $rol => $uid) {
    $exp = time() + 4 * HOUR_IN_SECONDS;
    $token = WP_Session_Tokens::get_instance($uid)->create($exp);
    $cookies[$rol] = [
        'uid' => $uid, 'token' => $token,
        'logged_in' => [LOGGED_IN_COOKIE, wp_generate_auth_cookie($uid, $exp, 'logged_in', $token)],
        'auth'      => [SECURE_AUTH_COOKIE, wp_generate_auth_cookie($uid, $exp, 'secure_auth', $token)],
    ];
}

file_put_contents("$sp/t3-state.json", json_encode([
    'page' => $page, 'url' => get_permalink($page), 'gebruikers' => $gebruikers, 'cookies' => $cookies,
    'mu_bestond' => $mu_bestaat, 'optie' => get_option('options_bewerken_op_pagina'),
    'home_hash' => md5(get_post_field('post_content', 2, 'raw')), 'max_id' => (int) $GLOBALS['wpdb']->get_var("SELECT MAX(ID) FROM {$GLOBALS['wpdb']->posts}"),
], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));

echo "pagina $page ", get_permalink($page), "\n";
echo 'blokken: ', implode(' | ', array_map(fn($b) => $b['blockName'] ?? ('null:' . json_encode(trim($b['innerHTML']))), parse_blocks(get_post_field('post_content', $page, 'raw')))), "\n";
echo 'voorbeeld geregistreerd: ', WP_Block_Type_Registry::get_instance()->is_registered('mk/voorbeeld') ? 'ja' : 'nee', "\n";
