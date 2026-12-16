import { Modal } from './Modal.jsx';

export function ConfirmModal({
  isOpen,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  confirmVariant = 'danger',
  busy = false,
  onConfirm,
  onCancel
}) {
  const btnClass = confirmVariant === 'primary' ? 'btn btn-primary' : 'btn btn-danger';

  return (
    <Modal
      isOpen={isOpen}
      title={title}
      onClose={onCancel}
      disableClose={busy}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
          <button type="button" className={btnClass} onClick={onConfirm} disabled={busy}>
            {busy ? 'Processing...' : confirmLabel}
          </button>
        </>
      }
    >
      <p className="text-sm text-muted" style={{ lineHeight: 1.6 }}>
        {message}
      </p>
    </Modal>
  );
}
