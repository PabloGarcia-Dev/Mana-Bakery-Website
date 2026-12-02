// Sets up +/- and Add to Cart button listeners.
// Called on DOMContentLoaded for static pages (productView),
// and again manually after renderBakedGoods injects dynamic cards.
function setupProductButtons(){
    const productPurchaseActions = document.querySelectorAll(".product_purchase_actions");
    
    productPurchaseActions.forEach((container) => {
        // Skip if already initialized to avoid double-binding
        if(container.dataset.initialized) return;
        container.dataset.initialized = 'true';

        const plusBtn = container.querySelector(".quantity_btn:nth-of-type(2)");
        const minusBtn = container.querySelector(".quantity_btn:nth-of-type(1)");
        const qtyInput = container.querySelector(".quantity_input");
        const addBtn = container.querySelector(".add_to_cart_btn");
        
        // Find the Product ID
        let productId;
        const link = container.closest('.bago_display')?.querySelector("a") || 
                      document.querySelector('.product-view-display');
                      
        if(link && link.href){
            productId = new URLSearchParams(link.href.split('?')[1]).get('id');
        }
        else{
            productId = new URLSearchParams(window.location.search).get('id');
        }

        if(plusBtn) plusBtn.onclick = () => qtyInput.value = parseInt(qtyInput.value) + 1;
        if(minusBtn) minusBtn.onclick = () => {
            if(parseInt(qtyInput.value) > 1) qtyInput.value = parseInt(qtyInput.value) - 1;
        };
        
        if(addBtn) addBtn.onclick = () => {
            addToCart(productId, parseInt(qtyInput.value));
            qtyInput.value = 1; // Reset after adding
        };
    });
}

document.addEventListener('DOMContentLoaded', () => {
    setupProductButtons();

    // Phone Masking Logic (For Cart Page)
    const phoneInput = document.getElementById('phone-input');
    if(phoneInput){
        phoneInput.addEventListener('input', (e) => {
            let input = e.target.value.replace(/\D/g, '');
            let size = input.length;
            if(size === 0) e.target.value = "";
            else if(size <= 3) e.target.value = "(" + input;
            else if(size <= 6) e.target.value = "(" + input.substring(0, 3) + ") " + input.substring(3);
            else e.target.value = "(" + input.substring(0, 3) + ") " + input.substring(3, 6) + "-" + input.substring(6, 10);
        });
    }
});

document.addEventListener('DOMContentLoaded', () => {
    // Setup the Observer options
    const observerOptions = {
        threshold: 0.15,
        rootMargin: "0px 0px -50px 0px" // Trigger slightly before it hits the bottom
    };

    // Define what happens when a review is seen
    const observer = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
            if(entry.isIntersecting){
                entry.target.classList.add('show-review');
                // Stop observing after it animates once
                observer.unobserve(entry.target); 
            }
        });
    }, observerOptions);

    // Tell the observer to watch all your review cards
    const reviews = document.querySelectorAll('.review');
    reviews.forEach((el) => observer.observe(el));
});

// -------------------------------------- Function for the endless cycle in Home Page ----------------------------------------------------------
function renderNewProducts(){
    const scrollContainer = document.querySelector('.bago_card_box');
    if(!scrollContainer) return;

    const newProducts = Object.entries(productData).filter(([id, product]) => {
        return product.new === true;
    });

    // One copy only. setupCarouselDrag() clones as many copies as the screen needs.
    scrollContainer.innerHTML = newProducts.map(([id, product]) => `
        <li class="bago_card">
            <h3 class="bago_card_title">${product.title}</h3>
            <a href="pages/productView.html?id=${id}" title="Go to Product View">
                <img class="bago_card_image" src="${product.mainImg.replace('../', '')}" alt="Image of ${product.title}" loading="lazy">
            </a>
            <p class="bago_card_description">${product.info}</p>
        </li>
    `).join('');
}

document.addEventListener('DOMContentLoaded', () => {
    renderNewProducts();
    setupCarouselDrag();
});

function setupCarouselDrag(){
    const track = document.querySelector('.bago_card_box');
    if(!track) return;
    const viewport = track.parentElement;
    const originalCards = [...track.children];
    if(originalCards.length === 0) return;

    const AUTO_SPEED = 40;      // px per second the carousel drifts left
    const DRAG_THRESHOLD = 6;   // px of movement before a press counts as a drag, not a click
    const INERTIA_DECAY = 4;    // higher = a flick stops sooner
    const MAX_FLICK_SPEED = 3000;
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let loopWidth = 0;          // exact distance from one card to its copy in the next set
    let offset = 0;
    let flickVelocity = 0;      // px per second, from the last drag
    let lastTimestamp = null;
    let animationFrameId = null;

    let isOnScreen = true;
    let isHovered = false;
    let hasFocus = false;

    let isPointerDown = false;
    let isDragging = false;
    let wasDragging = false;
    let dragStartX = 0;
    let dragStartOffset = 0;
    let lastMoveX = 0;
    let lastMoveTime = 0;
    let activePointerId = null;

    // Measure one full set, then add enough copies to always fill the screen
    function rebuild(){
        track.querySelectorAll('[data-clone]').forEach((clone) => clone.remove());

        const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
        const firstCard = originalCards[0];
        const lastCard = originalCards[originalCards.length - 1];
        loopWidth = lastCard.offsetLeft + lastCard.offsetWidth + gap - firstCard.offsetLeft;
        if(loopWidth <= 0) return;

        const copiesNeeded = Math.max(1, Math.ceil(viewport.clientWidth / loopWidth));
        for(let copyNumber = 0; copyNumber < copiesNeeded; copyNumber++){
            originalCards.forEach((card) => {
                const clone = card.cloneNode(true);
                clone.dataset.clone = 'true';
                clone.setAttribute('aria-hidden', 'true');
                clone.querySelectorAll('a').forEach((link) => { link.tabIndex = -1; });
                track.appendChild(clone);
            });
        }
        keepOffsetInRange();
    }

    function keepOffsetInRange(){
        if(loopWidth <= 0) return;
        offset = offset % loopWidth;
        if(offset > 0) offset -= loopWidth;
    }

    function applyTransform(){
        track.style.transform = `translate3d(${offset}px, 0, 0)`;
    }

    function tick(timestamp){
        if(lastTimestamp === null) lastTimestamp = timestamp;
        const secondsPassed = Math.min((timestamp - lastTimestamp) / 1000, 0.05); // a hidden tab can't cause a jump
        lastTimestamp = timestamp;

        if(!isDragging){
            offset += flickVelocity * secondsPassed;
            flickVelocity *= Math.exp(-INERTIA_DECAY * secondsPassed);

            const isPaused = isHovered || hasFocus;
            if(!isPaused && !prefersReducedMotion) offset -= AUTO_SPEED * secondsPassed;
        }
        keepOffsetInRange();
        applyTransform();
        animationFrameId = requestAnimationFrame(tick);
    }

    function startAnimation(){
        if(animationFrameId !== null) return;
        lastTimestamp = null;
        animationFrameId = requestAnimationFrame(tick);
    }

    function stopAnimation(){
        if(animationFrameId === null) return;
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
    }

    // Only animate while the carousel is actually on screen
    new IntersectionObserver((entries) => {
        isOnScreen = entries[0].isIntersecting;
        if(isOnScreen) startAnimation(); else stopAnimation();
    }).observe(viewport);

    // Rebuild when the width changes (rotate phone, resize window)
    let lastViewportWidth = 0;
    new ResizeObserver(() => {
        if(viewport.clientWidth === lastViewportWidth) return;
        lastViewportWidth = viewport.clientWidth;
        rebuild();
    }).observe(viewport);

    // Pause while a mouse is over it or a card has keyboard focus
    track.addEventListener('pointerenter', (event) => { if(event.pointerType === 'mouse') isHovered = true; });
    track.addEventListener('pointerleave', (event) => { if(event.pointerType === 'mouse') isHovered = false; });
    track.addEventListener('focusin', () => { hasFocus = true; });
    track.addEventListener('focusout', () => { hasFocus = false; });

    track.addEventListener('pointerdown', (event) => {
        if(event.pointerType === 'mouse' && event.button !== 0) return;
        isPointerDown = true;
        wasDragging = false;
        flickVelocity = 0;
        dragStartX = lastMoveX = event.clientX;
        lastMoveTime = performance.now();
        dragStartOffset = offset;
        activePointerId = event.pointerId;
    });

    track.addEventListener('pointermove', (event) => {
        if(!isPointerDown) return;
        const distanceMoved = event.clientX - dragStartX;

        if(!isDragging && Math.abs(distanceMoved) > DRAG_THRESHOLD){
            isDragging = true;
            wasDragging = true;
            track.setPointerCapture(activePointerId);
            track.style.cursor = 'grabbing';
        }
        if(!isDragging) return;

        offset = dragStartOffset + distanceMoved;

        // Smoothed speed, so letting go mid-swipe keeps some momentum
        const now = performance.now();
        const secondsSinceLastMove = (now - lastMoveTime) / 1000;
        if(secondsSinceLastMove > 0){
            const currentSpeed = (event.clientX - lastMoveX) / secondsSinceLastMove;
            flickVelocity = flickVelocity * 0.6 + currentSpeed * 0.4;
        }
        lastMoveX = event.clientX;
        lastMoveTime = now;
    });

    function endDrag(){
        if(!isPointerDown) return;
        isPointerDown = false;
        if(isDragging){
            // A long pause before release means no flick
            if(performance.now() - lastMoveTime > 100) flickVelocity = 0;
            flickVelocity = Math.max(-MAX_FLICK_SPEED, Math.min(MAX_FLICK_SPEED, flickVelocity));
        }
        isDragging = false;
        track.style.cursor = '';
    }
    track.addEventListener('pointerup', endDrag);
    track.addEventListener('pointercancel', endDrag);

    // Trackpad sideways swipe
    track.addEventListener('wheel', (event) => {
        if(Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
        event.preventDefault();
        offset -= event.deltaX;
    }, { passive: false });

    // Don't follow a link when the press was really a drag
    track.addEventListener('click', (event) => {
        if(wasDragging){
            event.preventDefault();
            event.stopPropagation();
        }
    }, true);

    // Stop the browser's own image/link drag ghost
    track.addEventListener('dragstart', (event) => event.preventDefault());
}

// ------------------------------------------ Baked Goods Page Renderer -------------------------------------------------------------
// Reads productData and builds all sections in bakedGoods.html automatically.
// To add/remove a product, just update products.js — no HTML changes needed.

function renderBakedGoods(){
    const container = document.getElementById('all-goods_container');
    if(!container) return; // Only runs on bakedGoods.html

    // --- Section definitions: order on the page + display titles ---
    const sections = [
        {category: '_holiday-specials', title: 'Holiday Specials',   ongoingSubtitle: null},
        {category: '_sourdough',        title: 'Sourdough Breads',   ongoingSubtitle: null},
        {category: '_other-treats',     title: 'Our Other Treats',   ongoingSubtitle: null},
        {category: '_cookie',           title: 'Cookies',            ongoingSubtitle: "Cookies of the Month"}//,
        //{category: '_special-gifts',    title: 'Special Gifts',      ongoingSubtitle: null},
    ];

    let pageHTML = '';

    sections.forEach((section) => {
        // Filter products that belong to this section
        const sectionProducts = Object.entries(productData).filter(([id]) =>
            id.endsWith(section.category)
        );

        if(sectionProducts.length === 0) return; // Skip empty sections

        // Separate ongoing (purchasable) from seasoned (display-only)
        const ongoing = sectionProducts.filter(([, p]) => p.ongoing);
        const seasoned = sectionProducts.filter(([, p]) => !p.ongoing);

        // For holiday specials, only show the section if there are active items
        if(section.category === '_holiday-specials' && ongoing.length === 0) return;

        // Helper: build a single <li> card
        function buildCard(id, product){
            const isOngoing = product.ongoing;
            const multipleChoices = !!(product.isVoucher || product.sizes || product.toppings); // Checks to see if the product has either of the variables

            let priceHTML = '';
            if(isOngoing){
                if(product.isVoucher){
                    priceHTML = `<p class="bago_display_price">$10 – $150</p>`;
                }
                else if(product.sizes){
                    priceHTML = `<p class="bago_display_price">Starting at $${product.sizes[0].price.toFixed(2)}</p>`;
                }
                else if(product.toppings){
                    priceHTML = `<p class="bago_display_price">Starting at $${product.toppings[0].price.toFixed(2)}</p>`;
                }
                else{
                    priceHTML = `<p class="bago_display_price">${product.price}</p>`;
                }
            }

            const cartHTML = (isOngoing && !multipleChoices) ? `
                <div class="product_purchase_actions">
                    <div class="quantity_selector">
                        <button type="button" class="quantity_btn">−</button>
                        <input type="number" class="quantity_input" value="1" min="1">
                        <button type="button" class="quantity_btn">+</button>
                    </div>
                    <button type="submit" class="add_to_cart_btn">Add to Cart</button>
                </div>` : '';

            return `
                <li class="bago_display">
                    <a href="productView.html?id=${id}" title="Go to Product View">
                        <img class="bago_display_image" src="${product.mainImg}" alt="Image of ${product.title}" loading="lazy">
                    </a>
                    <div class="bago_display_info">
                        <h3 class="bago_display_title">${product.title}</h3>
                        ${priceHTML}
                        ${cartHTML}
                    </div>
                </li>`;
        }

        // Subtitle above the ongoing products
        const ongoingSubtitleHTML = section.ongoingSubtitle
            ? `<h4 class="container_sub_title">${section.ongoingSubtitle}</h4>`
            : '';

        const ongoingCardsHTML = ongoing.map(([id, p]) => buildCard(id, p)).join('');

        // Past flavors block
        let seasonedHTML = '';
        if(seasoned.length > 0 && !(section.category === '_holiday-specials')){
            const seasonedCards = seasoned.map(([id, p]) => buildCard(id, p)).join('');
            seasonedHTML = `
                <div class="section_divider"><hr></div>
                <h4 class="container_sub_title cookies_title_pf">Past Flavors</h4>
                <ul class="card_content">${seasonedCards}</ul>`;
        }

        // Divider between sections — only if something has already been rendered
        const divider = pageHTML.length > 0
            ? `<div class="section_divider bread-cookies_divider"><hr></div>`
            : '';

        pageHTML += `
            ${divider}
            <div class="bago_display_deck_container" id="${section.category.replace('_', '')}">
                <h3 class="container_title">${section.title}</h3>
                ${ongoingSubtitleHTML}
                <ul class="card_content">${ongoingCardsHTML}</ul>
                ${seasonedHTML}
            </div>`;
    });

    container.innerHTML = pageHTML;

    // Attach button listeners now that the cards are in the DOM
    setupProductButtons();
}

document.addEventListener('DOMContentLoaded', renderBakedGoods);

const STORAGE_KEY = 'manaBakeryPromoDismissed';
/* --------------- PRO POP UP ---------------
const popup = document.getElementById('promoPopup');
 
function openPromoPopup() {
    popup.classList.add('active');
}
 
function closePromoPopup() {
    popup.classList.remove('active');
    // dismissal for the day:
    localStorage.setItem(STORAGE_KEY, new Date().toDateString());
}
 
// Close on overlay click (outside the card)
popup.addEventListener('click', (e) => {
    if (e.target === popup) closePromoPopup();
});
 
// Close on Escape key
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePromoPopup();
});
 
// Auto-show shortly after page load
window.addEventListener('DOMContentLoaded', () => {
    // check localStorage first so it doesn't nag returning visitors:
    const dismissedToday = localStorage.getItem(STORAGE_KEY) === new Date().toDateString();
    // if (dismissedToday) return;
 
    setTimeout(openPromoPopup, 800);
});
*/