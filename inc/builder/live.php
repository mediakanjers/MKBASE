<?php
    // =============================================================================
    // Live bewerken — instellingen met direct resultaat (sinds 1.8.0)
    // =============================================================================
    // GET  /builder/snel      { post_id, nr, naam }                       → snelle keuzes van een blok
    // POST /builder/voorbeeld { post_id, nr, naam, velden?, instellingen? } → HTML van het blok
    //
    // Het voorbeeld rendert het blok op de server met nog niet opgeslagen waarden, precies zoals het
    // op de website komt (met de markeringen van de bewerkmodus); er wordt niets opgeslagen.
    //   velden:       het hele formulier uit het instellingenvenster (veldsleutels, zoals ACF verstuurt)
    //   instellingen: losse snelle keuzes { naam: waarde } bovenop de opgeslagen data
    // Snelle keuzes opslaan gaat via /builder/opslaan met soort 'instelling' (zie opslaan.php).

    add_action('rest_api_init', function () {
        $mag = function (WP_REST_Request $request) {
            return mkbase_builder_mag((int) $request['post_id']);
        };
        $args = [
            'post_id' => ['required' => true, 'type' => 'integer'],
            'nr'      => ['required' => true, 'type' => 'integer', 'minimum' => 0],
            'naam'    => ['required' => true, 'type' => 'string'],
        ];
        register_rest_route('mkbase/v1', '/builder/snel', [
            'methods' => 'GET', 'callback' => 'mkbase_builder_snel', 'permission_callback' => $mag, 'args' => $args,
        ]);
        register_rest_route('mkbase/v1', '/builder/links', [
            'methods' => 'GET', 'callback' => function (WP_REST_Request $request) {
                return ['paginas' => function_exists('mkbase_builder_paginas_zoek') ? mkbase_builder_paginas_zoek((string) $request['zoek']) : []];
            }, 'permission_callback' => $mag,
            'args' => ['post_id' => ['required' => true, 'type' => 'integer'], 'zoek' => ['type' => 'string', 'default' => '']],
        ]);
        register_rest_route('mkbase/v1', '/builder/berichten', [
            'methods' => 'GET', 'callback' => 'mkbase_builder_berichten', 'permission_callback' => $mag,
            'args' => $args + ['zoek' => ['type' => 'string', 'default' => ''], 'ids' => ['type' => 'string', 'default' => '']],
        ]);
        register_rest_route('mkbase/v1', '/builder/voorbeeld', [
            'methods' => 'POST', 'callback' => 'mkbase_builder_voorbeeld', 'permission_callback' => $mag,
            'args' => $args + mkbase_builder_vast_args() + [
                'velden'       => ['type' => 'object'],
                'instellingen' => ['type' => 'object'],
            ],
        ]);
    });

    // Veldtypes die als snelle keuze op het blok kunnen (eenvoudig te bedienen in een klein menu)
    function mkbase_builder_snelle_types() {
        return ['select', 'button_group', 'radio', 'true_false', 'number', 'range', 'color_picker'];
    }

    // De snelle keuzes van een blok: de bovenste velden van die types, met label en keuzes zoals in
    // het formulier (acf_prepare_field, dus ook de labels en uitleg van inc/admin/help.php)
    function mkbase_builder_snelle_velden($block) {
        $velden = [];
        $ruimte = []; // Ruimte per kant (veldgroep Ruimte): telt niet mee, komt als één bediening achteraan
        foreach (mkbase_acf_blok_velden($block) as $field) {
            if (!in_array($field['type'], mkbase_builder_snelle_types(), true)) continue;
            if (!empty($field['multiple'])) continue;
            $is_ruimte = (bool) preg_match('/^ruimte_(boven|onder|links|rechts)$/', $field['name']);
            if (!$is_ruimte && count($velden) >= 8) continue;
            $naam  = $field['name'];
            $field = acf_prepare_field($field);
            if (!$field) continue;
            $field['name'] = $naam; // acf_prepare_field() maakt er de invoernaam van (acf[field_...])
            if ($is_ruimte) $ruimte[$naam] = $field;
            else $velden[$naam] = $field;
        }
        return $velden + $ruimte;
    }

    // ── Berichten kiezen (bijv. het Berichtenoverzicht) ─────────────────────
    // Het eerste veld van een blok waarmee je zelf berichten kiest: een post_object met meerdere
    // keuzes of een relationship. Leeg = het blok kiest zelf (bijv. de nieuwste berichten).
    function mkbase_builder_berichten_veld($block) {
        if (!function_exists('acf_get_block_fields')) return null;
        foreach (mkbase_acf_blok_velden($block) as $field) {
            if ($field['type'] === 'relationship' || ($field['type'] === 'post_object' && !empty($field['multiple']))) return $field;
        }
        return null;
    }

    // Welke soorten berichten in dat veld mogen
    function mkbase_builder_berichten_types($field) {
        $types = array_filter((array) ($field['post_type'] ?? []));
        if (!$types) $types = array_values(array_diff(get_post_types(['public' => true]), ['attachment']));
        return array_values($types);
    }

    // Snelle keuzes plus de berichtenkeuze, de eenvoudige velden per rij van een herhalende lijst
    // (bijv. de opmaak en het kopniveau van één kolom) en linkvelden (adres en tabblad van een
    // knop): alles wat op de pagina zelf ingesteld kan worden
    function mkbase_builder_instelbare_velden($block) {
        $velden = mkbase_builder_snelle_velden($block);
        $berichten = mkbase_builder_berichten_veld($block);
        if ($berichten) $velden[$berichten['name']] = $berichten;
        foreach (mkbase_acf_blok_velden($block) as $veld) {
            if ($veld['type'] === 'link') $velden[$veld['name']] = $veld;
        }
        foreach (mkbase_builder_rij_velden($block) as $lijst) {
            $rijen = (int) ($block['data'][$lijst['naam']] ?? 0);
            for ($i = 0; $i < min($rijen, 50); $i++) {
                foreach ($lijst['velden'] as $sub) {
                    $sub['name'] = $lijst['naam'] . '_' . $i . '_' . $sub['_naam'];
                    $velden[$sub['name']] = $sub;
                }
            }
        }
        return $velden;
    }

    // Voldoet een veld aan zijn voorwaarden (conditional logic van ACF)? $waarde($key) geeft de waarde
    // van het veld waar de regel naar kijkt. Groepen = OF, regels binnen een groep = EN.
    function mkbase_builder_voorwaarde($veld, $waarde) {
        $groepen = $veld['conditional_logic'] ?? 0;
        if (empty($groepen) || !is_array($groepen)) return true;
        foreach ($groepen as $groep) {
            $ok = true;
            foreach ((array) $groep as $regel) {
                $w = $waarde($regel['field'] ?? '');
                $lijst = is_array($w) ? array_map('strval', $w) : ($w === null || $w === '' ? [] : [(string) $w]);
                $doel = (string) ($regel['value'] ?? '');
                switch ($regel['operator'] ?? '==') {
                    case '==':        $ok = in_array($doel, $lijst, true); break;
                    case '!=':        $ok = !in_array($doel, $lijst, true); break;
                    case '!=empty':   $ok = (bool) $lijst; break;
                    case '==empty':   $ok = !$lijst; break;
                    case '==contains': $ok = (bool) array_filter($lijst, function ($x) use ($doel) { return strpos($x, $doel) !== false; }); break;
                    default:          $ok = true;
                }
                if (!$ok) break;
            }
            if ($ok) return true;
        }
        return false;
    }

    // Per keuze van het inhoudsveld (bijv. "afbeelding"): de verplichte afbeelding- of videovelden die
    // daarmee zichtbaar worden. Die moeten gekozen zijn voordat het type erbij kan.
    function mkbase_builder_nodig_per_soort($soort_veld, $subs) {
        $uit = [];
        foreach (array_keys((array) $soort_veld['choices']) as $keuze) {
            foreach ($subs as $sub) {
                if (!in_array($sub['type'], ['image', 'oembed'], true) || empty($sub['required'])) continue;
                $ok = mkbase_builder_voorwaarde($sub, function ($key) use ($soort_veld, $keuze) {
                    return $key === $soort_veld['key'] ? [(string) $keuze] : null;
                });
                if ($ok) $uit[(string) $keuze][] = ['naam' => $sub['name'], 'type' => $sub['type'], 'label' => wp_strip_all_tags((string) $sub['label'])];
            }
        }
        return $uit ?: (object) [];
    }

    // Per herhalende lijst (bovenste niveau) de velden die per rij op de pagina in te stellen zijn:
    // eenvoudige keuzes en linkvelden
    function mkbase_builder_rij_velden($block) {
        $uit = [];
        foreach (mkbase_acf_blok_velden($block) as $veld) {
            if ($veld['type'] !== 'repeater' || empty($veld['sub_fields'])) continue;
            $subs = [];
            foreach ($veld['sub_fields'] as $sub) {
                if (!in_array($sub['type'], array_merge(mkbase_builder_snelle_types(), ['link']), true) || !empty($sub['multiple'])) continue;
                $naam = $sub['name'];
                $sub  = acf_prepare_field($sub);
                if (!$sub) continue;
                $sub['_naam'] = $naam;
                $subs[] = $sub;
            }
            if ($subs) $uit[] = ['naam' => $veld['name'], 'label' => wp_strip_all_tags((string) ($veld['button_label'] ?? '')), 'velden' => $subs];
        }
        return $uit;
    }

    function mkbase_builder_bericht_kort($id) {
        $titel = get_the_title($id);
        return [
            'id'    => (int) $id,
            'titel' => html_entity_decode($titel !== '' ? $titel : __('(geen titel)', 'mk'), ENT_QUOTES, 'UTF-8'),
            'datum' => get_the_date('j M Y', $id),
        ];
    }

    // Een waarde voor een snelle keuze controleren en opschonen; WP_Error als hij niet mag
    function mkbase_builder_instelling_schoon($field, $waarde) {
        $fout = new WP_Error('mk_builder_ongeldig', sprintf(
            /* translators: %s: naam van het veld */
            __('"%s" heeft een waarde die niet kan.', 'mk'), $field['label'] ?? $field['name']
        ), ['status' => 400]);

        // Link: alleen adres en tabblad; de tekst blijft zoals hij is (die pas je op de knop zelf aan)
        if ($field['type'] === 'link') {
            if (!is_array($waarde)) return $fout;
            $url = trim((string) ($waarde['url'] ?? ''));
            $schoon = esc_url_raw($url, ['http', 'https', 'mailto', 'tel']);
            if ($url === '' || ($schoon === '' && !preg_match('#^[/\#]#', $url))) return $fout;
            if ($schoon === '') $schoon = esc_url_raw(home_url($url));
            $target = (string) ($waarde['target'] ?? '');
            if (!in_array($target, ['', '_blank'], true)) return $fout;
            return ['url' => $schoon, 'target' => $target];
        }

        // Berichtenkeuze: een lijst met id's van gepubliceerde berichten van de juiste soort
        if ($field['type'] === 'post_object' || $field['type'] === 'relationship') {
            if ($waarde === '' || $waarde === null) return [];
            if (!is_array($waarde) || count($waarde) > 50) return $fout;
            $types = mkbase_builder_berichten_types($field);
            $ids = [];
            foreach ($waarde as $id) {
                if (!is_scalar($id) || !ctype_digit((string) $id)) return $fout;
                $bericht = get_post((int) $id);
                if (!$bericht || $bericht->post_status !== 'publish' || !in_array($bericht->post_type, $types, true)) return $fout;
                $ids[] = (string) $bericht->ID;
            }
            return array_values(array_unique($ids));
        }

        $waarde = is_scalar($waarde) ? (string) $waarde : null;
        if ($waarde === null) return $fout;

        switch ($field['type']) {
            case 'select':
            case 'button_group':
            case 'radio':
                $keuzes = array_map('strval', array_keys((array) ($field['choices'] ?? [])));
                if ($waarde === '' && !empty($field['allow_null'])) return '';
                return in_array($waarde, $keuzes, true) ? $waarde : $fout;
            case 'true_false':
                return in_array($waarde, ['0', '1', ''], true) ? ($waarde === '1' ? '1' : '0') : $fout;
            case 'number':
            case 'range':
                if ($waarde === '') return '';
                if (!is_numeric($waarde)) return $fout;
                $getal = $waarde + 0;
                if (isset($field['min']) && $field['min'] !== '' && $getal < $field['min'] && !($field['name'] === 'number_of_posts' && $getal == -1)) return $fout;
                if (isset($field['max']) && $field['max'] !== '' && $getal > $field['max']) return $fout;
                return (string) $getal;
            case 'color_picker':
                if ($waarde === '') return '';
                return preg_match('/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i', $waarde) ? $waarde : $fout;
        }
        return $fout;
    }

    function mkbase_builder_snel(WP_REST_Request $request) {
        $post_id = (int) $request['post_id'];
        $naam    = (string) $request['naam'];
        $gevonden = mkbase_builder_blok_op_nr((string) get_post_field('post_content', $post_id, 'raw'), (int) $request['nr'], $naam);
        if (!$gevonden || !mkbase_builder_heeft_velden($naam)) {
            return new WP_Error('mk_builder_ongeldig', __('Dit blok hoort niet (meer) op deze plek. Laad de pagina opnieuw.', 'mk'), ['status' => 400]);
        }
        $block = mkbase_builder_acf_blok($gevonden['blok'], (int) $request['nr']);
        $data  = $block['data'];

        $uit = [];
        foreach (mkbase_builder_snelle_velden($block) as $naam_veld => $field) {
            $keuzes = [];
            foreach ((array) ($field['choices'] ?? []) as $k => $label) {
                $keuzes[] = ['waarde' => (string) $k, 'label' => wp_strip_all_tags((string) $label)];
            }
            $waarde = array_key_exists($naam_veld, $data) ? $data[$naam_veld] : ($field['default_value'] ?? '');
            $uit[] = [
                'naam'   => $naam_veld,
                'label'  => wp_strip_all_tags((string) $field['label']),
                'type'   => $field['type'],
                'waarde' => is_scalar($waarde) ? (string) $waarde : '',
                'keuzes' => $keuzes,
                'leeg'   => !empty($field['allow_null']),
                'min'    => $field['min'] ?? '',
                'max'    => $field['max'] ?? '',
            ];
        }
        $berichten = null;
        $veld = mkbase_builder_berichten_veld($block);
        if ($veld) {
            $gekozen = array_filter(array_map('intval', (array) ($data[$veld['name']] ?? [])), function ($id) {
                return $id > 0 && get_post_status($id) === 'publish';
            });
            $berichten = [
                'naam'    => $veld['name'],
                'label'   => wp_strip_all_tags((string) $veld['label']),
                'gekozen' => array_values(array_map('mkbase_builder_bericht_kort', $gekozen)),
            ];
        }
        // Per herhalende lijst de velden per rij, met de waarden van elke rij
        $rijen = [];
        foreach (mkbase_builder_rij_velden($block) as $lijst) {
            $aantal = (int) ($data[$lijst['naam']] ?? 0);
            $velden_uit = [];
            foreach ($lijst['velden'] as $sub) {
                if ($sub['type'] === 'link') continue;
                $keuzes = [];
                foreach ((array) ($sub['choices'] ?? []) as $k => $label) $keuzes[] = ['waarde' => (string) $k, 'label' => wp_strip_all_tags((string) $label)];
                $velden_uit[] = ['naam' => $sub['_naam'], 'label' => wp_strip_all_tags((string) $sub['label']), 'type' => $sub['type'], 'keuzes' => $keuzes, 'leeg' => !empty($sub['allow_null']), 'min' => $sub['min'] ?? '', 'max' => $sub['max'] ?? '', 'standaard' => is_scalar($sub['default_value'] ?? '') ? (string) ($sub['default_value'] ?? '') : ''];
            }
            $waarden = [];
            $zichtbaar = [];
            for ($i = 0; $i < $aantal; $i++) {
                $rij = [];
                foreach ($lijst['velden'] as $sub) {
                    $w = $data[$lijst['naam'] . '_' . $i . '_' . $sub['_naam']] ?? null;
                    $rij[$sub['_naam']] = $sub['type'] === 'link' ? (is_array($w) ? $w : null) : (is_scalar($w) ? (string) $w : null);
                }
                $waarden[] = $rij;
                // Welke velden in deze rij te zien zijn (de voorwaarden van ACF, zoals in het venster)
                $zichtbaar[] = array_values(array_map(function ($sub) { return $sub['_naam']; }, array_filter($lijst['velden'], function ($sub) use ($data, $lijst, $i) {
                    return mkbase_builder_voorwaarde($sub, function ($key) use ($data, $lijst, $i) {
                        $veld = acf_get_field($key);
                        return $veld ? ($data[$lijst['naam'] . '_' . $i . '_' . $veld['name']] ?? null) : null;
                    });
                })));
            }
            // Het keuzeveld voor de inhoud per rij (bijv. Titel, Tekst, Knop) en min/max aantal rijen
            $soort_veld = null;
            $rep_veld = null;
            foreach (mkbase_acf_blok_velden($block) as $v) if ($v['type'] === 'repeater' && $v['name'] === $lijst['naam']) $rep_veld = $v;
            foreach (($rep_veld['sub_fields'] ?? []) as $sub) if ($sub['type'] === 'checkbox') { $soort_veld = $sub; break; }
            $soorten = [];
            if ($soort_veld) {
                for ($i = 0; $i < $aantal; $i++) {
                    $w = $data[$lijst['naam'] . '_' . $i . '_' . $soort_veld['name']] ?? [];
                    $soorten[] = array_values(array_map('strval', is_array($w) ? $w : ($w === '' || $w === null ? [] : [$w])));
                }
            }
            $rijen[$lijst['naam']] = [
                'label' => $lijst['label'], 'velden' => $velden_uit, 'waarden' => $waarden, 'zichtbaar' => $zichtbaar,
                'min' => (int) ($rep_veld['min'] ?? 0), 'max' => (int) ($rep_veld['max'] ?? 0),
                'soortKeuzes' => $soort_veld ? array_map(function ($k, $l) { return ['waarde' => (string) $k, 'label' => wp_strip_all_tags((string) $l)]; }, array_keys((array) $soort_veld['choices']), (array) $soort_veld['choices']) : [],
                'soorten' => $soorten,
                // Per inhoudstype: welke afbeelding of video eerst gekozen moet worden
                'nodig' => $soort_veld ? mkbase_builder_nodig_per_soort($soort_veld, $rep_veld['sub_fields'] ?? []) : (object) [],
            ];
        }
        // Alle verhoudingen (bijv. 50-50, 33-33-33), voor kolom toevoegen en breedte slepen
        $verhoudingen = [];
        foreach (mkbase_acf_blok_velden($block) as $v) {
            if ($v['name'] === 'verhouding' && !empty($v['choices'])) {
                foreach ($v['choices'] as $k => $l) $verhoudingen[] = ['waarde' => (string) $k, 'label' => wp_strip_all_tags((string) $l)];
                $verhoudingen_huidig = (string) ($data['verhouding'] ?? ($v['default_value'] ?? ''));
            }
        }
        return ['velden' => $uit, 'berichten' => $berichten, 'rijen' => $rijen, 'verhoudingen' => $verhoudingen, 'verhouding' => $verhoudingen_huidig ?? '', 'palet' => function_exists('mkbase_editor_palet') ? mkbase_editor_palet() : []];
    }

    // Berichten zoeken voor de berichtenkeuze (nieuwste eerst), of de titels bij bekende id's
    function mkbase_builder_berichten(WP_REST_Request $request) {
        $post_id  = (int) $request['post_id'];
        $gevonden = mkbase_builder_blok_op_nr((string) get_post_field('post_content', $post_id, 'raw'), (int) $request['nr'], (string) $request['naam']);
        $veld     = $gevonden ? mkbase_builder_berichten_veld(mkbase_builder_acf_blok($gevonden['blok'], (int) $request['nr'])) : null;
        if (!$veld) {
            return new WP_Error('mk_builder_ongeldig', __('Dit blok hoort niet (meer) op deze plek. Laad de pagina opnieuw.', 'mk'), ['status' => 400]);
        }
        $args = [
            'post_type'        => mkbase_builder_berichten_types($veld),
            'post_status'      => 'publish',
            'posts_per_page'   => 12,
            'orderby'          => 'date',
            'order'            => 'DESC',
            'fields'           => 'ids',
            'no_found_rows'    => true,
            'suppress_filters' => false,
        ];
        $ids = array_filter(array_map('intval', explode(',', (string) $request['ids'])));
        if ($ids) {
            $args['post__in']       = array_slice($ids, 0, 50);
            $args['orderby']        = 'post__in';
            $args['posts_per_page'] = 50;
        } elseif (trim((string) $request['zoek']) !== '') {
            $args['s']       = trim((string) $request['zoek']);
            $args['orderby'] = 'relevance';
        }
        return ['berichten' => array_map('mkbase_builder_bericht_kort', get_posts($args))];
    }

    function mkbase_builder_voorbeeld(WP_REST_Request $request) {
        $post_id = (int) $request['post_id'];
        $nr      = (int) $request['nr'];
        $naam    = (string) $request['naam'];

        $gevonden = mkbase_builder_blok_op_nr((string) get_post_field('post_content', $post_id, 'raw'), $nr, $naam);
        if (!$gevonden || !mkbase_builder_heeft_velden($naam)) {
            return new WP_Error('mk_builder_ongeldig', __('Dit blok hoort niet (meer) op deze plek. Laad de pagina opnieuw.', 'mk'), ['status' => 400]);
        }
        $blok  = $gevonden['blok'];
        $block = mkbase_builder_acf_blok($blok, $nr);
        $data  = is_array($blok['attrs']['data'] ?? null) ? $blok['attrs']['data'] : [];

        // Het hele formulier (uit het venster): omzetten zoals bij opslaan
        if (is_array($request['velden']) && $request['velden']) {
            $toegestaan = wp_list_pluck(mkbase_acf_blok_velden($block), 'key');
            $waarden = array_intersect_key($request['velden'], array_flip($toegestaan));
            if ($waarden) {
                $omgezet = mkbase_acf_omzetten($waarden, 'block_mkbuilder_voorbeeld');
                if (is_array($omgezet)) $data = $omgezet;
            }
        }

        // Losse snelle keuzes bovenop de data
        if (is_array($request['instellingen'])) {
            $snel = mkbase_builder_instelbare_velden($block);
            foreach ($request['instellingen'] as $veld => $waarde) {
                if (!isset($snel[$veld])) continue;
                $schoon = mkbase_builder_instelling_schoon($snel[$veld], $waarde);
                if (is_wp_error($schoon)) return $schoon;
                if ($snel[$veld]['type'] === 'link') $schoon = array_merge(is_array($data[$veld] ?? null) ? $data[$veld] : ['title' => ''], $schoon);
                $data[$veld] = $schoon;
                $data['_' . $veld] = $snel[$veld]['key'];
            }
        }

        $blok['attrs']['data'] = $data;
        return ['html' => mkbase_builder_render_voor($request, $post_id, $blok, $gevonden['index'], $nr)];
    }

    // Een vast blok bewerken op de pagina: post_id is dan het vaste blok (wp_block), en deze
    // parameters zeggen waar het op de pagina staat, zodat het blok terugkomt zoals op de pagina.
    function mkbase_builder_vast_args() {
        return [
            'pagina'     => ['type' => 'integer', 'default' => 0],
            'vast_index' => ['type' => 'integer', 'minimum' => 0],
            'vast_nr'    => ['type' => 'integer', 'minimum' => 0],
        ];
    }

    // HTML van een blok na een wijziging: op de pagina, of in een vast blok op de pagina
    function mkbase_builder_render_voor(WP_REST_Request $request, $post_id, $blok, $index, $nr) {
        if (get_post_type($post_id) === 'wp_block' && $request['vast_index'] !== null && $request['vast_nr'] !== null) {
            $pagina = (int) $request['pagina'];
            if (!$pagina || !current_user_can('read_post', $pagina)) $pagina = $post_id;
            return mkbase_builder_render_vast($pagina, $post_id, $blok, $index, (int) $request['vast_index'], (int) $request['vast_nr']);
        }
        return mkbase_builder_render_blok($post_id, $blok, $index, $nr);
    }

    // Het blok in een vast blok renderen zoals op de pagina: koppelingen naar het vaste blok,
    // de markeringen van het vaste blok (core/block) op de plek in de pagina.
    function mkbase_builder_render_vast($pagina_id, $ref, $blok, $binnen_index, $index, $nr) {
        global $post;
        $post = get_post($pagina_id); // phpcs:ignore WordPress.WP.GlobalVariablesOverride.Prohibited
        setup_postdata($post);

        $staat = &mkbase_builder_render_staat();
        $vorige = $staat;
        $staat = array_merge($vorige, [
            'actief' => true, 'index' => $index, 'nr' => $nr, 'huidig' => $index, 'genest' => 0,
            'vast' => (int) $ref, 'vast_i' => $binnen_index, 'vast_huidig' => $binnen_index, 'vast_genest' => 0,
        ]);
        $html = render_block($blok);
        $staat = $vorige;

        $vast = ['blockName' => 'core/block', 'attrs' => ['ref' => (int) $ref], 'innerBlocks' => [], 'innerHTML' => '', 'innerContent' => [], 'mkbase_builder_index' => $index];
        return mkbase_builder_markeer_blok($html, $vast, $nr);
    }

    // Eén blok renderen zoals in de bewerkmodus: met mkbase_edit()-koppelingen en de markeringen
    function mkbase_builder_render_blok($post_id, $blok, $index, $nr) {
        global $post;
        $post = get_post($post_id); // phpcs:ignore WordPress.WP.GlobalVariablesOverride.Prohibited
        setup_postdata($post);

        $staat = &mkbase_builder_render_staat();
        $vorige = $staat;
        $staat = array_merge($vorige, ['actief' => true, 'index' => $index, 'nr' => $nr, 'huidig' => $index, 'genest' => 0, 'vast' => null, 'vast_huidig' => null, 'vast_genest' => 0]);

        $blok['mkbase_builder_index'] = $index;
        $html = render_block($blok);

        $staat = $vorige;
        return mkbase_builder_markeer_blok($html, $blok, $nr);
    }
?>
