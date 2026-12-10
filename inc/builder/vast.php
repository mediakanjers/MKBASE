<?php
    // =============================================================================
    // Live bewerken — vaste blokken (sinds 1.8.0)
    // =============================================================================
    // Een vast blok is een gesynchroniseerd patroon van WordPress (bericht van het type wp_block,
    // op de pagina als <!-- wp:block {"ref":ID} /-->): pas je het aan, dan verandert het op elke
    // pagina waar het staat. De builder gebruikt dat zoals het is; er komt geen eigen opslag bij.
    //
    // - Op de pagina: groen kader, "Vast blok · staat op N pagina's"; teksten en foto's erin zijn te
    //   bewerken en worden apart opgeslagen in het vaste blok (opslaan.php met post_id = het vaste blok).
    // - POST /builder/vast { post_id, hash, nr, naam, titel } → maakt van een blok op de pagina een
    //   vast blok (het blok gaat naar een nieuw wp_block-bericht, op de pagina komt de verwijzing).
    // - Blok toevoegen: de vaste blokken staan in de lijst (structuur 'toevoegen' met naam core/block).
    // - Beheer: Mediakanjers → Vaste blokken (de lijst van WordPress).

    // Gesynchroniseerd? (een patroon met wp_pattern_sync_status = unsynced is een gewoon patroon)
    function mkbase_builder_vast_gesynchroniseerd($post) {
        return $post && $post->post_type === 'wp_block' && get_post_meta($post->ID, 'wp_pattern_sync_status', true) !== 'unsynced';
    }

    // Op hoeveel pagina's/berichten staat dit vaste blok (gepubliceerd, concept of privé)
    function mkbase_builder_vast_aantal($ref) {
        static $cache = [];
        $ref = (int) $ref;
        if (isset($cache[$ref])) return $cache[$ref];
        global $wpdb;
        $zoek = '%' . $wpdb->esc_like('<!-- wp:block {"ref":' . $ref) . '%';
        $aantal = (int) $wpdb->get_var($wpdb->prepare(
            "SELECT COUNT(*) FROM {$wpdb->posts} WHERE post_status IN ('publish','draft','private','future','pending') AND post_type NOT IN ('revision','wp_block') AND post_content LIKE %s AND (post_content LIKE %s OR post_content LIKE %s)",
            $zoek, '%"ref":' . $ref . '}%', '%"ref":' . $ref . ',%'
        ));
        return $cache[$ref] = $aantal;
    }

    // Wat de builder van een vast blok op de pagina moet weten
    function mkbase_builder_vast_info($ref) {
        $post = get_post((int) $ref);
        if (!mkbase_builder_vast_gesynchroniseerd($post)) return null;
        return [
            'id'     => $post->ID,
            'titel'  => $post->post_title !== '' ? $post->post_title : __('(zonder naam)', 'mk'),
            'aantal' => max(1, mkbase_builder_vast_aantal($post->ID)),
            'hash'   => mkbase_builder_hash($post->ID),
            'mag'    => current_user_can('edit_post', $post->ID),
        ];
    }

    // Vaste blokken om toe te voegen (Blok toevoegen)
    function mkbase_builder_vaste_blokken() {
        $uit = [];
        foreach (get_posts(['post_type' => 'wp_block', 'post_status' => 'publish', 'posts_per_page' => 100, 'orderby' => 'title', 'order' => 'ASC']) as $p) {
            if (!mkbase_builder_vast_gesynchroniseerd($p)) continue;
            $uit[] = ['ref' => $p->ID, 'titel' => $p->post_title !== '' ? $p->post_title : __('(zonder naam)', 'mk'), 'aantal' => mkbase_builder_vast_aantal($p->ID)];
        }
        return $uit;
    }

    // Beheer: Mediakanjers → Vaste blokken (de lijst van WordPress met gesynchroniseerde patronen)
    add_action('admin_menu', function () {
        add_submenu_page('Mediakanjers', __('Vaste blokken', 'mk'), __('Vaste blokken', 'mk'), 'edit_posts', 'edit.php?post_type=wp_block');
    }, 20);

    add_action('rest_api_init', function () {
        register_rest_route('mkbase/v1', '/builder/vast', [
            'methods'             => 'POST',
            'callback'            => 'mkbase_builder_vast_maken',
            'permission_callback' => function (WP_REST_Request $request) {
                return mkbase_builder_mag((int) $request['post_id']) && current_user_can('publish_posts');
            },
            'args' => [
                'post_id' => ['required' => true, 'type' => 'integer'],
                'hash'    => ['required' => true, 'type' => 'string'],
                'nr'      => ['required' => true, 'type' => 'integer', 'minimum' => 0],
                'naam'    => ['required' => true, 'type' => 'string'],
                'titel'   => ['required' => true, 'type' => 'string'],
            ],
        ]);
    });

    // Een blok van de pagina wordt een vast blok: inhoud naar een nieuw wp_block-bericht, op de pagina de verwijzing
    function mkbase_builder_vast_maken(WP_REST_Request $request) {
        $post_id = (int) $request['post_id'];
        $nr      = (int) $request['nr'];
        $titel   = trim(wp_strip_all_tags((string) $request['titel']));
        if ($titel === '') return new WP_Error('mk_builder_titel', __('Geef het vaste blok een naam.', 'mk'), ['status' => 400]);

        $blokkade = mkbase_builder_blokkade($post_id);
        if ($blokkade !== '') return new WP_Error('mk_builder_geblokkeerd', $blokkade, ['status' => 423]);
        if (!hash_equals(mkbase_builder_hash($post_id), (string) $request['hash'])) {
            return new WP_Error('mk_builder_gewijzigd', __('Deze pagina is intussen ergens anders aangepast. Laad de pagina opnieuw en probeer het nog eens.', 'mk'), ['status' => 409]);
        }
        $content  = (string) get_post_field('post_content', $post_id, 'raw');
        $gevonden = mkbase_builder_blok_op_nr($content, $nr, (string) $request['naam']);
        if (!$gevonden || in_array($gevonden['blok']['blockName'], ['core/block', 'mk/breadcrumbs'], true)) {
            return new WP_Error('mk_builder_ongeldig', __('Van dit blok kan geen vast blok gemaakt worden.', 'mk'), ['status' => 400]);
        }

        $blok = $gevonden['blok'];
        unset($blok['attrs']['lock']);
        $ref = wp_insert_post([
            'post_type'    => 'wp_block',
            'post_status'  => 'publish',
            'post_title'   => $titel,
            'post_content' => wp_slash(serialize_block($blok)),
        ], true);
        if (is_wp_error($ref)) return new WP_Error('mk_builder_opslaan', $ref->get_error_message(), ['status' => 500]);

        $blocks = parse_blocks($content);
        $blocks[$gevonden['index']] = ['blockName' => 'core/block', 'attrs' => ['ref' => (int) $ref], 'innerBlocks' => [], 'innerHTML' => '', 'innerContent' => []];
        $result = wp_update_post(['ID' => $post_id, 'post_content' => wp_slash(serialize_blocks($blocks))], true);
        if (is_wp_error($result)) return new WP_Error('mk_builder_opslaan', $result->get_error_message(), ['status' => 500]);
        $ongedaan = function_exists('mkbase_builder_onthoud_vorige') ? mkbase_builder_onthoud_vorige($post_id, $content) : 0;

        return ['hash' => mkbase_builder_hash($post_id), 'ref' => (int) $ref, 'nr' => $nr, 'ongedaan' => $ongedaan];
    }
?>
