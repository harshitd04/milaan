import type { QrData } from "./checks";

/** Reads the signed QR of a GST e-invoice. The content is decoded, not verified against the IRP's signing key. */
export function parseEinvoiceQr(text: string): QrData | null {
  const body = text.split(".")[1];
  if (!body) return null;
  try {
    const bytes = Uint8Array.from(atob(body.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
    const payload = JSON.parse(new TextDecoder().decode(bytes));
    const data = typeof payload.data === "string" ? JSON.parse(payload.data) : payload.data;
    if (!data?.SellerGstin) return null;
    const dmy = String(data.DocDt ?? "").match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    return {
      sellerGstin: data.SellerGstin, buyerGstin: data.BuyerGstin, number: data.DocNo, irn: data.Irn,
      date: dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}` : String(data.DocDt ?? "").slice(0, 10) || undefined,
      total: data.TotInvVal == null ? undefined : Number(data.TotInvVal),
    };
  } catch {
    return null;
  }
}
