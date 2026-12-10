// Alle sliders binnen root starten (die nog niet draaien). Bij het laden van de pagina, en bij Live
// bewerken als een blok opnieuw is opgebouwd (event mk:blok-vernieuwd, zie assets/js/builder.js).
function mkImageSliderStart(root) {
    root.querySelectorAll('.image-slider__track.swiper:not(.swiper-initialized)').forEach(function(el) {
        var slider       = el.closest('.image-slider');
        var itemsDesktop = parseInt(slider.dataset.itemsDesktop) || 3;
        var itemsTablet  = parseInt(slider.dataset.itemsTablet) || 2;
        var autoplay     = slider.dataset.autoplay === 'true';
        var itemCount    = el.querySelectorAll('.image-slider__item').length;
        var enableLoop   = itemCount > itemsDesktop;

        new Swiper(el, {
            loop: enableLoop,
            autoplay: autoplay ? {
                delay: 4000,
                pauseOnMouseEnter: true,
                disableOnInteraction: false,
            } : false,
            // Mobiel: 1 gecentreerde slide, buren gluren in beeld via de padding in image-slider.css
            slidesPerView: 1,
            centeredSlides: true,
            spaceBetween: 15,
            breakpoints: {
                600: {
                    slidesPerView: itemsTablet,
                    centeredSlides: false,
                    spaceBetween: 20,
                },
                980: {
                    slidesPerView: itemsDesktop,
                    centeredSlides: false,
                    spaceBetween: 20,
                }
            }
        });
    });
}

document.addEventListener('DOMContentLoaded', function() { mkImageSliderStart(document); });
document.addEventListener('mk:blok-vernieuwd', function(e) {
    if (e.detail && e.detail.element) mkImageSliderStart(e.detail.element.parentNode || document);
});
