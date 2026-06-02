// server.js - Complete backend for Pesapal integration
// Deploy this to Render.com

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const axios = require('axios');

const app = express();
app.use(cors());
app.use(express.json());

// ==================== CONFIGURATION ====================
// These values come from environment variables (set in Render dashboard)
const PESAPAL_URL = process.env.NODE_ENV === 'production'
    ? 'https://pay.pesapal.com/v3'
    : 'https://cybqa.pesapal.com/pesapalv3';

const CONSUMER_KEY = process.env.PESAPAL_CONSUMER_KEY;
const CONSUMER_SECRET = process.env.PESAPAL_CONSUMER_SECRET;
const CALLBACK_URL = process.env.PESAPAL_CALLBACK_URL;

// In-memory payment storage (use a real database for production)
const payments = new Map();

// ==================== HELPER FUNCTIONS ====================
function generateReference() {
    return `WIFI_${Date.now()}_${Math.random().toString(36).substr(2, 8)}`;
}

// ==================== PESAPAL API FUNCTIONS ====================
async function getPesapalToken() {
    try {
        const response = await axios.post(
            `${PESAPAL_URL}/api/Auth/RequestToken`,
            {
                consumer_key: CONSUMER_KEY,
                consumer_secret: CONSUMER_SECRET
            },
            {
                headers: { 'Content-Type': 'application/json' },
                timeout: 30000
            }
        );
        
        if (!response.data || !response.data.token) {
            throw new Error('Invalid response from Pesapal');
        }
        
        console.log('✅ Pesapal token obtained');
        return response.data.token;
    } catch (error) {
        console.error('❌ Failed to get Pesapal token:', error.response?.data || error.message);
        throw new Error('Authentication failed with Pesapal');
    }
}

async function submitOrder(phone, amount, reference, duration) {
    const token = await getPesapalToken();
    
    // Format phone number for Uganda
    let formattedPhone = phone;
    if (formattedPhone.startsWith('0')) {
        formattedPhone = '256' + formattedPhone.substring(1);
    }
    if (!formattedPhone.startsWith('256')) {
        formattedPhone = '256' + formattedPhone;
    }
    
    const orderData = {
        id: reference,
        currency: 'UGX',
        amount: amount.toString(),
        description: `Internet Access - ${duration} hours plan`,
        callback_url: `${CALLBACK_URL}/callback`,
        notification_id: null,
        billing_address: {
            phone_number: formattedPhone,
            email_address: `customer_${reference}@example.com`,
            country_code: 'UG'
        }
    };
    
    console.log(`📝 Submitting order: ${reference} - UGX ${amount} - ${duration} hrs`);
    
    const response = await axios.post(
        `${PESAPAL_URL}/api/Transactions/SubmitOrderRequest`,
        orderData,
        {
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            timeout: 30000
        }
    );
    
    console.log(`✅ Order submitted: ${response.data.order_tracking_id}`);
    
    return {
        order_tracking_id: response.data.order_tracking_id,
        redirect_url: response.data.redirect_url
    };
}

async function checkTransactionStatus(orderTrackingId) {
    const token = await getPesapalToken();
    
    const response = await axios.get(
        `${PESAPAL_URL}/api/Transactions/GetTransactionStatus?orderTrackingId=${orderTrackingId}`,
        {
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            timeout: 30000
        }
    );
    
    return response.data;
}

// ==================== API ENDPOINTS ====================

// 1. Initiate payment (called by the HTML page)
app.post('/api/initiate-payment', async (req, res) => {
    const { phone, amount, duration } = req.body;
    const reference = generateReference();
    
    console.log(`💰 Payment request: ${phone} - UGX ${amount} - ${duration} hours`);
    
    if (!phone || !amount) {
        return res.status(400).json({ 
            success: false, 
            message: 'Phone number and amount are required' 
        });
    }
    
    try {
        const result = await submitOrder(phone, amount, reference, duration);
        
        // Store payment for tracking
        payments.set(reference, {
            status: 'PENDING',
            phone: phone,
            amount: amount,
            duration: duration,
            orderTrackingId: result.order_tracking_id,
            createdAt: Date.now()
        });
        
        console.log(`✅ Payment initiated: ${reference}`);
        
        res.json({
            success: true,
            transactionRef: reference,
            orderTrackingId: result.order_tracking_id
        });
        
    } catch (error) {
        console.error('❌ Payment initiation failed:', error.message);
        res.status(500).json({
            success: false,
            message: error.message || 'Payment initiation failed'
        });
    }
});

// 2. Callback endpoint (Pesapal redirects here after payment)
app.get('/callback', async (req, res) => {
    const { OrderTrackingId, OrderMerchantReference } = req.query;
    
    console.log(`📞 Callback received: ${OrderTrackingId} for ref: ${OrderMerchantReference}`);
    
    try {
        const status = await checkTransactionStatus(OrderTrackingId);
        
        const payment = payments.get(OrderMerchantReference);
        if (payment) {
            payment.status = status.payment_status_description === 'COMPLETED' ? 'COMPLETED' : 'PENDING';
            payment.orderTrackingId = OrderTrackingId;
            payments.set(OrderMerchantReference, payment);
            console.log(`✅ Payment status updated: ${payment.status}`);
        }
        
        // Send success HTML page
        res.send(`
            <!DOCTYPE html>
            <html>
            <head>
                <title>Payment Complete - WiFi Access</title>
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <style>
                    body {
                        font-family: Arial, sans-serif;
                        background: linear-gradient(135deg, #1a1a2e 0%, #16213e 100%);
                        min-height: 100vh;
                        display: flex;
                        justify-content: center;
                        align-items: center;
                        padding: 20px;
                        margin: 0;
                    }
                    .container {
                        max-width: 500px;
                        background: #0f3460;
                        border-radius: 20px;
                        padding: 40px;
                        text-align: center;
                        color: white;
                    }
                    h1 { color: #4CAF50; font-size: 32px; margin-bottom: 20px; }
                    p { font-size: 18px; margin-bottom: 30px; line-height: 1.5; }
                    .success-icon { font-size: 64px; margin-bottom: 20px; }
                    button {
                        background: #4CAF50;
                        color: white;
                        border: none;
                        padding: 14px 30px;
                        border-radius: 10px;
                        font-size: 16px;
                        cursor: pointer;
                    }
                    button:hover { background: #45a049; }
                </style>
            </head>
            <body>
                <div class="container">
                    <div class="success-icon">✅</div>
                    <h1>Payment Successful!</h1>
                    <p>Your internet access has been activated.<br>
                    You may close this window and continue browsing.</p>
                    <button onclick="window.close()">Close Window</button>
                </div>
                <script>
                    setTimeout(() => { window.close(); }, 5000);
                </script>
            </body>
            </html>
        `);
        
    } catch (error) {
        console.error('❌ Callback error:', error.message);
        res.send(`
            <html>
            <body style="text-align:center;padding:50px;font-family:Arial;">
                <h1 style="color:#f44336;">Payment Error</h1>
                <p>Something went wrong. Please contact support.</p>
            </body>
            </html>
        `);
    }
});

// 3. Status endpoint (HTML page polls this)
app.get('/api/status', (req, res) => {
    const { ref } = req.query;
    const payment = payments.get(ref);
    
    if (!payment) {
        return res.json({ 
            paid: false, 
            status: 'NOT_FOUND',
            message: 'Transaction not found'
        });
    }
    
    res.json({
        paid: payment.status === 'COMPLETED',
        status: payment.status,
        amount: payment.amount,
        duration: payment.duration
    });
});

// 4. Health check endpoint (for Render monitoring)
app.get('/health', (req, res) => {
    res.json({ 
        status: 'healthy', 
        timestamp: new Date().toISOString(),
        payments_count: payments.size
    });
});

// 5. Test endpoint (for development)
app.get('/api/test', (req, res) => {
    res.json({
        message: 'Backend is running',
        environment: process.env.NODE_ENV || 'development',
        pesapal_url: PESAPAL_URL,
        callback_url: CALLBACK_URL
    });
});

// Clean up expired pending payments (older than 10 minutes)
setInterval(() => {
    const now = Date.now();
    let cleaned = 0;
    for (const [ref, payment] of payments.entries()) {
        if (payment.status === 'PENDING' && now - payment.createdAt > 10 * 60 * 1000) {
            payments.delete(ref);
            cleaned++;
        }
    }
    if (cleaned > 0) console.log(`🧹 Cleaned up ${cleaned} expired payment records`);
}, 60 * 60 * 1000);

// ==================== START SERVER ====================
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`\n🚀 =========================================`);
    console.log(`   Pesapal Paywall Backend Running`);
    console.log(`   Port: ${PORT}`);
    console.log(`   Environment: ${process.env.NODE_ENV || 'development'}`);
    console.log(`   Pesapal URL: ${PESAPAL_URL}`);
    console.log(`   Callback URL: ${CALLBACK_URL}/callback`);
    console.log(`=========================================\n`);
});