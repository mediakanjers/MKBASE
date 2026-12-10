<?php
    // =============================================================================
    // Live bewerken — velden koppelen (sinds 1.8.0)
    // =============================================================================
    // mkbase_edit() in de render.php van een blok koppelt een HTML-element aan een ACF-veld:
    // zet  echo mkbase_edit('titel')  in de openingstag van het element met de waarde
    // (voorbeeld: Documentatie → Developer → Blokken bouwen → Live bewerken).
    //
    // Bezoekers (en de blokeditor) krijgen een lege string. In de bewerkmodus komen er
    // data-attributen op met de veldnaam, de soort en het blok: de index van dat blok in
    // parse_blocks(post_content). opslaan.php vindt het blok met dezelfde parser terug.
    //
    // De index wordt bijgehouden tijdens do_blocks() van de hoofdinhoud: elke render_block()
    // zonder ouderblok is één blok uit post_content. Rendert een blok zelf weer inhoud (bijv.
    // een samenvatting in het Berichtenoverzicht), dan telt dat niet mee en krijgen velden
    // daarin geen koppeling.

    function &mkbase_builder_render_staat() {
        static $staat = [
            'actief' => false, // bezig met de hoofdinhoud van de pagina
            'index'  => -1,    // index van het laatst begonnen blok in parse_blocks()
            'nr'     => -1,    // volgnummer van dat blok in de blokeditor (getBlocks())
            'huidig' => null,  // index van het blok dat nu rendert
            'genest' => 0,     // > 0: er rendert inhoud binnen een blok
            // Vast blok (core/block, een gesynchroniseerd patroon): velden horen bij dat vaste blok
            'vast'        => null, // id van het vaste blok (wp_block) dat nu rendert
            'vast_i'      => -1,   // plek van het laatst begonnen blok in dat vaste blok
            'vast_huidig' => null, // plek van het blok in het vaste blok dat nu rendert
            'vast_genest' => 0,    // > 0: dieper genest in het vaste blok (geen koppeling)
        ];
        return $staat;
    }

    /**
     * Koppelt een element aan een ACF-veld van het blok, zodat het op de pagina te bewerken is.
     *
     * @param string $veld  Naam van het veld in de blokdata. In een herhalende lijst: met de rij,
     *                      bijv. "kolommen_{$i}_titel_tekst".
     * @param string $soort 'tekst' (tekstveld, één regel), 'regels' (textarea), 'html'
     *                      (WYSIWYG-veld), 'link' (de knoptekst van een linkveld) of
     *                      'afbeelding' (afbeeldingsveld; op de <img>).
     * @return string       Attributen (met spatie ervoor), of '' buiten de bewerkmodus.
     */
    function mkbase_edit($veld, $soort = 'tekst') {
        $html = '';
        foreach (mkbase_edit_attrs($veld, $soort) as $naam => $waarde) {
            $html .= ' ' . $naam . '="' . esc_attr($waarde) . '"';
        }
        return $html;
    }

    /**
     * Zelfde als mkbase_edit(), als array: voor functies die attributen als array vragen,
     * zoals mkbase_image($afbeelding, 'large', ['class' => '...'] + mkbase_edit_attrs('afbeelding', 'afbeelding')).
     */
    function mkbase_edit_attrs($veld, $soort = 'tekst') {
        $staat = mkbase_builder_render_staat();
        if (!$staat['actief'] || $staat['huidig'] === null || $staat['genest'] > 0) {
            return [];
        }
        if (!isset(mkbase_builder_soorten()[$soort])) {
            $soort = 'tekst';
        }
        // In een vast blok: het veld hoort bij het vaste blok (eigen bericht), op zijn plek daarin
        if ($staat['vast'] !== null) {
            if ($staat['vast_huidig'] === null || $staat['vast_genest'] > 0) return [];
            return [
                'data-mk-veld'  => $veld,
                'data-mk-soort' => $soort,
                'data-mk-blok'  => (string) $staat['vast_huidig'],
                'data-mk-post'  => (string) $staat['vast'],
            ];
        }
        return [
            'data-mk-veld'  => $veld,
            'data-mk-soort' => $soort,
            'data-mk-blok'  => (string) $staat['huidig'],
        ];
    }

    /**
     * Markeert één rij van een herhalende lijst (bijv. één kolom van Kolommen). Op de pagina krijgt
     * de rij dan een eigen knop met de eenvoudige instellingen van die rij (kleuren, aan/uit,
     * keuzes), zonder het hele venster te openen.
     *
     *   <div class="kolom"<?php echo mkbase_edit_rij('kolommen', $i); ?>>
     *
     * @param string $lijst Naam van het herhalende veld (repeater).
     * @param int    $nr    Rijnummer, vanaf 0.
     */
    function mkbase_edit_rij($lijst, $nr) {
        if (!mkbase_builder_koppelen_actief()) return '';
        return ' data-mk-rij="' . esc_attr($lijst) . '" data-mk-rij-nr="' . (int) $nr . '"';
    }

    /**
     * Koppelt het kopniveau (H1–H6) van een titel aan een keuzeveld, zodat je het op de pagina
     * kiest. Zet het op hetzelfde element als mkbase_edit() voor de titeltekst.
     *
     *   <h2<?php echo mkbase_edit("kolommen_{$i}_titel_tekst") . mkbase_edit_niveau("kolommen_{$i}_titel_niveau"); ?>>
     */
    function mkbase_edit_niveau($veld) {
        if (!mkbase_builder_koppelen_actief()) return '';
        return ' data-mk-niveau="' . esc_attr($veld) . '"';
    }

    /**
     * Markeert één onderdeel van een rij (bijv. de titel of de knop in een kolom), zodat het op de
     * pagina een eigen + en prullenbak krijgt. $soort is de waarde in het keuzeveld van de rij
     * (bijv. "titel", "knop"). Als array met mkbase_edit_item_attrs() voor mkbase_image().
     */
    function mkbase_edit_item($soort) {
        return mkbase_builder_koppelen_actief() ? ' data-mk-item="' . esc_attr($soort) . '"' : '';
    }

    function mkbase_edit_item_attrs($soort) {
        return mkbase_builder_koppelen_actief() ? ['data-mk-item' => $soort] : [];
    }

    function mkbase_builder_koppelen_actief() {
        $staat = mkbase_builder_render_staat();
        if (!$staat['actief'] || $staat['huidig'] === null || $staat['genest'] !== 0) return false;
        // In een vast blok: alleen het blok direct daarin (de builder bewerkt het in het vaste blok zelf)
        if ($staat['vast'] === null) return true;
        return $staat['vast_huidig'] !== null && $staat['vast_genest'] === 0
            && mkbase_builder_vast_enkel($staat['vast']) && current_user_can('edit_post', $staat['vast']);
    }

    // Een vast blok met precies één blok erin (zo maakt "Vast blok maken" het): dat blok is op de
    // pagina helemaal te bewerken, opgeslagen in het vaste blok. Geeft het blok en zijn plek, of null.
    function mkbase_builder_vast_enkel($ref) {
        static $cache = [];
        $ref = (int) $ref;
        if (array_key_exists($ref, $cache)) return $cache[$ref];
        $gevonden = null;
        $aantal = 0;
        foreach (parse_blocks((string) get_post_field('post_content', $ref, 'raw')) as $index => $blok) {
            if (empty($blok['blockName']) && trim((string) $blok['innerHTML']) === '') continue;
            $aantal++;
            if (!empty($blok['blockName'])) $gevonden = ['index' => $index, 'blok' => $blok];
        }
        return $cache[$ref] = ($aantal === 1 && $gevonden) ? $gevonden : null;
    }

    // Welke ACF-veldtypes bij welke soort uit mkbase_edit() horen
    function mkbase_builder_soorten() {
        return [
            'tekst'      => ['text', 'textarea'],
            'regels'     => ['textarea'],
            'html'       => ['wysiwyg'],
            'link'       => ['link'],
            'afbeelding' => ['image'],
        ];
    }

    // Het eerste element van een blok krijgt in de bewerkmodus zijn plek en naam mee, zodat je
    // het kunt selecteren en in de blokeditor openen (ook blokken zonder mkbase_edit()).
    function mkbase_builder_markeer_blok($html, $parsed_block, $nr) {
        if (!class_exists('WP_HTML_Tag_Processor')) return $html;

        $type  = WP_Block_Type_Registry::get_instance()->get_registered($parsed_block['blockName']);
        $titel = $type && !empty($type->title) ? $type->title : $parsed_block['blockName'];

        // Slot uit de blokeditor (Lock): niet verplaatsen en/of niet verwijderen
        $lock = $parsed_block['attrs']['lock'] ?? [];
        $vast = array_keys(array_filter(is_array($lock) ? $lock : [], function ($v) { return $v === true; }));

        // Blok zonder HTML (nog leeg, of niets te tonen op deze pagina): in de bewerkmodus een
        // plaatshouder, zodat je het blok ziet en kunt verplaatsen, verwijderen of invullen.
        // Alleen bij écht geen uitvoer: een lege <div> (spacer, achtergrond via CSS) blijft staan.
        // In het voorbeeld op tablet/mobiel: onzichtbaar, alleen de markering (voor niet-opgeslagen wijzigingen)
        if (trim($html) === '' && function_exists('mkbase_builder_mobiel_voorbeeld') && mkbase_builder_mobiel_voorbeeld()) {
            $html = '<div class="mk-builder-leeg" hidden></div>';
        } elseif (trim($html) === '') {
            $html = '<div class="mk-builder-leeg">' . esc_html(sprintf(
                /* translators: %s: naam van het blok */
                __('%s — niets te zien op de pagina. Open het blok in de editor om het in te vullen.', 'mk'),
                $titel
            )) . '</div>';
        }

        $binnen = '';
        $p = new WP_HTML_Tag_Processor($html);
        while ($p->next_tag()) {
            if (in_array($p->get_tag(), ['SCRIPT', 'STYLE', 'LINK', 'META', 'NOSCRIPT', 'TEMPLATE'], true)) continue;
            $p->set_attribute('data-mk-blok-index', (string) $parsed_block['mkbase_builder_index']);
            $p->set_attribute('data-mk-blok-nr', (string) $nr);
            $p->set_attribute('data-mk-blok-naam', $parsed_block['blockName']);
            $p->set_attribute('data-mk-blok-titel', $titel);
            if ($vast) $p->set_attribute('data-mk-blok-vast', implode(' ', $vast));
            // Vast blok: welk, op hoeveel pagina's, en de controlecode van zijn eigen inhoud
            if ($parsed_block['blockName'] === 'core/block' && !empty($parsed_block['attrs']['ref']) && function_exists('mkbase_builder_vast_info')) {
                $info = mkbase_builder_vast_info((int) $parsed_block['attrs']['ref']);
                if ($info) {
                    $p->set_attribute('data-mk-vast', (string) $info['id']);
                    $p->set_attribute('data-mk-vast-aantal', (string) $info['aantal']);
                    $p->set_attribute('data-mk-vast-hash', $info['hash']);
                    $p->set_attribute('data-mk-vast-mag', $info['mag'] ? '1' : '0');
                    $p->set_attribute('data-mk-blok-titel', sprintf(__('Vast blok: %s', 'mk'), $info['titel']));
                    // Eén blok erin: dat is op de pagina te bewerken (velden, kolommen, berichten)
                    $enkel = mkbase_builder_vast_enkel($info['id']);
                    if ($enkel && $info['mag']) {
                        $binnen = $enkel['blok']['blockName'];
                        $p->set_attribute('data-mk-vast-binnen', $binnen);
                        $p->set_attribute('data-mk-vast-binnen-index', (string) $enkel['index']);
                    }
                }
            }
            // ACF-blok: de velden zijn in een venster op de pagina te bewerken (formulier.php);
            // bij een vast blok het blok erin
            $velden_naam = $parsed_block['blockName'] === 'core/block' ? $binnen : $parsed_block['blockName'];
            if ($velden_naam !== '' && function_exists('mkbase_builder_heeft_velden') && mkbase_builder_heeft_velden($velden_naam)) {
                $p->set_attribute('data-mk-blok-velden', '1');
                // Met een berichtenkeuze (bijv. het Berichtenoverzicht): knop Berichten op het blok
                $berichten = function_exists('mkbase_builder_berichten_veld') ? mkbase_builder_berichten_veld(['name' => $velden_naam]) : null;
                if ($berichten) $p->set_attribute('data-mk-blok-berichten', $berichten['name']);
            }
            $html = $p->get_updated_html();
            break;
        }

        // Begin en einde van het blok als commentaar: een blok kan uit meer elementen bestaan
        // (bijv. <style> + <div>). Bij verplaatsen of verwijderen op de pagina gaat alles daartussen
        // mee, zonder een extra element om het blok dat de opmaak zou kunnen veranderen.
        return '<!--mk-blok-->' . $html . '<!--/mk-blok-->';
    }

    // Alleen in de bewerkmodus (zie builder.php): voor bezoekers draait hier niets.
    function mkbase_builder_render_hooks() {
        // Begin van de hoofdinhoud: vóór do_blocks() (prioriteit 9)
        add_filter('the_content', function ($content) {
            $staat = &mkbase_builder_render_staat();
            if ($staat['huidig'] !== null) return $content; // the_content binnen een blok
            if (!in_the_loop() || !is_main_query() || get_the_ID() !== get_queried_object_id()) return $content;

            $staat['actief'] = true;
            $staat['index']  = -1;
            $staat['nr']     = -1;
            return $content;
        }, 8);

        // Einde: na do_blocks(). Niet op prioriteit 9: wp_trim_excerpt() haalt do_blocks() weg en
        // zet hem terug, waarna hij binnen prioriteit 9 achteraan staat.
        add_filter('the_content', function ($content) {
            $staat = &mkbase_builder_render_staat();
            if ($staat['huidig'] === null) $staat['actief'] = false;
            return $content;
        }, 10);

        add_filter('render_block_data', function ($parsed_block, $source_block, $parent_block = null) {
            $staat = &mkbase_builder_render_staat();
            // Binnen een vast blok: de blokken direct in het vaste blok krijgen hun plek daarin
            if ($staat['actief'] && $parent_block !== null && $staat['vast'] !== null) {
                if ($parent_block->name === 'core/block') {
                    $staat['vast_i']++;
                    if (!empty($parsed_block['blockName'])) {
                        $parsed_block['mkbase_vast_i'] = $staat['vast_i'];
                        $staat['vast_huidig'] = $staat['vast_i'];
                    }
                } else {
                    $parsed_block['mkbase_vast_genest'] = true;
                    $staat['vast_genest']++;
                }
                return $parsed_block;
            }
            if (!$staat['actief'] || $parent_block !== null) return $parsed_block;

            if ($staat['huidig'] !== null) {
                // do_blocks() binnen een blok: hoort niet bij post_content van deze pagina
                $parsed_block['mkbase_builder_genest'] = true;
                $staat['genest']++;
                return $parsed_block;
            }

            $staat['index']++;
            // De blokeditor laat losse witruimte tussen blokken weg; losse HTML wordt een Klassiek-blok
            if (!empty($parsed_block['blockName']) || trim((string) ($parsed_block['innerHTML'] ?? '')) !== '') {
                $staat['nr']++;
            }
            if (!empty($parsed_block['blockName'])) {
                $staat['huidig'] = $staat['index'];
                $parsed_block['mkbase_builder_index'] = $staat['index'];
                $parsed_block['mkbase_builder_nr']    = $staat['nr'];
                if ($parsed_block['blockName'] === 'core/block' && !empty($parsed_block['attrs']['ref'])) {
                    $staat['vast']   = (int) $parsed_block['attrs']['ref'];
                    $staat['vast_i'] = -1;
                }
            }
            return $parsed_block;
        }, 10, 3);

        add_filter('render_block', function ($html, $parsed_block) {
            $staat = &mkbase_builder_render_staat();
            if (isset($parsed_block['mkbase_vast_i'])) { $staat['vast_huidig'] = null; return $html; }
            if (!empty($parsed_block['mkbase_vast_genest'])) { $staat['vast_genest']--; return $html; }
            if (!empty($parsed_block['mkbase_builder_genest'])) {
                $staat['genest']--;
            } elseif (isset($parsed_block['mkbase_builder_index'])) {
                $staat['huidig'] = null;
                $staat['vast'] = null;
                $staat['vast_huidig'] = null;
                $staat['vast_genest'] = 0;
                $html = mkbase_builder_markeer_blok($html, $parsed_block, $parsed_block['mkbase_builder_nr']);
            }
            return $html;
        }, 10, 2);
    }
?>
