export async function generateRestockMessage({
  brandName,
  productName,
  sku,
  currentStock,
  reorderQty = 30,
  supplierName = 'Supplier',
  warehouseName = 'Main Warehouse',
}) {
  const apiKey = import.meta.env.VITE_GEMINI_API_KEY;

  const fallbackDraft = `Hello ${supplierName}, this is ${brandName}. Our "${productName}" (SKU: ${sku}) is running low at our ${warehouseName} (${currentStock} units left). Please confirm availability and unit price for a restock of ${reorderQty} units for delivery to Lagos this week. Thank you!`;

  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    return { text: fallbackDraft, source: 'template' };
  }

  try {
    const prompt = `Write a concise, polite, ready-to-send WhatsApp restock message from a Nigerian e-commerce brand named "${brandName}" to their supplier "${supplierName}".
Product: ${productName} (SKU: ${sku})
Warehouse: ${warehouseName}
Remaining Stock: ${currentStock} units
Requested Restock Quantity: ${reorderQty} units
Keep it under 65 words, warm, professional, and direct. No subject line, just the WhatsApp message text.`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
        }),
      }
    );

    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
    const data = await res.json();
    const generated = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    return { text: generated || fallbackDraft, source: 'gemini' };
  } catch (err) {
    console.warn('Gemini fallback triggered:', err);
    return { text: fallbackDraft, source: 'template' };
  }
}

export function exportToCSV(filename, rows) {
  if (!rows || !rows.length) return;
  const headers = Object.keys(rows[0]);
  const csvContent = [
    headers.join(','),
    ...rows.map((row) =>
      headers
        .map((h) => `"${String(row[h] ?? '').replace(/"/g, '""')}"`)
        .join(',')
    ),
  ].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function formatNaira(amount) {
  return '₦' + Number(amount || 0).toLocaleString('en-NG');
}
