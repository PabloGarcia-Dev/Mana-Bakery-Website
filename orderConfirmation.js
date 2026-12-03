// Order confirmation page: show what the customer just ordered, then clear the cart.
// orderRequests.js saves the order to sessionStorage right before sending them to Stripe.
const savedOrderText = sessionStorage.getItem('bakery_last_order');

function setText(elementId, text){
    document.getElementById(elementId).textContent = text;
}

function showElement(elementId){
    document.getElementById(elementId).hidden = false;
}

// "2026-12-24" -> "Thursday, December 24" (UTC so the day never shifts with the visitor's time zone)
function formatOrderDate(isoDate){
    const [year, month, day] = isoDate.split('-').map(Number);
    return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        timeZone: 'UTC'
    });
}

function formatMoney(amount){
    return '$' + amount.toFixed(2);
}

function renderOrder(savedOrder){
    const items = savedOrder.items || [];
    const details = savedOrder.details || {};
    const isDelivery = details.fulfillmentType === 'Delivery';

    // Greeting
    const firstName = (details.name || '').trim().split(' ')[0];
    if(firstName){
        setText('order-con-thanks', `Thank you, ${firstName}! Your payment was received successfully.`);
    }

    // Pick-up / delivery panel
    const orderDate = isDelivery ? details.deliveryDate : details.pickupDate;
    const orderTime = isDelivery ? details.deliveryTime : details.pickupTime;
    setText('order-con-fulfillment-title', isDelivery ? 'Delivery' : 'Pick-up');

    const whenParts = [];
    if(orderDate) whenParts.push(formatOrderDate(orderDate));
    if(orderTime) whenParts.push(orderTime);
    setText('order-con-when', whenParts.join(' • '));

    if(isDelivery && details.deliveryAddress){
        setText('order-con-where', details.deliveryAddress);
        showElement('order-con-where');
    }

    const instructions = (details.specialInstructions || '').trim();
    if(instructions && instructions.toLowerCase() !== 'none'){
        setText('order-con-note', `Special instructions: ${instructions}`);
        showElement('order-con-note');
    }

    // Order summary
    const itemList = document.getElementById('order-con-items');
    let orderTotal = 0;
    items.forEach(item => {
        const lineTotal = item.price * item.quantity;
        orderTotal += lineTotal;

        const row = document.createElement('li');
        const label = document.createElement('span');
        const price = document.createElement('span');
        label.textContent = item.quantity > 1 ? `${item.quantity} × ${item.title}` : item.title;
        price.textContent = formatMoney(lineTotal);
        row.append(label, price);
        itemList.appendChild(row);
    });
    setText('order-con-total', formatMoney(orderTotal));

    // Next-steps wording
    if(isDelivery){
        setText('order-con-step-confirm', "We'll reach out to confirm your delivery details.");
        setText('order-con-step-last-title', 'We Deliver');
        setText('order-con-step-last', 'Your order will arrive at your door on your chosen day.');
    }

    showElement('order-con-details');
}

if(savedOrderText){
    try{
        renderOrder(JSON.parse(savedOrderText));
    }
    catch(error){
        // If anything is off, the page just keeps the simple confirmation
        console.error('Could not show the order summary:', error);
    }
}

// Payment went through, so clear the cart. The saved order stays in sessionStorage so a refresh
// still shows the summary, and the browser drops it when the tab is closed.
localStorage.removeItem('bakery_cart');
