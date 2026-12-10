<?php
// Back-up en herstel van alle menu's en de Website-instellingen voor de site-test.
//   php menu-backup.php bewaar <bestand>   → json met menu-items en opties
//   php menu-backup.php herstel <bestand>  → menu's en opties terug zoals in de back-up
//   php menu-backup.php toon <menunaam>    → items (titel|diepte) van een menu
//   php menu-backup.php optie <naam>       → waarde van een Website-instelling
define('WP_USE_THEMES', false);
require dirname(__DIR__, 5) . '/wp-load.php';
$actie = $argv[1];
$opties = ['bedrijfsnaam', 'adres', 'postcode', 'telefoon', 'email', 'mobiel'];

if ($actie === 'bewaar') {
    $menus = [];
    foreach (wp_get_nav_menus() as $m) {
        $items = [];
        foreach (wp_get_nav_menu_items($m->term_id) ?: [] as $it) {
            $items[] = ['id' => $it->ID, 'parent' => (int) $it->menu_item_parent, 'object_id' => $it->object_id, 'object' => $it->object, 'type' => $it->type, 'title' => get_post_field('post_title', $it->ID, 'raw'), 'url' => $it->url, 'description' => $it->description, 'attr_title' => $it->attr_title, 'target' => $it->target, 'classes' => implode(' ', array_filter((array) $it->classes)), 'xfn' => $it->xfn];
        }
        $menus[$m->term_id] = $items;
    }
    // Alle Website-instellingen (ook logo, favicon en de rijen van socials)
    global $wpdb;
    $o = [];
    foreach ($wpdb->get_results("SELECT option_name, option_value FROM {$wpdb->options} WHERE option_name REGEXP '^_?options_(logo|favicon|socials|bedrijfsnaam|adres|postcode|telefoon|email|mobiel)'") as $r) $o[$r->option_name] = $r->option_value;
    // Veiligheid: geen back-up zonder Website-instellingen (dan klopt er al iets niet)
    if (empty($o['options_logo'])) {
        fwrite(STDERR, "GEWEIGERD: de Website-instellingen zijn leeg (geen logo); eerst herstellen, dan testen
");
        exit(1);
    }
    file_put_contents($argv[2], json_encode(['menus' => $menus, 'opties' => $o]));
    echo "bewaard\n";
} elseif ($actie === 'herstel') {
    // Veiligheid: nooit herstellen zonder een geldige back-up met instellingen (anders zou alles
    // hieronder eerst gewist en daarna niets teruggezet worden)
    $b = is_file($argv[2]) ? json_decode(file_get_contents($argv[2]), true) : null;
    if (!is_array($b) || !is_array($b['menus'] ?? null) || empty($b['opties']) || empty($b['opties']['options_logo'])) {
        fwrite(STDERR, "GEWEIGERD: geen geldige back-up in {$argv[2]} (menu's en Website-instellingen blijven zoals ze zijn)
");
        exit(1);
    }
    foreach ($b['menus'] as $menu_id => $items) {
        foreach (wp_get_nav_menu_items($menu_id) ?: [] as $it) wp_delete_post($it->ID, true);
        $nieuw = [];
        foreach ($items as $pos => $it) {
            $id = wp_update_nav_menu_item($menu_id, 0, [
                'menu-item-object-id' => $it['object_id'], 'menu-item-object' => $it['object'], 'menu-item-type' => $it['type'],
                'menu-item-title' => $it['title'], 'menu-item-url' => $it['url'], 'menu-item-description' => $it['description'],
                'menu-item-attr-title' => $it['attr_title'], 'menu-item-target' => $it['target'], 'menu-item-classes' => $it['classes'],
                'menu-item-xfn' => $it['xfn'], 'menu-item-status' => 'publish', 'menu-item-position' => $pos + 1,
                'menu-item-parent-id' => $it['parent'] ? ($nieuw[$it['parent']] ?? 0) : 0,
            ]);
            $nieuw[$it['id']] = $id;
        }
    }
    global $wpdb;
    foreach ($wpdb->get_col("SELECT option_name FROM {$wpdb->options} WHERE option_name REGEXP '^_?options_(logo|favicon|socials|bedrijfsnaam|adres|postcode|telefoon|email|mobiel)'") as $n) delete_option($n);
    foreach ($b['opties'] as $n => $w) update_option($n, $w);
    echo "hersteld\n";
} elseif ($actie === 'toon') {
    $m = wp_get_nav_menu_object($argv[2]);
    $d = [];
    $uit = [];
    foreach (wp_get_nav_menu_items($m->term_id) ?: [] as $it) {
        $d[$it->ID] = $it->menu_item_parent ? ($d[$it->menu_item_parent] ?? 0) + 1 : 0;
        $uit[] = $it->title . '|' . $d[$it->ID];
    }
    echo json_encode($uit, JSON_UNESCAPED_UNICODE);
} elseif ($actie === 'optie') {
    echo json_encode(get_field($argv[2], 'option'), JSON_UNESCAPED_UNICODE);
}
