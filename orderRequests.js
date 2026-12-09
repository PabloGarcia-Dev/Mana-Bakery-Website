let deliveryFee = 0;

function buildLeadTimeMessage(daysRequired, breadCount, cookieCount){
    if(breadCount > 0 && cookieCount > 0){
        return `Orders with ${breadCount} bread(s) and ${cookieCount} cookie(s) require at least ${daysRequired} days notice. Please select a new date.`;
    }
    else if(cookieCount > 0){
        return `Orders with ${cookieCount} cookie(s) require at least ${daysRequired} days notice. Please select a new date.`;
    }
    else if(breadCount > 0){
        return `Orders with ${breadCount} bread(s) require at least ${daysRequired} days notice. Please select a new date.`;
    }
    return `This order requires at least ${daysRequired} days notice. Please select a new date.`;
}

function toLocalDateString(d){
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

// Earliest open day: today + daysRequired, skipping Sunday
function earliestOpenDate(daysRequired){
    const d = new Date();
    d.setDate(d.getDate() + daysRequired);
    if(d.getDay() === 0) d.setDate(d.getDate() + 1);
    return toLocalDateString(d);
}

// ----- Blocked dates -----
// Add ranges as 'YYYY-MM-DD' (both ends included).
//   all    = nothing can be ordered for these days
//   bread  = sourdough orders can't use these days
//   cookie = cookie orders can't use these days
const BLOCKED_DATES = {
    all: [],
    bread: [{ start: '2026-12-13', end: '2026-12-22' }],
    cookie: [],
};
const BLOCKED_LABELS = { all: 'Orders', bread: 'Bread orders', cookie: 'Cookie orders' };

function isDateBlocked(dateString, categoriesInCart){
    return categoriesInCart.some(category =>
        (BLOCKED_DATES[category] || []).some(range => dateString >= range.start && dateString <= range.end)
    );
}

// Walks forward from a date until it finds a day that is not a Sunday and not blocked for this cart
function nextOpenDate(dateString, categoriesInCart){
    const day = new Date(dateString + 'T00:00:00'); // parsed as local time
    for(let daysChecked = 0; daysChecked < 365; daysChecked++){
        const candidate = toLocalDateString(day);
        if(day.getDay() !== 0 && !isDateBlocked(candidate, categoriesInCart)) return candidate;
        day.setDate(day.getDate() + 1);
    }
    return dateString;
}

// Empty or too early -> earliest open date; Sunday or blocked day -> next open day; otherwise unchanged
function snapDate(value, minStr, categoriesInCart){
    const startingDate = (!value || value < minStr) ? minStr : value;
    return nextOpenDate(startingDate, categoriesInCart);
}

function formatBlockedDay(dateString){
    return new Date(dateString + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function buildBlockedMessage(categoriesInCart){
    const today = toLocalDateString(new Date());
    const messages = [];
    const blockedCategories = new Set();

    categoriesInCart.forEach(category => {
        (BLOCKED_DATES[category] || []).forEach(range => {
            if(range.end < today) return; // that block is already over
            const rangeText = range.start === range.end
                ? formatBlockedDay(range.start)
                : `${formatBlockedDay(range.start)} - ${formatBlockedDay(range.end)}`;
            messages.push(`${BLOCKED_LABELS[category]} aren't available ${rangeText}.`);
            blockedCategories.add(category);
        });
    });

    // Mixed cart where only one of bread/cookies is blocked: tell them how to still get the other
    const hasBoth = categoriesInCart.includes('bread') && categoriesInCart.includes('cookie');
    const onlyOneBlocked = !blockedCategories.has('all') && blockedCategories.size === 1;
    if(hasBoth && onlyOneBlocked){
        messages.push('Place a separate order if you want the other items on those days.');
    }
    return messages.join(' ');
}

// Shows (or hides) a message above the cart explaining which days are blocked
function showBlockedNotice(cartContainer, categoriesInCart){
    let notice = document.getElementById('blocked-dates-notice');
    if(!notice){
        notice = document.createElement('div');
        notice.id = 'blocked-dates-notice';
        notice.className = 'min-order-alert';
        cartContainer.insertAdjacentElement('beforebegin', notice);
    }
    const message = buildBlockedMessage(categoriesInCart);
    notice.textContent = message;
    notice.style.display = message ? 'block' : 'none';
}

// ----- Processing cost offset -----
// Stripe charges 2.9% + 30 cents on everything the customer pays, including the offset itself.
// This finds the smallest offset (in dollars) that leaves the bakery with the full amount after that cut.
const STRIPE_PERCENT_FEE = 0.029;
const STRIPE_FIXED_FEE_CENTS = 30;

function calculateProcessingOffset(amountBeforeOffset){
    const baseCents = Math.round(amountBeforeOffset * 100);
    if(baseCents <= 0) return 0;

    const stripeFeeCents = (chargeCents) => Math.round(chargeCents * STRIPE_PERCENT_FEE + STRIPE_FIXED_FEE_CENTS);

    // Closed-form estimate, then step up one cent at a time until the bakery nets the full amount
    let offsetCents = Math.floor((baseCents * STRIPE_PERCENT_FEE + STRIPE_FIXED_FEE_CENTS) / (1 - STRIPE_PERCENT_FEE)) - 2;
    while((baseCents + offsetCents) - stripeFeeCents(baseCents + offsetCents) < baseCents){
        offsetCents++;
    }
    return offsetCents / 100;
}


function displayCart() {
    const container = document.getElementById('cart-items-container');
    const alertBox = document.getElementById('min-order-alert'); 
    const submitBtn = document.querySelector('#order-form .submit_btn');
    const dateInput = document.getElementById('pickup-date');
    
    if(!container) return; 

    const cart = JSON.parse(localStorage.getItem('bakery_cart')) || [];
    
    // 1a. Logic to count total cookies in the cart
    const cookieCount = cart
        .filter(item => item.id.includes('cookie')) 
        .reduce((total, item) => total + item.quantity, 0);

    // 1b. Logic to count total breads
    const breadCount = cart
        .filter(item => item.id.includes('sourdough')) 
        .reduce((total, item) => total + item.quantity, 0);

    // Lead time: snap pickup/delivery dates to the closest open day
    const deliveryDateInput = document.getElementById('delivery-date');
    const daysRequired = breadCount >= 4 ? 3 : 2;
    const minStr = earliestOpenDate(daysRequired);

    // Which kinds of items are in the cart decides which blocked days apply
    const categoriesInCart = ['all'];
    if(breadCount > 0) categoriesInCart.push('bread');
    if(cookieCount > 0) categoriesInCart.push('cookie');

    [dateInput, deliveryDateInput].forEach((input) => {
        if(!input) return;
        input.setAttribute('min', minStr);
        const snapped = snapDate(input.value, minStr, categoriesInCart);
        if(input.value !== snapped) input.value = snapped;
    });
    showBlockedNotice(container, categoriesInCart);

    // Logic to determine if the button should be locked
    const isCartEmpty = cart.length === 0;
    // const isAugust29 = (dateInput && dateInput.value === "2026-08-29") || (deliveryDateInput && deliveryDateInput.value === "2026-08-29");
    // const insufficientCookies = cookieCount > 0 && cookieCount < 4 /* && !isAugust29*/;
    const fulfillmentElCheck = document.querySelector('input[name="Fulfillment"]:checked');
    const deliveryNotReady = fulfillmentElCheck && fulfillmentElCheck.value === 'Delivery' && deliveryFee <= 0;

    if(isCartEmpty || /*insufficientCookies ||*/ deliveryNotReady){
        if(alertBox) alertBox.style.display = /*insufficientCookies ? 'block' :*/ 'none';
        if(submitBtn){
            submitBtn.disabled = true;
            submitBtn.style.opacity = '0.5';
            submitBtn.style.cursor = 'not-allowed';
            submitBtn.innerText = isCartEmpty ? "Add Items to Checkout" : /*insufficientCookies ? "Need 4+ Cookies to Order" :*/ "Check Delivery Fee First";
        }
    }
    else{
        if(alertBox) alertBox.style.display = 'none';
        if(submitBtn){
            submitBtn.disabled = false;
            submitBtn.style.opacity = '1';
            submitBtn.style.cursor = 'pointer';
            submitBtn.innerText = "Submit Order";
        }
    }

    const hiddenInput = document.getElementById('hidden-cart-input');
    
    if(cart.length === 0){
        container.innerHTML = "<p style='text-align:center; padding: 5rem; font-size: 1.5rem'>Your cart is currently empty.</p>";
        return;
    }

    let cartHTML = `
        <div class="cart-header-row">
            <span>Product</span>
            <span style="text-align: center;">Quantity</span>
            <span style="text-align: right;">Total</span>
        </div>
        <div class="cart-list">
    `;

    let summaryText = "";

    cart.forEach((item, index) => {
        const itemTotal = (item.price * item.quantity).toFixed(2);
        cartHTML += `
            <div class="cart-item-row">
                <div class="cart-product-info">
                    <a href="productView.html?id=${item.id}"><img src="${item.image}" alt="${item.title}" loading="lazy"></a>
                    <div class="product-details">
                        <h4>${item.title}</h4>
                        <p class="unit-price">$${item.price.toFixed(2)}</p>
                    </div>
                </div>
                <div class="quantity_selector" style="margin: 0 auto;">
                    <button type="button" class="quantity_btn" onclick="updateQty(${index}, -1)">−</button>
                    <input type="number" class="quantity_input" value="${item.quantity}" onchange="handleManualInput(${index}, this.value)">
                    <button type="button" class="quantity_btn" onclick="updateQty(${index}, 1)">+</button>
                </div>
                <div class="item-total-price">
                    $${itemTotal}
                    <i class="fa-regular fa-trash-can trash-btn" onclick="removeItem(${index})" style="margin-left: 1.5rem;"></i>
                </div>
            </div>
        `;
        summaryText += `${item.title} (x${item.quantity}), `;
    });

    // Use 'let' instead of 'const' so we can add the fee
    let orderTotal = cart.reduce((sum, item) => sum + (item.price * item.quantity), 0);

    // Delivery is charged by Stripe too, so the offset has to cover it as well
    const fulfillmentEl = document.querySelector('input[name="Fulfillment"]:checked');
    const isDelivery = fulfillmentEl && fulfillmentEl.value === 'Delivery';
    const deliveryCharge = (isDelivery && deliveryFee > 0) ? deliveryFee : 0;

    /* ----------------------- Holiday Check Box -------------------------------------------
    const holidayPackCheckbox = document.getElementById('holiPack');
    if(holidayPackCheckbox && holidayPackCheckbox.checked){
        orderTotal += 1.00;
        summaryText += " + Valentine's Packaging ($1.00)";
        
        // Visual line item in the cart list
        cartHTML += `
            <div class="cart-item-row" style="border-top: 1px dashed #ccc; padding-top: 10px;">
                <div class="cart-product-info">
                    <div class="product-details">
                        <h4>Valentine's Packaging Fee</h4>
                    </div>
                </div>
                <div style="margin: 0 auto;">1</div>
                <div class="item-total-price">$1.00</div>
            </div>
        `;  
    }
    */

    // Dynamically update the offset checkbox label with the actual amount
    const offsetAmount = calculateProcessingOffset(orderTotal + deliveryCharge);
    const offsetCheckBoxLabel = document.querySelector('#offsetBox + label');
    if(offsetCheckBoxLabel) offsetCheckBoxLabel.textContent = `Would you like to contribute $${offsetAmount.toFixed(2)} to help offset the processing costs?`;

    const offsetCheckBox = document.getElementById('offsetBox');
    if(offsetCheckBox && offsetCheckBox.checked){
        orderTotal += offsetAmount;
        summaryText += " + Processing Cost Offset";
        
        // Visual line item in the cart list
        cartHTML += `
            <div class="cart-item-row" style="border-top: 1px dashed #ccc; padding-top: 10px;">
                <div class="cart-product-info">
                    <div class="product-details">
                        <h4>Processing Cost Offset</h4>
                    </div>
                </div>
                <div style="margin: 0 auto;">1</div>
                <div class="item-total-price">$${offsetAmount.toFixed(2)}</div>
            </div>
        `;  
    }

    // Add delivery fee if delivery is selected and a fee has been checked
    if(isDelivery && deliveryFee > 0){
        orderTotal += deliveryFee;
        summaryText += ` + Delivery Fee ($${deliveryFee.toFixed(2)})`;

        cartHTML += `
            <div class="cart-item-row" style="border-top: 1px dashed #ccc; padding-top: 10px;">
                <div class="cart-product-info">
                    <div class="product-details">
                        <h4>Delivery Fee</h4>
                    </div>
                </div>
                <div style="margin: 0 auto;">1</div>
                <div class="item-total-price">$${deliveryFee.toFixed(2)}</div>
            </div>
        `;
    }

    cartHTML += `
        </div> 
        <div class="cart-total-footer">
            <div class="total-label">Total:</div>
            <div class="total-amount">$${orderTotal.toFixed(2)}</div>
        </div>
    `;
    
    container.innerHTML = cartHTML;
    if(hiddenInput) hiddenInput.value = summaryText;

    const totalInput = document.getElementById('hidden-total-input');
    if (totalInput) totalInput.value = `$${orderTotal.toFixed(2)}`;
}

// Global window functions
window.updateQty = function(index, change){
    let cartData = JSON.parse(localStorage.getItem('bakery_cart'));
    if(cartData[index].quantity + change > 0){
        cartData[index].quantity += change;
        localStorage.setItem('bakery_cart', JSON.stringify(cartData));
        displayCart();
        if(typeof updateCartUI === "function") updateCartUI(); 
    }
};

window.removeItem = function(index){
    let cartData = JSON.parse(localStorage.getItem('bakery_cart'));
    cartData.splice(index, 1);
    localStorage.setItem('bakery_cart', JSON.stringify(cartData));
    displayCart();
    if(typeof updateCartUI === "function") updateCartUI();
};

window.handleManualInput = function(index, newValue){
    let cartData = JSON.parse(localStorage.getItem('bakery_cart'));
    let quantity = parseInt(newValue);
    if(isNaN(quantity) || quantity < 1) quantity = 1;
    cartData[index].quantity = quantity;
    localStorage.setItem('bakery_cart', JSON.stringify(cartData));
    displayCart();
    if(typeof updateCartUI === "function") updateCartUI();
};

function enforceDateRules(){
    const dateInput = document.getElementById('pickup-date');
    const deliveryDateInput = document.getElementById('delivery-date');
    if(!dateInput && !deliveryDateInput) return;
    displayCart();
}

document.addEventListener('DOMContentLoaded', () => {
    enforceDateRules();

    // pickup
    document.getElementById('pickup-date')?.addEventListener('change', displayCart);

    // Stripe Checkout
    const orderForm = document.getElementById('order-form');
    if (orderForm) {
        orderForm.addEventListener('submit', async (e) => {
            e.preventDefault(); // Stop the old form submit
 
            const cart = JSON.parse(localStorage.getItem('bakery_cart')) || [];
            const submitBtn = orderForm.querySelector('.submit_btn');
 
            const isDeliveryOrder = document.getElementById('fulfillment-delivery').checked;

            // If customer opted to offset processing costs, add it as a line item
            const offsetCheckBox = document.getElementById('offsetBox');
            if (offsetCheckBox && offsetCheckBox.checked) {
                const cartTotal = cart.reduce((sum, item) => sum + (item.price * item.quantity), 0);
                const deliveryCharge = isDeliveryOrder ? deliveryFee : 0; // Stripe charges on the delivery fee too
                const offsetAmount = calculateProcessingOffset(cartTotal + deliveryCharge);
                cart.push({
                    id: 'processing-offset',
                    title: 'Processing Cost Offset',
                    price: offsetAmount,
                    quantity: 1,
                    image: '',
                });
            }
 
            // Add delivery fee as its own line item, same pattern as the offset
            if (isDeliveryOrder) {
                if (deliveryFee <= 0) {
                    alert('Please check your delivery fee before submitting.');
                    submitBtn.disabled = false;
                    submitBtn.innerText = 'Submit Order';
                    return;
                }
                cart.push({
                    id: 'delivery-fee',
                    title: 'Delivery Fee',
                    price: deliveryFee,
                    quantity: 1,
                    image: '',
                });
            }

            const unit = document.getElementById('delivery-unit').value.trim();
            const fullDeliveryAddress = unit
                ? `${document.getElementById('delivery-address').value} (${unit})`
                : document.getElementById('delivery-address').value;

            // Gather the customer's order details to pass to Stripe
            const orderDetails = {
                name: orderForm.querySelector('[name="Name"]').value,
                phone: orderForm.querySelector('[name="Phone Number"]').value,
                email: document.getElementById('email-input').value,
                fulfillmentType: isDeliveryOrder ? 'Delivery' : 'Pickup',
                pickupDate: isDeliveryOrder ? '' : document.getElementById('pickup-date').value,
                pickupTime: isDeliveryOrder ? '' : document.getElementById('pickup-time').value,
                deliveryAddress: isDeliveryOrder ? fullDeliveryAddress : '',
                deliveryDate: isDeliveryOrder ? document.getElementById('delivery-date').value : '',
                deliveryTime: isDeliveryOrder ? document.getElementById('delivery-time').value : '',
                specialInstructions: document.getElementById('comments-box')?.value || 'None',
            };
 
            // Disable button to prevent double clicks
            submitBtn.disabled = true;
            submitBtn.innerText = 'Redirecting to Payment...';
 
            try {
                const response = await fetch('/.netlify/functions/create-checkout-session', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ cartItems: cart, orderDetails }),
                });
 
                const data = await response.json();
 
                if(data.url){
                    sessionStorage.setItem('bakery_last_order', JSON.stringify({ items: cart, details: orderDetails }));
                    // Redirect to Stripe's hosted checkout page
                    window.location.href = data.url;
                }
                else {
                    alert('Something went wrong. Please try again.');
                    submitBtn.disabled = false;
                    submitBtn.innerText = 'Submit Order';
                }
            }
            catch (error) {
                alert('Something went wrong. Please try again.');
                submitBtn.disabled = false;
                submitBtn.innerText = 'Submit Order';
            }
        });
    }

    // Special Instructions Logic
    const instructionsCheckbox = document.getElementById('toggle-instructions');
    const instructionsBox = document.getElementById('instructions-box');
    const commentsTextarea = document.getElementById('comments-box'); // Corrected ID

    if (instructionsCheckbox) {
        instructionsCheckbox.addEventListener('change', function() {
            if (this.checked) {
                instructionsBox.style.display = 'block';
                if (commentsTextarea) commentsTextarea.setAttribute('required', '');
            } else {
                instructionsBox.style.display = 'none';
                if (commentsTextarea) {
                    commentsTextarea.removeAttribute('required');
                    commentsTextarea.value = ''; 
                }
            }
        });
    }

    
    /* Valentine's Packaging Listener
    const valPackCheckbox = document.getElementById('valPack');
    if (valPackCheckbox) {
        valPackCheckbox.addEventListener('change', () => { displayCart(); });
        if (valPackCheckbox.checked) displayCart(); 
    }
    */

    // Processing Cost Offset Listener
    const offsetCheckbox = document.getElementById('offsetBox');
    if (offsetCheckbox) {
        offsetCheckbox.addEventListener('change', () => { displayCart(); });
    }

    // Fulfillment toggle (Pickup vs Delivery)
    const pickupRadio = document.getElementById('fulfillment-pickup');
    const deliveryRadio = document.getElementById('fulfillment-delivery');
    const pickupFields = document.getElementById('pickup-fields');
    const deliveryFields = document.getElementById('delivery-fields');
    const pickupDateInput = document.getElementById('pickup-date');
    const pickupTimeInput = document.getElementById('pickup-time');
    const deliveryDateInput = document.getElementById('delivery-date');
    const pickupWindowCheckbox = document.getElementById('pickup-window');
    const deliveryWindowCheckbox = document.getElementById('delivery-window');
    const pickupWindowWrap = document.getElementById('pickup-window-wrap');
    const deliveryWindowWrap = document.getElementById('delivery-window-wrap');

    function toggleFulfillmentMode(){
        const deliverySelected = deliveryRadio.checked;

        pickupFields.style.display = deliverySelected ? 'none' : 'contents';
        deliveryFields.style.display = deliverySelected ? 'block' : 'none';
        pickupWindowWrap.style.display = deliverySelected ? 'none' : 'grid';
        deliveryWindowWrap.style.display = deliverySelected ? 'grid' : 'none';

        pickupDateInput.required = !deliverySelected;
        pickupTimeInput.required = !deliverySelected;
        pickupWindowCheckbox.required = !deliverySelected;
        deliveryWindowCheckbox.required = deliverySelected;
        deliveryDateInput.required = deliverySelected;

        if(!deliverySelected){
            deliveryFee = 0;
            document.getElementById('hidden-delivery-fee').value = '0';
            document.getElementById('delivery-fee-result').textContent = '';
        }
        displayCart();
    }

    if(pickupRadio && deliveryRadio){
        pickupRadio.addEventListener('change', toggleFulfillmentMode);
        deliveryRadio.addEventListener('change', toggleFulfillmentMode);
    }

    // delivery
    if(deliveryDateInput){
        deliveryDateInput.addEventListener('change', displayCart);
    }

    // Check delivery fee button
    const checkDeliveryBtn = document.getElementById('check-delivery-btn');
    if(checkDeliveryBtn){
        checkDeliveryBtn.addEventListener('click', async () => {
            const address = document.getElementById('delivery-address').value.trim();
            const resultEl = document.getElementById('delivery-fee-result');

            if(!address){
                resultEl.textContent = "Please enter an address first.";
                return;
            }

            resultEl.textContent = "Checking...";
            checkDeliveryBtn.disabled = true;

            try {
                const res = await fetch('/.netlify/functions/delivery-fee', {
                    method: 'POST',
                    body: JSON.stringify({ address })
                });
                const data = await res.json();

                if(!res.ok || !data.deliverable){
                    resultEl.textContent = data.error || "Sorry, that address is outside our delivery range. Pickup is still available!";
                    deliveryFee = 0;
                }
                else{
                    deliveryFee = data.fee;
                    resultEl.textContent = `Delivery fee: $${data.fee.toFixed(2)} (${data.miles} mi away)`;
                }
            }
            catch(err){
                resultEl.textContent = "Couldn't check that address. Please try again.";
                deliveryFee = 0;
            }

            document.getElementById('hidden-delivery-fee').value = deliveryFee.toFixed(2);
            checkDeliveryBtn.disabled = false;
            displayCart();
        });
    }
});

window.addEventListener('pageshow', () => { enforceDateRules(); });