<?php
    /**
     * id- en class-attribuut voor de buitenste <div> van een blok: het HTML-anker, de
     * "Extra CSS-klasse(n)" uit het tabblad Geavanceerd van de editor en "Volledige breedte"
     * uit de blokwerkbalk (class alignfull), plus de eigen classes van het blok.
     * Gebruik: <div<?php echo mkbase_block_attrs($block, 'mk-team'); ?>>
     *
     * @param array        $block   Het $block dat ACF aan render.php meegeeft.
     * @param array|string $classes Eigen classes van het blok.
     */
    function mkbase_block_attrs($block, $classes = []) {
        $classes = array_merge(
            (array) $classes,
            preg_split('/\s+/', $block['className'] ?? '', -1, PREG_SPLIT_NO_EMPTY)
        );

        if (($block['align'] ?? '') === 'full') {
            $classes[] = 'alignfull';
            wp_enqueue_style('mk-align');
        }

        // Ruimte boven/onder/links/rechts (veldgroep Ruimte, alle blokken)
        if (function_exists('get_field')) {
            $classes = array_merge($classes, mkbase_ruimte_klassen([
                'boven'  => get_field('ruimte_boven'),
                'onder'  => get_field('ruimte_onder'),
                'links'  => get_field('ruimte_links'),
                'rechts' => get_field('ruimte_rechts'),
            ]));
        }

        $html = ' class="' . esc_attr(implode(' ', array_filter($classes))) . '"';
        if (!empty($block['anchor'])) {
            $html = ' id="' . esc_attr($block['anchor']) . '"' . $html;
        }
        return $html;
    }

    /**
     * Classes voor de ruimte per kant: mk-ruimte-{kant}-{waarde}, plus mk-ruimte als er iets is.
     * $waarden: ['boven' => 'klein', ...]; leeg of onbekend = Standaard (geen class).
     * Laadt meteen assets/css/components/mk-ruimte.css.
     */
    function mkbase_ruimte_klassen($waarden) {
        $classes = [];
        foreach (['boven', 'onder', 'links', 'rechts'] as $kant) {
            $w = $waarden[$kant] ?? '';
            if (is_string($w) && in_array($w, ['geen', 'klein', 'normaal', 'groot'], true)) $classes[] = 'mk-ruimte-' . $kant . '-' . $w;
        }
        if (!$classes) return [];
        mkbase_ruimte_css();
        array_unshift($classes, 'mk-ruimte');
        return $classes;
    }

    function mkbase_ruimte_css() {
        wp_enqueue_style('mk-ruimte', get_template_directory_uri() . '/assets/css/components/mk-ruimte.css', [], mkbase_asset_version(get_template_directory() . '/assets/css/components/mk-ruimte.css'));
    }

    // Blokken die mkbase_block_attrs() niet gebruiken (bijv. eigen blokken van een child theme):
    // de ruimte-classes op het buitenste element van de HTML
    add_filter('render_block', function ($html, $block) {
        $data = $block['attrs']['data'] ?? null;
        if (!is_array($data) || $html === '' || !function_exists('acf_get_block_type') || !acf_get_block_type($block['blockName'] ?? '')) return $html;
        $classes = mkbase_ruimte_klassen([
            'boven'  => $data['ruimte_boven'] ?? '',
            'onder'  => $data['ruimte_onder'] ?? '',
            'links'  => $data['ruimte_links'] ?? '',
            'rechts' => $data['ruimte_rechts'] ?? '',
        ]);
        if (!$classes || !class_exists('WP_HTML_Tag_Processor')) return $html;
        $p = new WP_HTML_Tag_Processor($html);
        while ($p->next_tag()) {
            if (in_array($p->get_tag(), ['STYLE', 'SCRIPT', 'LINK', 'META'], true)) continue;
            if ($p->has_class('mk-ruimte')) return $html; // al gedaan door mkbase_block_attrs()
            foreach ($classes as $c) $p->add_class($c);
            return $p->get_updated_html();
        }
        return $html;
    }, 10, 2);

    // Melding voor de redacteur, alleen bedoeld voor de editor-preview ($is_preview)
    function mkbase_block_notice($text) {
        return '<p class="mk-block-notice">' . esc_html($text) . '</p>';
    }
?>
