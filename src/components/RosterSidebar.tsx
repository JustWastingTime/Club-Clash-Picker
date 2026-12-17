import { useMemo, useState } from 'react';
import { LANE_TAGS, displayName, type Catalog, type LaneTag } from '../data/catalog';
import { memberKey, type ClubMember } from '../state/club';
import { Portrait } from './Portrait';
import type { SlotDrag } from './useSlotDrag';

interface RosterSidebarProps {
  open: boolean;
  onToggle: () => void;
  members: ClubMember[];
  catalog: Catalog;
  /** Lowercased player name -> the team (or teams) they're on. */
  placements: Map<string, string[]>;
  multiTeam: boolean;
  drag: SlotDrag;
  onManage: () => void;
  /** One tab per team, down the sidebar's right edge. */
  teamTabs: { id: string; label: string }[];
  activeTeamId: string | null;
  onSelectTeam: (teamId: string) => void;
  /** Left out once the board has as many teams as it can hold. */
  onAddTeam?: () => void;
}

type Filter = 'unplaced' | 'all';

const FILTER_KEY = 'ccp.sidebar.filter';

function loadFilter(): Filter {
  try {
    return localStorage.getItem(FILTER_KEY) === 'all' ? 'all' : 'unplaced';
  } catch {
    return 'unplaced';
  }
}

export function RosterSidebar({
  open,
  onToggle,
  members,
  catalog,
  placements,
  multiTeam,
  drag,
  onManage,
  teamTabs,
  activeTeamId,
  onSelectTeam,
  onAddTeam,
}: RosterSidebarProps) {
  const [filter, setFilterState] = useState<Filter>(loadFilter);
  const [query, setQuery] = useState('');
  const [tags, setTags] = useState<LaneTag[]>([]);
  const toggleTag = (tag: LaneTag) =>
    setTags((current) =>
      current.includes(tag) ? current.filter((t) => t !== tag) : [...current, tag],
    );

  const setFilter = (next: Filter) => {
    setFilterState(next);
    try {
      localStorage.setItem(FILTER_KEY, next);
    } catch {
      // Not saved; still applies for this visit.
    }
  };

  const named = useMemo(() => members.filter((member) => member.name.trim()), [members]);
  const unplacedCount = named.filter((member) => !placements.has(memberKey(member.name))).length;

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return named
      .filter((member) => filter === 'all' || !placements.has(memberKey(member.name)))
      // Picking several distances shows anyone who likes any of them.
      .filter((member) => tags.length === 0 || tags.some((tag) => member.likes.includes(tag)))
      .filter((member) => !needle || member.name.toLowerCase().includes(needle))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [named, filter, placements, query, tags]);

  const className = [
    'roster-sidebar',
    open ? 'roster-sidebar-open' : '',
    drag.overRoster ? 'roster-sidebar-drop' : '',
    drag.draggingId ? 'roster-sidebar-accepting' : '',
  ]
    .filter(Boolean)
    .join(' ');

  if (!open) {
    return (
      <aside className={className} data-drop-roster>
        <button className="roster-rail" onClick={onToggle} title="Show club roster">
          <span className="roster-rail-icon" aria-hidden="true">
            &raquo;
          </span>
          <span className="roster-rail-label">Club roster</span>
          {unplacedCount > 0 && <span className="roster-rail-count">{unplacedCount}</span>}
        </button>
      </aside>
    );
  }

  return (
    <aside className={className} data-drop-roster>
      <div className="roster-sidebar-inner">
        <div className="roster-sidebar-head">
          <strong>Club roster</strong>
          <button className="btn btn-sm btn-ghost" onClick={onManage}>
            Edit
          </button>
          <button className="pick-remove" onClick={onToggle} title="Hide club roster">
            &laquo;
          </button>
        </div>

        <div className="segmented" role="group" aria-label="Show">
          <button
            className={filter === 'unplaced' ? 'segmented-on' : ''}
            aria-pressed={filter === 'unplaced'}
            onClick={() => setFilter('unplaced')}
          >
            Not in a team ({unplacedCount})
          </button>
          <button
            className={filter === 'all' ? 'segmented-on' : ''}
            aria-pressed={filter === 'all'}
            onClick={() => setFilter('all')}
          >
            Everyone ({named.length})
          </button>
        </div>

        <div className="roster-tag-filter" role="group" aria-label="Filter by distance">
          {LANE_TAGS.map((tag) => {
            const active = tags.includes(tag);
            return (
              <button
                key={tag}
                className={active ? 'like-chip like-chip-on' : 'like-chip like-chip-off'}
                aria-pressed={active}
                onClick={() => toggleTag(tag)}
              >
                {tag}
              </button>
            );
          })}
        </div>

        {named.length > 6 && (
          <input
            className="roster-search"
            placeholder="Search name"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        )}

        <div className="roster-list">
          {named.length === 0 ? (
            <div className="roster-empty">
              No club members yet.{' '}
              <button className="link-btn" onClick={onManage}>
                Add some
              </button>
            </div>
          ) : visible.length === 0 ? (
            <div className="roster-empty">
              {filter === 'unplaced' && !query && tags.length === 0
                ? 'Everyone is in a team.'
                : 'Nobody matches.'}
            </div>
          ) : (
            visible.map((member) => (
              <SidebarMember
                key={member.id}
                member={member}
                catalog={catalog}
                teams={placements.get(memberKey(member.name))}
                multiTeam={multiTeam}
                dragging={drag.draggingMember === member.name}
                onPointerDown={(event) => {
                  // On touch screens only the grip starts a drag, so the list still scrolls.
                  if (
                    event.pointerType !== 'mouse' &&
                    !(event.target as Element).closest('.member-grip')
                  ) {
                    return;
                  }
                  drag.startMemberDrag(member.name, event);
                }}
              />
            ))
          )}
        </div>

        <div
          className={drag.draggingId ? 'roster-drop-hint roster-drop-hint-on' : 'roster-drop-hint'}
        >
          {drag.draggingId
            ? 'Drop here to take this player off the board'
            : 'Drag a member onto a card to put them in. Drag a card here to take them out.'}
        </div>
      </div>

      <nav className="team-tabs" aria-label="Teams">
        {teamTabs.map((tab) => (
          <button
            key={tab.id}
            className={tab.id === activeTeamId ? 'team-tab team-tab-on' : 'team-tab'}
            aria-current={tab.id === activeTeamId ? 'true' : undefined}
            onClick={() => onSelectTeam(tab.id)}
            title={`Go to ${tab.label}`}
          >
            <span className="team-tab-label">{tab.label}</span>
          </button>
        ))}
        {onAddTeam && (
          <button className="team-tab team-tab-add" onClick={onAddTeam} title="Add a team">
            +
          </button>
        )}
      </nav>
    </aside>
  );
}

interface SidebarMemberProps {
  member: ClubMember;
  catalog: Catalog;
  teams?: string[];
  multiTeam: boolean;
  dragging: boolean;
  onPointerDown: (event: React.PointerEvent<HTMLElement>) => void;
}

function SidebarMember({
  member,
  catalog,
  teams,
  multiTeam,
  dragging,
  onPointerDown,
}: SidebarMemberProps) {
  const favorites = member.favorites
    .map((cardId) => catalog.byCardId.get(cardId))
    .filter((card) => card != null);

  return (
    <div
      className={dragging ? 'roster-member roster-member-dragging' : 'roster-member'}
      onPointerDown={onPointerDown}
      title={member.notes || undefined}
    >
      <span className="member-grip" aria-hidden="true">
        <svg width="10" height="14" viewBox="0 0 10 14">
          <circle cx="2.5" cy="2.5" r="1.3" />
          <circle cx="7.5" cy="2.5" r="1.3" />
          <circle cx="2.5" cy="7" r="1.3" />
          <circle cx="7.5" cy="7" r="1.3" />
          <circle cx="2.5" cy="11.5" r="1.3" />
          <circle cx="7.5" cy="11.5" r="1.3" />
        </svg>
      </span>
      <div className="roster-member-body">
        <div className="roster-member-top">
          <span className="roster-member-name">{member.name}</span>
          {teams && (
            <span className="on-board-pill">{multiTeam ? teams.join(', ') : 'On board'}</span>
          )}
        </div>
        {member.likes.length > 0 && (
          <div className="roster-member-likes">
            {member.likes.map((tag) => (
              <span key={tag} className="like-chip">
                {tag}
              </span>
            ))}
          </div>
        )}
        {favorites.length > 0 && (
          <div className="roster-member-umas">
            {favorites.map((card) => (
              <span key={card.cardId} className="roster-fav" title={displayName(card)}>
                <Portrait card={card} />
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
