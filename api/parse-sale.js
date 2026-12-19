export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'GEMINI_API_KEY is not configured on Vercel.' });
  }

  try {
    const { text = '', imageBase64 = null, mimeType = 'image/jpeg', inventory = [] } = req.body || {};

    if (!text.trim() && !imageBase64) {
      return res.status(400).json({ error: 'Paste an order message or upload a screenshot.' });
    }

    const catalogSummary = inventory.map((item) => ({
      id: item.id,
      sku: item.sku,
      name: item.name,
      price: item.price || 0,
      stock: item.stock ?? item.quantity ?? 0,
    }));

    const prompt = `You are an inventory assistant for a Nigerian e-commerce brand.
Extract the confirmed sale details from the merchant's pasted DM text and/or screenshot and match them to the merchant's catalog below.

MERCHANT CATALOG:
${JSON.stringify(catalogSummary)}

Return ONLY valid JSON matching this exact structure:
{
  "channel": "WhatsApp" | "Instagram" | "Website" | "Walk-in",
  "customerName": "string (or 'Walk-in Customer' if unknown)",
  "items": [
    {
      "productId": "matching id from catalog or null",
      "sku": "matching sku from catalog or 'UNMATCHED'",
      "name": "matched product name",
      "qty": 1,
      "unitPrice": 0
    }
  ],
  "totalAmount": 0,
  "confidence": "high" | "medium" | "low",
  "note": "short 1-line summary or warning if a size/item was ambiguous"
}

Rules:
- Match Nigerian shorthand (e.g. '2 black tee L', 'paid to OPay', 'IG order') to the closest catalog item.
- If channel is not mentioned, default to "WhatsApp".
- Never invent a SKU that is not in the catalog; use "UNMATCHED" if unsure.

MERCHANT INPUT:
${text || '(See attached screenshot)'}`;

    const parts = [{ text: prompt }];
    if (imageBase64) {
      parts.push({
        inline_data: {
          mime_type: mimeType,
          data: imageBase64,
        },
      });
    }

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.1,
          },
        }),
      }
    );

    const data = await geminiRes.json();
    if (!geminiRes.ok) {
      return res.status(geminiRes.status).json({ error: data?.error?.message || 'Gemini API error' });
    }

    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const parsed = JSON.parse(rawText);
    return res.status(200).json(parsed);
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to parse sale' });
  }
}