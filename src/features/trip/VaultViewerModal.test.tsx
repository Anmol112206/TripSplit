// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dataService, type AppUser } from '../../lib/dataService';
import type { VaultAttachment } from '../../types/domain';
import { VaultViewerModal } from './VaultViewerModal';

const user: AppUser = {
  id: 'u-1',
  displayName: 'Aman',
  isAnonymous: true,
  mode: 'sandbox',
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('VaultViewerModal URL safety', () => {
  it('blocks unsafe javascript: URLs and renders validated https:// signed URLs', async () => {
    const attachment: VaultAttachment = {
      id: 'att-1',
      tripId: 't1',
      stopId: null,
      legId: null,
      title: 'Hotel Voucher',
      kind: 'file',
      textContent: null,
      storagePath: 't1/voucher.png',
      mimeType: 'image/png',
      sizeBytes: 1200,
      uploadedByMemberId: 'm1',
      allowedMemberIds: null,
      createdAt: '2026-12-08T00:00:00Z',
    };

    vi.spyOn(dataService, 'getVaultFileUrl').mockResolvedValueOnce('javascript:alert(1)');
    const { rerender } = render(
      <VaultViewerModal
        user={user}
        tripId="t1"
        attachment={attachment}
        onClose={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.queryByAltText('Hotel Voucher')).not.toBeInTheDocument();
    });

    vi.spyOn(dataService, 'getVaultFileUrl').mockResolvedValue(
      'https://phzwjqjxraqarclzkwya.supabase.co/storage/v1/object/sign/trip-vault/voucher.png',
    );

    rerender(
      <VaultViewerModal
        user={user}
        tripId="t1"
        attachment={{ ...attachment, id: 'att-2' }}
        onClose={vi.fn()}
      />,
    );

    const img = await screen.findByAltText('Hotel Voucher');
    expect(img).toHaveAttribute(
      'src',
      'https://phzwjqjxraqarclzkwya.supabase.co/storage/v1/object/sign/trip-vault/voucher.png',
    );
  });
});
