import { buildPlayfulCertificatePdf } from "./design";
import { buildZip } from "./zip";
import { buildTemplateCertificatePdf } from "./template";

export type { CertificateRenderData, CertificateBadge } from "./render";
import type { CertificateRenderData } from "./render";

/** One finished A4 certificate as PDF bytes: the school's own template when it has one, else the playful design. */
export async function buildCertificatePdf(data: CertificateRenderData): Promise<Uint8Array> {
  if (data.template) {
    return buildTemplateCertificatePdf({
      studentName: data.studentName,
      reason: data.reason,
      points: data.points,
      rank: data.rank,
      classSize: data.classSize,
      badges: data.badges,
      issuedAt: data.template.issuedAt,
      showDate: data.template.showDate,
      logoUrl: data.logoUrl,
      info: data.template.info,
    });
  }
  return buildPlayfulCertificatePdf(data);
}

/** Turns a student's name into a safe file name (keeps Arabic and other scripts, drops characters Windows/macOS reject). */
export function safeFileName(name: string, fallback = "Certificate"): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80)
    .trim();
  return cleaned || fallback;
}

function saveBlob(bytes: Uint8Array, mime: string, fileName: string) {
  const blob = new Blob([bytes as unknown as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Downloads the certificate(s). One student → "<Student name>.pdf". Several students → a single
 * "<zipLabel>.zip" holding one "<Student name>.pdf" per student (browsers block or nag about many
 * simultaneous downloads, and a zip also works on phones/tablets).
 */
export async function downloadCertificates(
  items: CertificateRenderData[],
  zipLabel = "Certificates",
  onProgress?: (done: number, total: number) => void
): Promise<void> {
  if (items.length === 0) return;
  const used = new Map<string, number>();
  const entries: { name: string; data: Uint8Array }[] = [];

  for (let i = 0; i < items.length; i++) {
    const data = await buildCertificatePdf(items[i]);
    const base = safeFileName(items[i].studentName);
    const n = (used.get(base.toLowerCase()) ?? 0) + 1;
    used.set(base.toLowerCase(), n);
    entries.push({ name: `${n > 1 ? `${base} (${n})` : base}.pdf`, data });
    onProgress?.(i + 1, items.length);
  }

  if (entries.length === 1) saveBlob(entries[0].data, "application/pdf", entries[0].name);
  else saveBlob(buildZip(entries), "application/zip", `${safeFileName(zipLabel, "Certificates")}.zip`);
}
