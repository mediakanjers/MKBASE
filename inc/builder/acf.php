<?php
    // =============================================================================
    // Live bewerken — aansluiting op ACF en WordPress (sinds 1.8.0)
    // =============================================================================
    // De builder gebruikt een paar interne functies van ACF Pro (blokvelden klaarzetten,
    // formulierwaarden omzetten naar blokdata). Die zijn niet officieel en kunnen in een nieuwe
    // ACF-versie veranderen. Daarom staan ze hier op één plek: verandert ACF iets, dan pas je
    // alleen dit bestand aan.
    //
    // Daarnaast de controle vooraf: ontbreekt er iets wat de builder nodig heeft (ACF Pro, een
    // functie, een te oude versie), dan blijft Live bewerken uit. De website werkt dan gewoon;
    // de reden staat bij Mediakanjers → Diagnose.

    // Versies waarmee de builder getest is (bijwerken na een testronde: tests/builder/README.md)
    if (!defined('MKBASE_BUILDER_GETEST')) {
        define('MKBASE_BUILDER_GETEST', ['WordPress' => '7.1.5', 'ACF Pro' => '6.8.12', 'PHP' => '8.3']);
    }
    // Minimaal nodig (oudere versies missen functies die de builder gebruikt)
    if (!defined('MKBASE_BUILDER_MINIMAAL')) {
        define('MKBASE_BUILDER_MINIMAAL', ['WordPress' => '6.5', 'ACF Pro' => '6.3', 'PHP' => '8.1']);
    }

    // Huidige versies, met dezelfde namen als hierboven
    function mkbase_builder_versies() {
        global $wp_version;
        return [
            'WordPress' => (string) $wp_version,
            'ACF Pro'   => defined('ACF_VERSION') ? (string) ACF_VERSION : '',
            'PHP'       => PHP_VERSION,
        ];
    }

    // Wat ontbreekt er? Lege lijst = alles in orde.
    function mkbase_builder_problemen() {
        static $problemen = null;
        if ($problemen !== null) return $problemen;
        $problemen = [];

        if (!class_exists('ACF') || !defined('ACF_PRO')) {
            $problemen[] = __('ACF Pro is niet actief.', 'mk');
            return $problemen;
        }
        $versies = mkbase_builder_versies();
        foreach (MKBASE_BUILDER_MINIMAAL as $naam => $minimaal) {
            if ($versies[$naam] === '' || version_compare($versies[$naam], $minimaal, '<')) {
                /* translators: 1: WordPress/ACF Pro/PHP, 2: versie nu, 3: minimale versie */
                $problemen[] = sprintf(__('%1$s %2$s is te oud (minimaal %3$s).', 'mk'), $naam, $versies[$naam] ?: '?', $minimaal);
            }
        }
        if (!class_exists('WP_HTML_Tag_Processor')) {
            $problemen[] = __('WP_HTML_Tag_Processor ontbreekt (WordPress).', 'mk');
        }
        foreach (mkbase_builder_acf_functies() as $functie) {
            if (!function_exists($functie)) {
                /* translators: %s: naam van een ACF-functie */
                $problemen[] = sprintf(__('ACF-functie %s ontbreekt.', 'mk'), $functie . '()');
            }
        }
        return $problemen;
    }

    // Alle ACF-functies die de builder aanroept (hier en in de andere builder-bestanden)
    function mkbase_builder_acf_functies() {
        return [
            // Intern (alleen via de adapters hieronder)
            'acf_has_block_type', 'acf_prepare_block', 'acf_get_block_fields', 'acf_setup_meta', 'acf_reset_meta', 'acf_prefix_fields',
            // Openbaar
            'acf_get_field', 'acf_get_fields', 'acf_get_field_groups', 'acf_get_valid_field', 'acf_get_value', 'acf_prepare_field',
            'acf_render_fields', 'acf_validate_values', 'acf_reset_validation_errors', 'acf_get_validation_errors', 'acf_save_post',
            'acf_enqueue_scripts', 'acf_enqueue_uploader',
        ];
    }

    // Draait de site op een nieuwere versie dan getest? Geeft [naam => [nu, getest]].
    function mkbase_builder_nieuwer_dan_getest() {
        $uit = [];
        foreach (MKBASE_BUILDER_GETEST as $naam => $getest) {
            $nu = mkbase_builder_versies()[$naam] ?? '';
            // Alleen hoofd- en subversie: een patch-update (6.8.12 → 6.8.13) is geen risico
            $kort = function ($v) { return implode('.', array_slice(explode('.', $v), 0, 2)); };
            if ($nu !== '' && version_compare($kort($nu), $kort($getest), '>')) $uit[$naam] = [$nu, $getest];
        }
        return $uit;
    }

    // ── Adapters voor de interne ACF-functies ────────────────────────────────────

    // Is dit een ACF-blok?
    function mkbase_acf_heeft_blok($naam) {
        return function_exists('acf_has_block_type') && acf_has_block_type($naam);
    }

    // Blok klaarzetten (attributen + data, zoals ACF het intern gebruikt)
    function mkbase_acf_blok_klaar($attrs) {
        return acf_prepare_block($attrs);
    }

    // Velden van een blok
    function mkbase_acf_blok_velden($block) {
        $velden = acf_get_block_fields($block);
        return is_array($velden) ? $velden : [];
    }

    // Waarden van het blok klaarzetten om het formulier te tonen
    function mkbase_acf_formulier_waarden($block) {
        acf_setup_meta($block['data'], $block['id'], true);
    }

    // Veldnamen in het formulier een eigen voorvoegsel geven (meer formulieren op één pagina)
    function mkbase_acf_voorvoegsel(&$velden, $voorvoegsel) {
        acf_prefix_fields($velden, $voorvoegsel);
    }

    // Formulierwaarden (veldsleutels) omzetten naar blokdata (naam + _naam), via ACF zelf.
    // Geeft een array, of null als het niet lukt.
    function mkbase_acf_omzetten($waarden, $id) {
        $data = acf_setup_meta($waarden, $id);
        acf_reset_meta($id);
        return is_array($data) ? $data : null;
    }
?>
