<?php
    // =============================================================================
    // Live bewerken — alle velden van een blok in een venster (sinds 1.8.0)
    // =============================================================================
    // Hetzelfde ACF-formulier als in de blokeditor, op de pagina zelf. Werkt voor elk ACF-blok,
    // ook die van het child theme, en voor elk veldtype (herhalende lijsten, afbeeldingen, kleuren).
    //
    //   GET  /builder/formulier { post_id, nr, naam }               → HTML van de velden
    //   POST /builder/velden    { post_id, hash, nr, naam, velden }  → opslaan
    //
    // Opbouw zoals acf_ajax_fetch_block() (ACF Pro, pro/blocks.php): acf_prepare_block(),
    // acf_setup_meta(), acf_get_block_fields(), acf_render_fields(). Opslaan zoals ACF zelf bij het
    // opslaan in de editor (acf_parse_save_blocks): acf_setup_meta() zet de formulierwaarden
    // (veldsleutels) om naar de blokdata in post_content (naam + _naam).

    add_action('rest_api_init', function () {
        $mag = function (WP_REST_Request $request) {
            return mkbase_builder_mag((int) $request['post_id']);
        };
        register_rest_route('mkbase/v1', '/builder/formulier', [
            'methods'             => 'GET',
            'callback'            => 'mkbase_builder_formulier',
            'permission_callback' => $mag,
            'args' => [
                'post_id' => ['required' => true, 'type' => 'integer'],
                'nr'      => ['required' => true, 'type' => 'integer', 'minimum' => 0],
                'naam'    => ['required' => true, 'type' => 'string'],
            ],
        ]);
        register_rest_route('mkbase/v1', '/builder/velden', [
            'methods'             => 'POST',
            'callback'            => 'mkbase_builder_velden_opslaan',
            'permission_callback' => $mag,
            'args' => [
                'post_id' => ['required' => true, 'type' => 'integer'],
                'hash'    => ['required' => true, 'type' => 'string'],
                'nr'      => ['required' => true, 'type' => 'integer', 'minimum' => 0],
                'naam'    => ['required' => true, 'type' => 'string'],
                'velden'  => ['required' => true, 'type' => 'object'],
            ],
        ]);
    });

    // Heeft dit blok ACF-velden die je in het venster kunt bewerken?
    function mkbase_builder_heeft_velden($naam) {
        return mkbase_acf_heeft_blok($naam);
    }

    // Het blok op volgnummer nr (zoals de blokeditor ze telt), met zijn plek in parse_blocks()
    function mkbase_builder_blok_op_nr($content, $nr, $naam) {
        $teller = -1;
        foreach (parse_blocks($content) as $index => $blok) {
            if (empty($blok['blockName']) && trim((string) $blok['innerHTML']) === '') continue;
            if (++$teller !== $nr) continue;
            return ($blok['blockName'] ?? null) === $naam ? ['index' => $index, 'blok' => $blok] : null;
        }
        return null;
    }

    // ACF-blok klaarzetten: velden en waarden, onder een eigen blok-id
    function mkbase_builder_acf_blok($blok, $nr) {
        $attrs = is_array($blok['attrs']) ? $blok['attrs'] : [];
        $attrs['name'] = $blok['blockName'];
        $attrs['id']   = 'block_mkbuilder_' . (int) $nr;
        $attrs['data'] = isset($attrs['data']) && is_array($attrs['data']) ? $attrs['data'] : [];
        return mkbase_acf_blok_klaar($attrs);
    }

    function mkbase_builder_formulier(WP_REST_Request $request) {
        $post_id = (int) $request['post_id'];
        $naam    = (string) $request['naam'];

        $blokkade = mkbase_builder_blokkade($post_id);
        if ($blokkade !== '') {
            return new WP_Error('mk_builder_geblokkeerd', $blokkade, ['status' => 423]);
        }
        $gevonden = mkbase_builder_blok_op_nr((string) get_post_field('post_content', $post_id, 'raw'), (int) $request['nr'], $naam);
        if (!$gevonden) {
            return new WP_Error('mk_builder_ongeldig', __('Dit blok hoort niet (meer) op deze plek. Laad de pagina opnieuw.', 'mk'), ['status' => 400]);
        }
        if (!mkbase_builder_heeft_velden($naam)) {
            return new WP_Error('mk_builder_geen_velden', __('Dit blok heeft geen instellingen die hier te bewerken zijn. Open het in de editor.', 'mk'), ['status' => 400]);
        }

        $block = mkbase_builder_acf_blok($gevonden['blok'], (int) $request['nr']);
        if (!$block) {
            return new WP_Error('mk_builder_geen_velden', __('Dit blok heeft geen instellingen die hier te bewerken zijn. Open het in de editor.', 'mk'), ['status' => 400]);
        }

        // Waarden klaarzetten voor het formulier, en de pagina als context (zoals in de editor)
        mkbase_acf_formulier_waarden($block);
        global $post;
        $post = get_post($post_id); // phpcs:ignore WordPress.WP.GlobalVariablesOverride.Prohibited
        setup_postdata($post);

        $fields = mkbase_acf_blok_velden($block);
        if (!$fields) {
            return ['html' => '', 'leeg' => true];
        }
        mkbase_acf_voorvoegsel($fields, 'acf-' . $block['id']);

        ob_start();
        echo '<div class="acf-block-fields acf-fields" data-block-id="' . esc_attr($block['id']) . '">';
        acf_render_fields($fields, $block['id'], 'div', 'field');
        echo '</div>';
        $html = ob_get_clean();

        // Kop van het venster zoals in de editor: icoon, naam, "Mediakanjers-blok" en de uitleg
        $type = WP_Block_Type_Registry::get_instance()->get_registered($naam);
        $docs = function_exists('mkbase_editor_docs') ? (mkbase_editor_docs()[$naam] ?? '') : '';
        return [
            'html'   => $html,
            'prefix' => 'acf-' . $block['id'],
            'titel'  => $type && $type->title ? $type->title : $naam,
            'icoon'  => $type && is_string($type->icon) ? $type->icon : 'block-default',
            'sub'    => $type && $type->category === 'mediakanjers' ? __('Mediakanjers-blok', 'mk') : ($type ? (string) $type->description : ''),
            'docs'   => $docs,
        ];
    }

    function mkbase_builder_velden_opslaan(WP_REST_Request $request) {
        $post_id = (int) $request['post_id'];
        $nr      = (int) $request['nr'];
        $naam    = (string) $request['naam'];

        $blokkade = mkbase_builder_blokkade($post_id);
        if ($blokkade !== '') {
            return new WP_Error('mk_builder_geblokkeerd', $blokkade, ['status' => 423]);
        }
        if (!hash_equals(mkbase_builder_hash($post_id), (string) $request['hash'])) {
            return new WP_Error('mk_builder_gewijzigd', __('Deze pagina is intussen ergens anders aangepast. Je wijzigingen zijn niet opgeslagen. Laad de pagina opnieuw.', 'mk'), ['status' => 409]);
        }

        $content  = (string) get_post_field('post_content', $post_id, 'raw');
        $gevonden = mkbase_builder_blok_op_nr($content, $nr, $naam);
        if (!$gevonden || !mkbase_builder_heeft_velden($naam)) {
            return new WP_Error('mk_builder_ongeldig', __('Dit blok hoort niet (meer) op deze plek. Laad de pagina opnieuw.', 'mk'), ['status' => 400]);
        }
        $block = mkbase_builder_acf_blok($gevonden['blok'], $nr);

        // Alleen de velden van dít blok, op veldsleutel (zoals het formulier ze verstuurt)
        $toegestaan = wp_list_pluck(mkbase_acf_blok_velden($block), 'key');
        $waarden    = array_intersect_key((array) $request['velden'], array_flip($toegestaan));
        if (!$waarden) {
            return new WP_Error('mk_builder_ongeldig', __('Er zijn geen velden van dit blok meegestuurd.', 'mk'), ['status' => 400]);
        }
        // Geen wp_unslash(): JSON uit de REST API is niet geslasht, en ACF verwerkt blokdata ook
        // ongeslasht (acf_parse_save_blocks doet eerst stripslashes).

        // Controle zoals ACF bij opslaan (verplichte velden, min/max, eigen validatie)
        acf_reset_validation_errors();
        acf_validate_values($waarden, 'acf');
        $fouten = acf_get_validation_errors();
        if ($fouten) {
            $eerste = reset($fouten);
            return new WP_Error('mk_builder_validatie', $eerste['message'] ?? __('Niet alle velden zijn goed ingevuld.', 'mk'), ['status' => 400, 'fouten' => $fouten]);
        }

        // Formulierwaarden (veldsleutels) → blokdata (naam + _naam), via ACF zelf
        $data = mkbase_acf_omzetten($waarden, $block['id']);
        if (!is_array($data)) {
            return new WP_Error('mk_builder_opslaan', __('Opslaan is niet gelukt.', 'mk'), ['status' => 500]);
        }

        $blocks = parse_blocks($content);
        $blocks[$gevonden['index']]['attrs']['data'] = $data;
        $nieuw = serialize_blocks($blocks);
        if ($nieuw === $content) {
            return ['hash' => mkbase_builder_hash($post_id), 'opgeslagen' => false];
        }

        $result = wp_update_post(['ID' => $post_id, 'post_content' => wp_slash($nieuw)], true);
        if (is_wp_error($result)) {
            return new WP_Error('mk_builder_opslaan', $result->get_error_message(), ['status' => 500]);
        }
        $ongedaan = function_exists('mkbase_builder_onthoud_vorige') ? mkbase_builder_onthoud_vorige($post_id, $content) : 0;
        return ['hash' => mkbase_builder_hash($post_id), 'opgeslagen' => true, 'ongedaan' => $ongedaan];
    }
?>
