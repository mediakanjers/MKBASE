<?php
    define('MKBASE_UPDATER_URL', 'https://raw.githubusercontent.com/mediakanjers/MKBASE/main/mkbase-update.json');

    require_once get_template_directory() . '/inc/compat.php';
    require_once get_template_directory() . '/inc/helpers/asset-version.php';
    require_once get_template_directory() . '/inc/helpers/image.php';
    require_once get_template_directory() . '/inc/helpers/blocks.php';
    require_once get_template_directory() . '/inc/helpers/video.php';
    require_once get_template_directory() . '/inc/helpers/opties.php';

    require_once get_template_directory() . '/inc/enqueue/scripts.php';
    require_once get_template_directory() . '/inc/enqueue/styles.php';
    require_once get_template_directory() . '/inc/enqueue/editor.php';

    require_once get_template_directory() . '/inc/acf/acf.php';
    require_once get_template_directory() . '/inc/acf/fields.php';
    require_once get_template_directory() . '/inc/acf/json.php';
    require_once get_template_directory() . '/inc/acf/register-blocks.php';

    require_once get_template_directory() . '/inc/builder/acf.php';
    require_once get_template_directory() . '/inc/builder/builder.php';
    require_once get_template_directory() . '/inc/builder/velden.php';
    require_once get_template_directory() . '/inc/builder/opslaan.php';
    require_once get_template_directory() . '/inc/builder/formulier.php';
    require_once get_template_directory() . '/inc/builder/live.php';
    require_once get_template_directory() . '/inc/builder/site.php';
    require_once get_template_directory() . '/inc/builder/rijen.php';
    require_once get_template_directory() . '/inc/builder/vast.php';
    require_once get_template_directory() . '/inc/builder/voorbeeld.php';

    require_once get_template_directory() . '/inc/migrations.php';
    require_once get_template_directory() . '/inc/notifications.php';
    require_once get_template_directory() . '/inc/openingstijden/data.php';
    require_once get_template_directory() . '/inc/openingstijden/fields.php';
    require_once get_template_directory() . '/inc/openingstijden/output.php';
    require_once get_template_directory() . '/inc/openingstijden/admin.php';
    require_once get_template_directory() . '/inc/openingstijden/meldingen.php';

    require_once get_template_directory() . '/inc/breadcrumbs.php';
    require_once get_template_directory() . '/inc/menu.php';
    require_once get_template_directory() . '/inc/changelog.php';
    require_once get_template_directory() . '/inc/docs.php';
    require_once get_template_directory() . '/inc/diagnostics.php';
    require_once get_template_directory() . '/inc/setup.php';
    require_once get_template_directory() . '/inc/beveiliging.php';
    require_once get_template_directory() . '/inc/admin/ui.php';
    require_once get_template_directory() . '/inc/admin/help.php';
    require_once get_template_directory() . '/inc/admin/dashboard.php';
    require_once get_template_directory() . '/inc/shortcodes.php';

    require_once get_template_directory() . '/updater/updater.php';
?>