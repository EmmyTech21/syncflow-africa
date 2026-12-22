import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

function initAdmin() {
  if (!getApps().length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
    if (!raw) {
      throw new Error('FIREBASE_SERVICE_ACCOUNT_KEY is not configured in Vercel.');
    }
    const serviceAccount = JSON.parse(raw);
    if (serviceAccount.private_key) {
      serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, '\n');
    }
    initializeApp({
      credential: cert(serviceAccount),
    });
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    initAdmin();

    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return res.status(401).json({ error: 'Missing admin auth token.' });
    }

    const adminAuth = getAuth();
    const decoded = await adminAuth.verifyIdToken(token);
    const allowedAdmin = (
      process.env.ADMIN_EMAIL || 'admin@syncflowafrica.com'
    ).trim().toLowerCase();

    if ((decoded.email || '').toLowerCase() !== allowedAdmin) {
      return res.status(403).json({ error: 'Admin access required.' });
    }

    const body =
      typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};

    const rawEmail = String(body.email || '').trim().toLowerCase();
    const founderName = String(body.founderName || 'Founder').trim();
    const brandName = String(body.brandName || 'Your Brand').trim();
    const plan = String(body.plan || '14-Day Free Pilot').trim();

    if (!rawEmail || !rawEmail.includes('@')) {
      return res.status(400).json({ error: 'A valid merchant email is required.' });
    }

    // Create Auth user if they do not exist yet
    let userRecord;
    let isNewUser = false;
    try {
      userRecord = await adminAuth.getUserByEmail(rawEmail);
    } catch (err) {
      if (err.code === 'auth/user-not-found') {
        userRecord = await adminAuth.createUser({
          email: rawEmail,
          displayName: founderName,
          emailVerified: false,
        });
        isNewUser = true;
      } else {
        throw err;
      }
    }

    // Write or update tenant record in Firestore
    const db = getFirestore();
    await db.collection('clients').doc(userRecord.uid).set(
      {
        clientId: userRecord.uid,
        brandName,
        founderName,
        email: rawEmail,
        plan,
        status: 'active',
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    // Always strip paths (like /sf-ops-99) so merchants land on login only
    const rawOrigin = String(body.portalUrl || `https://${req.headers.host}`).trim();
    const continueObj = new URL(new URL(rawOrigin).origin);
    continueObj.searchParams.set('portal', '1');
    continueObj.searchParams.set('email', rawEmail);

    const setPasswordUrl = await adminAuth.generatePasswordResetLink(rawEmail, {
      url: continueObj.toString(),
    });

    return res.status(200).json({
      uid: userRecord.uid,
      isNewUser,
      setPasswordUrl,
      portalUrl: continueObj.toString(),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Could not invite client.' });
  }

  
}