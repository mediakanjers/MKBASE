<?php
    // =============================================================================
    // Live bewerken — rijen van een herhalende lijst (sinds 1.8.0)
    // =============================================================================
    // POST /builder/rij { post_id, hash, nr, naam, lijst, actie (toevoegen, dupliceer, verwijderen, inhoud,
    //                     volgorde, verplaats), rij, verhouding?, soorten?, media?, video?,
    //                     soort?, naar_rij?, naar_nr? }
    //
    // Een rij toevoegen of verwijderen (bijv. een kolom van Kolommen) en de inhoud van een rij kiezen
    // (het keuzeveld "type": Titel, Tekst, Knop, ...). Dit verandert de opbouw van het blok en slaat
    // daarom meteen op, net als een blok toevoegen; Ongedaan maken zet het terug (opslaan.php).
    // Antwoord: de nieuwe hash en het blok zoals het nu op de pagina komt, zodat de pagina niet
    // opnieuw hoeft te laden.
    //
    // ACF bewaart een herhalende lijst plat in de blokdata: "kolommen" => 2, "kolommen_0_titel_tekst"
    // => "...", "_kolommen_0_titel_tekst" => "field_...". Bij toevoegen of verwijderen worden de
    // rijen daarom opnieuw genummerd.
    //
    // Verplaatsen (actie "verplaats"): één onderdeel (soort, bijv. "titel") met zijn velden naar een
    // andere rij, in hetzelfde blok of in een ander blok van dezelfde soort op dezelfde pagina
    // (naar_nr). Elk onderdeel kan één keer per rij; "volgorde" is dan de volgorde in de nieuwe rij.

    add_action('rest_api_init', function () {
        register_rest_route('mkbase/v1', '/builder/rij', [
            'methods'             => 'POST',
            'callback'            => 'mkbase_builder_rij',
            'permission_callback' => function (WP_REST_Request $request) {
                return mkbase_builder_mag((int) $request['post_id']);
            },
            'args' => mkbase_builder_vast_args() + [
                'post_id'    => ['required' => true, 'type' => 'integer'],
                'hash'       => ['required' => true, 'type' => 'string'],
                'nr'         => ['required' => true, 'type' => 'integer', 'minimum' => 0],
                'naam'       => ['required' => true, 'type' => 'string'],
                'lijst'      => ['required' => true, 'type' => 'string'],
                'actie'      => ['required' => true, 'type' => 'string', 'enum' => ['toevoegen', 'verwijderen', 'inhoud', 'volgorde', 'verplaats', 'dupliceer']],
                'volgorde'   => ['type' => 'array', 'default' => []],
                'rij'        => ['required' => true, 'type' => 'integer', 'minimum' => 0],
                'verhouding' => ['type' => 'string', 'default' => ''],
                'soorten'    => ['type' => 'array', 'default' => []],
                'media'      => ['type' => 'object', 'default' => []],
                'video'      => ['type' => 'string', 'default' => ''],
                'soort'      => ['type' => 'string', 'default' => ''],
                'naar_rij'   => ['type' => 'integer', 'minimum' => 0, 'default' => 0],
                'naar_nr'    => ['type' => 'integer', 'minimum' => -1, 'default' => -1],
            ],
        ]);
    });

    // De rijen van een herhalende lijst uit platte blokdata: [ [sub => waarde, _sub => sleutel], ... ]
    function mkbase_builder_rijen_uit($data, $lijst) {
        $aantal = (int) ($data[$lijst] ?? 0);
        $rijen  = array_fill(0, $aantal, []);
        $patroon = '/^(_?)' . preg_quote($lijst, '/') . '_(\d+)_(.+)$/';
        foreach ($data as $sleutel => $waarde) {
            if (!preg_match($patroon, (string) $sleutel, $m)) continue;
            $i = (int) $m[2];
            if ($i < $aantal) $rijen[$i][$m[1] . $m[3]] = $waarde;
        }
        return $rijen;
    }

    // Rijen terugschrijven in de platte blokdata (oude rijen eerst weg)
    function mkbase_builder_rijen_in($data, $lijst, $rijen, $lijst_sleutel) {
        $patroon = '/^_?' . preg_quote($lijst, '/') . '_\d+_.+$/';
        foreach (array_keys($data) as $sleutel) {
            if (preg_match($patroon, (string) $sleutel)) unset($data[$sleutel]);
        }
        foreach (array_values($rijen) as $i => $rij) {
            foreach ($rij as $sub => $waarde) {
                $data[(strpos($sub, '_') === 0 ? '_' . $lijst . '_' . $i . '_' . substr($sub, 1) : $lijst . '_' . $i . '_' . $sub)] = $waarde;
            }
        }
        $data[$lijst] = count($rijen);
        $data['_' . $lijst] = $lijst_sleutel;
        return $data;
    }

    // Voorbeeldwaarde voor een leeg veld dat zichtbaar wordt (nieuwe kolom, nieuw inhoudstype):
    // uit de uitleg van het veld ("Bijv. "500+""), anders het label
    function mkbase_builder_voorbeeldwaarde($veld) {
        $voorbeeld = preg_match('/Bijv\.?\s*["“]([^"”]+)["”]/u', (string) ($veld['instructions'] ?? ''), $m) ? $m[1] : wp_strip_all_tags((string) $veld['label']);
        switch ($veld['type']) {
            case 'text':
            case 'textarea': return $voorbeeld;
            case 'wysiwyg':  return '<p>' . esc_html($voorbeeld) . '</p>';
            case 'link':     return ['title' => __('Meer lezen', 'mk'), 'url' => home_url('/'), 'target' => ''];
        }
        return null;
    }

    // Zichtbare, lege velden van een rij aanvullen (voorwaarden zoals in het venster)
    function mkbase_builder_rij_aanvullen($rij, $subs, $media, $video) {
        $op_sleutel = [];
        foreach ($subs as $sub) $op_sleutel[$sub['key']] = $sub;
        foreach ($subs as $sub) {
            $zichtbaar = mkbase_builder_voorwaarde($sub, function ($key) use ($rij, $op_sleutel) {
                return isset($op_sleutel[$key]) ? ($rij[$op_sleutel[$key]['name']] ?? null) : null;
            });
            if (!$zichtbaar) continue;
            $naam = $sub['name'];
            $leeg = !isset($rij[$naam]) || $rij[$naam] === '' || $rij[$naam] === null || $rij[$naam] === [];
            if (!$leeg) continue;
            if ($sub['type'] === 'image' && !empty($media[$naam])) {
                $rij[$naam] = (int) $media[$naam];
            } elseif ($sub['type'] === 'oembed' && $video !== '') {
                $rij[$naam] = $video;
            } elseif (($sub['default_value'] ?? '') !== '' && ($sub['default_value'] ?? null) !== null) {
                $rij[$naam] = $sub['default_value'];
            } elseif (!empty($sub['required'])) {
                $w = mkbase_builder_voorbeeldwaarde($sub);
                if ($w === null) continue;
                $rij[$naam] = $w;
            } else {
                continue;
            }
            $rij['_' . $naam] = $sub['key'];
        }
        return $rij;
    }

    function mkbase_builder_rij(WP_REST_Request $request) {
        $post_id = (int) $request['post_id'];
        $nr      = (int) $request['nr'];
        $naam    = (string) $request['naam'];
        $lijst   = (string) $request['lijst'];
        $ongeldig = new WP_Error('mk_builder_ongeldig', __('Dit hoort niet (meer) bij dit blok. Laad de pagina opnieuw.', 'mk'), ['status' => 400]);

        $blokkade = mkbase_builder_blokkade($post_id);
        if ($blokkade !== '') return new WP_Error('mk_builder_geblokkeerd', $blokkade, ['status' => 423]);
        if (!hash_equals(mkbase_builder_hash($post_id), (string) $request['hash'])) {
            return new WP_Error('mk_builder_gewijzigd', __('Deze pagina is intussen ergens anders aangepast. Laad de pagina opnieuw en probeer het nog eens.', 'mk'), ['status' => 409]);
        }

        $content  = (string) get_post_field('post_content', $post_id, 'raw');
        $gevonden = mkbase_builder_blok_op_nr($content, $nr, $naam);
        if (!$gevonden || !mkbase_builder_heeft_velden($naam)) return $ongeldig;
        $block = mkbase_builder_acf_blok($gevonden['blok'], $nr);

        // De herhalende lijst (bovenste niveau) en het keuzeveld voor de verhouding
        $rep = null;
        $verhouding_veld = null;
        foreach (mkbase_acf_blok_velden($block) as $veld) {
            if ($veld['type'] === 'repeater' && $veld['name'] === $lijst) $rep = $veld;
            if ($veld['name'] === 'verhouding' && in_array($veld['type'], ['select', 'button_group', 'radio'], true)) $verhouding_veld = $veld;
        }
        if (!$rep) return $ongeldig;
        $subs = $rep['sub_fields'] ?? [];

        $data  = is_array($gevonden['blok']['attrs']['data'] ?? null) ? $gevonden['blok']['attrs']['data'] : [];
        $rijen = mkbase_builder_rijen_uit($data, $lijst);
        $rij_nr = (int) $request['rij'];
        $media = array_map('intval', array_filter((array) $request['media'], 'is_scalar'));
        foreach ($media as $id) {
            if ($id <= 0 || !wp_attachment_is_image($id)) {
                return new WP_Error('mk_builder_afbeelding', __('Deze afbeelding kan niet gebruikt worden. Kies een afbeelding uit de mediabibliotheek.', 'mk'), ['status' => 400]);
            }
        }
        $video = trim((string) $request['video']);
        if ($video !== '') {
            $video = esc_url_raw($video, ['http', 'https']);
            if ($video === '') return new WP_Error('mk_builder_video', __('Dat is geen geldig adres van een video.', 'mk'), ['status' => 400]);
        }

        // Het keuzeveld voor de inhoud van een rij (bijv. "type": Titel, Tekst, Knop, ...)
        $soort_veld = null;
        foreach ($subs as $sub) {
            if ($sub['type'] === 'checkbox') { $soort_veld = $sub; break; }
        }

        if ($request['actie'] === 'verplaats') {
            return mkbase_builder_rij_verplaats($request, $post_id, $content, $gevonden, $data, $rijen, $rep, $soort_veld, $ongeldig);
        }

        switch ($request['actie']) {
            case 'toevoegen':
                $max = (int) ($rep['max'] ?? 0);
                if ($rij_nr > count($rijen) || ($max && count($rijen) >= $max)) {
                    return new WP_Error('mk_builder_max', sprintf(__('Er kunnen maximaal %d in dit blok.', 'mk'), $max), ['status' => 400]);
                }
                // Nieuwe rij: standaardwaarden van de velden, en voorbeeldtekst in wat zichtbaar is
                $nieuw = [];
                foreach ($subs as $sub) {
                    if (($sub['default_value'] ?? '') !== '' && $sub['default_value'] !== null && $sub['default_value'] !== []) {
                        $nieuw[$sub['name']] = $sub['default_value'];
                        $nieuw['_' . $sub['name']] = $sub['key'];
                    }
                }
                if ($soort_veld && !empty($request['soorten'])) {
                    $nieuw[$soort_veld['name']] = array_values(array_intersect(array_map('strval', (array) $request['soorten']), array_map('strval', array_keys($soort_veld['choices']))));
                    $nieuw['_' . $soort_veld['name']] = $soort_veld['key'];
                }
                $nieuw = mkbase_builder_rij_aanvullen($nieuw, $subs, $media, $video);
                array_splice($rijen, $rij_nr, 0, [$nieuw]);
                break;

            case 'dupliceer':
                // Een kopie van rij $rij_nr direct erachter (alle inhoud en opmaak)
                $max = (int) ($rep['max'] ?? 0);
                if ($rij_nr >= count($rijen)) return $ongeldig;
                if ($max && count($rijen) >= $max) {
                    return new WP_Error('mk_builder_max', sprintf(__('Er kunnen maximaal %d in dit blok.', 'mk'), $max), ['status' => 400]);
                }
                array_splice($rijen, $rij_nr + 1, 0, [$rijen[$rij_nr]]);
                break;

            case 'verwijderen':
                $min = (int) ($rep['min'] ?? 0);
                if ($rij_nr >= count($rijen)) return $ongeldig;
                if (count($rijen) <= max($min, 1)) {
                    return new WP_Error('mk_builder_min', __('Dit is de laatste; die kan niet weg.', 'mk'), ['status' => 400]);
                }
                array_splice($rijen, $rij_nr, 1);
                break;

            case 'volgorde':
                // Alleen de volgorde van de onderdelen; welke erin staan blijft gelijk
                if (!$soort_veld || $rij_nr >= count($rijen)) return $ongeldig;
                break;

            default: // inhoud
                if (!$soort_veld || $rij_nr >= count($rijen)) return $ongeldig;
                $keuzes  = array_map('strval', array_keys((array) $soort_veld['choices']));
                $soorten = array_values(array_unique(array_map('strval', (array) $request['soorten'])));
                if (!$soorten || array_diff($soorten, $keuzes)) return $ongeldig;
                // In de volgorde van het keuzeveld, zoals ACF ze bewaart
                $soorten = array_values(array_intersect($keuzes, $soorten));
                $rij = $rijen[$rij_nr];
                $rij[$soort_veld['name']] = $soorten;
                $rij['_' . $soort_veld['name']] = $soort_veld['key'];
                $rijen[$rij_nr] = mkbase_builder_rij_aanvullen($rij, $subs, $media, $video);
                // Zonder afbeelding of video kan dat type niet: eerst kiezen in de mediabibliotheek
                foreach ($subs as $sub) {
                    if (!in_array($sub['type'], ['image', 'oembed'], true) || empty($sub['required'])) continue;
                    $zichtbaar = mkbase_builder_voorwaarde($sub, function ($key) use ($rijen, $rij_nr, $subs) {
                        foreach ($subs as $s) if ($s['key'] === $key) return $rijen[$rij_nr][$s['name']] ?? null;
                        return null;
                    });
                    if ($zichtbaar && empty($rijen[$rij_nr][$sub['name']])) {
                        return new WP_Error('mk_builder_leeg', sprintf(__('Kies eerst: %s.', 'mk'), wp_strip_all_tags((string) $sub['label'])), ['status' => 400]);
                    }
                }
        }

        // Eigen volgorde van de onderdelen (slepen, of + onder een onderdeel): alleen bekende keuzes;
        // wat er niet in staat, komt erachter in de vaste volgorde. Alleen als de rij dat veld heeft.
        $volgorde = array_values(array_unique(array_map('strval', array_filter((array) $request['volgorde'], 'is_scalar'))));
        if ($volgorde && $soort_veld && in_array($request['actie'], ['volgorde', 'inhoud'], true)) {
            $volgorde_veld = null;
            foreach ($subs as $sub) if ($sub['name'] === 'volgorde' && $sub['type'] === 'text') $volgorde_veld = $sub;
            $keuzes = array_map('strval', array_keys((array) $soort_veld['choices']));
            if (!$volgorde_veld || array_diff($volgorde, $keuzes)) return $ongeldig;
            $rijen[$rij_nr]['volgorde'] = implode(',', array_merge($volgorde, array_diff($keuzes, $volgorde)));
            $rijen[$rij_nr]['_volgorde'] = $volgorde_veld['key'];
        } elseif ($request['actie'] === 'volgorde') {
            return $ongeldig;
        }

        // Verhouding meegeven bij een ander aantal: moet bij het nieuwe aantal passen
        $verhouding = (string) $request['verhouding'];
        if ($verhouding !== '') {
            if (!$verhouding_veld || !array_key_exists($verhouding, (array) $verhouding_veld['choices']) || count(explode('-', $verhouding)) !== count($rijen)) return $ongeldig;
            $data[$verhouding_veld['name']] = $verhouding;
            $data['_' . $verhouding_veld['name']] = $verhouding_veld['key'];
        }

        $data = mkbase_builder_rijen_in($data, $lijst, $rijen, $rep['key']);

        $blocks = parse_blocks($content);
        $blocks[$gevonden['index']]['attrs']['data'] = $data;
        $result = wp_update_post(['ID' => $post_id, 'post_content' => wp_slash(serialize_blocks($blocks))], true);
        if (is_wp_error($result)) return new WP_Error('mk_builder_opslaan', $result->get_error_message(), ['status' => 500]);
        $ongedaan = mkbase_builder_onthoud_vorige($post_id, $content);

        $blok = $gevonden['blok'];
        $blok['attrs']['data'] = $data;
        return [
            'hash'     => mkbase_builder_hash($post_id),
            'ongedaan' => $ongedaan,
            'html'     => mkbase_builder_render_voor($request, $post_id, $blok, $gevonden['index'], $nr),
        ];
    }

    // Welke velden van een rij bij een soort onderdeel horen: de voorwaarde "type == soort" van ACF
    function mkbase_builder_velden_van_soort($subs, $soort_veld, $soort) {
        $uit = [];
        foreach ($subs as $sub) {
            foreach ((array) ($sub['conditional_logic'] ?? []) as $groep) {
                foreach ((array) $groep as $regel) {
                    if (($regel['field'] ?? '') === $soort_veld['key'] && ($regel['operator'] ?? '') === '==' && (string) ($regel['value'] ?? '') === $soort) {
                        $uit[$sub['name']] = $sub;
                        continue 3;
                    }
                }
            }
        }
        return $uit;
    }

    function mkbase_builder_rij_verplaats(WP_REST_Request $request, $post_id, $content, $gevonden, $data, $rijen, $rep, $soort_veld, $ongeldig) {
        $nr      = (int) $request['nr'];
        $naam    = (string) $request['naam'];
        $lijst   = (string) $request['lijst'];
        $soort   = (string) $request['soort'];
        $van     = (int) $request['rij'];
        $naar    = (int) $request['naar_rij'];
        $naar_nr = (int) $request['naar_nr'];
        $ander   = $naar_nr >= 0 && $naar_nr !== $nr;
        if (!$soort_veld || !array_key_exists($soort, (array) $soort_veld['choices']) || $van >= count($rijen)) return $ongeldig;
        // Naar een ander blok: alleen op de pagina zelf (niet in of uit een vast blok)
        if ($ander && (get_post_type($post_id) === 'wp_block' || (int) $request['pagina'])) return $ongeldig;

        $subs   = $rep['sub_fields'] ?? [];
        $keuzes = array_map('strval', array_keys((array) $soort_veld['choices']));
        $sn     = $soort_veld['name'];
        $soorten_van = function ($rij) use ($sn) { $w = $rij[$sn] ?? []; return array_values(array_map('strval', is_array($w) ? $w : ($w === '' || $w === null ? [] : [$w]))); };
        if (!in_array($soort, $soorten_van($rijen[$van]), true)) return $ongeldig;

        // Het doel: een rij in hetzelfde blok of in een ander blok van dezelfde soort
        $doel_gevonden = $gevonden;
        $doel_data = $data;
        $doel_rijen = &$rijen;
        if ($ander) {
            $doel_gevonden = mkbase_builder_blok_op_nr($content, $naar_nr, $naam);
            if (!$doel_gevonden) return $ongeldig;
            $doel_data = is_array($doel_gevonden['blok']['attrs']['data'] ?? null) ? $doel_gevonden['blok']['attrs']['data'] : [];
            $andere_rijen = mkbase_builder_rijen_uit($doel_data, $lijst);
            $doel_rijen = &$andere_rijen;
        } elseif ($naar === $van) {
            return $ongeldig;
        }
        if ($naar >= count($doel_rijen)) return $ongeldig;

        $label = wp_strip_all_tags((string) ($soort_veld['choices'][$soort] ?? $soort));
        if (in_array($soort, $soorten_van($doel_rijen[$naar]), true)) {
            return new WP_Error('mk_builder_dubbel', sprintf(
                /* translators: %s: soort onderdeel, bijv. Titel */
                __('Daar staat al een %s. Elk soort onderdeel kan één keer per kolom.', 'mk'), $label
            ), ['status' => 400]);
        }

        // Velden van dit onderdeel meenemen; uit de oude rij weg, tenzij een ander onderdeel dat er
        // blijft hetzelfde veld gebruikt
        $velden = mkbase_builder_velden_van_soort($subs, $soort_veld, $soort);
        $blijft = array_values(array_diff($soorten_van($rijen[$van]), [$soort]));
        $gedeeld = [];
        foreach ($blijft as $b) $gedeeld += mkbase_builder_velden_van_soort($subs, $soort_veld, $b);
        $doel = $doel_rijen[$naar];
        foreach ($velden as $veld_naam => $sub) {
            if (array_key_exists($veld_naam, $rijen[$van])) {
                $doel[$veld_naam] = $rijen[$van][$veld_naam];
                $doel['_' . $veld_naam] = $sub['key'];
            }
            if (!isset($gedeeld[$veld_naam])) unset($rijen[$van][$veld_naam], $rijen[$van]['_' . $veld_naam]);
        }
        $doel[$sn] = array_values(array_intersect($keuzes, array_merge($soorten_van($doel), [$soort])));
        $doel['_' . $sn] = $soort_veld['key'];
        $rijen[$van][$sn] = array_values(array_intersect($keuzes, $blijft));
        $rijen[$van]['_' . $sn] = $soort_veld['key'];

        // Volgorde: in de oude rij zonder dit onderdeel, in de nieuwe rij zoals gesleept
        $volgorde_veld = null;
        foreach ($subs as $sub) if ($sub['name'] === 'volgorde' && $sub['type'] === 'text') $volgorde_veld = $sub;
        if ($volgorde_veld) {
            if (!empty($rijen[$van]['volgorde'])) {
                $rijen[$van]['volgorde'] = implode(',', array_values(array_diff(explode(',', (string) $rijen[$van]['volgorde']), [$soort])));
            }
            $volgorde = array_values(array_unique(array_map('strval', array_filter((array) $request['volgorde'], 'is_scalar'))));
            if ($volgorde) {
                if (array_diff($volgorde, $keuzes) || !in_array($soort, $volgorde, true)) return $ongeldig;
                $doel['volgorde'] = implode(',', array_merge($volgorde, array_diff($keuzes, $volgorde)));
                $doel['_volgorde'] = $volgorde_veld['key'];
            }
        }
        $doel_rijen[$naar] = $doel;
        unset($doel_rijen);

        $blocks = parse_blocks($content);
        $data = mkbase_builder_rijen_in($data, $lijst, $rijen, $rep['key']);
        if ($ander) {
            $doel_data = mkbase_builder_rijen_in($doel_data, $lijst, $andere_rijen, $rep['key']);
            $blocks[$doel_gevonden['index']]['attrs']['data'] = $doel_data;
        }
        $blocks[$gevonden['index']]['attrs']['data'] = $data;
        $result = wp_update_post(['ID' => $post_id, 'post_content' => wp_slash(serialize_blocks($blocks))], true);
        if (is_wp_error($result)) return new WP_Error('mk_builder_opslaan', $result->get_error_message(), ['status' => 500]);
        $ongedaan = mkbase_builder_onthoud_vorige($post_id, $content);

        $blok = $gevonden['blok'];
        $blok['attrs']['data'] = $data;
        $uit = [
            'hash'     => mkbase_builder_hash($post_id),
            'ongedaan' => $ongedaan,
            'html'     => mkbase_builder_render_voor($request, $post_id, $blok, $gevonden['index'], $nr),
        ];
        if ($ander) {
            $doel_blok = $doel_gevonden['blok'];
            $doel_blok['attrs']['data'] = $doel_data;
            $uit['html_naar'] = mkbase_builder_render_blok($post_id, $doel_blok, $doel_gevonden['index'], $naar_nr);
        }
        return $uit;
    }
?>
