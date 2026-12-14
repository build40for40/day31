import { useEffect, useState } from 'react';
import { defaultMemoryClient, type MemoryClient, type MemoryPage } from '../lib/memory/client';

interface MemoryDrawerProps {
  open: boolean;
  onClose: () => void;
  onWiped: () => void;
  memoryClient?: MemoryClient;
}

export function MemoryDrawer({
  open,
  onClose,
  onWiped,
  memoryClient = defaultMemoryClient,
}: MemoryDrawerProps) {
  const [pages, setPages] = useState<MemoryPage[]>([]);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [draftBody, setDraftBody] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    memoryClient.getMemory().then((overview) => {
      if (!active) return;
      const visible = overview.pages.filter((p) => !p.path.endsWith('/log.md') && !p.path.endsWith('/SCHEMA.md'));
      const list = visible.length ? visible : overview.pages;
      setPages(list);
      if (list.length) {
        setSelectedPath(list[0].path);
        setDraftBody(list[0].body);
      }
      setIsEditing(false);
      setConfirmWipe(false);
      setStatusMessage(null);
    });
    return () => {
      active = false;
    };
  }, [open, memoryClient]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const activePage = pages.find((p) => p.path === selectedPath) ?? pages[0] ?? null;

  const handleSelect = (page: MemoryPage) => {
    setSelectedPath(page.path);
    setDraftBody(page.body);
    setIsEditing(false);
    setStatusMessage(null);
  };

  const handleSave = async () => {
    if (!activePage) return;
    await memoryClient.editPage(activePage.path, draftBody);
    setPages((prev) => prev.map((p) => (p.path === activePage.path ? { ...p, body: draftBody } : p)));
    setIsEditing(false);
    setStatusMessage('Saved.');
  };

  const handleWipe = async () => {
    await memoryClient.wipeAll();
    setConfirmWipe(false);
    onWiped();
    onClose();
  };

  return (
    <aside className="memory-drawer" role="dialog" aria-label="What Still remembers">
      <div className="memory-drawer__header">
        <p className="eyebrow">What Still remembers</p>
        <button type="button" className="mirror-action mirror-action--ghost" onClick={onClose}>
          Close
        </button>
      </div>

      {pages.length > 1 && (
        <div className="memory-drawer__tabs" role="tablist">
          {pages.map((page) => {
            const label = page.path.replace(/^wiki\//, '').replace(/\.md$/, '');
            return (
              <button
                key={page.path}
                type="button"
                role="tab"
                aria-selected={activePage?.path === page.path}
                className={`period-tab ${activePage?.path === page.path ? 'is-active' : ''}`}
                onClick={() => handleSelect(page)}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}

      <div className="memory-drawer__body">
        {!activePage ? (
          <p className="rail-copy rail-copy--muted">Nothing saved yet.</p>
        ) : isEditing ? (
          <textarea
            className="journal-note-input memory-drawer__editor"
            value={draftBody}
            onChange={(e) => setDraftBody(e.target.value)}
            rows={8}
            aria-label="Edit memory note"
          />
        ) : (
          <pre className="memory-drawer__content">{activePage.body}</pre>
        )}
      </div>

      {statusMessage && <p className="rail-copy rail-copy--muted">{statusMessage}</p>}

      <div className="memory-drawer__footer">
        {activePage &&
          (isEditing ? (
            <div className="memory-drawer__actions">
              <button type="button" className="mirror-action mirror-action--primary" onClick={handleSave}>
                Save note
              </button>
              <button
                type="button"
                className="mirror-action mirror-action--ghost"
                onClick={() => {
                  setDraftBody(activePage.body);
                  setIsEditing(false);
                }}
              >
                Cancel
              </button>
            </div>
          ) : (
            <button type="button" className="mirror-action mirror-action--ghost" onClick={() => setIsEditing(true)}>
              Edit note
            </button>
          ))}

        {!confirmWipe ? (
          <button type="button" className="mirror-action mirror-action--ghost" onClick={() => setConfirmWipe(true)}>
            Forget everything
          </button>
        ) : (
          <div className="memory-drawer__actions">
            <button type="button" className="mirror-action mirror-action--primary" onClick={handleWipe}>
              Confirm wipe
            </button>
            <button type="button" className="mirror-action mirror-action--ghost" onClick={() => setConfirmWipe(false)}>
              Keep
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
