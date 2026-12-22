import crypto from 'node:crypto';

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts = null;
let certsExpiresAt = 0;

function getServiceAccount() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!raw) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_KEY is not configured in Vercel.');
  }
  const sa = JSON.parse(raw);
  if (!sa.project_id || !sa.client_email || !sa.private_key) {
    throw new Error(
      'FIREBASE_SERVICE_ACCOUNT_KEY is missing project_id, client_email, or private_key.'
    );
  }
  sa.private_key = sa.private_key.replace(/\\n/g, '\n');
  return sa;
}

function toBase64Url(input) {
  return Buffer.from(input).toString('base64url');
}

async function getFirebasePublicCerts(forceRefresh = false) {
  if (!forceRefresh && cachedCerts && Date.now() < certsExpiresAt) {
    return cachedCerts;
  }
  const res = await fetch(GOOGLE_CERTS_URL);
  if (!res.ok) {
    throw new Error(`Could not fetch Google public certs (${res.status}).`);
  }
  const certs = await res.json();
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000;
  cachedCerts = certs;
  certsExpiresAt = Date.now() + Math.max(maxAgeMs, 60 * 1000);
  return certs;
}

async function verifyFirebaseIdToken(idToken, projectId) {
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid ID token format.');
  }
  const [headerB64, payloadB64, signatureB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));

  if (header.alg !== 'RS256' || typeof header.kid !== 'string') {
    throw new Error('Invalid ID token header.');
  }

  let certs = await getFirebasePublicCerts(false);
  let certPem = certs[header.kid];
  if (!certPem) {
    certs = await getFirebasePublicCerts(true);
    certPem = certs[header.kid];
  }
  if (!certPem) {
    throw new Error('Signing certificate not found for ID token.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const validSignature = verifier.verify(certPem, Buffer.from(signatureB64, 'base64url'));
  if (!validSignature) {
    throw new Error('Invalid ID token signature.');
  }

  const now = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= now) {
    throw new Error('ID token has expired. Sign out and sign back in.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > now + 60) {
    throw new Error('ID token issued-at time is invalid.');
  }
  if (payload.auth_time && payload.auth_time > now + 60) {
    throw new Error('ID token auth_time is invalid.');
  }
  if (payload.aud !== projectId) {
    throw new Error('ID token project mismatch.');
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('ID token issuer mismatch.');
  }
  if (typeof payload.sub !== 'string' || !payload.sub) {
    throw new Error('ID token subject is missing.');
  }

  return payload;
}

async function getGoogleAccessToken(sa) {
  const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const now = Math.floor(Date.now() / 1000);

  const header = toBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = toBase64Url(
    JSON.stringify({
      iss: sa.client_email,
      scope:
        'https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/datastore',
      aud: tokenUri,
      iat: now,
      exp: now + 3600,
    })
  );

  const signingInput = `${header}.${claims}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = signer.sign(sa.private_key).toString('base64url');

  const res = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${signingInput}.${signature}`,
    }),
  });

  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(
      data.error_description || data.error || 'Could not obtain Google access token.'
    );
  }
  return data.access_token;
}

async function findOrCreateUser({ projectId, accessToken, email, founderName }) {
  const base = `https://identitytoolkit.googleapis.com/v1/projects/${projectId}`;
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${accessToken}`,
  };

  const lookupRes = await fetch(`${base}/accounts:lookup`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ email: [email] }),
  });
  const lookupData = await lookupRes.json();
  if (!lookupRes.ok) {
    throw new Error(lookupData?.error?.message || 'Could not look up merchant account.');
  }

  if (lookupData.users && lookupData.users.length > 0) {
    return { uid: lookupData.users[0].localId, isNewUser: false };
  }

  // Random throwaway password satisfies strict policies; merchant replaces it via setup link
  const randomPassword = `Aa1!${crypto.randomBytes(16).toString('hex')}`;
  const createRes = await fetch(`${base}/accounts`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      email,
      password: randomPassword,
      displayName: founderName,
      emailVerified: false,
    }),
  });
  const createData = await createRes.json();
  if (!createRes.ok || !createData.localId) {
    throw new Error(createData?.error?.message || 'Could not create merchant account.');
  }

  return { uid: createData.localId, isNewUser: true };
}

async function upsertClientDoc({ projectId, accessToken, uid, brandName, founderName, email, plan }) {
  const fieldsToMerge = [
    'clientId',
    'brandName',
    'founderName',
    'email',
    'plan',
    'status',
    'updatedAt',
  ];
  const maskQuery = fieldsToMerge
    .map((f) => `updateMask.fieldPaths=${encodeURIComponent(f)}`)
    .join('&');

  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/clients/${encodeURIComponent(
    uid
  )}?${maskQuery}`;

  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      fields: {
        clientId: { stringValue: uid },
        brandName: { stringValue: brandName },
        founderName: { stringValue: founderName },
        email: { stringValue: email },
        plan: { stringValue: plan },
        status: { stringValue: 'active' },
        updatedAt: { timestampValue: new Date().toISOString() },
      },
    }),
  });

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData?.error?.message || 'Could not write Firestore client profile.');
  }
}

async function generatePasswordSetupLink({ projectId, accessToken, email, continueUrl }) {
  const url = `https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:sendOobCode`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      requestType: 'PASSWORD_RESET',
      email,
      continueUrl,
      returnOobLink: true,
    }),
  });

  const data = await res.json();
  if (!res.ok || !data.oobLink) {
    throw new Error(data?.error?.message || 'Could not generate password setup link.');
  }
  return data.oobLink;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const sa = getServiceAccount();
    const projectId = sa.project_id;

    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return res.status(401).json({ error: 'Missing admin auth token.' });
    }

    let decoded;
    try {
      decoded = await verifyFirebaseIdToken(token, projectId);
    } catch (authErr) {
      return res.status(401).json({ error: authErr.message || 'Invalid admin token.' });
    }

    const allowedAdmin = (process.env.ADMIN_EMAIL || 'admin@syncflowafrica.com')
      .trim()
      .toLowerCase();
    if ((decoded.email || '').toLowerCase() !== allowedAdmin) {
      return res.status(403).json({ error: 'Admin access required.' });
    }

    let body = {};
    if (typeof req.body === 'string') {
      body = req.body ? JSON.parse(req.body) : {};
    } else if (req.body && typeof req.body === 'object') {
      body = req.body;
    }

    const rawEmail = String(body.email || '').trim().toLowerCase();
    const founderName = String(body.founderName || 'Founder').trim();
    const brandName = String(body.brandName || 'Your Brand').trim();
    const plan = String(body.plan || '14-Day Free Pilot').trim();

    if (!rawEmail || !rawEmail.includes('@')) {
      return res.status(400).json({ error: 'A valid merchant email is required.' });
    }

    const accessToken = await getGoogleAccessToken(sa);
    const { uid, isNewUser } = await findOrCreateUser({
      projectId,
      accessToken,
      email: rawEmail,
      founderName,
    });

    await upsertClientDoc({
      projectId,
      accessToken,
      uid,
      brandName,
      founderName,
      email: rawEmail,
      plan,
    });

    // Always strip paths (like /sf-ops-99) so merchants land on login only
    const fallbackOrigin = `https://${req.headers.host}`;
    const rawOrigin = String(body.portalUrl || fallbackOrigin).trim();
    let safeOrigin = fallbackOrigin;
    try {
      safeOrigin = new URL(rawOrigin).origin;
    } catch {
      safeOrigin = fallbackOrigin;
    }

    const continueObj = new URL(safeOrigin);
    continueObj.searchParams.set('portal', '1');
    continueObj.searchParams.set('email', rawEmail);

    const setPasswordUrl = await generatePasswordSetupLink({
      projectId,
      accessToken,
      email: rawEmail,
      continueUrl: continueObj.toString(),
    });

    return res.status(200).json({
      uid,
      isNewUser,
      setPasswordUrl,
      portalUrl: continueObj.toString(),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Could not invite client.' });
  }
}