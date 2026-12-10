<?php
    // =============================================================================
    // Live bewerken (sinds 1.8.0) — basis van de MK Builder
    // =============================================================================
    // Een laag bovenop Gutenberg: bewerkt dezelfde ACF-blokdata in post_content, via de
    // parser en serializer van WordPress zelf. Er is geen eigen opslag; wat hier wordt
    // opgeslagen, opent de blokeditor precies zo. Fase 1: teksten van velden die in de
    // render.php van een blok gekoppeld zijn met mkbase_edit(). Alleen op desktop.
    //
    //   acf.php      — aansluiting op ACF (adapters), controle vooraf, geteste versies
    //   builder.php  — aan/uit, rechten, bewerkmodus, knop linksonder, scripts
    //   velden.php   — mkbase_edit() en de blokindex tijdens het renderen
    //   opslaan.php  — REST-endpoint dat de wijzigingen terugschrijft
    //
    // Aanzetten: Mediakanjers → Geavanceerd → Editor → "Live bewerken".

    // Onder deze schermbreedte (px) kan er niet op de pagina bewerkt worden. Aan te passen
    // in wp-config.php of het child theme (vóór het laden van de core).
    if (!defined('MKBASE_BUILDER_MIN_BREEDTE')) {
        define('MKBASE_BUILDER_MIN_BREEDTE', 740);
    }

    // Live bewerken is een betaversie (sinds 1.8.0): label in de builder en feedback naar dit adres
    if (!defined('MKBASE_BUILDER_FEEDBACK')) {
        define('MKBASE_BUILDER_FEEDBACK', 'floris@mediakanjers.nl');
    }

    // Aan/uit in Mediakanjers → Website instellingen → Live bewerken (beta). Standaard aan: zolang
    // de schakelaar nooit is opgeslagen, staat het aan.
    function mkbase_builder_ingesteld() {
        $waarde = get_option('options_bewerken_op_pagina', null);
        return $waarde === null || $waarde === false || $waarde === '' ? true : (bool) (int) $waarde;
    }

    // Staat de functie aan op deze website? Alleen als alles er is wat de builder nodig heeft
    // (acf.php); anders blijft hij uit en werkt de website gewoon.
    function mkbase_builder_actief() {
        return function_exists('get_field') && mkbase_builder_ingesteld() && !mkbase_builder_problemen();
    }

    // Mag de huidige gebruiker deze pagina op de pagina bewerken? Iedereen die de pagina in
    // de blokeditor mag bewerken, krijgt dezelfde mogelijkheden.
    function mkbase_builder_mag($post_id) {
        return $post_id && mkbase_builder_actief() && current_user_can('edit_post', $post_id);
    }

    // Controle die het bestand vergelijkt bij opslaan: is de pagina intussen ergens anders gewijzigd?
    function mkbase_builder_hash($post_id) {
        return md5((string) get_post_field('post_content', $post_id, 'raw'));
    }

    // Is de pagina geopend door iemand anders (in de blokeditor)? Geeft diens naam, of ''.
    // Zelfde regel als wp_check_post_lock(), zonder wp-admin/includes/post.php te laden.
    function mkbase_builder_vergrendeld_door($post_id) {
        $lock = explode(':', (string) get_post_meta($post_id, '_edit_lock', true));
        $tijd = (int) ($lock[0] ?? 0);
        $user = (int) ($lock[1] ?? 0) ?: (int) get_post_meta($post_id, '_edit_last', true);
        $venster = apply_filters('wp_check_post_lock_window', 150);

        if (!$tijd || $tijd <= time() - $venster || !$user || $user === get_current_user_id()) {
            return '';
        }
        $wie = get_userdata($user);
        return $wie ? $wie->display_name : __('iemand anders', 'mk');
    }

    // Pagina vergrendelen voor de huidige gebruiker, zoals de blokeditor (wp_set_post_lock()):
    // wie hem dan in de editor opent, ziet dat jij hem aan het bewerken bent.
    function mkbase_builder_zet_vergrendeling($post_id) {
        update_post_meta($post_id, '_edit_lock', time() . ':' . get_current_user_id());
    }

    // Een vertaling die WPML beheert (Vertaaleditor) wordt bij de volgende vertaalronde
    // overschreven; die bewerk je via WPML. Vertalingen die bewust met de gewone editor
    // worden bewerkt, mogen wel.
    function mkbase_builder_wpml_vertaling($post_id) {
        if (!defined('ICL_SITEPRESS_VERSION')) return false;

        $taal = apply_filters('wpml_element_language_details', null, [
            'element_id'   => $post_id,
            'element_type' => get_post_type($post_id),
        ]);
        if (empty($taal->source_language_code)) return false;

        return get_post_meta($post_id, '_wpml_post_translation_editor_native', true) !== 'yes';
    }

    // Waarom deze pagina (nu) niet op de pagina te bewerken is; '' = wel te bewerken.
    function mkbase_builder_blokkade($post_id) {
        $post = get_post($post_id);
        if (!$post || !has_blocks($post->post_content)) {
            return __('Deze pagina heeft geen blokken om te bewerken.', 'mk');
        }
        if (!empty($post->post_password)) {
            return __('Deze pagina is met een wachtwoord beveiligd. Bewerk hem in de editor.', 'mk');
        }
        if (strpos($post->post_content, '<!--nextpage-->') !== false) {
            return __('Deze pagina is in delen opgesplitst. Bewerk hem in de editor.', 'mk');
        }
        if (mkbase_builder_wpml_vertaling($post_id)) {
            return __('Dit is een vertaling die via WPML wordt bijgehouden. Pas hem aan via WPML.', 'mk');
        }
        $wie = mkbase_builder_vergrendeld_door($post_id);
        if ($wie !== '') {
            /* translators: %s: naam van de gebruiker */
            return sprintf(__('%s heeft deze pagina nu open in de editor. Probeer het later opnieuw.', 'mk'), $wie);
        }
        return '';
    }

    // ── Structuur (fase 2): blokken verplaatsen, verwijderen en toevoegen ──

    // Mag de volgorde van blokken veranderen? Niet als "Volgorde vergrendeld" aanstaat (Geavanceerd),
    // net als in de blokeditor (templateLock 'all').
    function mkbase_builder_structuur_aan() {
        return !(function_exists('get_field') && get_field('volgorde_vergrendeld', 'option'));
    }

    // De blokken zoals de blokeditor ze ziet: losse witruimte tussen blokken telt niet, losse HTML
    // wel (Klassiek-blok). De index hierin is het volgnummer (data-mk-blok-nr) op de pagina.
    function mkbase_builder_lijst($content) {
        return array_values(array_filter(parse_blocks($content), function ($b) {
            return !empty($b['blockName']) || trim((string) $b['innerHTML']) !== '';
        }));
    }

    // Blokken die je op de pagina kunt toevoegen: de blokken van het thema (core en child), voor
    // zover ze in de editor zijn toegestaan (allowed_block_types_all, o.a. "Alleen thema-blokken").
    function mkbase_builder_invoegbare_blokken($post_id) {
        if (!function_exists('mkbase_theme_block_names') || !class_exists('WP_Block_Editor_Context')) return [];

        $toegestaan = get_allowed_block_types(new WP_Block_Editor_Context(['post' => get_post($post_id)]));
        $registry   = WP_Block_Type_Registry::get_instance();
        $blokken    = [];
        $eenmalig   = (array) apply_filters('mkbase_builder_eenmalige_blokken', ['mk/breadcrumbs', 'mk/openingstijden']);

        foreach (mkbase_theme_block_names() as $naam) {
            $type = $registry->get_registered($naam);
            if (!$type) continue;
            if (is_array($toegestaan) && !in_array($naam, $toegestaan, true)) continue;
            if ($toegestaan === false) continue;
            if (isset($type->supports['inserter']) && $type->supports['inserter'] === false) continue;

            $blokken[] = [
                'naam'         => $naam,
                'titel'        => $type->title ?: $naam,
                'beschrijving' => (string) $type->description,
                'icoon'        => is_string($type->icon) ? $type->icon : '',
                // Hoort meestal één keer op een pagina: waarschuwing als het er al staat
                'eenmalig'     => in_array($naam, $eenmalig, true),
            ];
        }
        usort($blokken, function ($a, $b) { return strcasecmp($a['titel'], $b['titel']); });
        return $blokken;
    }

    // Staat de huidige pagina in de bewerkmodus (?mk_bewerken=1)? Pas te bepalen na 'wp'.
    function mkbase_builder_bewerkmodus() {
        static $modus = null;
        if ($modus !== null) return $modus;
        if (!did_action('wp')) return false;

        $modus = !is_admin()
            && isset($_GET['mk_bewerken'])
            && is_singular()
            && mkbase_builder_mag(get_queried_object_id());
        return $modus;
    }

    // Kan er nu echt bewerkt worden: bewerkmodus en geen blokkade?
    function mkbase_builder_bewerkbaar() {
        static $kan = null;
        if ($kan !== null) return $kan;
        if (!mkbase_builder_bewerkmodus()) return false;
        return $kan = mkbase_builder_blokkade(get_queried_object_id()) === '';
    }

    // Voorbeeld op tablet of mobiel (?mk_mobiel=1, in het venster van Live bewerken): de pagina zoals
    // een bezoeker hem ziet, zonder beheerbalk en zonder de knop Live bewerken. Wel met de markeringen
    // van de blokken (data-mk-blok-index): de builder zet daar de wijzigingen in die nog niet zijn
    // opgeslagen.
    function mkbase_builder_mobiel_voorbeeld() {
        // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- alleen weergave
        return !is_admin() && isset($_GET['mk_mobiel']) && is_singular() && mkbase_builder_mag(get_queried_object_id());
    }

    add_filter('show_admin_bar', function ($toon) {
        return did_action('wp') && mkbase_builder_mobiel_voorbeeld() ? false : $toon;
    }, 20);

    add_action('template_redirect', function () {
        if (!mkbase_builder_mobiel_voorbeeld()) return;
        nocache_headers();
        if (!defined('DONOTCACHEPAGE')) define('DONOTCACHEPAGE', true);
        // Zoals op een telefoon: de scrollbalk neemt geen breedte in (anders 375 i.p.v. 390 pixels)
        add_action('wp_head', function () {
            echo '<style id="mk-mobiel-voorbeeld">html{scrollbar-width:none}html::-webkit-scrollbar{display:none}</style>';
        }, 99);
        if (mkbase_builder_blokkade(get_queried_object_id()) === '') mkbase_builder_render_hooks();
    });

    // Bewerkmodus: nooit uit een cache, en de velden koppelen tijdens het renderen
    add_action('template_redirect', function () {
        if (!mkbase_builder_bewerkmodus()) return;

        nocache_headers();
        if (!defined('DONOTCACHEPAGE')) define('DONOTCACHEPAGE', true);

        if (mkbase_builder_bewerkbaar()) {
            mkbase_builder_render_hooks();
            mkbase_builder_zet_vergrendeling(get_queried_object_id());
        }
    });

    add_filter('body_class', function ($classes) {
        if (mkbase_builder_bewerkmodus()) $classes[] = 'mk-bewerken';
        return $classes;
    });

    // Knop "Live bewerken", vast linksonder in beeld: alleen voor wie de pagina mag bewerken, op een
    // pagina met blokken, buiten de bewerkmodus en vanaf MKBASE_BUILDER_MIN_BREEDTE. In de stijl van
    // de builderbalk (donker vlak, potlood in MK-blauw), los van de kleuren van het child theme.
    function mkbase_builder_toon_knop() {
        if (is_admin() || !is_singular() || mkbase_builder_bewerkmodus() || mkbase_builder_mobiel_voorbeeld()) return false;
        $post_id = get_queried_object_id();
        return mkbase_builder_mag($post_id) && has_blocks(get_post_field('post_content', $post_id));
    }

    add_action('wp_footer', function () {
        if (!mkbase_builder_toon_knop()) return;
        $url  = add_query_arg('mk_bewerken', '1', get_permalink(get_queried_object_id()));
        $smal = MKBASE_BUILDER_MIN_BREEDTE - 1;
        ?>
        <a class="mk-live-knop" href="<?php echo esc_url($url); ?>">
            <span class="mk-live-knop__icoon" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg></span>
            <span class="mk-live-knop__tekst"><?php esc_html_e('Live bewerken', 'mk'); ?></span>
            <span class="mk-live-knop__beta">Beta</span>
        </a>
        <style>
            .mk-live-knop { position: fixed; left: 20px; bottom: 20px; z-index: 99990; display: inline-flex; align-items: center; gap: 10px; box-sizing: border-box; height: 44px; padding: 0 16px 0 7px; border: 0; border-radius: 12px; background: #0F1B2D; box-shadow: 0 10px 28px rgba(15, 27, 45, 0.28); color: #FFFFFF; font-family: Inter, system-ui, -apple-system, 'Segoe UI', sans-serif; font-size: 14px; font-weight: 600; letter-spacing: -0.005em; line-height: 1; text-decoration: none; -webkit-font-smoothing: antialiased; transition: transform .2s ease, box-shadow .2s ease, background-color .2s ease; }
            .mk-live-knop__icoon { display: flex; align-items: center; justify-content: center; width: 30px; height: 30px; border-radius: 8px; background: #0B6FB8; color: #FFFFFF; transition: transform .2s ease; }
            .mk-live-knop:hover, .mk-live-knop:focus-visible { background: #1B2A40; color: #FFFFFF; transform: translateY(-2px); box-shadow: 0 14px 32px rgba(15, 27, 45, 0.34); }
            .mk-live-knop:hover .mk-live-knop__icoon, .mk-live-knop:focus-visible .mk-live-knop__icoon { transform: rotate(-8deg); }
            .mk-live-knop:focus-visible { outline: 3px solid rgba(11, 111, 184, .55); outline-offset: 2px; }
            .mk-live-knop__beta { margin-left: -2px; padding: 3px 6px; border-radius: 5px; background: rgba(255, 255, 255, .14); color: #BCD6EE; font-size: 10.5px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; }
            @media (prefers-reduced-motion: reduce) { .mk-live-knop, .mk-live-knop__icoon { transition: none; } }
            @media (max-width: <?php echo (int) $smal; ?>px) { .mk-live-knop { display: none; } }
            @media print { .mk-live-knop { display: none; } }
        </style>
        <?php
    });

    function mkbase_builder_lui_laden() {
        return (bool) apply_filters('mkbase_builder_lui_laden', true);
    }

    // Het verzoek voor het zware deel: bewerkmodus + ?mk_builder_middelen=1
    function mkbase_builder_middelen_verzoek() {
        return mkbase_builder_bewerkmodus() && isset($_GET['mk_builder_middelen']); // phpcs:ignore WordPress.Security.NonceVerification.Recommended
    }

    // Antwoord op dat verzoek: alleen wat WordPress in head en footer zet (bestanden, inline-data,
    // sjablonen van de mediabibliotheek), niet de pagina zelf. builder.js voegt toe wat er nog niet is.
    add_action('template_redirect', function () {
        if (!mkbase_builder_middelen_verzoek() || !mkbase_builder_bewerkbaar()) return;
        nocache_headers();
        show_admin_bar(false);
        ?><!DOCTYPE html><html><head><?php wp_head(); ?></head><body><?php wp_footer(); ?></body></html><?php
        exit;
    }, 99);

    // De tekstgroottes van het thema (theme.json: typography.fontSizes) als [slug, naam]. WordPress
    // maakt er zelf de classes has-{slug}-font-size voor.
    function mkbase_builder_tekstgroottes() {
        if (!function_exists('wp_get_global_settings')) return [];
        $uit = [];
        foreach ((array) wp_get_global_settings(['typography', 'fontSizes', 'theme']) as $g) {
            if (empty($g['slug']) || !preg_match('/^[a-z0-9-]+$/', $g['slug'])) continue;
            $uit[] = ['slug' => $g['slug'], 'naam' => (string) ($g['name'] ?? $g['slug'])];
        }
        return array_slice($uit, 0, 6);
    }

    add_action('wp_enqueue_scripts', function () {
        if (!mkbase_builder_bewerkmodus()) return;

        $post_id   = get_queried_object_id();
        $theme_uri = get_template_directory_uri();
        $theme_dir = get_template_directory();

        // Mediabibliotheek voor afbeeldingsvelden
        $media = mkbase_builder_bewerkbaar() && current_user_can('upload_files');

        // Het zware deel (mediabibliotheek, ACF, het instellingenvenster: samen zo'n 2 MB) laadt niet
        // bij het opstarten, maar direct daarna op de achtergrond via een eigen verzoek
        // (?mk_builder_middelen=1, zie hieronder). Zo is de bewerkmodus bijna even snel als de pagina
        // zelf. Uit te zetten met de filter mkbase_builder_lui_laden (dan alles meteen, zoals voorheen).
        $zwaar = !mkbase_builder_lui_laden() || mkbase_builder_middelen_verzoek();
        if ($media && $zwaar) wp_enqueue_media(['post' => $post_id]);

        // Venster met alle instellingen van een blok: dezelfde ACF-scripts, dezelfde styling en hulp
        // als het blokvenster in de editor (editor-blocks.css/.js en de ?-uitleg van mk-help)
        if ($zwaar && mkbase_builder_bewerkbaar() && function_exists('acf_enqueue_scripts')) {
            acf_enqueue_scripts();
            if ($media) acf_enqueue_uploader();
            if (function_exists('mkbase_enqueue_blokvenster')) mkbase_enqueue_blokvenster(['jquery', 'acf-input']);
            if (function_exists('mkbase_help_enqueue')) mkbase_help_enqueue();
        }

        // MK-beheerstijl voor de onderdelen van de builder (klasse .mk-ui): dezelfde tokens, knoppen
        // en ACF-veldopmaak als de Mediakanjers-pagina's in het beheer. mk-admin.css hangt verder
        // aan body.mk-admin en doet op de website dus niets anders.
        wp_enqueue_style('mk-admin-fonts', 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap', [], null);
        wp_enqueue_style('mk-admin', $theme_uri . '/assets/css/mk-admin.css', ['mk-admin-fonts'], mkbase_asset_version($theme_dir . '/assets/css/mk-admin.css'));

        // Sessie verlopen: het inlogvenster van WordPress zelf (zoals in de editor). Heartbeat ziet
        // het, en de builder opent het ook als de server zegt dat je niet meer bent ingelogd. Na het
        // inloggen haalt de builder een nieuwe beveiligingscode op en gaat verder.
        if (mkbase_builder_bewerkbaar() && !mkbase_builder_middelen_verzoek()) {
            wp_enqueue_style('wp-auth-check');
            wp_enqueue_script('wp-auth-check');
            add_action('wp_print_footer_scripts', 'wp_auth_check_html', 5);
        }
        wp_enqueue_style('mk-builder', $theme_uri . '/assets/css/builder.css', ['mk-admin'], mkbase_asset_version($theme_dir . '/assets/css/builder.css'));
        // Ruimte per kant: al geladen, ook als nog geen blok op de pagina ruimte heeft
        if (function_exists('mkbase_ruimte_css')) mkbase_ruimte_css();
        wp_enqueue_script('mk-builder', $theme_uri . '/assets/js/builder.js', [], mkbase_asset_version($theme_dir . '/assets/js/builder.js'), true);
        wp_localize_script('mk-builder', 'mkBuilder', [
            'postId'     => $post_id,
            'versie'     => wp_get_theme(get_template())->get('Version') . '-' . mkbase_asset_version($theme_dir . '/assets/js/builder.js'),
            'titel'      => html_entity_decode(get_the_title($post_id), ENT_QUOTES, 'UTF-8'),
            'hash'       => mkbase_builder_hash($post_id),
            'media'      => $media,
            'rest'       => esc_url_raw(add_query_arg('_locale', 'user', rest_url('mkbase/v1/builder/opslaan'))),
            'vergrendel' => esc_url_raw(add_query_arg('_locale', 'user', rest_url('mkbase/v1/builder/vergrendel'))),
            'structuur'  => esc_url_raw(add_query_arg('_locale', 'user', rest_url('mkbase/v1/builder/structuur'))),
            'blokvoorbeeld' => esc_url_raw(add_query_arg('_locale', 'user', rest_url('mkbase/v1/builder/blokvoorbeeld'))),
            'ongedaan'   => esc_url_raw(add_query_arg('_locale', 'user', rest_url('mkbase/v1/builder/ongedaan'))),
            'opnieuw'    => esc_url_raw(add_query_arg('_locale', 'user', rest_url('mkbase/v1/builder/opnieuw'))),
            'nonceUrl'   => admin_url('admin-ajax.php?action=rest-nonce'),
            'feedback'   => MKBASE_BUILDER_FEEDBACK,
            'formulier'  => esc_url_raw(add_query_arg('_locale', 'user', rest_url('mkbase/v1/builder/formulier'))),
            'velden'     => esc_url_raw(add_query_arg('_locale', 'user', rest_url('mkbase/v1/builder/velden'))),
            'snel'       => esc_url_raw(add_query_arg('_locale', 'user', rest_url('mkbase/v1/builder/snel'))),
            'voorbeeld'  => esc_url_raw(add_query_arg('_locale', 'user', rest_url('mkbase/v1/builder/voorbeeld'))),
            'berichten'  => esc_url_raw(add_query_arg('_locale', 'user', rest_url('mkbase/v1/builder/berichten'))),
            'links'      => esc_url_raw(add_query_arg('_locale', 'user', rest_url('mkbase/v1/builder/links'))),
            'rij'        => esc_url_raw(add_query_arg('_locale', 'user', rest_url('mkbase/v1/builder/rij'))),
            'vast'       => current_user_can('publish_posts') ? esc_url_raw(add_query_arg('_locale', 'user', rest_url('mkbase/v1/builder/vast'))) : '',
            'vasteBlokken' => mkbase_builder_bewerkbaar() && function_exists('mkbase_builder_vaste_blokken') ? mkbase_builder_vaste_blokken() : [],
            'editorBasis'  => admin_url('post.php'),
            'ongedaanStappen' => function_exists('mkbase_builder_aantal_ongedaan') ? mkbase_builder_aantal_ongedaan($post_id) : 0,
            'opnieuwStappen'  => function_exists('mkbase_builder_aantal_opnieuw') ? mkbase_builder_aantal_opnieuw($post_id) : 0,
            // Mobiel voorbeeld: de opgeslagen pagina zonder beheerbalk, in een smal venster
            'mobiel'     => add_query_arg('mk_mobiel', '1', get_permalink($post_id)),
            // Header, footer en menu (site.php): alleen voor wie menu's en instellingen mag beheren
            'site'       => mkbase_builder_bewerkbaar() && function_exists('mkbase_builder_site_mag') && mkbase_builder_site_mag() ? [
                'menu'    => esc_url_raw(add_query_arg('_locale', 'user', rest_url('mkbase/v1/builder/menu'))),
                'paginas' => esc_url_raw(add_query_arg('_locale', 'user', rest_url('mkbase/v1/builder/paginas'))),
                'site'    => esc_url_raw(add_query_arg('_locale', 'user', rest_url('mkbase/v1/builder/site'))),
                'herken'  => mkbase_builder_site_herkenning(),
            ] : null,
            // Naar instellingen (Openingstijden, Meldingen)
            'koppelingen' => mkbase_builder_bewerkbaar() && function_exists('mkbase_builder_koppelingen') ? mkbase_builder_koppelingen() : null,
            'structuurAan' => mkbase_builder_bewerkbaar() && mkbase_builder_structuur_aan(),
            'aantal'     => count(mkbase_builder_lijst((string) get_post_field('post_content', $post_id, 'raw'))),
            'blokken'    => mkbase_builder_bewerkbaar() ? mkbase_builder_invoegbare_blokken($post_id) : [],
            'nonce'      => wp_create_nonce('wp_rest'),
            // Tekstgroottes uit theme.json (bijv. Klein, Normaal, Groot) voor de tekstbalk
            'groottes'   => mkbase_builder_tekstgroottes(),
            'minBreedte' => (int) MKBASE_BUILDER_MIN_BREEDTE,
            'intro'      => mkbase_builder_toon_intro() ? esc_url_raw(add_query_arg('_locale', 'user', rest_url('mkbase/v1/builder/intro'))) : '',
            // Knoppen op de pagina blijven binnen deze inhoudsbreedte, ook bij blokken over de volle breedte
            'inhoudBreedte' => max(740, (int) apply_filters('mkbase_builder_inhoud_breedte', 1400)),
            'blokkade'   => mkbase_builder_blokkade($post_id),
            // Waar het zware deel vandaan komt (leeg: alles is al geladen)
            'middelen'   => mkbase_builder_lui_laden() && mkbase_builder_bewerkbaar() ? add_query_arg(['mk_bewerken' => '1', 'mk_builder_middelen' => '1'], get_permalink($post_id)) : '',
            'stoppen'    => get_permalink($post_id),
            'editor'     => get_edit_post_link($post_id, 'raw'),
        ]);
    });

    // Eerste keer Live bewerken: drie korte tips, alleen voor wie na de komst van 1.8.0 een account
    // kreeg (bestaande gebruikers kennen het werkscherm al via Mediakanjers). Gezien = user meta.
    add_action('init', function () {
        if (get_option('mkbase_builder_intro_vanaf') === false) add_option('mkbase_builder_intro_vanaf', time(), '', false);
    });

    function mkbase_builder_toon_intro() {
        $user = wp_get_current_user();
        if (!$user->exists() || get_user_meta($user->ID, 'mkbase_builder_intro_gezien', true)) return false;
        $vanaf = (int) get_option('mkbase_builder_intro_vanaf', 0);
        return $vanaf && strtotime($user->user_registered . ' UTC') >= $vanaf;
    }

    add_action('rest_api_init', function () {
        register_rest_route('mkbase/v1', '/builder/intro', [
            'methods'             => 'POST',
            'callback'            => function () {
                update_user_meta(get_current_user_id(), 'mkbase_builder_intro_gezien', time());
                return ['gezien' => true];
            },
            'permission_callback' => function () { return is_user_logged_in(); },
        ]);
    });
?>
