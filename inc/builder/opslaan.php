<?php
    // =============================================================================
    // Live bewerken — opslaan (sinds 1.8.0)
    // =============================================================================
    // POST /wp-json/mkbase/v1/builder/opslaan
    //   { post_id, hash, wijzigingen: [ { blok, veld, soort, waarde }, ... ] }
    //
    // Past alleen de ACF-blokdata aan van de genoemde velden, met de parser en serializer van
    // WordPress, en slaat op met wp_update_post() — dus met een revisie, en dezelfde filters
    // en acties als opslaan in de blokeditor (o.a. WPML en het legen van de cache).
    // Alles of niets: is één wijziging ongeldig, dan wordt er niets opgeslagen.

    add_action('rest_api_init', function () {
        register_rest_route('mkbase/v1', '/builder/opslaan', [
            'methods'             => 'POST',
            'callback'            => 'mkbase_builder_opslaan',
            'permission_callback' => function (WP_REST_Request $request) {
                return mkbase_builder_mag((int) $request['post_id']);
            },
            'args' => [
                'post_id'     => ['required' => true, 'type' => 'integer'],
                'hash'        => ['required' => true, 'type' => 'string'],
                'wijzigingen' => ['required' => true, 'type' => 'array', 'maxItems' => 500],
            ],
        ]);

        // Vergrendeling terwijl de pagina open staat (zoals de blokeditor): verversen elke minuut,
        // vrijgeven bij weggaan (actie=vrij, via navigator.sendBeacon met ?_wpnonce=).
        register_rest_route('mkbase/v1', '/builder/vergrendel', [
            'methods'             => 'POST',
            'callback'            => 'mkbase_builder_vergrendel',
            'permission_callback' => function (WP_REST_Request $request) {
                return mkbase_builder_mag((int) $request['post_id']);
            },
            'args' => [
                'post_id' => ['required' => true, 'type' => 'integer'],
                'actie'   => ['type' => 'string', 'enum' => ['vast', 'vrij'], 'default' => 'vast'],
            ],
        ]);
    });

    // ── Structuur (fase 2) ───────────────────────────────────
    // POST /builder/structuur { post_id, hash, actie, nr, naam, naar }
    //   verplaats: blok nr (met naam ter controle) naar positie naar
    //   verwijder: blok nr (met naam ter controle)
    //   toevoegen: nieuw blok naam op positie nr (0 = bovenaan, aantal = onderaan)
    //   dupliceer: een kopie van blok nr direct eronder (een vast blok: nog een verwijzing)
    // nr/naar zijn posities in mkbase_builder_lijst(): de blokken zoals de blokeditor ze ziet.
    // De pagina wordt opnieuw opgebouwd zoals de blokeditor hem opslaat (blokken gescheiden door
    // een lege regel). De vorige inhoud blijft een uur bewaard voor "Ongedaan maken".

    add_action('rest_api_init', function () {
        $mag = function (WP_REST_Request $request) {
            return mkbase_builder_mag((int) $request['post_id']);
        };
        register_rest_route('mkbase/v1', '/builder/structuur', [
            'methods'             => 'POST',
            'callback'            => 'mkbase_builder_structuur',
            'permission_callback' => $mag,
            'args' => [
                'post_id' => ['required' => true, 'type' => 'integer'],
                'hash'    => ['required' => true, 'type' => 'string'],
                'actie'   => ['required' => true, 'type' => 'string', 'enum' => ['verplaats', 'verwijder', 'toevoegen', 'dupliceer']],
                'nr'      => ['required' => true, 'type' => 'integer', 'minimum' => 0],
                'naam'    => ['required' => true, 'type' => 'string'],
                'naar'    => ['type' => 'integer', 'minimum' => 0],
                'ref'     => ['type' => 'integer', 'minimum' => 0],
            ],
        ]);
        register_rest_route('mkbase/v1', '/builder/opnieuw', [
            'methods'             => 'POST',
            'callback'            => 'mkbase_builder_opnieuw',
            'permission_callback' => $mag,
            'args' => [
                'post_id' => ['required' => true, 'type' => 'integer'],
                'hash'    => ['required' => true, 'type' => 'string'],
            ],
        ]);
        register_rest_route('mkbase/v1', '/builder/ongedaan', [
            'methods'             => 'POST',
            'callback'            => 'mkbase_builder_ongedaan',
            'permission_callback' => $mag,
            'args' => [
                'post_id' => ['required' => true, 'type' => 'integer'],
                'hash'    => ['required' => true, 'type' => 'string'],
            ],
        ]);
    });

    function mkbase_builder_vorige_sleutel($post_id) {
        return 'mkbase_builder_vorige_' . (int) $post_id . '_' . get_current_user_id();
    }

    // Ongedaan maken: per gebruiker en pagina de inhoud van vóór de laatste opgeslagen wijzigingen
    // (opslaan, instellingenvenster, structuur), maximaal MKBASE_BUILDER_STAPPEN, een uur lang.
    // Elke stap onthoudt ook de hash van ná de wijziging: alleen zolang de pagina daarna niet
    // ergens anders is aangepast, kan hij terug.
    if (!defined('MKBASE_BUILDER_STAPPEN')) define('MKBASE_BUILDER_STAPPEN', 10);

    function mkbase_builder_stappen($post_id) {
        $stappen = get_transient(mkbase_builder_vorige_sleutel($post_id));
        return is_array($stappen) && array_is_list($stappen) ? $stappen : [];
    }

    // Opnieuw (Ctrl+Y): wat ongedaan is gemaakt, met de hash van ná het ongedaan maken. Een nieuwe
    // wijziging maakt deze lijst leeg.
    function mkbase_builder_opnieuw_sleutel($post_id) {
        return 'mkbase_builder_opnieuw_' . (int) $post_id . '_' . get_current_user_id();
    }

    function mkbase_builder_opnieuw_stappen($post_id) {
        $stappen = get_transient(mkbase_builder_opnieuw_sleutel($post_id));
        return is_array($stappen) && array_is_list($stappen) ? $stappen : [];
    }

    function mkbase_builder_aantal_opnieuw($post_id) {
        $stappen = mkbase_builder_opnieuw_stappen($post_id);
        if (!$stappen) return 0;
        $laatste = end($stappen);
        return hash_equals(mkbase_builder_hash($post_id), (string) ($laatste['hash'] ?? '')) ? count($stappen) : 0;
    }

    // Na een opgeslagen wijziging: de inhoud van ervoor onthouden. Geeft het aantal stappen terug.
    function mkbase_builder_onthoud_vorige($post_id, $content_voor) {
        delete_transient(mkbase_builder_opnieuw_sleutel($post_id));
        $stappen   = mkbase_builder_stappen($post_id);
        $stappen[] = ['content' => $content_voor, 'hash' => mkbase_builder_hash($post_id)];
        $stappen   = array_slice($stappen, -MKBASE_BUILDER_STAPPEN);
        set_transient(mkbase_builder_vorige_sleutel($post_id), $stappen, HOUR_IN_SECONDS);
        return count($stappen);
    }

    // Hoeveel stappen nu nog terug kunnen (0 als de pagina intussen anders is gewijzigd)
    function mkbase_builder_aantal_ongedaan($post_id) {
        $stappen = mkbase_builder_stappen($post_id);
        if (!$stappen) return 0;
        $laatste = end($stappen);
        return hash_equals(mkbase_builder_hash($post_id), (string) ($laatste['hash'] ?? '')) ? count($stappen) : 0;
    }

    function mkbase_builder_structuur(WP_REST_Request $request) {
        $post_id = (int) $request['post_id'];

        $blokkade = mkbase_builder_blokkade($post_id);
        if ($blokkade !== '') {
            return new WP_Error('mk_builder_geblokkeerd', $blokkade, ['status' => 423]);
        }
        if (!mkbase_builder_structuur_aan()) {
            return new WP_Error('mk_builder_volgorde_vast', __('De volgorde van de blokken ligt vast op deze website (Geavanceerd → Volgorde vergrendeld).', 'mk'), ['status' => 403]);
        }
        if (!hash_equals(mkbase_builder_hash($post_id), (string) $request['hash'])) {
            return new WP_Error('mk_builder_gewijzigd', __('Deze pagina is intussen ergens anders aangepast. Laad de pagina opnieuw en probeer het nog eens.', 'mk'), ['status' => 409]);
        }

        $content  = (string) get_post_field('post_content', $post_id, 'raw');
        $lijst    = mkbase_builder_lijst($content);
        $aantal   = count($lijst);
        $nr       = (int) $request['nr'];
        $naam     = (string) $request['naam'];
        $ongeldig = new WP_Error('mk_builder_ongeldig', __('Dit blok hoort niet (meer) op deze plek. Laad de pagina opnieuw.', 'mk'), ['status' => 400]);
        $slot     = function ($blok, $soort) {
            return !empty($blok['attrs']['lock'][$soort]);
        };

        switch ($request['actie']) {
            case 'verplaats':
                $naar = isset($request['naar']) ? (int) $request['naar'] : -1;
                if ($nr >= $aantal || $naar < 0 || $naar >= $aantal || $naar === $nr || ($lijst[$nr]['blockName'] ?? null) !== $naam) return $ongeldig;
                if ($slot($lijst[$nr], 'move')) {
                    return new WP_Error('mk_builder_slot', __('Dit blok zit vast en kan niet verplaatst worden.', 'mk'), ['status' => 403]);
                }
                $blok = array_splice($lijst, $nr, 1)[0];
                array_splice($lijst, $naar, 0, [$blok]);
                $nieuw_nr = $naar;
                break;

            case 'verwijder':
                if ($nr >= $aantal || ($lijst[$nr]['blockName'] ?? null) !== $naam) return $ongeldig;
                if ($slot($lijst[$nr], 'remove')) {
                    return new WP_Error('mk_builder_slot', __('Dit blok zit vast en kan niet verwijderd worden.', 'mk'), ['status' => 403]);
                }
                array_splice($lijst, $nr, 1);
                $nieuw_nr = $lijst ? min($nr, count($lijst) - 1) : null;
                break;

            case 'dupliceer':
                if ($nr >= $aantal || ($lijst[$nr]['blockName'] ?? null) !== $naam || empty($lijst[$nr]['blockName'])) return $ongeldig;
                // Zelfde inhoud; geen dubbel HTML-anker, ACF-id of slot (de kopie mag weg en mag verplaatst)
                $kopie = $lijst[$nr];
                unset($kopie['attrs']['anchor'], $kopie['attrs']['id'], $kopie['attrs']['lock']);
                array_splice($lijst, $nr + 1, 0, [$kopie]);
                $nieuw_nr = $nr + 1;
                break;

            default: // toevoegen
                // Een vast blok (gesynchroniseerd patroon): de verwijzing, niet de inhoud
                if ($naam === 'core/block') {
                    $vast = get_post((int) $request['ref']);
                    if ($nr > $aantal || !function_exists('mkbase_builder_vast_gesynchroniseerd') || !mkbase_builder_vast_gesynchroniseerd($vast) || $vast->post_status !== 'publish') return $ongeldig;
                    array_splice($lijst, $nr, 0, [['blockName' => 'core/block', 'attrs' => ['ref' => $vast->ID], 'innerBlocks' => [], 'innerHTML' => '', 'innerContent' => []]]);
                    $nieuw_nr = $nr;
                    break;
                }
                if ($nr > $aantal || !in_array($naam, wp_list_pluck(mkbase_builder_invoegbare_blokken($post_id), 'naam'), true)) return $ongeldig;
                // Met de voorbeeldinhoud uit block.json ("example"), zodat het blok meteen iets toont
                $type = WP_Block_Type_Registry::get_instance()->get_registered($naam);
                $data = $type->example['attributes']['data'] ?? [];
                $attrs = ['name' => $naam, 'data' => is_array($data) ? $data : [], 'mode' => 'preview'];
                array_splice($lijst, $nr, 0, [['blockName' => $naam, 'attrs' => $attrs, 'innerBlocks' => [], 'innerHTML' => '', 'innerContent' => []]]);
                $nieuw_nr = $nr;
        }

        $nieuw = implode("\n\n", array_map(function ($b) {
            if (empty($b['blockName'])) {
                $b['innerHTML']    = trim($b['innerHTML']);
                $b['innerContent'] = [$b['innerHTML']];
            }
            return serialize_block($b);
        }, $lijst));

        $result = wp_update_post(['ID' => $post_id, 'post_content' => wp_slash($nieuw)], true);
        if (is_wp_error($result)) {
            return new WP_Error('mk_builder_opslaan', $result->get_error_message(), ['status' => 500]);
        }

        $hash     = mkbase_builder_hash($post_id);
        $ongedaan = mkbase_builder_onthoud_vorige($post_id, $content);

        // Nieuwe plek van elk blok in parse_blocks(), per volgnummer: zo kan de pagina na
        // verplaatsen of verwijderen bijgewerkt worden zonder opnieuw te laden.
        $indices = [];
        foreach (parse_blocks((string) get_post_field('post_content', $post_id, 'raw')) as $i => $b) {
            if (!empty($b['blockName']) || trim((string) $b['innerHTML']) !== '') $indices[] = $i;
        }
        return ['hash' => $hash, 'nr' => $nieuw_nr, 'indices' => $indices, 'ongedaan' => $ongedaan];
    }

    // Laatste opgeslagen wijziging terugdraaien, zolang de pagina daarna niet anders is gewijzigd
    function mkbase_builder_ongedaan(WP_REST_Request $request) {
        $post_id = (int) $request['post_id'];

        $blokkade = mkbase_builder_blokkade($post_id);
        if ($blokkade !== '') {
            return new WP_Error('mk_builder_geblokkeerd', $blokkade, ['status' => 423]);
        }

        $stappen = mkbase_builder_stappen($post_id);
        $vorige  = $stappen ? array_pop($stappen) : null;
        $hash    = mkbase_builder_hash($post_id);
        if (!is_array($vorige) || !hash_equals($hash, (string) $request['hash']) || !hash_equals($hash, (string) ($vorige['hash'] ?? ''))) {
            return new WP_Error('mk_builder_niet_ongedaan', __('Dit kan niet meer ongedaan worden gemaakt: de pagina is intussen gewijzigd. Een oudere versie zet je terug via Revisies in de editor.', 'mk'), ['status' => 409]);
        }

        $huidig = (string) get_post_field('post_content', $post_id, 'raw');
        $result = wp_update_post(['ID' => $post_id, 'post_content' => wp_slash($vorige['content'])], true);
        if (is_wp_error($result)) {
            return new WP_Error('mk_builder_opslaan', $result->get_error_message(), ['status' => 500]);
        }
        if ($stappen) set_transient(mkbase_builder_vorige_sleutel($post_id), $stappen, HOUR_IN_SECONDS);
        else delete_transient(mkbase_builder_vorige_sleutel($post_id));
        // Voor Opnieuw: de inhoud van vóór het ongedaan maken
        $opnieuw   = mkbase_builder_opnieuw_stappen($post_id);
        $opnieuw[] = ['content' => $huidig, 'hash' => mkbase_builder_hash($post_id)];
        set_transient(mkbase_builder_opnieuw_sleutel($post_id), array_slice($opnieuw, -MKBASE_BUILDER_STAPPEN), HOUR_IN_SECONDS);
        return ['hash' => mkbase_builder_hash($post_id), 'ongedaan' => mkbase_builder_aantal_ongedaan($post_id), 'opnieuw' => mkbase_builder_aantal_opnieuw($post_id)];
    }

    // Opnieuw: de laatst ongedaan gemaakte wijziging terugzetten, zolang de pagina daarna niet
    // anders is gewijzigd. Wordt zelf weer een stap voor Ongedaan maken.
    function mkbase_builder_opnieuw(WP_REST_Request $request) {
        $post_id = (int) $request['post_id'];
        $blokkade = mkbase_builder_blokkade($post_id);
        if ($blokkade !== '') return new WP_Error('mk_builder_geblokkeerd', $blokkade, ['status' => 423]);

        $opnieuw = mkbase_builder_opnieuw_stappen($post_id);
        $stap    = $opnieuw ? array_pop($opnieuw) : null;
        $hash    = mkbase_builder_hash($post_id);
        if (!is_array($stap) || !hash_equals($hash, (string) $request['hash']) || !hash_equals($hash, (string) ($stap['hash'] ?? ''))) {
            return new WP_Error('mk_builder_niet_opnieuw', __('Dit kan niet meer opnieuw worden gedaan: de pagina is intussen gewijzigd.', 'mk'), ['status' => 409]);
        }
        $huidig = (string) get_post_field('post_content', $post_id, 'raw');
        $result = wp_update_post(['ID' => $post_id, 'post_content' => wp_slash($stap['content'])], true);
        if (is_wp_error($result)) return new WP_Error('mk_builder_opslaan', $result->get_error_message(), ['status' => 500]);

        // Weer een stap om ongedaan te maken (zonder de Opnieuw-lijst leeg te maken)
        $stappen   = mkbase_builder_stappen($post_id);
        $stappen[] = ['content' => $huidig, 'hash' => mkbase_builder_hash($post_id)];
        set_transient(mkbase_builder_vorige_sleutel($post_id), array_slice($stappen, -MKBASE_BUILDER_STAPPEN), HOUR_IN_SECONDS);
        if ($opnieuw) set_transient(mkbase_builder_opnieuw_sleutel($post_id), $opnieuw, HOUR_IN_SECONDS);
        else delete_transient(mkbase_builder_opnieuw_sleutel($post_id));
        return ['hash' => mkbase_builder_hash($post_id), 'ongedaan' => mkbase_builder_aantal_ongedaan($post_id), 'opnieuw' => mkbase_builder_aantal_opnieuw($post_id)];
    }

    function mkbase_builder_vergrendel(WP_REST_Request $request) {
        $post_id = (int) $request['post_id'];
        $wie     = mkbase_builder_vergrendeld_door($post_id);

        if ($request['actie'] === 'vrij') {
            if ($wie === '') delete_post_meta($post_id, '_edit_lock');
            return ['vergrendeld' => false];
        }

        if ($wie !== '') {
            /* translators: %s: naam van de gebruiker */
            return new WP_Error('mk_builder_overgenomen', sprintf(__('%s heeft de pagina overgenomen in de editor. Je kunt hier niet meer opslaan; kopieer zo nodig je wijzigingen.', 'mk'), $wie), ['status' => 423]);
        }
        mkbase_builder_zet_vergrendeling($post_id);
        return ['vergrendeld' => true];
    }

    function mkbase_builder_opslaan(WP_REST_Request $request) {
        $post_id = (int) $request['post_id'];

        $blokkade = mkbase_builder_blokkade($post_id);
        if ($blokkade !== '') {
            return new WP_Error('mk_builder_geblokkeerd', $blokkade, ['status' => 423]);
        }

        if (!hash_equals(mkbase_builder_hash($post_id), (string) $request['hash'])) {
            return new WP_Error('mk_builder_gewijzigd', __('Deze pagina is intussen ergens anders aangepast. Je wijzigingen zijn niet opgeslagen. Kopieer ze zo nodig en laad de pagina opnieuw.', 'mk'), ['status' => 409]);
        }

        $content = (string) get_post_field('post_content', $post_id, 'raw');
        $blocks  = parse_blocks($content);

        foreach ((array) $request['wijzigingen'] as $wijziging) {
            $fout = mkbase_builder_wijziging_toepassen($blocks, $wijziging);
            if (is_wp_error($fout)) return $fout;
        }

        $nieuw = serialize_blocks($blocks);
        if ($nieuw === $content) {
            return ['hash' => mkbase_builder_hash($post_id), 'opgeslagen' => false, 'ongedaan' => mkbase_builder_aantal_ongedaan($post_id)];
        }

        $result = wp_update_post(['ID' => $post_id, 'post_content' => wp_slash($nieuw)], true);
        if (is_wp_error($result)) {
            return new WP_Error('mk_builder_opslaan', $result->get_error_message(), ['status' => 500]);
        }

        $ongedaan = mkbase_builder_onthoud_vorige($post_id, $content);
        return ['hash' => mkbase_builder_hash($post_id), 'opgeslagen' => true, 'ongedaan' => $ongedaan];
    }

    // Eén wijziging in $blocks zetten, of een WP_Error als hij niet klopt
    function mkbase_builder_wijziging_toepassen(&$blocks, $wijziging) {
        $ongeldig = new WP_Error('mk_builder_ongeldig', __('Een wijziging hoort niet bij deze pagina. Laad de pagina opnieuw.', 'mk'), ['status' => 400]);

        if (!is_array($wijziging)) return $ongeldig;
        $index  = isset($wijziging['blok']) ? (int) $wijziging['blok'] : -1;
        $veld   = (string) ($wijziging['veld'] ?? '');
        $soort  = (string) ($wijziging['soort'] ?? '');
        $waarde = $wijziging['waarde'] ?? null;

        if (is_int($waarde)) $waarde = (string) $waarde;
        if (empty($blocks[$index]['blockName']) || !preg_match('/^[a-z0-9][a-z0-9_]*$/i', $veld)) return $ongeldig;
        if (!is_string($waarde) && !($soort === 'instelling' && is_array($waarde))) return $ongeldig;

        // Snelle keuze op het blok (live.php): een bovenste veld van een eenvoudig type, ook als het
        // nog nooit een waarde had, of de berichtenkeuze (een lijst). Het veld komt uit de velden van
        // het blok zelf.
        if ($soort === 'instelling') {
            if (!function_exists('mkbase_builder_instelbare_velden') || !mkbase_builder_heeft_velden($blocks[$index]['blockName'])) return $ongeldig;
            $snel = mkbase_builder_instelbare_velden(mkbase_builder_acf_blok($blocks[$index], 0));
            if (!isset($snel[$veld])) return $ongeldig;
            $schoon = mkbase_builder_instelling_schoon($snel[$veld], $waarde);
            if (is_wp_error($schoon)) return $schoon;
            if (!isset($blocks[$index]['attrs']['data']) || !is_array($blocks[$index]['attrs']['data'])) $blocks[$index]['attrs']['data'] = [];
            // Link: adres en tabblad bij de bestaande tekst
            if ($snel[$veld]['type'] === 'link') {
                $oud = $blocks[$index]['attrs']['data'][$veld] ?? null;
                $schoon = array_merge(is_array($oud) ? $oud : ['title' => ''], $schoon);
            }
            $blocks[$index]['attrs']['data'][$veld] = $schoon;
            $blocks[$index]['attrs']['data']['_' . $veld] = $snel[$veld]['key'];
            return true;
        }

        // ACF bewaart bij elke waarde ook de veldsleutel: "_naam" => "field_...". Zonder die
        // sleutel is het geen (ingevuld) ACF-veld van dit blok.
        $data = $blocks[$index]['attrs']['data'] ?? null;
        if (!is_array($data) || !array_key_exists($veld, $data) || empty($data['_' . $veld]) || !function_exists('acf_get_field')) {
            return $ongeldig;
        }

        $field   = acf_get_field($data['_' . $veld]);
        $soorten = mkbase_builder_soorten();
        if (!$field || empty($field['name']) || substr($veld, -strlen($field['name'])) !== $field['name']
            || !isset($soorten[$soort]) || !in_array($field['type'], $soorten[$soort], true)) {
            return $ongeldig;
        }

        switch ($soort) {
            case 'html':
                $schoon = trim(wp_kses_post($waarde));
                break;

            case 'link':
                if (!is_array($data[$veld])) return $ongeldig;
                $link          = $data[$veld];
                $link['title'] = mkbase_builder_platte_tekst($waarde, false);
                $schoon        = $link;
                break;

            case 'afbeelding':
                $id = (int) $waarde;
                if ($id <= 0 || (string) $id !== trim($waarde) || !wp_attachment_is_image($id)) {
                    return new WP_Error('mk_builder_afbeelding', __('Deze afbeelding kan niet gebruikt worden. Kies een afbeelding uit de mediabibliotheek.', 'mk'), ['status' => 400]);
                }
                $schoon = $id;
                break;

            default: // tekst en regels
                $schoon = mkbase_builder_platte_tekst($waarde, $soort === 'regels');
                if (!empty($field['maxlength'])) {
                    $schoon = mb_substr($schoon, 0, (int) $field['maxlength']);
                }
        }

        $blocks[$index]['attrs']['data'][$veld] = $schoon;
        return true;
    }

    // Tekst zonder HTML. Bewust niet sanitize_text_field(): die haalt ook "%af" e.d. weg.
    function mkbase_builder_platte_tekst($waarde, $regels) {
        $tekst = wp_strip_all_tags($waarde);
        $tekst = str_replace(["\r\n", "\r"], "\n", $tekst);
        $tekst = $regels ? preg_replace('/[ \t]+/u', ' ', $tekst) : preg_replace('/\s+/u', ' ', $tekst);
        return trim($tekst);
    }
?>
