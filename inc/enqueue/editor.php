<?php
    // =============================================================================
    // Enqueue Styles (Block editor — styling voor mk/-blokken)
    // =============================================================================
    // Dezelfde styling en hulp gebruikt Live bewerken voor het venster met alle instellingen van een
    // blok (inc/builder/builder.php): mkbase_enqueue_blokvenster($deps).

    // Huisstijlkleuren (theme.json van het child theme) bovenaan elke kleurkiezer, plus wit en zwart
    function mkbase_editor_palet() {
        $palette = [];
        if (function_exists('wp_get_global_settings')) {
            foreach ((array) wp_get_global_settings(['color', 'palette', 'theme']) as $color) {
                if (!empty($color['color'])) $palette[] = $color['color'];
            }
        }
        return array_values(array_unique(array_merge($palette, ['#FFFFFF', '#000000'])));
    }

    // Welk stuk uit de Documentatie de link "uitleg" in het blokvenster opent
    function mkbase_editor_docs() {
        return [
            'mk/kolommen'     => 'blokken/blok-kolommen',
            'mk/loop'         => 'blokken/blok-loop',
            'mk/image-slider' => 'blokken/blok-slider',
            'mk/breadcrumbs'  => 'blokken/blok-breadcrumbs',
        ];
    }

    // Styling en hulp van het blokvenster (editor-blocks.css/.js). $deps: de scripts die nodig zijn;
    // in de blokeditor ook wp-blocks en wp-data, op de website alleen jQuery en ACF.
    function mkbase_enqueue_blokvenster($deps) {
        $theme_uri = get_template_directory_uri();
        $theme_dir = get_template_directory();

        wp_enqueue_style('mk-inter-font', 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap', [], null);
        wp_enqueue_style('mk-editor-blocks', $theme_uri . '/assets/css/editor-blocks.css', [], mkbase_asset_version($theme_dir . '/assets/css/editor-blocks.css'));
        wp_enqueue_script('mk-editor-blocks', $theme_uri . '/assets/js/editor-blocks.js', $deps, mkbase_asset_version($theme_dir . '/assets/js/editor-blocks.js'), true);
        wp_localize_script('mk-editor-blocks', 'mkEditor', [
            'palette' => mkbase_editor_palet(),
            'docs'    => mkbase_editor_docs(),
        ]);
    }

    function mkbase_enqueue_editor_assets() {
        mkbase_enqueue_blokvenster(['jquery', 'acf-input', 'wp-blocks', 'wp-data']);
    }
    add_action('enqueue_block_editor_assets', 'mkbase_enqueue_editor_assets');

    // Ruimte per kant (veldgroep Ruimte) ook in het voorbeeld in de editor
    add_action('enqueue_block_assets', function () {
        if (is_admin() && function_exists('mkbase_ruimte_css')) mkbase_ruimte_css();
    });
?>
