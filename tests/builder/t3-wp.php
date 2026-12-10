<?php
// Helper voor de browsertests: php t3-wp.php <actie> <args...>
define('WP_USE_THEMES', false);
require dirname(__DIR__, 5) . '/wp-load.php';
$a = $argv;
switch ($a[1]) {
    case 'veld':  $b = parse_blocks(get_post_field('post_content', (int) $a[2], 'raw')); echo json_encode($b[(int) $a[3]]['attrs']['data'][$a[4]] ?? null, JSON_UNESCAPED_UNICODE); break;
    // Data van het blok op volgnummer (zoals de editor telt)
    case 'data':  $l = mkbase_builder_lijst(get_post_field('post_content', (int) $a[2], 'raw')); echo json_encode($l[(int) $a[3]]['attrs']['data'] ?? null, JSON_UNESCAPED_UNICODE); break;
    case 'hash':  echo md5(get_post_field('post_content', (int) $a[2], 'raw')); break;
    case 'revs':  echo count(wp_get_post_revisions((int) $a[2])); break;
    case 'optie': update_option('options_bewerken_op_pagina', $a[2]); break;
    case 'lock':  delete_post_meta((int) $a[2], '_edit_lock'); break;
    // fase 2
    case 'opt':   if (isset($a[3])) update_option($a[2], $a[3]); echo json_encode(get_option($a[2], null)); break;
    case 'inhoud': // zet de inhoud van de testpagina (t4-layout) en geeft de hash
        $blok = fn($naam, $data, $extra = []) => serialize_block(['blockName' => $naam, 'attrs' => ['name' => $naam, 'data' => $data, 'mode' => 'preview'] + $extra, 'innerBlocks' => [], 'innerHTML' => '', 'innerContent' => []]);
        // Vaste voorbeeldinhoud van Kolommen (block.json), niet afhankelijk van de homepage
        $k = WP_Block_Type_Registry::get_instance()->get_registered('mk/kolommen')->example['attributes']['data'];
        $ka = array_merge($k, ['kolommen_0_titel_tekst' => 'Blok A']);
        $kb = array_merge($k, ['kolommen_0_titel_tekst' => 'Blok B']);
        $voorbeeld = ['voorbeeld_titel' => 'Voorbeeld titel', '_voorbeeld_titel' => 'field_mk_voorbeeld_titel', 'voorbeeld_tekst' => 'Tekst', '_voorbeeld_tekst' => 'field_mk_voorbeeld_tekst'];
        $html = ($a[3] ?? '') === 'zonderhtml' ? "\n\n" : "\n\n<p>Losse HTML</p>\n\n";
        $content = $blok('mk/breadcrumbs', [], ['lock' => ['move' => true, 'remove' => true]])
            . "\n\n" . $blok('mk/kolommen', $ka)
            . $html
            . $blok('mk/voorbeeld', $voorbeeld)
            . "\n\n" . $blok('mk/kolommen', $kb)
            . "\n\n" . $blok('mk/kolommen', []);
        if (($a[4] ?? '') === 'slider') {
            $content .= "\n\n" . $blok('mk/image-slider', [
                'items_desktop' => '2', '_items_desktop' => 'field_mk_slider_items_desktop',
                'items_tablet' => '1', '_items_tablet' => 'field_mk_slider_items_tablet',
                'lightbox' => '1', '_lightbox' => 'field_mk_slider_lightbox',
                'slides' => 2, '_slides' => 'field_mk_slider_slides',
                'slides_0_afbeelding' => 113, '_slides_0_afbeelding' => 'field_mk_slider_afbeelding',
                'slides_1_afbeelding' => 166, '_slides_1_afbeelding' => 'field_mk_slider_afbeelding',
            ]) . "\n\n" . $blok('mk/openingstijden', []);
        }
        global $wpdb;
        $wpdb->update($wpdb->posts, ['post_content' => $content], ['ID' => (int) $a[2]]);
        clean_post_cache((int) $a[2]);
        echo md5(get_post_field('post_content', (int) $a[2], 'raw'));
        break;
    case 'meta': // meta <user_id> <sleutel>: user meta lezen
        echo (string) get_user_meta((int) $a[2], (string) $a[3], true);
        break;
    case 'intro': // intro <user_id> <0|1>: eerste-keer-tips van Live bewerken (1 = gezien)
        if (($a[3] ?? '') === '1') update_user_meta((int) $a[2], 'mkbase_builder_intro_gezien', time());
        else delete_user_meta((int) $a[2], 'mkbase_builder_intro_gezien');
        echo 'ok';
        break;
    case 'zet': // zet <pagina> <bloknr> <veld> <json-waarde>: één veld in de data van een blok (zoals de editor telt)
        $content = get_post_field('post_content', (int) $a[2], 'raw');
        $blocks = parse_blocks($content);
        $nr = -1;
        foreach ($blocks as $i => $b) {
            if (!$b['blockName'] && trim($b['innerHTML']) === '') continue;
            if (++$nr === (int) $a[3]) { $blocks[$i]['attrs']['data'][$a[4]] = json_decode($a[5], true); break; }
        }
        global $wpdb;
        $wpdb->update($wpdb->posts, ['post_content' => serialize_blocks($blocks)], ['ID' => (int) $a[2]]);
        clean_post_cache((int) $a[2]);
        echo md5(get_post_field('post_content', (int) $a[2], 'raw'));
        break;
    case 'namen': // de blokken zoals de editor ze ziet, met de titel van Kolommen/Voorbeeld
        $uit = [];
        foreach (mkbase_builder_lijst(get_post_field('post_content', (int) $a[2], 'raw')) as $b) {
            $d = $b['attrs']['data'] ?? [];
            $uit[] = ($b['blockName'] ?: 'html') . (isset($d['kolommen_0_titel_tekst']) ? ':' . $d['kolommen_0_titel_tekst'] : '') . (isset($d['voorbeeld_titel']) ? ':' . $d['voorbeeld_titel'] : '');
        }
        echo json_encode($uit, JSON_UNESCAPED_UNICODE);
        break;
}
