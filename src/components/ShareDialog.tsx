import { useEffect, useMemo, useRef, useState } from 'react';
import type { Roster } from '../state/model';
import { buildLiveUrl } from '../sync/live/rooms';
import { buildShareUrl, copyToClipboard } from '../sync/urlAdapter';
import { Modal } from './Modal';

export interface LiveControls {
  boardRoomId: string | null;
  clubRoomId: string | null;
  /** Moves the current board into a new live room. */
  start: () => Promise<void>;
  leave: () => void;
}

interface ShareDialogProps {
  roster: Roster;
  /** Absent when the site was built without a Supabase project. */
  live?: LiveControls;
  onClose: () => void;
}

// Browsers and chat clients start truncating well before this, but a full 15-slot board
// compresses to a few hundred characters, so it's only a concern for very large boards.
const LONG_URL_THRESHOLD = 2000;

function CopyField({ url, label, autoSelect }: { url: string; label: string; autoSelect?: boolean }) {
  const [copied, setCopied] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoSelect) inputRef.current?.select();
  }, [autoSelect, url]);

  const copy = async () => {
    const ok = await copyToClipboard(url);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } else {
      inputRef.current?.select();
    }
  };

  return (
    <div className="share-row">
      <input
        ref={inputRef}
        className="share-link"
        readOnly
        value={url}
        onFocus={(event) => event.currentTarget.select()}
        aria-label={label}
      />
      <button className="btn btn-primary" onClick={copy}>
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

export function ShareDialog({ roster, live, onClose }: ShareDialogProps) {
  const url = useMemo(() => buildShareUrl(roster), [roster]);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const startLive = async () => {
    if (!live) return;
    setStarting(true);
    setError(null);
    try {
      await live.start();
    } catch {
      setError("Couldn't reach the live sync server. Check your connection and try again.");
    } finally {
      setStarting(false);
    }
  };

  return (
    <Modal
      title="Share this board"
      onClose={onClose}
      footer={
        <button className="btn btn-ghost" style={{ marginLeft: 'auto' }} onClick={onClose}>
          Close
        </button>
      }
    >
      {live && (
        <section className="share-section">
          <h3>Live link</h3>
          {live.boardRoomId ? (
            <>
              <p>
                Everyone who opens this link edits the same board, and changes show up for
                everyone straight away. There's no sign-in, so anyone with the link can edit.
                {live.clubRoomId && ' It also connects them to your shared club roster.'}
              </p>
              <CopyField
                url={buildLiveUrl({ board: live.boardRoomId, club: live.clubRoomId })}
                label="Live link"
                autoSelect
              />
              <div className="share-actions">
                <button
                  className="btn btn-sm btn-ghost"
                  onClick={() => {
                    if (
                      window.confirm(
                        'Stop syncing this board on this device? You keep a copy here, and the live board stays as it is for everyone else.',
                      )
                    ) {
                      live.leave();
                    }
                  }}
                >
                  Stop syncing on this device
                </button>
              </div>
            </>
          ) : (
            <>
              <p>
                Turn this board into a live board that several officers can edit at the same
                time. You'll get a link to hand out; anyone with it can edit.
              </p>
              <button className="btn btn-primary" onClick={startLive} disabled={starting}>
                {starting ? 'Starting...' : 'Start live board'}
              </button>
              {error && <div className="share-error">{error}</div>}
            </>
          )}
        </section>
      )}

      <section className="share-section">
        <h3>{live ? 'Snapshot link' : 'Share link'}</h3>
        <p>
          The entire board is packed into this link, so anyone who opens it sees exactly what you
          see right now. It's a snapshot rather than a live document &mdash; after you make more
          changes, share a fresh link.
        </p>
        <CopyField url={url} label="Share link" autoSelect={!live?.boardRoomId} />
        <p className="share-length">
          {url.length} characters
          {url.length > LONG_URL_THRESHOLD && ' — long enough that some chat apps may cut it off.'}
        </p>
      </section>
    </Modal>
  );
}
