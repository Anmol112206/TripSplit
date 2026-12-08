// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Badge, Button, ErrorState, Modal } from './ui';

afterEach(() => {
  cleanup();
  document.body.style.overflow = '';
});

describe('Accessible UI Primitives', () => {
  it('disables Button while loading and preserves label', () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Save Changes
      </Button>,
    );
    const btn = screen.getByRole('button', { name: /save changes/i });
    expect(btn).toBeDisabled();
    fireEvent.click(btn);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('renders ErrorState with alert role and optional retry trigger', () => {
    const onRetry = vi.fn();
    render(<ErrorState message="Network timeout" onRetry={onRetry} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Network timeout');
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('renders Badge tones properly', () => {
    render(<Badge tone="teal">Verified</Badge>);
    expect(screen.getByText('Verified')).toBeInTheDocument();
  });

  it('supports Escape close, backdrop close, aria-labelledby, and scroll lock on Modal', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <>
        <button type="button">Open Trigger</button>
        <Modal open={false} onClose={onClose} title="Delete Expense">
          <input placeholder="Reason" />
        </Modal>
      </>,
    );

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    const trigger = screen.getByRole('button', { name: 'Open Trigger' });
    trigger.focus();

    rerender(
      <>
        <button type="button">Open Trigger</button>
        <Modal open onClose={onClose} title="Delete Expense">
          <input placeholder="Reason" />
          <button type="button">Confirm</button>
        </Modal>
      </>,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    const labelledId = dialog.getAttribute('aria-labelledby');
    expect(labelledId).toBeTruthy();
    expect(document.getElementById(labelledId!)?.textContent).toBe('Delete Expense');
    expect(document.body.style.overflow).toBe('hidden');

    // Escape closes modal
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    // Backdrop mousedown closes modal, panel mousedown does not
    fireEvent.mouseDown(screen.getByPlaceholderText('Reason'));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.mouseDown(dialog);
    expect(onClose).toHaveBeenCalledTimes(2);

    // Closing restores scroll lock & trigger focus
    rerender(
      <>
        <button type="button">Open Trigger</button>
        <Modal open={false} onClose={onClose} title="Delete Expense">
          <input placeholder="Reason" />
        </Modal>
      </>,
    );
    expect(document.body.style.overflow).toBe('');
    expect(document.activeElement).toBe(trigger);
  });
});
