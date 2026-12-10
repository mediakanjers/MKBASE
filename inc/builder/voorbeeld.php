<?php
    // =============================================================================
    // Live bewerken — voorbeeld van een blok bij Blok toevoegen (sinds 1.8.0)
    // =============================================================================
    // GET /builder/blokvoorbeeld { post_id, blokken: ["mk/kolommen", "core/block|12", ...] }
    //
    // Het blok zoals het op de pagina komt, met zijn voorbeeldinhoud ("example" in block.json); bij
    // een vast blok (naam core/block) de inhoud van dat vaste blok. Antwoord: de HTML en de
    // stylesheets die dit blok nodig heeft (die staan nog niet op de pagina als het blok er niet
    // op staat). De builder toont het verkleind, in een iframe met de opmaak van de website.

    add_action('rest_api_init', function () {
        register_rest_route('mkbase/v1', '/builder/blokvoorbeeld', [
            'methods'             => 'GET',
            'callback'            => 'mkbase_builder_blokvoorbeeld',
            'permission_callback' => function (WP_REST_Request $request) {
                return mkbase_builder_mag((int) $request['post_id']);
            },
            'args' => [
                'post_id' => ['required' => true, 'type' => 'integer'],
                'blokken' => ['required' => true, 'type' => 'array', 'items' => ['type' => 'string'], 'maxItems' => 100],
            ],
        ]);
    });

    // Alle gevraagde blokken in één keer (één keer WordPress opstarten); een blok zonder voorbeeld
    // ontbreekt in het antwoord
    function mkbase_builder_blokvoorbeeld(WP_REST_Request $request) {
        $post_id = (int) $request['post_id'];
        $mag     = wp_list_pluck(mkbase_builder_invoegbare_blokken($post_id), 'naam');
        $uit     = [];
        foreach (array_unique(array_map('strval', (array) $request['blokken'])) as $sleutel) {
            $delen = explode('|', $sleutel);
            $v = mkbase_builder_een_voorbeeld($post_id, $delen[0], (int) ($delen[1] ?? 0), $mag);
            if ($v) $uit[$sleutel] = $v;
        }
        return ['blokken' => (object) $uit];
    }

    function mkbase_builder_een_voorbeeld($post_id, $naam, $ref, $mag) {
        $ongeldig = null;
        if ($naam === 'core/block') {
            $vast = get_post($ref);
            if (!$vast || $vast->post_status !== 'publish' || !function_exists('mkbase_builder_vast_gesynchroniseerd') || !mkbase_builder_vast_gesynchroniseerd($vast)) return $ongeldig;
            $blok = ['blockName' => 'core/block', 'attrs' => ['ref' => $vast->ID], 'innerBlocks' => [], 'innerHTML' => '', 'innerContent' => []];
        } else {
            if (!in_array($naam, $mag, true)) return $ongeldig;
            $type = WP_Block_Type_Registry::get_instance()->get_registered($naam);
            $data = $type->example['attributes']['data'] ?? [];
            $blok = ['blockName' => $naam, 'attrs' => ['name' => $naam, 'data' => is_array($data) ? $data : [], 'mode' => 'preview'], 'innerBlocks' => [], 'innerHTML' => '', 'innerContent' => []];
        }

        // Renderen zoals op deze pagina (zelfde context), en bijhouden welke opmaak erbij komt
        global $post;
        $vorige_post = $post;
        $post = get_post($post_id); // phpcs:ignore WordPress.WP.GlobalVariablesOverride.Prohibited
        setup_postdata($post);
        $styles = wp_styles();
        $voor   = $styles->queue;
        $html   = render_block($blok);
        $nieuw  = array_values(array_diff($styles->queue, $voor));
        $styles->queue = $voor; // het volgende blok meldt zijn opmaak dan ook zelf
        $post   = $vorige_post; // phpcs:ignore WordPress.WP.GlobalVariablesOverride.Prohibited
        wp_reset_postdata();

        return ['html' => $html, 'css' => mkbase_builder_stijl_bronnen($nieuw)];
    }

    // Stylesheets (met hun afhankelijkheden) als lijst van { href } of { inline }
    function mkbase_builder_stijl_bronnen($handles) {
        $styles = wp_styles();
        $uit = [];
        if (!$handles) return $uit;
        $styles->all_deps($handles);
        foreach ($styles->to_do as $handle) {
            $stijl = $styles->registered[$handle] ?? null;
            if (!$stijl) continue;
            if ($stijl->src) {
                $src = $stijl->src;
                if (!preg_match('#^(https?:)?//#', $src)) $src = $styles->base_url . $src;
                $ver = $stijl->ver === null ? '' : ($stijl->ver ?: $styles->default_version);
                $uit[] = ['href' => $ver ? add_query_arg('ver', $ver, $src) : $src];
            }
            foreach ((array) ($stijl->extra['after'] ?? []) as $css) {
                if (is_string($css) && $css !== '') $uit[] = ['inline' => $css];
            }
        }
        $styles->to_do = [];
        return $uit;
    }
?>
