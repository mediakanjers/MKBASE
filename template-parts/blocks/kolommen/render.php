<?php
    $verhouding           = get_field('verhouding') ?: '50-50';
    $kolommen             = get_field('kolommen') ?: [];
    $verticale_uitlijning = get_field('verticale_uitlijning') ?: 'boven';
    $achtergrond_breed    = get_field('achtergrond_breed');
    $achtergrond_grid     = get_field('achtergrond_grid');
    $tekstkleur           = get_field('tekstkleur');
    $padding              = get_field('padding') ?: 'geen';
    $blok_afgerond        = !empty(get_field('blok_afgerond'));

    $kolom_aantal = count(explode('-', $verhouding));

    // Nog geen kolommen: in de editor een hint tonen, op de site niets
    if (!$kolommen) {
        if ($is_preview) {
            echo mkbase_block_notice(__('Kolommen: kies een verhouding en voeg kolommen toe.', 'mk'));
        }
        return;
    }

    // Volgorde waarin meerdere gekozen types binnen één kolom gerenderd worden.
    $type_volgorde = ['titel', 'tekst', 'afbeelding', 'video', 'knop', 'icoon_tekst', 'cijfer', 'berichten'];

    $outer_classes = ['mk-kolommen-outer'];
    if ($achtergrond_breed) {
        $outer_classes[] = 'mk-kolommen-outer--breed';
    }
    $outer_style = $achtergrond_breed ? ' style="--mk-kolommen-bg-breed: ' . esc_attr($achtergrond_breed) . ';"' : '';

    $inner_style_parts = [];
    if ($achtergrond_grid) $inner_style_parts[] = '--mk-kolommen-bg-grid: ' . esc_attr($achtergrond_grid) . ';';
    if ($tekstkleur)       $inner_style_parts[] = '--mk-kolommen-color: ' . esc_attr($tekstkleur) . ';';
    $inner_style = $inner_style_parts ? ' style="' . implode(' ', $inner_style_parts) . '"' : '';
?>

<?php
    // Aantal kolommen past niet bij de verhouding: extra kolommen worden niet getoond,
    // te weinig laat een lege plek. Alleen in de editor melden.
    if ($is_preview && count($kolommen) !== $kolom_aantal) {
        echo mkbase_block_notice(sprintf(
            /* translators: 1: verhouding, 2: benodigd aantal kolommen, 3: huidig aantal kolommen */
            __('Kolommen: verhouding %1$s vraagt %2$d kolommen, er zijn er %3$d. Pas de verhouding of het aantal kolommen aan.', 'mk'),
            str_replace('-', ' / ', $verhouding), $kolom_aantal, count($kolommen)
        ));
    }
?>
<div<?php echo mkbase_block_attrs($block, $outer_classes); ?> data-padding="<?php echo esc_attr($padding); ?>"<?php echo $outer_style; ?>>
    <div class="mk-kolommen<?php echo $blok_afgerond ? ' mk-kolommen--rounded' : ''; ?>"
        data-verhouding="<?php echo esc_attr($verhouding); ?>"
        data-uitlijning="<?php echo esc_attr($verticale_uitlijning); ?>"
        data-padding="<?php echo esc_attr($padding); ?>"<?php echo $inner_style; ?>>
        <?php foreach ($kolommen as $i => $kolom):
            if ($i >= $kolom_aantal) break;
            $types = !empty($kolom['type']) ? (array) $kolom['type'] : ['tekst'];

            // Eigen volgorde van deze kolom (Live bewerken: slepen); anders de vaste volgorde
            $kolom_volgorde = $type_volgorde;
            $eigen_volgorde = array_values(array_intersect(array_filter(explode(',', (string) ($kolom['volgorde'] ?? ''))), $type_volgorde));
            if ($eigen_volgorde) $kolom_volgorde = array_merge($eigen_volgorde, array_diff($type_volgorde, $eigen_volgorde));

            $kolom_classes = ['mk-kolommen__kolom'];
            foreach ($types as $t) $kolom_classes[] = 'mk-kolommen__kolom--' . sanitize_html_class($t);

            $kolom_achtergrond = $kolom['kolom_achtergrond'] ?? '';
            $kolom_tekstkleur  = $kolom['kolom_tekstkleur'] ?? '';
            $kolom_afgerond    = !empty($kolom['kolom_afgerond']);
            $kolom_padding     = $kolom['kolom_padding'] ?? 'geen';
            $kolom_uitlijning  = $kolom['kolom_uitlijning'] ?? 'boven';

            if ($kolom_achtergrond || $kolom_tekstkleur || $kolom_afgerond) {
                $kolom_classes[] = 'mk-kolommen__kolom--card';
            }
            if ($kolom_afgerond) {
                $kolom_classes[] = 'mk-kolommen__kolom--rounded';
            }
            // Ruimte per kant; Standaard = kolom_padding (data-padding)
            $kolom_classes = array_merge($kolom_classes, mkbase_ruimte_klassen([
                'boven'  => $kolom['kolom_ruimte_boven'] ?? '',
                'onder'  => $kolom['kolom_ruimte_onder'] ?? '',
                'links'  => $kolom['kolom_ruimte_links'] ?? '',
                'rechts' => $kolom['kolom_ruimte_rechts'] ?? '',
            ]));

            $kolom_style_parts = [];
            if ($kolom_achtergrond) $kolom_style_parts[] = '--mk-kolom-bg: ' . esc_attr($kolom_achtergrond) . ';';
            if ($kolom_tekstkleur)  $kolom_style_parts[] = '--mk-kolom-color: ' . esc_attr($kolom_tekstkleur) . ';';
            $kolom_style = $kolom_style_parts ? ' style="' . implode(' ', $kolom_style_parts) . '"' : '';
        ?>
            <div class="<?php echo esc_attr(implode(' ', $kolom_classes)); ?>" data-padding="<?php echo esc_attr($kolom_padding); ?>" data-content-uitlijning="<?php echo esc_attr($kolom_uitlijning); ?>"<?php echo $kolom_style; ?><?php echo function_exists('mkbase_edit_rij') ? mkbase_edit_rij('kolommen', $i) : ''; ?>>
                <?php foreach ($kolom_volgorde as $type):
                    if (!in_array($type, $types, true)) continue;
                ?>

                    <?php if ($type === 'titel' && $kolom['titel_tekst']):
                        $titel_niveau = in_array($kolom['titel_niveau'] ?? '', ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'], true) ? $kolom['titel_niveau'] : 'h2';
                    ?>
                        <<?php echo $titel_niveau; ?> class="mk-kolommen__titel"<?php echo mkbase_edit("kolommen_{$i}_titel_tekst"); ?><?php echo function_exists('mkbase_edit_item') ? mkbase_edit_item('titel') : ''; ?><?php echo function_exists('mkbase_edit_niveau') ? mkbase_edit_niveau("kolommen_{$i}_titel_niveau") : ''; ?>><?php echo esc_html($kolom['titel_tekst']); ?></<?php echo $titel_niveau; ?>>
                    <?php endif; ?>

                    <?php if ($type === 'tekst' && $kolom['tekst']): ?>
                        <div class="mk-kolommen__tekst"<?php echo mkbase_edit("kolommen_{$i}_tekst", 'html'); ?><?php echo function_exists('mkbase_edit_item') ? mkbase_edit_item('tekst') : ''; ?>><?php echo wp_kses_post($kolom['tekst']); ?></div>
                    <?php endif; ?>

                    <?php if ($type === 'afbeelding' && $kolom['afbeelding']): ?>
                        <?php echo mkbase_image($kolom['afbeelding'], ($kolom['afbeeldingsformaat'] ?? '') ?: 'full', ['class' => 'mk-kolommen__afbeelding'] + mkbase_edit_attrs("kolommen_{$i}_afbeelding", 'afbeelding') + (function_exists('mkbase_edit_item_attrs') ? mkbase_edit_item_attrs('afbeelding') : [])); ?>
                    <?php endif; ?>

                    <?php if ($type === 'video' && $kolom['video']): ?>
                        <div class="mk-kolommen__video"<?php echo function_exists('mkbase_edit_item') ? mkbase_edit_item('video') : ''; ?>><?php echo mkbase_video($kolom['video'], $is_preview); ?></div>
                    <?php endif; ?>

                    <?php if ($type === 'knop' && $kolom['knop']):
                        $knop   = $kolom['knop'];
                        $stijl  = $kolom['knop_stijl'] ?: 'primair';
                        $target = $knop['target'] ?: '_self';
                        $rel    = $target === '_blank' ? ' rel="noopener noreferrer"' : '';
                        // In de block-editor mag dit geen echte link zijn — klikken navigeert
                        // anders de editor-iframe zelf weg (zie mk/loop render.php voor de uitleg).
                        $knop_tag = $is_preview ? 'span' : 'a';
                    ?>
                        <<?php echo $knop_tag; ?> class="mk-button mk-button--<?php echo esc_attr($stijl); ?>"<?php echo $is_preview ? '' : ' href="' . esc_url($knop['url']) . '" target="' . esc_attr($target) . '"' . $rel; ?><?php echo mkbase_edit("kolommen_{$i}_knop", 'link'); ?><?php echo function_exists('mkbase_edit_item') ? mkbase_edit_item('knop') : ''; ?>><?php echo esc_html($knop['title']); ?></<?php echo $knop_tag; ?>>
                    <?php endif; ?>

                    <?php if ($type === 'icoon_tekst'): ?>
                        <div class="mk-kolommen__icoon-tekst"<?php echo function_exists('mkbase_edit_item') ? mkbase_edit_item('icoon_tekst') : ''; ?>>
                            <?php if ($kolom['icoon']): ?>
                                <?php echo mkbase_image($kolom['icoon'], 'medium', ['class' => 'mk-kolommen__icoon', 'alt' => ''] + mkbase_edit_attrs("kolommen_{$i}_icoon", 'afbeelding')); ?>
                            <?php endif; ?>
                            <?php if ($kolom['icoon_tekst']): ?>
                                <span<?php echo mkbase_edit("kolommen_{$i}_icoon_tekst"); ?>><?php echo esc_html($kolom['icoon_tekst']); ?></span>
                            <?php endif; ?>
                        </div>
                    <?php endif; ?>

                    <?php if ($type === 'cijfer'): ?>
                        <div class="mk-kolommen__cijfer"<?php echo function_exists('mkbase_edit_item') ? mkbase_edit_item('cijfer') : ''; ?>>
                            <?php if ($kolom['cijfer_waarde']): ?>
                                <span class="mk-kolommen__cijfer-waarde"<?php echo mkbase_edit("kolommen_{$i}_cijfer_waarde"); ?>><?php echo esc_html($kolom['cijfer_waarde']); ?></span>
                            <?php endif; ?>
                            <?php if ($kolom['cijfer_label']): ?>
                                <span class="mk-kolommen__cijfer-label"<?php echo mkbase_edit("kolommen_{$i}_cijfer_label"); ?>><?php echo esc_html($kolom['cijfer_label']); ?></span>
                            <?php endif; ?>
                        </div>
                    <?php endif; ?>

                    <?php if ($type === 'berichten'):
                        // Ruimte rond de berichten zoals tussen kaarten in het Berichtenoverzicht; staat in
                        // de core zodat het ook klopt op sites waarvan het child theme dit nog niet kent
                        static $mk_berichten_stijl = false;
                        if (!$mk_berichten_stijl) {
                            $mk_berichten_stijl = true;
                            echo '<style id="mk-kolommen-berichten">.mk-kolommen__berichten{width:100%}.mk-kolommen__kolom>.mk-kolommen__berichten+*,.mk-kolommen__kolom>*+.mk-kolommen__berichten{margin-top:30px}</style>';
                        }
                        // De nieuwste berichten, met de kaart van het Berichtenoverzicht (zelfde opmaak)
                        $soort  = $kolom['berichten_soort'] ?? 'post';
                        $soort  = post_type_exists($soort) ? $soort : 'post';
                        $aantal = max(1, min(6, (int) ($kolom['berichten_aantal'] ?? 1)));
                        $berichten = get_posts(['post_type' => $soort, 'post_status' => 'publish', 'posts_per_page' => $aantal, 'orderby' => 'date', 'order' => 'DESC', 'no_found_rows' => true]);
                    ?>
                        <div class="mk-kolommen__berichten"<?php echo function_exists('mkbase_edit_item') ? mkbase_edit_item('berichten') : ''; ?>>
                            <?php if ($berichten): ?>
                                <div class="mk-loop__grid" data-grid="1">
                                    <?php foreach ($berichten as $bericht) {
                                        get_template_part('template-parts/content/card', null, ['post' => $bericht, 'image_size' => 'medium_large', 'knop_tekst' => '', 'is_preview' => $is_preview]);
                                    } ?>
                                </div>
                            <?php elseif ($is_preview || (function_exists('mkbase_builder_koppelen_actief') && mkbase_builder_koppelen_actief() && !mkbase_builder_mobiel_voorbeeld())): ?>
                                <p class="mk-kolommen__leeg"><?php esc_html_e('Nog geen berichten om te tonen.', 'mk'); ?></p>
                            <?php endif; ?>
                        </div>
                    <?php endif; ?>

                <?php endforeach; ?>
            </div>
        <?php endforeach; ?>
    </div>
</div>
