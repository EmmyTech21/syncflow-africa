/**
 * SyncFlow Africa v2 — Firebase Cloud Functions
 * Includes:
 * 1. Shopify Real-Time Order Webhook
 * 2. Paystack Subscription Webhook
 * 3. Automatic Client Welcome Email (Firestore Trigger + HTTP Endpoint)
 *
 * Setup SMTP secrets before deploying:
 * firebase functions:secrets:set SMTP_USER
 * firebase functions:secrets:set SMTP_PASS
 * firebase deploy --only functions
 */
const { onRequest } = require('firebase-functions/v2/https');
const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const admin = require('firebase-admin');
const nodemailer = require('nodemailer');

admin.initializeApp();
const db = admin.firestore();

function getMailTransporter() {
  return nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
}

function buildHtmlWelcomeEmail({ brandName, founderName, plan, portalUrl }) {
  return `
    <div style="font-family:Inter,Arial,sans-serif;background:#020617;color:#f8fafc;padding:32px;border-radius:16px;max-width:560px;margin:auto;">
      <div style="background:#10b981;color:#020617;display:inline-block;padding:6px 12px;border-radius:8px;font-weight:800;font-size:13px;">
        SYNCFLOW AFRICA
      </div>
      <h2 style="margin-top:20px;color:#ffffff;">Welcome aboard, ${founderName || 'Founder'}!</h2>
      <p style="color:#cbd5e1;line-height:1.6;">
        Your real-time inventory workspace for <strong>${brandName}</strong> (${plan || 'Pilot'}) is now live and connected.
      </p>
      <div style="background:#0f172a;border:1px solid #1e293b;padding:16px;border-radius:12px;margin:20px 0;">
        <p style="margin:0 0 8px 0;font-weight:700;color:#34d399;">Next Steps:</p>
        <ol style="margin:0;padding-left:18px;color:#cbd5e1;line-height:1.7;">
          <li>Log in to your Merchant Portal using your work email.</li>
          <li>Review your warehouses and live SKU stock levels.</li>
          <li>Start syncing Shopify & WhatsApp orders automatically.</li>
        </ol>
      </div>
      <a href="${portalUrl || 'https://syncflowafrica.com'}"
         style="display:inline-block;background:#10b981;color:#020617;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:10px;">
        Open Client Portal →
      </a>
      <p style="margin-top:24px;font-size:12px;color:#64748b;">
        Need help? Reply directly to this email and our Lagos onboarding team will jump in.
      </p>
    </div>
  `;
}

// 1. AUTOMATIC EMAIL TRIGGER: Fires the instant a client is added to Firestore `clients`
exports.onClientConnected = onDocumentCreated('clients/{clientId}', async (event) => {
  const client = event.data?.data();
  if (!client?.email || !process.env.SMTP_USER || !process.env.SMTP_PASS) return;

  const transporter = getMailTransporter();
  await transporter.sendMail({
    from: `"SyncFlow Africa" <${process.env.SMTP_USER}>`,
    to: client.email,
    subject: `Welcome to SyncFlow Africa — Your ${client.brandName} Workspace is Live!`,
    html: buildHtmlWelcomeEmail({
      brandName: client.brandName,
      founderName: client.founderName,
      plan: client.plan,
      portalUrl: 'https://syncflowafrica.com',
    }),
  });
});

// 2. HTTP Endpoint for manual/instant Welcome Email dispatch from Admin Console
exports.sendWelcomeEmail = onRequest({ cors: true }, async (req, res) => {
  try {
    const { to, brandName, founderName, plan, portalUrl } = req.body || {};
    if (!to || !brandName) return res.status(400).json({ error: 'Missing recipient or brandName' });

    const transporter = getMailTransporter();
    await transporter.sendMail({
      from: `"SyncFlow Africa" <${process.env.SMTP_USER}>`,
      to,
      subject: `Welcome to SyncFlow Africa — Your ${brandName} Workspace is Live!`,
      html: buildHtmlWelcomeEmail({ brandName, founderName, plan, portalUrl }),
    });
    return res.status(200).json({ sent: true });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Email failed to send' });
  }
});

// 3. Shopify Order Creation Webhook -> Deducts Stock in Real Time
exports.shopifyOrderWebhook = onRequest(async (req, res) => {
  try {
    const clientId = req.query.clientId;
    const lineItems = req.body?.line_items || [];
    if (!clientId || !lineItems.length) {
      return res.status(400).json({ error: 'Missing clientId or line_items' });
    }
    for (const item of lineItems) {
      const sku = item.sku;
      const qty = Number(item.quantity || 1);
      if (!sku) continue;
      const snap = await db
        .collection('inventory')
        .where('clientId', '==', clientId)
        .where('sku', '==', sku)
        .limit(1)
        .get();
      if (!snap.empty) {
        const currentStock = Number(snap.docs[0].data().stock || 0);
        await snap.docs[0].ref.update({ stock: Math.max(0, currentStock - qty) });
      }
    }
    return res.status(200).json({ status: 'synced' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Webhook processing failed' });
  }
});

// 4. Paystack Subscription Webhook -> Auto-Activates Merchant Plan
exports.paystackWebhook = onRequest(async (req, res) => {
  const event = req.body;
  if (event?.event === 'charge.success') {
    const email = event.data?.customer?.email;
    const amountNaira = (event.data?.amount || 0) / 100;
    if (email) {
      const snap = await db.collection('clients').where('email', '==', email).limit(1).get();
      if (!snap.empty) {
        await snap.docs[0].ref.update({
          status: 'Active',
          mrr: amountNaira,
          lastPaidAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
    }
  }
  return res.status(200).send('OK');
});
