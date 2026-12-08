import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { Button, ErrorState, Modal } from '../../components/ui';
import { dataService, type AppUser } from '../../lib/dataService';
import type { VaultAttachment } from '../../types/domain';

function isSafePreviewUrl(value: string | null): value is string {
  if (!value) return false;
  return value.startsWith('https://') || value.startsWith('blob:') || value.startsWith('data:image/');
}

/**
 * Large Gate-View Modal for Ticket & Booking Vault items (shared by Route & Group tabs).
 */
export function VaultViewerModal({
  user,
  tripId,
  attachment,
  onClose,
}: {
  user: AppUser;
  tripId: string;
  attachment: VaultAttachment | null;
  onClose: () => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setUrl(null);
      setDownloadUrl(null);
      setErr(null);
      if (!attachment || attachment.kind !== 'file' || !attachment.storagePath) return;
      try {
        const dlName = attachment.storagePath.split('/').pop() || attachment.title;
        const [signedView, signedDl] = await Promise.all([
          dataService.getVaultFileUrl(user, tripId, attachment.storagePath),
          dataService.getVaultFileUrl(user, tripId, attachment.storagePath, dlName),
        ]);
        if (active) {
          setUrl(isSafePreviewUrl(signedView) ? signedView : null);
          setDownloadUrl(isSafePreviewUrl(signedDl) ? signedDl : null);
        }
      } catch (e) {
        if (active) setErr(e instanceof Error ? e.message : 'Failed to load file.');
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [attachment, tripId, user]);

  return (
    <Modal
      open={Boolean(attachment)}
      onClose={onClose}
      title={attachment?.title ?? 'Booking'}
    >
      {attachment && (
        <div className="space-y-4">
          {err && <ErrorState message={err} />}
          {attachment.kind === 'text' ? (
            <div className="space-y-3">
              <div className="rounded-2xl border-2 border-teal-600 bg-teal-50 p-4 font-mono text-base font-bold text-slate-900 select-all">
                {attachment.textContent}
              </div>
              <Button
                variant="outline"
                className="w-full"
                onClick={() => {
                  const blob = new Blob([attachment.textContent ?? attachment.title], {
                    type: 'text/plain;charset=utf-8',
                  });
                  const blobUrl = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = blobUrl;
                  a.download = `${attachment.title.replace(/[^a-z0-9._-]+/gi, '_')}.txt`;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  URL.revokeObjectURL(blobUrl);
                }}
              >
                <Download className="h-4 w-4" />
                Download Booking Note (.txt)
              </Button>
            </div>
          ) : url ? (
            <div className="space-y-3">
              {attachment.mimeType?.startsWith('image/') ? (
                <img
                  src={url}
                  alt={attachment.title}
                  className="max-h-[60vh] w-full rounded-xl border border-slate-200 bg-slate-50 object-contain"
                />
              ) : (
                <iframe
                  title={attachment.title}
                  src={url}
                  className="h-80 w-full rounded-xl border border-slate-200 bg-white"
                />
              )}
              <a
                href={downloadUrl ?? url}
                download={attachment.title.replace(/[^a-z0-9._-]+/gi, '_')}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-teal-600 via-emerald-600 to-cyan-600 px-4 text-sm font-bold text-white shadow-md shadow-teal-500/20 hover:brightness-110"
              >
                <Download className="h-4 w-4" />
                Download for Offline Access
              </a>
            </div>
          ) : (
            !err && <p className="text-sm text-slate-500">Generating short-lived link…</p>
          )}
        </div>
      )}
    </Modal>
  );
}
