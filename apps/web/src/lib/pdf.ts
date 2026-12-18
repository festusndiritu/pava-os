'use client';

/**
 * shared     – handed to the system share sheet; the person picked the app (WhatsApp, Mail, …)
 * downloaded – this browser or computer has no file sharing (Linux, for one), so the file was saved instead
 * cancelled  – the person closed the share sheet
 */
export type ShareResult = 'shared' | 'downloaded' | 'cancelled';

export function shareNotice(result: ShareResult, label: string): string {
  switch (result) {
    case 'shared':
      return `Shared ${label}`;
    case 'downloaded':
      return `Downloaded ${label}`;
    default:
      return '';
  }
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// The same hand-off on every device: the file goes to the system share sheet, which lists the apps the person
// has installed (the WhatsApp app included) — phones, tablets, and Windows, Mac and ChromeOS computers all have
// one. Only where the browser has no file sharing does it fall back to a download. WhatsApp Web is never opened.
async function shareFileBlob(blob: Blob, filename: string, title: string, mimeType: string): Promise<ShareResult> {
  const file = new File([blob], filename, { type: mimeType });
  const nav = navigator as Navigator & { canShare?: (data: { files: File[] }) => boolean; share?: (data: ShareData) => Promise<void> };

  if (nav.canShare?.({ files: [file] }) && nav.share) {
    try {
      await nav.share({ files: [file], title });
      return 'shared';
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return 'cancelled';
      // Anything else: fall through to the download below.
    }
  }

  download(blob, filename);
  return 'downloaded';
}

export async function sharePdfBlob(blob: Blob, filename: string, title: string): Promise<ShareResult> {
  return shareFileBlob(blob, filename, title, 'application/pdf');
}

export async function shareImageBlob(blob: Blob, filename: string, title: string): Promise<ShareResult> {
  return shareFileBlob(blob, filename, title, 'image/png');
}
