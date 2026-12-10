<?php
    // =============================================================================
    // Live bewerken — header, footer en menu (sinds 1.8.0)
    // =============================================================================
    // Onderdelen die op elke pagina staan en daarom voor de hele website gelden. Alleen voor wie
    // menu's en website-instellingen mag beheren (edit_theme_options, zoals in WordPress zelf), en
    // altijd los opgeslagen van de pagina.
    //
    // GET  /builder/menu          { menu }          → items van een menu (plat, met diepte 0 of 1)
    // POST /builder/menu          { menu, items }   → menu opslaan (volgorde, submenu, titels, nieuw, weg)
    // GET  /builder/paginas       { zoek }          → pagina's en berichten om aan een menu toe te voegen
    // GET  /builder/site          —                 → formulier Website-instellingen (logo, bedrijf, socials)
    // POST /builder/site          { velden }        → Website-instellingen opslaan
    //
    // Menu's worden in de bewerkmodus gemarkeerd (data-mk-menu) via de filter wp_nav_menu, dus dit
    // werkt met elk child theme dat wp_nav_menu() gebruikt, zonder aanpassing daarin.

    if (!defined('MKBASE_BUILDER_SITE_OPTIES')) define('MKBASE_BUILDER_SITE_OPTIES', 'acf-options-website-instellingen');

    function mkbase_builder_site_mag() {
        return mkbase_builder_actief() && current_user_can('edit_theme_options');
    }

    // Menu's markeren in de bewerkmodus
    add_action('template_redirect', function () {
        if (!mkbase_builder_bewerkbaar() || !mkbase_builder_site_mag()) return;
        add_filter('wp_nav_menu', function ($html, $args) {
            $menu = is_object($args->menu) ? $args->menu : wp_get_nav_menu_object($args->menu);
            if (!$menu && !empty($args->theme_location)) {
                $plekken = get_nav_menu_locations();
                if (isset($plekken[$args->theme_location])) $menu = wp_get_nav_menu_object($plekken[$args->theme_location]);
            }
            if (!$menu || is_wp_error($menu)) return $html;
            $p = new WP_HTML_Tag_Processor($html);
            if ($p->next_tag()) {
                $p->set_attribute('data-mk-menu', (string) $menu->term_id);
                $p->set_attribute('data-mk-menu-naam', $menu->name);
                $html = $p->get_updated_html();
            }
            return $html;
        }, 20, 2);
    });

    add_action('rest_api_init', function () {
        $mag = 'mkbase_builder_site_mag';
        register_rest_route('mkbase/v1', '/builder/menu', [
            [
                'methods' => 'GET', 'callback' => 'mkbase_builder_menu_lezen', 'permission_callback' => $mag,
                'args' => ['menu' => ['required' => true, 'type' => 'integer']],
            ],
            [
                'methods' => 'POST', 'callback' => 'mkbase_builder_menu_opslaan', 'permission_callback' => $mag,
                'args' => [
                    'menu'  => ['required' => true, 'type' => 'integer'],
                    'items' => ['required' => true, 'type' => 'array'],
                ],
            ],
        ]);
        register_rest_route('mkbase/v1', '/builder/paginas', [
            'methods' => 'GET', 'callback' => 'mkbase_builder_paginas', 'permission_callback' => $mag,
            'args' => ['zoek' => ['type' => 'string', 'default' => '']],
        ]);
        register_rest_route('mkbase/v1', '/builder/site', [
            ['methods' => 'GET', 'callback' => 'mkbase_builder_site_formulier', 'permission_callback' => $mag],
            [
                'methods' => 'POST', 'callback' => 'mkbase_builder_site_opslaan', 'permission_callback' => $mag,
                'args' => ['velden' => ['required' => true, 'type' => 'object']],
            ],
        ]);
    });

    // ── Menu ─────────────────────────────────────────────────

    function mkbase_builder_menu_item_kort($item, $diepte) {
        $soort = $item->type === 'custom' ? 'link' : 'pagina';
        return [
            'id'     => (int) $item->ID,
            'titel'  => html_entity_decode((string) $item->title, ENT_QUOTES, 'UTF-8'),
            'url'    => (string) $item->url,
            'soort'  => $soort,
            'label'  => $item->type === 'custom' ? __('Eigen link', 'mk') : (string) $item->type_label,
            'diepte' => $diepte,
        ];
    }

    function mkbase_builder_menu_lezen(WP_REST_Request $request) {
        $menu = wp_get_nav_menu_object((int) $request['menu']);
        if (!$menu) return new WP_Error('mk_builder_menu', __('Dit menu bestaat niet (meer).', 'mk'), ['status' => 404]);

        $items  = wp_get_nav_menu_items($menu->term_id, ['update_post_term_cache' => false]) ?: [];
        $diepte = [];
        $uit    = [];
        $te_diep = false;
        foreach ($items as $item) {
            $d = $item->menu_item_parent && isset($diepte[$item->menu_item_parent]) ? $diepte[$item->menu_item_parent] + 1 : 0;
            $diepte[$item->ID] = $d;
            if ($d > 1) $te_diep = true;
            $uit[] = mkbase_builder_menu_item_kort($item, min($d, 1));
        }
        return ['naam' => $menu->name, 'items' => $te_diep ? [] : $uit, 'te_diep' => $te_diep];
    }

    function mkbase_builder_menu_opslaan(WP_REST_Request $request) {
        $menu = wp_get_nav_menu_object((int) $request['menu']);
        if (!$menu) return new WP_Error('mk_builder_menu', __('Dit menu bestaat niet (meer).', 'mk'), ['status' => 404]);
        $ongeldig = new WP_Error('mk_builder_menu', __('Het menu klopt niet. Laad de pagina opnieuw en probeer het nog eens.', 'mk'), ['status' => 400]);

        $bestaand = [];
        foreach (wp_get_nav_menu_items($menu->term_id, ['update_post_term_cache' => false]) ?: [] as $item) $bestaand[(int) $item->ID] = $item;

        // Eerst alles controleren, dan pas opslaan
        $plan = [];
        foreach (array_values((array) $request['items']) as $i => $rij) {
            if (!is_array($rij)) return $ongeldig;
            $id     = isset($rij['id']) && is_numeric($rij['id']) ? (int) $rij['id'] : 0;
            $diepte = $i === 0 ? 0 : (((int) ($rij['diepte'] ?? 0)) > 0 ? 1 : 0);
            $titel  = trim(wp_strip_all_tags((string) ($rij['titel'] ?? '')));
            if ($id && !isset($bestaand[$id])) return $ongeldig;

            if ($id) {
                $plan[] = ['id' => $id, 'diepte' => $diepte, 'titel' => $titel];
                continue;
            }
            // Nieuw: een pagina/bericht, of een eigen link
            if (($rij['soort'] ?? '') === 'pagina') {
                $doel = get_post((int) ($rij['object_id'] ?? 0));
                if (!$doel || $doel->post_status !== 'publish' || !in_array($doel->post_type, ['page', 'post'], true)) return $ongeldig;
                $plan[] = ['id' => 0, 'diepte' => $diepte, 'titel' => $titel, 'type' => 'post_type', 'object' => $doel->post_type, 'object_id' => $doel->ID, 'url' => ''];
            } else {
                $url = esc_url_raw(trim((string) ($rij['url'] ?? '')));
                if ($url === '' || $titel === '') {
                    return new WP_Error('mk_builder_menu', __('Een eigen link heeft een titel en een adres nodig.', 'mk'), ['status' => 400]);
                }
                $plan[] = ['id' => 0, 'diepte' => $diepte, 'titel' => $titel, 'type' => 'custom', 'object' => 'custom', 'object_id' => 0, 'url' => $url];
            }
        }
        if (count($plan) > 500) return $ongeldig; // grens tegen misbruik; ruim boven elk normaal menu

        // Opslaan in de nieuwe volgorde; een submenu-item hangt onder het laatste hoofditem ervoor
        $ouder = 0;
        $houden = [];
        foreach ($plan as $positie => $p) {
            if ($p['id']) {
                $item = $bestaand[$p['id']];
                // Een pagina-item zonder eigen titel volgt de titel van de pagina: zo laten als de
                // titel niet is veranderd (anders zou een latere nieuwe paginatitel niet meer meekomen)
                $eigen = (string) get_post_field('post_title', $item->ID, 'raw');
                if ($item->type !== 'custom' && $eigen === '' && $p['titel'] === html_entity_decode((string) $item->title, ENT_QUOTES, 'UTF-8')) $p['titel'] = '';
                // Titel met eigen HTML (bijv. een icoon): ongewijzigd laten als alleen de tekst gelijk is
                elseif ($eigen !== '' && $p['titel'] === trim(html_entity_decode(wp_strip_all_tags($eigen), ENT_QUOTES, 'UTF-8'))) $p['titel'] = $eigen;
                $args = [
                    'menu-item-db-id'       => $item->ID,
                    'menu-item-object-id'   => $item->object_id,
                    'menu-item-object'      => $item->object,
                    'menu-item-type'        => $item->type,
                    'menu-item-title'       => $p['titel'] !== '' || $item->type !== 'custom' ? $p['titel'] : $item->title,
                    'menu-item-url'         => $item->url,
                    'menu-item-description' => $item->description,
                    'menu-item-attr-title'  => $item->attr_title,
                    'menu-item-target'      => $item->target,
                    'menu-item-classes'     => implode(' ', array_filter((array) $item->classes)),
                    'menu-item-xfn'         => $item->xfn,
                    'menu-item-status'      => 'publish',
                ];
            } else {
                $args = [
                    'menu-item-object-id' => $p['object_id'],
                    'menu-item-object'    => $p['object'],
                    'menu-item-type'      => $p['type'],
                    'menu-item-title'     => $p['titel'],
                    'menu-item-url'       => $p['url'],
                    'menu-item-status'    => 'publish',
                ];
            }
            $args['menu-item-position']  = $positie + 1;
            $args['menu-item-parent-id'] = $p['diepte'] ? $ouder : 0;

            // Snel bij grote menu's: een item dat niet verandert (zelfde plek, ouder en titel) niet
            // opnieuw wegschrijven; wp_update_nav_menu_item() kost per item een handvol queries
            if ($p['id']) {
                $item = $bestaand[$p['id']];
                if ((int) $item->menu_order === $positie + 1 && (int) $item->menu_item_parent === $args['menu-item-parent-id']
                    && (string) get_post_field('post_title', $item->ID, 'raw') === (string) $args['menu-item-title']) {
                    $houden[] = (int) $item->ID;
                    if (!$p['diepte']) $ouder = (int) $item->ID;
                    continue;
                }
            }

            $nieuw_id = wp_update_nav_menu_item($menu->term_id, $p['id'], $args);
            if (is_wp_error($nieuw_id)) return new WP_Error('mk_builder_menu', $nieuw_id->get_error_message(), ['status' => 500]);
            $houden[] = (int) $nieuw_id;
            if (!$p['diepte']) $ouder = (int) $nieuw_id;
        }

        // Wat niet meer in de lijst staat, is weggehaald
        foreach (array_diff(array_keys($bestaand), $houden) as $weg) wp_delete_post($weg, true);

        return ['opgeslagen' => true];
    }

    function mkbase_builder_paginas(WP_REST_Request $request) {
        return ['paginas' => mkbase_builder_paginas_zoek((string) $request['zoek'])];
    }

    // Gepubliceerde pagina's en berichten om naar te linken (menu, knop)
    function mkbase_builder_paginas_zoek($zoek) {
        $args = [
            'post_type'      => ['page', 'post'],
            'post_status'    => 'publish',
            'posts_per_page' => 12,
            'orderby'        => 'title',
            'order'          => 'ASC',
            'no_found_rows'  => true,
        ];
        $zoek = trim((string) $zoek);
        if ($zoek !== '') {
            $args['s'] = $zoek;
            $args['orderby'] = 'relevance';
        } else {
            $args['post_type'] = 'page';
        }
        return array_map(function ($p) {
            return [
                'id'    => $p->ID,
                'titel' => html_entity_decode(get_the_title($p) ?: __('(geen titel)', 'mk'), ENT_QUOTES, 'UTF-8'),
                'soort' => $p->post_type === 'page' ? __('Pagina', 'mk') : __('Bericht', 'mk'),
                'url'   => get_permalink($p),
            ];
        }, get_posts($args));
    }

    // ── Website-instellingen (logo, bedrijfsgegevens, socials) ──

    // De veldgroepen van Mediakanjers → Website instellingen, ook die het child theme toevoegt.
    // Niet de schakelaar van Live bewerken zelf: die zet je in het beheer aan of uit.
    function mkbase_builder_site_groepen() {
        if (!function_exists('acf_get_field_groups')) return [];
        return array_values(array_filter(acf_get_field_groups(['options_page' => MKBASE_BUILDER_SITE_OPTIES]), function ($g) {
            return ($g['key'] ?? '') !== 'group_mk_instellingen_live';
        }));
    }

    // Wat de builder op de pagina moet herkennen (header en footer), uit de Website-instellingen:
    // het logo, de tekstvelden (telefoon, adres, ...) en de links van herhalende lijsten (socials).
    // Zo werkt "Logo aanpassen" en het aanpassen van contactgegevens met elk child theme, zonder
    // markeringen in de templates: de builder zoekt de waarden zelf op de pagina.
    function mkbase_builder_site_herkenning() {
        $uit = ['logo' => null, 'velden' => [], 'links' => [], 'links_onderdeel' => ''];
        foreach (mkbase_builder_site_groepen() as $groep) {
            foreach (acf_get_fields($groep) ?: [] as $veld) {
                $waarde = get_field($veld['name'], 'option', false);
                if ($veld['type'] === 'image' && $veld['name'] === 'logo') {
                    $bestand = $waarde ? get_attached_file((int) $waarde) : '';
                    $uit['logo'] = ['key' => $veld['key'], 'id' => (int) $waarde, 'stam' => $bestand ? pathinfo($bestand, PATHINFO_FILENAME) : '', 'label' => wp_strip_all_tags($veld['label'])];
                } elseif (in_array($veld['type'], ['text', 'email', 'url'], true) && is_string($waarde) && mb_strlen(trim($waarde)) >= 3) {
                    $uit['velden'][] = ['naam' => $veld['name'], 'key' => $veld['key'], 'label' => wp_strip_all_tags($veld['label']), 'waarde' => trim($waarde), 'type' => $veld['type']];
                } elseif ($veld['type'] === 'repeater') {
                    foreach ((array) get_field($veld['name'], 'option') as $rij) {
                        foreach ((array) $rij as $v) {
                            if (is_string($v) && preg_match('#^https?://#i', $v)) {
                                $uit['links'][] = $v;
                                $uit['links_onderdeel'] = $groep['title'];
                            }
                        }
                    }
                }
            }
        }
        return $uit;
    }

    // Instellingenpagina's in het beheer waar de builder naartoe verwijst (Naar instellingen), voor
    // wie die pagina mag openen
    function mkbase_builder_koppelingen() {
        $uit = ['blokken' => [], 'meldingen' => ''];
        if (!current_user_can('edit_posts')) return $uit;
        if (function_exists('mkbase_ot_actief') && mkbase_ot_actief()) {
            $uit['blokken']['mk/openingstijden'] = admin_url('admin.php?page=acf-options-openingstijden');
        }
        $uit['meldingen'] = admin_url('admin.php?page=acf-options-meldingen');
        return $uit;
    }

    function mkbase_builder_site_formulier() {
        $velden = [];
        foreach (mkbase_builder_site_groepen() as $groep) {
            // Elke groep een eigen onderdeel in het venster (een tab), met de uitleg van de groep
            $velden[] = acf_get_valid_field(['key' => 'field_mkbuilder_tab_' . $groep['key'], 'type' => 'tab', 'label' => $groep['title'], 'name' => '', 'placement' => 'top']);
            if (!empty($groep['description'])) {
                $velden[] = acf_get_valid_field(['key' => 'field_mkbuilder_uitleg_' . $groep['key'], 'type' => 'message', 'label' => '', 'name' => '', 'message' => esc_html($groep['description'])]);
            }
            foreach (acf_get_fields($groep) ?: [] as $veld) $velden[] = $veld;
        }
        if (!$velden) return ['html' => '', 'leeg' => true];

        ob_start();
        echo '<div class="acf-block-fields acf-fields">';
        acf_render_fields($velden, 'options', 'div', 'field'); // 'options', niet 'option': acf_get_value() decodeert de id niet
        echo '</div>';
        return [
            'html'   => ob_get_clean(),
            'prefix' => 'acf',
            'titel'  => __('Website-instellingen', 'mk'),
            'icoon'  => 'admin-site-alt3',
            'sub'    => __('Geldt voor de hele website', 'mk'),
            'docs'   => '',
        ];
    }

    function mkbase_builder_site_opslaan(WP_REST_Request $request) {
        $toegestaan = [];
        foreach (mkbase_builder_site_groepen() as $groep) {
            foreach (acf_get_fields($groep) ?: [] as $veld) $toegestaan[] = $veld['key'];
        }
        $waarden = array_intersect_key((array) $request['velden'], array_flip($toegestaan));
        if (!$waarden) {
            return new WP_Error('mk_builder_ongeldig', __('Er zijn geen instellingen meegestuurd.', 'mk'), ['status' => 400]);
        }

        acf_reset_validation_errors();
        acf_validate_values($waarden, 'acf');
        $fouten = acf_get_validation_errors();
        if ($fouten) {
            $eerste = reset($fouten);
            return new WP_Error('mk_builder_validatie', $eerste['message'] ?? __('Niet alle velden zijn goed ingevuld.', 'mk'), ['status' => 400, 'fouten' => $fouten]);
        }

        acf_save_post('options', $waarden);
        return ['opgeslagen' => true];
    }
?>
