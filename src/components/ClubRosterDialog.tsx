import { useMemo, useRef, useState } from 'react';
import { LANE_TAGS, displayName, type Catalog } from '../data/catalog';
import { makeMember, memberKey, useClub, type ClubMember, type ClubStore } from '../state/club';
import type { ConflictMap } from '../state/conflicts';
import { buildLiveUrl } from '../sync/live/rooms';
import { copyToClipboard } from '../sync/urlAdapter';
import { Modal } from './Modal';
import { Portrait } from './Portrait';
import { UmaPicker } from './UmaPicker';

export interface ClubLiveControls {
  roomId: string | null;
  /** The roster is shared because it belongs to the live board, so it can't be unshared alone. */
  linkedToBoard: boolean;
  start: () => Promise<void>;
  leave: () => void;
}

interface ClubRosterDialogProps {
  club: ClubStore;
  /** Absent when the site was built without a Supabase project. */
  live?: ClubLiveControls;
  catalog: Catalog;
  /** Names currently on the board, to show who's already slotted in. */
  namesOnBoard: Set<string>;
  onClose: () => void;
}

const NO_CONFLICTS: ConflictMap = { claims: new Map(), maybes: new Map(), otherRounds: new Map() };

export function ClubRosterDialog({ club, live, catalog, namesOnBoard, onClose }: ClubRosterDialogProps) {
  const members = useClub(club);
  const [query, setQuery] = useState('');
  const [favoritesFor, setFavoritesFor] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = needle
      ? members.filter(
          (member) =>
            member.name.toLowerCase().includes(needle) ||
            member.notes.toLowerCase().includes(needle) ||
            member.likes.some((tag) => tag.toLowerCase() === needle),
        )
      : members;
    return [...list].sort((a, b) =>
      // Keep blank (just added) entries at the bottom where the user is typing.
      !a.name.trim() ? 1 : !b.name.trim() ? -1 : a.name.localeCompare(b.name),
    );
  }, [members, query]);

  const favoritesMember = members.find((member) => member.id === favoritesFor) ?? null;

  const exportList = () => {
    const blob = new Blob([club.exportJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'club-roster.json';
    link.click();
    URL.revokeObjectURL(url);
  };

  const importList = async (file: File) => {
    const count = club.importJson(await file.text());
    setMessage(
      count == null
        ? "That file isn't a club roster export."
        : `Imported ${count} ${count === 1 ? 'member' : 'members'}. Existing names were updated.`,
    );
  };

  const [starting, setStarting] = useState(false);
  const startLive = async () => {
    if (!live) return;
    setStarting(true);
    try {
      await live.start();
      setMessage(null);
    } catch {
      setMessage("Couldn't reach the live sync server. Try again in a moment.");
    } finally {
      setStarting(false);
    }
  };

  const liveStrip = live && (
    <div className="club-live">
      {live.roomId ? (
        <>
          <span>Shared live. Send officers this link:</span>
          <input
            className="share-link"
            readOnly
            value={buildLiveUrl({ board: null, club: live.roomId })}
            onFocus={(event) => event.currentTarget.select()}
            aria-label="Club roster link"
          />
          <button
            className="btn btn-sm"
            onClick={() => void copyToClipboard(buildLiveUrl({ board: null, club: live.roomId }))}
          >
            Copy
          </button>
          {live.linkedToBoard ? (
            <span>Shared with everyone on the live board.</span>
          ) : (
            <button
              className="btn btn-sm btn-ghost"
              onClick={() => {
                if (
                  window.confirm('Stop syncing the club roster on this device? You keep a copy here.')
                ) {
                  live.leave();
                }
              }}
            >
              Stop syncing
            </button>
          )}
        </>
      ) : (
        <>
          <span>Share this list with other officers so everyone edits the same roster.</span>
          <button className="btn btn-sm" onClick={startLive} disabled={starting}>
            {starting ? 'Starting...' : 'Share live'}
          </button>
        </>
      )}
    </div>
  );

  const toolbar = (
    <>
    {liveStrip}
    <div className="search-row">
      <input
        className="search-input"
        placeholder="Search names, notes, or a category like Mile..."
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <button
        className="btn btn-primary"
        onClick={() => {
          setQuery('');
          club.add(makeMember());
        }}
      >
        + Add member
      </button>
    </div>
    </>
  );

  const footer = (
    <>
      <button className="btn btn-sm" onClick={exportList} disabled={members.length === 0}>
        Export
      </button>
      <button className="btn btn-sm" onClick={() => fileRef.current?.click()}>
        Import
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void importList(file);
          event.target.value = '';
        }}
      />
      <span style={{ fontSize: 13, color: 'var(--text-dim)' }}>
        {message ?? `${members.length} ${members.length === 1 ? 'member' : 'members'}`}
      </span>
      <button className="btn btn-primary" style={{ marginLeft: 'auto' }} onClick={onClose}>
        Done
      </button>
    </>
  );

  return (
    <>
      <Modal
        wide
        title={
          <>
            Club roster
            <span className="modal-sub">
              {live?.roomId
                ? ' · shared live with other officers'
                : ' · saved on this device, kept between clashes'}
            </span>
          </>
        }
        onClose={favoritesFor ? () => setFavoritesFor(null) : onClose}
        toolbar={toolbar}
        footer={footer}
      >
        {members.length === 0 ? (
          <div className="empty-state">
            No members yet. Add the people in your club along with what they like to run. Their
            names then autocomplete on the board, and their favourites show first when picking.
          </div>
        ) : visible.length === 0 ? (
          <div className="empty-state">Nobody matches that search.</div>
        ) : (
          <div className="member-list">
            {visible.map((member) => (
              <MemberRow
                key={member.id}
                member={member}
                catalog={catalog}
                onBoard={namesOnBoard.has(memberKey(member.name))}
                onChange={(patch) => club.update(member.id, patch)}
                onRemove={() => {
                  if (
                    !member.name.trim() ||
                    window.confirm(`Remove ${member.name} from the club roster?`)
                  ) {
                    club.remove(member.id);
                  }
                }}
                onEditFavorites={() => setFavoritesFor(member.id)}
              />
            ))}
          </div>
        )}
      </Modal>

      {favoritesMember && (
        <UmaPicker
          catalog={catalog}
          conflicts={NO_CONFLICTS}
          slotId=""
          slotLabel={favoritesMember.name || 'member'}
          selected={favoritesMember.favorites}
          title={`Favourites for ${favoritesMember.name.trim() || 'this member'}`}
          summary={`${favoritesMember.favorites.length} favourites`}
          onToggle={(cardId) =>
            club.update(favoritesMember.id, {
              favorites: favoritesMember.favorites.includes(cardId)
                ? favoritesMember.favorites.filter((id) => id !== cardId)
                : [...favoritesMember.favorites, cardId],
            })
          }
          onClose={() => setFavoritesFor(null)}
        />
      )}
    </>
  );
}

interface MemberRowProps {
  member: ClubMember;
  catalog: Catalog;
  onBoard: boolean;
  onChange: (patch: Partial<Omit<ClubMember, 'id'>>) => void;
  onRemove: () => void;
  onEditFavorites: () => void;
}

function MemberRow({ member, catalog, onBoard, onChange, onRemove, onEditFavorites }: MemberRowProps) {
  const favorites = member.favorites
    .map((cardId) => catalog.byCardId.get(cardId))
    .filter((card) => card != null);

  return (
    <div className="member">
      <div className="member-top">
        <input
          className="player-input member-name"
          value={member.name}
          placeholder="Player name"
          autoFocus={!member.name}
          onChange={(event) => onChange({ name: event.target.value })}
        />
        {onBoard && <span className="on-board-pill">On board</span>}
        <button className="pick-remove" onClick={onRemove} title="Remove from roster">
          &times;
        </button>
      </div>

      <div className="member-field">
        <span className="member-label">Likes</span>
        <div className="like-toggles">
          {LANE_TAGS.map((tag) => {
            const active = member.likes.includes(tag);
            return (
              <button
                key={tag}
                className={active ? 'like-chip like-chip-on' : 'like-chip like-chip-off'}
                aria-pressed={active}
                onClick={() =>
                  onChange({
                    likes: active
                      ? member.likes.filter((like) => like !== tag)
                      : LANE_TAGS.filter((t) => t === tag || member.likes.includes(t)),
                  })
                }
              >
                {tag}
              </button>
            );
          })}
        </div>
      </div>

      <div className="member-field">
        <span className="member-label">Umas</span>
        <div className="fav-list">
          {favorites.map((card) => (
            <span className="fav" key={card.cardId} title={displayName(card)}>
              <Portrait card={card} />
              <span className="fav-name">{displayName(card)}</span>
              <button
                className="pick-remove"
                onClick={() =>
                  onChange({ favorites: member.favorites.filter((id) => id !== card.cardId) })
                }
                aria-label={`Remove ${displayName(card)}`}
              >
                &times;
              </button>
            </span>
          ))}
          <button className="btn btn-sm btn-ghost" onClick={onEditFavorites}>
            {favorites.length === 0 ? '+ Add umas they run' : 'Edit'}
          </button>
        </div>
      </div>

      <textarea
        className="slot-note-input"
        rows={2}
        value={member.notes}
        placeholder="Notes: play style, timezone, what they're building..."
        onChange={(event) => onChange({ notes: event.target.value })}
      />
    </div>
  );
}
