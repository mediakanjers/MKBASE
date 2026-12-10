<?php
// Nieuwe inlogsessies (12 uur) voor de tijdelijke testgebruikers in t3-state.json
define('WP_USE_THEMES', false);
require dirname(__DIR__, 5) . '/wp-load.php';
$bestand = $argv[1] . '/t3-state.json';
$s = json_decode(file_get_contents($bestand), true);
foreach ($s['gebruikers'] as $rol => $uid) {
    $exp = time() + 12 * HOUR_IN_SECONDS;
    $token = WP_Session_Tokens::get_instance($uid)->create($exp);
    $s['cookies'][$rol] = [
        'uid' => $uid, 'token' => $token,
        'logged_in' => [LOGGED_IN_COOKIE, wp_generate_auth_cookie($uid, $exp, 'logged_in', $token)],
        'auth'      => [SECURE_AUTH_COOKIE, wp_generate_auth_cookie($uid, $exp, 'secure_auth', $token)],
    ];
}
file_put_contents($bestand, json_encode($s, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
echo "sessies vernieuwd\n";
